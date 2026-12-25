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
  ARCHETYPE_META,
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
const FONT_DEATH_TAG = '600 10px "IBM Plex Mono", ui-monospace, monospace';
const FONT_DEATH_TITLE = '700 22px "Bricolage Grotesque", ui-sans-serif, system-ui, sans-serif';
const FONT_DEATH_SCORE = '600 32px "IBM Plex Mono", ui-monospace, monospace';
const FONT_DEATH_META = '500 9.5px "IBM Plex Mono", ui-monospace, monospace';
const DEATH_RECORD_STOP_AT = 2.5;
const DEATH_SKIP_LOCK = 0.45;
const DEATH_BEAT_HITSTOP = 0.09;
const DEATH_BEAT_WHITE = 0.16;
const DEATH_BEAT_BLACK = 0.29;
const DEATH_BEAT_CRIMSON = 0.36;
const DEATH_BEAT_NEGATIVE = 0.4;
const DEATH_CONTINUE_REVEAL = 1.45;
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
  onDeathMomentComplete?: (finalScore: number) => void;
}

export type DeathStyle =
  | 'supernova_rift'
  | 'aurora_shatter'
  | 'eclipse_bloom'
  | 'spiral_singularity'
  | 'prism_cascade'
  | 'shai_hulud'
  | 'black_hole'
  | 'lightning_tempest'
  | 'orbital_beam'
  | 'crimson_moon'
  | 'crimson_pole'
  | 'domain_shrine'
  | 'titan_wall'
  | 'spirit_beam';

interface DeathPalette {
  id: string;
  label: string;
  deep: string;
  primary: string;
  secondary: string;
  accent: string;
  gold: string;
  tintRgba: string;
  lineColor: string;
}

export const DEATH_STYLES: readonly DeathStyle[] = [
  'crimson_pole',
  'shai_hulud',
  'domain_shrine',
  'titan_wall',
  'spirit_beam',
  'black_hole',
  'supernova_rift',
  'aurora_shatter',
  'eclipse_bloom',
  'spiral_singularity',
  'prism_cascade',
  'lightning_tempest',
  'orbital_beam',
  'crimson_moon',
];

export const DEATH_STYLE_LABELS: Record<DeathStyle, string> = {
  supernova_rift: 'NEBULA RIFT',
  aurora_shatter: 'AURORA SHATTER',
  eclipse_bloom: 'SOLAR ECLIPSE',
  spiral_singularity: 'SPIRAL CORE',
  prism_cascade: 'METEOR PRISM',
  shai_hulud: 'SHAI-HULUD',
  black_hole: 'EVENT HORIZON',
  lightning_tempest: 'THUNDERSTRUCK',
  orbital_beam: 'ORBITAL LANCE',
  crimson_moon: 'BLOOD ECLIPSE',
  crimson_pole: 'RED MOON CROW',
  domain_shrine: 'MALEVOLENT SHRINE',
  titan_wall: 'BREACHED WALL',
  spirit_beam: 'KI OVERDRIVE',
};

const ARRAKIS_PALETTE: DeathPalette = {
  id: 'arrakis',
  label: 'Arrakis Dusk',
  deep: '#140904',
  primary: '#F59E0B',
  secondary: '#38BDF8',
  accent: '#EA580C',
  gold: '#FDE68A',
  tintRgba: 'rgba(245, 158, 11, ',
  lineColor: '#FCD34D',
};

const BLOOD_MOON_PALETTE: DeathPalette = {
  id: 'blood_moon',
  label: 'Crimson Eclipse',
  deep: '#0E0407',
  primary: '#EF4444',
  secondary: '#FCA5A5',
  accent: '#991B1B',
  gold: '#FDE68A',
  tintRgba: 'rgba(220, 38, 38, ',
  lineColor: '#F87171',
};

const AKATSUKI_PALETTE: DeathPalette = {
  id: 'tsukuyomi',
  label: 'Crimson Moon',
  deep: '#090204',
  primary: '#DC2626',
  secondary: '#FCA5A5',
  accent: '#7F1D1D',
  gold: '#FDBA74',
  tintRgba: 'rgba(220, 38, 38, ',
  lineColor: '#F87171',
};

const SHRINE_PALETTE: DeathPalette = {
  id: 'malevolent',
  label: 'Cursed Blood',
  deep: '#0B0203',
  primary: '#B91C1C',
  secondary: '#FDE68A',
  accent: '#EF4444',
  gold: '#F59E0B',
  tintRgba: 'rgba(185, 28, 28, ',
  lineColor: '#FCA5A5',
};

const TITAN_PALETTE: DeathPalette = {
  id: 'paradis',
  label: 'Wall Breach',
  deep: '#120A05',
  primary: '#F97316',
  secondary: '#FEF3C7',
  accent: '#B91C1C',
  gold: '#FBBF24',
  tintRgba: 'rgba(249, 115, 22, ',
  lineColor: '#FDBA74',
};

const KI_PALETTE: DeathPalette = {
  id: 'super_ki',
  label: 'Azure Surge',
  deep: '#040918',
  primary: '#38BDF8',
  secondary: '#FFFFFF',
  accent: '#FACC15',
  gold: '#FDE047',
  tintRgba: 'rgba(56, 189, 248, ',
  lineColor: '#7DD3FC',
};

const DEATH_PALETTES: readonly DeathPalette[] = [
  {
    id: 'carina',
    label: 'Carina Rose',
    deep: '#070412',
    primary: '#F43F5E',
    secondary: '#22D3EE',
    accent: '#EC4899',
    gold: '#FDE047',
    tintRgba: 'rgba(236, 72, 153, ',
    lineColor: '#FB7185',
  },
  {
    id: 'borealis',
    label: 'Borealis Curtain',
    deep: '#030B14',
    primary: '#2DD4BF',
    secondary: '#38BDF8',
    accent: '#34D399',
    gold: '#A78BFA',
    tintRgba: 'rgba(45, 212, 191, ',
    lineColor: '#5EEAD4',
  },
  {
    id: 'orion',
    label: 'Orion Veil',
    deep: '#060416',
    primary: '#A78BFA',
    secondary: '#60A5FA',
    accent: '#E879F9',
    gold: '#FBBF24',
    tintRgba: 'rgba(167, 139, 250, ',
    lineColor: '#C4B5FD',
  },
  {
    id: 'lagoon',
    label: 'Lagoon Drift',
    deep: '#050816',
    primary: '#FB7185',
    secondary: '#22D3EE',
    accent: '#F59E0B',
    gold: '#818CF8',
    tintRgba: 'rgba(34, 211, 238, ',
    lineColor: '#67E8F9',
  },
  {
    id: 'galactic_core',
    label: 'Galactic Core',
    deep: '#09050F',
    primary: '#FBBF24',
    secondary: '#F43F5E',
    accent: '#FB923C',
    gold: '#38BDF8',
    tintRgba: 'rgba(251, 191, 36, ',
    lineColor: '#FDE047',
  },
];

interface DeathShard {
  angle: number;
  speed: number;
  drag: number;
  size: number;
  aspect: number;
  rot: number;
  rotSpeed: number;
  color: string;
  kind: 'tri' | 'sliver' | 'diamond';
}

interface DeathSpeedLine {
  angle: number;
  innerR: number;
  length: number;
  halfWidth: number;
  tone: 'white' | 'primary' | 'secondary';
}

interface AmbientStar {
  x: number;
  y: number;
  size: number;
  phase: number;
  speed: number;
  color: string;
}

interface DeathCrackPoint {
  x: number;
  y: number;
}

interface DeathCrack {
  points: DeathCrackPoint[];
  branches: DeathCrackPoint[][];
  width: number;
  accent: boolean;
}

interface DeathEmber {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  tone: number;
}

interface DeathSpiralParticle {
  baseAngle: number;
  baseRadius: number;
  arm: number;
  size: number;
  speed: number;
  color: string;
  phase: number;
}

interface DeathMeteor {
  x: number;
  y: number;
  speed: number;
  len: number;
  width: number;
  delay: number;
  period: number;
  color: string;
}

interface DeathPrismSlice {
  offset: number;
  height: number;
  shift: number;
  color: string;
}

interface DeathGlassPane {
  cx: number;
  cy: number;
  verts: { x: number; y: number }[];
  vx: number;
  vy: number;
  rotSpeed: number;
  delay: number;
}

interface DeathBoltSeg {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  width: number;
  depth: number;
}

interface DeathDustPlume {
  dx: number;
  dy: number;
  vx: number;
  vy: number;
  baseR: number;
  growR: number;
  tone: 'light' | 'mid' | 'dark';
  delay: number;
  phase: number;
}

interface DeathSandClod {
  angle: number;
  speed: number;
  size: number;
  rot: number;
  rotSpeed: number;
  gravity: number;
  isSpice: boolean;
  isBlueSpice: boolean;
}

interface DeathPetal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  rotSpeed: number;
  phase: number;
  tone: number;
}

interface DeathAccretionStreak {
  angle: number;
  rStart: number;
  len: number;
  speed: number;
  width: number;
  phase: number;
  upper: boolean;
}

interface DeathCrow {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  flapSpeed: number;
  phase: number;
  isFeather: boolean;
}

interface DeathShrineSlash {
  x: number;
  y: number;
  angle: number;
  len: number;
  width: number;
  delay: number;
  period: number;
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
  private fallbackNebulaCanvas: HTMLCanvasElement | null = null;
  private ambientStars: AmbientStar[] = [];
  private cosmicTime = 0;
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
  private deathShards: DeathShard[] = [];
  private deathSpeedLines: DeathSpeedLine[] = [];
  private deathCracks: DeathCrack[] = [];
  private deathEmbers: DeathEmber[] = [];
  private deathSpiral: DeathSpiralParticle[] = [];
  private deathMeteors: DeathMeteor[] = [];
  private deathPrismSlices: DeathPrismSlice[] = [];
  private deathGlassPanes: DeathGlassPane[] = [];
  private deathBoltSegs: DeathBoltSeg[] = [];
  private deathDustPlumes: DeathDustPlume[] = [];
  private deathSandClods: DeathSandClod[] = [];
  private deathPetals: DeathPetal[] = [];
  private deathAccretionStreaks: DeathAccretionStreak[] = [];
  private deathCrows: DeathCrow[] = [];
  private deathShrineSlashes: DeathShrineSlash[] = [];
  private filmGrainPattern: CanvasPattern | null = null;
  private deathStyle: DeathStyle = 'supernova_rift';
  private deathPalette: DeathPalette = DEATH_PALETTES[0];
  private isPreviewingDeath = false;
  private deathStyleBag: DeathStyle[] = [];
  private deathPaletteBag: DeathPalette[] = [];
  private lastDeathStyle: DeathStyle | null = null;
  private lastDeathPaletteId: string | null = null;
  private deathSeed = 1;
  private reducedMotion = false;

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

    this.reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.hatchPattern = this.createHatchPattern();
    this.filmGrainPattern = this.createFilmGrainPattern();
    this.fallbackNebulaCanvas = this.createFallbackNebulaCanvas();
    this.ambientStars = this.createAmbientStars();
    this.activeMap = generateProceduralMap(this.mapSeed);

    this.configureCanvasSize();
    this.seedAttractBalls();
  }

  private createFilmGrainPattern(): CanvasPattern | null {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    if (!g) return null;
    const rng = createSeededRng(0x41c64e6d);
    for (let i = 0; i < 1900; i++) {
      const x = (rng() * 128) | 0;
      const y = (rng() * 128) | 0;
      const bright = rng() > 0.45;
      g.fillStyle = bright ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.34)';
      g.fillRect(x, y, 1, 1);
    }
    return this.ctx.createPattern(c, 'repeat');
  }

  private createAmbientStars(): AmbientStar[] {
    const rng = createSeededRng(0x9e3779b9);
    const palette = ['#FFFFFF', '#E0F2FE', '#FDE68A', '#FBCFE8', '#C4B5FD'];
    const out: AmbientStar[] = [];
    for (let i = 0; i < 96; i++) {
      out.push({
        x: rng() * ARENA_WIDTH,
        y: rng() * ARENA_HEIGHT,
        size: i < 14 ? 1.8 + rng() * 1.4 : 0.8 + rng() * 1.4,
        phase: rng() * TWO_PI,
        speed: 0.7 + rng() * 2.1,
        color: palette[(rng() * palette.length) | 0],
      });
    }
    return out;
  }

  private createFallbackNebulaCanvas(): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = ARENA_WIDTH;
    c.height = ARENA_HEIGHT;
    const g = c.getContext('2d');
    if (!g) return null;
    const rng = createSeededRng(0x7f4a7c15);

    // Deep velvet cosmic sky
    const base = g.createLinearGradient(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    base.addColorStop(0, '#020410');
    base.addColorStop(0.5, '#07051A');
    base.addColorStop(1, '#030816');
    g.fillStyle = base;
    g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Sweeping diagonal Milky Way galactic band with warm golden core bulge
    g.save();
    g.translate(ARENA_WIDTH * 0.5, ARENA_HEIGHT * 0.5);
    g.rotate(-0.42);
    const band = g.createLinearGradient(0, -195, 0, 195);
    band.addColorStop(0, 'rgba(15, 23, 42, 0)');
    band.addColorStop(0.28, 'rgba(56, 189, 248, 0.14)');
    band.addColorStop(0.45, 'rgba(192, 132, 252, 0.24)');
    band.addColorStop(0.54, 'rgba(253, 224, 71, 0.16)');
    band.addColorStop(0.72, 'rgba(244, 63, 94, 0.14)');
    band.addColorStop(1, 'rgba(15, 23, 42, 0)');
    g.fillStyle = band;
    g.fillRect(-540, -195, 1080, 390);
    g.restore();

    // Rich layered emission nebula clouds
    const glows: [number, number, number, string][] = [
      [130, 140, 290, 'rgba(14, 165, 233, 0.30)'],
      [380, 300, 260, 'rgba(236, 72, 153, 0.28)'],
      [560, 410, 280, 'rgba(251, 191, 36, 0.24)'],
      [250, 470, 290, 'rgba(139, 92, 246, 0.28)'],
      [630, 140, 250, 'rgba(20, 184, 166, 0.24)'],
      [420, 260, 140, 'rgba(255, 247, 237, 0.12)'],
    ];
    for (let i = 0; i < glows.length; i++) {
      const [cx, cy, r, col] = glows[i];
      const rad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      rad.addColorStop(0, col);
      rad.addColorStop(1, 'rgba(4, 6, 20, 0)');
      g.fillStyle = rad;
      g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    }

    // Subtle dark dust lane carving depth across the galactic core
    g.save();
    g.translate(ARENA_WIDTH * 0.5, ARENA_HEIGHT * 0.5);
    g.rotate(-0.42);
    for (let i = 0; i < 18; i++) {
      const dx = -420 + rng() * 840;
      const dy = (rng() - 0.5) * 65;
      const r = 28 + rng() * 52;
      const d = g.createRadialGradient(dx, dy, 0, dx, dy, r);
      d.addColorStop(0, 'rgba(3, 3, 12, 0.42)');
      d.addColorStop(1, 'rgba(3, 3, 12, 0)');
      g.fillStyle = d;
      g.beginPath();
      g.arc(dx, dy, r, 0, TWO_PI);
      g.fill();
    }
    g.restore();

    // Dense deep-field star dust & a handful of crisp 4-point diffraction hero stars
    for (let i = 0; i < 240; i++) {
      const x = rng() * ARENA_WIDTH;
      const y = rng() * ARENA_HEIGHT;
      const s = rng() < 0.88 ? 0.8 + rng() * 0.8 : 1.5 + rng() * 1.1;
      g.fillStyle =
        i % 7 === 0
          ? 'rgba(186, 230, 253, 0.78)'
          : i % 9 === 0
            ? 'rgba(254, 240, 138, 0.72)'
            : `rgba(255, 255, 255, ${(0.25 + rng() * 0.65).toFixed(2)})`;
      g.fillRect(x, y, s, s);
    }
    for (let i = 0; i < 8; i++) {
      const hx = 60 + rng() * (ARENA_WIDTH - 120);
      const hy = 50 + rng() * (ARENA_HEIGHT - 100);
      const len = 8 + rng() * 10;
      g.strokeStyle = 'rgba(255,255,255,0.68)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(hx - len, hy);
      g.lineTo(hx + len, hy);
      g.moveTo(hx, hy - len);
      g.lineTo(hx, hy + len);
      g.stroke();
      g.fillStyle = '#FFFFFF';
      g.beginPath();
      g.arc(hx, hy, 1.8, 0, TWO_PI);
      g.fill();
    }
    return c;
  }

  private createHatchPattern(): CanvasPattern | null {
    if (typeof document === 'undefined') return null;
    const tile = document.createElement('canvas');
    tile.width = 10;
    tile.height = 10;
    const tctx = tile.getContext('2d');
    if (!tctx) return null;
    tctx.fillStyle = '#EAEAE6';
    tctx.fillRect(0, 0, 10, 10);
    tctx.strokeStyle = '#D4D4CE';
    tctx.lineWidth = 1.25;
    tctx.beginPath();
    tctx.moveTo(-2, 8);
    tctx.lineTo(8, -2);
    tctx.moveTo(2, 12);
    tctx.lineTo(12, 2);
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
    this.deathCause = null;
    this.deathPressedKey = null;
    this.deathTimer = 0;
    this.deathMomentActive = false;
    this.deathRecordFinalized = false;
    this.isPreviewingDeath = false;
    this.waveBanner = null;
    this.waveBannerTimer = 0;
    this.blueBallsSpawned = 0;
    this.telegraphs.length = 0;
    this.seedAttractBalls();
    this.needsRender = true;
    this.pushHud(true);
  }

  public previewDeathStyle(style: DeathStyle) {
    this.state = 'GAME_OVER';
    this.isPreviewingDeath = true;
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

    // Place a single clean killer sphere for the impact halo & trajectory line
    const killerId = -999;
    this.balls = [
      {
        id: killerId,
        archetype: 'sniper',
        x: this.deathImpactX + 16,
        y: this.deathImpactY - 10,
        prevX: this.deathImpactX + 26,
        prevY: this.deathImpactY - 14,
        vx: -260,
        vy: 110,
        radius: 11,
        age: 1.5,
        maxAge: 10,
        grazed: false,
        originX: this.deathKillerOriginX,
        originY: this.deathKillerOriginY,
        dirX: -0.92,
        dirY: 0.39,
        perpX: -0.39,
        perpY: -0.92,
        baseSpeed: 280,
        waveAmp: 0,
        waveFreq: 0,
        wavePhase: 0,
        bouncesLeft: 0,
        splitAtAge: 0,
        hasSplit: true,
        phaseState: 0,
        phaseTimer: 0,
        turnRate: 0,
        hasEntered: true,
        isDanger: true,
      },
    ];
    this.killerBallId = killerId;

    this.buildDeathFx(style);
    this.needsRender = true;
    soundEngine.playHit();
    this.render();
    this.pushHud(true);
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
        // Keep rendering forever so ambient embers, drift & breathing prompt stay alive
        this.needsRender = true;
        // Finalize exported video once the full cinematic sequence finishes developing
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
    this.endRun(killer, null, 'ball');
  }

  private endRun(
    killer: Ball | null,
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

    this.buildDeathFx();
    this.needsRender = true;
    soundEngine.playHit();
    this.render();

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

  private pickNextDeathStyle(): DeathStyle {
    if (this.deathStyleBag.length === 0) {
      this.deathStyleBag = [...DEATH_STYLES];
      for (let i = this.deathStyleBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.deathStyleBag[i], this.deathStyleBag[j]] = [
          this.deathStyleBag[j],
          this.deathStyleBag[i],
        ];
      }
      if (this.lastDeathStyle && this.deathStyleBag[0] === this.lastDeathStyle) {
        const swapIdx = 1 + Math.floor(Math.random() * (this.deathStyleBag.length - 1));
        [this.deathStyleBag[0], this.deathStyleBag[swapIdx]] = [
          this.deathStyleBag[swapIdx],
          this.deathStyleBag[0],
        ];
      }
    }
    const chosen = this.deathStyleBag.shift()!;
    this.lastDeathStyle = chosen;
    return chosen;
  }

  private pickNextDeathPalette(): DeathPalette {
    if (this.deathPaletteBag.length === 0) {
      this.deathPaletteBag = [...DEATH_PALETTES];
      for (let i = this.deathPaletteBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.deathPaletteBag[i], this.deathPaletteBag[j]] = [
          this.deathPaletteBag[j],
          this.deathPaletteBag[i],
        ];
      }
      if (this.lastDeathPaletteId && this.deathPaletteBag[0].id === this.lastDeathPaletteId) {
        const swapIdx = 1 + Math.floor(Math.random() * (this.deathPaletteBag.length - 1));
        [this.deathPaletteBag[0], this.deathPaletteBag[swapIdx]] = [
          this.deathPaletteBag[swapIdx],
          this.deathPaletteBag[0],
        ];
      }
    }
    const chosen = this.deathPaletteBag.shift()!;
    this.lastDeathPaletteId = chosen.id;
    return chosen;
  }

  private renderCosmicBackdrop(ctx: CanvasRenderingContext2D, alpha = 1, tintPalette?: DeathPalette) {
    ctx.save();
    ctx.globalAlpha = alpha;
    if (this.fallbackNebulaCanvas) {
      ctx.drawImage(this.fallbackNebulaCanvas, 0, 0);
    } else {
      ctx.fillStyle = tintPalette?.deep ?? '#040614';
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    }

    if (tintPalette) {
      // Shift mood per death palette so each finale has a distinct cosmic wash
      const g = ctx.createRadialGradient(
        this.deathImpactX,
        this.deathImpactY,
        24,
        this.deathImpactX,
        this.deathImpactY,
        490,
      );
      g.addColorStop(0, `${tintPalette.tintRgba}0.34)`);
      g.addColorStop(0.55, `${tintPalette.tintRgba}0.12)`);
      g.addColorStop(1, 'rgba(4, 6, 18, 0.58)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    }

    // Subtle twinkling stars inside the cosmic death reveal
    if (!this.reducedMotion && this.ambientStars.length > 0) {
      const t = this.cosmicTime;
      for (let i = 0; i < this.ambientStars.length; i++) {
        const st = this.ambientStars[i];
        const a = alpha * (0.28 + 0.62 * (0.5 + 0.5 * Math.sin(t * st.speed + st.phase)));
        ctx.globalAlpha = a;
        ctx.fillStyle = i % 5 === 0 && tintPalette ? tintPalette.secondary : st.color;
        ctx.fillRect(st.x, st.y, st.size, st.size);
      }
    }
    ctx.restore();
  }

  private renderMap(ctx: CanvasRenderingContext2D, map: ProceduralMap) {
    // Subtle drafting dot grid on light paper arena for spatial orientation
    ctx.fillStyle = '#E4E4E0';
    for (let gx = 38; gx < ARENA_WIDTH; gx += 38) {
      for (let gy = 38; gy < ARENA_HEIGHT; gy += 38) {
        ctx.fillRect(gx - 1, gy - 1, 2, 2);
      }
    }

    // Soft architectural offset shadow beneath walls
    ctx.fillStyle = 'rgba(17, 17, 17, 0.06)';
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

    // Crisp light-hatched walls with ink borders
    const fill = this.hatchPattern ?? '#EAEAE6';
    ctx.fillStyle = fill;
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 1.75;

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

  private buildDeathFx(overrideStyle?: DeathStyle) {
    this.deathStyle = overrideStyle ?? this.pickNextDeathStyle();
    this.deathPalette =
      this.deathStyle === 'shai_hulud'
        ? ARRAKIS_PALETTE
        : this.deathStyle === 'crimson_moon'
          ? BLOOD_MOON_PALETTE
          : this.deathStyle === 'crimson_pole'
            ? AKATSUKI_PALETTE
            : this.deathStyle === 'domain_shrine'
              ? SHRINE_PALETTE
              : this.deathStyle === 'titan_wall'
                ? TITAN_PALETTE
                : this.deathStyle === 'spirit_beam'
                  ? KI_PALETTE
                  : this.pickNextDeathPalette();
    this.deathSeed = ((Date.now() ^ (Math.round(this.elapsed * 1000) * 2654435761)) >>> 0) || 1;
    const rng = createSeededRng(this.deathSeed);
    const ix = this.deathImpactX;
    const iy = this.deathImpactY;
    const slashAng = this.deathSlashAngle;
    const pal = this.deathPalette;

    // 1. Debris shards tinted by the chosen nebula palette
    const shards: DeathShard[] = [];
    for (let i = 0; i < 68; i++) {
      const aligned = i < 24;
      const baseAngle = aligned
        ? slashAng + (i % 2 === 0 ? 0 : Math.PI) + (rng() - 0.5) * 0.52
        : rng() * TWO_PI;
      const speed = aligned ? 240 + rng() * 520 : 100 + rng() * 440;
      const cRoll = rng();
      const color =
        cRoll < 0.30
          ? pal.primary
          : cRoll < 0.58
            ? pal.secondary
            : cRoll < 0.80
              ? pal.gold
              : '#FFFFFF';
      const kRoll = rng();
      const kind: DeathShard['kind'] =
        kRoll < 0.44 ? 'sliver' : kRoll < 0.76 ? 'tri' : 'diamond';
      shards.push({
        angle: baseAngle,
        speed,
        drag: 2.0 + rng() * 2.0,
        size: kind === 'sliver' ? 10 + rng() * 20 : 5 + rng() * 12,
        aspect: kind === 'sliver' ? 0.13 + rng() * 0.14 : 0.42 + rng() * 0.35,
        rot: baseAngle + (rng() - 0.5) * 0.85,
        rotSpeed: (rng() - 0.5) * 14,
        color,
        kind,
      });
    }
    this.deathShards = shards;

    // 2. Radial speed lines (shuchu-sen)
    const speedLines: DeathSpeedLine[] = [];
    for (let i = 0; i < 96; i++) {
      const angle = (i / 96) * TWO_PI + (rng() - 0.5) * 0.06;
      const innerR = 34 + rng() * 165;
      const length = 240 + rng() * 520;
      const halfWidth = 0.8 + rng() * 4.4;
      const tRoll = rng();
      const tone: DeathSpeedLine['tone'] =
        tRoll < 0.28 ? 'primary' : tRoll < 0.58 ? 'secondary' : 'white';
      speedLines.push({ angle, innerR, length, halfWidth, tone });
    }
    this.deathSpeedLines = speedLines;

    // 3. Jagged branching fracture cracks
    const cracks: DeathCrack[] = [];
    for (let i = 0; i < 12; i++) {
      const baseAngle =
        i < 2
          ? slashAng + i * Math.PI + (rng() - 0.5) * 0.1
          : (i / 12) * TWO_PI + (rng() - 0.5) * 0.32;
      const pts: DeathCrackPoint[] = [{ x: ix, y: iy }];
      const branches: DeathCrackPoint[][] = [];
      let cx = ix;
      let cy = iy;
      let curAng = baseAngle;
      const steps = 6 + ((rng() * 5) | 0);
      for (let s = 0; s < steps; s++) {
        const segLen = 36 + rng() * 94;
        curAng += (rng() - 0.5) * 0.42;
        cx += Math.cos(curAng) * segLen;
        cy += Math.sin(curAng) * segLen;
        pts.push({ x: cx, y: cy });

        if (s >= 1 && s <= steps - 2 && rng() < 0.6) {
          const bPts: DeathCrackPoint[] = [{ x: cx, y: cy }];
          let bx = cx;
          let by = cy;
          let bAng = curAng + (rng() < 0.5 ? -1 : 1) * (0.45 + rng() * 0.45);
          const bSteps = 2 + ((rng() * 2) | 0);
          for (let bs = 0; bs < bSteps; bs++) {
            const bLen = 22 + rng() * 54;
            bAng += (rng() - 0.5) * 0.36;
            bx += Math.cos(bAng) * bLen;
            by += Math.sin(bAng) * bLen;
            bPts.push({ x: bx, y: by });
          }
          branches.push(bPts);
        }
      }
      cracks.push({
        points: pts,
        branches,
        width: i < 2 ? 2.4 : 1.05 + rng() * 1.4,
        accent: i < 2 || rng() < 0.32,
      });
    }
    this.deathCracks = cracks;

    // 4. Drifting nebula embers
    const embers: DeathEmber[] = [];
    for (let i = 0; i < 36; i++) {
      embers.push({
        x: rng() * ARENA_WIDTH,
        y: rng() * ARENA_HEIGHT,
        vx: (rng() - 0.45) * 20,
        vy: -7 - rng() * 20,
        size: 1.5 + rng() * 3.0,
        phase: rng() * TWO_PI,
        tone: (rng() * 4) | 0,
      });
    }
    this.deathEmbers = embers;

    // 5. Spiral galaxy particles (for spiral_singularity)
    const spiral: DeathSpiralParticle[] = [];
    const spiralColors = [pal.primary, pal.secondary, pal.accent, pal.gold, '#FFFFFF'];
    for (let i = 0; i < 116; i++) {
      const arm = i % 3;
      const baseRadius = 18 + Math.pow(rng(), 0.72) * 320;
      const twist = baseRadius * 0.0145;
      spiral.push({
        baseAngle: (arm * TWO_PI) / 3 + twist + (rng() - 0.5) * 0.48,
        baseRadius,
        arm,
        size: 1.2 + rng() * 3.2,
        speed: 0.25 + (1 - baseRadius / 360) * 0.75,
        color: spiralColors[(rng() * spiralColors.length) | 0],
        phase: rng() * TWO_PI,
      });
    }
    this.deathSpiral = spiral;

    // 6. Shooting stars / meteors (for prism_cascade)
    const meteors: DeathMeteor[] = [];
    for (let i = 0; i < 18; i++) {
      meteors.push({
        x: -60 + rng() * (ARENA_WIDTH + 180),
        y: -40 + rng() * (ARENA_HEIGHT * 0.72),
        speed: 210 + rng() * 280,
        len: 46 + rng() * 98,
        width: 1.2 + rng() * 2.2,
        delay: rng() * 2.2,
        period: 1.9 + rng() * 2.4,
        color: spiralColors[(rng() * spiralColors.length) | 0],
      });
    }
    this.deathMeteors = meteors;

    // 7. Diagonal prism refraction slices (for prism_cascade)
    const slices: DeathPrismSlice[] = [];
    const bandCount = 5;
    let cursorY = 0;
    for (let i = 0; i < bandCount; i++) {
      const h = i === bandCount - 1 ? ARENA_HEIGHT - cursorY : 95 + rng() * 55;
      slices.push({
        offset: cursorY,
        height: h,
        shift: (i % 2 === 0 ? 1 : -1) * (18 + rng() * 34),
        color: spiralColors[i % spiralColors.length],
      });
      cursorY += h;
    }
    this.deathPrismSlices = slices;

    // 8. Shattering white paper-glass panes (for aurora_shatter)
    const panes: DeathGlassPane[] = [];
    const cols = 6;
    const rows = 5;
    const cellW = ARENA_WIDTH / cols;
    const cellH = ARENA_HEIGHT / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x0 = c * cellW;
        const y0 = r * cellH;
        const x1 = x0 + cellW;
        const y1 = y0 + cellH;
        const mx = x0 + cellW * (0.28 + rng() * 0.44);
        const my = y0 + cellH * (0.28 + rng() * 0.44);
        const tris = [
          [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: mx, y: my }],
          [{ x: x1, y: y0 }, { x: x1, y: y1 }, { x: mx, y: my }],
          [{ x: x1, y: y1 }, { x: x0, y: y1 }, { x: mx, y: my }],
          [{ x: x0, y: y1 }, { x: x0, y: y0 }, { x: mx, y: my }],
        ];
        for (let k = 0; k < tris.length; k++) {
          const verts = tris[k];
          const cx = (verts[0].x + verts[1].x + verts[2].x) / 3;
          const cy = (verts[0].y + verts[1].y + verts[2].y) / 3;
          const dx = cx - ix;
          const dy = cy - iy;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          panes.push({
            cx,
            cy,
            verts,
            vx: (dx / dist) * (80 + rng() * 190) + (rng() - 0.5) * 70,
            vy: (dy / dist) * (60 + rng() * 160) + 120 + rng() * 150,
            rotSpeed: (rng() - 0.5) * 4.8,
            delay: (dist / 620) * 0.24 + rng() * 0.06,
          });
        }
      }
    }
    this.deathGlassPanes = panes;

    // 9. Multi-forked lightning bolt tree (for lightning_tempest)
    const boltSegs: DeathBoltSeg[] = [];
    const buildBranch = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      steps: number,
      jitter: number,
      width: number,
      depth: number,
    ) => {
      let px = x0;
      let py = y0;
      for (let s = 1; s <= steps; s++) {
        const f = s / steps;
        const nx =
          s === steps ? x1 : x0 + (x1 - x0) * f + (rng() - 0.5) * jitter;
        const ny =
          s === steps ? y1 : y0 + (y1 - y0) * f + (rng() - 0.5) * (jitter * 0.25);
        boltSegs.push({ x0: px, y0: py, x1: nx, y1: ny, width, depth });
        if (depth < 2 && s > 0 && s < steps && rng() < (depth === 0 ? 0.55 : 0.35)) {
          const bDir = rng() < 0.5 ? -1 : 1;
          const bLen = (depth === 0 ? 110 : 52) + rng() * (depth === 0 ? 140 : 60);
          const bAng = Math.PI * 0.5 + bDir * (0.35 + rng() * 0.55);
          buildBranch(
            nx,
            ny,
            nx + Math.cos(bAng) * bLen,
            ny + Math.sin(bAng) * bLen,
            depth === 0 ? 5 : 3,
            depth === 0 ? 34 : 18,
            width * 0.48,
            depth + 1,
          );
        }
        px = nx;
        py = ny;
      }
    };
    const skyStartX = clamp(ix + (rng() - 0.5) * 190, 80, ARENA_WIDTH - 80);
    buildBranch(skyStartX, -12, ix, iy, 13, 62, 6.2, 0);
    this.deathBoltSegs = boltSegs;

    // 10. Boiling sand breach plumes & flying debris/spice (for shai_hulud)
    const plumes: DeathDustPlume[] = [];
    for (let i = 0; i < 34; i++) {
      const spreadX = (rng() - 0.5) * 280;
      const toneRoll = rng();
      plumes.push({
        dx: spreadX,
        dy: -16 + rng() * 58,
        vx: spreadX * (0.35 + rng() * 0.55) + (rng() - 0.5) * 35,
        vy: -14 - rng() * 48,
        baseR: 26 + rng() * 44,
        growR: 34 + rng() * 62,
        tone: toneRoll < 0.34 ? 'light' : toneRoll < 0.72 ? 'mid' : 'dark',
        delay: rng() * 0.25,
        phase: rng() * TWO_PI,
      });
    }
    this.deathDustPlumes = plumes;

    const clods: DeathSandClod[] = [];
    for (let i = 0; i < 82; i++) {
      const isSpice = i >= 44;
      clods.push({
        angle: -Math.PI * 0.1 - rng() * Math.PI * 0.8 + (rng() - 0.5) * 0.18,
        speed: isSpice ? 70 + rng() * 280 : 140 + rng() * 420,
        size: isSpice ? 1.5 + rng() * 3.1 : 2.5 + rng() * 6.5,
        rot: rng() * TWO_PI,
        rotSpeed: (rng() - 0.5) * 10,
        gravity: isSpice ? 26 + rng() * 38 : 260 + rng() * 240,
        isSpice,
        isBlueSpice: isSpice && rng() < 0.28,
      });
    }
    this.deathSandClods = clods;

    // 11. Drifting petals / crimson ash (for crimson_moon)
    const petals: DeathPetal[] = [];
    for (let i = 0; i < 42; i++) {
      petals.push({
        x: rng() * ARENA_WIDTH,
        y: rng() * ARENA_HEIGHT,
        vx: -28 - rng() * 44,
        vy: 14 + rng() * 28,
        size: 3.5 + rng() * 5.2,
        rot: rng() * TWO_PI,
        rotSpeed: (rng() - 0.5) * 2.8,
        phase: rng() * TWO_PI,
        tone: (rng() * 3) | 0,
      });
    }
    this.deathPetals = petals;

    // 12. Relativistic accretion streaks (for black_hole)
    const streaks: DeathAccretionStreak[] = [];
    for (let i = 0; i < 48; i++) {
      streaks.push({
        angle: rng() * TWO_PI,
        rStart: 78 + rng() * 260,
        len: 0.22 + rng() * 0.45,
        speed: 0.45 + rng() * 0.95,
        width: 1.0 + rng() * 2.4,
        phase: rng() * TWO_PI,
        upper: i % 2 === 0,
      });
    }
    this.deathAccretionStreaks = streaks;

    // 13. Exploding flock of crows & feathers (for crimson_pole)
    const crows: DeathCrow[] = [];
    for (let i = 0; i < 42; i++) {
      const isFeather = i >= 18;
      const ang = (rng() - 0.5) * TWO_PI;
      const speed = isFeather ? 32 + rng() * 90 : 95 + rng() * 195;
      crows.push({
        x: ARENA_WIDTH * 0.5 + (rng() - 0.5) * 90,
        y: 240 + (rng() - 0.5) * 70,
        vx: Math.cos(ang) * speed + (rng() - 0.5) * 40,
        vy: Math.sin(ang) * speed * 0.65 - (isFeather ? 8 : 34),
        size: isFeather ? 4 + rng() * 4.5 : 10 + rng() * 13,
        flapSpeed: isFeather ? 1.8 + rng() * 2.4 : 7.5 + rng() * 5,
        phase: rng() * TWO_PI,
        isFeather,
      });
    }
    this.deathCrows = crows;

    // 14. Staggered crimson cleave slashes (for domain_shrine)
    const sSlashes: DeathShrineSlash[] = [];
    for (let i = 0; i < 20; i++) {
      sSlashes.push({
        x: 60 + rng() * (ARENA_WIDTH - 120),
        y: 45 + rng() * (ARENA_HEIGHT - 130),
        angle: -0.9 + rng() * 1.8,
        len: 140 + rng() * 340,
        width: 2.2 + rng() * 4.2,
        delay: rng() * 1.8,
        period: 0.75 + rng() * 1.1,
      });
    }
    this.deathShrineSlashes = sSlashes;
  }

  private render() {
    const ctx = this.ctx;
    const isGameOver = this.state === 'GAME_OVER';
    const activeMap = this.getActiveMap();

    // Compute cinematic camera zoom + decaying impact shake during Game Over death sequence
    let camActive = false;
    let camZoom = 1;
    let camFocusX = ARENA_WIDTH / 2;
    let camFocusY = ARENA_HEIGHT / 2;
    let shakeX = 0;
    let shakeY = 0;

    if (isGameOver && !this.reducedMotion) {
      const t = this.deathTimer;
      if (this.deathMomentActive) {
        if (t < DEATH_BEAT_HITSTOP) {
          // Tense anticipation zoom right on contact
          camZoom = 1.05 + (t / DEATH_BEAT_HITSTOP) * 0.06;
        } else if (t < DEATH_BEAT_NEGATIVE) {
          // Violent punch-in during the 3-hit impact frames
          const p = (t - DEATH_BEAT_HITSTOP) / (DEATH_BEAT_NEGATIVE - DEATH_BEAT_HITSTOP);
          camZoom = 1.11 + p * 0.14;
        } else {
          // Smooth, lingering theatrical settle + subtle alive breathing drift
          const settleP = clamp((t - DEATH_BEAT_NEGATIVE) / 1.9, 0, 1);
          const eased = 1 - Math.pow(1 - settleP, 3);
          const breathe = Math.sin((t - DEATH_BEAT_NEGATIVE) * 0.9) * 0.008;
          camZoom = 1.25 - eased * 0.15 + breathe;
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

      // Sharp decaying anime impact shake erupting right after the hitstop freeze
      if (this.deathMomentActive && t >= DEATH_BEAT_HITSTOP && t < 1.05) {
        const st = t - DEATH_BEAT_HITSTOP;
        const norm = st / (1.05 - DEATH_BEAT_HITSTOP);
        const amp = Math.pow(1 - norm, 2.2) * (t < DEATH_BEAT_NEGATIVE ? 22 : 12);
        shakeX = Math.sin(st * 175 + 1.1) * amp;
        shakeY = Math.cos(st * 215 + 0.6) * amp;
      }
      camActive = camZoom > 1.001 || shakeX !== 0 || shakeY !== 0 || this.deathMomentActive;
    }

    // Solid pure white arena paper base during gameplay; cosmic void only during death finale
    ctx.fillStyle = isGameOver ? this.deathPalette.deep : '#FFFFFF';
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    if (camActive) {
      ctx.save();
      const overscan = Math.abs(shakeX) > 0.1 || Math.abs(shakeY) > 0.1 ? 1.06 : 1;
      const totalZoom = camZoom * overscan;
      const halfW = ARENA_WIDTH / (2 * totalZoom);
      const halfH = ARENA_HEIGHT / (2 * totalZoom);
      const safeFx = clamp(camFocusX, halfW, ARENA_WIDTH - halfW);
      const safeFy = clamp(camFocusY, halfH, ARENA_HEIGHT - halfH);
      ctx.translate(ARENA_WIDTH / 2 + shakeX, ARENA_HEIGHT / 2 + shakeY);
      ctx.scale(totalZoom, totalZoom);
      ctx.translate(-safeFx, -safeFy);
    }

    // Crisp minimalist white arena canvas outside death
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Procedural dungeon shape / walls (beneath threats so balls always pop)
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
      ctx.strokeStyle = urgent ? 'rgba(220, 38, 38, 0.32)' : 'rgba(17, 17, 17, 0.2)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash(DASH_GRACE);
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, this.zoneRadius, 0, TWO_PI);
      ctx.stroke();
      ctx.setLineDash(DASH_EMPTY);

      // Depleting countdown arc
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = urgent ? 2.2 : 1.75;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, this.zoneRadius + 4, -HALF_PI, -HALF_PI + frac * TWO_PI);
      ctx.stroke();

      // Tiny center target point
      ctx.fillStyle = strokeColor;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, 3, 0, TWO_PI);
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

    // Single batched fill for all standard gray spheres
    ctx.fillStyle = '#9CA3AF';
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
      ctx.fillStyle = '#6B7280';
      ctx.beginPath();
      for (let i = 0; i < shards.length; i++) {
        const b = shards[i];
        ctx.moveTo(b.x + b.radius, b.y);
        ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      }
      ctx.fill();
    }

    // Batched seekers (ink disc + white reticle ring + crimson core)
    if (seekers.length > 0) {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      for (let i = 0; i < seekers.length; i++) {
        const b = seekers[i];
        ctx.moveTo(b.x + b.radius, b.y);
        ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      }
      ctx.fill();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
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
        ctx.moveTo(b.x + 2.4, b.y);
        ctx.arc(b.x, b.y, 2.4, 0, TWO_PI);
      }
      ctx.fill();
    }

    // Batched weavers (ink disc + white sine wave)
    if (weavers.length > 0) {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      for (let i = 0; i < weavers.length; i++) {
        const b = weavers[i];
        ctx.moveTo(b.x + b.radius, b.y);
        ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      }
      ctx.fill();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.65;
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

    // Bouncers (ink disc + bounce ring + remaining bounce count)
    if (bouncers.length > 0) {
      ctx.fillStyle = '#111111';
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
        ctx.strokeStyle = b.bouncesLeft > 0 ? '#111111' : '#9CA3AF';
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

    // Splitters (ink disc + 3 orbiting white dots, pulses crimson right before split)
    for (let i = 0; i < splitters.length; i++) {
      const b = splitters[i];
      const timeLeft = b.splitAtAge - b.age;
      const pulsing = timeLeft < 0.45 && timeLeft > 0;
      const r = pulsing ? b.radius * (1 + Math.sin(b.age * 36) * 0.08) : b.radius;

      ctx.fillStyle = pulsing ? '#DC2626' : '#111111';
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, TWO_PI);
      ctx.fill();

      const orbit = pulsing ? 5.2 * (r / b.radius) : 5.2;
      const dotR = pulsing ? 2.2 * (r / b.radius) : 2.2;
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

    // Snipers (ink diamond dart with crimson nose)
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

    // Chargers / Lungers (ink diamond with white ring & crimson core)
    if (chargers.length > 0) {
      for (let i = 0; i < chargers.length; i++) {
        const b = chargers[i];
        if (b.phaseState === 1) {
          ctx.strokeStyle = 'rgba(220, 38, 38, 0.65)';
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

    // Orbiters / Curvers (ink disc with white curved arc)
    if (orbiters.length > 0) {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      for (let i = 0; i < orbiters.length; i++) {
        const b = orbiters[i];
        ctx.moveTo(b.x + b.radius, b.y);
        ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      }
      ctx.fill();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.7;
      for (let i = 0; i < orbiters.length; i++) {
        const b = orbiters[i];
        const heading = Math.atan2(b.vy, b.vx);
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius * 0.56, heading - 1.15, heading + 0.65);
        ctx.stroke();
      }
    }

    // Mines / Burst (ink core with dashed crimson countdown ring)
    if (mines.length > 0) {
      for (let i = 0; i < mines.length; i++) {
        const b = mines[i];
        const armed = b.phaseState === 1;
        const frac = armed ? clamp(b.phaseTimer / 1.05, 0, 1) : 1;

        ctx.strokeStyle = '#DC2626';
        ctx.lineWidth = armed ? 2.1 : 1.4;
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
        ctx.arc(b.x, b.y, 2.7, 0, TWO_PI);
        ctx.fill();
      }
    }

    // Highlight exact colliding ball on game over
    if (killerBall) {
      ctx.strokeStyle = this.deathPalette.primary;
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

      // Depleting countdown ring
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = urgent ? 2.2 : 1.9;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, r + 4.5, -HALF_PI, -HALF_PI + frac * TWO_PI);
      ctx.stroke();

      // Light-blue fill with crisp rim
      ctx.fillStyle = fillColor;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, r, 0, TWO_PI);
      ctx.fill();

      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.arc(this.zoneX, this.zoneY, r, 0, TWO_PI);
      ctx.stroke();

      // Distinct '+' mark so shape alone separates it from every threat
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

    // Render player dot
    this.renderPlayer(ctx);

    // World-space death spotlight (inside camera zoom)
    if (isGameOver) {
      this.renderDeathWorldOverlay(ctx, killerBall);
    }

    if (camActive) {
      ctx.restore();
    }

    // Screen-space cosmic nebula death sequence (5 distinct non-repeating styles)
    if (isGameOver) {
      this.renderDeathScreenOverlay(ctx, killerBall);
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

      // Draw subtle bottom-left map label during active play
      if (activeMap && this.state === 'PLAYING') {
        ctx.font = '500 11px "IBM Plex Mono", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = 'rgba(17, 17, 17, 0.52)';
        ctx.fillText(activeMap.name, 14, ARENA_HEIGHT - 10);
      }

      // Draw crisp ink tier progress hairline directly on canvas
      if (this.state === 'PLAYING') {
        const progress = this.adaptiveEnabled
          ? computeAdaptiveParams(this.getEffectiveRating(), this.elapsed).tierProgress
          : getTierForTime(this.elapsed, this.mode).progress;
        ctx.fillStyle = 'rgba(17, 17, 17, 0.08)';
        ctx.fillRect(0, ARENA_HEIGHT - 2, ARENA_WIDTH, 2);
        ctx.fillStyle = '#111111';
        ctx.fillRect(0, ARENA_HEIGHT - 2, ARENA_WIDTH * progress, 2);
      }
    }
  }

  private renderKillerBall(ctx: CanvasRenderingContext2D, b: Ball) {
    if (b.archetype === 'standard') {
      ctx.fillStyle = '#9CA3AF';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      ctx.fill();
      return;
    }
    if (b.archetype === 'shard') {
      ctx.fillStyle = '#6B7280';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      ctx.fill();
      return;
    }
    if (b.archetype === 'seeker') {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius * 0.54, 0, TWO_PI);
      ctx.stroke();
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 2.4, 0, TWO_PI);
      ctx.fill();
      return;
    }
    if (b.archetype === 'weaver') {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.65;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(b.x - 6, b.y);
      ctx.quadraticCurveTo(b.x - 3, b.y - 4.5, b.x, b.y);
      ctx.quadraticCurveTo(b.x + 3, b.y + 4.5, b.x + 6, b.y);
      ctx.stroke();
      return;
    }
    if (b.archetype === 'bouncer') {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius - 1.5, 0, TWO_PI);
      ctx.fill();
      ctx.strokeStyle = b.bouncesLeft > 0 ? '#111111' : '#9CA3AF';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius + 1.5, 0, TWO_PI);
      ctx.stroke();
      if (b.bouncesLeft > 0) {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = FONT_BOUNCE;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(b.bouncesLeft), b.x, b.y + 0.5);
      }
      return;
    }
    if (b.archetype === 'splitter') {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      for (let j = 0; j < 3; j++) {
        const ang = b.age * 2.5 + (TWO_PI * j) / 3;
        const dx = b.x + Math.cos(ang) * 5.2;
        const dy = b.y + Math.sin(ang) * 5.2;
        ctx.moveTo(dx + 2.2, dy);
        ctx.arc(dx, dy, 2.2, 0, TWO_PI);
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
      return;
    }
    if (b.archetype === 'charger') {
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
      return;
    }
    if (b.archetype === 'orbiter') {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, TWO_PI);
      ctx.fill();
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
    ctx.arc(b.x, b.y, b.radius - 2, 0, TWO_PI);
    ctx.fill();
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(b.x, b.y, 2.7, 0, TWO_PI);
    ctx.fill();
  }

  private traceCrackPolyline(ctx: CanvasRenderingContext2D, pts: DeathCrackPoint[]) {
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();
  }

  private renderDeathCracks(
    ctx: CanvasRenderingContext2D,
    color: string,
    alpha: number,
    widthScale: number,
    progress = 1,
  ) {
    if (alpha <= 0.01) return;
    const pal = this.deathPalette;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'miter';
    for (let i = 0; i < this.deathCracks.length; i++) {
      const c = this.deathCracks[i];
      ctx.strokeStyle =
        color === 'auto' ? (c.accent ? pal.primary : pal.secondary) : color;
      ctx.lineWidth = c.width * widthScale;
      const maxPts = Math.max(2, Math.ceil(c.points.length * progress));
      ctx.beginPath();
      ctx.moveTo(c.points[0].x, c.points[0].y);
      for (let p = 1; p < maxPts; p++) {
        ctx.lineTo(c.points[p].x, c.points[p].y);
      }
      ctx.stroke();

      if (progress > 0.45) {
        ctx.lineWidth = Math.max(0.75, c.width * 0.55 * widthScale);
        for (let b = 0; b < c.branches.length; b++) {
          this.traceCrackPolyline(ctx, c.branches[b]);
        }
      }
    }
    ctx.restore();
  }

  private renderDeathSpeedLines(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    mode: 'dark' | 'accent' | 'lingering',
    alpha: number,
  ) {
    if (alpha <= 0.01) return;
    const pal = this.deathPalette;
    ctx.save();
    ctx.globalAlpha = alpha;
    for (let i = 0; i < this.deathSpeedLines.length; i++) {
      const sl = this.deathSpeedLines[i];
      if (mode === 'lingering' && i % 2 === 1) continue;
      const cos = Math.cos(sl.angle);
      const sin = Math.sin(sl.angle);
      const px = -sin;
      const py = cos;
      const innerR = mode === 'lingering' ? sl.innerR + 145 : sl.innerR;
      const outerR = innerR + sl.length;
      const tipX = ox + cos * innerR;
      const tipY = oy + sin * innerR;
      const baseX = ox + cos * outerR;
      const baseY = oy + sin * outerR;
      const hw = mode === 'lingering' ? sl.halfWidth * 0.72 : sl.halfWidth * 1.45;

      if (mode === 'dark') {
        ctx.fillStyle =
          sl.tone === 'primary' ? pal.primary : sl.tone === 'secondary' ? pal.secondary : '#FFFFFF';
      } else if (mode === 'accent') {
        ctx.fillStyle = sl.tone === 'white' ? '#FFFFFF' : sl.tone === 'secondary' ? pal.gold : pal.deep;
      } else {
        ctx.fillStyle =
          sl.tone === 'primary' ? pal.primary : sl.tone === 'secondary' ? pal.secondary : 'rgba(248, 250, 252, 0.72)';
      }

      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(baseX + px * hw, baseY + py * hw);
      ctx.lineTo(baseX - px * hw, baseY - py * hw);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private renderDeathSlashArc(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    angle: number,
    length: number,
    width: number,
    color: string,
    alpha: number,
  ) {
    if (alpha <= 0.01 || width <= 0.1) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(ox, oy);
    ctx.rotate(angle);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-length, 0);
    ctx.quadraticCurveTo(0, -width, length, 0);
    ctx.quadraticCurveTo(0, width, -length, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private renderStarFlare(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    outerLen: number,
    innerR: number,
    color: string,
    rotOffset: number,
  ) {
    const spikes = 8;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(rotOffset);
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i / (spikes * 2)) * TWO_PI;
      const r =
        i % 2 === 0
          ? i % 4 === 0
            ? outerLen
            : outerLen * 0.54
          : innerR;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private renderAuroraCurtains(ctx: CanvasRenderingContext2D, age: number, alpha: number) {
    const pal = this.deathPalette;
    const layers = [
      { yBase: 265, amp: 32, freq: 0.0085, speed: 0.65, height: 195, color: pal.accent, op: 0.36 },
      { yBase: 315, amp: 26, freq: 0.011, speed: -0.52, height: 175, color: pal.secondary, op: 0.32 },
      { yBase: 220, amp: 38, freq: 0.0068, speed: 0.41, height: 160, color: pal.primary, op: 0.26 },
    ];
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let l = 0; l < layers.length; l++) {
      const ly = layers[l];
      const grad = ctx.createLinearGradient(0, ly.yBase - ly.height, 0, ly.yBase + 60);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.55, ly.color);
      grad.addColorStop(0.92, '#FFFFFF');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = alpha * ly.op;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, ly.yBase + 60);
      for (let x = 0; x <= ARENA_WIDTH; x += 24) {
        const y =
          ly.yBase +
          Math.sin(x * ly.freq + age * ly.speed + l * 1.9) * ly.amp +
          Math.sin(x * ly.freq * 2.1 - age * ly.speed * 0.6) * (ly.amp * 0.35);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(ARENA_WIDTH, ly.yBase - ly.height);
      for (let x = ARENA_WIDTH; x >= 0; x -= 24) {
        const y =
          ly.yBase -
          ly.height +
          Math.sin(x * ly.freq + age * ly.speed + l * 1.9 + 0.7) * (ly.amp * 0.7);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();

      // Delicate vertical ionizing aurora ray pillars inside each curtain
      ctx.strokeStyle = l === 1 ? '#FFFFFF' : ly.color;
      ctx.lineWidth = 1.6;
      for (let x = 18; x < ARENA_WIDTH; x += 26) {
        const shimmer = 0.25 + 0.75 * Math.max(0, Math.sin(x * 0.04 + age * 1.4 + l * 2.1));
        if (shimmer < 0.45) continue;
        const base =
          ly.yBase + Math.sin(x * ly.freq + age * ly.speed + l * 1.9) * ly.amp;
        ctx.globalAlpha = alpha * ly.op * shimmer * 0.85;
        ctx.beginPath();
        ctx.moveTo(x, base + 12);
        ctx.lineTo(x, base - ly.height * (0.45 + shimmer * 0.4));
        ctx.stroke();
      }
    }
    ctx.restore();

    // Subtle dark curved Earth horizon rim glowing blue at the bottom like orbit photography
    ctx.save();
    ctx.globalAlpha = alpha * 0.92;
    const limbR = 1320;
    const limbCY = ARENA_HEIGHT + limbR - 54;
    const limbGlow = ctx.createRadialGradient(
      ARENA_WIDTH * 0.5,
      limbCY,
      limbR - 14,
      ARENA_WIDTH * 0.5,
      limbCY,
      limbR + 58,
    );
    limbGlow.addColorStop(0, '#020612');
    limbGlow.addColorStop(0.24, '#38BDF8');
    limbGlow.addColorStop(0.45, 'rgba(45, 212, 191, 0.35)');
    limbGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = limbGlow;
    ctx.beginPath();
    ctx.arc(ARENA_WIDTH * 0.5, limbCY, limbR + 58, 0, TWO_PI);
    ctx.fill();
    ctx.fillStyle = '#03050D';
    ctx.beginPath();
    ctx.arc(ARENA_WIDTH * 0.5, limbCY, limbR, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
  }

  private renderSpiralCore(ctx: CanvasRenderingContext2D, ox: number, oy: number, age: number, alpha: number) {
    const pal = this.deathPalette;
    const expand = this.reducedMotion ? 1 : 1 - Math.exp(-age * 2.6);
    const spin = this.reducedMotion ? 0 : age * 0.48;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(this.deathSlashAngle * 0.35 + 0.25);
    ctx.scale(1, 0.56);

    // Soft glowing accretion halo
    const halo = ctx.createRadialGradient(0, 0, 14, 0, 0, 220 * expand + 20);
    halo.addColorStop(0, `${pal.tintRgba}0.55)`);
    halo.addColorStop(0.35, `${pal.tintRgba}0.22)`);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, 240, 0, TWO_PI);
    ctx.fill();

    // Tilted luminous rings
    ctx.globalAlpha = alpha * 0.72;
    ctx.strokeStyle = pal.gold;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, (44 + Math.sin(age * 1.6) * 3) * expand + 12, 0, TWO_PI);
    ctx.stroke();

    ctx.strokeStyle = pal.secondary;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 88 * expand + 20, spin, spin + TWO_PI * 0.72);
    ctx.stroke();

    // Logarithmic spiral starlight particles
    for (let i = 0; i < this.deathSpiral.length; i++) {
      const p = this.deathSpiral[i];
      const ang = p.baseAngle + spin * p.speed;
      const r = p.baseRadius * (0.28 + expand * 0.78);
      const sx = Math.cos(ang) * r;
      const sy = Math.sin(ang) * r;
      const tw = 0.55 + 0.45 * Math.sin(age * 3.1 + p.phase);
      ctx.globalAlpha = alpha * tw * 0.92;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(sx, sy, p.size, 0, TWO_PI);
      ctx.fill();
    }
    ctx.restore();
  }

  private renderEclipseCorona(ctx: CanvasRenderingContext2D, ox: number, oy: number, age: number, alpha: number) {
    const pal = this.deathPalette;
    const grow = this.reducedMotion ? 1 : 1 - Math.exp(-age * 4.2);
    const moonR = 26 + grow * 24;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    // Sweeping corona glow
    const corona = ctx.createRadialGradient(ox, oy, moonR * 0.85, ox, oy, moonR * 4.4);
    corona.addColorStop(0, '#FFFFFF');
    corona.addColorStop(0.16, pal.gold);
    corona.addColorStop(0.36, pal.primary);
    corona.addColorStop(0.66, `${pal.tintRgba}0.24)`);
    corona.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha * 0.92;
    ctx.fillStyle = corona;
    ctx.beginPath();
    ctx.arc(ox, oy, moonR * 4.4, 0, TWO_PI);
    ctx.fill();

    // Rotating delicate solar ray spikes + curved solar prominence loops
    this.renderStarFlare(ctx, ox, oy, moonR * 3.8, moonR * 0.95, pal.secondary, age * 0.14);
    this.renderStarFlare(ctx, ox, oy, moonR * 2.7, moonR * 0.85, pal.gold, -age * 0.09 + 0.4);
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 3.2;
    ctx.globalAlpha = alpha * 0.68;
    for (let p = 0; p < 3; p++) {
      const pa = p * (TWO_PI / 3) + 0.65 + age * 0.08;
      const sx = ox + Math.cos(pa - 0.18) * moonR;
      const sy = oy + Math.sin(pa - 0.18) * moonR;
      const ex = ox + Math.cos(pa + 0.18) * moonR;
      const ey = oy + Math.sin(pa + 0.18) * moonR;
      const cx = ox + Math.cos(pa) * (moonR + 28 + Math.sin(age * 2 + p) * 6);
      const cy = oy + Math.sin(pa) * (moonR + 28 + Math.sin(age * 2 + p) * 6);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(cx, cy, ex, ey);
      ctx.stroke();
    }
    ctx.restore();

    // Pitch-black totality disc
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#04040A';
    ctx.beginPath();
    ctx.arc(ox, oy, moonR, 0, TWO_PI);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(ox, oy, moonR, 0, TWO_PI);
    ctx.stroke();

    // Diamond-ring glint on rim
    const glintAng = this.deathSlashAngle - 0.55;
    const gx = ox + Math.cos(glintAng) * moonR;
    const gy = oy + Math.sin(glintAng) * moonR;
    this.renderStarFlare(ctx, gx, gy, 54 + Math.sin(age * 4) * 6, 3.6, '#FFFFFF', 0.25);
    ctx.restore();
  }

  private renderMeteorShower(ctx: CanvasRenderingContext2D, age: number, alpha: number) {
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < this.deathMeteors.length; i++) {
      const m = this.deathMeteors[i];
      const localT = (age + m.delay) % m.period;
      const p = localT / m.period;
      if (p > 0.78) continue;
      const fade = Math.sin((p / 0.78) * Math.PI);
      const dist = localT * m.speed;
      const headX = m.x + dist * 0.84;
      const headY = m.y + dist * 0.54;
      const tailX = headX - m.len * 0.84;
      const tailY = headY - m.len * 0.54;
      const grad = ctx.createLinearGradient(tailX, tailY, headX, headY);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.7, m.color);
      grad.addColorStop(1, '#FFFFFF');
      ctx.globalAlpha = alpha * fade * 0.9;
      ctx.strokeStyle = grad;
      ctx.lineWidth = m.width;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(headX, headY);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderShaiHuludScene(
    ctx: CanvasRenderingContext2D,
    ix: number,
    iy: number,
    age: number,
    alpha: number,
  ) {
    ctx.save();
    ctx.globalAlpha = alpha;

    // 1. Scorching Arrakis twilight sky gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, ARENA_HEIGHT);
    skyGrad.addColorStop(0, '#180B05');
    skyGrad.addColorStop(0.28, '#451A03');
    skyGrad.addColorStop(0.54, '#9A3412');
    skyGrad.addColorStop(0.76, '#D97706');
    skyGrad.addColorStop(1, '#451A03');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Subtle blazing desert sun halo near horizon
    const sunX = clamp(ARENA_WIDTH - ix * 0.4, 170, ARENA_WIDTH - 150);
    const sunY = 235;
    const sunHalo = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 270);
    sunHalo.addColorStop(0, 'rgba(254, 243, 199, 0.72)');
    sunHalo.addColorStop(0.24, 'rgba(251, 191, 36, 0.42)');
    sunHalo.addColorStop(0.6, 'rgba(217, 119, 6, 0.16)');
    sunHalo.addColorStop(1, 'rgba(217, 119, 6, 0)');
    ctx.fillStyle = sunHalo;
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // 2. Arrakis twin moons (big pale crescent + small distant moon)
    const bigMoonX = sunX > ARENA_WIDTH * 0.5 ? 165 : ARENA_WIDTH - 165;
    const bigMoonY = 128;
    ctx.save();
    ctx.globalAlpha = alpha * 0.82;
    ctx.fillStyle = '#FEF3C7';
    ctx.beginPath();
    ctx.arc(bigMoonX, bigMoonY, 54, 0, TWO_PI);
    ctx.fill();
    ctx.fillStyle = '#3B1606';
    ctx.beginPath();
    ctx.arc(bigMoonX - 18, bigMoonY - 12, 48, 0, TWO_PI);
    ctx.fill();
    // Small second moon
    ctx.fillStyle = 'rgba(253, 230, 138, 0.65)';
    ctx.beginPath();
    ctx.arc(bigMoonX + 86, bigMoonY - 38, 12, 0, TWO_PI);
    ctx.fill();
    ctx.restore();

    // 3. Distant sweeping Arrakis dune ridges
    const drawDuneRidge = (
      baseY: number,
      amp1: number,
      amp2: number,
      phase: number,
      fill: string,
      crestCol: string,
    ) => {
      ctx.beginPath();
      ctx.moveTo(0, ARENA_HEIGHT);
      for (let x = 0; x <= ARENA_WIDTH; x += 24) {
        const y =
          baseY +
          Math.sin(x * 0.0062 + phase) * amp1 +
          Math.cos(x * 0.0135 + phase * 1.4) * amp2;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(ARENA_WIDTH, ARENA_HEIGHT);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();

      ctx.beginPath();
      for (let x = 0; x <= ARENA_WIDTH; x += 24) {
        const y =
          baseY +
          Math.sin(x * 0.0062 + phase) * amp1 +
          Math.cos(x * 0.0135 + phase * 1.4) * amp2;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = crestCol;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    };
    drawDuneRidge(336, 26, 12, 0.4, '#7C2D12', 'rgba(253, 230, 138, 0.3)');
    drawDuneRidge(392, 32, 14, 1.8, '#5C220B', 'rgba(251, 191, 36, 0.34)');

    // 4. Compute colossal worm eruption curve (rises from deep crater behind/opposite impact and towers toward viewer)
    const riseP = this.reducedMotion ? 1 : 1 - Math.pow(1 - clamp(age / 0.85, 0, 1), 3);
    const sway = this.reducedMotion ? 0 : Math.sin(age * 0.9) * 9;
    const fromRight = ix < ARENA_WIDTH * 0.5;
    const mawTargetX = clamp(ix + (fromRight ? 72 : -72), 185, ARENA_WIDTH - 185);
    const mawTargetY = clamp(iy - 42, 165, 315);

    const breachX = fromRight ? ARENA_WIDTH * 0.82 : ARENA_WIDTH * 0.18;
    const breachY = ARENA_HEIGHT - 125;

    // Back-horizon dust veil behind the worm body
    const backMist = ctx.createRadialGradient(breachX, breachY - 30, 30, breachX, breachY - 30, 300);
    backMist.addColorStop(0, 'rgba(251, 191, 36, 0.32)');
    backMist.addColorStop(0.5, 'rgba(180, 83, 9, 0.22)');
    backMist.addColorStop(1, 'rgba(120, 53, 15, 0)');
    ctx.fillStyle = backMist;
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // 5. Draw the COLOSSAL segmented armored Sandworm (Shai-Hulud) — back to front
    const segCount = 18;
    const mawX = breachX + (mawTargetX - breachX) * riseP + sway * 0.6;
    const mawY = breachY + (mawTargetY - breachY) * riseP + Math.cos(age * 0.7) * 5;
    const ctrlX = fromRight ? ARENA_WIDTH * 0.88 : ARENA_WIDTH * 0.12;
    const ctrlY = 58 + sway * 0.9;

    const getSpinePt = (u: number) => {
      const inv = 1 - u;
      return {
        x: inv * inv * breachX + 2 * inv * u * ctrlX + u * u * mawX,
        y: inv * inv * breachY + 2 * inv * u * ctrlY + u * u * mawY,
      };
    };

    // Draw dark ground shadow cast beneath the colossal arch
    ctx.save();
    ctx.globalAlpha = alpha * 0.42;
    ctx.fillStyle = '#120702';
    ctx.beginPath();
    ctx.ellipse(
      (breachX + mawX) * 0.5,
      breachY + 22,
      Math.max(120, Math.abs(mawX - breachX) * 0.72),
      44,
      0,
      0,
      TWO_PI,
    );
    ctx.fill();
    ctx.restore();

    for (let i = 0; i < segCount; i++) {
      const u = i / (segCount - 1);
      const pt = getSpinePt(u);
      const nextPt = getSpinePt(Math.min(1, u + 0.04));
      const tx = nextPt.x - pt.x;
      const ty = nextPt.y - pt.y;
      const segAng = Math.atan2(ty, tx);

      // Massive girth tapering slightly from mid-body up to the monumental gaping maw
      const girth = (96 + Math.sin(u * Math.PI) * 34 + u * 28) * (0.62 + 0.38 * riseP);

      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(segAng);

      // Base curved armored plate shading (sand-lit dorsal crest, deep shadowed belly)
      const plateGrad = ctx.createLinearGradient(0, -girth, 0, girth);
      plateGrad.addColorStop(0, '#FDE68A');
      plateGrad.addColorStop(0.14, '#D97706');
      plateGrad.addColorStop(0.45, '#78350F');
      plateGrad.addColorStop(0.78, '#2C1206');
      plateGrad.addColorStop(1, '#120703');

      ctx.fillStyle = plateGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, girth * 0.48, girth, 0, 0, TWO_PI);
      ctx.fill();

      // Overlapping carapace ring ridge highlight
      ctx.strokeStyle = 'rgba(254, 243, 199, 0.28)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(girth * 0.08, 0, girth * 0.44, girth * 0.96, 0, -Math.PI * 0.62, Math.PI * 0.56);
      ctx.stroke();

      // Deep dark segment seam groove
      ctx.strokeStyle = 'rgba(14, 6, 2, 0.72)';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.ellipse(-girth * 0.08, 0, girth * 0.46, girth * 0.99, 0, 0, TWO_PI);
      ctx.stroke();

      // Subtle longitudinal armored rib striations
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.22)';
      ctx.lineWidth = 1.4;
      for (let r = -4; r <= 4; r++) {
        const ry = (r / 4.8) * girth * 0.85;
        ctx.beginPath();
        ctx.moveTo(-girth * 0.34, ry);
        ctx.lineTo(girth * 0.36, ry);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6. THE MONUMENTAL MAW — gaping tripartite ring packed with concentric crystalline baleen teeth
    const mawR = (116 + Math.sin(age * 1.4) * 4) * (0.45 + 0.55 * riseP);
    ctx.save();
    ctx.translate(mawX, mawY);

    // Outer dusty rim crest
    const lipGrad = ctx.createRadialGradient(0, -mawR * 0.16, mawR * 0.55, 0, 0, mawR * 1.18);
    lipGrad.addColorStop(0, '#451A03');
    lipGrad.addColorStop(0.68, '#92400E');
    lipGrad.addColorStop(0.86, '#D97706');
    lipGrad.addColorStop(1, '#2B1105');
    ctx.fillStyle = lipGrad;
    ctx.beginPath();
    ctx.arc(0, 0, mawR * 1.14, 0, TWO_PI);
    ctx.fill();

    // Subtle tripartite petal creases iconic to Shai-Hulud
    ctx.strokeStyle = 'rgba(20, 9, 4, 0.65)';
    ctx.lineWidth = 4;
    for (let lobe = 0; lobe < 3; lobe++) {
      const a = (lobe * TWO_PI) / 3 - Math.PI * 0.5 + (fromRight ? 0.12 : -0.12);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * mawR * 0.72, Math.sin(a) * mawR * 0.72);
      ctx.lineTo(Math.cos(a) * mawR * 1.12, Math.sin(a) * mawR * 1.12);
      ctx.stroke();
    }

    // Abyssal pitch-black throat with faint fiery spice depth glow
    const throatGrad = ctx.createRadialGradient(0, 0, mawR * 0.05, 0, 0, mawR * 0.94);
    throatGrad.addColorStop(0, '#050201');
    throatGrad.addColorStop(0.58, '#110602');
    throatGrad.addColorStop(0.85, '#431407');
    throatGrad.addColorStop(1, '#78350F');
    ctx.fillStyle = throatGrad;
    ctx.beginPath();
    ctx.arc(0, 0, mawR * 0.92, 0, TWO_PI);
    ctx.fill();

    // Subtle hot furnace glow deep inside the throat
    const coreGlow = ctx.createRadialGradient(0, 0, 4, 0, 0, mawR * 0.68);
    coreGlow.addColorStop(0, 'rgba(251, 146, 60, 0.34)');
    coreGlow.addColorStop(0.5, 'rgba(234, 88, 12, 0.12)');
    coreGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = coreGlow;
    ctx.beginPath();
    ctx.arc(0, 0, mawR * 0.68, 0, TWO_PI);
    ctx.fill();

    // Three concentric tiers of needle-sharp crystalline baleen teeth converging inward!
    const rings: [number, number, number, number, string][] = [
      [0.93, 0.56, 38, 0.08, '#FEF3C7'],
      [0.84, 0.44, 32, 0.15, '#FDE68A'],
      [0.72, 0.28, 24, 0.04, '#F59E0B'],
    ];
    for (let rk = 0; rk < rings.length; rk++) {
      const [outerF, tipF, count, halfSpan, col] = rings[rk];
      ctx.fillStyle = col;
      ctx.globalAlpha = alpha * (rk === 0 ? 0.94 : rk === 1 ? 0.78 : 0.58);
      for (let ti = 0; ti < count; ti++) {
        const a = (ti / count) * TWO_PI + rk * 0.11;
        const lenJit = 0.88 + Math.sin(ti * 3.7 + rk * 2.1) * 0.12;
        const rBase = mawR * outerF;
        const rTip = mawR * (outerF - (outerF - tipF) * lenJit);
        ctx.beginPath();
        ctx.moveTo(Math.cos(a - halfSpan) * rBase, Math.sin(a - halfSpan) * rBase);
        ctx.lineTo(Math.cos(a + 0.015) * rTip, Math.sin(a + 0.015) * rTip);
        ctx.lineTo(Math.cos(a + halfSpan) * rBase, Math.sin(a + halfSpan) * rBase);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.globalAlpha = alpha;

    // Pouring sand waterfalls spilling off the lower lip of the giant maw
    const sandFallGrad = ctx.createLinearGradient(0, mawR * 0.65, 0, mawR * 1.9);
    sandFallGrad.addColorStop(0, 'rgba(253, 230, 138, 0.52)');
    sandFallGrad.addColorStop(0.45, 'rgba(217, 119, 6, 0.28)');
    sandFallGrad.addColorStop(1, 'rgba(217, 119, 6, 0)');
    ctx.fillStyle = sandFallGrad;
    for (let sf = -3; sf <= 3; sf++) {
      const sx = sf * mawR * 0.22;
      const swayOff = Math.sin(age * 2.5 + sf * 1.4) * 6;
      const w = 8 + Math.abs(sf) * 2.5;
      ctx.beginPath();
      ctx.moveTo(sx - w * 0.5, mawR * 0.82);
      ctx.quadraticCurveTo(sx + swayOff, mawR * 1.38, sx - w * 0.9 + swayOff, mawR * 1.95);
      ctx.lineTo(sx + w * 0.9 + swayOff, mawR * 1.95);
      ctx.quadraticCurveTo(sx + swayOff + w * 0.4, mawR * 1.38, sx + w * 0.5, mawR * 0.82);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 7. Foreground dune crest framing the breach + tiny desert walker silhouette for monumental scale
    drawDuneRidge(468, 28, 10, 3.1, '#2B1105', 'rgba(245, 158, 11, 0.46)');
    const figX = fromRight ? 182 : ARENA_WIDTH - 182;
    const figY =
      468 +
      Math.sin(figX * 0.0062 + 3.1) * 28 +
      Math.cos(figX * 0.0135 + 3.1 * 1.4) * 10;
    ctx.save();
    ctx.fillStyle = '#140803';
    // Tiny stillsuit figure with billowing desert cloak + tall thumper spike nearby
    ctx.beginPath();
    ctx.arc(figX, figY - 19, 2.8, 0, TWO_PI);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(figX - 3.5, figY + 1);
    ctx.lineTo(figX - 2, figY - 16);
    ctx.lineTo(figX + 2.5, figY - 16);
    ctx.lineTo(figX + 9 + Math.sin(age * 4) * 2.5, figY - 2);
    ctx.lineTo(figX + 3, figY + 1);
    ctx.closePath();
    ctx.fill();
    // Little thumper beacon emitting faint rhythmic glint
    ctx.fillRect(figX + (fromRight ? 16 : -18), figY - 12, 2, 13);
    ctx.fillStyle = '#38BDF8';
    ctx.globalAlpha = alpha * (0.4 + 0.55 * Math.sin(age * 5));
    ctx.fillRect(figX + (fromRight ? 15.5 : -18.5), figY - 13, 3, 3);
    ctx.restore();

    // Sweeping horizontal wind-blown sand streaks across the desert frame
    if (!this.reducedMotion) {
      ctx.save();
      ctx.strokeStyle = 'rgba(254, 243, 199, 0.14)';
      ctx.lineWidth = 1.4;
      for (let ws = 0; ws < 9; ws++) {
        const wy = 240 + ws * 32;
        const wx = ((ws * 130 + age * (140 + ws * 16)) % (ARENA_WIDTH + 240)) - 120;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + 95 + (ws % 3) * 40, wy + 5);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 8. Boiling crater dust clouds erupting outward from the breach
    for (let i = 0; i < this.deathDustPlumes.length; i++) {
      const pl = this.deathDustPlumes[i];
      const dt = Math.max(0, age - pl.delay);
      const ease = 1 - Math.exp(-dt * 1.8);
      const px = breachX + pl.dx * 0.5 + pl.vx * ease + Math.sin(age * 0.7 + pl.phase) * 10;
      const py = breachY + pl.dy * 0.5 + pl.vy * ease;
      const r = pl.baseR + pl.growR * ease;
      const g = ctx.createRadialGradient(px, py, r * 0.1, px, py, r);
      if (pl.tone === 'light') {
        g.addColorStop(0, 'rgba(254, 215, 170, 0.48)');
        g.addColorStop(1, 'rgba(217, 119, 6, 0)');
      } else if (pl.tone === 'mid') {
        g.addColorStop(0, 'rgba(180, 83, 9, 0.56)');
        g.addColorStop(1, 'rgba(120, 53, 15, 0)');
      } else {
        g.addColorStop(0, 'rgba(67, 20, 7, 0.62)');
        g.addColorStop(1, 'rgba(20, 9, 4, 0)');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, TWO_PI);
      ctx.fill();
    }

    // 9. Flying boulders, sand spray & shimmering golden/blue-within-blue Spice Melange flecks
    for (let i = 0; i < this.deathSandClods.length; i++) {
      const c = this.deathSandClods[i];
      const t = this.reducedMotion ? 0.5 : age * (c.isSpice ? 0.85 : 1.0);
      const originX = c.isSpice ? mawX * 0.45 + breachX * 0.55 : breachX;
      const originY = c.isSpice ? mawY * 0.35 + breachY * 0.65 : breachY;
      const x = originX + Math.cos(c.angle) * c.speed * (c.isSpice ? t : Math.min(t, 2.2));
      const y = originY + Math.sin(c.angle) * c.speed * t + 0.5 * c.gravity * t * t;
      if (y > ARENA_HEIGHT + 30 || x < -40 || x > ARENA_WIDTH + 40) continue;

      if (c.isSpice) {
        const tw = 0.45 + 0.55 * Math.sin(age * 4.2 + i);
        ctx.save();
        ctx.globalAlpha = alpha * tw * 0.9;
        ctx.fillStyle = c.isBlueSpice ? '#38BDF8' : '#FDE68A';
        ctx.beginPath();
        ctx.arc(x, y, c.size, 0, TWO_PI);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(c.rot + c.rotSpeed * t);
        ctx.fillStyle = i % 2 === 0 ? '#271005' : '#78350F';
        ctx.fillRect(-c.size * 0.5, -c.size * 0.4, c.size, c.size * 0.8);
        ctx.restore();
      }
    }

    ctx.restore();
  }

  private renderBlackHoleScene(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    age: number,
    alpha: number,
  ) {
    const pal = this.deathPalette;
    const grow = this.reducedMotion ? 1 : 1 - Math.exp(-age * 2.5);
    const holeR = 44 + grow * 36;
    const tilt = -0.22 + (this.reducedMotion ? 0 : Math.sin(age * 0.3) * 0.03);

    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(tilt);

    // Back warped relativistic gravitational lensing arches (upper & lower photon halos)
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const outerHalo = ctx.createRadialGradient(0, 0, holeR * 0.9, 0, 0, holeR * 4.2);
    outerHalo.addColorStop(0, 'rgba(255, 255, 255, 0.88)');
    outerHalo.addColorStop(0.18, pal.gold);
    outerHalo.addColorStop(0.42, `${pal.tintRgba}0.38)`);
    outerHalo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha * 0.88;
    ctx.fillStyle = outerHalo;
    ctx.beginPath();
    ctx.arc(0, 0, holeR * 4.2, 0, TWO_PI);
    ctx.fill();

    // Lensed upper & lower vertical Einstein ring arches
    ctx.strokeStyle = pal.gold;
    ctx.lineWidth = 10 * grow + 2;
    ctx.globalAlpha = alpha * 0.72;
    ctx.beginPath();
    ctx.ellipse(0, 0, holeR * 1.18, holeR * 1.56, 0, Math.PI * 1.02, Math.PI * 1.98);
    ctx.stroke();

    ctx.strokeStyle = pal.secondary;
    ctx.lineWidth = 6 * grow + 1;
    ctx.globalAlpha = alpha * 0.56;
    ctx.beginPath();
    ctx.ellipse(0, 0, holeR * 1.16, holeR * 1.48, 0, 0.04, Math.PI - 0.04);
    ctx.stroke();

    // Razor-thin back accretion disc arc
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 18 * grow + 4;
    ctx.globalAlpha = alpha * 0.65;
    ctx.beginPath();
    ctx.ellipse(0, 0, holeR * 3.1, holeR * 0.42, 0, Math.PI, TWO_PI);
    ctx.stroke();
    ctx.restore();

    // Inflowing relativistic plasma streaks pulled around the shadow
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < this.deathAccretionStreaks.length; i++) {
      const s = this.deathAccretionStreaks[i];
      const ang = s.angle + (this.reducedMotion ? 0 : age * s.speed);
      const rx = s.rStart * (0.55 + 0.45 * grow);
      const ry = rx * (s.upper ? 0.16 : 0.92);
      ctx.globalAlpha = alpha * (0.35 + 0.45 * (0.5 + 0.5 * Math.sin(age * 2 + s.phase)));
      ctx.strokeStyle = i % 3 === 0 ? '#FFFFFF' : i % 3 === 1 ? pal.gold : pal.secondary;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      ctx.ellipse(0, 0, Math.max(holeR * 1.08, rx), Math.max(holeR * 0.25, ry), s.upper ? 0 : 0.18, ang, ang + s.len);
      ctx.stroke();
    }
    ctx.restore();

    // Pitch-black event horizon shadow
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#020206';
    ctx.beginPath();
    ctx.arc(0, 0, holeR, 0, TWO_PI);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, holeR, 0, TWO_PI);
    ctx.stroke();
    ctx.restore();

    // Front blazing horizontal accretion disc crossing in front of the black hole
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const discGrad = ctx.createLinearGradient(-holeR * 3.4, 0, holeR * 3.4, 0);
    discGrad.addColorStop(0, 'rgba(0,0,0,0)');
    discGrad.addColorStop(0.22, pal.secondary);
    discGrad.addColorStop(0.5, '#FFFFFF');
    discGrad.addColorStop(0.78, pal.gold);
    discGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha * 0.96;
    ctx.strokeStyle = discGrad;
    ctx.lineWidth = 14 * grow + 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, holeR * 3.25, holeR * 0.34, 0, 0.05, Math.PI - 0.05);
    ctx.stroke();

    ctx.lineWidth = 4;
    ctx.strokeStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(0, 0, holeR * 2.85, holeR * 0.28, 0, 0.08, Math.PI - 0.08);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  private renderLightningTempestScene(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    age: number,
    alpha: number,
  ) {
    const pal = this.deathPalette;
    const pulse = this.reducedMotion
      ? 0.9
      : age < 0.45
        ? 1
        : 0.45 + 0.55 * Math.max(0, Math.sin(age * 9.5) * Math.sin(age * 2.7));

    // Stormy backlit anvil cloud bank rolling across top third
    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    const cloudGrad = ctx.createLinearGradient(0, 0, 0, 210);
    cloudGrad.addColorStop(0, '#070918');
    cloudGrad.addColorStop(0.65, '#1E1B4B');
    cloudGrad.addColorStop(1, 'rgba(30, 27, 75, 0)');
    ctx.fillStyle = cloudGrad;
    ctx.fillRect(0, 0, ARENA_WIDTH, 220);

    // Occasional distant sheet-lightning cloud bloom
    if (pulse > 0.72) {
      const sheet = ctx.createRadialGradient(ox, 45, 20, ox, 45, 340);
      sheet.addColorStop(0, `${pal.tintRgba}${(pulse - 0.65) * 0.8})`);
      sheet.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sheet;
      ctx.fillRect(0, 0, ARENA_WIDTH, 320);
    }

    // Ground impact scorch bloom
    const impactGlow = ctx.createRadialGradient(ox, oy, 8, ox, oy, 220);
    impactGlow.addColorStop(0, '#FFFFFF');
    impactGlow.addColorStop(0.24, pal.secondary);
    impactGlow.addColorStop(0.55, `${pal.tintRgba}0.28)`);
    impactGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = alpha * (0.4 + pulse * 0.55);
    ctx.fillStyle = impactGlow;
    ctx.beginPath();
    ctx.arc(ox, oy, 220, 0, TWO_PI);
    ctx.fill();

    // Multi-forked jagged colossal lightning bolt
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < this.deathBoltSegs.length; i++) {
        const s = this.deathBoltSegs[i];
        ctx.strokeStyle =
          pass === 0 ? pal.primary : pass === 1 ? pal.secondary : '#FFFFFF';
        ctx.globalAlpha =
          alpha *
          (pass === 0 ? 0.35 * pulse : pass === 1 ? 0.78 * pulse : 0.96 * Math.max(0.5, pulse));
        ctx.lineWidth = s.width * (pass === 0 ? 3.8 : pass === 1 ? 1.9 : 0.78);
        ctx.beginPath();
        ctx.moveTo(s.x0, s.y0);
        ctx.lineTo(s.x1, s.y1);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private renderOrbitalBeamScene(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    age: number,
    alpha: number,
  ) {
    const pal = this.deathPalette;
    const beamExpand = this.reducedMotion ? 1 : 1 - Math.exp(-age * 6);
    const beamW = (44 + Math.sin(age * 16) * 6) * beamExpand;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // Wide atmospheric sky-pillar halo
    const outerGrad = ctx.createLinearGradient(ox - beamW * 4, 0, ox + beamW * 4, 0);
    outerGrad.addColorStop(0, 'rgba(0,0,0,0)');
    outerGrad.addColorStop(0.32, `${pal.tintRgba}0.35)`);
    outerGrad.addColorStop(0.5, pal.secondary);
    outerGrad.addColorStop(0.68, `${pal.tintRgba}0.35)`);
    outerGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha * 0.85;
    ctx.fillStyle = outerGrad;
    ctx.fillRect(ox - beamW * 4, 0, beamW * 8, ARENA_HEIGHT);

    // Blinding white central column
    ctx.globalAlpha = alpha * 0.94;
    ctx.fillStyle = pal.secondary;
    ctx.fillRect(ox - beamW * 0.72, 0, beamW * 1.44, ARENA_HEIGHT);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(ox - beamW * 0.34, 0, beamW * 0.68, ARENA_HEIGHT);

    // Expanding hemispherical impact dome at the player's last spot
    const domeR = (68 + (this.reducedMotion ? 1 : 1 - Math.exp(-age * 2.4)) * 185);
    const dome = ctx.createRadialGradient(ox, oy, 10, ox, oy, domeR);
    dome.addColorStop(0, '#FFFFFF');
    dome.addColorStop(0.28, pal.gold);
    dome.addColorStop(0.62, `${pal.tintRgba}0.4)`);
    dome.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha * 0.88;
    ctx.fillStyle = dome;
    ctx.beginPath();
    ctx.arc(ox, oy, domeR, 0, TWO_PI);
    ctx.fill();

    // Rising concentric horizontal energy collar rings climbing the sky beam
    for (let r = 0; r < 5; r++) {
      const cy = ((oy - ((age * 140 + r * 120) % 600)) + 600) % 600;
      const rw = beamW * (1.5 + ((r % 3) * 0.5));
      ctx.globalAlpha = alpha * 0.72;
      ctx.strokeStyle = r % 2 === 0 ? '#FFFFFF' : pal.gold;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(ox, cy, rw, 12, 0, 0, TWO_PI);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderCrimsonMoonScene(
    ctx: CanvasRenderingContext2D,
    age: number,
    alpha: number,
  ) {
    ctx.save();
    ctx.globalAlpha = alpha;

    // Deep velvet night-crimson sky
    const sky = ctx.createLinearGradient(0, 0, 0, ARENA_HEIGHT);
    sky.addColorStop(0, '#090205');
    sky.addColorStop(0.45, '#2A0710');
    sky.addColorStop(0.75, '#7F1D1D');
    sky.addColorStop(1, '#130306');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Towering colossal blood moon rising behind the horizon
    const rise = this.reducedMotion ? 1 : 1 - Math.exp(-age * 1.4);
    const moonX = ARENA_WIDTH * 0.5;
    const moonY = 305 - rise * 45;
    const moonR = 192;

    const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.85, moonX, moonY, moonR * 1.85);
    halo.addColorStop(0, 'rgba(248, 113, 113, 0.55)');
    halo.addColorStop(0.5, 'rgba(185, 28, 28, 0.22)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR * 1.85, 0, TWO_PI);
    ctx.fill();

    const moonGrad = ctx.createRadialGradient(moonX - 35, moonY - 40, 20, moonX, moonY, moonR);
    moonGrad.addColorStop(0, '#FEE2E2');
    moonGrad.addColorStop(0.32, '#EF4444');
    moonGrad.addColorStop(0.78, '#991B1B');
    moonGrad.addColorStop(1, '#450A0A');
    ctx.fillStyle = moonGrad;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, TWO_PI);
    ctx.fill();

    // Subtle dark volcanic crater marbling across the supermoon
    ctx.fillStyle = 'rgba(69, 10, 10, 0.22)';
    ctx.beginPath();
    ctx.ellipse(moonX + 48, moonY - 38, 42, 24, -0.3, 0, TWO_PI);
    ctx.ellipse(moonX - 58, moonY + 18, 56, 30, 0.25, 0, TWO_PI);
    ctx.fill();

    // Dark mountain horizon silhouette & calm mirror water plane
    const horizonY = 420;
    ctx.fillStyle = '#090204';
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    for (let x = 0; x <= ARENA_WIDTH; x += 28) {
      const ridge =
        Math.sin(x * 0.008 + 0.5) * 26 +
        Math.abs(Math.sin(x * 0.017)) * 18;
      ctx.lineTo(x, horizonY - 12 - ridge * 0.72);
    }
    ctx.lineTo(ARENA_WIDTH, horizonY + 180);
    ctx.lineTo(0, horizonY + 180);
    ctx.closePath();
    ctx.fill();

    // Shimmering crimson moon reflection across the dark water + floating torii shoreline silhouette
    ctx.fillStyle = '#070103';
    // Distant torii gate anchored on shoreline
    const tx = moonX;
    const ty = horizonY + 8;
    ctx.fillRect(tx - 46, ty - 74, 92, 6);
    ctx.fillRect(tx - 54, ty - 82, 108, 7);
    ctx.fillRect(tx - 38, ty - 61, 76, 5);
    ctx.fillRect(tx - 29, ty - 76, 7, 78);
    ctx.fillRect(tx + 22, ty - 76, 7, 78);

    // Subtle rising shore mist band
    const mistGrad = ctx.createLinearGradient(0, horizonY - 26, 0, horizonY + 18);
    mistGrad.addColorStop(0, 'rgba(248, 113, 113, 0)');
    mistGrad.addColorStop(0.6, 'rgba(248, 113, 113, 0.14)');
    mistGrad.addColorStop(1, 'rgba(9, 2, 4, 0)');
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, horizonY - 26, ARENA_WIDTH, 44);

    ctx.save();
    ctx.globalAlpha = alpha * 0.44;
    for (let ry = 0; ry < 14; ry++) {
      const wy = horizonY + 16 + ry * 9;
      const w = (155 - ry * 7) * (0.9 + Math.sin(age * 2.2 + ry * 1.1) * 0.14);
      const sx = Math.sin(age * 1.8 + ry * 0.9) * 9;
      ctx.fillStyle = ry < 4 ? '#FCA5A5' : '#DC2626';
      ctx.fillRect(moonX - w * 0.5 + sx, wy, w, 3.2);
    }
    ctx.restore();

    // Drifting glowing crimson blossom petals / ash
    const pColors = ['#FEE2E2', '#FCA5A5', '#EF4444'];
    for (let i = 0; i < this.deathPetals.length; i++) {
      const p = this.deathPetals[i];
      const px = (((p.x + p.vx * age) % ARENA_WIDTH) + ARENA_WIDTH) % ARENA_WIDTH;
      const py = (((p.y + p.vy * age + Math.sin(age * 1.4 + p.phase) * 14) % ARENA_HEIGHT) + ARENA_HEIGHT) % ARENA_HEIGHT;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(p.rot + p.rotSpeed * age);
      ctx.fillStyle = pColors[p.tone];
      ctx.globalAlpha = alpha * 0.85;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size, p.size * 0.46, 0, 0, TWO_PI);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  private renderCrimsonPoleScene(ctx: CanvasRenderingContext2D, age: number, alpha: number) {
    ctx.save();
    ctx.globalAlpha = alpha;

    // 1. Deep night-blood sky
    const sky = ctx.createLinearGradient(0, 0, 0, ARENA_HEIGHT);
    sky.addColorStop(0, '#070204');
    sky.addColorStop(0.5, '#1F0409');
    sky.addColorStop(0.84, '#450A0A');
    sky.addColorStop(1, '#090204');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // 2. Colossal blazing crimson full moon with faint rotating 3-tomoe pattern inside
    const moonX = ARENA_WIDTH * 0.5;
    const moonY = 248;
    const moonR = 198;

    const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.82, moonX, moonY, moonR * 1.9);
    halo.addColorStop(0, 'rgba(239, 68, 68, 0.58)');
    halo.addColorStop(0.42, 'rgba(153, 27, 27, 0.25)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR * 1.9, 0, TWO_PI);
    ctx.fill();

    const moonGrad = ctx.createRadialGradient(moonX - 28, moonY - 32, 18, moonX, moonY, moonR);
    moonGrad.addColorStop(0, '#FECACA');
    moonGrad.addColorStop(0.28, '#EF4444');
    moonGrad.addColorStop(0.75, '#991B1B');
    moonGrad.addColorStop(1, '#450A0A');
    ctx.fillStyle = moonGrad;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, TWO_PI);
    ctx.fill();

    // Faint iconic 3-tomoe iris motif etched softly across the moon face
    ctx.save();
    ctx.translate(moonX, moonY);
    ctx.rotate(this.reducedMotion ? 0 : age * 0.14);
    ctx.globalAlpha = alpha * 0.22;
    ctx.strokeStyle = '#180406';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 108, 0, TWO_PI);
    ctx.stroke();
    ctx.fillStyle = '#180406';
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, TWO_PI);
    ctx.fill();
    for (let k = 0; k < 3; k++) {
      const a = (k * TWO_PI) / 3 - Math.PI * 0.5;
      const tx = Math.cos(a) * 108;
      const ty = Math.sin(a) * 108;
      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(a + Math.PI * 0.5);
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, TWO_PI);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.quadraticCurveTo(32, -8, 22, 24);
      ctx.quadraticCurveTo(10, 8, -4, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // 3. Drifting blood-lit night cloud bands cutting gently across the moon
    ctx.save();
    ctx.fillStyle = 'rgba(18, 3, 6, 0.44)';
    const cDrift = this.reducedMotion ? 0 : age * 14;
    ctx.beginPath();
    ctx.ellipse(((240 + cDrift) % 1040) - 140, 185, 160, 22, 0, 0, TWO_PI);
    ctx.ellipse(((620 - cDrift * 0.7) % 1040) - 140, 315, 190, 26, 0, 0, TWO_PI);
    ctx.fill();
    ctx.restore();

    // 4. Sweeping power lines + Japanese village eaves silhouettes along bottom
    ctx.strokeStyle = '#090204';
    ctx.lineWidth = 2;
    const poleX = ARENA_WIDTH * 0.5;
    const poleTopY = 294;
    const drawWire = (x0: number, y0: number, cx: number, cy: number, x1: number, y1: number) => {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x1, y1);
      ctx.stroke();
    };
    drawWire(0, 274, poleX * 0.5, 344, poleX - 60, poleTopY + 20);
    drawWire(poleX + 60, poleTopY + 20, poleX + (ARENA_WIDTH - poleX) * 0.5, 354, ARENA_WIDTH, 286);
    drawWire(0, 314, poleX * 0.45, 382, poleX - 42, poleTopY + 42);
    drawWire(poleX + 42, poleTopY + 42, poleX + (ARENA_WIDTH - poleX) * 0.55, 392, ARENA_WIDTH, 326);

    // Traditional rooftop silhouettes anchoring the bottom edge
    ctx.fillStyle = '#070103';
    ctx.beginPath();
    ctx.moveTo(0, ARENA_HEIGHT);
    ctx.lineTo(0, 446);
    ctx.lineTo(135, 428);
    ctx.lineTo(165, 448);
    ctx.lineTo(275, 458);
    ctx.lineTo(310, 474);
    ctx.lineTo(450, 474);
    ctx.lineTo(485, 454);
    ctx.lineTo(605, 436);
    ctx.lineTo(632, 422);
    ctx.lineTo(ARENA_WIDTH, 446);
    ctx.lineTo(ARENA_WIDTH, ARENA_HEIGHT);
    ctx.closePath();
    ctx.fill();

    // 5. Crisp distant utility pole with flat top cap & narrow crossarms framed against the huge crimson moon
    ctx.fillStyle = '#070103';
    ctx.beginPath();
    ctx.moveTo(poleX - 7.5, ARENA_HEIGHT);
    ctx.lineTo(poleX - 4.2, poleTopY);
    ctx.lineTo(poleX + 4.2, poleTopY);
    ctx.lineTo(poleX + 7.5, ARENA_HEIGHT);
    ctx.closePath();
    ctx.fill();
    // Flat steel top cap ledge where the distant shinobi perches
    ctx.fillRect(poleX - 9, poleTopY - 1.5, 18, 4);
    // Upper and lower steel crossarms with insulators
    ctx.fillRect(poleX - 68, poleTopY + 18, 136, 5);
    ctx.fillRect(poleX - 48, poleTopY + 40, 96, 4.5);
    for (const ix of [-60, -32, 32, 60]) {
      ctx.fillRect(poleX + ix - 2, poleTopY + 12, 4, 7);
    }
    for (const ix of [-40, 40]) {
      ctx.fillRect(poleX + ix - 2, poleTopY + 34, 4, 7);
    }
    // Pole transformer box silhouette
    ctx.fillRect(poleX + 6, poleTopY + 76, 14, 24);

    // 6. Distant iconic wide-crouched silhouette framed small against the monumental moon
    const sway = this.reducedMotion ? 0 : Math.sin(age * 3.4);
    const scale = 0.62;
    const ink = '#090512';
    const rim = '#FCA5A5';

    ctx.save();
    ctx.translate(poleX, poleTopY - 1);
    ctx.scale(scale, scale);

    ctx.fillStyle = ink;

    // Tall diagonal katana hilt/scabbard behind left shoulder
    ctx.beginPath();
    ctx.moveTo(-6, -54);
    ctx.lineTo(-19, -86);
    ctx.lineTo(-13, -87);
    ctx.lineTo(-1, -55);
    ctx.closePath();
    ctx.fill();

    // Twin symmetrical angled blades/hilts rising behind left & right thighs
    ctx.beginPath();
    ctx.moveTo(-17, -23);
    ctx.lineTo(-26, -39);
    ctx.lineTo(-22, -40);
    ctx.lineTo(-13, -24);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(18, -23);
    ctx.lineTo(27, -40);
    ctx.lineTo(23, -41);
    ctx.lineTo(14, -24);
    ctx.closePath();
    ctx.fill();

    // Flowing headband/hair ribbon streaming left with organic S-curve breeze
    const ry1 = sway * 2.2;
    const ry2 = sway * 4.5;
    ctx.beginPath();
    ctx.moveTo(-10, -59);
    ctx.bezierCurveTo(-24, -62 + ry1 * 0.5, -36, -61 + ry1, -43, -53 + ry2 * 0.7);
    ctx.quadraticCurveTo(-48, -46 + ry2, -49, -40 + ry2);
    ctx.quadraticCurveTo(-45, -45 + ry2 * 0.9, -40, -51 + ry2 * 0.6);
    ctx.bezierCurveTo(-33, -57 + ry1, -22, -58 + ry1 * 0.4, -10, -55);
    ctx.closePath();
    ctx.fill();

    // Two straight calves/boots gripping the pole cap with crisp sky gap between them
    ctx.beginPath();
    ctx.moveTo(-11, 0);
    ctx.lineTo(-12, -13);
    ctx.lineTo(-3.5, -13);
    ctx.lineTo(-3, 0);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(3, 0);
    ctx.lineTo(3.5, -13);
    ctx.lineTo(12, -13);
    ctx.lineTo(11, 0);
    ctx.closePath();
    ctx.fill();

    // Wide splayed crouching left & right knees/cloaked thighs
    ctx.beginPath();
    ctx.moveTo(-12, -10);
    ctx.lineTo(-18, -11);
    ctx.lineTo(-39, -20);
    ctx.quadraticCurveTo(-42, -26, -34, -31);
    ctx.quadraticCurveTo(-22, -28, -12, -20);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(12, -10);
    ctx.lineTo(19, -11);
    ctx.lineTo(42, -21);
    ctx.quadraticCurveTo(45, -28, 35, -34);
    ctx.quadraticCurveTo(22, -29, 12, -20);
    ctx.closePath();
    ctx.fill();

    // Central crouched torso tapering cleanly to broad rounded shoulders
    ctx.beginPath();
    ctx.moveTo(-13, -12);
    ctx.lineTo(-14, -32);
    ctx.quadraticCurveTo(-18, -46, -15, -54);
    ctx.quadraticCurveTo(-9, -60, 0, -60);
    ctx.quadraticCurveTo(9, -60, 15, -54);
    ctx.quadraticCurveTo(18, -46, 14, -32);
    ctx.lineTo(13, -12);
    ctx.closePath();
    ctx.fill();

    // Compact rounded head nestled cleanly on the shoulders
    ctx.beginPath();
    ctx.moveTo(-9.5, -56);
    ctx.bezierCurveTo(-11, -67, -8, -77, 0, -77);
    ctx.bezierCurveTo(8, -77, 11, -67, 9.5, -56);
    ctx.closePath();
    ctx.fill();

    // Very subtle distant rim edge so the silhouette reads cleanly from afar without loud close-up detail
    ctx.strokeStyle = rim;
    ctx.lineCap = 'round';
    ctx.globalAlpha = alpha * 0.34;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, -68, 10.6, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();

    ctx.restore();

    // 7. Exploding flock of pitch-black crows & scattering feathers across the crimson moon
    for (let i = 0; i < this.deathCrows.length; i++) {
      const c = this.deathCrows[i];
      const t = this.reducedMotion ? 0.65 : age;
      const cx = c.x + c.vx * t + Math.sin(t * 2 + c.phase) * (c.isFeather ? 16 : 6);
      const cy = c.y + c.vy * t + Math.cos(t * 1.6 + c.phase) * (c.isFeather ? 12 : 4);
      if (cx < -40 || cx > ARENA_WIDTH + 40 || cy < -40 || cy > ARENA_HEIGHT + 40) continue;

      ctx.save();
      ctx.translate(cx, cy);
      if (c.isFeather) {
        ctx.rotate(t * c.flapSpeed + c.phase);
        ctx.fillStyle = '#090204';
        ctx.beginPath();
        ctx.ellipse(0, 0, c.size, c.size * 0.32, 0, 0, TWO_PI);
        ctx.fill();
      } else {
        const wing = Math.sin(t * c.flapSpeed + c.phase) * 0.72;
        ctx.fillStyle = '#060103';
        ctx.strokeStyle = '#060103';
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-c.size, -c.size * wing);
        ctx.quadraticCurveTo(-c.size * 0.45, -c.size * (0.4 + wing * 0.5), 0, 0);
        ctx.quadraticCurveTo(c.size * 0.45, -c.size * (0.4 + wing * 0.5), c.size, -c.size * wing);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(0, 1, c.size * 0.24, c.size * 0.14, 0, 0, TWO_PI);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  private renderDomainShrineScene(ctx: CanvasRenderingContext2D, age: number, alpha: number) {
    ctx.save();
    ctx.globalAlpha = alpha;

    // Blood-red cursed sky transitioning into shallow dark mirror water
    const horizonY = 416;
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, '#090103');
    sky.addColorStop(0.5, '#3B070C');
    sky.addColorStop(1, '#991B1B');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, ARENA_WIDTH, horizonY);

    const water = ctx.createLinearGradient(0, horizonY, 0, ARENA_HEIGHT);
    water.addColorStop(0, '#450A0A');
    water.addColorStop(0.45, '#1C0305');
    water.addColorStop(1, '#080102');
    ctx.fillStyle = water;
    ctx.fillRect(0, horizonY, ARENA_WIDTH, ARENA_HEIGHT - horizonY);

    // Backlit glowing crimson aura behind the shrine
    const cx = ARENA_WIDTH * 0.5;
    const aura = ctx.createRadialGradient(cx, 285, 25, cx, 285, 310);
    aura.addColorStop(0, 'rgba(239, 68, 68, 0.52)');
    aura.addColorStop(0.5, 'rgba(127, 29, 29, 0.22)');
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Monumental traditional Shrine silhouette (tiered curved upturned eaves + solid connected stories)
    const drawRoof = (y: number, halfW: number, h: number, flip = 1, withRim = false) => {
      ctx.beginPath();
      ctx.moveTo(cx - halfW - 22, y - 6 * flip);
      ctx.quadraticCurveTo(cx - halfW * 0.62, y - h * 0.22 * flip, cx - halfW * 0.34, y - h * flip);
      ctx.lineTo(cx + halfW * 0.34, y - h * flip);
      ctx.quadraticCurveTo(cx + halfW * 0.62, y - h * 0.22 * flip, cx + halfW + 22, y - 6 * flip);
      ctx.quadraticCurveTo(cx + halfW * 0.72, y + 6 * flip, cx, y + 2 * flip);
      ctx.quadraticCurveTo(cx - halfW * 0.72, y + 6 * flip, cx - halfW - 22, y - 6 * flip);
      ctx.closePath();
      ctx.fill();

      if (withRim) {
        ctx.save();
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.48)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx - halfW - 22, y - 6 * flip);
        ctx.quadraticCurveTo(cx - halfW * 0.62, y - h * 0.22 * flip, cx - halfW * 0.34, y - h * flip);
        ctx.lineTo(cx + halfW * 0.34, y - h * flip);
        ctx.quadraticCurveTo(cx + halfW * 0.62, y - h * 0.22 * flip, cx + halfW + 22, y - 6 * flip);
        ctx.stroke();
        ctx.restore();
      }
    };

    ctx.fillStyle = '#090203';
    // Raised stepped stone plinth
    ctx.fillRect(cx - 132, horizonY - 22, 264, 24);
    ctx.fillRect(cx - 106, horizonY - 36, 212, 16);

    // Solid ground-floor chamber & pillars ending cleanly underneath the first roof eave
    ctx.fillRect(cx - 58, horizonY - 134, 116, 100);
    for (const px of [-92, -56, 56, 92]) {
      ctx.fillRect(cx + px - 6, horizonY - 132, 12, 98);
    }

    // Eerie glowing shrine lanterns flanking the entrance
    for (const lx of [-74, 74]) {
      const lGlow = ctx.createRadialGradient(cx + lx, horizonY - 82, 2, cx + lx, horizonY - 82, 34);
      lGlow.addColorStop(0, 'rgba(253, 224, 71, 0.8)');
      lGlow.addColorStop(0.35, 'rgba(239, 68, 68, 0.45)');
      lGlow.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = lGlow;
      ctx.beginPath();
      ctx.arc(cx + lx, horizonY - 82, 34, 0, TWO_PI);
      ctx.fill();
    }

    ctx.fillStyle = '#090203';
    // Tier 1 beam & curved roof
    ctx.fillRect(cx - 104, horizonY - 136, 208, 10);
    drawRoof(horizonY - 132, 148, 44, 1, true);

    // Solid Tier 2 wooden story connecting Tier 1 roof directly up into Tier 2 roof (zero gap!)
    ctx.fillRect(cx - 68, horizonY - 200, 136, 48);
    // Faint dark timber balcony ledge & glowing ember slit windows on Tier 2
    ctx.fillRect(cx - 76, horizonY - 170, 152, 6);
    ctx.fillStyle = 'rgba(239, 68, 68, 0.28)';
    for (const wx of [-42, -14, 14, 42]) {
      ctx.fillRect(cx + wx - 4, horizonY - 190, 8, 16);
    }

    ctx.fillStyle = '#090203';
    drawRoof(horizonY - 194, 118, 40, 1, true);

    // Solid Tier 3 upper shrine story connecting Tier 2 roof directly up into Tier 3 roof (zero gap!)
    ctx.fillRect(cx - 46, horizonY - 252, 92, 42);
    ctx.fillStyle = 'rgba(251, 146, 60, 0.24)';
    for (const wx of [-22, 0, 22]) {
      ctx.fillRect(cx + wx - 3, horizonY - 242, 6, 13);
    }

    ctx.fillStyle = '#090203';
    drawRoof(horizonY - 246, 86, 36, 1, true);

    // Crisp topmost ridge beam & ornate curved roof-crest horns (shachihoko / finials)
    ctx.fillRect(cx - 34, horizonY - 286, 68, 6);
    ctx.beginPath();
    ctx.moveTo(cx - 34, horizonY - 284);
    ctx.quadraticCurveTo(cx - 42, horizonY - 298, cx - 32, horizonY - 304);
    ctx.quadraticCurveTo(cx - 30, horizonY - 294, cx - 25, horizonY - 284);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + 34, horizonY - 284);
    ctx.quadraticCurveTo(cx + 42, horizonY - 298, cx + 32, horizonY - 304);
    ctx.quadraticCurveTo(cx + 30, horizonY - 294, cx + 25, horizonY - 284);
    ctx.closePath();
    ctx.fill();

    // Subtle shimmering solid shrine reflection across the crimson water floor
    ctx.save();
    ctx.globalAlpha = alpha * 0.22;
    ctx.fillStyle = '#090203';
    ctx.fillRect(cx - 64, horizonY + 2, 128, 86);
    drawRoof(horizonY + 86, 136, 32, -1);
    ctx.restore();

    // Water ripples
    ctx.strokeStyle = 'rgba(252, 165, 165, 0.22)';
    ctx.lineWidth = 1.2;
    for (let r = 0; r < 6; r++) {
      const rw = 80 + r * 36 + Math.sin(age * 2 + r) * 14;
      const ry = horizonY + 12 + r * 14;
      ctx.beginPath();
      ctx.moveTo(cx - rw, ry);
      ctx.lineTo(cx + rw, ry);
      ctx.stroke();
    }

    // Relentless staggered razor-sharp Cleave / Dismantle slash arcs flashing across the whole domain!
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < this.deathShrineSlashes.length; i++) {
      const s = this.deathShrineSlashes[i];
      const local = (age + s.delay) % s.period;
      const p = local / s.period;
      if (p > 0.38) continue;
      const env = Math.sin((p / 0.38) * Math.PI);
      const dx = Math.cos(s.angle) * s.len * 0.5;
      const dy = Math.sin(s.angle) * s.len * 0.5;
      ctx.globalAlpha = alpha * env * 0.92;
      ctx.strokeStyle = i % 3 === 0 ? '#FFFFFF' : '#EF4444';
      ctx.lineWidth = s.width * (0.4 + env * 0.8);
      ctx.beginPath();
      ctx.moveTo(s.x - dx, s.y - dy);
      ctx.lineTo(s.x + dx, s.y + dy);
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore();
  }

  private renderTitanWallScene(ctx: CanvasRenderingContext2D, age: number, alpha: number) {
    ctx.save();
    ctx.globalAlpha = alpha;

    // Dramatic amber-slate afternoon sky with warm crepuscular storm rays
    const sky = ctx.createLinearGradient(0, 0, 0, ARENA_HEIGHT);
    sky.addColorStop(0, '#1F1612');
    sky.addColorStop(0.38, '#7C2D12');
    sky.addColorStop(0.7, '#D97706');
    sky.addColorStop(1, '#29150B');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Sun rays bursting behind the colossal titan silhouette
    const cx = ARENA_WIDTH * 0.5;
    const sunHalo = ctx.createRadialGradient(cx, 250, 20, cx, 250, 320);
    sunHalo.addColorStop(0, 'rgba(254, 243, 199, 0.72)');
    sunHalo.addColorStop(0.4, 'rgba(249, 115, 22, 0.32)');
    sunHalo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sunHalo;
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Colossal Titan towering over the stone fortress wall!
    const rise = this.reducedMotion ? 1 : 1 - Math.pow(1 - clamp(age / 0.7, 0, 1), 3);
    const wallY = 398;
    const headY = wallY - 120 * rise;

    // Massive broad muscle-ribbed shoulders looming behind the parapet
    ctx.fillStyle = '#2B0E09';
    ctx.beginPath();
    ctx.moveTo(cx - 255, wallY + 40);
    ctx.quadraticCurveTo(cx - 235, headY + 60, cx - 102, headY + 38);
    ctx.lineTo(cx + 102, headY + 38);
    ctx.quadraticCurveTo(cx + 235, headY + 60, cx + 255, wallY + 40);
    ctx.closePath();
    ctx.fill();

    // Rim-lit muscle striations & crimson flesh highlight
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.34)';
    ctx.lineWidth = 4;
    for (let m = -5; m <= 5; m++) {
      ctx.beginPath();
      ctx.moveTo(cx + m * 36, headY + 62);
      ctx.quadraticCurveTo(cx + m * 42, wallY - 35, cx + m * 46, wallY + 18);
      ctx.stroke();
    }

    // Colossal sculpted skull-like head rising over the top edge of the wall
    ctx.fillStyle = '#1E0A06';
    ctx.beginPath();
    ctx.ellipse(cx, headY - 8, 72, 92, 0, 0, TWO_PI);
    ctx.fill();
    // Glowing blazing amber eyes peering straight over the fortress wall!
    ctx.fillStyle = '#FEF3C7';
    ctx.shadowColor = '#F97316';
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.ellipse(cx - 26, headY - 16, 13, 6.5, 0.14, 0, TWO_PI);
    ctx.ellipse(cx + 26, headY - 16, 13, 6.5, -0.14, 0, TWO_PI);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Monumental billowing white-hot steam plumes erupting behind and beside the titan
    for (let i = 0; i < 20; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const sx = cx + side * (55 + ((i * 29) % 190));
      const sy = wallY - 10 - ((age * 38 + i * 32) % 270);
      const sr = 38 + (i % 5) * 16;
      const sg = ctx.createRadialGradient(sx, sy, 4, sx, sy, sr);
      sg.addColorStop(0, 'rgba(255, 251, 235, 0.54)');
      sg.addColorStop(1, 'rgba(255, 251, 235, 0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, TWO_PI);
      ctx.fill();
    }

    // Towering stone fortress wall spanning the full width with crenellations & cracked masonry
    ctx.fillStyle = '#1A130F';
    ctx.fillRect(0, wallY, ARENA_WIDTH, ARENA_HEIGHT - wallY);
    // Warm sunlit parapet edge
    ctx.fillStyle = '#573F2E';
    ctx.fillRect(0, wallY, ARENA_WIDTH, 14);
    for (let bx = 0; bx < ARENA_WIDTH; bx += 54) {
      ctx.fillStyle = '#291D16';
      ctx.fillRect(bx, wallY - 14, 34, 16);
    }
    // Masonry seam lines
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1.4;
    for (let row = 1; row < 5; row++) {
      const wy = wallY + 14 + row * 38;
      ctx.beginPath();
      ctx.moveTo(0, wy);
      ctx.lineTo(ARENA_WIDTH, wy);
      ctx.stroke();
    }

    ctx.restore();
  }

  private renderSpiritBeamScene(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    age: number,
    alpha: number,
  ) {
    ctx.save();
    ctx.globalAlpha = alpha;

    // Blazing kinetic azure-indigo storm sky
    const sky = ctx.createLinearGradient(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    sky.addColorStop(0, '#020617');
    sky.addColorStop(0.5, '#0C244A');
    sky.addColorStop(1, '#082F49');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Sweeping horizontal kinetic wind lines
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.25)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 16; i++) {
      const ly = 36 + i * 36;
      const lx = ((age * (260 + i * 24) + i * 97) % (ARENA_WIDTH + 220)) - 110;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 115, ly);
      ctx.stroke();
    }

    // Colossal diagonal cobalt-white Kamehame-style energy wave blasting straight through impact point!
    const waveAng = this.deathSlashAngle;
    const grow = this.reducedMotion ? 1 : 1 - Math.exp(-age * 7);
    const beamH = (96 + Math.sin(age * 24) * 9) * grow;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(waveAng);
    ctx.globalCompositeOperation = 'screen';

    const outer = ctx.createLinearGradient(0, -beamH * 1.4, 0, beamH * 1.4);
    outer.addColorStop(0, 'rgba(56, 189, 248, 0)');
    outer.addColorStop(0.28, 'rgba(14, 165, 233, 0.65)');
    outer.addColorStop(0.5, '#FFFFFF');
    outer.addColorStop(0.72, 'rgba(14, 165, 233, 0.65)');
    outer.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = outer;
    ctx.fillRect(-520, -beamH * 1.4, 1180, beamH * 2.8);

    // Razor blinding inner beam shaft
    ctx.fillStyle = '#E0F2FE';
    ctx.fillRect(-480, -beamH * 0.48, 1120, beamH * 0.96);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-460, -beamH * 0.25, 1100, beamH * 0.5);

    // Peeling energy shock rings sliding down the wave shaft
    for (let r = 0; r < 5; r++) {
      const rx = -240 + ((age * 360 + r * 150) % 720);
      ctx.strokeStyle = r % 2 === 0 ? '#FFFFFF' : '#7DD3FC';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.ellipse(rx, 0, 18, beamH * (0.72 + (r % 2) * 0.28), 0, 0, TWO_PI);
      ctx.stroke();
    }

    // Blazing core sphere erupting at origin
    const core = ctx.createRadialGradient(-220, 0, 10, -220, 0, 130 * grow + 20);
    core.addColorStop(0, '#FFFFFF');
    core.addColorStop(0.32, '#7DD3FC');
    core.addColorStop(0.7, 'rgba(56, 189, 248, 0.28)');
    core.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(-220, 0, 145, 0, TWO_PI);
    ctx.fill();
    ctx.restore();

    // Jagged golden super-ki lightning arcs dancing around the beam!
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.strokeStyle = '#FDE047';
    ctx.lineWidth = 2.4;
    for (let k = 0; k < 5; k++) {
      const pulse = Math.sin(age * 16 + k * 2.1);
      if (pulse < -0.1) continue;
      ctx.globalAlpha = alpha * (0.55 + pulse * 0.45);
      let bx = ox + Math.cos(k * 1.25) * 35;
      let by = oy + Math.sin(k * 1.25) * 35;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      for (let s = 0; s < 6; s++) {
        bx += Math.cos(waveAng + (s % 2 === 0 ? 0.85 : -0.85)) * 28;
        by += Math.sin(waveAng + (s % 2 === 0 ? 0.85 : -0.85)) * 28;
        ctx.lineTo(bx, by);
      }
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore();
  }

  private renderDeathWorldOverlay(ctx: CanvasRenderingContext2D, killerBall: Ball | null) {
    const t = this.deathTimer;
    const ix = this.deathImpactX;
    const iy = this.deathImpactY;
    const px = this.playerX;
    const py = this.playerY;
    const pal = this.deathPalette;
    const style = this.deathStyle;
    const showCosmos = t >= DEATH_BEAT_HITSTOP || this.reducedMotion;
    const afterAge = Math.max(0, t - DEATH_BEAT_NEGATIVE);

    if (showCosmos) {
      const revealAlpha = this.reducedMotion
        ? 0.94
        : style === 'aurora_shatter' ||
            style === 'shai_hulud' ||
            style === 'crimson_moon' ||
            style === 'crimson_pole' ||
            style === 'domain_shrine' ||
            style === 'titan_wall' ||
            style === 'spirit_beam'
          ? 0.98
          : clamp((t - DEATH_BEAT_HITSTOP) / 0.34, 0.35, 0.92);

      // Reveal bespoke scenic backdrop per death style (no raster images)
      if (style === 'shai_hulud') {
        this.renderShaiHuludScene(ctx, ix, iy, afterAge, revealAlpha);
      } else if (style === 'crimson_moon') {
        this.renderCrimsonMoonScene(ctx, afterAge, revealAlpha);
      } else if (style === 'crimson_pole') {
        this.renderCrimsonPoleScene(ctx, afterAge, revealAlpha);
      } else if (style === 'domain_shrine') {
        this.renderDomainShrineScene(ctx, afterAge, revealAlpha);
      } else if (style === 'titan_wall') {
        this.renderTitanWallScene(ctx, afterAge, revealAlpha);
      } else if (style === 'spirit_beam') {
        this.renderSpiritBeamScene(ctx, ix, iy, afterAge, revealAlpha);
      } else if (style === 'supernova_rift' && !this.reducedMotion) {
        // Clip the cosmic reveal to an expanding jagged diagonal slash rift that opens across the paper arena
        const openP = 1 - Math.pow(1 - clamp((t - DEATH_BEAT_NEGATIVE) / 0.85, 0, 1), 3);
        const halfOpen = 14 + openP * 560;
        ctx.save();
        ctx.translate(ix, iy);
        ctx.rotate(this.deathSlashAngle);
        ctx.beginPath();
        ctx.rect(-920, -halfOpen, 1840, halfOpen * 2);
        ctx.clip();
        ctx.rotate(-this.deathSlashAngle);
        ctx.translate(-ix, -iy);
        this.renderCosmicBackdrop(ctx, revealAlpha, pal);
        ctx.restore();
      } else {
        this.renderCosmicBackdrop(ctx, revealAlpha, pal);
      }

      // Style-specific living centerpiece
      if (style === 'aurora_shatter') {
        this.renderAuroraCurtains(ctx, afterAge, this.deathMomentActive ? 0.95 : 0.45);
      } else if (style === 'eclipse_bloom') {
        this.renderEclipseCorona(ctx, ix, iy, afterAge, this.deathMomentActive ? 0.96 : 0.45);
      } else if (style === 'spiral_singularity') {
        this.renderSpiralCore(ctx, ix, iy, afterAge, this.deathMomentActive ? 0.96 : 0.48);
      } else if (style === 'prism_cascade') {
        this.renderMeteorShower(ctx, afterAge, this.deathMomentActive ? 0.94 : 0.45);
      } else if (style === 'black_hole') {
        this.renderBlackHoleScene(ctx, ix, iy, afterAge, this.deathMomentActive ? 0.96 : 0.48);
      } else if (style === 'lightning_tempest') {
        this.renderLightningTempestScene(ctx, ix, iy, afterAge, this.deathMomentActive ? 0.96 : 0.45);
      } else if (style === 'orbital_beam') {
        this.renderOrbitalBeamScene(ctx, ix, iy, afterAge, this.deathMomentActive ? 0.96 : 0.45);
      }
    }

    // Subtle palette-tinted fracture cracks
    if (
      (t >= DEATH_BEAT_NEGATIVE || this.reducedMotion) &&
      (style === 'supernova_rift' || style === 'aurora_shatter' || style === 'lightning_tempest')
    ) {
      this.renderDeathCracks(ctx, 'auto', this.deathMomentActive ? 0.56 : 0.28, 1.0, 1);
    }

    // Incoming trajectory trace showing how the killer arrived at the player
    if (this.deathCause === 'ball' && killerBall && (t >= DEATH_BEAT_NEGATIVE || this.reducedMotion)) {
      ctx.save();
      ctx.strokeStyle = pal.lineColor;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(this.deathKillerOriginX, this.deathKillerOriginY);
      ctx.lineTo(killerBall.x, killerBall.y);
      ctx.stroke();
      ctx.restore();
    }

    // Shattering white paper-glass panes falling away on aurora_shatter
    if (style === 'aurora_shatter' && !this.reducedMotion && this.deathMomentActive && t >= DEATH_BEAT_NEGATIVE) {
      const simT = t - DEATH_BEAT_NEGATIVE;
      if (simT < 1.9) {
        ctx.save();
        for (let i = 0; i < this.deathGlassPanes.length; i++) {
          const gp = this.deathGlassPanes[i];
          const dt = simT - gp.delay;
          if (dt <= 0) {
            ctx.globalAlpha = 0.88;
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = pal.secondary;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(gp.verts[0].x, gp.verts[0].y);
            ctx.lineTo(gp.verts[1].x, gp.verts[1].y);
            ctx.lineTo(gp.verts[2].x, gp.verts[2].y);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            continue;
          }
          const fade = clamp(1 - dt / 1.15, 0, 1);
          if (fade <= 0.02) continue;
          const tx = gp.vx * dt;
          const ty = gp.vy * dt + 190 * dt * dt;
          ctx.save();
          ctx.globalAlpha = fade * 0.82;
          ctx.translate(gp.cx + tx, gp.cy + ty);
          ctx.rotate(gp.rotSpeed * dt);
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = pal.accent;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(gp.verts[0].x - gp.cx, gp.verts[0].y - gp.cy);
          ctx.lineTo(gp.verts[1].x - gp.cx, gp.verts[1].y - gp.cy);
          ctx.lineTo(gp.verts[2].x - gp.cx, gp.verts[2].y - gp.cy);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }
    }

    // Time-dilated explosion shards (skipped for calm scenic / anime silhouettes)
    if (
      !this.reducedMotion &&
      t >= DEATH_BEAT_NEGATIVE &&
      style !== 'aurora_shatter' &&
      style !== 'shai_hulud' &&
      style !== 'crimson_moon' &&
      style !== 'crimson_pole' &&
      style !== 'domain_shrine' &&
      style !== 'titan_wall'
    ) {
      const simT = t - DEATH_BEAT_NEGATIVE;
      const animeTime = 0.3 * (1 - Math.exp(-simT * 3.8)) + simT * 0.045;
      const shardFade = this.deathMomentActive ? 0.9 : 0.24;
      ctx.save();
      ctx.globalAlpha = shardFade;
      for (let i = 0; i < this.deathShards.length; i++) {
        const s = this.deathShards[i];
        const dist = (s.speed / s.drag) * (1 - Math.exp(-s.drag * animeTime * 2.1));
        const driftX = Math.sin(simT * 0.75 + i) * Math.min(8, simT * 3.5);
        const driftY = Math.cos(simT * 0.65 + i * 1.7) * Math.min(8, simT * 3.5);
        const sx = ix + Math.cos(s.angle) * dist + driftX;
        const sy = iy + Math.sin(s.angle) * dist + driftY;
        const rot = s.rot + s.rotSpeed * animeTime * 0.42;
        const w = s.size;
        const h = s.size * s.aspect;

        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(rot);
        ctx.fillStyle = s.color;
        if (s.kind === 'sliver') {
          ctx.beginPath();
          ctx.moveTo(-w, 0);
          ctx.lineTo(0, -h);
          ctx.lineTo(w, 0);
          ctx.lineTo(0, h);
          ctx.closePath();
          ctx.fill();
        } else if (s.kind === 'tri') {
          ctx.beginPath();
          ctx.moveTo(w * 0.9, 0);
          ctx.lineTo(-w * 0.6, -h * 1.1);
          ctx.lineTo(-w * 0.4, h * 0.9);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
        }
        ctx.restore();
      }
      ctx.restore();
    }

    // Staggered cosmic shockwave rings (except eclipse, black hole, blood moon)
    if (
      !this.reducedMotion &&
      this.deathMomentActive &&
      t >= DEATH_BEAT_NEGATIVE &&
      style !== 'eclipse_bloom' &&
      style !== 'crimson_moon'
    ) {
      const rings: [number, number, number, string, number][] = [
        [0, 0.72, 225, pal.primary, 6.5],
        [0.09, 0.92, 170, pal.secondary, 3.2],
        [0.18, 1.15, 315, pal.gold, 4.0],
      ];
      for (let i = 0; i < rings.length; i++) {
        const [delay, dur, maxR, col, baseW] = rings[i];
        const p = clamp((t - DEATH_BEAT_NEGATIVE - delay) / dur, 0, 1);
        if (p <= 0 || p >= 1) continue;
        const e = 1 - Math.pow(1 - p, 3);
        ctx.save();
        ctx.globalAlpha = (1 - e) * 0.92;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1, (1 - e) * baseW);
        ctx.beginPath();
        ctx.arc(ix, iy, 12 + e * maxR, 0, TWO_PI);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Persistent fading slash scar on supernova_rift
    if (this.deathMomentActive && t >= DEATH_BEAT_NEGATIVE && style === 'supernova_rift') {
      const age = t - DEATH_BEAT_NEGATIVE;
      const scarAlpha = 0.24 + clamp(1 - age / 1.4, 0, 1) * 0.68;
      const scarWidth = 1.1 + clamp(1 - age / 1.1, 0, 1) * 8.5;
      this.renderDeathSlashArc(ctx, ix, iy, this.deathSlashAngle, 560, scarWidth, pal.primary, scarAlpha);
      this.renderDeathSlashArc(ctx, ix, iy, this.deathSlashAngle, 490, scarWidth * 0.34, '#FFFFFF', scarAlpha);
    }

    // Tether line when a remote Mark (blue orb or dashed zone) ended the run
    if ((this.deathCause === 'orb' || this.deathCause === 'zone') && this.zoneActive) {
      ctx.strokeStyle = pal.lineColor;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(this.zoneX, this.zoneY);
      ctx.stroke();
      ctx.setLineDash(DASH_EMPTY);

      if (this.deathCause === 'orb') {
        const r = this.zoneRadius;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(this.zoneX, this.zoneY, r, 0, TWO_PI);
        ctx.fill();
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(this.zoneX, this.zoneY, r, 0, TWO_PI);
        ctx.stroke();
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(this.zoneX - 5, this.zoneY);
        ctx.lineTo(this.zoneX + 5, this.zoneY);
        ctx.moveTo(this.zoneX, this.zoneY - 5);
        ctx.lineTo(this.zoneX, this.zoneY + 5);
        ctx.stroke();
      } else {
        const r = this.zoneRadius;
        ctx.fillStyle = `${pal.tintRgba}0.24)`;
        ctx.beginPath();
        ctx.arc(this.zoneX, this.zoneY, r, 0, TWO_PI);
        ctx.fill();
        ctx.strokeStyle = pal.lineColor;
        ctx.lineWidth = 2.2;
        ctx.setLineDash(DASH_GRACE);
        ctx.beginPath();
        ctx.arc(this.zoneX, this.zoneY, r, 0, TWO_PI);
        ctx.stroke();
        ctx.setLineDash(DASH_EMPTY);
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(this.zoneX, this.zoneY, 3.8, 0, TWO_PI);
        ctx.fill();
      }

      if (this.deathMomentActive && t >= DEATH_BEAT_NEGATIVE) {
        const tagY =
          this.zoneY + this.zoneRadius + 22 > ARENA_HEIGHT - 96
            ? this.zoneY - this.zoneRadius - 16
            : this.zoneY + this.zoneRadius + 19;
        ctx.font = FONT_DEATH_TAG;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = pal.lineColor;
        ctx.fillText('MISSED', this.zoneX, tagY);
      }
    }

    // Re-draw colliding ball crisply above the cosmic reveal with breathing halo
    if (this.deathCause === 'ball' && killerBall) {
      const pulse = this.reducedMotion ? 0 : Math.sin(t * 3.2) * 1.6;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.arc(killerBall.x, killerBall.y, killerBall.radius + 5.5 + pulse, 0, TWO_PI);
      ctx.stroke();

      this.renderKillerBall(ctx, killerBall);

      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(killerBall.x, killerBall.y, killerBall.radius + 5.5 + pulse, 0, TWO_PI);
      ctx.stroke();
    }

    // Giant subtle echo glyph behind player on key failure
    if (this.deathCause === 'key' && this.deathMomentActive) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.font = '700 132px "Bricolage Grotesque", ui-sans-serif, sans-serif';
      ctx.fillStyle = pal.primary;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.keyPromptChar.toUpperCase(), px, py + 4);
      ctx.restore();
    }

    // Re-draw player dot crisply on top
    this.renderPlayer(ctx);

    // Crisp X impact core right where the killer met the player
    if (this.deathCause === 'ball' && killerBall) {
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ix - 5.5, iy - 5.5);
      ctx.lineTo(ix + 5.5, iy + 5.5);
      ctx.moveTo(ix + 5.5, iy - 5.5);
      ctx.lineTo(ix - 5.5, iy + 5.5);
      ctx.stroke();

      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(ix - 5.5, iy - 5.5);
      ctx.lineTo(ix + 5.5, iy + 5.5);
      ctx.moveTo(ix + 5.5, iy - 5.5);
      ctx.lineTo(ix - 5.5, iy + 5.5);
      ctx.stroke();
    }

    // Wrong key tag right above player dot
    if (this.deathCause === 'key' && this.deathPressedKey && this.deathMomentActive && t >= DEATH_BEAT_NEGATIVE) {
      const labelY = py - PLAYER_RADIUS - 24 < 66 ? py + PLAYER_RADIUS + 24 : py - PLAYER_RADIUS - 24;
      const text = `PRESSED ${this.deathPressedKey}`;
      ctx.font = FONT_DEATH_TAG;
      const tw = ctx.measureText(text).width + 14;
      const bx = clamp(px - tw / 2, 14, ARENA_WIDTH - tw - 14);
      ctx.fillStyle = pal.deep;
      ctx.fillRect(bx, labelY - 10, tw, 20);
      ctx.fillStyle = pal.primary;
      ctx.fillRect(bx, labelY - 10, 3, 20);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + tw / 2 + 1.5, labelY + 0.5);
    }
  }

  private renderDeathScreenOverlay(ctx: CanvasRenderingContext2D, killerBall: Ball | null) {
    const t = this.deathTimer;
    const ix = this.deathImpactX;
    const iy = this.deathImpactY;
    const px = this.playerX;
    const py = this.playerY;
    const pal = this.deathPalette;
    const style = this.deathStyle;

    // --- BEAT 0: ANTICIPATION HITSTOP FREEZE (0.00s – 0.09s) ---
    if (!this.reducedMotion && this.deathMomentActive && t < DEATH_BEAT_HITSTOP) {
      const lineP = clamp(t / (DEATH_BEAT_HITSTOP * 0.72), 0, 1);
      if (style === 'shai_hulud') {
        // Seismic thumper ripples radiating beneath the sand
        for (let r = 0; r < 3; r++) {
          ctx.strokeStyle = r === 0 ? pal.primary : pal.gold;
          ctx.lineWidth = 3 - r * 0.7;
          ctx.globalAlpha = 0.85 - r * 0.25;
          ctx.beginPath();
          ctx.arc(ix, iy, 18 + lineP * 90 + r * 36, 0, TWO_PI);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      } else if (style === 'orbital_beam') {
        // Tightening orbital lock-on reticle crosshair
        const rad = 110 - lineP * 76;
        ctx.strokeStyle = pal.secondary;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(ix, iy, rad, 0, TWO_PI);
        ctx.moveTo(ix - rad - 18, iy);
        ctx.lineTo(ix + rad + 18, iy);
        ctx.moveTo(ix, 0);
        ctx.lineTo(ix, ARENA_HEIGHT);
        ctx.stroke();
      } else if (style === 'lightning_tempest') {
        // Taut vertical stepped leader snapping from the storm
        ctx.strokeStyle = pal.secondary;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(ix, 0);
        ctx.lineTo(ix, iy);
        ctx.stroke();
      } else if (style === 'eclipse_bloom' || style === 'black_hole') {
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(ix, iy, 95 - lineP * 72, 0, TWO_PI);
        ctx.stroke();
      } else if (style === 'crimson_moon' || style === 'crimson_pole') {
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(ARENA_WIDTH * 0.5, 248, 120 - lineP * 68, 0, TWO_PI);
        ctx.stroke();
      } else if (style === 'domain_shrine') {
        // Crossing razor-sharp shrine cleave lines
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(ix - 240 * lineP, iy - 140 * lineP);
        ctx.lineTo(ix + 240 * lineP, iy + 140 * lineP);
        ctx.moveTo(ix + 240 * lineP, iy - 140 * lineP);
        ctx.lineTo(ix - 240 * lineP, iy + 140 * lineP);
        ctx.stroke();
      } else if (style === 'titan_wall') {
        // Glowing twin eyes flash above the horizon
        ctx.fillStyle = '#FEF3C7';
        ctx.beginPath();
        ctx.ellipse(ARENA_WIDTH * 0.5 - 26, 260, 14, 5, 0.14, 0, TWO_PI);
        ctx.ellipse(ARENA_WIDTH * 0.5 + 26, 260, 14, 5, -0.14, 0, TWO_PI);
        ctx.fill();
      } else {
        this.renderDeathSlashArc(
          ctx,
          ix,
          iy,
          this.deathSlashAngle,
          40 + lineP * 880,
          1.8 + lineP * 1.4,
          pal.primary,
          0.95,
        );
        this.renderDeathSlashArc(
          ctx,
          ix,
          iy,
          this.deathSlashAngle,
          30 + lineP * 820,
          0.9,
          '#FFFFFF',
          0.95,
        );
      }
      return;
    }

    // --- BEAT 1: STARK WHITE IMPACT FLASH (0.09s – 0.16s) ---
    if (!this.reducedMotion && this.deathMomentActive && t < DEATH_BEAT_WHITE) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

      if (style === 'prism_cascade') {
        // Staggered prismatic refraction bars
        for (let i = 0; i < this.deathPrismSlices.length; i++) {
          const sl = this.deathPrismSlices[i];
          ctx.fillStyle = sl.color;
          ctx.globalAlpha = 0.52;
          ctx.fillRect(sl.shift * 0.6, sl.offset, ARENA_WIDTH, sl.height);
        }
        ctx.globalAlpha = 1;
      } else if (style === 'eclipse_bloom') {
        ctx.fillStyle = pal.deep;
        ctx.beginPath();
        ctx.arc(ix, iy, 70, 0, TWO_PI);
        ctx.fill();
        ctx.strokeStyle = pal.gold;
        ctx.lineWidth = 5;
        ctx.stroke();
      } else {
        this.renderDeathSpeedLines(ctx, ix, iy, 'lingering', 0.45);
        this.renderDeathSlashArc(ctx, ix, iy, this.deathSlashAngle, 960, 26, pal.deep, 1);
        this.renderDeathSlashArc(ctx, ix, iy, this.deathSlashAngle, 960, 7, pal.primary, 1);
        this.renderDeathCracks(ctx, pal.deep, 0.9, 1.4, 0.72);
      }

      ctx.fillStyle = pal.deep;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS * 1.16, 0, TWO_PI);
      ctx.fill();
      if (killerBall) {
        ctx.fillStyle = pal.primary;
        ctx.beginPath();
        ctx.arc(killerBall.x, killerBall.y, killerBall.radius * 1.2, 0, TWO_PI);
        ctx.fill();
      }
      return;
    }

    // --- BEAT 2: COSMIC VOID INVERTED IMPACT FRAME (0.16s – 0.29s) ---
    if (!this.reducedMotion && this.deathMomentActive && t < DEATH_BEAT_BLACK) {
      ctx.fillStyle = pal.deep;
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

      if (style === 'shai_hulud') {
        // Iconic stark impact-frame flash of the colossal sandworm's toothed baleen maw!
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(ix, iy, 128, 0, TWO_PI);
        ctx.stroke();
        ctx.fillStyle = '#FEF3C7';
        for (let ti = 0; ti < 28; ti++) {
          const a = (ti / 28) * TWO_PI;
          ctx.beginPath();
          ctx.moveTo(ix + Math.cos(a - 0.08) * 124, iy + Math.sin(a - 0.08) * 124);
          ctx.lineTo(ix + Math.cos(a) * 66, iy + Math.sin(a) * 66);
          ctx.lineTo(ix + Math.cos(a + 0.08) * 124, iy + Math.sin(a + 0.08) * 124);
          ctx.closePath();
          ctx.fill();
        }
        this.renderDeathSpeedLines(ctx, ix, iy, 'dark', 0.85);
      } else if (style === 'prism_cascade') {
        this.renderCosmicBackdrop(ctx, 0.45, pal);
        for (let i = 0; i < this.deathPrismSlices.length; i++) {
          const sl = this.deathPrismSlices[i];
          ctx.fillStyle = sl.color;
          ctx.globalAlpha = 0.28;
          ctx.fillRect(sl.shift * 1.4, sl.offset, ARENA_WIDTH, sl.height - 6);
          ctx.globalAlpha = 0.9;
          ctx.fillRect(0, sl.offset, ARENA_WIDTH, 2);
        }
        ctx.globalAlpha = 1;
      } else {
        this.renderDeathSpeedLines(ctx, ix, iy, 'dark', 0.95);
        this.renderStarFlare(ctx, ix, iy, 320, 14, '#FFFFFF', this.deathSlashAngle);
        this.renderStarFlare(ctx, ix, iy, 225, 8, pal.secondary, this.deathSlashAngle + 0.39);
        this.renderStarFlare(ctx, ix, iy, 160, 6, pal.primary, this.deathSlashAngle + 0.78);
        this.renderDeathCracks(ctx, '#FFFFFF', 0.95, 1.5, 1);
      }

      // Double-exposure chromatic echo silhouettes
      ctx.fillStyle = pal.secondary;
      ctx.beginPath();
      ctx.arc(px + 5, py - 3, PLAYER_RADIUS * 1.28, 0, TWO_PI);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS * 1.2, 0, TWO_PI);
      ctx.fill();

      if (killerBall) {
        ctx.fillStyle = pal.primary;
        ctx.beginPath();
        ctx.arc(killerBall.x - 5, killerBall.y + 3, killerBall.radius * 1.38, 0, TWO_PI);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(killerBall.x, killerBall.y, killerBall.radius * 1.22, 0, TWO_PI);
        ctx.fill();
      }
      ctx.strokeStyle = pal.gold;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(ix, iy, 62, 0, TWO_PI);
      ctx.stroke();
      return;
    }

    // --- BEAT 3: PALETTE-PRIMARY SNAP FRAME (0.29s – 0.36s) ---
    if (!this.reducedMotion && this.deathMomentActive && t < DEATH_BEAT_CRIMSON) {
      ctx.fillStyle = pal.primary;
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

      this.renderDeathSpeedLines(ctx, ix, iy, 'accent', 0.94);
      this.renderStarFlare(ctx, ix, iy, 285, 16, pal.deep, this.deathSlashAngle + 0.18);
      this.renderDeathCracks(ctx, pal.deep, 1, 1.85, 1);

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS * 1.15, 0, TWO_PI);
      ctx.fill();
      if (killerBall) {
        ctx.fillStyle = pal.deep;
        ctx.beginPath();
        ctx.arc(killerBall.x, killerBall.y, killerBall.radius * 1.32, 0, TWO_PI);
        ctx.fill();
      }
      return;
    }

    // --- BEAT 4: 2-FRAME NEGATIVE FLASH (0.36s – 0.40s) ---
    if (!this.reducedMotion && this.deathMomentActive && t < DEATH_BEAT_NEGATIVE) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      this.renderDeathCracks(ctx, pal.deep, 1, 2.1, 1);
      this.renderStarFlare(ctx, ix, iy, 190, 8, pal.accent, this.deathSlashAngle);
      ctx.fillStyle = pal.deep;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS, 0, TWO_PI);
      ctx.fill();
      return;
    }

    // --- BEAT 5 & 6: LIVING AFTERMATH + ANAMORPHIC FLARE + FILM GRAIN + LETTERBOX ---
    if (!this.reducedMotion && this.deathMomentActive) {
      const lingerFade = clamp(1 - (t - DEATH_BEAT_NEGATIVE) / 1.15, 0.08, 1);
      if (
        style !== 'crimson_moon' &&
        style !== 'crimson_pole' &&
        style !== 'domain_shrine' &&
        style !== 'titan_wall'
      ) {
        this.renderDeathSpeedLines(ctx, ix, iy, 'lingering', lingerFade * 0.24);
      }

      // Soft horizontal anamorphic lens flare sweeping across the impact point
      const flareAlpha = clamp(1 - (t - DEATH_BEAT_NEGATIVE) / 1.85, 0.12, 0.55);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const fg = ctx.createLinearGradient(0, iy, ARENA_WIDTH, iy);
      fg.addColorStop(0, 'rgba(0,0,0,0)');
      fg.addColorStop(0.5, pal.secondary);
      fg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = flareAlpha * 0.55;
      ctx.fillStyle = fg;
      ctx.fillRect(0, iy - 2.2, ARENA_WIDTH, 4.4);
      ctx.restore();

      if (
        style !== 'shai_hulud' &&
        style !== 'crimson_moon' &&
        style !== 'crimson_pole' &&
        style !== 'titan_wall'
      ) {
        const emberPalette = [pal.primary, pal.secondary, pal.gold, '#FFFFFF'];
        ctx.save();
        for (let i = 0; i < this.deathEmbers.length; i++) {
          const em = this.deathEmbers[i];
          const age = t - DEATH_BEAT_NEGATIVE;
          const ex = (((em.x + em.vx * age + Math.sin(age * 1.2 + em.phase) * 14) % ARENA_WIDTH) + ARENA_WIDTH) % ARENA_WIDTH;
          const ey = (((em.y + em.vy * age) % ARENA_HEIGHT) + ARENA_HEIGHT) % ARENA_HEIGHT;
          const alpha = 0.42 + Math.sin(age * 2.3 + em.phase) * 0.26;
          ctx.globalAlpha = Math.max(0.14, alpha);
          ctx.fillStyle = emberPalette[em.tone];
          ctx.save();
          ctx.translate(ex, ey);
          ctx.rotate(age * 0.8 + em.phase);
          ctx.fillRect(-em.size * 0.5, -em.size * 0.5, em.size, em.size);
          ctx.restore();
        }
        ctx.restore();
      }
    }

    // Subtle theatrical cinema film grain texture (cached 128x128 tile)
    if (this.filmGrainPattern) {
      ctx.save();
      ctx.globalAlpha = 0.045;
      ctx.fillStyle = this.filmGrainPattern;
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.restore();
    }

    // Deep cosmic edge vignette for focus
    const vigAlpha = this.deathMomentActive ? 0.42 : 0.22;
    const grad = ctx.createRadialGradient(
      ARENA_WIDTH / 2,
      ARENA_HEIGHT / 2,
      180,
      ARENA_WIDTH / 2,
      ARENA_HEIGHT / 2,
      490,
    );
    grad.addColorStop(0, 'rgba(4, 5, 16, 0)');
    grad.addColorStop(1, `rgba(4, 5, 16, ${vigAlpha})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    if (!this.deathMomentActive) {
      ctx.font = FONT_SCORE;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(this.scoreText, 14, 13);
      return;
    }

    // Theatrical widescreen letterbox bars glide cleanly in starting at 0.50s
    const barProgress = this.reducedMotion
      ? 1
      : 1 - Math.pow(1 - clamp((t - 0.5) / 0.34, 0, 1), 4);
    const barHeightTop = Math.round(42 * barProgress);
    const barHeightBottom = Math.round(84 * barProgress);

    ctx.fillStyle = '#050712';
    ctx.fillRect(0, 0, ARENA_WIDTH, barHeightTop);
    ctx.fillRect(0, ARENA_HEIGHT - barHeightBottom, ARENA_WIDTH, barHeightBottom);

    // Nebula spectrum hairline rules expanding outward from the horizontal center
    const ruleP = this.reducedMotion
      ? 1
      : 1 - Math.pow(1 - clamp((t - 0.62) / 0.45, 0, 1), 3);
    const ruleHalfW = ARENA_WIDTH * 0.5 * ruleP;
    const ruleGrad = ctx.createLinearGradient(0, 0, ARENA_WIDTH, 0);
    ruleGrad.addColorStop(0, pal.secondary);
    ruleGrad.addColorStop(0.38, pal.accent);
    ruleGrad.addColorStop(0.7, pal.primary);
    ruleGrad.addColorStop(1, pal.gold);
    ctx.fillStyle = ruleGrad;
    ctx.fillRect(ARENA_WIDTH * 0.5 - ruleHalfW, barHeightTop - 1.5, ruleHalfW * 2, 1.5);
    ctx.fillRect(ARENA_WIDTH * 0.5 - ruleHalfW, ARENA_HEIGHT - barHeightBottom, ruleHalfW * 2, 1.5);

    // Top bar tracked mono metadata (including which cosmic finale played)
    const topFade = this.reducedMotion ? 1 : clamp((t - 0.72) / 0.28, 0, 1);
    if (topFade > 0.02) {
      ctx.save();
      ctx.globalAlpha = topFade;
      ctx.font = FONT_DEATH_META;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.8)';
      ctx.fillText(
        `SPLITLINE  ·  ${DEATH_STYLE_LABELS[style]}  ·  ${pal.label.toUpperCase()}`,
        22,
        barHeightTop * 0.5,
      );
      ctx.restore();
    }

    // Breathing "CONTINUE ▸ SPACE OR CLICK" prompt
    const continueFade = this.reducedMotion
      ? 1
      : clamp((t - DEATH_CONTINUE_REVEAL) / 0.45, 0, 1);
    if (continueFade > 0.02) {
      const breath = this.reducedMotion ? 1 : 0.72 + Math.sin((t - DEATH_CONTINUE_REVEAL) * 2.6) * 0.28;
      ctx.save();
      ctx.globalAlpha = continueFade * breath;
      ctx.font = FONT_DEATH_META;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(
        this.isPreviewingDeath
          ? 'DEATH ARCHIVE  ·  ← / → OR ESC'
          : 'CONTINUE  ▸  SPACE OR CLICK',
        ARENA_WIDTH - 22,
        barHeightTop * 0.5,
      );
      ctx.restore();
    }

    // Staggered bottom theatrical end-card title & stats
    const eyebrowFade = this.reducedMotion ? 1 : clamp((t - 0.72) / 0.28, 0, 1);
    const titleFade = this.reducedMotion ? 1 : clamp((t - 0.84) / 0.3, 0, 1);
    const scoreP = this.reducedMotion ? 1 : 1 - Math.pow(1 - clamp((t - 0.78) / 0.55, 0, 1), 3);
    const statsFade = this.reducedMotion ? 1 : clamp((t - 1.06) / 0.35, 0, 1);

    if (eyebrowFade > 0.02) {
      const centerBottomY = ARENA_HEIGHT - barHeightBottom * 0.5;

      let causeTitle = 'DEFEATED';
      let eyebrow = 'RUN TERMINATED';
      if (this.isPreviewingDeath) {
        causeTitle = DEATH_STYLE_LABELS[style];
        eyebrow = 'DEATH SCREEN ARCHIVE';
      } else if (this.deathCause === 'ball' && this.killedBy) {
        const name = this.killedBy === 'shard' ? 'SHARD' : ARCHETYPE_META[this.killedBy].name.toUpperCase();
        causeTitle = `HIT BY ${name}`;
        eyebrow = this.isNewBest ? 'NEW PERSONAL BEST' : 'TERMINAL IMPACT';
      } else if (this.deathCause === 'key' && this.deathPressedKey) {
        causeTitle = `WRONG KEY  ·  ${this.deathPressedKey} → ${this.keyPromptChar.toUpperCase()}`;
        eyebrow = this.isNewBest ? 'NEW PERSONAL BEST' : 'KEY REACTION FAILED';
      } else if (this.deathCause === 'key') {
        causeTitle = `MISSED KEY  ·  ${this.keyPromptChar.toUpperCase()}`;
        eyebrow = this.isNewBest ? 'NEW PERSONAL BEST' : 'INPUT TIMEOUT';
      } else if (this.deathCause === 'orb') {
        causeTitle = 'MISSED BLUE ORB';
        eyebrow = this.isNewBest ? 'NEW PERSONAL BEST' : 'OBJECTIVE EXPIRED';
      } else if (this.deathCause === 'zone') {
        causeTitle = 'MISSED ZONE';
        eyebrow = this.isNewBest ? 'NEW PERSONAL BEST' : 'OBJECTIVE EXPIRED';
      }

      ctx.fillStyle = this.isNewBest ? pal.gold : pal.primary;
      const accentH = 44 * eyebrowFade;
      ctx.fillRect(22, centerBottomY - accentH * 0.5, 3.5, accentH);

      ctx.save();
      ctx.globalAlpha = eyebrowFade;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = FONT_DEATH_META;
      ctx.fillStyle = this.isNewBest ? pal.gold : pal.lineColor;
      ctx.fillText(eyebrow, 35, centerBottomY - 17);
      ctx.restore();

      if (titleFade > 0.02) {
        const slide = this.reducedMotion ? 0 : (1 - titleFade) * 10;
        ctx.save();
        ctx.globalAlpha = titleFade;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = FONT_DEATH_TITLE;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(causeTitle, 35, centerBottomY + 3 + slide);
        ctx.restore();
      }

      if (statsFade > 0.02) {
        const parts: string[] = [`${this.grazes} GRAZES`];
        if (this.zonesEnabled || this.zonesHit > 0) parts.push(`${this.zonesHit} MARKS`);
        if (this.keysEnabled || this.keysHit > 0) parts.push(`${this.keysHit} KEYS`);
        const activeMap = this.getActiveMap();
        if (activeMap) parts.push(activeMap.name.toUpperCase());

        ctx.save();
        ctx.globalAlpha = statsFade;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = FONT_DEATH_META;
        ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
        ctx.fillText(parts.join('  ·  '), 35, centerBottomY + 23);
        ctx.restore();
      }

      const displayScore = this.elapsed * scoreP;
      ctx.save();
      ctx.globalAlpha = Math.max(eyebrowFade, scoreP);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.font = FONT_DEATH_SCORE;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(`${displayScore.toFixed(1)}s`, ARENA_WIDTH - 22, centerBottomY - 1);
      ctx.restore();
    }
  }

  private renderTelegraphs(ctx: CanvasRenderingContext2D) {
    for (let i = 0; i < this.telegraphs.length; i++) {
      const tg = this.telegraphs[i];
      const p = clamp(tg.elapsed / tg.duration, 0, 1);
      const startX = clamp(tg.x, 4, ARENA_WIDTH - 4);
      const startY = clamp(tg.y, 4, ARENA_HEIGHT - 4);

      if (tg.archetype === 'sniper') {
        ctx.strokeStyle = `rgba(220, 38, 38, ${0.28 + p * 0.58})`;
        ctx.lineWidth = p > 0.72 ? 1.9 : 1.2;
        ctx.setLineDash(DASH_SNIPER);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(startX + tg.dirX * tg.length, startY + tg.dirY * tg.length);
        ctx.stroke();
        ctx.setLineDash(DASH_EMPTY);

        ctx.fillStyle = '#DC2626';
        ctx.beginPath();
        ctx.arc(startX, startY, 3.8 + p * 2.4, 0, TWO_PI);
        ctx.fill();
      } else {
        ctx.strokeStyle = `rgba(17, 17, 17, ${0.16 + p * 0.34})`;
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
      ctx.strokeStyle = `rgba(17, 17, 17, ${0.22 + p * 0.42})`;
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

      ctx.strokeStyle = this.deathPalette.primary;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS + 5.5, 0, TWO_PI);
      ctx.stroke();
    } else {
      // Crisp minimalist solid black player dot
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS, 0, TWO_PI);
      ctx.fill();
    }

    // On-cursor WASD reaction prompt (white glyph inside black player dot, dark glyph inside white dot on Game Over)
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
          ? this.deathPalette.primary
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
