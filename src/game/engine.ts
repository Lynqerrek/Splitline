import {
  ADAPTIVE_MAX_RATING,
  ADAPTIVE_MIN_RATING,
  computeAdaptiveParams,
  DEFAULT_ADAPTIVE_PROFILE,
  getAdaptiveWaveMaxChoices,
  pickAdaptiveArchetype,
} from './adaptive';
import { soundEngine } from './audio';
import { DailyChallenge } from './daily';
import {
  calculateIqScore,
  getSpawnInterval,
  getSpeedMultiplier,
  getTierForTime,
  pickArchetype,
} from './difficulty';
import {
  createSeededRng,
  generateProceduralMap,
  isPointClearInMap,
  MapKind,
  movePlayerWithMapCollision,
  ProceduralMap,
  resolveCircleMapCollision,
} from './maps';
import {
  Ball,
  BallArchetype,
  GameMode,
  GameState,
  HudSnapshot,
  Telegraph,
  WavePattern,
} from './types';

export const ARENA_WIDTH = 760;
export const ARENA_HEIGHT = 600;
const PLAYER_RADIUS = 10.5;
const DASH_DURATION = 0.22;
const DASH_COOLDOWN = 4.5;
const SPAWN_GRACE_DURATION = 0.55;
const GRAZE_MARGIN = 22;
const GRAZE_COOLDOWN_REDUCTION = 0.65;
const HIT_FORGIVENESS = 1.6;
const MAX_DT = 0.05;
const TWO_PI = Math.PI * 2;
const HALF_PI = Math.PI / 2;
const MAX_BALL_POOL = 96;
const EXIT_MARGIN = 95;
const ANTI_CAMP_DIST_SQ = 56 * 56;
const SPAWN_FAR_DIST_SQ = 220 * 220;
const ATTRACT_SAFE_DIST_SQ = 70 * 70;
const CROWD_RADIUS_SQ = 95 * 95;
const FONT_SCORE = '500 14px "IBM Plex Mono", ui-monospace, monospace';
const FONT_BANNER = '500 12px "IBM Plex Mono", ui-monospace, monospace';
const FONT_BOUNCE = '600 9px "IBM Plex Mono", monospace';
const FONT_KEY = '700 12px "IBM Plex Mono", ui-monospace, monospace';
const KEY_PROMPTS = ['w', 'a', 's', 'd'] as const;
const DASH_EMPTY: number[] = [];
const DASH_SNIPER = [7, 6];
const DASH_SEEKER = [4, 5];
const DASH_GRACE = [4, 4];
const SHARD_OFFSETS = [-0.95, 0, 0.95] as const;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function distSqPointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  const dx = px - (ax + abx * t);
  const dy = py - (ay + aby * t);
  return dx * dx + dy * dy;
}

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
}

export class MouseDashEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: EngineCallbacks;

  private rafId: number | null = null;
  private lastFrameTime: number = 0;
  private lastHudPush: number = 0;
  private needsRender: boolean = true;

  // Cached canvas bounding box for zero-layout-thrash pointer mapping
  private rectLeft = 0;
  private rectTop = 0;
  private scaleX = 1;
  private scaleY = 1;
  private boundsDirty = true;

  private state: GameState = 'TITLE_MENU';
  private mode: GameMode = 'iq_max';
  private adaptiveEnabled: boolean = true;
  private zonesEnabled: boolean = true;
  private keysEnabled: boolean = true;
  private mapsEnabled: boolean = true;
  private mapSeed: number = (Date.now() ^ 0x5f3759df) >>> 0;
  private activeMap: ProceduralMap | null = null;
  private hatchPattern: CanvasPattern | null = null;
  private dailyChallenge: DailyChallenge | null = null;
  private rng: () => number = Math.random;
  private savedUserConfig: {
    mode: GameMode;
    adaptiveEnabled: boolean;
    zonesEnabled: boolean;
    keysEnabled: boolean;
    mapsEnabled: boolean;
    activeMap: ProceduralMap | null;
    mapSeed: number;
  } | null = null;
  private bestScores: Record<GameMode, number> = { iq_max: 0, classic: 0 };
  private isNewBest: boolean = false;

  // Alternating Marks mini-game (Blue catch ball <-> dashed Zone)
  private activeMarkType: 'none' | 'blue' | 'zone' = 'none';
  private nextMarkType: 'blue' | 'zone' = 'blue';
  private zoneActive = false;
  private zoneX = ARENA_WIDTH / 2;
  private zoneY = ARENA_HEIGHT / 2;
  private zoneVx = 0;
  private zoneVy = 0;
  private zoneRadius = 22;
  private zoneTimeLeft = 0;
  private zoneDuration = 6.0;
  private zoneRespawnTimer = 0.85;
  private zonesHit = 0;
  private zonesMissed = 0;
  private zoneStreak = 0;
  private blueBallsSpawned = 0;

  // On-cursor WASD reaction prompt (wakes up idle left hand without shifting eyes)
  private keyPromptActive = false;
  private keyPromptChar: 'w' | 'a' | 's' | 'd' = 'w';
  private keyLastChar: 'w' | 'a' | 's' | 'd' | null = null;
  private keyPromptTimeLeft = 0;
  private keyPromptDuration = 2.8;
  private keyPromptRespawnTimer = 1.1;
  private keysHit = 0;
  private keysMissed = 0;
  private keysStreak = 0;

  // Adaptive difficulty state (macro rating + live micro-adaptation offset)
  private adaptiveBaseRating = DEFAULT_ADAPTIVE_PROFILE.rating;
  private adaptiveLiveOffset = 0;
  private adaptiveLastDelta = 0;
  private adaptiveLastReason = DEFAULT_ADAPTIVE_PROFILE.lastReason;
  private crowdCount = 0;
  private panicEaseTimer = 0;
  private drillStreak = 0;
  private drillMissStreak = 0;

  // Player state
  private playerX = ARENA_WIDTH / 2;
  private playerY = ARENA_HEIGHT / 2;
  private playerPrevX = ARENA_WIDTH / 2;
  private playerPrevY = ARENA_HEIGHT / 2;
  private targetX = ARENA_WIDTH / 2;
  private targetY = ARENA_HEIGHT / 2;
  private playerVx = 0;
  private playerVy = 0;
  private pointerInside = false;

  // Dash / grace state
  private dashTimer = 0;
  private dashCooldownRemaining = 0;
  private dashUses = 0;
  private spawnGraceTimer = 0;

  // Entities & recycle pool (O(1) swap-and-pop removal)
  private nextId = 1;
  private balls: Ball[] = [];
  private ballPool: Ball[] = [];
  private telegraphs: Telegraph[] = [];

  // Reusable per-frame bucket lists to avoid allocating arrays in render()
  private seekerList: Ball[] = [];
  private weaverList: Ball[] = [];
  private bouncerList: Ball[] = [];
  private splitterList: Ball[] = [];
  private sniperList: Ball[] = [];
  private chargerList: Ball[] = [];
  private orbiterList: Ball[] = [];
  private mineList: Ball[] = [];
  private shardList: Ball[] = [];
  // Preallocated 4x3 occupancy grid for full-map threat coverage
  private sectorCounts = new Uint8Array(12);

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
      canvas.getContext('2d', { alpha: false }) ??
      canvas.getContext('2d');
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

    this.hatchPattern = this.createHatchPattern();
    this.activeMap = generateProceduralMap(this.mapSeed);

    this.configureCanvasSize();
    this.seedAttractBalls();
  }

  private createHatchPattern(): CanvasPattern | null {
    if (typeof document === 'undefined') return null;
    const tile = document.createElement('canvas');
    tile.width = 12;
    tile.height = 12;
    const tctx = tile.getContext('2d');
    if (!tctx) return null;
    tctx.fillStyle = '#E6E6E1';
    tctx.fillRect(0, 0, 12, 12);
    tctx.strokeStyle = '#CECEC7';
    tctx.lineWidth = 1.25;
    tctx.beginPath();
    tctx.moveTo(-2, 10);
    tctx.lineTo(10, -2);
    tctx.moveTo(2, 14);
    tctx.lineTo(14, 2);
    tctx.stroke();
    return this.ctx.createPattern(tile, 'repeat');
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

  private allocBall(): Ball {
    const reused = this.ballPool.pop();
    if (reused) return reused;
    return {
      id: 0,
      archetype: 'standard',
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
        if (this.state === 'PLAYING') {
          this.callbacks.onFrameRendered?.(dt);
        }
        if (this.state === 'PAUSED' || this.state === 'GAME_OVER') {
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
      return computeAdaptiveParams(this.getEffectiveRating(), this.elapsed).speedMultiplier;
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
      this.keyPromptActive = false;
      this.keysHit += 1;
      this.keysStreak += 1;
      this.keyPromptRespawnTimer = Math.max(0.75, 1.05 - this.keysStreak * 0.03);
      if (this.adaptiveEnabled) {
        this.adaptiveLiveOffset = clamp(this.adaptiveLiveOffset + 0.55, -4, 48);
      }
      soundEngine.playKeyHit(this.keysStreak);
      this.pushHud(false);
    } else {
      this.failKeyPrompt(`Wrong Key (${rawKey.toUpperCase()})`);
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

    const map = this.getActiveMap();
    if (!this.pointerInside) {
      this.targetX = map ? map.spawnX : ARENA_WIDTH / 2;
      this.targetY = map ? map.spawnY : ARENA_HEIGHT / 2;
    }
    let startX = clamp(this.targetX, PLAYER_RADIUS, ARENA_WIDTH - PLAYER_RADIUS);
    let startY = clamp(this.targetY, PLAYER_RADIUS, ARENA_HEIGHT - PLAYER_RADIUS);
    if (map) {
      const resolved = resolveCircleMapCollision(startX, startY, PLAYER_RADIUS + 1, map);
      startX = clamp(resolved.x, PLAYER_RADIUS, ARENA_WIDTH - PLAYER_RADIUS);
      startY = clamp(resolved.y, PLAYER_RADIUS, ARENA_HEIGHT - PLAYER_RADIUS);
    }
    this.playerX = startX;
    this.playerY = startY;
    this.playerPrevX = this.playerX;
    this.playerPrevY = this.playerY;
    this.playerVx = 0;
    this.playerVy = 0;
    this.anchorX = this.playerX;
    this.anchorY = this.playerY;

    const initialCount = this.adaptiveEnabled
      ? computeAdaptiveParams(this.adaptiveBaseRating, 0).initialBalls
      : 9;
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
    this.waveBanner = null;
    this.waveBannerTimer = 0;
    this.blueBallsSpawned = 0;
    this.telegraphs.length = 0;
    this.seedAttractBalls();
    this.needsRender = true;
    this.pushHud(true);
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
    this.pointerInside = true;
    this.targetX = clamp(lx, PLAYER_RADIUS, ARENA_WIDTH - PLAYER_RADIUS);
    this.targetY = clamp(ly, PLAYER_RADIUS, ARENA_HEIGHT - PLAYER_RADIUS);
  }

  public setPointerInside(inside: boolean) {
    this.pointerInside = inside;
  }

  private seedAttractBalls() {
    this.clearBalls();
    this.telegraphs.length = 0;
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
    if (this.state === 'TITLE_MENU') {
      this.updateAttract(dt);
      this.needsRender = true;
      return;
    }

    if (this.state === 'PAUSED' || this.state === 'GAME_OVER') {
      return;
    }

    this.elapsed += dt;
    this.needsRender = true;

    const tenths = (this.elapsed * 10) | 0;
    if (tenths !== this.lastScoreTenths) {
      this.lastScoreTenths = tenths;
      this.scoreText = `Score: ${this.elapsed.toFixed(1)}`;
    }

    // Update player position with smooth wall sliding on procedural maps
    this.playerPrevX = this.playerX;
    this.playerPrevY = this.playerY;
    const moved = movePlayerWithMapCollision(
      this.playerX,
      this.playerY,
      this.targetX,
      this.targetY,
      PLAYER_RADIUS,
      this.getActiveMap(),
    );
    this.playerX = moved.x;
    this.playerY = moved.y;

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

    // Aggressive intra-run escalation (no freeze, no crowd breather)
    if (isAdaptive) {
      const climbRate = this.elapsed < 15 ? 1.05 : 1.4;
      this.adaptiveLiveOffset = clamp(this.adaptiveLiveOffset + climbRate * dt, -4, 48);
    }

    // Check tier progression
    const effectiveRating = isAdaptive ? this.getEffectiveRating() : 0;
    const adaptiveParams = isAdaptive
      ? computeAdaptiveParams(effectiveRating, this.elapsed)
      : null;
    const tierInfo = adaptiveParams
      ? { index: adaptiveParams.tierIndex, label: adaptiveParams.tierLabel, name: adaptiveParams.tierName }
      : getTierForTime(this.elapsed, this.mode).tier;

    if (tierInfo.index > this.tierIndex) {
      this.tierIndex = tierInfo.index;
      soundEngine.playTierUp();
      this.showWaveBanner(`Tier ${tierInfo.label} · ${tierInfo.name}`);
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
    const speedMult = adaptiveParams
      ? adaptiveParams.speedMultiplier
      : getSpeedMultiplier(this.elapsed, this.mode);
    const effectiveTime = this.elapsed + 40;
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      const baseInterval = adaptiveParams
        ? adaptiveParams.spawnInterval
        : getSpawnInterval(this.elapsed, this.mode);
      this.spawnTimer = baseInterval;

      const archetype =
        this.mode === 'classic'
          ? 'standard'
          : isAdaptive
            ? pickAdaptiveArchetype(effectiveRating)
            : pickArchetype(this.elapsed, this.mode, this.rng);
      this.spawnByArchetype(archetype, speedMult);

      const doubleChance = adaptiveParams
        ? adaptiveParams.doubleChance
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
        const nextWaveGap = adaptiveParams
          ? adaptiveParams.waveGap
          : Math.max(4.6, 7.8 - this.elapsed * 0.08);
        this.waveTimer = nextWaveGap + this.rng() * 1.1;
      }
    }

    this.updateTelegraphs(dt);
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
    }
  }

  private spawnTargetZone() {
    const pad = 68;
    const minPlayerDist = 220;
    const minPlayerDistSq = minPlayerDist * minPlayerDist;
    const map = this.getActiveMap();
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
      for (let i = 0; i < this.balls.length; i++) {
        const b = this.balls[i];
        const bx = b.x - cx;
        const by = b.y - cy;
        if (bx * bx + by * by < 64 * 64) {
          nearby += 1;
        }
      }
      // Favor positions far from player with clear landing space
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
    const minPlayerDist = 210;
    const minPlayerDistSq = minPlayerDist * minPlayerDist;
    const map = this.getActiveMap();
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
      for (let i = 0; i < this.balls.length; i++) {
        const b = this.balls[i];
        const bx = b.x - cx;
        const by = b.y - cy;
        if (bx * bx + by * by < 76 * 76) {
          nearby += 1;
        }
      }
      // Favor clear open space away from the player so it feels fair to chase
      const candidateScore = Math.sqrt(distSq) * 0.45 - nearby * 75 + this.rng() * 45;
      if (candidateScore > bestScore) {
        bestScore = candidateScore;
        bestX = cx;
        bestY = cy;
      }
    }

    // Move briskly along a crossing path so catching it feels distinct from static zones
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

  private failKeyPrompt(reason: string) {
    this.keysMissed += 1;
    this.keysStreak = 0;
    this.keyPromptTimeLeft = Math.max(0, this.keyPromptTimeLeft);
    this.endRun(null, reason);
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

    // Gently bounce light-blue catch ball off arena edges AND dungeon walls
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
      if (map) {
        const res = resolveCircleMapCollision(this.zoneX, this.zoneY, r, map);
        if (res.hit) {
          this.zoneX = res.x;
          this.zoneY = res.y;
          const vn = this.zoneVx * res.nx + this.zoneVy * res.ny;
          if (vn < 0) {
            this.zoneVx -= 2 * vn * res.nx;
            this.zoneVy -= 2 * vn * res.ny;
          }
        }
      }
    }

    const dx = this.playerX - this.zoneX;
    const dy = this.playerY - this.zoneY;
    const touchR = PLAYER_RADIUS + this.zoneRadius + (this.activeMarkType === 'blue' ? 2 : 0);
    if (dx * dx + dy * dy <= touchR * touchR) {
      const wasBlue = this.activeMarkType === 'blue';
      this.zoneActive = false;
      this.activeMarkType = 'none';
      this.nextMarkType = wasBlue ? 'zone' : 'blue';
      this.zonesHit += 1;
      this.zoneStreak += 1;
      // Clean ~0.8–1.15s breather between alternating objectives
      this.zoneRespawnTimer = Math.max(0.8, 1.15 - this.zoneStreak * 0.03);
      if (this.adaptiveEnabled) {
        this.adaptiveLiveOffset = clamp(this.adaptiveLiveOffset + 0.85, -4, 48);
      }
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
      this.endRun(null, wasBlue ? 'Missed Blue Orb' : 'Missed Zone');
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
    const t = performance.now() * 0.001;
    const moved = movePlayerWithMapCollision(
      this.playerX,
      this.playerY,
      baseCx + Math.sin(t * 0.65) * 28,
      baseCy + Math.sin(t * 1.3) * 16,
      PLAYER_RADIUS,
      map,
    );
    this.playerX = moved.x;
    this.playerY = moved.y;

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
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
        const res = resolveCircleMapCollision(b.x, b.y, b.radius, map);
        if (res.hit) {
          b.x = res.x;
          b.y = res.y;
          const vn = b.vx * res.nx + b.vy * res.ny;
          if (vn < 0) {
            b.vx -= 2 * vn * res.nx;
            b.vy -= 2 * vn * res.ny;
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
    for (let i = this.telegraphs.length - 1; i >= 0; i--) {
      const tg = this.telegraphs[i];
      tg.elapsed += dt;
      if (tg.elapsed >= tg.duration) {
        const b = this.allocBall();
        b.id = this.nextId++;
        b.archetype = tg.archetype;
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
        b.isDanger = tg.archetype === 'sniper' || tg.archetype === 'seeker';
        this.balls.push(b);
        this.removeTelegraphAt(i);
      }
    }
  }

  private isSolidArchetype(archetype: BallArchetype): boolean {
    return (
      archetype === 'standard' ||
      archetype === 'bouncer' ||
      archetype === 'splitter' ||
      archetype === 'mine'
    );
  }

  private updateBalls(dt: number): Ball | null {
    const canCollide = this.spawnGraceTimer <= 0;
    const invDt = 1 / dt;
    const px = this.playerX;
    const py = this.playerY;
    let nearbyCount = 0;

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.prevX = b.x;
      b.prevY = b.y;
      b.age += dt;

      if (b.archetype === 'weaver') {
        const dist = b.baseSpeed * b.age;
        const offset = Math.sin(b.age * b.waveFreq + b.wavePhase) * b.waveAmp;
        b.x = b.originX + b.dirX * dist + b.perpX * offset;
        b.y = b.originY + b.dirY * dist + b.perpY * offset;
        b.vx = (b.x - b.prevX) * invDt;
        b.vy = (b.y - b.prevY) * invDt;
      } else if (b.archetype === 'orbiter') {
        const ang = b.turnRate * dt;
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        const nvx = b.vx * cos - b.vy * sin;
        const nvy = b.vx * sin + b.vy * cos;
        b.vx = nvx;
        b.vy = nvy;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      } else if (b.archetype === 'charger') {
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
          // Track subtly during the first half of the lock, then freeze aim for fair dodging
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
      } else if (b.archetype === 'mine') {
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

      if (b.archetype === 'bouncer' && b.hasEntered && b.bouncesLeft > 0) {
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
      const activeMap = this.getActiveMap();
      if (
        activeMap &&
        b.hasEntered &&
        this.isSolidArchetype(b.archetype) &&
        (b.archetype === 'bouncer' ? b.bouncesLeft > 0 : b.age < b.maxAge * 0.65)
      ) {
        const res = resolveCircleMapCollision(b.x, b.y, b.radius, activeMap);
        if (res.hit) {
          b.x = res.x;
          b.y = res.y;
          const vn = b.vx * res.nx + b.vy * res.ny;
          if (vn < 0) {
            b.vx -= 2 * vn * res.nx;
            b.vy -= 2 * vn * res.ny;
            if (b.archetype === 'bouncer') {
              b.bouncesLeft -= 1;
              soundEngine.playBounce();
            }
          }
        }
      }

      if (
        b.archetype === 'splitter' &&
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

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      const hitRadius = PLAYER_RADIUS + b.radius - HIT_FORGIVENESS;
      const hitRadiusSq = hitRadius * hitRadius;
      const dSq = distSqPointToSegment(px, py, b.prevX, b.prevY, b.x, b.y);

      if (dSq <= CROWD_RADIUS_SQ && b.hasEntered) {
        nearbyCount += 1;
      }

      if (canCollide && dSq <= hitRadiusSq) {
        this.crowdCount = nearbyCount;
        return b;
      }

      if (!b.grazed && b.hasEntered && this.spawnGraceTimer <= 0) {
        const grazeRadius = PLAYER_RADIUS + b.radius + GRAZE_MARGIN;
        if (dSq <= grazeRadius * grazeRadius && dSq > hitRadiusSq) {
          b.grazed = true;
          this.registerGraze();
        }
      }
    }

    this.crowdCount = nearbyCount;
    return null;
  }

  /**
   * Solid balls (standard, bouncer, splitter, mine) bounce cleanly off each other.
   * Phasing balls (seeker, weaver, sniper, charger, orbiter, shard) pass straight through traffic.
   */
  private resolveBallOverlaps() {
    const balls = this.balls;
    const count = balls.length;
    for (let i = 0; i < count; i++) {
      const a = balls[i];
      if (!this.isSolidArchetype(a.archetype)) continue;
      for (let j = i + 1; j < count; j++) {
        const b = balls[j];
        if (!this.isSolidArchetype(b.archetype)) continue;

        const minDist = a.radius + b.radius + 1.5;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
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
        const px = nx * push;
        const py = ny * push;

        a.x -= px;
        a.y -= py;
        b.x += px;
        b.y += py;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          const speedA = Math.sqrt(a.vx * a.vx + a.vy * a.vy);
          a.vx += vn * nx;
          a.vy += vn * ny;
          const newSpeedA = Math.sqrt(a.vx * a.vx + a.vy * a.vy);
          if (newSpeedA > 1e-3 && speedA > 1e-3) {
            const s = speedA / newSpeedA;
            a.vx *= s;
            a.vy *= s;
          }
          const speedB = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
          b.vx -= vn * nx;
          b.vy -= vn * ny;
          const newSpeedB = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
          if (newSpeedB > 1e-3 && speedB > 1e-3) {
            const s = speedB / newSpeedB;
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
      // Reward confident near-miss dodging by pushing pace up even faster
      this.adaptiveLiveOffset = clamp(this.adaptiveLiveOffset + 0.65, -4, 48);
    }

    soundEngine.playGraze(this.grazeStreak);
  }

  private splitBall(x: number, y: number, vx: number, vy: number) {
    soundEngine.playSplit();
    const speed = Math.min(2.4, this.getCurrentSpeedMult());
    const baseAngle = Math.atan2(vy, vx);

    for (let i = 0; i < SHARD_OFFSETS.length; i++) {
      const ang = baseAngle + SHARD_OFFSETS[i];
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const spd = (175 + Math.random() * 25) * speed;
      const b = this.allocBall();
      b.id = this.nextId++;
      b.archetype = 'shard';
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

  private handleCollision(killer: Ball) {
    this.endRun(killer, null);
  }

  private endRun(killer: Ball | null, failReason: string | null) {
    this.state = 'GAME_OVER';
    this.killedBy = killer ? killer.archetype : null;
    this.killerBallId = killer ? killer.id : null;
    this.failReason = failReason;
    this.needsRender = true;

    soundEngine.playHit();

    const isAdaptive = this.adaptiveEnabled;
    const tierName = isAdaptive
      ? computeAdaptiveParams(this.getEffectiveRating(), this.elapsed).tierName
      : getTierForTime(this.elapsed, this.mode).tier.name;
    const tierIndex = isAdaptive
      ? computeAdaptiveParams(this.getEffectiveRating(), this.elapsed).tierIndex
      : getTierForTime(this.elapsed, this.mode).tier.index;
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

  private showWaveBanner(text: string) {
    this.waveBanner = text;
    this.waveBannerTimer = 2.4;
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
    const speed = Math.min(2.25, this.getCurrentSpeedMult());
    const offset = Math.random() * TWO_PI;
    for (let i = 0; i < 6; i++) {
      const ang = offset + (TWO_PI * i) / 6;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const spd = 165 * speed;
      const s = this.allocBall();
      s.id = this.nextId++;
      s.archetype = 'shard';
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
    // Curve gently toward the side the player is on when it enters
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

  private pickLeastOccupiedTarget(): { x: number; y: number } {
    const counts = this.sectorCounts;
    counts.fill(0);

    const cellW = ARENA_WIDTH / 4;
    const cellH = ARENA_HEIGHT / 3;
    const balls = this.balls;

    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      // Current cell
      if (b.x >= 0 && b.x < ARENA_WIDTH && b.y >= 0 && b.y < ARENA_HEIGHT) {
        const cx = clamp((b.x / cellW) | 0, 0, 3);
        const cy = clamp((b.y / cellH) | 0, 0, 2);
        counts[cy * 4 + cx] += 1;
      }
      // Projected trajectory ~0.85s ahead so incoming streams evenly cover the whole map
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

    // Pick randomly among sectors at or just above minCount so paths stay unpredictable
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
    return {
      x: (col + 0.14 + this.rng() * 0.72) * cellW,
      y: (row + 0.14 + this.rng() * 0.72) * cellH,
    };
  }

  private pickEdgeSpawn(pad: number): { x: number; y: number } {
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
        return { x: sx, y: sy };
      }
    }
    return { x: ARENA_WIDTH / 2, y: -pad };
  }

  private populateEdgeBall(b: Ball, archetype: BallArchetype, speedMult: number): Ball {
    const radius = archetype === 'splitter' ? 14.5 : archetype === 'bouncer' ? 12.5 : 11.5;
    let spawn = this.pickEdgeSpawn(radius + 14);
    for (let tries = 0; tries < 8; tries++) {
      if (this.isSpawnClear(spawn.x, spawn.y, radius)) break;
      spawn = this.pickEdgeSpawn(radius + 14);
    }

    // Aim toward the least-occupied sector so the entire map stays evenly covered
    const target = this.pickLeastOccupiedTarget();
    const dx = target.x - spawn.x;
    const dy = target.y - spawn.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const dirX = dx / len;
    const dirY = dy / len;
    const base = (135 + this.rng() * 95) * speedMult;

    b.id = this.nextId++;
    b.archetype = archetype;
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
    const speedMult = this.getCurrentSpeedMult();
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
    const speedMult = this.getCurrentSpeedMult();
    const radius = 11.5;
    const spawn = this.pickEdgeSpawn(radius + 10);
    const speed = (isAntiCamp ? 235 : 195 + Math.random() * 35) * Math.min(2.1, speedMult);

    const rawDist = Math.sqrt((targetX - spawn.x) ** 2 + (targetY - spawn.y) ** 2);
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

    const dx = leadX - spawn.x;
    const dy = leadY - spawn.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;

    soundEngine.playTelegraph();
    this.telegraphs.push({
      id: this.nextId++,
      archetype: 'seeker',
      x: spawn.x,
      y: spawn.y,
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
    const spawn = this.pickEdgeSpawn(radius + 10);
    const speed = (410 + Math.random() * 75) * Math.min(1.65, 0.92 + speedMult * 0.25);

    const dx = this.playerX - spawn.x;
    const dy = this.playerY - spawn.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;

    soundEngine.playTelegraph();
    this.telegraphs.push({
      id: this.nextId++,
      archetype: 'sniper',
      x: spawn.x,
      y: spawn.y,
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

  private triggerWaveEvent(speedMult: number) {
    const maxChoices = this.adaptiveEnabled
      ? getAdaptiveWaveMaxChoices(this.getEffectiveRating())
      : 9;
    const pick = (this.rng() * maxChoices) | 0;
    const gapWidth = 86;

    if (pick === 0) {
      this.showWaveBanner('Wave · Sweeping Curtain');
      const horizontal = Math.random() < 0.5;
      const count = 10;
      const speed = 175 * Math.min(2.0, speedMult);
      const fromStart = Math.random() < 0.5;

      if (horizontal) {
        const gapCenter = 120 + Math.random() * (ARENA_WIDTH - 240);
        const y = fromStart ? -20 : ARENA_HEIGHT + 20;
        const vy = fromStart ? speed : -speed;
        for (let i = 0; i <= count; i++) {
          const x = 32 + (i / count) * (ARENA_WIDTH - 64);
          if (Math.abs(x - gapCenter) < gapWidth / 2) continue;
          this.balls.push(this.makeLinearBall(x, y, 0, vy, 11.5, 'standard'));
        }
      } else {
        const gapCenter = 110 + Math.random() * (ARENA_HEIGHT - 220);
        const x = fromStart ? -20 : ARENA_WIDTH + 20;
        const vx = fromStart ? speed : -speed;
        for (let i = 0; i <= count; i++) {
          const y = 32 + (i / count) * (ARENA_HEIGHT - 64);
          if (Math.abs(y - gapCenter) < gapWidth / 2) continue;
          this.balls.push(this.makeLinearBall(x, y, vx, 0, 11.5, 'standard'));
        }
      }
      return;
    }

    if (pick === 1) {
      this.showWaveBanner('Wave · Sector Fan');
      const spawn = this.pickEdgeSpawn(16);
      const centerAngle = Math.atan2(this.playerY - spawn.y, this.playerX - spawn.x);
      const speed = 190 * Math.min(2.05, speedMult);
      const spread = 1.05;
      for (let i = 0; i < 7; i++) {
        const ang = centerAngle - spread / 2 + (i / 6) * spread;
        this.balls.push(
          this.makeLinearBall(
            spawn.x,
            spawn.y,
            Math.cos(ang) * speed,
            Math.sin(ang) * speed,
            11.5,
            i === 2 || i === 4 ? 'seeker' : 'standard',
          ),
        );
      }
      return;
    }

    if (pick === 2) {
      this.showWaveBanner('Wave · Pincer');
      const speed = 165 * Math.min(1.9, speedMult);
      const topGap = 150 + Math.random() * (ARENA_WIDTH - 300);
      const bottomGap = topGap < ARENA_WIDTH / 2 ? topGap + 150 : topGap - 150;
      for (let i = 0; i <= 7; i++) {
        const x = 40 + (i / 7) * (ARENA_WIDTH - 80);
        if (Math.abs(x - topGap) >= gapWidth / 2) {
          this.balls.push(this.makeLinearBall(x, -22, 0, speed, 11, 'standard'));
        }
        if (Math.abs(x - bottomGap) >= gapWidth / 2) {
          this.balls.push(this.makeLinearBall(x, ARENA_HEIGHT + 22, 0, -speed, 11, 'standard'));
        }
      }
      return;
    }

    if (pick === 3) {
      this.showWaveBanner('Wave · Converging Ring');
      const cx = clamp(this.playerX, 150, ARENA_WIDTH - 150);
      const cy = clamp(this.playerY, 140, ARENA_HEIGHT - 140);
      const spawnR = Math.sqrt(ARENA_WIDTH * ARENA_WIDTH + ARENA_HEIGHT * ARENA_HEIGHT) * 0.56;
      const speed = 164 * Math.min(1.85, speedMult);
      const safeAngle = Math.random() * TWO_PI;
      for (let i = 0; i < 12; i++) {
        const ang = (TWO_PI * i) / 12;
        const diff = Math.abs(Math.atan2(Math.sin(ang - safeAngle), Math.cos(ang - safeAngle)));
        if (diff < 0.45) continue;
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        this.balls.push(
          this.makeLinearBall(
            cx + cos * spawnR,
            cy + sin * spawnR,
            -cos * speed,
            -sin * speed,
            11,
            'standard',
          ),
        );
      }
      return;
    }

    if (pick === 4) {
      this.showWaveBanner('Wave · Crossfire');
      for (let i = 0; i < 5; i++) {
        this.spawnSniperTelegraph(speedMult);
      }
      return;
    }

    if (pick === 5) {
      this.showWaveBanner('Wave · Thread Gate');
      const tightGap = 78;
      const horizontal = Math.random() < 0.5;
      const fromStart = Math.random() < 0.5;
      const speed = 210 * Math.min(2.05, speedMult);
      if (horizontal) {
        const gapCenter = clamp(this.playerX + (Math.random() - 0.5) * 260, 110, ARENA_WIDTH - 110);
        const y = fromStart ? -22 : ARENA_HEIGHT + 22;
        const vy = fromStart ? speed : -speed;
        for (let x = 24; x <= ARENA_WIDTH - 24; x += 36) {
          if (Math.abs(x - gapCenter) < tightGap / 2) continue;
          this.balls.push(this.makeLinearBall(x, y, 0, vy, 11, 'standard'));
        }
      } else {
        const gapCenter = clamp(this.playerY + (Math.random() - 0.5) * 220, 100, ARENA_HEIGHT - 100);
        const x = fromStart ? -22 : ARENA_WIDTH + 22;
        const vx = fromStart ? speed : -speed;
        for (let y = 24; y <= ARENA_HEIGHT - 24; y += 36) {
          if (Math.abs(y - gapCenter) < tightGap / 2) continue;
          this.balls.push(this.makeLinearBall(x, y, vx, 0, 11, 'standard'));
        }
      }
      return;
    }

    if (pick === 6) {
      this.showWaveBanner('Wave · Box Squeeze');
      const speed = 158 * Math.min(1.85, speedMult);
      const gapX = 150 + Math.random() * (ARENA_WIDTH - 300);
      const gapY = 130 + Math.random() * (ARENA_HEIGHT - 260);
      for (let i = 0; i <= 6; i++) {
        const x = 44 + (i / 6) * (ARENA_WIDTH - 88);
        if (Math.abs(x - gapX) >= 48) {
          this.balls.push(this.makeLinearBall(x, -22, 0, speed, 10.5, 'standard'));
          this.balls.push(this.makeLinearBall(x, ARENA_HEIGHT + 22, 0, -speed, 10.5, 'standard'));
        }
      }
      for (let i = 0; i <= 5; i++) {
        const y = 44 + (i / 5) * (ARENA_HEIGHT - 88);
        if (Math.abs(y - gapY) >= 48) {
          this.balls.push(this.makeLinearBall(-22, y, speed, 0, 10.5, 'standard'));
          this.balls.push(this.makeLinearBall(ARENA_WIDTH + 22, y, -speed, 0, 10.5, 'standard'));
        }
      }
      return;
    }

    if (pick === 7) {
      this.showWaveBanner('Wave · Minefield');
      for (let i = 0; i < 3; i++) {
        this.spawnMineBall(speedMult);
      }
      return;
    }

    this.showWaveBanner('Wave · Ambush');
    for (let i = 0; i < 3; i++) {
      this.spawnChargerBall(speedMult);
    }
  }

  private makeLinearBall(
    x: number,
    y: number,
    vx: number,
    vy: number,
    radius: number,
    archetype: BallArchetype,
  ): Ball {
    const speed = Math.sqrt(vx * vx + vy * vy) || 1;
    const b = this.allocBall();
    b.id = this.nextId++;
    b.archetype = archetype;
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

  private renderMap(ctx: CanvasRenderingContext2D, map: ProceduralMap) {
    // Subtle architectural floor dot grid for spatial orientation
    ctx.fillStyle = '#ECECE7';
    for (let gx = 38; gx < ARENA_WIDTH; gx += 38) {
      for (let gy = 38; gy < ARENA_HEIGHT; gy += 38) {
        ctx.fillRect(gx - 1, gy - 1, 2, 2);
      }
    }

    // Soft architectural ground shadow
    ctx.fillStyle = 'rgba(17, 17, 17, 0.08)';
    for (let i = 0; i < map.walls.length; i++) {
      const w = map.walls[i];
      ctx.fillRect(w.x + 3, w.y + 3, w.w, w.h);
    }
    for (let i = 0; i < map.triangles.length; i++) {
      const t = map.triangles[i];
      ctx.beginPath();
      ctx.moveTo(t.ax + 3, t.ay + 3);
      ctx.lineTo(t.bx + 3, t.by + 3);
      ctx.lineTo(t.cx + 3, t.cy + 3);
      ctx.closePath();
      ctx.fill();
    }

    // Hatched concrete dungeon walls with crisp dark ink border
    const fill = this.hatchPattern ?? '#E6E6E1';
    ctx.fillStyle = fill;
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2;

    for (let i = 0; i < map.walls.length; i++) {
      const w = map.walls[i];
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeRect(w.x, w.y, w.w, w.h);
    }

    for (let i = 0; i < map.triangles.length; i++) {
      const t = map.triangles[i];
      ctx.beginPath();
      ctx.moveTo(t.ax, t.ay);
      ctx.lineTo(t.bx, t.by);
      ctx.lineTo(t.cx, t.cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  private render() {
    const ctx = this.ctx;

    // Opaque pure white fill
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Procedural dungeon shape / walls (beneath threats so balls always stay crisp)
    const activeMap = this.getActiveMap();
    if (activeMap) {
      this.renderMap(ctx, activeMap);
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

      // Subtle dashed target ring
      ctx.strokeStyle = urgent ? 'rgba(220, 38, 38, 0.32)' : 'rgba(17, 17, 17, 0.22)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash(DASH_GRACE);
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, this.zoneRadius, 0, TWO_PI);
      ctx.stroke();
      ctx.setLineDash(DASH_EMPTY);

      // Depleting countdown arc
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = urgent ? 2.2 : 1.7;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, this.zoneRadius + 4, -HALF_PI, -HALF_PI + frac * TWO_PI);
      ctx.stroke();

      // Tiny center point
      ctx.fillStyle = strokeColor;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, 3.2, 0, TWO_PI);
      ctx.fill();
    }

    // Subtle hairline telegraphs
    if (this.telegraphs.length > 0) {
      this.renderTelegraphs(ctx);
    }

    // Batch flat standard spheres in 1 path + 1 fill call, group smart balls cleanly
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

    let killerBall: Ball | null = null;
    const isGameOver = this.state === 'GAME_OVER';

    // Single batched fill for all standard flat gray spheres
    ctx.fillStyle = '#9A9A9A';
    ctx.beginPath();
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      if (isGameOver && b.id === this.killerBallId) {
        killerBall = b;
      }
      if (b.archetype === 'standard') {
        ctx.moveTo(b.x + b.radius, b.y);
        ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      } else if (b.archetype === 'shard') {
        shards.push(b);
      } else if (b.archetype === 'seeker') {
        seekers.push(b);
      } else if (b.archetype === 'weaver') {
        weavers.push(b);
      } else if (b.archetype === 'bouncer') {
        bouncers.push(b);
      } else if (b.archetype === 'splitter') {
        splitters.push(b);
      } else if (b.archetype === 'charger') {
        chargers.push(b);
      } else if (b.archetype === 'orbiter') {
        orbiters.push(b);
      } else if (b.archetype === 'mine') {
        mines.push(b);
      } else {
        snipers.push(b);
      }
    }
    ctx.fill();

    // Batched shards
    if (shards.length > 0) {
      ctx.fillStyle = '#52525B';
      ctx.beginPath();
      for (let i = 0; i < shards.length; i++) {
        const b = shards[i];
        ctx.moveTo(b.x + b.radius, b.y);
        ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      }
      ctx.fill();
    }

    // Batched seekers (3 draws total regardless of count)
    if (seekers.length > 0) {
      ctx.fillStyle = '#4B5563';
      ctx.beginPath();
      for (let i = 0; i < seekers.length; i++) {
        const b = seekers[i];
        ctx.moveTo(b.x + b.radius, b.y);
        ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      }
      ctx.fill();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < seekers.length; i++) {
        const b = seekers[i];
        const r = b.radius * 0.54;
        ctx.moveTo(b.x + r, b.y);
        ctx.arc(b.x, b.y, r, 0, TWO_PI);
      }
      ctx.stroke();

      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      for (let i = 0; i < seekers.length; i++) {
        const b = seekers[i];
        ctx.moveTo(b.x + 2.5, b.y);
        ctx.arc(b.x, b.y, 2.5, 0, TWO_PI);
      }
      ctx.fill();
    }

    // Batched weavers (2 draws total)
    if (weavers.length > 0) {
      ctx.fillStyle = '#52525B';
      ctx.beginPath();
      for (let i = 0; i < weavers.length; i++) {
        const b = weavers[i];
        ctx.moveTo(b.x + b.radius, b.y);
        ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      }
      ctx.fill();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < weavers.length; i++) {
        const x = weavers[i].x;
        const y = weavers[i].y;
        ctx.moveTo(x - 6, y);
        ctx.quadraticCurveTo(x - 3, y - 4.5, x, y);
        ctx.quadraticCurveTo(x + 3, y + 4.5, x + 6, y);
      }
      ctx.stroke();
    }

    // Bouncers (direct coords, minimal state switches)
    if (bouncers.length > 0) {
      ctx.fillStyle = '#27272A';
      ctx.beginPath();
      for (let i = 0; i < bouncers.length; i++) {
        const b = bouncers[i];
        const r = b.radius - 1.5;
        ctx.moveTo(b.x + r, b.y);
        ctx.arc(b.x, b.y, r, 0, TWO_PI);
      }
      ctx.fill();

      ctx.lineWidth = 1.6;
      for (let i = 0; i < bouncers.length; i++) {
        const b = bouncers[i];
        ctx.strokeStyle = b.bouncesLeft > 0 ? '#111111' : '#9A9A9A';
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius + 1.5, 0, TWO_PI);
        ctx.stroke();
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.font = FONT_BOUNCE;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < bouncers.length; i++) {
        const b = bouncers[i];
        if (b.bouncesLeft > 0) {
          ctx.fillText(String(b.bouncesLeft), b.x, b.y + 0.5);
        }
      }
    }

    // Splitters
    for (let i = 0; i < splitters.length; i++) {
      const b = splitters[i];
      const timeLeft = b.splitAtAge - b.age;
      const pulsing = timeLeft < 0.45 && timeLeft > 0;
      const r = pulsing ? b.radius * (1 + Math.sin(b.age * 36) * 0.08) : b.radius;

      ctx.fillStyle = pulsing ? '#DC2626' : '#1F2937';
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, TWO_PI);
      ctx.fill();

      const orbit = pulsing ? 5.2 * (r / b.radius) : 5.2;
      const dotR = pulsing ? 2.3 * (r / b.radius) : 2.3;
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

    // Snipers (rotated diamonds — direct sin/cos avoids save/restore stack!)
    if (snipers.length > 0) {
      for (let i = 0; i < snipers.length; i++) {
        const b = snipers[i];
        const len = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
        const cos = b.vx / len;
        const sin = b.vy / len;
        const r = b.radius;
        const noseX = b.x + cos * r * 1.65;
        const noseY = b.y + sin * r * 1.65;
        const wingBack = -r * 0.3;
        const wingSide = r * 0.85;
        const wx1 = b.x + cos * wingBack - sin * wingSide;
        const wy1 = b.y + sin * wingBack + cos * wingSide;
        const wx2 = b.x + cos * wingBack + sin * wingSide;
        const wy2 = b.y + sin * wingBack - cos * wingSide;
        const tailX = b.x - cos * r * 1.35;
        const tailY = b.y - sin * r * 1.35;

        ctx.fillStyle = '#111111';
        ctx.beginPath();
        ctx.moveTo(noseX, noseY);
        ctx.lineTo(wx1, wy1);
        ctx.lineTo(tailX, tailY);
        ctx.lineTo(wx2, wy2);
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
      }
    }

    // Chargers / Lungers (diamond silhouette + red lock line when charging)
    if (chargers.length > 0) {
      for (let i = 0; i < chargers.length; i++) {
        const b = chargers[i];
        if (b.phaseState === 1) {
          ctx.strokeStyle = 'rgba(220, 38, 38, 0.55)';
          ctx.lineWidth = 1.4;
          ctx.setLineDash(DASH_SNIPER);
          ctx.beginPath();
          ctx.moveTo(b.x, b.y);
          ctx.lineTo(b.x + b.dirX * 320, b.y + b.dirY * 320);
          ctx.stroke();
          ctx.setLineDash(DASH_EMPTY);
        }

        const r = b.radius;
        ctx.fillStyle = b.phaseState === 1 ? '#DC2626' : '#111111';
        ctx.beginPath();
        ctx.moveTo(b.x, b.y - r);
        ctx.lineTo(b.x + r, b.y);
        ctx.lineTo(b.x, b.y + r);
        ctx.lineTo(b.x - r, b.y);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(b.x, b.y, 4.2, 0, TWO_PI);
        ctx.stroke();

        ctx.fillStyle = b.phaseState === 1 ? '#FFFFFF' : '#DC2626';
        ctx.beginPath();
        ctx.arc(b.x, b.y, 1.8, 0, TWO_PI);
        ctx.fill();
      }
    }

    // Orbiters / Curvers (gray sphere with curved arc chevron)
    if (orbiters.length > 0) {
      ctx.fillStyle = '#6B7280';
      ctx.beginPath();
      for (let i = 0; i < orbiters.length; i++) {
        const b = orbiters[i];
        ctx.moveTo(b.x + b.radius, b.y);
        ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      }
      ctx.fill();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < orbiters.length; i++) {
        const b = orbiters[i];
        const heading = Math.atan2(b.vy, b.vx);
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius * 0.56, heading - 1.15, heading + 0.65);
        ctx.stroke();
      }
    }

    // Mines / Burst (solid dark sphere with dashed countdown arc before 6-way pop)
    if (mines.length > 0) {
      for (let i = 0; i < mines.length; i++) {
        const b = mines[i];
        const armed = b.phaseState === 1;
        const frac = armed ? clamp(b.phaseTimer / 1.05, 0, 1) : 1;

        ctx.strokeStyle = armed ? '#DC2626' : '#737373';
        ctx.lineWidth = armed ? 2 : 1.3;
        ctx.setLineDash(DASH_GRACE);
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius + 3.5, -HALF_PI, -HALF_PI + frac * TWO_PI);
        ctx.stroke();
        ctx.setLineDash(DASH_EMPTY);

        ctx.fillStyle = armed && b.phaseTimer < 0.35 ? '#DC2626' : '#111111';
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius - 2, 0, TWO_PI);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(b.x, b.y, 3, 0, TWO_PI);
        ctx.fill();
      }
    }

    // Highlight exact colliding ball on game over
    if (killerBall) {
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 2.5;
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
      const accentColor = urgent ? '#DC2626' : '#0284C7';
      const fillColor = frac < 0.2 ? '#FECACA' : '#BAE6FD';
      const markColor = urgent ? '#DC2626' : '#0369A1';
      const r = this.zoneRadius;

      // Subtle depleting outer countdown ring
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = urgent ? 2.2 : 1.9;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, r + 4.5, -HALF_PI, -HALF_PI + frac * TWO_PI);
      ctx.stroke();

      // Light-blue target sphere with crisp rim
      ctx.fillStyle = fillColor;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, r, 0, TWO_PI);
      ctx.fill();

      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, r, 0, TWO_PI);
      ctx.stroke();

      // Distinct '+' mark so shape alone separates it from every threat
      ctx.strokeStyle = markColor;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(this.zoneX - 5, this.zoneY);
      ctx.lineTo(this.zoneX + 5, this.zoneY);
      ctx.moveTo(this.zoneX, this.zoneY - 5);
      ctx.lineTo(this.zoneX, this.zoneY + 5);
      ctx.stroke();
    }

    // Render player dot
    this.renderPlayer(ctx);

    // Classic MouseDash top-left live Score label inside arena
    ctx.font = FONT_SCORE;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    if (this.state === 'TITLE_MENU') {
      ctx.fillStyle = '#525252';
      ctx.fillText('Score: 0.0', 14, 13);
    } else {
      ctx.fillStyle = '#262626';
      ctx.fillText(this.scoreText, 14, 13);

      if (this.waveBanner && this.state === 'PLAYING') {
        const fade = clamp(this.waveBannerTimer / 0.5, 0, 1);
        ctx.font = FONT_BANNER;
        ctx.fillStyle = `rgba(220, 38, 38, ${0.82 * fade})`;
        ctx.textAlign = 'right';
        ctx.fillText(this.waveBanner, ARENA_WIDTH - 14, 14);
      }

      // Draw subtle bottom-left map label during active play
      if (activeMap && this.state === 'PLAYING') {
        ctx.font = '500 11px "IBM Plex Mono", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = 'rgba(82, 82, 82, 0.72)';
        ctx.fillText(activeMap.name, 14, ARENA_HEIGHT - 10);
      }

      // Draw tier progress hairline directly on canvas (zero DOM reflow/repaint)
      if (this.state === 'PLAYING') {
        const progress = this.adaptiveEnabled
          ? computeAdaptiveParams(this.getEffectiveRating(), this.elapsed).tierProgress
          : getTierForTime(this.elapsed, this.mode).progress;
        ctx.fillStyle = '#E5E5E5';
        ctx.fillRect(0, ARENA_HEIGHT - 2, ARENA_WIDTH, 2);
        ctx.fillStyle = '#111111';
        ctx.fillRect(0, ARENA_HEIGHT - 2, ARENA_WIDTH * progress, 2);
      }
    }
  }

  private renderTelegraphs(ctx: CanvasRenderingContext2D) {
    for (let i = 0; i < this.telegraphs.length; i++) {
      const tg = this.telegraphs[i];
      const p = clamp(tg.elapsed / tg.duration, 0, 1);
      const startX = clamp(tg.x, 4, ARENA_WIDTH - 4);
      const startY = clamp(tg.y, 4, ARENA_HEIGHT - 4);

      if (tg.archetype === 'sniper') {
        ctx.strokeStyle = `rgba(220, 38, 38, ${0.22 + p * 0.58})`;
        ctx.lineWidth = p > 0.72 ? 1.8 : 1.2;
        ctx.setLineDash(DASH_SNIPER);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(startX + tg.dirX * tg.length, startY + tg.dirY * tg.length);
        ctx.stroke();
        ctx.setLineDash(DASH_EMPTY);

        ctx.fillStyle = '#DC2626';
        ctx.beginPath();
        ctx.arc(startX, startY, 4 + p * 2.5, 0, TWO_PI);
        ctx.fill();
      } else {
        ctx.strokeStyle = `rgba(220, 38, 38, ${0.18 + p * 0.45})`;
        ctx.lineWidth = 1.2;
        ctx.setLineDash(DASH_SEEKER);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(startX + tg.dirX * 140, startY + tg.dirY * 140);
        ctx.stroke();
        ctx.setLineDash(DASH_EMPTY);

        ctx.strokeStyle = '#DC2626';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(startX, startY, 6 + (1 - p) * 6, 0, TWO_PI);
        ctx.stroke();
      }
    }
  }

  private renderPlayer(ctx: CanvasRenderingContext2D) {
    const px = this.playerX;
    const py = this.playerY;

    if (this.spawnGraceTimer > 0 && this.state === 'PLAYING') {
      const p = this.spawnGraceTimer / SPAWN_GRACE_DURATION;
      ctx.strokeStyle = `rgba(17, 17, 17, ${0.22 + p * 0.35})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash(DASH_GRACE);
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS + 6, 0, TWO_PI);
      ctx.stroke();
      ctx.setLineDash(DASH_EMPTY);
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
      ctx.arc(px, py, PLAYER_RADIUS + 6, 0, TWO_PI);
      ctx.stroke();

      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS + 6, -HALF_PI, -HALF_PI + charge * TWO_PI);
      ctx.stroke();
    }

    if (this.dashTimer > 0) {
      ctx.fillStyle = 'rgba(17, 17, 17, 0.18)';
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
    } else if (this.state === 'GAME_OVER') {
      ctx.fillStyle = '#0D0D0D';
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS, 0, TWO_PI);
      ctx.fill();

      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS + 5, 0, TWO_PI);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#0D0D0D';
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS, 0, TWO_PI);
      ctx.fill();
    }

    // On-cursor WASD reaction prompt (also stays visible on key-caused Game Over)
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
      const ringColor = urgent ? '#DC2626' : '#111111';

      ctx.strokeStyle = urgent ? 'rgba(220, 38, 38, 0.2)' : 'rgba(17, 17, 17, 0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS + 6, 0, TWO_PI);
      ctx.stroke();

      ctx.strokeStyle = ringColor;
      ctx.lineWidth = urgent ? 2.4 : 2;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS + 6, -HALF_PI, -HALF_PI + frac * TWO_PI);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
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
    const adaptiveParams = isAdaptive
      ? computeAdaptiveParams(effectiveRating, this.elapsed)
      : null;
    const tierRes = adaptiveParams ? null : getTierForTime(this.elapsed, this.mode);
    const tierIndex = adaptiveParams ? adaptiveParams.tierIndex : tierRes!.tier.index;
    const tierLabel = adaptiveParams ? adaptiveParams.tierLabel : tierRes!.tier.label;
    const tierName = adaptiveParams ? adaptiveParams.tierName : tierRes!.tier.name;
    const progress = adaptiveParams ? adaptiveParams.tierProgress : tierRes!.progress;
    const unlocked =
      this.mode === 'classic'
        ? (['standard'] as BallArchetype[])
        : adaptiveParams
          ? adaptiveParams.unlocked
          : tierRes!.tier.unlocked;
    const speedQ = Math.round(
      (adaptiveParams
        ? adaptiveParams.speedMultiplier
        : getSpeedMultiplier(this.elapsed, this.mode)) * 100,
    );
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
