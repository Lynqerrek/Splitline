import {
  ADAPTIVE_MAX_RATING,
  ADAPTIVE_MIN_RATING,
  AdaptiveParams,
  computeAdaptiveParamsInto,
  createAdaptiveParamsScratch,
  DEFAULT_ADAPTIVE_PROFILE,
  getAdaptiveWaveMaxChoices,
  pickAdaptiveArchetype,
} from './adaptive';
import {
  buildRunAnalysis,
  RawTelemetryEvent,
  RunAnalysis,
  RunSnapshot,
  SnapshotBall,
  SnapshotWarning,
} from './analysis';
import { soundEngine } from './audio';
import {
  ANTI_CAMP_DIST_SQ,
  ARCH_BOUNCER,
  ARCH_CHARGER,
  ARCH_IS_SOLID,
  ARCH_MINE,
  ARCH_ORBITER,
  ARCH_SEEKER,
  ARCH_SHARD,
  ARCH_SNIPER,
  ARCH_SPLITTER,
  ARCH_STANDARD,
  ARCH_TO_ID,
  ARCH_WEAVER,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  ATTRACT_SAFE_DIST_SQ,
  BOUNCE_LABELS,
  clamp,
  CROWD_RADIUS_SQ,
  DASH_COOLDOWN,
  DASH_EMPTY,
  DASH_GRACE,
  DASH_SEEKER,
  DASH_SNIPER,
  DEATH_BEAT_HITSTOP,
  DEATH_BEAT_NEGATIVE,
  DEATH_FRAME_LABELS,
  DEATH_FRAMES,
  DEATH_RECORD_STOP_AT,
  DEATH_SKIP_LOCK,
  DEATH_STYLE_LABELS,
  DEATH_STYLES,
  DeathFrame,
  DeathStyle,
  distSqPointToSegment,
  EXIT_MARGIN,
  FONT_BANNER,
  FONT_BOUNCE,
  FONT_KEY,
  FONT_MAP_LABEL,
  FONT_SCORE,
  getSplitterVisualRadius,
  GRAZE_COOLDOWN_REDUCTION,
  GRAZE_MARGIN,
  HALF_PI,
  HIT_FORGIVENESS,
  KEY_PROMPTS,
  MAX_BALL_POOL,
  MAX_DT,
  ORB_DEATH_ANIMS,
  ORB_DEATH_LABELS,
  OrbDeathAnim,
  PLAYER_RADIUS,
  PolySweepOut,
  SHARD_OFFSETS,
  SPAWN_FAR_DIST_SQ,
  SPAWN_GRACE_DURATION,
  sweptMinDistToQuadInto,
  TWO_PI,
} from './constants';
import { DailyChallenge } from './daily';
import { DeathRenderContext, DeathRenderer } from './deathRenderer';
import {
  ARCHETYPE_META,
  calculateIqScore,
  getSpawnInterval,
  getSpeedMultiplier,
  getTierForTimeInto,
  pickArchetype,
  TierProgressOut,
  TIERS,
} from './difficulty';
import {
  CircleCollisionResult,
  createSeededRng,
  generateProceduralMap,
  isPointClearInMap,
  MapKind,
  movePlayerWithMapCollisionInto,
  Point2DOut,
  ProceduralMap,
  resolveCircleMapCollisionInto,
} from './maps';
import { BallSprite, SpriteCache } from './sprites';
import {
  Ball,
  BallArchetype,
  GameMode,
  GameState,
  HudSnapshot,
  Telegraph,
} from './types';

export {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  DEATH_FRAME_LABELS,
  DEATH_FRAMES,
  DEATH_STYLE_LABELS,
  DEATH_STYLES,
  ORB_DEATH_ANIMS,
  ORB_DEATH_LABELS,
};
export type { DeathFrame, DeathStyle, OrbDeathAnim };

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onGameOver: (summary: {
    mode: GameMode;
    adaptive: boolean;
    score: number;
    iqScore: number;
    grazes: number;
    zonesHit: number;
    keysHit: number;
    blueBallsSpawned: number;
    tierName: string;
    killedBy: BallArchetype | null;
    failReason: string | null;
    mapName: string | null;
    dailyDateKey: string | null;
    dailyTitle: string | null;
  }) => void;
  onFrameRendered?: (dt: number) => void;
  onDeathMomentComplete?: (finalScore: number) => void;
}

// Monomorphic internal ball subtype with integer archetype/solid flags (zero WeakMap/string overhead)
interface InternalBall extends Ball {
  _archId: number;
  _solid: number;
}

type ArenaEdge = 'top' | 'bottom' | 'left' | 'right';

interface WaveWarningBar {
  edge: ArenaEdge;
  start: number;
  end: number;
  gapStart: number | null;
  gapEnd: number | null;
  elapsed: number;
  duration: number;
  fadeDuration: number;
}

interface PendingWaveSpawn {
  delay: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  archetype: BallArchetype;
  kind: 'linear' | 'mine' | 'charger';
  splitAtAge: number;
  phaseTimer: number;
  maxAge: number;
}

interface SavedUserConfig {
  mode: GameMode;
  adaptiveEnabled: boolean;
  zonesEnabled: boolean;
  keysEnabled: boolean;
  mapsEnabled: boolean;
  activeMap: ProceduralMap | null;
  mapSeed: number;
}

const CLASSIC_UNLOCKED: BallArchetype[] = ['standard'];
const DASH_NONE = 0;
const DASH_MODE_SNIPER = 1;
const DASH_MODE_SEEKER = 2;
const DASH_MODE_GRACE = 3;

export class MouseDashEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: EngineCallbacks;
  private sprites: SpriteCache;
  private deathRenderer: DeathRenderer;

  private state: GameState = 'TITLE_MENU';
  private mode: GameMode;
  private adaptiveEnabled: boolean;
  private zonesEnabled: boolean;
  private keysEnabled: boolean;
  private mapsEnabled: boolean;
  private bestScores: Record<GameMode, number>;

  // Procedural map & daily challenge state
  private mapSeed = ((Date.now() ^ 0x5f3759df) >>> 0) || 1;
  private activeMap: ProceduralMap | null = null;
  private dailyChallenge: DailyChallenge | null = null;
  private savedUserConfig: SavedUserConfig | null = null;
  private rng: () => number = Math.random;

  // Target zone & moving light-blue catch ball state
  private activeMarkType: 'none' | 'zone' | 'blue' = 'none';
  private nextMarkType: 'zone' | 'blue' = 'blue';
  private zoneActive = false;
  private zoneX = ARENA_WIDTH / 2;
  private zoneY = ARENA_HEIGHT / 2;
  private zoneVx = 0;
  private zoneVy = 0;
  private zoneRadius = 22;
  private zoneDuration = 6.2;
  private zoneTimeLeft = 6.2;
  private zoneRespawnTimer = 0.85;
  private zonesHit = 0;
  private zonesMissed = 0;
  private zoneStreak = 0;
  private blueBallsSpawned = 0;

  // On-cursor WASD reaction prompt state
  private keyPromptActive = false;
  private keyPromptChar: 'w' | 'a' | 's' | 'd' = 'w';
  private keyLastChar: 'w' | 'a' | 's' | 'd' | null = null;
  private keyPromptDuration = 1.65;
  private keyPromptTimeLeft = 1.65;
  private keyPromptRespawnTimer = 1.1;
  private keysHit = 0;
  private keysMissed = 0;
  private keysStreak = 0;

  // Adaptive difficulty runtime state
  private adaptiveBaseRating = DEFAULT_ADAPTIVE_PROFILE.rating;
  private adaptiveLiveOffset = 0;
  private adaptiveLastDelta = DEFAULT_ADAPTIVE_PROFILE.lastDelta;
  private adaptiveLastReason = DEFAULT_ADAPTIVE_PROFILE.lastReason;
  private crowdCount = 0;
  private panicEaseTimer = 0;
  private drillStreak = 0;
  private drillMissStreak = 0;

  // Loop & timing
  private rafId: number | null = null;
  private lastFrameTime = 0;
  private lastHudPush = 0;
  private needsRender = true;
  private cosmicTime = 0;

  // Cached canvas bounds (avoids getBoundingClientRect per mousemove)
  private rectLeft = 0;
  private rectTop = 0;
  private scaleX = 1;
  private scaleY = 1;
  private boundsDirty = true;

  // Player state
  private playerX = ARENA_WIDTH / 2;
  private playerY = ARENA_HEIGHT / 2;
  private playerPrevX = ARENA_WIDTH / 2;
  private playerPrevY = ARENA_HEIGHT / 2;
  private playerVx = 0;
  private playerVy = 0;
  private targetX = ARENA_WIDTH / 2;
  private targetY = ARENA_HEIGHT / 2;
  private pointerInside = false;

  // Legacy dash & grace timers (preserved 1:1 with original simulation)
  private dashTimer = 0;
  private dashCooldownRemaining = 0;
  private dashUses = 0;
  private spawnGraceTimer = 0;
  private isNewBest = false;

  // Entities & recycle pool (O(1) swap-and-pop removal)
  private nextId = 1;
  private balls: InternalBall[] = [];
  private ballPool: InternalBall[] = [];
  private telegraphs: Telegraph[] = [];
  private waveWarnings: WaveWarningBar[] = [];
  private pendingWaveSpawns: PendingWaveSpawn[] = [];

  // High-smoothness run-review telemetry (sampled 20Hz during PLAYING for 60fps interpolated replay)
  private reviewSnapshots: RunSnapshot[] = [];
  private reviewEvents: RawTelemetryEvent[] = [];
  private reviewSampleTimer = 0;
  private activeWaveSurvivalName: string | null = null;
  private activeWaveSurvivalTimer = 0;
  private lastRunAnalysis: RunAnalysis | null = null;

  // Reusable per-frame bucket lists & sweep-and-prune index buffer (zero GC)
  private solidIndices = new Int16Array(128);
  private seekerList: InternalBall[] = [];
  private weaverList: InternalBall[] = [];
  private bouncerList: InternalBall[] = [];
  private splitterList: InternalBall[] = [];
  private sniperList: InternalBall[] = [];
  private chargerList: InternalBall[] = [];
  private orbiterList: InternalBall[] = [];
  private mineList: InternalBall[] = [];
  private shardList: InternalBall[] = [];
  private sectorCounts = new Uint8Array(12);

  // Reusable scratch objects to eliminate per-frame allocations
  private colOut: CircleCollisionResult = { hit: false, x: 0, y: 0, nx: 0, ny: 0 };
  private pointOut: Point2DOut = { x: 0, y: 0 };
  private spawnOut: Point2DOut = { x: 0, y: 0 };
  private targetOut: Point2DOut = { x: 0, y: 0 };
  private adaptiveScratch: AdaptiveParams = createAdaptiveParamsScratch();
  private tierScratch: TierProgressOut = { tier: TIERS[0], progress: 0 };
  private deathCtx: DeathRenderContext;

  // Cached per-frame computed difficulty values so render() never recomputes them
  private cachedSpeedMult = 1;
  private cachedTierProgress = 0;
  private currentDashMode = DASH_NONE;

  // Scoring & difficulty state
  private elapsed = 0;
  private lastScoreTenths = -1;
  private scoreText = 'Score: 0.0';
  private spawnTimer = 0.1;
  private waveTimer = 6.8;
  private tierIndex = 0;
  private grazes = 0;
  private grazeStreak = 0;
  private grazeStreakTimer = 0;
  private waveBanner: string | null = null;
  private waveBannerTimer = 0;
  private killedBy: BallArchetype | null = null;
  private killerBallId: number | null = null;
  private failReason: string | null = null;
  private deathCause: 'ball' | 'orb' | 'zone' | 'key' | null = null;
  private deathPressedKey: string | null = null;
  private deathImpactX = 0;
  private deathImpactY = 0;
  private deathTimer = 0;
  private deathMomentActive = false;
  private deathRecordFinalized = false;
  private deathSlashAngle = -0.42;
  private deathKillerOriginX = 0;
  private deathKillerOriginY = 0;
  private isPreviewingDeath = false;
  private isOrbPreview = false;
  private orbLabDarkBg = false;
  private isFramePreview = false;
  private frameLabDarkBg = false;
  private reducedMotion = false;
  private skipPlayerSweep = true;
  private hasSweptHitPoint = false;
  private lastHitPlayerX = 0;
  private lastHitPlayerY = 0;
  private lastHitBallX = 0;
  private lastHitBallY = 0;

  // Anti-camping tracker
  private anchorX = ARENA_WIDTH / 2;
  private anchorY = ARENA_HEIGHT / 2;
  private campTimer = 0;

  // Attract-mode spawn timer
  private attractSpawnTimer = 0.15;

  // Last pushed HUD values to skip redundant React re-renders
  private lastHudState: GameState | null = null;
  private lastHudMode: GameMode | null = null;
  private lastHudTier = -1;
  private lastHudGrazes = -1;
  private lastHudDashPct = -1;
  private lastHudSpeedQ = -1;
  private lastHudBest = -1;
  private lastHudMuted: boolean | null = null;
  private lastHudKilledBy: BallArchetype | null = null;
  private lastHudFailReason: string | null = null;
  private lastHudDeathMomentActive: boolean | null = null;
  private lastHudNewBest: boolean | null = null;
  private lastHudAdaptiveLevel = -1;
  private lastHudAdaptiveEnabled: boolean | null = null;
  private lastHudZonesEnabled: boolean | null = null;
  private lastHudZonesHit = -1;
  private lastHudKeysEnabled: boolean | null = null;
  private lastHudKeysHit = -1;
  private lastHudBlueBallsSpawned = -1;
  private lastHudMapsEnabled: boolean | null = null;
  private lastHudMapName: string | null = null;
  private lastHudMapSeed = -1;
  private lastHudDailyActive: boolean | null = null;
  private lastHudDailyDateKey: string | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks: EngineCallbacks,
    initialMode: GameMode,
    initialAdaptiveEnabled: boolean,
    initialZonesEnabled: boolean,
    initialKeysEnabled: boolean,
    initialMapsEnabled: boolean,
    bestScores: Record<GameMode, number>,
    initialAdaptive?: { rating: number; lastDelta: number; lastReason: string },
  ) {
    this.canvas = canvas;
    const ctx =
      canvas.getContext('2d', { alpha: false }) ?? canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = ctx;
    this.callbacks = callbacks;
    this.mode = initialMode;
    this.adaptiveEnabled = initialAdaptiveEnabled;
    this.zonesEnabled = initialZonesEnabled;
    this.keysEnabled = initialKeysEnabled;
    this.mapsEnabled = initialMapsEnabled;
    this.bestScores = { ...bestScores };
    if (initialAdaptive) {
      this.adaptiveBaseRating = initialAdaptive.rating;
      this.adaptiveLastDelta = initialAdaptive.lastDelta;
      this.adaptiveLastReason = initialAdaptive.lastReason;
    }

    this.reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const initialDpr =
      typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this.sprites = new SpriteCache(this.ctx, initialDpr);
    this.deathRenderer = new DeathRenderer(this.sprites);

    // Preallocate reusable death context object (zero allocation per death frame)
    this.deathCtx = {
      t: 0,
      ix: 0,
      iy: 0,
      px: 0,
      py: 0,
      slashAngle: -0.42,
      killerOriginX: 0,
      killerOriginY: 0,
      killerBall: null,
      deathCause: null,
      killedBy: null,
      deathPressedKey: null,
      keyPromptChar: 'w',
      zoneActive: false,
      zoneX: 0,
      zoneY: 0,
      zoneRadius: 22,
      deathMomentActive: false,
      isPreviewingDeath: false,
      isNewBest: false,
      elapsed: 0,
      scoreText: 'Score: 0.0',
      grazes: 0,
      zonesEnabled: false,
      zonesHit: 0,
      keysEnabled: false,
      keysHit: 0,
      activeMapName: null,
      cosmicTime: 0,
      reducedMotion: this.reducedMotion,
      renderKillerBall: (c, b) => this.renderKillerBall(c, b),
      renderPlayer: (c) => this.renderPlayer(c),
    };

    this.activeMap = generateProceduralMap(this.mapSeed);
    this.configureCanvasSize();
    this.seedAttractBalls();
  }

  private getActiveMap(): ProceduralMap | null {
    return this.mapsEnabled ? this.activeMap : null;
  }

  public getCurrentMap(): ProceduralMap | null {
    return this.getActiveMap();
  }

  public configureCanvasSize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(ARENA_WIDTH * dpr);
    const targetH = Math.round(ARENA_HEIGHT * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    this.sprites.setDpr(dpr);
    this.boundsDirty = true;
    this.needsRender = true;
  }

  public invalidateBounds() {
    this.boundsDirty = true;
  }

  private refreshBounds() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      this.rectLeft = rect.left;
      this.rectTop = rect.top;
      this.scaleX = ARENA_WIDTH / rect.width;
      this.scaleY = ARENA_HEIGHT / rect.height;
      this.boundsDirty = false;
    }
  }

  private setDashMode(ctx: CanvasRenderingContext2D, mode: number) {
    if (this.currentDashMode === mode) return;
    this.currentDashMode = mode;
    if (mode === DASH_NONE) {
      ctx.setLineDash(DASH_EMPTY);
    } else if (mode === DASH_MODE_SNIPER) {
      ctx.setLineDash(DASH_SNIPER);
    } else if (mode === DASH_MODE_SEEKER) {
      ctx.setLineDash(DASH_SEEKER);
    } else {
      ctx.setLineDash(DASH_GRACE);
    }
  }

  private allocBall(): InternalBall {
    const reused = this.ballPool.pop();
    if (reused) return reused;
    return {
      id: 0,
      archetype: 'standard',
      _archId: ARCH_STANDARD,
      _solid: 1,
      x: 0,
      y: 0,
      prevX: 0,
      prevY: 0,
      vx: 0,
      vy: 0,
      radius: 11.5,
      age: 0,
      maxAge: 16,
      grazed: false,
      originX: 0,
      originY: 0,
      dirX: 1,
      dirY: 0,
      perpX: 0,
      perpY: 1,
      baseSpeed: 0,
      waveAmp: 0,
      waveFreq: 0,
      wavePhase: 0,
      bouncesLeft: 0,
      splitAtAge: 0,
      hasSplit: false,
      phaseState: 0,
      phaseTimer: 0,
      turnRate: 0,
      hasEntered: false,
      isDanger: false,
    };
  }

  private assignArchetype(b: InternalBall, archetype: BallArchetype) {
    b.archetype = archetype;
    const id = ARCH_TO_ID[archetype];
    b._archId = id;
    b._solid = ARCH_IS_SOLID[id];
  }

  private recycleBallAt(index: number) {
    const last = this.balls.length - 1;
    const removed = this.balls[index];
    if (index !== last) {
      this.balls[index] = this.balls[last];
    }
    this.balls.pop();
    if (this.ballPool.length < MAX_BALL_POOL) {
      this.ballPool.push(removed);
    }
  }

  private clearBalls() {
    while (this.balls.length > 0) {
      const b = this.balls.pop()!;
      if (this.ballPool.length < MAX_BALL_POOL) {
        this.ballPool.push(b);
      }
    }
  }

  private removeTelegraphAt(index: number) {
    const last = this.telegraphs.length - 1;
    if (index !== last) {
      this.telegraphs[index] = this.telegraphs[last];
    }
    this.telegraphs.pop();
  }

  public startLoop() {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();
    this.pushHud(true);
    const loop = (now: number) => {
      const rawDt = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;
      const dt = rawDt > MAX_DT ? MAX_DT : rawDt < 0.001 ? 0.001 : rawDt;

      this.update(dt);

      if (this.needsRender) {
        this.render();
        if (
          this.state === 'PLAYING' ||
          (this.state === 'GAME_OVER' && this.deathMomentActive && !this.deathRecordFinalized)
        ) {
          this.callbacks.onFrameRendered?.(dt);
        }
        if (this.state === 'PAUSED' || (this.state === 'GAME_OVER' && !this.deathMomentActive)) {
          this.needsRender = false;
        }
      }

      if (this.state === 'PLAYING' && now - this.lastHudPush >= 85) {
        this.pushHud(false);
        this.lastHudPush = now;
      }

      this.rafId = window.requestAnimationFrame(loop);
    };
    this.rafId = window.requestAnimationFrame(loop);
  }

  public stopLoop() {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public setBestScores(bestScores: Record<GameMode, number>) {
    this.bestScores = { ...bestScores };
    this.pushHud(false);
  }

  public setAdaptiveProfile(profile: { rating: number; lastDelta: number; lastReason: string }) {
    this.adaptiveBaseRating = clamp(profile.rating, ADAPTIVE_MIN_RATING, ADAPTIVE_MAX_RATING);
    this.adaptiveLastDelta = profile.lastDelta;
    this.adaptiveLastReason = profile.lastReason;
    this.pushHud(true);
  }

  public notifyDrillFeedback(correct: boolean) {
    if (this.state !== 'PLAYING' || !this.adaptiveEnabled) return;
    if (correct) {
      this.drillMissStreak = 0;
      this.drillStreak += 1;
      if (this.drillStreak >= 3) {
        this.adaptiveLiveOffset = clamp(this.adaptiveLiveOffset + 2.0, -4, 48);
      }
    } else {
      this.drillStreak = 0;
      this.drillMissStreak += 1;
      if (this.drillMissStreak >= 3) {
        this.adaptiveLiveOffset = clamp(this.adaptiveLiveOffset - 1.0, -4, 48);
      }
    }
  }

  private getEffectiveRating(): number {
    return clamp(
      this.adaptiveBaseRating + this.adaptiveLiveOffset,
      ADAPTIVE_MIN_RATING,
      ADAPTIVE_MAX_RATING,
    );
  }

  private getCurrentSpeedMult(): number {
    if (this.adaptiveEnabled) {
      return computeAdaptiveParamsInto(
        this.getEffectiveRating(),
        this.elapsed,
        this.adaptiveScratch,
      ).speedMultiplier;
    }
    return getSpeedMultiplier(this.elapsed, this.mode);
  }

  public setMode(mode: GameMode) {
    this.mode = mode;
    if (this.state === 'TITLE_MENU') {
      this.seedAttractBalls();
    }
    this.needsRender = true;
    this.pushHud(true);
  }

  public setAdaptiveEnabled(enabled: boolean) {
    this.adaptiveEnabled = enabled;
    this.needsRender = true;
    this.pushHud(true);
  }

  public setZonesEnabled(enabled: boolean) {
    this.zonesEnabled = enabled;
    if (!enabled) {
      this.zoneActive = false;
      this.activeMarkType = 'none';
    } else if (this.state === 'PLAYING' && !this.zoneActive) {
      this.zoneRespawnTimer = 0.55;
    }
    this.needsRender = true;
    this.pushHud(true);
  }

  public setKeysEnabled(enabled: boolean) {
    this.keysEnabled = enabled;
    if (!enabled) {
      this.keyPromptActive = false;
    } else if (this.state === 'PLAYING' && !this.keyPromptActive) {
      this.keyPromptRespawnTimer = 0.65;
    }
    this.needsRender = true;
    this.pushHud(true);
  }

  public setMapsEnabled(enabled: boolean) {
    this.mapsEnabled = enabled;
    if (enabled && !this.activeMap) {
      this.activeMap = generateProceduralMap(this.mapSeed);
    }
    if (this.state === 'TITLE_MENU') {
      this.seedAttractBalls();
    }
    this.needsRender = true;
    this.pushHud(true);
  }

  public rerollMap() {
    if (this.dailyChallenge) return;
    const prevKind: MapKind | undefined = this.activeMap?.kind;
    let nextSeed = ((Math.random() * 0xffffffff) >>> 0) || 1;
    let candidate = generateProceduralMap(nextSeed);
    for (let i = 0; i < 6 && prevKind && candidate.kind === prevKind; i++) {
      nextSeed = ((nextSeed * 1664525 + 1013904223) >>> 0) || 1;
      candidate = generateProceduralMap(nextSeed);
    }
    this.mapSeed = candidate.seed;
    this.activeMap = candidate;
    if (this.state === 'TITLE_MENU') {
      this.seedAttractBalls();
    }
    this.needsRender = true;
    this.pushHud(true);
  }

  public startDailyChallenge(challenge: DailyChallenge) {
    if (!this.savedUserConfig) {
      this.savedUserConfig = {
        mode: this.mode,
        adaptiveEnabled: this.adaptiveEnabled,
        zonesEnabled: this.zonesEnabled,
        keysEnabled: this.keysEnabled,
        mapsEnabled: this.mapsEnabled,
        activeMap: this.activeMap,
        mapSeed: this.mapSeed,
      };
    }
    this.dailyChallenge = challenge;
    this.mode = challenge.mode;
    this.adaptiveEnabled = false;
    this.zonesEnabled = challenge.zonesEnabled;
    this.keysEnabled = challenge.keysEnabled;
    this.mapsEnabled = challenge.mapsEnabled;
    this.activeMap = challenge.map;
    this.mapSeed = challenge.map?.seed ?? challenge.seed;
    this.startGame();
  }

  public exitDailyChallenge() {
    if (this.savedUserConfig) {
      this.mode = this.savedUserConfig.mode;
      this.adaptiveEnabled = this.savedUserConfig.adaptiveEnabled;
      this.zonesEnabled = this.savedUserConfig.zonesEnabled;
      this.keysEnabled = this.savedUserConfig.keysEnabled;
      this.mapsEnabled = this.savedUserConfig.mapsEnabled;
      this.activeMap = this.savedUserConfig.activeMap;
      this.mapSeed = this.savedUserConfig.mapSeed;
      this.savedUserConfig = null;
    }
    this.dailyChallenge = null;
    this.rng = Math.random;
    this.returnToTitle();
  }

  public handleKeyPromptInput(rawKey: string): boolean {
    if (!this.keysEnabled || this.state !== 'PLAYING') return false;
    const key = rawKey.toLowerCase();
    if (key !== 'w' && key !== 'a' && key !== 's' && key !== 'd') return false;
    if (!this.keyPromptActive) return false;

    if (key === this.keyPromptChar) {
      const reactionSec = clamp(this.keyPromptDuration - this.keyPromptTimeLeft, 0.04, this.keyPromptDuration);
      const fracLeft = clamp(this.keyPromptTimeLeft / this.keyPromptDuration, 0, 1);
      this.keyPromptActive = false;
      this.keysHit += 1;
      this.keysStreak += 1;
      this.keyPromptRespawnTimer = Math.max(0.75, 1.05 - this.keysStreak * 0.03);
      if (this.adaptiveEnabled) {
        this.adaptiveLiveOffset = clamp(this.adaptiveLiveOffset + 0.55, -4, 48);
      }
      this.recordReviewEvent('key_hit', reactionSec, fracLeft, key.toUpperCase());
      soundEngine.playKeyHit(this.keysStreak);
      this.pushHud(false);
    } else {
      this.failKeyPrompt(`Wrong Key (${rawKey.toUpperCase()})`, rawKey.toUpperCase());
    }
    return true;
  }

  public startGame() {
    soundEngine.unlock();
    soundEngine.playStart();
    this.boundsDirty = true;

    // Seed RNG identically on retries of the daily challenge
    if (this.dailyChallenge) {
      this.rng = createSeededRng(this.dailyChallenge.seed);
      this.activeMap = this.dailyChallenge.map;
    } else {
      this.rng = Math.random;
      if (this.mapsEnabled && !this.activeMap) {
        this.activeMap = generateProceduralMap(this.mapSeed);
      }
    }

    this.state = 'PLAYING';
    this.elapsed = 0;
    this.lastScoreTenths = 0;
    this.scoreText = 'Score: 0.0';
    this.spawnTimer = 0.08;
    this.waveTimer = 4.2;
    this.tierIndex = 0;
    this.grazes = 0;
    this.grazeStreak = 0;
    this.grazeStreakTimer = 0;
    this.dashTimer = 0;
    this.dashCooldownRemaining = 0;
    this.dashUses = 0;
    this.spawnGraceTimer = SPAWN_GRACE_DURATION;
    this.isNewBest = false;
    this.killedBy = null;
    this.killerBallId = null;
    this.failReason = null;
    this.deathCause = null;
    this.deathPressedKey = null;
    this.deathTimer = 0;
    this.deathMomentActive = false;
    this.deathRecordFinalized = false;
    this.isPreviewingDeath = false;
    this.isOrbPreview = false;
    this.isFramePreview = false;
    this.waveBanner = null;
    this.waveBannerTimer = 0;
    this.campTimer = 0;
    this.adaptiveLiveOffset = 0;
    this.crowdCount = 0;
    this.panicEaseTimer = 0;
    this.drillStreak = 0;
    this.drillMissStreak = 0;
    this.activeMarkType = 'none';
    this.nextMarkType = 'blue';
    this.zoneActive = false;
    this.zoneVx = 0;
    this.zoneVy = 0;
    this.zoneRespawnTimer = 0.85;
    this.zonesHit = 0;
    this.zonesMissed = 0;
    this.zoneStreak = 0;
    this.blueBallsSpawned = 0;
    this.keyPromptActive = false;
    this.keyLastChar = null;
    this.keyPromptRespawnTimer = 1.1;
    this.keysHit = 0;
    this.keysMissed = 0;
    this.keysStreak = 0;

    this.clearBalls();
    this.telegraphs.length = 0;
    this.waveWarnings.length = 0;
    this.pendingWaveSpawns.length = 0;
    this.reviewSnapshots.length = 0;
    this.reviewEvents.length = 0;
    this.reviewSampleTimer = 0;
    this.activeWaveSurvivalName = null;
    this.activeWaveSurvivalTimer = 0;
    this.lastRunAnalysis = null;

    const map = this.getActiveMap();
    if (!this.pointerInside) {
      this.targetX = map ? map.spawnX : ARENA_WIDTH / 2;
      this.targetY = map ? map.spawnY : ARENA_HEIGHT / 2;
    }
    let startX = clamp(this.targetX, PLAYER_RADIUS, ARENA_WIDTH - PLAYER_RADIUS);
    let startY = clamp(this.targetY, PLAYER_RADIUS, ARENA_HEIGHT - PLAYER_RADIUS);
    if (map && resolveCircleMapCollisionInto(startX, startY, PLAYER_RADIUS + 1, map, this.colOut)) {
      startX = clamp(this.colOut.x, PLAYER_RADIUS, ARENA_WIDTH - PLAYER_RADIUS);
      startY = clamp(this.colOut.y, PLAYER_RADIUS, ARENA_HEIGHT - PLAYER_RADIUS);
    }
    this.playerX = startX;
    this.playerY = startY;
    this.playerPrevX = startX;
    this.playerPrevY = startY;
    this.playerVx = 0;
    this.playerVy = 0;
    this.skipPlayerSweep = true;
    this.hasSweptHitPoint = false;
    this.anchorX = startX;
    this.anchorY = startY;

    let initialCount = 9;
    if (this.adaptiveEnabled) {
      computeAdaptiveParamsInto(this.adaptiveBaseRating, 0, this.adaptiveScratch);
      initialCount = this.adaptiveScratch.initialBalls;
      this.cachedSpeedMult = this.adaptiveScratch.speedMultiplier;
      this.cachedTierProgress = this.adaptiveScratch.tierProgress;
    } else {
      this.cachedSpeedMult = getSpeedMultiplier(0, this.mode);
      this.cachedTierProgress = getTierForTimeInto(0, this.mode, this.tierScratch).progress;
    }

    for (let i = 0; i < initialCount; i++) {
      this.spawnStandardBall(true);
    }
    this.resolveBallOverlaps();

    this.needsRender = true;
    this.pushHud(true);
  }

  public togglePause() {
    if (this.state === 'PLAYING') {
      this.state = 'PAUSED';
      this.needsRender = true;
      this.pushHud(true);
    } else if (this.state === 'PAUSED') {
      this.state = 'PLAYING';
      this.lastFrameTime = performance.now();
      this.boundsDirty = true;
      this.skipPlayerSweep = true;
      this.needsRender = true;
      this.pushHud(true);
    }
  }

  public returnToTitle() {
    if (this.dailyChallenge && this.savedUserConfig) {
      this.mode = this.savedUserConfig.mode;
      this.adaptiveEnabled = this.savedUserConfig.adaptiveEnabled;
      this.zonesEnabled = this.savedUserConfig.zonesEnabled;
      this.keysEnabled = this.savedUserConfig.keysEnabled;
      this.mapsEnabled = this.savedUserConfig.mapsEnabled;
      this.activeMap = this.savedUserConfig.activeMap;
      this.mapSeed = this.savedUserConfig.mapSeed;
      this.savedUserConfig = null;
    }
    this.dailyChallenge = null;
    this.rng = Math.random;
    this.state = 'TITLE_MENU';
    this.killedBy = null;
    this.killerBallId = null;
    this.failReason = null;
    this.deathCause = null;
    this.deathPressedKey = null;
    this.deathTimer = 0;
    this.deathMomentActive = false;
    this.deathRecordFinalized = false;
    this.isPreviewingDeath = false;
    this.isOrbPreview = false;
    this.isFramePreview = false;
    this.waveBanner = null;
    this.waveBannerTimer = 0;
    this.blueBallsSpawned = 0;
    this.telegraphs.length = 0;
    this.waveWarnings.length = 0;
    this.pendingWaveSpawns.length = 0;
    this.seedAttractBalls();
    this.needsRender = true;
    this.pushHud(true);
  }

  public previewDeathStyle(
    style: DeathStyle,
    overrideOrbAnim?: OrbDeathAnim,
    overrideFrame?: DeathFrame,
  ) {
    this.state = 'GAME_OVER';
    this.isPreviewingDeath = true;
    this.isOrbPreview = false;
    this.isFramePreview = false;
    this.deathRecordFinalized = true;
    this.deathMomentActive = true;
    this.deathTimer = 0;
    this.deathCause = 'ball';
    this.killedBy = 'sniper';
    this.deathPressedKey = null;
    this.failReason = null;
    this.isNewBest = false;
    this.waveBanner = null;
    this.waveBannerTimer = 0;

    // Anchor a dramatic showcase impact frame near the center
    this.playerX = style === 'shai_hulud' ? 275 : ARENA_WIDTH * 0.5 - 18;
    this.playerY = style === 'shai_hulud' ? 360 : ARENA_HEIGHT * 0.5 + 14;
    this.deathImpactX = this.playerX + 20;
    this.deathImpactY = this.playerY - 12;
    this.deathSlashAngle = -0.38;
    this.deathKillerOriginX = this.deathImpactX + 180;
    this.deathKillerOriginY = this.deathImpactY - 82;

    const killerId = -999;
    this.clearBalls();
    const k = this.allocBall();
    k.id = killerId;
    this.assignArchetype(k, 'sniper');
    k.x = this.deathImpactX + 16;
    k.y = this.deathImpactY - 10;
    k.prevX = this.deathImpactX + 26;
    k.prevY = this.deathImpactY - 14;
    k.vx = -260;
    k.vy = 110;
    k.radius = 11;
    k.age = 1.5;
    k.maxAge = 10;
    k.grazed = false;
    k.originX = this.deathKillerOriginX;
    k.originY = this.deathKillerOriginY;
    k.dirX = -0.92;
    k.dirY = 0.39;
    k.perpX = -0.39;
    k.perpY = -0.92;
    k.baseSpeed = 280;
    k.waveAmp = 0;
    k.waveFreq = 0;
    k.wavePhase = 0;
    k.bouncesLeft = 0;
    k.splitAtAge = 0;
    k.hasSplit = true;
    k.phaseState = 0;
    k.phaseTimer = 0;
    k.turnRate = 0;
    k.hasEntered = true;
    k.isDanger = true;
    this.balls.push(k);
    this.killerBallId = killerId;

    this.deathRenderer.build(
      this.deathImpactX,
      this.deathImpactY,
      this.deathSlashAngle,
      this.elapsed,
      style,
      overrideOrbAnim,
      overrideFrame,
    );
    this.needsRender = true;
    soundEngine.playHit();
    this.render();
    this.pushHud(true);
  }

  public previewOrbDeath(orbAnim: OrbDeathAnim) {
    this.state = 'GAME_OVER';
    this.isPreviewingDeath = true;
    this.isOrbPreview = true;
    this.isFramePreview = false;
    this.deathRecordFinalized = true;
    this.deathMomentActive = true;
    this.deathTimer = 0;
    this.deathCause = 'ball';
    this.killedBy = 'sniper';
    this.deathPressedKey = null;
    this.failReason = null;
    this.isNewBest = false;
    this.waveBanner = null;
    this.waveBannerTimer = 0;
    this.playerX = ARENA_WIDTH * 0.5;
    this.playerY = ARENA_HEIGHT * 0.5;
    this.deathImpactX = this.playerX;
    this.deathImpactY = this.playerY;
    this.deathSlashAngle = -0.38;
    this.clearBalls();
    this.killerBallId = null;
    this.deathRenderer.build(
      this.deathImpactX,
      this.deathImpactY,
      this.deathSlashAngle,
      this.elapsed,
      undefined,
      orbAnim,
    );
    this.needsRender = true;
    this.render();
    this.pushHud(true);
  }

  public toggleOrbLabBg(): boolean {
    this.orbLabDarkBg = !this.orbLabDarkBg;
    this.needsRender = true;
    if (this.isOrbPreview) {
      this.render();
    }
    return this.orbLabDarkBg;
  }

  public previewDeathFrame(frame: DeathFrame) {
    this.state = 'GAME_OVER';
    this.isPreviewingDeath = true;
    this.isOrbPreview = false;
    this.isFramePreview = true;
    this.deathRecordFinalized = true;
    this.deathMomentActive = true;
    this.deathTimer = 0;
    this.deathCause = 'ball';
    this.killedBy = 'sniper';
    this.deathPressedKey = null;
    this.failReason = null;
    this.isNewBest = false;
    this.waveBanner = null;
    this.waveBannerTimer = 0;
    this.playerX = ARENA_WIDTH * 0.5;
    this.playerY = ARENA_HEIGHT * 0.5;
    this.deathImpactX = this.playerX;
    this.deathImpactY = this.playerY;
    this.deathSlashAngle = -0.38;
    this.clearBalls();
    this.killerBallId = null;
    this.deathRenderer.build(
      this.deathImpactX,
      this.deathImpactY,
      this.deathSlashAngle,
      this.elapsed,
      undefined,
      undefined,
      frame,
    );
    this.needsRender = true;
    this.render();
    this.pushHud(true);
  }

  public toggleFrameLabBg(): boolean {
    this.frameLabDarkBg = !this.frameLabDarkBg;
    this.needsRender = true;
    if (this.isFramePreview) {
      this.render();
    }
    return this.frameLabDarkBg;
  }

  public skipDeathMoment(force = false): boolean {
    if (this.state !== 'GAME_OVER' || !this.deathMomentActive) return false;
    if (this.isPreviewingDeath) return false;
    if (!force && this.deathTimer < DEATH_SKIP_LOCK) return false;
    this.deathMomentActive = false;
    if (this.deathTimer < DEATH_RECORD_STOP_AT) {
      this.deathTimer = DEATH_RECORD_STOP_AT;
    }
    this.needsRender = true;
    this.render();
    if (!this.deathRecordFinalized) {
      this.deathRecordFinalized = true;
      this.callbacks.onDeathMomentComplete?.(Number(this.elapsed.toFixed(1)));
    }
    this.pushHud(true);
    return true;
  }

  public triggerDash() {
    // Dash intentionally removed — pure reading & dodging
  }

  public updatePointer(clientX: number, clientY: number) {
    if (this.boundsDirty) {
      this.refreshBounds();
    }
    const lx = (clientX - this.rectLeft) * this.scaleX;
    const ly = (clientY - this.rectTop) * this.scaleY;
    const clampedX = clamp(lx, PLAYER_RADIUS, ARENA_WIDTH - PLAYER_RADIUS);
    const clampedY = clamp(ly, PLAYER_RADIUS, ARENA_HEIGHT - PLAYER_RADIUS);
    // Only grant a re-entry sweep skip when actually crossing back in near an arena edge
    if (!this.pointerInside) {
      const nearEdge =
        clampedX <= 48 ||
        clampedX >= ARENA_WIDTH - 48 ||
        clampedY <= 48 ||
        clampedY >= ARENA_HEIGHT - 48;
      if (nearEdge) {
        this.skipPlayerSweep = true;
      }
    }
    this.pointerInside = true;
    this.targetX = clampedX;
    this.targetY = clampedY;
  }

  public setPointerInside(inside: boolean) {
    this.pointerInside = inside;
  }

  private seedAttractBalls() {
    this.clearBalls();
    this.telegraphs.length = 0;
    this.waveWarnings.length = 0;
    this.pendingWaveSpawns.length = 0;
    const map = this.getActiveMap();
    this.playerX = map ? map.spawnX : ARENA_WIDTH / 2;
    this.playerY = map ? map.spawnY : ARENA_HEIGHT / 2;
    this.targetX = this.playerX;
    this.targetY = this.playerY;

    for (let i = 0; i < 14; i++) {
      const b = this.populateEdgeBall(this.allocBall(), 'standard', 0.88);
      const advance = Math.random() * 2.4;
      b.x += b.vx * advance;
      b.y += b.vy * advance;
      if (
        b.x > 16 &&
        b.x < ARENA_WIDTH - 16 &&
        b.y > 16 &&
        b.y < ARENA_HEIGHT - 16 &&
        (!map || isPointClearInMap(b.x, b.y, b.radius + 4, map))
      ) {
        const dx = b.x - this.playerX;
        const dy = b.y - this.playerY;
        if (dx * dx + dy * dy > ATTRACT_SAFE_DIST_SQ) {
          b.hasEntered = true;
          this.balls.push(b);
          continue;
        }
      }
      if (this.ballPool.length < MAX_BALL_POOL) {
        this.ballPool.push(b);
      }
    }
    this.resolveBallOverlaps();
    this.needsRender = true;
  }

  private update(dt: number) {
    this.cosmicTime += dt;
    if (this.state === 'TITLE_MENU') {
      this.updateAttract(dt);
      this.needsRender = true;
      return;
    }

    if (this.state === 'PAUSED') {
      return;
    }

    if (this.state === 'GAME_OVER') {
      if (this.deathMomentActive) {
        this.deathTimer += dt;
        this.needsRender = true;
        if (!this.deathRecordFinalized && this.deathTimer >= DEATH_RECORD_STOP_AT) {
          this.deathRecordFinalized = true;
          this.callbacks.onDeathMomentComplete?.(Number(this.elapsed.toFixed(1)));
        }
      }
      return;
    }

    this.elapsed += dt;
    this.needsRender = true;

    const tenths = (this.elapsed * 10) | 0;
    if (tenths !== this.lastScoreTenths) {
      this.lastScoreTenths = tenths;
      this.scoreText = `Score: ${this.elapsed.toFixed(1)}`;
    }

    // Update player position with smooth wall sliding on procedural maps (zero allocation)
    this.playerPrevX = this.playerX;
    this.playerPrevY = this.playerY;
    movePlayerWithMapCollisionInto(
      this.playerX,
      this.playerY,
      this.targetX,
      this.targetY,
      PLAYER_RADIUS,
      this.getActiveMap(),
      this.pointOut,
    );
    this.playerX = this.pointOut.x;
    this.playerY = this.pointOut.y;

    // Smooth instantaneous velocity for Seeker prediction
    const invDt = 1 / dt;
    const instVx = (this.playerX - this.playerPrevX) * invDt;
    const instVy = (this.playerY - this.playerPrevY) * invDt;
    const alpha = clamp(dt * 12, 0, 1);
    this.playerVx += (instVx - this.playerVx) * alpha;
    this.playerVy += (instVy - this.playerVy) * alpha;

    // Timers
    if (this.spawnGraceTimer > 0) this.spawnGraceTimer = Math.max(0, this.spawnGraceTimer - dt);
    if (this.dashTimer > 0) this.dashTimer = Math.max(0, this.dashTimer - dt);
    if (this.dashCooldownRemaining > 0) {
      this.dashCooldownRemaining = Math.max(0, this.dashCooldownRemaining - dt);
    }
    if (this.grazeStreakTimer > 0) {
      this.grazeStreakTimer -= dt;
      if (this.grazeStreakTimer <= 0) {
        this.grazeStreak = 0;
      }
    }
    if (this.waveBannerTimer > 0) {
      this.waveBannerTimer -= dt;
      if (this.waveBannerTimer <= 0) {
        this.waveBanner = null;
      }
    }
    if (this.panicEaseTimer > 0) {
      this.panicEaseTimer = Math.max(0, this.panicEaseTimer - dt);
    }

    const isAdaptive = this.adaptiveEnabled;
    const hasTactical = this.mode !== 'classic';

    if (isAdaptive) {
      const climbRate = this.elapsed < 15 ? 1.05 : 1.4;
      this.adaptiveLiveOffset = clamp(this.adaptiveLiveOffset + climbRate * dt, -4, 48);
    }

    // Compute difficulty & tier once per frame (zero allocations) and cache for render()
    const effectiveRating = isAdaptive ? this.getEffectiveRating() : 0;
    let speedMult: number;
    let tierIdx: number;
    let tierLabel: string;
    let tierName: string;
    if (isAdaptive) {
      const ap = computeAdaptiveParamsInto(effectiveRating, this.elapsed, this.adaptiveScratch);
      speedMult = ap.speedMultiplier;
      tierIdx = ap.tierIndex;
      tierLabel = ap.tierLabel;
      tierName = ap.tierName;
      this.cachedTierProgress = ap.tierProgress;
    } else {
      const tr = getTierForTimeInto(this.elapsed, this.mode, this.tierScratch);
      speedMult = getSpeedMultiplier(this.elapsed, this.mode);
      tierIdx = tr.tier.index;
      tierLabel = tr.tier.label;
      tierName = tr.tier.name;
      this.cachedTierProgress = tr.progress;
    }
    this.cachedSpeedMult = speedMult;

    if (tierIdx > this.tierIndex) {
      this.tierIndex = tierIdx;
      soundEngine.playTierUp();
      this.showWaveBanner(`Tier ${tierLabel} · ${tierName}`);
    }

    // Aggressive anti-camping pressure in Max mode (dual Seeker lock)
    if (hasTactical && this.elapsed > 1.8) {
      const adx = this.playerX - this.anchorX;
      const ady = this.playerY - this.anchorY;
      if (adx * adx + ady * ady > ANTI_CAMP_DIST_SQ) {
        this.anchorX = this.playerX;
        this.anchorY = this.playerY;
        this.campTimer = 0;
      } else {
        this.campTimer += dt;
        const nearWall =
          this.playerX < 92 ||
          this.playerX > ARENA_WIDTH - 92 ||
          this.playerY < 92 ||
          this.playerY > ARENA_HEIGHT - 92;
        const threshold = nearWall ? 1.05 : 1.55;
        if (this.campTimer >= threshold) {
          this.campTimer = 0;
          this.recordReviewEvent('anti_camp', undefined, undefined, undefined, nearWall);
          this.spawnTelegraphedSeeker(this.playerX, this.playerY, true);
          this.spawnTelegraphedSeeker(
            clamp(this.playerX + this.playerVx * 0.25, 36, ARENA_WIDTH - 36),
            clamp(this.playerY + this.playerVy * 0.25, 36, ARENA_HEIGHT - 36),
            false,
          );
        }
      }
    }

    // Continuous spawning — never slows down when surrounded
    const effectiveTime = this.elapsed + 40;
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      const baseInterval = isAdaptive
        ? this.adaptiveScratch.spawnInterval
        : getSpawnInterval(this.elapsed, this.mode);
      this.spawnTimer = baseInterval;

      const archetype =
        this.mode === 'classic'
          ? 'standard'
          : isAdaptive
            ? pickAdaptiveArchetype(effectiveRating)
            : pickArchetype(this.elapsed, this.mode, this.rng);
      this.spawnByArchetype(archetype, speedMult);

      const doubleChance = isAdaptive
        ? this.adaptiveScratch.doubleChance
        : this.mode === 'classic'
          ? clamp((effectiveTime - 14) / 70, 0.16, 0.52)
          : clamp((effectiveTime - 24) / 85, 0.14, 0.4);
      if (this.rng() < doubleChance) {
        this.spawnStandardBall(false);
      }
    }

    // Coordinated forced-skill wave events in Max mode
    if (hasTactical) {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0) {
        this.triggerWaveEvent(speedMult);
        const nextWaveGap = isAdaptive
          ? this.adaptiveScratch.waveGap
          : Math.max(4.6, 7.8 - this.elapsed * 0.08);
        this.waveTimer = nextWaveGap + this.rng() * 1.1;
      }
    }

    this.updateTelegraphs(dt);
    this.updateWaveWarningsAndSpawns(dt);
    if (this.zonesEnabled) {
      this.updateTargetZone(dt);
      if (this.state !== 'PLAYING') return;
    }
    if (this.keysEnabled) {
      this.updateKeyPrompt(dt);
      if (this.state !== 'PLAYING') return;
    }

    const hitBall = this.updateBalls(dt);
    if (hitBall) {
      this.handleCollision(hitBall);
      return;
    }

    // Track wave clear survival check + sample 20Hz review snapshots (smooth 60fps interpolated replay)
    if (this.activeWaveSurvivalName !== null) {
      this.activeWaveSurvivalTimer -= dt;
      if (this.activeWaveSurvivalTimer <= 0) {
        this.recordReviewEvent('wave_survived', undefined, undefined, this.activeWaveSurvivalName);
        this.activeWaveSurvivalName = null;
      }
    }
    this.reviewSampleTimer -= dt;
    if (this.reviewSampleTimer <= 0) {
      const sampleInterval =
        this.reviewSnapshots.length < 1800
          ? 0.05
          : this.reviewSnapshots.length < 2300
            ? 0.14
            : 0.28;
      this.reviewSampleTimer = sampleInterval;
      this.captureReviewSnapshot(false);
    }
  }

  private spawnTargetZone() {
    const pad = 68;
    const minPlayerDistSq = 220 * 220;
    const map = this.getActiveMap();
    const balls = this.balls;
    const ballCount = balls.length;
    let bestX = ARENA_WIDTH - clamp(this.playerX, pad, ARENA_WIDTH - pad);
    let bestY = ARENA_HEIGHT - clamp(this.playerY, pad, ARENA_HEIGHT - pad);
    if (map && !isPointClearInMap(bestX, bestY, 34, map)) {
      bestX = map.spawnX;
      bestY = map.spawnY;
    }
    let bestScore = -Infinity;

    for (let t = 0; t < 32; t++) {
      const cx = pad + this.rng() * (ARENA_WIDTH - pad * 2);
      const cy = pad + this.rng() * (ARENA_HEIGHT - pad * 2);
      if (map && !isPointClearInMap(cx, cy, 34, map)) continue;
      const dx = cx - this.playerX;
      const dy = cy - this.playerY;
      const distSq = dx * dx + dy * dy;
      if (distSq < minPlayerDistSq && t < 20) continue;

      let nearby = 0;
      for (let i = 0; i < ballCount; i++) {
        const b = balls[i];
        const bx = b.x - cx;
        const by = b.y - cy;
        if (bx * bx + by * by < 4096) {
          nearby += 1;
        }
      }
      const candidateScore = Math.sqrt(distSq) * 0.6 - nearby * 60 + this.rng() * 40;
      if (candidateScore > bestScore) {
        bestScore = candidateScore;
        bestX = cx;
        bestY = cy;
      }
    }

    this.zoneX = bestX;
    this.zoneY = bestY;
    this.zoneVx = 0;
    this.zoneVy = 0;
    this.zoneRadius = 22;
    this.zoneDuration = Math.max(4.4, 6.2 - this.zoneStreak * 0.12);
    this.zoneTimeLeft = this.zoneDuration;
    this.activeMarkType = 'zone';
    this.zoneActive = true;
  }

  private spawnBlueBall() {
    const pad = 54;
    const minPlayerDistSq = 210 * 210;
    const map = this.getActiveMap();
    const balls = this.balls;
    const ballCount = balls.length;
    let bestX = ARENA_WIDTH - clamp(this.playerX, pad, ARENA_WIDTH - pad);
    let bestY = ARENA_HEIGHT - clamp(this.playerY, pad, ARENA_HEIGHT - pad);
    if (map && !isPointClearInMap(bestX, bestY, 28, map)) {
      bestX = map.spawnX;
      bestY = map.spawnY;
    }
    let bestScore = -Infinity;

    for (let t = 0; t < 32; t++) {
      const cx = pad + this.rng() * (ARENA_WIDTH - pad * 2);
      const cy = pad + this.rng() * (ARENA_HEIGHT - pad * 2);
      if (map && !isPointClearInMap(cx, cy, 28, map)) continue;
      const dx = cx - this.playerX;
      const dy = cy - this.playerY;
      const distSq = dx * dx + dy * dy;
      if (distSq < minPlayerDistSq && t < 20) continue;

      let nearby = 0;
      for (let i = 0; i < ballCount; i++) {
        const b = balls[i];
        const bx = b.x - cx;
        const by = b.y - cy;
        if (bx * bx + by * by < 5776) {
          nearby += 1;
        }
      }
      const candidateScore = Math.sqrt(distSq) * 0.45 - nearby * 75 + this.rng() * 45;
      if (candidateScore > bestScore) {
        bestScore = candidateScore;
        bestX = cx;
        bestY = cy;
      }
    }

    const angleToPlayer = Math.atan2(this.playerY - bestY, this.playerX - bestX);
    const side = this.rng() < 0.5 ? 1 : -1;
    const moveAngle = angleToPlayer + side * (0.95 + (this.rng() - 0.5) * 0.65);
    const speed = 185 + this.rng() * 45 + Math.min(60, this.zoneStreak * 8);

    this.zoneX = bestX;
    this.zoneY = bestY;
    this.zoneVx = Math.cos(moveAngle) * speed;
    this.zoneVy = Math.sin(moveAngle) * speed;
    this.zoneRadius = 15;
    this.zoneDuration = Math.max(4.4, 6.2 - this.zoneStreak * 0.12);
    this.zoneTimeLeft = this.zoneDuration;
    this.activeMarkType = 'blue';
    this.zoneActive = true;
    this.blueBallsSpawned += 1;
  }

  private spawnKeyPrompt() {
    let pick: 'w' | 'a' | 's' | 'd' = KEY_PROMPTS[(this.rng() * 4) | 0];
    if (pick === this.keyLastChar) {
      const idx = KEY_PROMPTS.indexOf(pick);
      pick = KEY_PROMPTS[(idx + 1 + ((this.rng() * 3) | 0)) & 3];
    }
    this.keyPromptChar = pick;
    this.keyLastChar = pick;
    this.keyPromptDuration = Math.max(0.95, 1.65 - this.keysStreak * 0.07);
    this.keyPromptTimeLeft = this.keyPromptDuration;
    this.keyPromptActive = true;
  }

  private failKeyPrompt(reason: string, pressedKey?: string) {
    this.keysMissed += 1;
    this.keysStreak = 0;
    this.keyPromptTimeLeft = Math.max(0, this.keyPromptTimeLeft);
    this.endRun(null, reason, 'key', pressedKey ?? null);
  }

  private updateKeyPrompt(dt: number) {
    if (!this.keyPromptActive) {
      this.keyPromptRespawnTimer -= dt;
      if (this.keyPromptRespawnTimer <= 0) {
        this.spawnKeyPrompt();
      }
      return;
    }

    this.keyPromptTimeLeft -= dt;
    if (this.keyPromptTimeLeft <= 0) {
      this.failKeyPrompt(`Missed Key (${this.keyPromptChar.toUpperCase()})`);
    }
  }

  private updateTargetZone(dt: number) {
    if (!this.zoneActive) {
      this.zoneRespawnTimer -= dt;
      if (this.zoneRespawnTimer <= 0) {
        if (this.nextMarkType === 'blue') {
          this.spawnBlueBall();
        } else {
          this.spawnTargetZone();
        }
      }
      return;
    }

    if (this.activeMarkType === 'blue') {
      const r = this.zoneRadius;
      this.zoneX += this.zoneVx * dt;
      this.zoneY += this.zoneVy * dt;
      if (this.zoneX - r < 8 && this.zoneVx < 0) {
        this.zoneX = r + 8;
        this.zoneVx = -this.zoneVx;
      } else if (this.zoneX + r > ARENA_WIDTH - 8 && this.zoneVx > 0) {
        this.zoneX = ARENA_WIDTH - r - 8;
        this.zoneVx = -this.zoneVx;
      }
      if (this.zoneY - r < 8 && this.zoneVy < 0) {
        this.zoneY = r + 8;
        this.zoneVy = -this.zoneVy;
      } else if (this.zoneY + r > ARENA_HEIGHT - 8 && this.zoneVy > 0) {
        this.zoneY = ARENA_HEIGHT - r - 8;
        this.zoneVy = -this.zoneVy;
      }
      const map = this.getActiveMap();
      if (map && resolveCircleMapCollisionInto(this.zoneX, this.zoneY, r, map, this.colOut)) {
        this.zoneX = this.colOut.x;
        this.zoneY = this.colOut.y;
        const nx = this.colOut.nx;
        const ny = this.colOut.ny;
        const vn = this.zoneVx * nx + this.zoneVy * ny;
        if (vn < 0) {
          this.zoneVx -= 2 * vn * nx;
          this.zoneVy -= 2 * vn * ny;
        }
      }
    }

    const dx = this.playerX - this.zoneX;
    const dy = this.playerY - this.zoneY;
    const touchR = PLAYER_RADIUS + this.zoneRadius;
    if (dx * dx + dy * dy <= touchR * touchR) {
      const wasBlue = this.activeMarkType === 'blue';
      const timeLeft = Math.max(0, this.zoneTimeLeft);
      const fracLeft = clamp(this.zoneTimeLeft / this.zoneDuration, 0, 1);
      this.zoneActive = false;
      this.activeMarkType = 'none';
      this.nextMarkType = wasBlue ? 'zone' : 'blue';
      this.zonesHit += 1;
      this.zoneStreak += 1;
      this.zoneRespawnTimer = Math.max(0.8, 1.15 - this.zoneStreak * 0.03);
      if (this.adaptiveEnabled) {
        this.adaptiveLiveOffset = clamp(this.adaptiveLiveOffset + 0.85, -4, 48);
      }
      this.recordReviewEvent(wasBlue ? 'blue_hit' : 'zone_hit', timeLeft, fracLeft);
      if (wasBlue) {
        soundEngine.playBlueHit(this.zoneStreak);
      } else {
        soundEngine.playZoneHit(this.zoneStreak);
      }
      this.pushHud(false);
      return;
    }

    this.zoneTimeLeft -= dt;
    if (this.zoneTimeLeft <= 0) {
      const wasBlue = this.activeMarkType === 'blue';
      this.zoneTimeLeft = 0;
      this.zonesMissed += 1;
      this.zoneStreak = 0;
      this.endRun(null, wasBlue ? 'Missed Blue Orb' : 'Missed Zone', wasBlue ? 'orb' : 'zone');
    }
  }

  private updateAttract(dt: number) {
    this.attractSpawnTimer -= dt;
    if (this.attractSpawnTimer <= 0 && this.balls.length < 18) {
      this.attractSpawnTimer = 0.42;
      this.balls.push(this.populateEdgeBall(this.allocBall(), 'standard', 0.78));
    }

    const map = this.getActiveMap();
    const baseCx = map ? map.spawnX : ARENA_WIDTH / 2;
    const baseCy = map ? map.spawnY : ARENA_HEIGHT / 2;
    const t = this.cosmicTime;
    movePlayerWithMapCollisionInto(
      this.playerX,
      this.playerY,
      baseCx + Math.sin(t * 0.65) * 28,
      baseCy + Math.sin(t * 1.3) * 16,
      PLAYER_RADIUS,
      map,
      this.pointOut,
    );
    this.playerX = this.pointOut.x;
    this.playerY = this.pointOut.y;

    const col = this.colOut;
    const balls = this.balls;
    for (let i = balls.length - 1; i >= 0; i--) {
      const b = balls[i];
      b.prevX = b.x;
      b.prevY = b.y;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.age += dt;
      if (
        !b.hasEntered &&
        b.x > b.radius &&
        b.x < ARENA_WIDTH - b.radius &&
        b.y > b.radius &&
        b.y < ARENA_HEIGHT - b.radius
      ) {
        b.hasEntered = true;
      }
      if (map && b.hasEntered && b.age < 7) {
        if (resolveCircleMapCollisionInto(b.x, b.y, b.radius, map, col)) {
          b.x = col.x;
          b.y = col.y;
          const vn = b.vx * col.nx + b.vy * col.ny;
          if (vn < 0) {
            b.vx -= 2 * vn * col.nx;
            b.vy -= 2 * vn * col.ny;
          }
        }
      }
      if (b.x < -80 || b.x > ARENA_WIDTH + 80 || b.y < -80 || b.y > ARENA_HEIGHT + 80) {
        this.recycleBallAt(i);
      }
    }
    this.resolveBallOverlaps();
  }

  private updateTelegraphs(dt: number) {
    const tgs = this.telegraphs;
    for (let i = tgs.length - 1; i >= 0; i--) {
      const tg = tgs[i];
      tg.elapsed += dt;
      if (tg.elapsed >= tg.duration) {
        const b = this.allocBall();
        b.id = this.nextId++;
        this.assignArchetype(b, tg.archetype);
        b.x = tg.x;
        b.y = tg.y;
        b.prevX = tg.x;
        b.prevY = tg.y;
        b.vx = tg.dirX * tg.speed;
        b.vy = tg.dirY * tg.speed;
        b.radius = tg.radius;
        b.age = 0;
        b.maxAge = 14;
        b.grazed = false;
        b.originX = tg.x;
        b.originY = tg.y;
        b.dirX = tg.dirX;
        b.dirY = tg.dirY;
        b.perpX = -tg.dirY;
        b.perpY = tg.dirX;
        b.baseSpeed = tg.speed;
        b.waveAmp = 0;
        b.waveFreq = 0;
        b.wavePhase = 0;
        b.bouncesLeft = tg.bouncesLeft;
        b.splitAtAge = 0;
        b.hasSplit = false;
        b.phaseState = 0;
        b.phaseTimer = 0;
        b.turnRate = 0;
        b.hasEntered = false;
        b.isDanger = b._archId === ARCH_SNIPER || b._archId === ARCH_SEEKER;
        this.balls.push(b);
        this.removeTelegraphAt(i);
      }
    }
  }

  private updateBalls(dt: number): InternalBall | null {
    const canCollide = this.spawnGraceTimer <= 0;
    const invDt = 1 / dt;
    const px = this.playerX;
    const py = this.playerY;
    const activeMap = this.getActiveMap();
    const col = this.colOut;
    const balls = this.balls;
    let nearbyCount = 0;

    for (let i = balls.length - 1; i >= 0; i--) {
      const b = balls[i];
      const arch = b._archId;
      b.prevX = b.x;
      b.prevY = b.y;
      b.age += dt;

      if (arch === ARCH_WEAVER) {
        const dist = b.baseSpeed * b.age;
        const offset = Math.sin(b.age * b.waveFreq + b.wavePhase) * b.waveAmp;
        b.x = b.originX + b.dirX * dist + b.perpX * offset;
        b.y = b.originY + b.dirY * dist + b.perpY * offset;
        b.vx = (b.x - b.prevX) * invDt;
        b.vy = (b.y - b.prevY) * invDt;
      } else if (arch === ARCH_ORBITER) {
        const ang = b.turnRate * dt;
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        const nvx = b.vx * cos - b.vy * sin;
        const nvy = b.vx * sin + b.vy * cos;
        b.vx = nvx;
        b.vy = nvy;
        b.x += nvx * dt;
        b.y += nvy * dt;
      } else if (arch === ARCH_CHARGER) {
        if (b.phaseState === 0) {
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          if (
            b.age >= b.phaseTimer &&
            b.x > 46 &&
            b.x < ARENA_WIDTH - 46 &&
            b.y > 46 &&
            b.y < ARENA_HEIGHT - 46
          ) {
            b.phaseState = 1;
            b.phaseTimer = 0.48;
            b.vx = 0;
            b.vy = 0;
            const dx = px - b.x;
            const dy = py - b.y;
            const len = Math.sqrt(dx * dx + dy * dy) || 1;
            b.dirX = dx / len;
            b.dirY = dy / len;
            soundEngine.playTelegraph();
          }
        } else if (b.phaseState === 1) {
          b.phaseTimer -= dt;
          if (b.phaseTimer > 0.22) {
            const dx = px - b.x;
            const dy = py - b.y;
            const len = Math.sqrt(dx * dx + dy * dy) || 1;
            b.dirX = dx / len;
            b.dirY = dy / len;
          }
          if (b.phaseTimer <= 0) {
            b.phaseState = 2;
            const lungeSpeed = b.baseSpeed * 2.35;
            b.vx = b.dirX * lungeSpeed;
            b.vy = b.dirY * lungeSpeed;
          }
        } else {
          b.x += b.vx * dt;
          b.y += b.vy * dt;
        }
      } else if (arch === ARCH_MINE) {
        if (b.phaseState === 0) {
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          if (
            b.age >= b.splitAtAge &&
            b.x > 64 &&
            b.x < ARENA_WIDTH - 64 &&
            b.y > 64 &&
            b.y < ARENA_HEIGHT - 64
          ) {
            b.phaseState = 1;
            b.phaseTimer = 1.05;
            b.vx *= 0.2;
            b.vy *= 0.2;
          }
        } else {
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.phaseTimer -= dt;
          if (b.phaseTimer <= 0) {
            const mx = b.x;
            const my = b.y;
            this.recycleBallAt(i);
            this.detonateMine(mx, my);
            continue;
          }
        }
      } else {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      }

      if (
        !b.hasEntered &&
        b.x > b.radius &&
        b.x < ARENA_WIDTH - b.radius &&
        b.y > b.radius &&
        b.y < ARENA_HEIGHT - b.radius
      ) {
        b.hasEntered = true;
      }

      if (arch === ARCH_BOUNCER && b.hasEntered && b.bouncesLeft > 0) {
        let bounced = false;
        if (b.x - b.radius < 0 && b.vx < 0) {
          b.x = b.radius;
          b.vx = -b.vx;
          bounced = true;
        } else if (b.x + b.radius > ARENA_WIDTH && b.vx > 0) {
          b.x = ARENA_WIDTH - b.radius;
          b.vx = -b.vx;
          bounced = true;
        }
        if (b.y - b.radius < 0 && b.vy < 0) {
          b.y = b.radius;
          b.vy = -b.vy;
          bounced = true;
        } else if (b.y + b.radius > ARENA_HEIGHT && b.vy > 0) {
          b.y = ARENA_HEIGHT - b.radius;
          b.vy = -b.vy;
          bounced = true;
        }

        if (bounced) {
          b.bouncesLeft -= 1;
          soundEngine.playBounce();
        }
      }

      // Solid balls bounce cleanly off procedural dungeon walls; phasing threats pass straight through
      if (
        activeMap &&
        b.hasEntered &&
        b._solid === 1 &&
        (arch === ARCH_BOUNCER ? b.bouncesLeft > 0 : b.age < b.maxAge * 0.65)
      ) {
        if (resolveCircleMapCollisionInto(b.x, b.y, b.radius, activeMap, col)) {
          b.x = col.x;
          b.y = col.y;
          const vn = b.vx * col.nx + b.vy * col.ny;
          if (vn < 0) {
            b.vx -= 2 * vn * col.nx;
            b.vy -= 2 * vn * col.ny;
            if (arch === ARCH_BOUNCER) {
              b.bouncesLeft -= 1;
              soundEngine.playBounce();
            }
          }
        }
      }

      if (
        arch === ARCH_SPLITTER &&
        !b.hasSplit &&
        b.age >= b.splitAtAge &&
        b.x > 65 &&
        b.x < ARENA_WIDTH - 65 &&
        b.y > 65 &&
        b.y < ARENA_HEIGHT - 65
      ) {
        b.hasSplit = true;
        const sx = b.x;
        const sy = b.y;
        const svx = b.vx;
        const svy = b.vy;
        this.recycleBallAt(i);
        this.splitBall(sx, sy, svx, svy);
        continue;
      }

      if (
        b.age > b.maxAge ||
        b.x < -EXIT_MARGIN ||
        b.x > ARENA_WIDTH + EXIT_MARGIN ||
        b.y < -EXIT_MARGIN ||
        b.y > ARENA_HEIGHT + EXIT_MARGIN
      ) {
        this.recycleBallAt(i);
        continue;
      }
    }

    this.resolveBallOverlaps();

    const ppx = this.playerPrevX;
    const ppy = this.playerPrevY;
    const pmx = px - ppx;
    const pmy = py - ppy;
    const moveDistSq = pmx * pmx + pmy * pmy;
    const doPlayerSweep = !this.skipPlayerSweep && moveDistSq > 1e-4;
    this.skipPlayerSweep = false;
    this.hasSweptHitPoint = false;

    // Slight curve grace only on modest fast arcs (28–120px); zero extra mercy on huge teleports
    const extraCurveGrace =
      doPlayerSweep && moveDistSq > 28 * 28 && moveDistSq <= 120 * 120 ? 1.0 : 0;

    let hitBall: InternalBall | null = null;
    let earliestT = Infinity;
    let bestHitPx = px;
    let bestHitPy = py;
    let bestHitBx = 0;
    let bestHitBy = 0;

    const polyOut: PolySweepOut = { dist: 0, t: 1 };
    const hitGrace = HIT_FORGIVENESS + extraCurveGrace;

    const postCount = balls.length;
    for (let i = postCount - 1; i >= 0; i--) {
      const b = balls[i];
      const arch = b._archId;
      let dSq: number;
      let hitT = 1;
      let isHit = false;
      let isGraze = false;

      if (arch === ARCH_SNIPER || arch === ARCH_CHARGER) {
        const rx0 = (doPlayerSweep ? ppx : px) - b.prevX;
        const ry0 = (doPlayerSweep ? ppy : py) - b.prevY;
        const rx1 = px - b.x;
        const ry1 = py - b.y;
        const r = b.radius;

        if (arch === ARCH_SNIPER) {
          const len = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
          const cos = b.vx / len;
          const sin = b.vy / len;
          const wingBack = -r * 0.3;
          const wingSide = r * 0.85;
          sweptMinDistToQuadInto(
            rx0,
            ry0,
            rx1,
            ry1,
            cos * r * 1.65,
            sin * r * 1.65,
            cos * wingBack - sin * wingSide,
            sin * wingBack + cos * wingSide,
            -cos * r * 1.35,
            -sin * r * 1.35,
            cos * wingBack + sin * wingSide,
            sin * wingBack - cos * wingSide,
            polyOut,
          );
        } else {
          // Exact axis-aligned diamond matching charger sprite
          sweptMinDistToQuadInto(rx0, ry0, rx1, ry1, 0, -r, r, 0, 0, r, -r, 0, polyOut);
        }

        const shapeDist = polyOut.dist;
        hitT = polyOut.t;
        dSq = shapeDist * shapeDist;
        const polyHitDist = PLAYER_RADIUS - hitGrace;
        const polyGrazeDist = PLAYER_RADIUS + GRAZE_MARGIN;
        isHit = shapeDist <= polyHitDist;
        isGraze = !isHit && shapeDist <= polyGrazeDist;
      } else {
        const effR =
          arch === ARCH_SPLITTER
            ? getSplitterVisualRadius(b.radius, b.age, b.splitAtAge)
            : b.radius;
        const hitRadius = PLAYER_RADIUS + effR - hitGrace;
        const hitRadiusSq = hitRadius * hitRadius;

        if (doPlayerSweep) {
          // Exact relative-motion closest approach between player(prev->cur) and ball(prev->cur)
          const bmx = b.x - b.prevX;
          const bmy = b.y - b.prevY;
          const rx = ppx - b.prevX;
          const ry = ppy - b.prevY;
          const rvx = pmx - bmx;
          const rvy = pmy - bmy;
          const rvLenSq = rvx * rvx + rvy * rvy;
          const tRaw = rvLenSq > 1e-6 ? -(rx * rvx + ry * rvy) / rvLenSq : 0;
          hitT = tRaw < 0 ? 0 : tRaw > 1 ? 1 : tRaw;
          const cx = rx + rvx * hitT;
          const cy = ry + rvy * hitT;
          dSq = cx * cx + cy * cy;
        } else {
          dSq = distSqPointToSegment(px, py, b.prevX, b.prevY, b.x, b.y);
        }

        const grazeRadius = PLAYER_RADIUS + effR + GRAZE_MARGIN;
        isHit = dSq <= hitRadiusSq;
        isGraze = !isHit && dSq <= grazeRadius * grazeRadius;
      }

      if (dSq <= CROWD_RADIUS_SQ && b.hasEntered) {
        nearbyCount += 1;
      }

      if (canCollide && isHit && hitT < earliestT) {
        earliestT = hitT;
        hitBall = b;
        if (doPlayerSweep) {
          bestHitPx = ppx + pmx * hitT;
          bestHitPy = ppy + pmy * hitT;
          bestHitBx = b.prevX + (b.x - b.prevX) * hitT;
          bestHitBy = b.prevY + (b.y - b.prevY) * hitT;
        }
      }

      if (!b.grazed && b.hasEntered && canCollide && isGraze) {
        b.grazed = true;
        this.registerGraze();
      }
    }

    this.crowdCount = nearbyCount;
    if (hitBall) {
      if (doPlayerSweep) {
        this.hasSweptHitPoint = true;
        this.lastHitPlayerX = bestHitPx;
        this.lastHitPlayerY = bestHitPy;
        this.lastHitBallX = bestHitBx;
        this.lastHitBallY = bestHitBy;
      }
      return hitBall;
    }
    return null;
  }

  /**
   * Solid balls (standard, bouncer, splitter, mine) bounce cleanly off each other.
   * Uses insertion-sorted X sweep-and-prune over a reusable Int16Array + single-sqrt
   * speed normalization (zero heap allocations, exact collision equivalence).
   */
  private resolveBallOverlaps() {
    const balls = this.balls;
    const count = balls.length;
    if (count < 2) return;

    let indices = this.solidIndices;
    if (count > indices.length) {
      indices = new Int16Array(Math.max(count, indices.length * 2));
      this.solidIndices = indices;
    }

    let solidCount = 0;
    let maxSolidR = 0;
    for (let i = 0; i < count; i++) {
      const b = balls[i];
      if (b._solid === 1) {
        indices[solidCount++] = i;
        if (b.radius > maxSolidR) maxSolidR = b.radius;
      }
    }
    if (solidCount < 2) return;

    // Insertion sort solid indices by x coordinate (fast on small/coherent sets, zero GC)
    for (let i = 1; i < solidCount; i++) {
      const keyIdx = indices[i];
      const keyX = balls[keyIdx].x;
      let j = i - 1;
      while (j >= 0 && balls[indices[j]].x > keyX) {
        indices[j + 1] = indices[j];
        j--;
      }
      indices[j + 1] = keyIdx;
    }

    const maxReachPad = maxSolidR + 1.5;
    for (let i = 0; i < solidCount; i++) {
      const a = balls[indices[i]];
      const ax = a.x;
      const ay = a.y;
      const ar = a.radius;
      const xLimit = ax + ar + maxReachPad;

      for (let j = i + 1; j < solidCount; j++) {
        const b = balls[indices[j]];
        const dx = b.x - ax;
        if (b.x > xLimit) break;

        const minDist = ar + b.radius + 1.5;
        if (dx >= minDist) continue;
        const dy = b.y - ay;
        if (dy >= minDist || dy <= -minDist) continue;

        const dSq = dx * dx + dy * dy;
        if (dSq >= minDist * minDist) continue;

        let nx = 1;
        let ny = 0;
        let dist = 0;
        if (dSq > 1e-6) {
          dist = Math.sqrt(dSq);
          nx = dx / dist;
          ny = dy / dist;
        }
        const push = (minDist - dist) * 0.5;
        const pushX = nx * push;
        const pushY = ny * push;

        a.x -= pushX;
        a.y -= pushY;
        b.x += pushX;
        b.y += pushY;

        const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (vn < 0) {
          const speedSqA = a.vx * a.vx + a.vy * a.vy;
          a.vx += vn * nx;
          a.vy += vn * ny;
          const newSpeedSqA = a.vx * a.vx + a.vy * a.vy;
          if (newSpeedSqA > 1e-6 && speedSqA > 1e-6) {
            const s = Math.sqrt(speedSqA / newSpeedSqA);
            a.vx *= s;
            a.vy *= s;
          }

          const speedSqB = b.vx * b.vx + b.vy * b.vy;
          b.vx -= vn * nx;
          b.vy -= vn * ny;
          const newSpeedSqB = b.vx * b.vx + b.vy * b.vy;
          if (newSpeedSqB > 1e-6 && speedSqB > 1e-6) {
            const s = Math.sqrt(speedSqB / newSpeedSqB);
            b.vx *= s;
            b.vy *= s;
          }
        }
      }
    }
  }

  private registerGraze() {
    this.grazes += 1;
    this.grazeStreak += 1;
    this.grazeStreakTimer = 2.2;

    if (this.mode !== 'classic' && this.dashCooldownRemaining > 0) {
      this.dashCooldownRemaining = Math.max(
        0,
        this.dashCooldownRemaining - GRAZE_COOLDOWN_REDUCTION,
      );
    }

    if (this.adaptiveEnabled) {
      this.adaptiveLiveOffset = clamp(this.adaptiveLiveOffset + 0.65, -4, 48);
    }

    // Compute closest clearance at graze moment for run review classification
    let minGap = 18;
    const balls = this.balls;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      const dx = b.x - this.playerX;
      const dy = b.y - this.playerY;
      const gap = Math.sqrt(dx * dx + dy * dy) - (PLAYER_RADIUS + b.radius);
      if (gap < minGap) minGap = gap;
    }
    this.recordReviewEvent('graze', Math.max(1, minGap), this.grazeStreak);

    soundEngine.playGraze(this.grazeStreak);
  }

  private splitBall(x: number, y: number, vx: number, vy: number) {
    soundEngine.playSplit();
    const speed = Math.min(2.4, this.cachedSpeedMult);
    const baseAngle = Math.atan2(vy, vx);

    for (let i = 0; i < SHARD_OFFSETS.length; i++) {
      const ang = baseAngle + SHARD_OFFSETS[i];
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const spd = (175 + Math.random() * 25) * speed;
      const b = this.allocBall();
      b.id = this.nextId++;
      this.assignArchetype(b, 'shard');
      b.x = x;
      b.y = y;
      b.prevX = x;
      b.prevY = y;
      b.vx = cos * spd;
      b.vy = sin * spd;
      b.radius = 7.5;
      b.age = 0;
      b.maxAge = 9;
      b.grazed = false;
      b.originX = x;
      b.originY = y;
      b.dirX = cos;
      b.dirY = sin;
      b.perpX = -sin;
      b.perpY = cos;
      b.baseSpeed = spd;
      b.waveAmp = 0;
      b.waveFreq = 0;
      b.wavePhase = 0;
      b.bouncesLeft = 0;
      b.splitAtAge = 0;
      b.hasSplit = true;
      b.phaseState = 0;
      b.phaseTimer = 0;
      b.turnRate = 0;
      b.hasEntered = true;
      b.isDanger = false;
      this.balls.push(b);
    }
  }

  private handleCollision(killer: InternalBall) {
    this.endRun(killer, null, 'ball');
  }

  private endRun(
    killer: InternalBall | null,
    failReason: string | null,
    cause: 'ball' | 'orb' | 'zone' | 'key',
    pressedKey: string | null = null,
  ) {
    this.state = 'GAME_OVER';
    this.killedBy = killer ? killer.archetype : null;
    this.killerBallId = killer ? killer.id : null;
    this.failReason = failReason;
    this.deathCause = cause;
    this.deathPressedKey = pressedKey;
    this.deathTimer = 0;
    this.deathMomentActive = true;
    this.deathRecordFinalized = false;

    if (killer) {
      if (this.hasSweptHitPoint) {
        this.playerX = this.lastHitPlayerX;
        this.playerY = this.lastHitPlayerY;
        killer.x = this.lastHitBallX;
        killer.y = this.lastHitBallY;
      }
      const dx = killer.x - this.playerX;
      const dy = killer.y - this.playerY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 0.001) {
        const t = PLAYER_RADIUS / (PLAYER_RADIUS + killer.radius);
        this.deathImpactX = this.playerX + dx * t;
        this.deathImpactY = this.playerY + dy * t;
      } else {
        this.deathImpactX = this.playerX;
        this.deathImpactY = this.playerY;
      }
      const vLen = Math.sqrt(killer.vx * killer.vx + killer.vy * killer.vy);
      if (vLen > 2) {
        this.deathSlashAngle = Math.atan2(killer.vy, killer.vx);
        this.deathKillerOriginX = killer.x - (killer.vx / vLen) * 185;
        this.deathKillerOriginY = killer.y - (killer.vy / vLen) * 185;
      } else {
        this.deathSlashAngle = Math.atan2(dy || -1, dx || 1);
        this.deathKillerOriginX = killer.x;
        this.deathKillerOriginY = killer.y;
      }
    } else if (cause === 'orb' || cause === 'zone') {
      this.deathImpactX = this.zoneX;
      this.deathImpactY = this.zoneY;
      this.deathSlashAngle = Math.atan2(this.zoneY - this.playerY, this.zoneX - this.playerX);
      this.deathKillerOriginX = this.playerX;
      this.deathKillerOriginY = this.playerY;
    } else {
      this.deathImpactX = this.playerX;
      this.deathImpactY = this.playerY;
      this.deathSlashAngle = -0.38;
      this.deathKillerOriginX = this.playerX;
      this.deathKillerOriginY = this.playerY;
    }

    this.deathRenderer.build(
      this.deathImpactX,
      this.deathImpactY,
      this.deathSlashAngle,
      this.elapsed,
    );
    this.needsRender = true;
    soundEngine.playHit();
    this.render();

    const isAdaptive = this.adaptiveEnabled;
    let tierName: string;
    let tierIndex: number;
    if (isAdaptive) {
      const ap = computeAdaptiveParamsInto(
        this.getEffectiveRating(),
        this.elapsed,
        this.adaptiveScratch,
      );
      tierName = ap.tierName;
      tierIndex = ap.tierIndex;
    } else {
      const tr = getTierForTimeInto(this.elapsed, this.mode, this.tierScratch);
      tierName = tr.tier.name;
      tierIndex = tr.tier.index;
    }

    const finalScore = Number(this.elapsed.toFixed(1));
    const iqScore = calculateIqScore({
      elapsed: this.elapsed,
      grazes: this.grazes,
      tierIndex,
      dashUses: this.dashUses,
      mode: this.mode,
    });

    this.isNewBest = !this.dailyChallenge && finalScore > this.bestScores[this.mode];
    if (this.isNewBest) {
      this.bestScores[this.mode] = finalScore;
    }

    const deathLabel =
      failReason ??
      (killer
        ? `Hit by ${killer.archetype === 'shard' ? 'Shard' : ARCHETYPE_META[killer.archetype].name}`
        : 'Run Ended');
    const deathSnapIdx = this.captureReviewSnapshot(true);
    this.reviewEvents.push({
      t: Number(this.elapsed.toFixed(3)),
      type: 'death',
      killerId: killer?.id,
      snapshotIndex: deathSnapIdx,
    });
    this.lastRunAnalysis = buildRunAnalysis({
      mode: this.mode,
      adaptive: isAdaptive,
      score: finalScore,
      tierName,
      map: this.getActiveMap(),
      failLabel: deathLabel,
      grazes: this.grazes,
      zonesHit: this.zonesHit,
      keysHit: this.keysHit,
      snapshots: this.reviewSnapshots,
      events: this.reviewEvents,
    });

    this.callbacks.onGameOver({
      mode: this.mode,
      adaptive: isAdaptive,
      score: finalScore,
      iqScore,
      grazes: this.grazes,
      zonesHit: this.zonesHit,
      keysHit: this.keysHit,
      blueBallsSpawned: this.blueBallsSpawned,
      tierName,
      killedBy: killer ? killer.archetype : null,
      failReason,
      mapName: this.getActiveMap()?.name ?? null,
      dailyDateKey: this.dailyChallenge?.dateKey ?? null,
      dailyTitle: this.dailyChallenge?.title ?? null,
    });

    this.pushHud(true);
  }

  public getLastRunAnalysis(): RunAnalysis | null {
    return this.lastRunAnalysis;
  }

  private captureReviewSnapshot(isDeath: boolean): number {
    // Allow up to 2600 frames (~90s at 20Hz + adaptive tail beyond 90s)
    if (!isDeath && this.reviewSnapshots.length >= 2600) {
      return this.reviewSnapshots.length - 1;
    }

    const balls = this.balls;
    const len = balls.length;
    let nearestDist = 999;
    let nearCount = 0;
    const snapBalls: SnapshotBall[] = [];
    const maxSnapBalls = 60;

    for (let i = 0; i < len; i++) {
      const b = balls[i];
      const dx = b.x - this.playerX;
      const dy = b.y - this.playerY;
      const gap = Math.sqrt(dx * dx + dy * dy) - (PLAYER_RADIUS + b.radius);
      if (gap < nearestDist) nearestDist = gap;
      if (gap < 115) nearCount += 1;
      if (snapBalls.length < maxSnapBalls && b.x > -32 && b.x < ARENA_WIDTH + 32 && b.y > -32 && b.y < ARENA_HEIGHT + 32) {
        snapBalls.push({
          id: b.id,
          x: Math.round(b.x * 10) / 10,
          y: Math.round(b.y * 10) / 10,
          vx: Math.round(b.vx),
          vy: Math.round(b.vy),
          r: b.radius,
          arch: b.archetype,
          bounces: b.archetype === 'bouncer' ? b.bouncesLeft : undefined,
        });
      }
    }

    const wallDist = Math.min(
      this.playerX,
      ARENA_WIDTH - this.playerX,
      this.playerY,
      ARENA_HEIGHT - this.playerY,
    );

    let evalScore = 0;
    if (isDeath) {
      evalScore = -100;
    } else {
      const spaceTerm = clamp((nearestDist - 42) * 1.15, -72, 62);
      const crowdPenalty = Math.min(48, nearCount * 11 + Math.max(0, len - 12) * 1.8);
      const wallPenalty = wallDist < 55 ? (55 - wallDist) * 0.45 : 0;
      const timerPenalty =
        (this.zoneActive && this.zoneTimeLeft < 1.2 ? (1.2 - this.zoneTimeLeft) * 18 : 0) +
        (this.keyPromptActive && this.keyPromptTimeLeft < 0.45 ? (0.45 - this.keyPromptTimeLeft) * 42 : 0);
      const warnPenalty = this.waveWarnings.length > 0 ? 12 : 0;
      evalScore = Math.round(clamp(spaceTerm + 28 - crowdPenalty - wallPenalty - timerPenalty - warnPenalty, -95, 95));
    }

    const warnings: SnapshotWarning[] = [];
    for (let i = 0; i < this.waveWarnings.length; i++) {
      const w = this.waveWarnings[i];
      if (w.elapsed < w.duration + 0.15) {
        warnings.push({
          edge: w.edge,
          start: w.start,
          end: w.end,
          gapStart: w.gapStart,
          gapEnd: w.gapEnd,
          progress: w.duration > 0 ? clamp(w.elapsed / w.duration, 0, 1) : 1,
        });
      }
    }

    const snap: RunSnapshot = {
      t: Number(this.elapsed.toFixed(3)),
      px: Math.round(this.playerX * 10) / 10,
      py: Math.round(this.playerY * 10) / 10,
      dashActive: this.dashTimer > 0,
      balls: snapBalls,
      zone: this.zoneActive
        ? {
            x: Math.round(this.zoneX),
            y: Math.round(this.zoneY),
            r: this.zoneRadius,
            kind: this.activeMarkType === 'blue' ? 'blue' : 'zone',
            frac: this.zoneDuration > 0 ? clamp(this.zoneTimeLeft / this.zoneDuration, 0, 1) : 1,
          }
        : null,
      keyChar: this.keyPromptActive ? this.keyPromptChar : null,
      keyFrac:
        this.keyPromptActive && this.keyPromptDuration > 0
          ? clamp(this.keyPromptTimeLeft / this.keyPromptDuration, 0, 1)
          : undefined,
      warnings,
      evalScore,
      nearestDist: nearestDist === 999 ? 200 : Math.max(0, nearestDist),
      activeThreats: len + this.telegraphs.length,
    };

    this.reviewSnapshots.push(snap);
    return this.reviewSnapshots.length - 1;
  }

  private recordReviewEvent(
    type: RawTelemetryEvent['type'],
    value?: number,
    extra?: number,
    label?: string,
    nearWall?: boolean,
  ) {
    if (this.state !== 'PLAYING') return;
    const snapIdx = this.captureReviewSnapshot(false);
    this.reviewEvents.push({
      t: Number(this.elapsed.toFixed(3)),
      type,
      value,
      extra,
      label,
      nearWall,
      snapshotIndex: snapIdx,
    });
  }

  private showWaveBanner(text: string) {
    this.waveBanner = text;
    this.waveBannerTimer = 2.4;
    if (text.startsWith('Wave · ')) {
      const waveName = text.slice(7);
      this.activeWaveSurvivalName = waveName;
      this.activeWaveSurvivalTimer = 2.15;
      this.recordReviewEvent('wave_start', undefined, undefined, waveName);
    }
  }

  private spawnByArchetype(archetype: BallArchetype, speedMult: number) {
    switch (archetype) {
      case 'seeker':
        this.spawnTelegraphedSeeker(this.playerX, this.playerY, false);
        break;
      case 'weaver':
        this.spawnWeaverBall(speedMult);
        break;
      case 'bouncer':
        this.spawnBouncerBall(speedMult);
        break;
      case 'splitter':
        this.spawnSplitterBall(speedMult);
        break;
      case 'sniper':
        this.spawnSniperTelegraph(speedMult);
        break;
      case 'charger':
        this.spawnChargerBall(speedMult);
        break;
      case 'orbiter':
        this.spawnOrbiterBall(speedMult);
        break;
      case 'mine':
        this.spawnMineBall(speedMult);
        break;
      default:
        this.spawnStandardBall(false);
        break;
    }
  }

  private detonateMine(x: number, y: number) {
    soundEngine.playSplit();
    const speed = Math.min(2.25, this.cachedSpeedMult);
    const offset = Math.random() * TWO_PI;
    for (let i = 0; i < 6; i++) {
      const ang = offset + (TWO_PI * i) / 6;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const spd = 165 * speed;
      const s = this.allocBall();
      s.id = this.nextId++;
      this.assignArchetype(s, 'shard');
      s.x = x;
      s.y = y;
      s.prevX = x;
      s.prevY = y;
      s.vx = cos * spd;
      s.vy = sin * spd;
      s.radius = 7.2;
      s.age = 0;
      s.maxAge = 8;
      s.grazed = false;
      s.originX = x;
      s.originY = y;
      s.dirX = cos;
      s.dirY = sin;
      s.perpX = -sin;
      s.perpY = cos;
      s.baseSpeed = spd;
      s.waveAmp = 0;
      s.waveFreq = 0;
      s.wavePhase = 0;
      s.bouncesLeft = 0;
      s.splitAtAge = 0;
      s.hasSplit = true;
      s.phaseState = 0;
      s.phaseTimer = 0;
      s.turnRate = 0;
      s.hasEntered = true;
      s.isDanger = false;
      this.balls.push(s);
    }
  }

  private spawnChargerBall(speedMult: number) {
    const b = this.populateEdgeBall(this.allocBall(), 'charger', speedMult * 0.85);
    b.radius = 12;
    b.phaseState = 0;
    b.phaseTimer = 0.65 + Math.random() * 0.35;
    b.maxAge = 10;
    this.balls.push(b);
  }

  private spawnOrbiterBall(speedMult: number) {
    const b = this.populateEdgeBall(this.allocBall(), 'orbiter', speedMult * 0.9);
    b.radius = 11.5;
    const cross = b.vx * (this.playerY - b.y) - b.vy * (this.playerX - b.x);
    const sign = cross >= 0 ? 1 : -1;
    b.turnRate = sign * (0.9 + Math.random() * 0.5);
    b.maxAge = 12;
    this.balls.push(b);
  }

  private spawnMineBall(speedMult: number) {
    const b = this.populateEdgeBall(this.allocBall(), 'mine', speedMult * 0.58);
    b.radius = 13.5;
    b.splitAtAge = 0.9 + Math.random() * 0.7;
    b.phaseState = 0;
    b.phaseTimer = 0;
    b.maxAge = 14;
    this.balls.push(b);
  }

  private isSpawnClear(x: number, y: number, radius: number): boolean {
    const balls = this.balls;
    for (let i = 0; i < balls.length; i++) {
      const other = balls[i];
      const minDist = radius + other.radius + 6;
      const dx = x - other.x;
      const dy = y - other.y;
      if (dx * dx + dy * dy < minDist * minDist) {
        return false;
      }
    }
    return true;
  }

  private pickLeastOccupiedTargetInto(out: Point2DOut) {
    const counts = this.sectorCounts;
    counts.fill(0);

    const cellW = ARENA_WIDTH / 4;
    const cellH = ARENA_HEIGHT / 3;
    const balls = this.balls;

    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (b.x >= 0 && b.x < ARENA_WIDTH && b.y >= 0 && b.y < ARENA_HEIGHT) {
        const cx = clamp((b.x / cellW) | 0, 0, 3);
        const cy = clamp((b.y / cellH) | 0, 0, 2);
        counts[cy * 4 + cx] += 1;
      }
      const fx = b.x + b.vx * 0.85;
      const fy = b.y + b.vy * 0.85;
      if (fx >= 0 && fx < ARENA_WIDTH && fy >= 0 && fy < ARENA_HEIGHT) {
        const fcx = clamp((fx / cellW) | 0, 0, 3);
        const fcy = clamp((fy / cellH) | 0, 0, 2);
        counts[fcy * 4 + fcx] += 1;
      }
    }

    let minCount = 255;
    for (let i = 0; i < 12; i++) {
      if (counts[i] < minCount) minCount = counts[i];
    }

    let eligibleCount = 0;
    const threshold = minCount + 1;
    for (let i = 0; i < 12; i++) {
      if (counts[i] <= threshold) eligibleCount += 1;
    }

    let pickIdx = (this.rng() * eligibleCount) | 0;
    let chosen = 0;
    for (let i = 0; i < 12; i++) {
      if (counts[i] <= threshold) {
        if (pickIdx === 0) {
          chosen = i;
          break;
        }
        pickIdx -= 1;
      }
    }

    const col = chosen & 3;
    const row = (chosen / 4) | 0;
    out.x = (col + 0.14 + this.rng() * 0.72) * cellW;
    out.y = (row + 0.14 + this.rng() * 0.72) * cellH;
  }

  private pickEdgeSpawnInto(pad: number, out: Point2DOut) {
    const map = this.getActiveMap();
    for (let tries = 0; tries < 14; tries++) {
      const edge = (this.rng() * 4) | 0;
      let sx = 0;
      let sy = 0;
      let checkX = 0;
      let checkY = 0;
      if (edge === 0) {
        sx = 24 + this.rng() * (ARENA_WIDTH - 48);
        sy = -pad;
        checkX = sx;
        checkY = 26;
      } else if (edge === 1) {
        sx = ARENA_WIDTH + pad;
        sy = 24 + this.rng() * (ARENA_HEIGHT - 48);
        checkX = ARENA_WIDTH - 26;
        checkY = sy;
      } else if (edge === 2) {
        sx = 24 + this.rng() * (ARENA_WIDTH - 48);
        sy = ARENA_HEIGHT + pad;
        checkX = sx;
        checkY = ARENA_HEIGHT - 26;
      } else {
        sx = -pad;
        sy = 24 + this.rng() * (ARENA_HEIGHT - 48);
        checkX = 26;
        checkY = sy;
      }
      if (!map || isPointClearInMap(checkX, checkY, 18, map)) {
        out.x = sx;
        out.y = sy;
        return;
      }
    }
    out.x = ARENA_WIDTH / 2;
    out.y = -pad;
  }

  private populateEdgeBall(
    b: InternalBall,
    archetype: BallArchetype,
    speedMult: number,
  ): InternalBall {
    const radius = archetype === 'splitter' ? 14.5 : archetype === 'bouncer' ? 12.5 : 11.5;
    const spawn = this.spawnOut;
    this.pickEdgeSpawnInto(radius + 14, spawn);
    for (let tries = 0; tries < 8; tries++) {
      if (this.isSpawnClear(spawn.x, spawn.y, radius)) break;
      this.pickEdgeSpawnInto(radius + 14, spawn);
    }

    const target = this.targetOut;
    this.pickLeastOccupiedTargetInto(target);
    const dx = target.x - spawn.x;
    const dy = target.y - spawn.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const dirX = dx / len;
    const dirY = dy / len;
    const base = (135 + this.rng() * 95) * speedMult;

    b.id = this.nextId++;
    this.assignArchetype(b, archetype);
    b.x = spawn.x;
    b.y = spawn.y;
    b.prevX = spawn.x;
    b.prevY = spawn.y;
    b.vx = dirX * base;
    b.vy = dirY * base;
    b.radius = radius;
    b.age = 0;
    b.maxAge = 16;
    b.grazed = false;
    b.originX = spawn.x;
    b.originY = spawn.y;
    b.dirX = dirX;
    b.dirY = dirY;
    b.perpX = -dirY;
    b.perpY = dirX;
    b.baseSpeed = base;
    b.waveAmp = 0;
    b.waveFreq = 0;
    b.wavePhase = 0;
    b.bouncesLeft = archetype === 'bouncer' ? 2 : 0;
    b.splitAtAge = 0;
    b.hasSplit = false;
    b.phaseState = 0;
    b.phaseTimer = 0;
    b.turnRate = 0;
    b.hasEntered = false;
    b.isDanger = false;
    return b;
  }

  private spawnStandardBall(farFromPlayer: boolean) {
    const speedMult = this.state === 'PLAYING' ? this.cachedSpeedMult : this.getCurrentSpeedMult();
    const b = this.populateEdgeBall(this.allocBall(), 'standard', speedMult);
    if (farFromPlayer) {
      for (let tries = 0; tries < 6; tries++) {
        const dx = b.x - this.playerX;
        const dy = b.y - this.playerY;
        if (dx * dx + dy * dy > SPAWN_FAR_DIST_SQ) break;
        this.populateEdgeBall(b, 'standard', speedMult);
      }
    }
    this.balls.push(b);
  }

  private spawnTelegraphedSeeker(targetX: number, targetY: number, isAntiCamp: boolean) {
    const speedMult = this.cachedSpeedMult;
    const radius = 11.5;
    const spawn = this.spawnOut;
    this.pickEdgeSpawnInto(radius + 10, spawn);
    const sx = spawn.x;
    const sy = spawn.y;
    const speed = (isAntiCamp ? 235 : 195 + Math.random() * 35) * Math.min(2.1, speedMult);

    const rdx = targetX - sx;
    const rdy = targetY - sy;
    const rawDist = Math.sqrt(rdx * rdx + rdy * rdy);
    const interceptTime = clamp(rawDist / speed, 0.14, 0.68);
    const leadX = clamp(
      targetX + (isAntiCamp ? 0 : this.playerVx * interceptTime * 0.55),
      30,
      ARENA_WIDTH - 30,
    );
    const leadY = clamp(
      targetY + (isAntiCamp ? 0 : this.playerVy * interceptTime * 0.55),
      30,
      ARENA_HEIGHT - 30,
    );

    const dx = leadX - sx;
    const dy = leadY - sy;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;

    soundEngine.playTelegraph();
    this.telegraphs.push({
      id: this.nextId++,
      archetype: 'seeker',
      x: sx,
      y: sy,
      dirX: dx / len,
      dirY: dy / len,
      speed,
      radius,
      elapsed: 0,
      duration: 0.42,
      length: 120,
      bouncesLeft: 0,
      targetX: leadX,
      targetY: leadY,
    });
  }

  private spawnWeaverBall(speedMult: number) {
    const b = this.populateEdgeBall(this.allocBall(), 'weaver', speedMult * 0.88);
    b.radius = 12;
    b.waveAmp = 34 + Math.random() * 26;
    b.waveFreq = 3.2 + Math.random() * 1.4;
    b.wavePhase = Math.random() * TWO_PI;
    this.balls.push(b);
  }

  private spawnBouncerBall(speedMult: number) {
    const b = this.populateEdgeBall(this.allocBall(), 'bouncer', speedMult * 0.96);
    b.bouncesLeft = this.adaptiveEnabled
      ? this.getEffectiveRating() >= 48
        ? 2
        : 1
      : this.elapsed > 8
        ? 2
        : 1;
    b.maxAge = 18;
    this.balls.push(b);
  }

  private spawnSplitterBall(speedMult: number) {
    const b = this.populateEdgeBall(this.allocBall(), 'splitter', speedMult * 0.72);
    const dx = ARENA_WIDTH / 2 - b.x;
    const dy = ARENA_HEIGHT / 2 - b.y;
    const distToCenter = Math.sqrt(dx * dx + dy * dy);
    b.splitAtAge = clamp(distToCenter / b.baseSpeed, 1.15, 2.3);
    this.balls.push(b);
  }

  private spawnSniperTelegraph(speedMult: number) {
    const radius = 8.5;
    const spawn = this.spawnOut;
    this.pickEdgeSpawnInto(radius + 10, spawn);
    const sx = spawn.x;
    const sy = spawn.y;
    const speed = (410 + Math.random() * 75) * Math.min(1.65, 0.92 + speedMult * 0.25);

    const dx = this.playerX - sx;
    const dy = this.playerY - sy;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;

    soundEngine.playTelegraph();
    this.telegraphs.push({
      id: this.nextId++,
      archetype: 'sniper',
      x: sx,
      y: sy,
      dirX: dx / len,
      dirY: dy / len,
      speed,
      radius,
      elapsed: 0,
      duration: 0.62,
      length: Math.max(ARENA_WIDTH, ARENA_HEIGHT) * 1.2,
      bouncesLeft: 0,
    });
  }

  private getEdgeInfo(sx: number, sy: number): { edge: ArenaEdge; pos: number; maxLen: number } {
    if (sy < 0) return { edge: 'top', pos: clamp(sx, 0, ARENA_WIDTH), maxLen: ARENA_WIDTH };
    if (sy > ARENA_HEIGHT) return { edge: 'bottom', pos: clamp(sx, 0, ARENA_WIDTH), maxLen: ARENA_WIDTH };
    if (sx < 0) return { edge: 'left', pos: clamp(sy, 0, ARENA_HEIGHT), maxLen: ARENA_HEIGHT };
    return { edge: 'right', pos: clamp(sy, 0, ARENA_HEIGHT), maxLen: ARENA_HEIGHT };
  }

  private addWaveWarningBar(
    edge: ArenaEdge,
    start: number,
    end: number,
    duration: number,
    gapStart: number | null = null,
    gapEnd: number | null = null,
    fadeDuration = 0.36,
  ) {
    this.waveWarnings.push({
      edge,
      start,
      end,
      gapStart,
      gapEnd,
      elapsed: 0,
      duration,
      fadeDuration,
    });
  }

  private queuePendingWaveBall(
    delay: number,
    x: number,
    y: number,
    vx: number,
    vy: number,
    radius: number,
    archetype: BallArchetype,
    kind: 'linear' | 'mine' | 'charger' = 'linear',
    splitAtAge = 0,
    phaseTimer = 0,
    maxAge = 14,
  ) {
    this.pendingWaveSpawns.push({
      delay,
      x,
      y,
      vx,
      vy,
      radius,
      archetype,
      kind,
      splitAtAge,
      phaseTimer,
      maxAge,
    });
  }

  private updateWaveWarningsAndSpawns(dt: number) {
    const warnings = this.waveWarnings;
    for (let i = warnings.length - 1; i >= 0; i--) {
      const w = warnings[i];
      w.elapsed += dt;
      if (w.elapsed >= w.duration + w.fadeDuration) {
        const last = warnings.length - 1;
        if (i !== last) warnings[i] = warnings[last];
        warnings.pop();
      }
    }

    const pending = this.pendingWaveSpawns;
    for (let i = pending.length - 1; i >= 0; i--) {
      const p = pending[i];
      p.delay -= dt;
      if (p.delay <= 0) {
        const b = this.makeLinearBall(p.x, p.y, p.vx, p.vy, p.radius, p.archetype);
        b.maxAge = p.maxAge;
        if (p.kind === 'mine') {
          b.splitAtAge = p.splitAtAge;
          b.phaseState = 0;
          b.phaseTimer = 0;
        } else if (p.kind === 'charger') {
          b.phaseState = 0;
          b.phaseTimer = p.phaseTimer;
        }
        this.balls.push(b);
        const last = pending.length - 1;
        if (i !== last) pending[i] = pending[last];
        pending.pop();
      }
    }
  }

  private addRingSafeGapWarnings(cx: number, cy: number, safeAngle: number, leadIn: number) {
    const cos = Math.cos(safeAngle);
    const sin = Math.sin(safeAngle);
    let bestT = Infinity;
    let gapEdge: ArenaEdge | null = null;
    let gapPos = 0;

    if (cos < -0.001) {
      const t = (0 - cx) / cos;
      const y = cy + sin * t;
      if (t > 0 && t < bestT && y >= 0 && y <= ARENA_HEIGHT) {
        bestT = t;
        gapEdge = 'left';
        gapPos = y;
      }
    } else if (cos > 0.001) {
      const t = (ARENA_WIDTH - cx) / cos;
      const y = cy + sin * t;
      if (t > 0 && t < bestT && y >= 0 && y <= ARENA_HEIGHT) {
        bestT = t;
        gapEdge = 'right';
        gapPos = y;
      }
    }
    if (sin < -0.001) {
      const t = (0 - cy) / sin;
      const x = cx + cos * t;
      if (t > 0 && t < bestT && x >= 0 && x <= ARENA_WIDTH) {
        bestT = t;
        gapEdge = 'top';
        gapPos = x;
      }
    } else if (sin > 0.001) {
      const t = (ARENA_HEIGHT - cy) / sin;
      const x = cx + cos * t;
      if (t > 0 && t < bestT && x >= 0 && x <= ARENA_WIDTH) {
        bestT = t;
        gapEdge = 'bottom';
        gapPos = x;
      }
    }

    const halfGap = 62;
    const edges: ArenaEdge[] = ['top', 'bottom', 'left', 'right'];
    for (let i = 0; i < edges.length; i++) {
      const edge = edges[i];
      const maxLen = edge === 'top' || edge === 'bottom' ? ARENA_WIDTH : ARENA_HEIGHT;
      if (edge === gapEdge) {
        this.addWaveWarningBar(
          edge,
          0,
          maxLen,
          leadIn,
          clamp(gapPos - halfGap, 0, maxLen),
          clamp(gapPos + halfGap, 0, maxLen),
          0.38,
        );
      } else {
        this.addWaveWarningBar(edge, 0, maxLen, leadIn, null, null, 0.38);
      }
    }
  }

  private triggerWaveEvent(speedMult: number) {
    const maxChoices = this.adaptiveEnabled
      ? getAdaptiveWaveMaxChoices(this.getEffectiveRating())
      : 9;
    const pick = (this.rng() * maxChoices) | 0;
    const gapWidth = 86;

    if (pick === 0) {
      this.showWaveBanner('Wave · Sweeping Curtain');
      const leadIn = 0.72;
      const horizontal = Math.random() < 0.5;
      const count = 10;
      const speed = 175 * Math.min(2.0, speedMult);
      const fromStart = Math.random() < 0.5;

      if (horizontal) {
        const gapCenter = 120 + Math.random() * (ARENA_WIDTH - 240);
        const y = fromStart ? -20 : ARENA_HEIGHT + 20;
        const vy = fromStart ? speed : -speed;
        this.addWaveWarningBar(
          fromStart ? 'top' : 'bottom',
          0,
          ARENA_WIDTH,
          leadIn,
          gapCenter - gapWidth / 2,
          gapCenter + gapWidth / 2,
          0.38,
        );
        for (let i = 0; i <= count; i++) {
          const x = 32 + (i / count) * (ARENA_WIDTH - 64);
          if (Math.abs(x - gapCenter) < gapWidth / 2) continue;
          this.queuePendingWaveBall(leadIn, x, y, 0, vy, 11.5, 'standard');
        }
      } else {
        const gapCenter = 110 + Math.random() * (ARENA_HEIGHT - 220);
        const x = fromStart ? -20 : ARENA_WIDTH + 20;
        const vx = fromStart ? speed : -speed;
        this.addWaveWarningBar(
          fromStart ? 'left' : 'right',
          0,
          ARENA_HEIGHT,
          leadIn,
          gapCenter - gapWidth / 2,
          gapCenter + gapWidth / 2,
          0.38,
        );
        for (let i = 0; i <= count; i++) {
          const y = 32 + (i / count) * (ARENA_HEIGHT - 64);
          if (Math.abs(y - gapCenter) < gapWidth / 2) continue;
          this.queuePendingWaveBall(leadIn, x, y, vx, 0, 11.5, 'standard');
        }
      }
      return;
    }

    if (pick === 1) {
      this.showWaveBanner('Wave · Sector Fan');
      const leadIn = 0.68;
      const spawn = this.spawnOut;
      this.pickEdgeSpawnInto(16, spawn);
      const sx = spawn.x;
      const sy = spawn.y;
      const edgeInfo = this.getEdgeInfo(sx, sy);
      this.addWaveWarningBar(
        edgeInfo.edge,
        clamp(edgeInfo.pos - 78, 0, edgeInfo.maxLen),
        clamp(edgeInfo.pos + 78, 0, edgeInfo.maxLen),
        leadIn,
        null,
        null,
        0.35,
      );
      const centerAngle = Math.atan2(this.playerY - sy, this.playerX - sx);
      const speed = 190 * Math.min(2.05, speedMult);
      const spread = 1.05;
      for (let i = 0; i < 7; i++) {
        const ang = centerAngle - spread / 2 + (i / 6) * spread;
        this.queuePendingWaveBall(
          leadIn,
          sx,
          sy,
          Math.cos(ang) * speed,
          Math.sin(ang) * speed,
          11.5,
          i === 2 || i === 4 ? 'seeker' : 'standard',
        );
      }
      return;
    }

    if (pick === 2) {
      this.showWaveBanner('Wave · Pincer');
      const leadIn = 0.75;
      const speed = 165 * Math.min(1.9, speedMult);
      const topGap = 150 + Math.random() * (ARENA_WIDTH - 300);
      const bottomGap = topGap < ARENA_WIDTH / 2 ? topGap + 150 : topGap - 150;
      this.addWaveWarningBar('top', 0, ARENA_WIDTH, leadIn, topGap - gapWidth / 2, topGap + gapWidth / 2, 0.38);
      this.addWaveWarningBar(
        'bottom',
        0,
        ARENA_WIDTH,
        leadIn,
        bottomGap - gapWidth / 2,
        bottomGap + gapWidth / 2,
        0.38,
      );
      for (let i = 0; i <= 7; i++) {
        const x = 40 + (i / 7) * (ARENA_WIDTH - 80);
        if (Math.abs(x - topGap) >= gapWidth / 2) {
          this.queuePendingWaveBall(leadIn, x, -22, 0, speed, 11, 'standard');
        }
        if (Math.abs(x - bottomGap) >= gapWidth / 2) {
          this.queuePendingWaveBall(leadIn, x, ARENA_HEIGHT + 22, 0, -speed, 11, 'standard');
        }
      }
      return;
    }

    if (pick === 3) {
      this.showWaveBanner('Wave · Converging Ring');
      const leadIn = 0.75;
      const cx = clamp(this.playerX, 150, ARENA_WIDTH - 150);
      const cy = clamp(this.playerY, 140, ARENA_HEIGHT - 140);
      const spawnR = Math.sqrt(ARENA_WIDTH * ARENA_WIDTH + ARENA_HEIGHT * ARENA_HEIGHT) * 0.56;
      const speed = 164 * Math.min(1.85, speedMult);
      const safeAngle = Math.random() * TWO_PI;
      this.addRingSafeGapWarnings(cx, cy, safeAngle, leadIn);
      for (let i = 0; i < 12; i++) {
        const ang = (TWO_PI * i) / 12;
        const diff = Math.abs(Math.atan2(Math.sin(ang - safeAngle), Math.cos(ang - safeAngle)));
        if (diff < 0.45) continue;
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        this.queuePendingWaveBall(
          leadIn,
          cx + cos * spawnR,
          cy + sin * spawnR,
          -cos * speed,
          -sin * speed,
          11,
          'standard',
        );
      }
      return;
    }

    if (pick === 4) {
      this.showWaveBanner('Wave · Crossfire');
      for (let i = 0; i < 5; i++) {
        this.spawnSniperTelegraph(speedMult);
        const tg = this.telegraphs[this.telegraphs.length - 1];
        if (tg) {
          const edgeInfo = this.getEdgeInfo(tg.x, tg.y);
          this.addWaveWarningBar(
            edgeInfo.edge,
            clamp(edgeInfo.pos - 36, 0, edgeInfo.maxLen),
            clamp(edgeInfo.pos + 36, 0, edgeInfo.maxLen),
            tg.duration,
            null,
            null,
            0.24,
          );
        }
      }
      return;
    }

    if (pick === 5) {
      this.showWaveBanner('Wave · Thread Gate');
      const leadIn = 0.72;
      const tightGap = 78;
      const horizontal = Math.random() < 0.5;
      const fromStart = Math.random() < 0.5;
      const speed = 210 * Math.min(2.05, speedMult);
      if (horizontal) {
        const gapCenter = clamp(this.playerX + (Math.random() - 0.5) * 260, 110, ARENA_WIDTH - 110);
        const y = fromStart ? -22 : ARENA_HEIGHT + 22;
        const vy = fromStart ? speed : -speed;
        this.addWaveWarningBar(
          fromStart ? 'top' : 'bottom',
          0,
          ARENA_WIDTH,
          leadIn,
          gapCenter - tightGap / 2,
          gapCenter + tightGap / 2,
          0.38,
        );
        for (let x = 24; x <= ARENA_WIDTH - 24; x += 36) {
          if (Math.abs(x - gapCenter) < tightGap / 2) continue;
          this.queuePendingWaveBall(leadIn, x, y, 0, vy, 11, 'standard');
        }
      } else {
        const gapCenter = clamp(this.playerY + (Math.random() - 0.5) * 220, 100, ARENA_HEIGHT - 100);
        const x = fromStart ? -22 : ARENA_WIDTH + 22;
        const vx = fromStart ? speed : -speed;
        this.addWaveWarningBar(
          fromStart ? 'left' : 'right',
          0,
          ARENA_HEIGHT,
          leadIn,
          gapCenter - tightGap / 2,
          gapCenter + tightGap / 2,
          0.38,
        );
        for (let y = 24; y <= ARENA_HEIGHT - 24; y += 36) {
          if (Math.abs(y - gapCenter) < tightGap / 2) continue;
          this.queuePendingWaveBall(leadIn, x, y, vx, 0, 11, 'standard');
        }
      }
      return;
    }

    if (pick === 6) {
      this.showWaveBanner('Wave · Box Squeeze');
      const leadIn = 0.78;
      const speed = 158 * Math.min(1.85, speedMult);
      const gapX = 150 + Math.random() * (ARENA_WIDTH - 300);
      const gapY = 130 + Math.random() * (ARENA_HEIGHT - 260);
      this.addWaveWarningBar('top', 0, ARENA_WIDTH, leadIn, gapX - 48, gapX + 48, 0.4);
      this.addWaveWarningBar('bottom', 0, ARENA_WIDTH, leadIn, gapX - 48, gapX + 48, 0.4);
      this.addWaveWarningBar('left', 0, ARENA_HEIGHT, leadIn, gapY - 48, gapY + 48, 0.4);
      this.addWaveWarningBar('right', 0, ARENA_HEIGHT, leadIn, gapY - 48, gapY + 48, 0.4);
      for (let i = 0; i <= 6; i++) {
        const x = 44 + (i / 6) * (ARENA_WIDTH - 88);
        if (Math.abs(x - gapX) >= 48) {
          this.queuePendingWaveBall(leadIn, x, -22, 0, speed, 10.5, 'standard');
          this.queuePendingWaveBall(leadIn, x, ARENA_HEIGHT + 22, 0, -speed, 10.5, 'standard');
        }
      }
      for (let i = 0; i <= 5; i++) {
        const y = 44 + (i / 5) * (ARENA_HEIGHT - 88);
        if (Math.abs(y - gapY) >= 48) {
          this.queuePendingWaveBall(leadIn, -22, y, speed, 0, 10.5, 'standard');
          this.queuePendingWaveBall(leadIn, ARENA_WIDTH + 22, y, -speed, 0, 10.5, 'standard');
        }
      }
      return;
    }

    if (pick === 7) {
      this.showWaveBanner('Wave · Minefield');
      const leadIn = 0.62;
      for (let i = 0; i < 3; i++) {
        const temp = this.populateEdgeBall(this.allocBall(), 'mine', speedMult * 0.58);
        const edgeInfo = this.getEdgeInfo(temp.x, temp.y);
        this.addWaveWarningBar(
          edgeInfo.edge,
          clamp(edgeInfo.pos - 46, 0, edgeInfo.maxLen),
          clamp(edgeInfo.pos + 46, 0, edgeInfo.maxLen),
          leadIn,
          null,
          null,
          0.32,
        );
        this.queuePendingWaveBall(
          leadIn,
          temp.x,
          temp.y,
          temp.vx,
          temp.vy,
          13.5,
          'mine',
          'mine',
          0.9 + Math.random() * 0.7,
          0,
          14,
        );
        this.ballPool.push(temp);
      }
      return;
    }

    this.showWaveBanner('Wave · Ambush');
    const leadIn = 0.62;
    for (let i = 0; i < 3; i++) {
      const temp = this.populateEdgeBall(this.allocBall(), 'charger', speedMult * 0.85);
      const edgeInfo = this.getEdgeInfo(temp.x, temp.y);
      this.addWaveWarningBar(
        edgeInfo.edge,
        clamp(edgeInfo.pos - 46, 0, edgeInfo.maxLen),
        clamp(edgeInfo.pos + 46, 0, edgeInfo.maxLen),
        leadIn,
        null,
        null,
        0.32,
      );
      this.queuePendingWaveBall(
        leadIn,
        temp.x,
        temp.y,
        temp.vx,
        temp.vy,
        12,
        'charger',
        'charger',
        0,
        0.65 + Math.random() * 0.35,
        10,
      );
      this.ballPool.push(temp);
    }
  }

  private makeLinearBall(
    x: number,
    y: number,
    vx: number,
    vy: number,
    radius: number,
    archetype: BallArchetype,
  ): InternalBall {
    const speed = Math.sqrt(vx * vx + vy * vy) || 1;
    const b = this.allocBall();
    b.id = this.nextId++;
    this.assignArchetype(b, archetype);
    b.x = x;
    b.y = y;
    b.prevX = x;
    b.prevY = y;
    b.vx = vx;
    b.vy = vy;
    b.radius = radius;
    b.age = 0;
    b.maxAge = 14;
    b.grazed = false;
    b.originX = x;
    b.originY = y;
    b.dirX = vx / speed;
    b.dirY = vy / speed;
    b.perpX = -vy / speed;
    b.perpY = vx / speed;
    b.baseSpeed = speed;
    b.waveAmp = 0;
    b.waveFreq = 0;
    b.wavePhase = 0;
    b.bouncesLeft = 0;
    b.splitAtAge = 0;
    b.hasSplit = false;
    b.phaseState = 0;
    b.phaseTimer = 0;
    b.turnRate = 0;
    b.hasEntered = false;
    b.isDanger = false;
    return b;
  }

  private blitSprite(
    ctx: CanvasRenderingContext2D,
    sprite: BallSprite,
    x: number,
    y: number,
    scale = 1,
  ) {
    if (scale === 1) {
      ctx.drawImage(sprite.canvas, x - sprite.halfW, y - sprite.halfH, sprite.drawW, sprite.drawH);
    } else {
      ctx.drawImage(
        sprite.canvas,
        x - sprite.halfW * scale,
        y - sprite.halfH * scale,
        sprite.drawW * scale,
        sprite.drawH * scale,
      );
    }
  }

  private render() {
    const ctx = this.ctx;
    if (this.isOrbPreview) {
      const d = this.deathCtx;
      d.px = this.playerX;
      d.py = this.playerY;
      d.slashAngle = this.deathSlashAngle;
      d.deathCause = 'ball';
      d.t = this.deathTimer;
      this.deathRenderer.renderOrbLab(ctx, d, this.deathTimer, this.orbLabDarkBg);
      return;
    }
    if (this.isFramePreview) {
      this.deathRenderer.renderFrameLab(ctx, this.deathTimer, this.frameLabDarkBg);
      return;
    }
    const isGameOver = this.state === 'GAME_OVER';
    const activeMap = this.getActiveMap();
    const deathPal = this.deathRenderer.getPalette();
    this.currentDashMode = DASH_NONE;

    // Compute cinematic camera zoom + directional kick + subtle dutch-angle roll during death sequence
    let camActive = false;
    let camZoom = 1;
    let camRoll = 0;
    let camFocusX = ARENA_WIDTH / 2;
    let camFocusY = ARENA_HEIGHT / 2;
    let shakeX = 0;
    let shakeY = 0;

    if (isGameOver && !this.reducedMotion) {
      const t = this.deathTimer;
      if (this.deathMomentActive) {
        if (t < DEATH_BEAT_HITSTOP) {
          // Slight anticipation pullback then tight snap-in toward impact point
          const hp = t / DEATH_BEAT_HITSTOP;
          camZoom = hp < 0.45 ? 1.0 - (hp / 0.45) * 0.015 : 0.985 + ((hp - 0.45) / 0.55) * 0.145;
          camRoll = Math.sin(this.deathSlashAngle) * 0.012 * hp;
        } else if (t < DEATH_BEAT_NEGATIVE) {
          const p = (t - DEATH_BEAT_HITSTOP) / (DEATH_BEAT_NEGATIVE - DEATH_BEAT_HITSTOP);
          camZoom = 1.13 + p * 0.15;
          const rollSign = Math.cos(this.deathSlashAngle) >= 0 ? 1 : -1;
          camRoll = rollSign * (1 - p * 0.45) * 0.036;
        } else {
          const settleP = clamp((t - DEATH_BEAT_NEGATIVE) / 1.9, 0, 1);
          const eased = 1 - Math.pow(1 - settleP, 3);
          const breathe = Math.sin((t - DEATH_BEAT_NEGATIVE) * 0.85) * 0.008;
          camZoom = 1.28 - eased * 0.18 + breathe;
          const rollDecay = Math.pow(1 - clamp((t - DEATH_BEAT_NEGATIVE) / 0.78, 0, 1), 3);
          const rollSign = Math.cos(this.deathSlashAngle) >= 0 ? 1 : -1;
          camRoll = rollSign * rollDecay * 0.02;
        }
      } else {
        camZoom = 1.04;
      }
      const focusTargetX =
        this.deathCause === 'orb' || this.deathCause === 'zone'
          ? (this.playerX + this.zoneX) * 0.5
          : this.deathImpactX;
      const focusTargetY =
        this.deathCause === 'orb' || this.deathCause === 'zone'
          ? (this.playerY + this.zoneY) * 0.5
          : this.deathImpactY;
      const halfW = ARENA_WIDTH / (2 * camZoom);
      const halfH = ARENA_HEIGHT / (2 * camZoom);
      camFocusX = clamp(focusTargetX, halfW, ARENA_WIDTH - halfW);
      camFocusY = clamp(focusTargetY, halfH, ARENA_HEIGHT - halfH);

      if (this.deathMomentActive && t >= DEATH_BEAT_HITSTOP && t < 1.15) {
        const st = t - DEATH_BEAT_HITSTOP;
        const norm = st / (1.15 - DEATH_BEAT_HITSTOP);
        const amp = Math.pow(1 - norm, 2.3) * (t < DEATH_BEAT_NEGATIVE ? 24 : 11);
        const kick = Math.exp(-st * 16) * 14;
        const kickX = -Math.cos(this.deathSlashAngle) * kick;
        const kickY = -Math.sin(this.deathSlashAngle) * kick;
        shakeX = kickX + Math.sin(st * 185 + 1.1) * amp + Math.sin(st * 73) * amp * 0.35;
        shakeY = kickY + Math.cos(st * 225 + 0.6) * amp + Math.cos(st * 89) * amp * 0.35;
      }
      camActive =
        camZoom > 1.001 ||
        camZoom < 0.999 ||
        Math.abs(camRoll) > 0.0005 ||
        shakeX !== 0 ||
        shakeY !== 0 ||
        this.deathMomentActive;
    }

    if (camActive) {
      // Clear outer void only when camera zooms/shakes during death finale
      ctx.fillStyle = isGameOver ? deathPal.deep : '#FFFFFF';
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

      ctx.save();
      const overscan =
        Math.abs(shakeX) > 0.1 || Math.abs(shakeY) > 0.1 || Math.abs(camRoll) > 0.001 ? 1.08 : 1;
      const totalZoom = Math.max(1, camZoom * overscan);
      const halfW = ARENA_WIDTH / (2 * totalZoom);
      const halfH = ARENA_HEIGHT / (2 * totalZoom);
      const safeFx = clamp(camFocusX, halfW, ARENA_WIDTH - halfW);
      const safeFy = clamp(camFocusY, halfH, ARENA_HEIGHT - halfH);
      ctx.translate(ARENA_WIDTH / 2 + shakeX, ARENA_HEIGHT / 2 + shakeY);
      if (Math.abs(camRoll) > 0.0005) {
        ctx.rotate(camRoll);
      }
      ctx.scale(totalZoom, totalZoom);
      ctx.translate(-safeFx, -safeFy);
    }

    // Single cached blit: white paper base + dot grid + wall offset shadows + hatched walls
    const arenaLayer = this.sprites.getArenaLayer(activeMap);
    if (arenaLayer) {
      ctx.drawImage(arenaLayer, 0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    }

    // Remote target zone (drawn cleanly beneath balls so threats remain readable)
    if (
      this.zonesEnabled &&
      this.zoneActive &&
      this.activeMarkType === 'zone' &&
      this.state !== 'TITLE_MENU'
    ) {
      const frac = clamp(this.zoneTimeLeft / this.zoneDuration, 0, 1);
      const urgent = frac < 0.35;
      const strokeColor = urgent ? '#DC2626' : '#111111';

      ctx.strokeStyle = urgent ? 'rgba(220, 38, 38, 0.32)' : 'rgba(17, 17, 17, 0.2)';
      ctx.lineWidth = 1.5;
      this.setDashMode(ctx, DASH_MODE_GRACE);
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, this.zoneRadius, 0, TWO_PI);
      ctx.stroke();
      this.setDashMode(ctx, DASH_NONE);

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = urgent ? 2.2 : 1.75;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, this.zoneRadius + 4, -HALF_PI, -HALF_PI + frac * TWO_PI);
      ctx.stroke();

      ctx.fillStyle = strokeColor;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, 3, 0, TWO_PI);
      ctx.fill();
    }

    // Incoming horde warning bars along arena edges
    if (!isGameOver && this.waveWarnings.length > 0) {
      this.renderWaveWarningBars(ctx);
    }

    // Subtle hairline telegraphs
    if (this.telegraphs.length > 0) {
      this.renderTelegraphs(ctx);
    }

    const seekers = this.seekerList;
    const weavers = this.weaverList;
    const bouncers = this.bouncerList;
    const splitters = this.splitterList;
    const snipers = this.sniperList;
    const chargers = this.chargerList;
    const orbiters = this.orbiterList;
    const mines = this.mineList;
    const shards = this.shardList;
    seekers.length = 0;
    weavers.length = 0;
    bouncers.length = 0;
    splitters.length = 0;
    snipers.length = 0;
    chargers.length = 0;
    orbiters.length = 0;
    mines.length = 0;
    shards.length = 0;

    let killerBall: InternalBall | null = null;
    const stdSprite = this.sprites.standardSprite;
    const balls = this.balls;
    const ballCount = balls.length;

    // Single pass: blit standard balls immediately with DPR sprite atlas & bucket others by int ID
    if (stdSprite) {
      for (let i = 0; i < ballCount; i++) {
        const b = balls[i];
        if (isGameOver && b.id === this.killerBallId) {
          killerBall = b;
        }
        const arch = b._archId;
        if (arch === ARCH_STANDARD) {
          const scale = b.radius === 11.5 ? 1 : b.radius / 11.5;
          this.blitSprite(ctx, stdSprite, b.x, b.y, scale);
        } else if (arch === ARCH_SHARD) {
          shards.push(b);
        } else if (arch === ARCH_SEEKER) {
          seekers.push(b);
        } else if (arch === ARCH_WEAVER) {
          weavers.push(b);
        } else if (arch === ARCH_BOUNCER) {
          bouncers.push(b);
        } else if (arch === ARCH_SPLITTER) {
          splitters.push(b);
        } else if (arch === ARCH_CHARGER) {
          chargers.push(b);
        } else if (arch === ARCH_ORBITER) {
          orbiters.push(b);
        } else if (arch === ARCH_MINE) {
          mines.push(b);
        } else {
          snipers.push(b);
        }
      }
    } else {
      ctx.fillStyle = '#9CA3AF';
      ctx.beginPath();
      for (let i = 0; i < ballCount; i++) {
        const b = balls[i];
        if (isGameOver && b.id === this.killerBallId) {
          killerBall = b;
        }
        const arch = b._archId;
        if (arch === ARCH_STANDARD) {
          ctx.moveTo(b.x + b.radius, b.y);
          ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
        } else if (arch === ARCH_SHARD) shards.push(b);
        else if (arch === ARCH_SEEKER) seekers.push(b);
        else if (arch === ARCH_WEAVER) weavers.push(b);
        else if (arch === ARCH_BOUNCER) bouncers.push(b);
        else if (arch === ARCH_SPLITTER) splitters.push(b);
        else if (arch === ARCH_CHARGER) chargers.push(b);
        else if (arch === ARCH_ORBITER) orbiters.push(b);
        else if (arch === ARCH_MINE) mines.push(b);
        else snipers.push(b);
      }
      ctx.fill();
    }

    // Shards (DPR sprite blit)
    if (shards.length > 0) {
      const shardSprite = this.sprites.shardSprite;
      if (shardSprite) {
        for (let i = 0; i < shards.length; i++) {
          const b = shards[i];
          this.blitSprite(ctx, shardSprite, b.x, b.y, b.radius === 7.5 ? 1 : b.radius / 7.5);
        }
      } else {
        ctx.fillStyle = '#6B7280';
        ctx.beginPath();
        for (let i = 0; i < shards.length; i++) {
          const b = shards[i];
          ctx.moveTo(b.x + b.radius, b.y);
          ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
        }
        ctx.fill();
      }
    }

    // Seekers (DPR sprite blit)
    if (seekers.length > 0) {
      const seekerSprite = this.sprites.seekerSprite;
      if (seekerSprite) {
        for (let i = 0; i < seekers.length; i++) {
          const b = seekers[i];
          this.blitSprite(ctx, seekerSprite, b.x, b.y);
        }
      }
    }

    // Weavers (DPR sprite blit)
    if (weavers.length > 0) {
      const weaverSprite = this.sprites.weaverSprite;
      if (weaverSprite) {
        for (let i = 0; i < weavers.length; i++) {
          const b = weavers[i];
          this.blitSprite(ctx, weaverSprite, b.x, b.y);
        }
      }
    }

    // Bouncers (sprite inner disc + 2 batched ring strokes + precomputed BOUNCE_LABELS)
    if (bouncers.length > 0) {
      const discSprite = this.sprites.bouncerDiscSprite;
      if (discSprite) {
        for (let i = 0; i < bouncers.length; i++) {
          const b = bouncers[i];
          this.blitSprite(ctx, discSprite, b.x, b.y);
        }
      } else {
        ctx.fillStyle = '#111111';
        ctx.beginPath();
        for (let i = 0; i < bouncers.length; i++) {
          const b = bouncers[i];
          const r = b.radius - 2.3;
          ctx.moveTo(b.x + r, b.y);
          ctx.arc(b.x, b.y, r, 0, TWO_PI);
        }
        ctx.fill();
      }

      ctx.lineWidth = 1.6;
      let hasActive = false;
      let hasExhausted = false;
      for (let i = 0; i < bouncers.length; i++) {
        if (bouncers[i].bouncesLeft > 0) hasActive = true;
        else hasExhausted = true;
      }
      if (hasActive) {
        ctx.strokeStyle = '#111111';
        ctx.beginPath();
        for (let i = 0; i < bouncers.length; i++) {
          const b = bouncers[i];
          if (b.bouncesLeft > 0) {
            const rr = b.radius - 0.8;
            ctx.moveTo(b.x + rr, b.y);
            ctx.arc(b.x, b.y, rr, 0, TWO_PI);
          }
        }
        ctx.stroke();
      }
      if (hasExhausted) {
        ctx.strokeStyle = '#9CA3AF';
        ctx.beginPath();
        for (let i = 0; i < bouncers.length; i++) {
          const b = bouncers[i];
          if (b.bouncesLeft <= 0) {
            const rr = b.radius - 0.8;
            ctx.moveTo(b.x + rr, b.y);
            ctx.arc(b.x, b.y, rr, 0, TWO_PI);
          }
        }
        ctx.stroke();
      }

      if (hasActive) {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = FONT_BOUNCE;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let i = 0; i < bouncers.length; i++) {
          const b = bouncers[i];
          if (b.bouncesLeft > 0) {
            ctx.fillText(BOUNCE_LABELS[b.bouncesLeft] ?? String(b.bouncesLeft), b.x, b.y + 0.5);
          }
        }
      }
    }

    // Splitters (ink disc + 3 orbiting white dots, pulses crimson right before split)
    if (splitters.length > 0) {
      for (let i = 0; i < splitters.length; i++) {
        const b = splitters[i];
        const timeLeft = b.splitAtAge - b.age;
        const pulsing = timeLeft < 0.45 && timeLeft > 0;
        const r = getSplitterVisualRadius(b.radius, b.age, b.splitAtAge);

        ctx.fillStyle = pulsing ? '#DC2626' : '#111111';
        ctx.beginPath();
        ctx.arc(b.x, b.y, r, 0, TWO_PI);
        ctx.fill();

        const ratio = pulsing ? r / b.radius : 1;
        const orbit = 5.2 * ratio;
        const dotR = 2.2 * ratio;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        for (let j = 0; j < 3; j++) {
          const ang = b.age * 2.5 + (TWO_PI * j) / 3;
          const dx = b.x + Math.cos(ang) * orbit;
          const dy = b.y + Math.sin(ang) * orbit;
          ctx.moveTo(dx + dotR, dy);
          ctx.arc(dx, dy, dotR, 0, TWO_PI);
        }
        ctx.fill();
      }
    }

    // Snipers (batched ink dart bodies + batched crimson noses)
    if (snipers.length > 0) {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      for (let i = 0; i < snipers.length; i++) {
        const b = snipers[i];
        const len = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
        const cos = b.vx / len;
        const sin = b.vy / len;
        const r = b.radius;
        const wingBack = -r * 0.3;
        const wingSide = r * 0.85;
        ctx.moveTo(b.x + cos * r * 1.65, b.y + sin * r * 1.65);
        ctx.lineTo(b.x + cos * wingBack - sin * wingSide, b.y + sin * wingBack + cos * wingSide);
        ctx.lineTo(b.x - cos * r * 1.35, b.y - sin * r * 1.35);
        ctx.lineTo(b.x + cos * wingBack + sin * wingSide, b.y + sin * wingBack - cos * wingSide);
        ctx.closePath();
      }
      ctx.fill();

      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      for (let i = 0; i < snipers.length; i++) {
        const b = snipers[i];
        const len = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
        const cos = b.vx / len;
        const sin = b.vy / len;
        const r = b.radius;
        const tipBack = r * 0.45;
        ctx.moveTo(b.x + cos * r * 1.65, b.y + sin * r * 1.65);
        ctx.lineTo(b.x + cos * tipBack - sin * tipBack, b.y + sin * tipBack + cos * tipBack);
        ctx.lineTo(b.x + cos * tipBack + sin * tipBack, b.y + sin * tipBack - cos * tipBack);
        ctx.closePath();
      }
      ctx.fill();
    }

    // Chargers / Lungers (batched lock laser lines + DPR sprite blits)
    if (chargers.length > 0) {
      let hasLocked = false;
      for (let i = 0; i < chargers.length; i++) {
        if (chargers[i].phaseState === 1) {
          hasLocked = true;
          break;
        }
      }
      if (hasLocked) {
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.65)';
        ctx.lineWidth = 1.4;
        this.setDashMode(ctx, DASH_MODE_SNIPER);
        ctx.beginPath();
        for (let i = 0; i < chargers.length; i++) {
          const b = chargers[i];
          if (b.phaseState === 1) {
            ctx.moveTo(b.x, b.y);
            ctx.lineTo(b.x + b.dirX * 320, b.y + b.dirY * 320);
          }
        }
        ctx.stroke();
        this.setDashMode(ctx, DASH_NONE);
      }

      const idleSprite = this.sprites.chargerIdleSprite;
      const lockSprite = this.sprites.chargerLockSprite;
      if (idleSprite && lockSprite) {
        for (let i = 0; i < chargers.length; i++) {
          const b = chargers[i];
          this.blitSprite(ctx, b.phaseState === 1 ? lockSprite : idleSprite, b.x, b.y);
        }
      }
    }

    // Orbiters / Curvers (sprite disc + batched heading arc stroke)
    if (orbiters.length > 0) {
      const orbSprite = this.sprites.orbiterDiscSprite;
      if (orbSprite) {
        for (let i = 0; i < orbiters.length; i++) {
          const b = orbiters[i];
          this.blitSprite(ctx, orbSprite, b.x, b.y);
        }
      } else {
        ctx.fillStyle = '#111111';
        ctx.beginPath();
        for (let i = 0; i < orbiters.length; i++) {
          const b = orbiters[i];
          ctx.moveTo(b.x + b.radius, b.y);
          ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
        }
        ctx.fill();
      }

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      for (let i = 0; i < orbiters.length; i++) {
        const b = orbiters[i];
        const heading = Math.atan2(b.vy, b.vx);
        const arcR = b.radius * 0.56;
        const startAng = heading - 1.15;
        ctx.moveTo(b.x + Math.cos(startAng) * arcR, b.y + Math.sin(startAng) * arcR);
        ctx.arc(b.x, b.y, arcR, startAng, heading + 0.65);
      }
      ctx.stroke();
    }

    // Mines / Burst (batched dashed countdown rings + sprite core disc when not flashing)
    if (mines.length > 0) {
      let hasArmed = false;
      let hasUnarmed = false;
      for (let i = 0; i < mines.length; i++) {
        if (mines[i].phaseState === 1) hasArmed = true;
        else hasUnarmed = true;
      }

      ctx.strokeStyle = '#DC2626';
      this.setDashMode(ctx, DASH_MODE_GRACE);
      if (hasUnarmed) {
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let i = 0; i < mines.length; i++) {
          const b = mines[i];
          if (b.phaseState !== 1) {
            const rr = b.radius + 3.5;
            ctx.moveTo(b.x, b.y - rr);
            ctx.arc(b.x, b.y, rr, -HALF_PI, -HALF_PI + TWO_PI);
          }
        }
        ctx.stroke();
      }
      if (hasArmed) {
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        for (let i = 0; i < mines.length; i++) {
          const b = mines[i];
          if (b.phaseState === 1) {
            const frac = clamp(b.phaseTimer / 1.05, 0, 1);
            const rr = b.radius + 3.5;
            ctx.moveTo(b.x, b.y - rr);
            ctx.arc(b.x, b.y, rr, -HALF_PI, -HALF_PI + frac * TWO_PI);
          }
        }
        ctx.stroke();
      }
      this.setDashMode(ctx, DASH_NONE);

      const mineSprite = this.sprites.mineDiscSprite;
      for (let i = 0; i < mines.length; i++) {
        const b = mines[i];
        const flash = b.phaseState === 1 && b.phaseTimer < 0.35;
        if (!flash && mineSprite) {
          this.blitSprite(ctx, mineSprite, b.x, b.y);
        } else {
          ctx.fillStyle = flash ? '#DC2626' : '#111111';
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(b.x, b.y, 2.9, 0, TWO_PI);
          ctx.fill();
        }
      }
    }

    // Highlight exact colliding ball on game over
    if (killerBall) {
      ctx.strokeStyle = deathPal.primary;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(killerBall.x, killerBall.y, killerBall.radius + 6, 0, TWO_PI);
      ctx.stroke();
    }

    // Moving light-blue catch ball (drawn above hazards so it stays instantly readable)
    if (
      this.zonesEnabled &&
      this.zoneActive &&
      this.activeMarkType === 'blue' &&
      this.state !== 'TITLE_MENU'
    ) {
      const frac = clamp(this.zoneTimeLeft / this.zoneDuration, 0, 1);
      const urgent = frac < 0.35;
      const accentColor = urgent ? '#DC2626' : '#2563EB';
      const fillColor = frac < 0.2 ? '#FEF2F2' : '#EFF6FF';
      const r = this.zoneRadius;

      ctx.strokeStyle = accentColor;
      ctx.lineWidth = urgent ? 2.2 : 1.9;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, r + 4.5, -HALF_PI, -HALF_PI + frac * TWO_PI);
      ctx.stroke();

      ctx.fillStyle = fillColor;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, r, 0, TWO_PI);
      ctx.fill();

      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, r, 0, TWO_PI);
      ctx.stroke();

      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(this.zoneX - 4.8, this.zoneY);
      ctx.lineTo(this.zoneX + 4.8, this.zoneY);
      ctx.moveTo(this.zoneX, this.zoneY - 4.8);
      ctx.lineTo(this.zoneX, this.zoneY + 4.8);
      ctx.stroke();
    }

    // Render player dot (skip once the animated orb death finale takes over)
    if (
      !(
        isGameOver &&
        this.deathMomentActive &&
        !this.reducedMotion &&
        this.deathTimer >= DEATH_BEAT_NEGATIVE
      )
    ) {
      this.renderPlayer(ctx);
    }

    // Populate reusable death context once for both world & screen death passes
    if (isGameOver) {
      const d = this.deathCtx;
      d.t = this.deathTimer;
      d.ix = this.deathImpactX;
      d.iy = this.deathImpactY;
      d.px = this.playerX;
      d.py = this.playerY;
      d.slashAngle = this.deathSlashAngle;
      d.killerOriginX = this.deathKillerOriginX;
      d.killerOriginY = this.deathKillerOriginY;
      d.killerBall = killerBall;
      d.deathCause = this.deathCause;
      d.killedBy = this.killedBy;
      d.deathPressedKey = this.deathPressedKey;
      d.keyPromptChar = this.keyPromptChar;
      d.zoneActive = this.zoneActive;
      d.zoneX = this.zoneX;
      d.zoneY = this.zoneY;
      d.zoneRadius = this.zoneRadius;
      d.deathMomentActive = this.deathMomentActive;
      d.isPreviewingDeath = this.isPreviewingDeath;
      d.isNewBest = this.isNewBest;
      d.elapsed = this.elapsed;
      d.scoreText = this.scoreText;
      d.grazes = this.grazes;
      d.zonesEnabled = this.zonesEnabled;
      d.zonesHit = this.zonesHit;
      d.keysEnabled = this.keysEnabled;
      d.keysHit = this.keysHit;
      d.activeMapName = activeMap?.name ?? null;
      d.cosmicTime = this.cosmicTime;
      d.reducedMotion = this.reducedMotion;

      this.deathRenderer.renderWorldOverlay(ctx, d);
    }

    if (camActive) {
      ctx.restore();
    }

    if (isGameOver) {
      this.deathRenderer.renderScreenOverlay(ctx, this.deathCtx);
      return;
    }

    // Minimalist top-left live Score label inside arena
    ctx.font = FONT_SCORE;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    if (this.state === 'TITLE_MENU') {
      ctx.fillStyle = 'rgba(17, 17, 17, 0.35)';
      ctx.fillText('Score: 0.0', 14, 13);
    } else {
      ctx.fillStyle = '#111111';
      ctx.fillText(this.scoreText, 14, 13);

      if (this.waveBanner && this.state === 'PLAYING') {
        const fade = clamp(this.waveBannerTimer / 0.5, 0, 1);
        ctx.font = FONT_BANNER;
        ctx.fillStyle = `rgba(220, 38, 38, ${0.9 * fade})`;
        ctx.textAlign = 'right';
        ctx.fillText(this.waveBanner, ARENA_WIDTH - 14, 14);
      }

      if (activeMap && this.state === 'PLAYING') {
        ctx.font = FONT_MAP_LABEL;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = 'rgba(17, 17, 17, 0.52)';
        ctx.fillText(activeMap.name, 14, ARENA_HEIGHT - 10);
      }

      if (this.state === 'PLAYING') {
        ctx.fillStyle = 'rgba(17, 17, 17, 0.08)';
        ctx.fillRect(0, ARENA_HEIGHT - 2, ARENA_WIDTH, 2);
        ctx.fillStyle = '#111111';
        ctx.fillRect(0, ARENA_HEIGHT - 2, ARENA_WIDTH * this.cachedTierProgress, 2);
      }
    }
  }

  private renderKillerBall(ctx: CanvasRenderingContext2D, b: Ball) {
    if (b.archetype === 'standard') {
      if (this.sprites.standardSprite) {
        this.blitSprite(ctx, this.sprites.standardSprite, b.x, b.y, b.radius / 11.5);
      } else {
        ctx.fillStyle = '#9CA3AF';
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
        ctx.fill();
      }
      return;
    }
    if (b.archetype === 'shard') {
      if (this.sprites.shardSprite) {
        this.blitSprite(ctx, this.sprites.shardSprite, b.x, b.y, b.radius / 7.5);
      } else {
        ctx.fillStyle = '#6B7280';
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
        ctx.fill();
      }
      return;
    }
    if (b.archetype === 'seeker' && this.sprites.seekerSprite) {
      this.blitSprite(ctx, this.sprites.seekerSprite, b.x, b.y);
      return;
    }
    if (b.archetype === 'weaver' && this.sprites.weaverSprite) {
      this.blitSprite(ctx, this.sprites.weaverSprite, b.x, b.y);
      return;
    }
    if (b.archetype === 'bouncer') {
      if (this.sprites.bouncerDiscSprite) {
        this.blitSprite(ctx, this.sprites.bouncerDiscSprite, b.x, b.y);
      } else {
        ctx.fillStyle = '#111111';
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius - 2.3, 0, TWO_PI);
        ctx.fill();
      }
      ctx.strokeStyle = b.bouncesLeft > 0 ? '#111111' : '#9CA3AF';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius - 0.8, 0, TWO_PI);
      ctx.stroke();
      if (b.bouncesLeft > 0) {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = FONT_BOUNCE;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(BOUNCE_LABELS[b.bouncesLeft] ?? String(b.bouncesLeft), b.x, b.y + 0.5);
      }
      return;
    }
    if (b.archetype === 'splitter') {
      const r = getSplitterVisualRadius(b.radius, b.age, b.splitAtAge);
      const ratio = r / b.radius;
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, TWO_PI);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      for (let j = 0; j < 3; j++) {
        const ang = b.age * 2.5 + (TWO_PI * j) / 3;
        const dx = b.x + Math.cos(ang) * 5.2 * ratio;
        const dy = b.y + Math.sin(ang) * 5.2 * ratio;
        ctx.moveTo(dx + 2.2 * ratio, dy);
        ctx.arc(dx, dy, 2.2 * ratio, 0, TWO_PI);
      }
      ctx.fill();
      return;
    }
    if (b.archetype === 'sniper') {
      const len = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
      const cos = b.vx / len;
      const sin = b.vy / len;
      const r = b.radius;
      const noseX = b.x + cos * r * 1.65;
      const noseY = b.y + sin * r * 1.65;
      const wingBack = -r * 0.3;
      const wingSide = r * 0.85;
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.moveTo(noseX, noseY);
      ctx.lineTo(b.x + cos * wingBack - sin * wingSide, b.y + sin * wingBack + cos * wingSide);
      ctx.lineTo(b.x - cos * r * 1.35, b.y - sin * r * 1.35);
      ctx.lineTo(b.x + cos * wingBack + sin * wingSide, b.y + sin * wingBack - cos * wingSide);
      ctx.closePath();
      ctx.fill();
      const tipBack = r * 0.45;
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.moveTo(noseX, noseY);
      ctx.lineTo(b.x + cos * tipBack - sin * tipBack, b.y + sin * tipBack + cos * tipBack);
      ctx.lineTo(b.x + cos * tipBack + sin * tipBack, b.y + sin * tipBack - cos * tipBack);
      ctx.closePath();
      ctx.fill();
      return;
    }
    if (b.archetype === 'charger') {
      const sp = b.phaseState === 1 ? this.sprites.chargerLockSprite : this.sprites.chargerIdleSprite;
      if (sp) {
        this.blitSprite(ctx, sp, b.x, b.y);
      }
      return;
    }
    if (b.archetype === 'orbiter') {
      if (this.sprites.orbiterDiscSprite) {
        this.blitSprite(ctx, this.sprites.orbiterDiscSprite, b.x, b.y);
      }
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.7;
      const heading = Math.atan2(b.vy, b.vx);
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius * 0.56, heading - 1.15, heading + 0.65);
      ctx.stroke();
      return;
    }
    // mine
    ctx.fillStyle = '#111111';
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
    ctx.fill();
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(b.x, b.y, 2.9, 0, TWO_PI);
    ctx.fill();
  }

  private renderTelegraphs(ctx: CanvasRenderingContext2D) {
    const tgs = this.telegraphs;
    for (let i = 0; i < tgs.length; i++) {
      const tg = tgs[i];
      const p = clamp(tg.elapsed / tg.duration, 0, 1);
      const startX = clamp(tg.x, 4, ARENA_WIDTH - 4);
      const startY = clamp(tg.y, 4, ARENA_HEIGHT - 4);

      if (tg.archetype === 'sniper') {
        ctx.strokeStyle = `rgba(220, 38, 38, ${0.28 + p * 0.58})`;
        ctx.lineWidth = p > 0.72 ? 1.9 : 1.2;
        this.setDashMode(ctx, DASH_MODE_SNIPER);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(startX + tg.dirX * tg.length, startY + tg.dirY * tg.length);
        ctx.stroke();

        ctx.fillStyle = '#DC2626';
        ctx.beginPath();
        ctx.arc(startX, startY, 3.8 + p * 2.4, 0, TWO_PI);
        ctx.fill();
      } else {
        ctx.strokeStyle = `rgba(17, 17, 17, ${0.16 + p * 0.34})`;
        ctx.lineWidth = 1.2;
        this.setDashMode(ctx, DASH_MODE_SEEKER);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(startX + tg.dirX * 140, startY + tg.dirY * 140);
        ctx.stroke();

        this.setDashMode(ctx, DASH_NONE);
        ctx.strokeStyle = '#DC2626';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(startX, startY, 6 + (1 - p) * 6, 0, TWO_PI);
        ctx.stroke();
      }
    }
    this.setDashMode(ctx, DASH_NONE);
  }

  private renderWaveWarningBars(ctx: CanvasRenderingContext2D) {
    const warnings = this.waveWarnings;
    for (let i = 0; i < warnings.length; i++) {
      const w = warnings[i];
      const inFade = w.elapsed >= w.duration;
      const p = clamp(w.elapsed / w.duration, 0, 1);
      const fadeOut = inFade ? clamp(1 - (w.elapsed - w.duration) / w.fadeDuration, 0, 1) : 1;
      const pulse = inFade || this.reducedMotion ? 1 : 0.78 + 0.22 * Math.sin(w.elapsed * 22);
      const urgency = !inFade && p > 0.72 ? 1.15 : 1;
      const barAlpha = clamp((0.68 + 0.32 * p) * fadeOut * pulse * urgency, 0, 1);
      const washAlpha = clamp((0.14 + 0.14 * p) * fadeOut * pulse, 0, 0.32);
      const barThickness = inFade ? 6 * fadeOut + 1 : 4 + 3.5 * p;
      const washDepth = 26 + 16 * p;

      // Build up to two active segments (splitting cleanly around any safe gap)
      const segs: [number, number][] = [];
      if (w.gapStart !== null && w.gapEnd !== null) {
        if (w.gapStart > w.start + 4) segs.push([w.start, w.gapStart]);
        if (w.end > w.gapEnd + 4) segs.push([w.gapEnd, w.end]);
      } else {
        segs.push([w.start, w.end]);
      }

      for (let s = 0; s < segs.length; s++) {
        const [a, b] = segs[s];
        const span = b - a;
        if (span <= 2) continue;

        if (w.edge === 'top') {
          const grad = ctx.createLinearGradient(0, 0, 0, washDepth);
          grad.addColorStop(0, `rgba(220, 38, 38, ${washAlpha})`);
          grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(a, 0, span, washDepth);

          ctx.fillStyle = `rgba(220, 38, 38, ${barAlpha})`;
          ctx.fillRect(a, 0, span, barThickness);
        } else if (w.edge === 'bottom') {
          const grad = ctx.createLinearGradient(0, ARENA_HEIGHT, 0, ARENA_HEIGHT - washDepth);
          grad.addColorStop(0, `rgba(220, 38, 38, ${washAlpha})`);
          grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(a, ARENA_HEIGHT - washDepth, span, washDepth);

          ctx.fillStyle = `rgba(220, 38, 38, ${barAlpha})`;
          ctx.fillRect(a, ARENA_HEIGHT - barThickness, span, barThickness);
        } else if (w.edge === 'left') {
          const grad = ctx.createLinearGradient(0, 0, washDepth, 0);
          grad.addColorStop(0, `rgba(220, 38, 38, ${washAlpha})`);
          grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, a, washDepth, span);

          ctx.fillStyle = `rgba(220, 38, 38, ${barAlpha})`;
          ctx.fillRect(0, a, barThickness, span);
        } else {
          const grad = ctx.createLinearGradient(ARENA_WIDTH, 0, ARENA_WIDTH - washDepth, 0);
          grad.addColorStop(0, `rgba(220, 38, 38, ${washAlpha})`);
          grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(ARENA_WIDTH - washDepth, a, washDepth, span);

          ctx.fillStyle = `rgba(220, 38, 38, ${barAlpha})`;
          ctx.fillRect(ARENA_WIDTH - barThickness, a, barThickness, span);
        }

        // Subtle inward-pointing chevrons along longer incoming segments
        if (span >= 44) {
          const step = 46;
          const count = Math.max(1, Math.floor(span / step));
          const drift = inFade || this.reducedMotion ? 0 : Math.sin(w.elapsed * 16) * 2.5;
          const offset = barThickness + 8 + drift;
          ctx.strokeStyle = `rgba(220, 38, 38, ${clamp(barAlpha * 0.85, 0, 1)})`;
          ctx.lineWidth = 1.6;
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          for (let k = 0; k < count; k++) {
            const pos = a + ((k + 0.5) / count) * span;
            if (w.edge === 'top') {
              ctx.moveTo(pos - 4, offset - 3);
              ctx.lineTo(pos, offset + 2);
              ctx.lineTo(pos + 4, offset - 3);
            } else if (w.edge === 'bottom') {
              const y = ARENA_HEIGHT - offset;
              ctx.moveTo(pos - 4, y + 3);
              ctx.lineTo(pos, y - 2);
              ctx.lineTo(pos + 4, y + 3);
            } else if (w.edge === 'left') {
              ctx.moveTo(offset - 3, pos - 4);
              ctx.lineTo(offset + 2, pos);
              ctx.lineTo(offset - 3, pos + 4);
            } else {
              const x = ARENA_WIDTH - offset;
              ctx.moveTo(x + 3, pos - 4);
              ctx.lineTo(x - 2, pos);
              ctx.lineTo(x + 3, pos + 4);
            }
          }
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  private renderPlayer(ctx: CanvasRenderingContext2D) {
    const px = this.playerX;
    const py = this.playerY;

    if (this.spawnGraceTimer > 0 && this.state === 'PLAYING') {
      const p = this.spawnGraceTimer / SPAWN_GRACE_DURATION;
      ctx.strokeStyle = `rgba(17, 17, 17, ${0.22 + p * 0.42})`;
      ctx.lineWidth = 1.5;
      this.setDashMode(ctx, DASH_MODE_GRACE);
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS + 6, 0, TWO_PI);
      ctx.stroke();
      this.setDashMode(ctx, DASH_NONE);
    }

    if (
      this.mode !== 'classic' &&
      this.state === 'PLAYING' &&
      this.dashCooldownRemaining > 0 &&
      this.dashTimer <= 0
    ) {
      const charge = 1 - this.dashCooldownRemaining / DASH_COOLDOWN;
      ctx.strokeStyle = 'rgba(17, 17, 17, 0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS + 5.5, 0, TWO_PI);
      ctx.stroke();

      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS + 5.5, -HALF_PI, -HALF_PI + charge * TWO_PI);
      ctx.stroke();
    }

    if (this.dashTimer > 0) {
      ctx.fillStyle = 'rgba(17, 17, 17, 0.12)';
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
    } else if (this.state === 'GAME_OVER') {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS, 0, TWO_PI);
      ctx.fill();

      ctx.strokeStyle = this.deathRenderer.getPalette().primary;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS + 5.5, 0, TWO_PI);
      ctx.stroke();
    } else if (this.sprites.playerSolidSprite) {
      this.blitSprite(ctx, this.sprites.playerSolidSprite, px, py);
    } else {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS, 0, TWO_PI);
      ctx.fill();
    }

    if (
      this.keysEnabled &&
      this.keyPromptActive &&
      (this.state === 'PLAYING' ||
        (this.state === 'GAME_OVER' &&
          this.failReason !== null &&
          this.failReason.includes('Key')))
    ) {
      const frac = clamp(this.keyPromptTimeLeft / this.keyPromptDuration, 0, 1);
      const urgent = frac < 0.35;
      const ringColor =
        this.state === 'GAME_OVER'
          ? this.deathRenderer.getPalette().primary
          : urgent
            ? '#DC2626'
            : '#111111';

      ctx.strokeStyle = urgent ? 'rgba(220, 38, 38, 0.25)' : 'rgba(17, 17, 17, 0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS + 6, 0, TWO_PI);
      ctx.stroke();

      ctx.strokeStyle = ringColor;
      ctx.lineWidth = urgent ? 2.4 : 2;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS + 6, -HALF_PI, -HALF_PI + frac * TWO_PI);
      ctx.stroke();

      ctx.fillStyle = this.state === 'GAME_OVER' ? '#050714' : '#FFFFFF';
      ctx.font = FONT_KEY;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.keyPromptChar.toUpperCase(), px, py + 0.5);
    }
  }

  private pushHud(force: boolean) {
    const isAdaptive = this.adaptiveEnabled;
    const effectiveRating = this.getEffectiveRating();
    const adaptiveLevel = Math.round(effectiveRating);
    let tierIndex: number;
    let tierLabel: string;
    let tierName: string;
    let progress: number;
    let unlocked: BallArchetype[];
    let rawSpeedMult: number;

    if (isAdaptive) {
      const ap = computeAdaptiveParamsInto(effectiveRating, this.elapsed, this.adaptiveScratch);
      tierIndex = ap.tierIndex;
      tierLabel = ap.tierLabel;
      tierName = ap.tierName;
      progress = ap.tierProgress;
      unlocked = this.mode === 'classic' ? CLASSIC_UNLOCKED : ap.unlocked;
      rawSpeedMult = ap.speedMultiplier;
    } else {
      const tr = getTierForTimeInto(this.elapsed, this.mode, this.tierScratch);
      tierIndex = tr.tier.index;
      tierLabel = tr.tier.label;
      tierName = tr.tier.name;
      progress = tr.progress;
      unlocked = this.mode === 'classic' ? CLASSIC_UNLOCKED : tr.tier.unlocked;
      rawSpeedMult = getSpeedMultiplier(this.elapsed, this.mode);
    }

    const speedQ = Math.round(rawSpeedMult * 100);
    const dashCharge = clamp(1 - this.dashCooldownRemaining / DASH_COOLDOWN, 0, 1);
    const dashPct = Math.round(dashCharge * 100);
    const muted = soundEngine.isMuted();
    const best = this.bestScores[this.mode];

    const currentMap = this.getActiveMap();
    const mapName = currentMap?.name ?? null;
    const mapSeed = currentMap?.seed ?? this.mapSeed;
    const dailyActive = this.dailyChallenge !== null;
    const dailyDateKey = this.dailyChallenge?.dateKey ?? null;

    if (
      !force &&
      this.lastHudState === this.state &&
      this.lastHudMode === this.mode &&
      this.lastHudAdaptiveEnabled === isAdaptive &&
      this.lastHudZonesEnabled === this.zonesEnabled &&
      this.lastHudZonesHit === this.zonesHit &&
      this.lastHudKeysEnabled === this.keysEnabled &&
      this.lastHudKeysHit === this.keysHit &&
      this.lastHudBlueBallsSpawned === this.blueBallsSpawned &&
      this.lastHudMapsEnabled === this.mapsEnabled &&
      this.lastHudMapName === mapName &&
      this.lastHudMapSeed === mapSeed &&
      this.lastHudDailyActive === dailyActive &&
      this.lastHudDailyDateKey === dailyDateKey &&
      this.lastHudTier === tierIndex &&
      this.lastHudGrazes === this.grazes &&
      this.lastHudDashPct === dashPct &&
      this.lastHudSpeedQ === speedQ &&
      this.lastHudBest === best &&
      this.lastHudMuted === muted &&
      this.lastHudKilledBy === this.killedBy &&
      this.lastHudFailReason === this.failReason &&
      this.lastHudDeathMomentActive === this.deathMomentActive &&
      this.lastHudNewBest === this.isNewBest &&
      (!isAdaptive || this.lastHudAdaptiveLevel === adaptiveLevel)
    ) {
      return;
    }

    this.lastHudState = this.state;
    this.lastHudMode = this.mode;
    this.lastHudAdaptiveEnabled = isAdaptive;
    this.lastHudZonesEnabled = this.zonesEnabled;
    this.lastHudZonesHit = this.zonesHit;
    this.lastHudKeysEnabled = this.keysEnabled;
    this.lastHudKeysHit = this.keysHit;
    this.lastHudBlueBallsSpawned = this.blueBallsSpawned;
    this.lastHudMapsEnabled = this.mapsEnabled;
    this.lastHudMapName = mapName;
    this.lastHudMapSeed = mapSeed;
    this.lastHudDailyActive = dailyActive;
    this.lastHudDailyDateKey = dailyDateKey;
    this.lastHudTier = tierIndex;
    this.lastHudGrazes = this.grazes;
    this.lastHudDashPct = dashPct;
    this.lastHudSpeedQ = speedQ;
    this.lastHudBest = best;
    this.lastHudMuted = muted;
    this.lastHudKilledBy = this.killedBy;
    this.lastHudFailReason = this.failReason;
    this.lastHudDeathMomentActive = this.deathMomentActive;
    this.lastHudNewBest = this.isNewBest;
    this.lastHudAdaptiveLevel = adaptiveLevel;

    const iqScore = calculateIqScore({
      elapsed: this.elapsed,
      grazes: this.grazes,
      tierIndex,
      dashUses: this.dashUses,
      mode: this.mode,
    });

    this.callbacks.onHudUpdate({
      state: this.state,
      mode: this.mode,
      adaptiveEnabled: isAdaptive,
      score: Number(this.elapsed.toFixed(1)),
      bestScore: best,
      isNewBest: this.isNewBest,
      tierIndex,
      tierLabel,
      tierName,
      nextTierProgress: progress,
      grazes: this.grazes,
      grazeStreak: this.grazeStreak,
      dashReady: this.dashCooldownRemaining <= 0,
      dashCharge,
      iqScore,
      activeThreats: this.balls.length + this.telegraphs.length,
      speedMultiplier: speedQ / 100,
      waveBanner: this.waveBanner,
      killedBy: this.killedBy,
      failReason: this.failReason,
      deathMomentActive: this.deathMomentActive,
      muted,
      unlockedArchetypes: unlocked,
      adaptiveLevel,
      adaptiveBaseLevel: Math.round(this.adaptiveBaseRating),
      adaptiveDelta: this.adaptiveLastDelta,
      adaptiveReason: this.adaptiveLastReason,
      zonesEnabled: this.zonesEnabled,
      zonesHit: this.zonesHit,
      zonesMissed: this.zonesMissed,
      zoneStreak: this.zoneStreak,
      keysEnabled: this.keysEnabled,
      keysHit: this.keysHit,
      keysMissed: this.keysMissed,
      keysStreak: this.keysStreak,
      blueBallsSpawned: this.blueBallsSpawned,
      mapsEnabled: this.mapsEnabled,
      mapName,
      mapSeed,
      dailyActive,
      dailyDateKey,
      dailyTitle: this.dailyChallenge?.title ?? null,
      dailyTargetBronze: this.dailyChallenge?.targets.bronze ?? 0,
      dailyTargetSilver: this.dailyChallenge?.targets.silver ?? 0,
      dailyTargetGold: this.dailyChallenge?.targets.gold ?? 0,
    });
  }
}
