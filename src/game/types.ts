export type GameState = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export type GameMode = 'iq_max' | 'classic';

export type BallArchetype =
  | 'standard'
  | 'seeker'
  | 'weaver'
  | 'bouncer'
  | 'splitter'
  | 'sniper'
  | 'charger'
  | 'orbiter'
  | 'mine'
  | 'shard';

export type WavePattern =
  | 'curtain'
  | 'pincer'
  | 'ring'
  | 'crossfire'
  | 'fan';

export interface Ball {
  id: number;
  archetype: BallArchetype;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
  maxAge: number;
  grazed: boolean;
  // Weaver properties
  originX: number;
  originY: number;
  dirX: number;
  dirY: number;
  perpX: number;
  perpY: number;
  baseSpeed: number;
  waveAmp: number;
  waveFreq: number;
  wavePhase: number;
  // Bouncer properties
  bouncesLeft: number;
  // Splitter / mine properties
  splitAtAge: number;
  hasSplit: boolean;
  // Charger / orbiter properties
  phaseState: number; // charger: 0=enter, 1=lock, 2=lunge
  phaseTimer: number;
  turnRate: number; // orbiter: rad/s
  // Spawn grace & visual
  hasEntered: boolean;
  isDanger: boolean;
}

export interface Telegraph {
  id: number;
  archetype: BallArchetype;
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  speed: number;
  radius: number;
  elapsed: number;
  duration: number;
  length: number;
  bouncesLeft: number;
  targetX?: number;
  targetY?: number;
}

export interface TierDefinition {
  index: number;
  label: string;
  name: string;
  minTime: number;
  unlocked: BallArchetype[];
  description: string;
}

export interface AdaptiveProfile {
  /** Persistent baseline skill rating [0..120], 40 ≈ original 40s pace */
  rating: number;
  peakRating: number;
  emaSurvival: number;
  sessionsCount: number;
  recentSurvivals: number[];
  lastDelta: number;
  lastReason: string;
}

export interface HudSnapshot {
  state: GameState;
  mode: GameMode;
  adaptiveEnabled: boolean;
  score: number;
  bestScore: number;
  isNewBest: boolean;
  tierIndex: number;
  tierLabel: string;
  tierName: string;
  nextTierProgress: number; // 0..1
  grazes: number;
  grazeStreak: number;
  dashReady: boolean;
  dashCharge: number; // 0..1
  iqScore: number;
  activeThreats: number;
  speedMultiplier: number;
  waveBanner: string | null;
  killedBy: BallArchetype | null;
  failReason: string | null;
  deathMomentActive: boolean;
  muted: boolean;
  unlockedArchetypes: BallArchetype[];
  adaptiveLevel: number;
  adaptiveBaseLevel: number;
  adaptiveDelta: number;
  adaptiveReason: string;
  zonesEnabled: boolean;
  zonesHit: number;
  zonesMissed: number;
  zoneStreak: number;
  keysEnabled: boolean;
  keysHit: number;
  keysMissed: number;
  keysStreak: number;
  blueBallsSpawned: number;
  mapsEnabled: boolean;
  mapName: string | null;
  mapSeed: number;
  dailyActive: boolean;
  dailyDateKey: string | null;
  dailyTitle: string | null;
  dailyTargetBronze: number;
  dailyTargetSilver: number;
  dailyTargetGold: number;
}

export interface RunRecord {
  id: string;
  mode: GameMode;
  adaptive?: boolean;
  score: number;
  iqScore: number;
  grazes: number;
  zonesHit?: number;
  keysHit?: number;
  tierName: string;
  timestamp: number;
  levelAfter?: number;
  mapName?: string;
  dailyDateKey?: string;
}

export interface DailyRecord {
  dateKey: string;
  bestScore: number;
  bestGrazes: number;
  attempts: number;
  completed: boolean; // true once >= bronze target
  medal: 'none' | 'bronze' | 'silver' | 'gold';
  lastPlayedAt: number;
}

export interface DailyStats {
  records: Record<string, DailyRecord>;
  currentStreak: number;
  bestStreak: number;
  lastCompletedDate: string | null;
}

export interface BlueQuizStats {
  answered: number;
  exact: number;
  totalOffBy: number;
  streak: number;
  bestStreak: number;
}

export interface NemesisEntry {
  causeKey: string;
  label: string;
  archetype?: BallArchetype;
  timestamp: number;
}

export interface SavedStats {
  bestScores: Record<GameMode, number>;
  bestIq: Record<GameMode, number>;
  bestGrazes: Record<GameMode, number>;
  recentRuns: RunRecord[];
  preferredMode: GameMode;
  adaptiveEnabled: boolean;
  zonesEnabled: boolean;
  keysEnabled: boolean;
  mapsEnabled: boolean;
  muted: boolean;
  adaptiveProfiles: Record<GameMode, AdaptiveProfile>;
  blueQuizStats: BlueQuizStats;
  dailyStats: DailyStats;
  nemesisHistory: NemesisEntry[];
}
