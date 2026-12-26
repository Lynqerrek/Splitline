import { ARENA_HEIGHT, ARENA_WIDTH, PLAYER_RADIUS } from './constants';
import { isPointClearInMap, ProceduralMap } from './maps';
import { BallArchetype, GameMode } from './types';

export type MoveGrade =
  | 'quadrilliant'
  | 'best'
  | 'tricky'
  | 'great'
  | 'optimal'
  | 'sharp'
  | 'solid'
  | 'slip'
  | 'blunder';

export type MomentActionKind =
  | 'graze'
  | 'juke'
  | 'zone'
  | 'blue'
  | 'key'
  | 'camp'
  | 'wave'
  | 'breakout'
  | 'pinned'
  | 'drift'
  | 'engine'
  | 'anchor'
  | 'combo'
  | 'read'
  | 'streak'
  | 'death';

export interface GradeMeta {
  label: string;
  symbol: string;
  color: string;
  bg: string;
  border: string;
  tagline: string;
}

export const GRADE_META: Record<MoveGrade, GradeMeta> = {
  quadrilliant: {
    label: 'Quadrilliant',
    symbol: '❖',
    color: '#111111',
    bg: '#FFFBEB',
    border: '#D97706',
    tagline: 'Mythic zero-margin mastery',
  },
  best: {
    label: 'Best',
    symbol: '★',
    color: '#0D9488',
    bg: '#F0FDFA',
    border: '#5EEAD4',
    tagline: 'Peak clutch or engine save',
  },
  tricky: {
    label: 'Tricky',
    symbol: '~',
    color: '#7E22CE',
    bg: '#FAF5FF',
    border: '#D8B4FE',
    tagline: 'True feint, bait, or sharp reversal',
  },
  great: {
    label: 'Great',
    symbol: '◈',
    color: '#4338CA',
    bg: '#EEF2FF',
    border: '#A5B4FC',
    tagline: 'High-impact save or patient hold',
  },
  optimal: {
    label: 'Optimal',
    symbol: '◎',
    color: '#0284C7',
    bg: '#F0F9FF',
    border: '#7DD3FC',
    tagline: 'Engine-aligned ideal route',
  },
  sharp: {
    label: 'Sharp',
    symbol: '⚡',
    color: '#059669',
    bg: '#ECFDF5',
    border: '#6EE7B7',
    tagline: 'Crisp tight dodge or quick cut',
  },
  solid: {
    label: 'Solid',
    symbol: '○',
    color: '#15803D',
    bg: '#F0FDF4',
    border: '#86EFAC',
    tagline: 'Clean steady control',
  },
  slip: {
    label: 'Slip',
    symbol: '!',
    color: '#B45309',
    bg: '#FFFBEB',
    border: '#FCD34D',
    tagline: 'Late timing, rushed, or squeezed',
  },
  blunder: {
    label: 'Blunder',
    symbol: '✕',
    color: '#DC2626',
    bg: '#FEF2F2',
    border: '#FCA5A5',
    tagline: 'Fatal clip, miss, or collapse',
  },
};

export interface SnapshotBall {
  id: number;
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  r: number;
  arch: BallArchetype;
  bounces?: number;
}

export interface SnapshotWarning {
  edge: 'top' | 'bottom' | 'left' | 'right';
  start: number;
  end: number;
  gapStart: number | null;
  gapEnd: number | null;
  progress?: number;
}

export interface RunSnapshot {
  t: number;
  px: number;
  py: number;
  dashActive?: boolean;
  balls: SnapshotBall[];
  zone: {
    x: number;
    y: number;
    r: number;
    kind: 'blue' | 'zone';
    frac?: number;
  } | null;
  keyChar: string | null;
  keyFrac?: number;
  warnings: SnapshotWarning[];
  evalScore: number; // -100 .. +100
  winProb?: number; // 0 .. 100 survival/win probability
  nearestDist: number;
  activeThreats: number;
  openLanes?: number; // 0..8
  localThreats?: number; // within 160px
}

export interface ReviewMoment {
  id: number;
  t: number;
  grade: MoveGrade;
  action: MomentActionKind;
  title: string;
  detail: string;
  metric: string;
  evalBefore: number;
  evalAfter: number;
  wpBefore?: number; // 0 .. 100
  wpAfter?: number; // 0 .. 100
  wpDelta?: number; // wpAfter - wpBefore (percentage points)
  snapshotIndex: number;
  killerId?: number;
  focusBallId?: number;
  jukeTurnDeg?: number;
  openLanes?: number;
  showLanes?: boolean;
  showEngineLine?: boolean;
  turnPointTime?: number; // For Overrun: earliest moment where exits started collapsing
  holdStartTime?: number; // For patient key/zone plays: when the prompt/zone opened
  ttcSec?: number; // Predictive time-to-collision (seconds) against focus threat
  approachKind?: ApproachKind; // Relative approach vector vs player heading
  playerSpeedPxS?: number;
  engineBestLabel?: string;
  engineGapPx?: number; // Engine future clearance px at that instant
}

export type ApproachKind = 'Head-on' | 'Blindside' | 'Flank' | 'Cross';

export interface DeathForensics {
  deathTime: number;
  pointOfNoReturnSec: number;
  pointOfNoReturnT: number;
  killerArch: BallArchetype | null;
  killerName: string;
  killerSpeedPxS: number;
  approachKind: ApproachKind;
  approachAngleDeg: number;
  freezeMs: number;
  counterfactualLabel: string;
  counterfactualClearPx: number;
  counterfactualWp: number;
  causalChain: string;
}

export interface DeepRunTelemetry {
  totalDistancePx: number;
  avgSpeedPxS: number;
  peakSpeedPxS: number;
  directionReversals: number;
  microFreezeCount: number;
  freezeTimePct: number;
  panicJitterScore: number; // 0..100 steering oscillation under pressure
  minTimeToCollisionSec: number | null;
  avgMinTtcSec: number | null;
  blindsideSharePct: number;
  centerControlPct: number;
  quadrantBias: 'NW' | 'NE' | 'SW' | 'SE' | 'Balanced';
  quadrantBiasPct: number;
  optimalDecisionStreak: number;
  wpVolatility: number; // mean |ΔWP| per second
  latePanicRatioPct: number; // % of total negative ΔWP occurring in final 2.0s
  closestMissTime: number | null;
  calmKeyAvgMs: number | null;
  pressureKeyAvgMs: number | null;
}

export interface ForensicPattern {
  id: string;
  title: string;
  detail: string;
  metric: string;
  t?: number;
  tone: 'warn' | 'edge' | 'neutral';
}

export interface PhaseRating {
  label: 'Open' | 'Flow' | 'Peak';
  accuracy: number;
  avgEval: number;
  avgLanes: number;
  peakLocal: number;
  note: string;
}

export interface ThreatIntelRow {
  arch: BallArchetype;
  name: string;
  closeCalls: number; // times within 32px
  closestGapPx: number;
  avgLocalGapPx: number;
  killedBy: boolean;
}

export interface RunHeatmapPoint {
  x: number;
  y: number;
  kind: 'path' | 'danger' | 'mark' | 'death';
}

export interface RunStyleProfile {
  title: string;
  summary: string;
}

export interface RunAnalysis {
  mode: GameMode;
  adaptive: boolean;
  score: number;
  accuracy: number; // WP-delta Accuracy %
  avgWinProb: number; // 0 .. 100
  peakWinProb: number; // 0 .. 100
  avgWpLoss: number; // mean negative ΔWP on slips
  ratingEstimate: number; // Splitline Rank
  tierName: string;
  map: ProceduralMap | null;
  failLabel: string;
  snapshots: RunSnapshot[];
  moments: ReviewMoment[];
  gradeCounts: Record<MoveGrade, number>;
  phases: PhaseRating[];
  coachTip: string;
  styleProfile: RunStyleProfile;
  threatIntel: ThreatIntelRow[];
  heatmapPoints: RunHeatmapPoint[];
  biggestRecovery: { t: number; gain: number; momentId?: number } | null;
  biggestCollapse: { t: number; drop: number; momentId?: number } | null;
  deathForensics: DeathForensics | null;
  deepStats: DeepRunTelemetry;
  patterns: ForensicPattern[];
  stats: {
    grazes: number;
    zonesHit: number;
    keysHit: number;
    avgKeyMs: number | null;
    fastestKeyMs: number | null;
    wavesSurvived: number;
    campTriggers: number;
    tightestEscapePx: number | null;
    peakThreats: number;
    peakLocalThreats: number;
    avgOpenLanes: number;
    cornerPct: number;
    engineAlignPct: number | null;
    patientKeys: number;
    patientZones: number;
  };
}

export interface RawTelemetryEvent {
  t: number;
  type:
    | 'graze'
    | 'zone_hit'
    | 'blue_hit'
    | 'key_hit'
    | 'anti_camp'
    | 'wave_start'
    | 'wave_survived'
    | 'death';
  value?: number;
  extra?: number;
  label?: string;
  nearWall?: boolean;
  killerId?: number;
  snapshotIndex: number;
}

export const ARCH_NAMES: Record<BallArchetype, string> = {
  standard: 'Standard',
  seeker: 'Seeker',
  weaver: 'Weaver',
  bouncer: 'Bouncer',
  splitter: 'Splitter',
  sniper: 'Sniper',
  charger: 'Charger',
  orbiter: 'Orbiter',
  mine: 'Mine',
  shard: 'Shard',
};

const GRADE_PRIORITY: Record<MoveGrade, number> = {
  quadrilliant: 130,
  best: 110,
  blunder: 100,
  tricky: 90,
  great: 80,
  optimal: 66,
  sharp: 58,
  slip: 50,
  solid: 36,
};

// 8 unit compass rays used for real escape-lane geometry
export const LANE_DIRS: readonly [number, number][] = (() => {
  const dirs: [number, number][] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    dirs.push([Math.cos(a), Math.sin(a)]);
  }
  return dirs;
})();

// 24 candidate vectors (every 15°) for high-resolution physics-aware engine planner
const ENGINE_DIRS: readonly [number, number][] = (() => {
  const dirs: [number, number][] = [];
  for (let k = 0; k < 24; k++) {
    const a = (k * Math.PI) / 12;
    dirs.push([Math.cos(a), Math.sin(a)]);
  }
  return dirs;
})();

const COMPASS_LABELS = [
  'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW', 'N', 'NNE', 'NE', 'ENE',
] as const;

export function angleToCompass(ux: number, uy: number): string {
  const deg = ((Math.atan2(uy, ux) * 180) / Math.PI + 360) % 360;
  const idx = Math.round(deg / 22.5) % 16;
  return COMPASS_LABELS[idx];
}

const LANE_CHECK_DISTS = [32, 62, 92] as const;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Calibrated logistic mapping from positional eval (-100..+100) to Survival / Win Probability (0..100%).
 * KO / fatal evals (<= -99) map strictly to 0.0%.
 */
export function evalToWinProb(evalScore: number): number {
  if (evalScore <= -99) return 0;
  const raw = 100 / (1 + Math.exp(-0.036 * evalScore));
  return Math.round(clamp(raw, 0.5, 99.5) * 10) / 10;
}

/**
 * Lichess-inspired Win-Probability Delta accuracy curve (0..100%).
 * Rewards holding or gaining WP while penalizing steep negative ΔWP drops sharply.
 */
export function wpDeltaToAccuracy(wpBefore: number, wpAfter: number): number {
  const loss = Math.max(0, wpBefore - wpAfter);
  if (loss > 0) {
    return clamp(103.1668 * Math.exp(-0.04354 * loss) - 3.1669, 0, 100);
  }
  const gain = Math.max(0, wpAfter - wpBefore);
  return clamp(91 + Math.min(9, gain * 0.32), 91, 100);
}

/**
 * Formats a Win-Probability Delta percentage string (e.g. "+18.4%" or "-22.1% WP").
 */
export function formatWpDelta(delta: number, withSuffix = false): string {
  const rounded = Math.round(delta * 10) / 10;
  const sign = rounded >= 0 ? '+' : '';
  return `${sign}${rounded.toFixed(1)}%${withSuffix ? ' WP' : ''}`;
}

/**
 * Evaluates all 8 compass directions from `(px, py)` and returns open mask + count.
 */
export function computeEscapeLanes(
  snap: Pick<RunSnapshot, 'px' | 'py' | 'balls'>,
  map: ProceduralMap | null,
): { openCount: number; openMask: number } {
  const px = snap.px;
  const py = snap.py;
  const balls = snap.balls;
  const bLen = balls.length;
  let openMask = 0;
  let openCount = 0;

  for (let d = 0; d < 8; d++) {
    const dx = LANE_DIRS[d][0];
    const dy = LANE_DIRS[d][1];
    let blocked = false;

    for (let s = 0; s < LANE_CHECK_DISTS.length; s++) {
      const dist = LANE_CHECK_DISTS[s];
      const rx = px + dx * dist;
      const ry = py + dy * dist;

      if (rx < 18 || rx > ARENA_WIDTH - 18 || ry < 18 || ry > ARENA_HEIGHT - 18) {
        if (s <= 1) blocked = true;
        break;
      }

      if (map && !isPointClearInMap(rx, ry, PLAYER_RADIUS + 4, map)) {
        if (s <= 1) blocked = true;
        break;
      }

      for (let i = 0; i < bLen; i++) {
        const b = balls[i];
        const leadT = s * 0.08;
        const bx = b.x + (b.vx ?? 0) * leadT;
        const by = b.y + (b.vy ?? 0) * leadT;
        const safeR = b.r + PLAYER_RADIUS + 10;
        const ddx = rx - bx;
        const ddy = ry - by;
        if (ddx * ddx + ddy * ddy < safeR * safeR) {
          blocked = true;
          break;
        }
      }
      if (blocked) break;
    }

    if (!blocked) {
      openMask |= 1 << d;
      openCount += 1;
    }
  }

  return { openCount, openMask };
}

export interface EngineBestVector {
  ux: number;
  uy: number;
  dist: number;
  futureClearPx: number;
  score: number;
  label: string;
}

export interface EngineMoveLine extends EngineBestVector {
  rank: 1 | 2;
  kind: 'move' | 'curve' | 'burst' | 'hold';
  points: { x: number; y: number }[];
  threatCountChecked: number;
}

// Triangle-wave reflection for predicting wall bounces cleanly
function reflectCoord(val: number, minV: number, maxV: number): number {
  const span = maxV - minV;
  if (span <= 1) return minV;
  const shifted = val - minV;
  const period = 2 * span;
  const m = ((shifted % period) + period) % period;
  return m <= span ? minV + m : maxV - (m - span);
}

/**
 * Predicts an enemy's position at `t` seconds into the future using its real
 * velocity, wall-bounce reflections (for bouncers/standard physics), and
 * homing curvature for seekers.
 */
export function predictEnemyAt(
  b: SnapshotBall,
  t: number,
  playerX: number,
  playerY: number,
): { x: number; y: number; pad: number } {
  const vx = b.vx ?? 0;
  const vy = b.vy ?? 0;
  let x = b.x + vx * t;
  let y = b.y + vy * t;
  let pad = 0;

  if (b.arch === 'bouncer') {
    x = reflectCoord(x, b.r, ARENA_WIDTH - b.r);
    y = reflectCoord(y, b.r, ARENA_HEIGHT - b.r);
    pad = 2;
  } else if (b.arch === 'seeker') {
    // Seekers gently bend their velocity vector toward the player's position
    const spd = Math.hypot(vx, vy);
    if (spd > 10) {
      const dx = playerX - x;
      const dy = playerY - y;
      const d = Math.hypot(dx, dy);
      if (d > 4) {
        const pull = Math.min(48, spd * 0.24) * t * t;
        x += (dx / d) * pull;
        y += (dy / d) * pull;
      }
    }
    pad = 4;
  } else if (b.arch === 'weaver' || b.arch === 'orbiter') {
    pad = 6;
  } else if (b.arch === 'splitter' || b.arch === 'mine') {
    pad = 4;
  } else if (b.arch === 'sniper' || b.arch === 'charger') {
    pad = 3;
  }

  return { x, y, pad };
}

function pointToSegDistSq(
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
  if (lenSq < 0.0001) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

/**
 * Full-field physics-aware 2-step move planner.
 * Tracks every single enemy on screen, their speed, bounce reflections,
 * seeker homing, fast-bullet swept paths, and active wave warning zones.
 * Returns the top distinct optimal moves (#1 BEST + #2 ALT backup).
 */
export function computeTopEngineMoves(
  snap: Pick<RunSnapshot, 'px' | 'py' | 'balls' | 'zone' | 'warnings'>,
  map: ProceduralMap | null,
  count = 2,
): EngineMoveLine[] {
  const px = snap.px;
  const py = snap.py;
  const balls = snap.balls;
  const bLen = balls.length;
  const warnings = snap.warnings ?? [];

  const evalSegmentPoint = (
    x0: number,
    y0: number,
    t0: number,
    x1: number,
    y1: number,
    t1: number,
  ): { minClear: number; penalty: number; blocked: boolean } => {
    let minClear = 220;
    let penalty = 0;
    let blocked = false;

    const edgeDist = Math.min(x1 - 14, ARENA_WIDTH - 14 - x1, y1 - 14, ARENA_HEIGHT - 14 - y1);
    if (edgeDist < 0) {
      penalty += 115;
      blocked = true;
    } else if (edgeDist < 36) {
      penalty += (36 - edgeDist) * 0.9;
    }

    if (map && !isPointClearInMap(x1, y1, PLAYER_RADIUS + 2, map)) {
      penalty += 140;
      blocked = true;
    }

    // Active red wave warning edge penalties (encourage lining up with safe gap!)
    for (let w = 0; w < warnings.length; w++) {
      const wr = warnings[w];
      let coord = x1;
      let edgeD = y1;
      if (wr.edge === 'bottom') {
        coord = x1;
        edgeD = ARENA_HEIGHT - y1;
      } else if (wr.edge === 'left') {
        coord = y1;
        edgeD = x1;
      } else if (wr.edge === 'right') {
        coord = y1;
        edgeD = ARENA_WIDTH - x1;
      }
      const inSpan = coord >= wr.start - 10 && coord <= wr.end + 10;
      const inGap =
        wr.gapStart !== null && wr.gapEnd !== null && coord >= wr.gapStart + 10 && coord <= wr.gapEnd - 10;
      if (inSpan && !inGap && edgeD < 120) {
        penalty += (120 - edgeD) * 0.48;
      } else if (inGap && edgeD > 42 && edgeD < 260) {
        penalty -= 6;
      }
    }

    // Swept clearance check against EVERY single enemy on screen!
    for (let i = 0; i < bLen; i++) {
      const b = balls[i];
      const p0 = predictEnemyAt(b, t0, x0, y0);
      const p1 = predictEnemyAt(b, t1, x1, y1);
      // Relative-motion segment vs origin gives exact swept closest approach
      const rdx0 = x0 - p0.x;
      const rdy0 = y0 - p0.y;
      const rdx1 = x1 - p1.x;
      const rdy1 = y1 - p1.y;
      const dist = Math.sqrt(pointToSegDistSq(0, 0, rdx0, rdy0, rdx1, rdy1));
      const clear = dist - (PLAYER_RADIUS + b.r + p1.pad);
      if (clear < minClear) minClear = clear;
      if (clear < 0) penalty += 18;
    }

    return { minClear, penalty, blocked };
  };

  interface Step1Cand {
    ux: number;
    uy: number;
    angle: number;
    speed: number;
    endX: number;
    endY: number;
    minClear: number;
    penalty: number;
    score: number;
    isHold: boolean;
    isBurst: boolean;
    midPt: { x: number; y: number };
  }

  const dt1 = 0.34;
  const subT1 = 0.17;
  const step1Cands: Step1Cand[] = [];

  // 1) Evaluate HOLD (staying still — often beats panic-dodging in clean pockets!)
  {
    const hA = evalSegmentPoint(px, py, 0, px, py, subT1);
    const hB = evalSegmentPoint(px, py, subT1, px, py, dt1);
    const minC = Math.min(hA.minClear, hB.minClear);
    const pen = hA.penalty + hB.penalty;
    const sc = clamp(minC, -40, 145) - pen + (minC >= 24 ? 5 : 0);
    step1Cands.push({
      ux: 0,
      uy: 0,
      angle: 0,
      speed: 0,
      endX: px,
      endY: py,
      minClear: minC,
      penalty: pen,
      score: sc,
      isHold: true,
      isBurst: false,
      midPt: { x: px, y: py },
    });
  }

  // 2) Evaluate 24 headings at cruise speed (230 px/s) + fast burst (355 px/s) on cardinal/diagonal dirs
  for (let d = 0; d < ENGINE_DIRS.length; d++) {
    const ux = ENGINE_DIRS[d][0];
    const uy = ENGINE_DIRS[d][1];
    const angle = Math.atan2(uy, ux);
    const speeds = d % 3 === 0 ? [230, 355] : [230];

    for (let spIdx = 0; spIdx < speeds.length; spIdx++) {
      const speed = speeds[spIdx];
      const mx = px + ux * (speed * subT1);
      const my = py + uy * (speed * subT1);
      const ex = px + ux * (speed * dt1);
      const ey = py + uy * (speed * dt1);

      const sA = evalSegmentPoint(px, py, 0, mx, my, subT1);
      const sB = evalSegmentPoint(mx, my, subT1, ex, ey, dt1);
      const minC = Math.min(sA.minClear, sB.minClear);
      const pen = sA.penalty + sB.penalty + (sA.blocked ? 65 : 0);
      const centerDist = Math.hypot(ex - ARENA_WIDTH / 2, ey - ARENA_HEIGHT / 2);
      const centerBonus = Math.max(0, (320 - centerDist) * 0.042);

      let markBonus = 0;
      if (snap.zone) {
        const curD = Math.hypot(snap.zone.x - px, snap.zone.y - py);
        const endD = Math.hypot(snap.zone.x - ex, snap.zone.y - ey);
        if (endD < curD && minC > 18) markBonus = 9;
      }

      const burstCost = speed > 300 ? 6 : 0; // prefer smooth cruise unless burst truly buys clearance
      const sc = clamp(minC, -40, 145) - pen + centerBonus + markBonus - burstCost;

      step1Cands.push({
        ux,
        uy,
        angle,
        speed,
        endX: clamp(ex, 16, ARENA_WIDTH - 16),
        endY: clamp(ey, 16, ARENA_HEIGHT - 16),
        minClear: minC,
        penalty: pen,
        score: sc,
        isHold: false,
        isBurst: speed > 300,
        midPt: { x: clamp(mx, 16, ARENA_WIDTH - 16), y: clamp(my, 16, ARENA_HEIGHT - 16) },
      });
    }
  }

  step1Cands.sort((a, b) => b.score - a.score);

  // 3) 2nd-step curved lookahead (0.34 -> 0.68s) on the top 10 Step-1 candidates
  const dt2 = 0.68;
  const turnOffsets = [-0.68, 0, 0.68]; // ~-39°, straight, +39°
  const allFullMoves: EngineMoveLine[] = [];

  const topK = Math.min(10, step1Cands.length);
  for (let i = 0; i < topK; i++) {
    const c = step1Cands[i];
    if (c.isHold) {
      const h2 = evalSegmentPoint(px, py, dt1, px, py, dt2);
      const fullMinC = Math.min(c.minClear, h2.minClear);
      const totalScore = c.score * 0.55 + clamp(h2.minClear, -40, 145) * 0.45 - h2.penalty * 0.65;
      allFullMoves.push({
        rank: 1,
        kind: 'hold',
        ux: 0,
        uy: 0,
        dist: 0,
        futureClearPx: Math.max(0, Math.round(fullMinC)),
        score: totalScore,
        label: 'HOLD',
        points: [{ x: px, y: py }],
        threatCountChecked: bLen,
      });
      continue;
    }

    let bestFollowScore = -99999;
    let bestFollowPt = { x: c.endX, y: c.endY };
    let bestFullMin = c.minClear;
    let bestCurved = false;

    for (let tIdx = 0; tIdx < turnOffsets.length; tIdx++) {
      const off = turnOffsets[tIdx];
      const a2 = c.angle + off;
      const ux2 = Math.cos(a2);
      const uy2 = Math.sin(a2);
      const sp2 = c.isBurst ? 290 : 225;
      const fx = c.endX + ux2 * (sp2 * (dt2 - dt1));
      const fy = c.endY + uy2 * (sp2 * (dt2 - dt1));
      const fRes = evalSegmentPoint(c.endX, c.endY, dt1, fx, fy, dt2);
      const fullMin = Math.min(c.minClear, fRes.minClear);
      const cDist = Math.hypot(fx - ARENA_WIDTH / 2, fy - ARENA_HEIGHT / 2);
      const cBonus = Math.max(0, (320 - cDist) * 0.032);
      const followScore =
        c.score * 0.55 +
        clamp(fRes.minClear, -40, 145) * 0.45 -
        fRes.penalty * 0.65 +
        cBonus -
        (off !== 0 ? 1.5 : 0);

      if (followScore > bestFollowScore) {
        bestFollowScore = followScore;
        bestFollowPt = { x: clamp(fx, 18, ARENA_WIDTH - 18), y: clamp(fy, 18, ARENA_HEIGHT - 18) };
        bestFullMin = fullMin;
        bestCurved = off !== 0;
      }
    }

    const dirLabel = angleToCompass(c.ux, c.uy);
    allFullMoves.push({
      rank: 1,
      kind: c.isBurst ? 'burst' : bestCurved ? 'curve' : 'move',
      ux: c.ux,
      uy: c.uy,
      dist: Math.round(Math.hypot(c.endX - px, c.endY - py)),
      futureClearPx: Math.max(0, Math.round(bestFullMin)),
      score: bestFollowScore,
      label: c.isBurst ? `DASH ${dirLabel}` : dirLabel,
      points: [
        { x: px, y: py },
        { x: c.endX, y: c.endY },
        bestFollowPt,
      ],
      threatCountChecked: bLen,
    });
  }

  allFullMoves.sort((a, b) => b.score - a.score);

  const picked: EngineMoveLine[] = [];
  for (let i = 0; i < allFullMoves.length && picked.length < count; i++) {
    const m = allFullMoves[i];
    if (picked.length === 0) {
      picked.push({ ...m, rank: 1 });
      continue;
    }
    const primary = picked[0];
    if (m.kind === 'hold' && primary.kind === 'hold') continue;
    if (m.kind !== 'hold' && primary.kind !== 'hold') {
      const dot = m.ux * primary.ux + m.uy * primary.uy;
      if (dot > 0.72) continue; // enforce genuinely distinct backup plan (>= ~44° apart!)
    }
    picked.push({ ...m, rank: 2 });
  }

  if (picked.length === 0) {
    picked.push({
      rank: 1,
      kind: 'move',
      ux: 1,
      uy: 0,
      dist: 60,
      futureClearPx: 20,
      score: 0,
      label: 'E',
      points: [
        { x: px, y: py },
        { x: Math.min(ARENA_WIDTH - 20, px + 60), y: py },
      ],
      threatCountChecked: bLen,
    });
  }
  return picked;
}

export function computeBestEscapeVector(
  snap: Pick<RunSnapshot, 'px' | 'py' | 'balls' | 'zone' | 'warnings'>,
  map: ProceduralMap | null,
): EngineBestVector {
  const top = computeTopEngineMoves(snap, map, 1)[0];
  return {
    ux: top.ux,
    uy: top.uy,
    dist: Math.max(46, Math.min(82, top.dist || 60)),
    futureClearPx: top.futureClearPx,
    score: top.score,
    label: top.label,
  };
}

interface FrameMetrics {
  t: number;
  nearestDist: number;
  nearestBall: SnapshotBall | null;
  localThreats: number;
  incomingThreats: number;
  openLanes: number;
  wallDist: number;
  evalScore: number;
  engine: EngineBestVector;
  playerVx: number;
  playerVy: number;
  playerSpeed: number;
  engineAlign: number | null; // -1..1 dot with optimal engine heading
  oppositePinch: boolean; // threats closing on opposite sides (< 68px each)
}

function findSnapshotAtOrBefore(snapshots: RunSnapshot[], targetT: number): number {
  let lo = 0;
  let hi = snapshots.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (snapshots[mid].t <= targetT) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function countGrades(moments: ReviewMoment[]): Record<MoveGrade, number> {
  const counts: Record<MoveGrade, number> = {
    quadrilliant: 0,
    best: 0,
    tricky: 0,
    great: 0,
    optimal: 0,
    sharp: 0,
    solid: 0,
    slip: 0,
    blunder: 0,
  };
  for (let i = 0; i < moments.length; i++) {
    counts[moments[i].grade] += 1;
  }
  return counts;
}

function buildPhaseRatings(snapshots: RunSnapshot[], metrics: FrameMetrics[]): PhaseRating[] {
  const labels: ('Open' | 'Flow' | 'Peak')[] = ['Open', 'Flow', 'Peak'];
  if (snapshots.length < 6) {
    const avg =
      metrics.length > 0
        ? Math.round(metrics.reduce((s, m) => s + m.evalScore, 0) / metrics.length)
        : 0;
    const avgLanes =
      metrics.length > 0
        ? Number((metrics.reduce((s, m) => s + m.openLanes, 0) / metrics.length).toFixed(1))
        : 8;
    return [
      {
        label: 'Open',
        accuracy: clamp(Math.round(58 + avg * 0.35), 20, 98),
        avgEval: avg,
        avgLanes,
        peakLocal: metrics.reduce((mx, m) => Math.max(mx, m.localThreats), 0),
        note: 'Short opener — carve open space early.',
      },
    ];
  }

  const out: PhaseRating[] = [];
  const total = snapshots.length;
  for (let p = 0; p < 3; p++) {
    const start = Math.floor((p / 3) * total);
    const end = p === 2 ? total : Math.max(start + 1, Math.floor(((p + 1) / 3) * total));
    let sumEval = 0;
    let sumWp = 0;
    let sumLanes = 0;
    let tightFrames = 0;
    let openFrames = 0;
    let peakLocal = 0;
    const len = Math.max(1, end - start);
    for (let i = start; i < end; i++) {
      const m = metrics[i];
      sumEval += m.evalScore;
      sumWp += evalToWinProb(m.evalScore);
      sumLanes += m.openLanes;
      if (m.localThreats > peakLocal) peakLocal = m.localThreats;
      if (m.openLanes <= 2 || m.evalScore < -32) tightFrames += 1;
      if (m.openLanes >= 5 && m.evalScore >= 16) openFrames += 1;
    }
    const avgEval = Math.round(sumEval / len);
    const avgWp = sumWp / len;
    const avgLanes = Number((sumLanes / len).toFixed(1));
    const tightFrac = tightFrames / len;
    const openFrac = openFrames / len;
    const acc = clamp(Math.round(avgWp * 0.8 + openFrac * 24 - tightFrac * 18 + 6), 18, 99);
    let note = 'Balanced spacing.';
    if (acc >= 85) note = 'High win-prob hold.';
    else if (tightFrac > 0.42) note = 'Heavy crowding.';
    else if (avgEval < -12) note = 'Narrow exits.';
    out.push({
      label: labels[p],
      accuracy: acc,
      avgEval,
      avgLanes,
      peakLocal,
      note,
    });
  }
  return out;
}

function classifyStyleProfile(params: {
  gradeCounts: Record<MoveGrade, number>;
  cornerPct: number;
  avgOpenLanes: number;
  tightestPx: number | null;
  avgKeyMs: number | null;
  engineAlignPct: number | null;
  patientKeys: number;
  patientZones: number;
  score: number;
}): RunStyleProfile {
  const {
    gradeCounts,
    cornerPct,
    avgOpenLanes,
    tightestPx,
    avgKeyMs,
    engineAlignPct,
    patientKeys,
    patientZones,
    score,
  } = params;
  if (gradeCounts.quadrilliant >= 1) {
    return {
      title: 'Quadrilliant Ace',
      summary: 'Pulled off a mythic zero-margin feat that almost no runs ever see — pure composure.',
    };
  }
  if (gradeCounts.best >= 1 && (tightestPx ?? 99) <= 5) {
    return {
      title: 'Needle Threader',
      summary: 'Thrives inches from disaster — stays cool when lanes vanish.',
    };
  }
  if (patientKeys + patientZones >= 2) {
    return {
      title: 'Patient Tactician',
      summary: 'Holds keys and zones through danger, dodging first and committing on clean openings.',
    };
  }
  if (gradeCounts.tricky >= 2) {
    return {
      title: 'Juke Artist',
      summary: 'Baits threats wide and breaks ankles with sudden counter-cuts.',
    };
  }
  if (avgKeyMs !== null && avgKeyMs <= 420) {
    return {
      title: 'Split-Hand Ace',
      summary: 'Blistering keyboard reactions keep two-hand tempo effortless.',
    };
  }
  if (engineAlignPct !== null && engineAlignPct >= 68 && avgOpenLanes >= 4.5) {
    return {
      title: 'Line Reader',
      summary: 'Consistently picks the safest escape vectors before pressure hits.',
    };
  }
  if (cornerPct >= 34) {
    return {
      title: 'Edge Hugger',
      summary: 'Plays close to the rails — strong recovery from center would unlock longer runs.',
    };
  }
  if (gradeCounts.sharp >= 3) {
    return {
      title: 'High-Wire Daredevil',
      summary: 'Lives right inside graze distance for big tempo and dash refunds.',
    };
  }
  if (score >= 25 && avgOpenLanes >= 4.6) {
    return {
      title: 'Smooth Operator',
      summary: 'Patient arcs and wide spacing keep threats cleanly separated.',
    };
  }
  return {
    title: 'Active Scrambler',
    summary: 'Reactive dodging under pressure — anticipating red wave gaps earlier will push PB.',
  };
}

export function buildRunAnalysis(params: {
  mode: GameMode;
  adaptive: boolean;
  score: number;
  tierName: string;
  map: ProceduralMap | null;
  failLabel: string;
  grazes: number;
  zonesHit: number;
  keysHit: number;
  snapshots: RunSnapshot[];
  events: RawTelemetryEvent[];
}): RunAnalysis {
  const {
    mode,
    adaptive,
    score,
    tierName,
    map,
    failLabel,
    grazes,
    zonesHit,
    keysHit,
    snapshots,
    events,
  } = params;

  const deathEv = [...events].reverse().find((e) => e.type === 'death') ?? null;
  const killerBallId = deathEv?.killerId;

  // PASS 1: Compute calibrated 8-ray lanes, 12-dir engine best vector, velocity, & threat intel
  const metrics: FrameMetrics[] = new Array(snapshots.length);
  const archStats = new Map<
    BallArchetype,
    { closeIds: Set<number>; closest: number; sumGap: number; count: number; killer: boolean }
  >();

  let tightestEscapePx: number | null = null;
  let peakThreats = 0;
  let peakLocalThreats = 0;
  let sumOpenLanes = 0;
  let cornerFrames = 0;
  let alignSum = 0;
  let alignCount = 0;

  for (let i = 0; i < snapshots.length; i++) {
    const snap = snapshots[i];
    const isLast = i === snapshots.length - 1;

    // Velocity estimation (forward window over ~0.18s for smooth real heading)
    let pvx = 0;
    let pvy = 0;
    if (i + 3 < snapshots.length) {
      const f = snapshots[i + 3];
      const dt = f.t - snap.t;
      if (dt > 0.02) {
        pvx = (f.px - snap.px) / dt;
        pvy = (f.py - snap.py) / dt;
      }
    } else if (i > 0) {
      const p = snapshots[i - 1];
      const dt = snap.t - p.t;
      if (dt > 0.02) {
        pvx = (snap.px - p.px) / dt;
        pvy = (snap.py - p.py) / dt;
      }
    }
    const pSpeed = Math.hypot(pvx, pvy);

    // Local & incoming threats + opposite-side pinch check
    let nearestDist = 999;
    let nearestBall: SnapshotBall | null = null;
    let localThreats = 0;
    let incomingThreats = 0;
    const closeVectors: [number, number][] = [];

    for (let bIdx = 0; bIdx < snap.balls.length; bIdx++) {
      const b = snap.balls[bIdx];
      const toPx = snap.px - b.x;
      const toPy = snap.py - b.y;
      const centerDist = Math.hypot(toPx, toPy);
      const gap = centerDist - (PLAYER_RADIUS + b.r);

      if (gap < nearestDist) {
        nearestDist = gap;
        nearestBall = b;
      }
      if (centerDist <= 155) {
        localThreats += 1;
        if (centerDist > 1 && gap <= 62) {
          closeVectors.push([-toPx / centerDist, -toPy / centerDist]);
        }
      }
      if (centerDist > 1 && centerDist <= 240) {
        const vx = b.vx ?? 0;
        const vy = b.vy ?? 0;
        const spd = Math.hypot(vx, vy);
        if (spd > 20) {
          const approach = (vx * toPx + vy * toPy) / (spd * centerDist);
          if (approach >= 0.7) incomingThreats += 1;
        }
      }

      // Accumulate Archetype Threat Intel
      if (gap <= 75) {
        let entry = archStats.get(b.arch);
        if (!entry) {
          entry = { closeIds: new Set<number>(), closest: 999, sumGap: 0, count: 0, killer: false };
          archStats.set(b.arch, entry);
        }
        const safeGap = Math.max(0, gap);
        if (safeGap < entry.closest) entry.closest = safeGap;
        entry.sumGap += safeGap;
        entry.count += 1;
        if (gap <= 32) entry.closeIds.add(b.id);
        if (killerBallId !== undefined && b.id === killerBallId) entry.killer = true;
      }
    }

    // Check if two threats sit roughly opposite the player (real sandwich pinch!)
    let oppositePinch = false;
    if (closeVectors.length >= 2) {
      for (let a = 0; a < closeVectors.length && !oppositePinch; a++) {
        for (let b = a + 1; b < closeVectors.length; b++) {
          const dot = closeVectors[a][0] * closeVectors[b][0] + closeVectors[a][1] * closeVectors[b][1];
          if (dot <= -0.65) {
            oppositePinch = true;
            break;
          }
        }
      }
    }

    const { openCount: openLanes } = computeEscapeLanes(snap, map);
    const engine = computeBestEscapeVector(snap, map);
    const wallDist = Math.min(snap.px, ARENA_WIDTH - snap.px, snap.py, ARENA_HEIGHT - snap.py);

    let engineAlign: number | null = null;
    if (pSpeed >= 100 && localThreats >= 1 && !isLast) {
      engineAlign = clamp((pvx * engine.ux + pvy * engine.uy) / pSpeed, -1, 1);
      if (openLanes <= 4 || nearestDist <= 68) {
        alignSum += (engineAlign + 1) * 0.5;
        alignCount += 1;
      }
    }

    let evalScore = -100;
    if (!isLast || snap.evalScore > -99) {
      const laneTerm = (openLanes - 4.2) * 14;
      const spaceTerm = clamp((nearestDist - 42) * 0.85, -48, 36);
      const crowdTerm = localThreats * 6 + incomingThreats * 7.5;
      const wallTerm = wallDist < 42 ? (42 - wallDist) * 0.36 : 0;
      const pinchTerm = oppositePinch ? 12 : 0;
      const warnTerm = snap.warnings.length > 0 ? 7 : 0;
      const keyUrgent = snap.keyChar && (snap.keyFrac ?? 1) < 0.35 ? 16 : 0;
      const zoneUrgent = snap.zone && (snap.zone.frac ?? 1) < 0.25 ? 14 : 0;
      evalScore = Math.round(
        clamp(
          laneTerm + spaceTerm + 14 - crowdTerm - wallTerm - pinchTerm - warnTerm - keyUrgent - zoneUrgent,
          -96,
          96,
        ),
      );
    }

    const cleanNearest = nearestDist === 999 ? 220 : Math.max(0, nearestDist);
    metrics[i] = {
      t: snap.t,
      nearestDist: cleanNearest,
      nearestBall,
      localThreats,
      incomingThreats,
      openLanes,
      wallDist,
      evalScore,
      engine,
      playerVx: pvx,
      playerVy: pvy,
      playerSpeed: pSpeed,
      engineAlign,
      oppositePinch,
    };

    snap.evalScore = evalScore;
    snap.winProb = evalToWinProb(evalScore);
    snap.openLanes = openLanes;
    snap.localThreats = localThreats;
    snap.nearestDist = cleanNearest;

    sumOpenLanes += openLanes;
    if (wallDist < 68) cornerFrames += 1;
    if (snap.activeThreats > peakThreats) peakThreats = snap.activeThreats;
    if (localThreats > peakLocalThreats) peakLocalThreats = localThreats;
    if (!isLast && cleanNearest > 0 && cleanNearest < 120) {
      if (tightestEscapePx === null || cleanNearest < tightestEscapePx) {
        tightestEscapePx = cleanNearest;
      }
    }
  }

  // Ensure killer arch is marked even if only caught on final frame
  if (killerBallId !== undefined && snapshots.length > 0) {
    const last = snapshots[snapshots.length - 1];
    const kb = last.balls.find((b) => b.id === killerBallId);
    if (kb) {
      const existing = archStats.get(kb.arch) ?? {
        closeIds: new Set<number>(),
        closest: 0,
        sumGap: 0,
        count: 1,
        killer: true,
      };
      existing.killer = true;
      existing.closest = 0;
      archStats.set(kb.arch, existing);
    }
  }

  const deathTime = score;
  const rawMoments: ReviewMoment[] = [];
  let nextId = 1;
  let wavesSurvived = 0;
  let campTriggers = 0;
  let totalKeyMs = 0;
  let keySamples = 0;
  let fastestKeyMs: number | null = null;
  let patientKeys = 0;
  let patientZones = 0;
  const waveStarts = events.filter((e) => e.type === 'wave_start');

  // Inspects the full active window while holding a key prompt or waiting out a target zone
  const measureWaitWindow = (
    startIdx: number,
    endIdx: number,
    zoneTarget?: { x: number; y: number; r: number },
  ) => {
    const safeStart = clamp(startIdx, 0, Math.max(0, snapshots.length - 1));
    const safeEnd = clamp(Math.max(safeStart, endIdx), 0, Math.max(0, snapshots.length - 1));
    let minGap = 999;
    let minLanes = 8;
    let peakLocal = 0;
    let peakDangerIdx = safeEnd;
    let peakDangerEval = 100;
    let sumEval = 0;
    let dangerFrames = 0;
    let count = 0;
    let minZoneThreatGap = 999;
    let zoneDangerFrames = 0;
    let zoneClearAtEnd = 999;

    for (let k = safeStart; k <= safeEnd; k++) {
      const m = metrics[k];
      const s = snapshots[k];
      count += 1;
      sumEval += m.evalScore;
      if (m.nearestDist < minGap) {
        minGap = m.nearestDist;
        peakDangerIdx = k;
        peakDangerEval = m.evalScore;
      } else if (m.evalScore < peakDangerEval && m.openLanes <= 3) {
        peakDangerEval = m.evalScore;
        peakDangerIdx = k;
      }
      if (m.openLanes < minLanes) minLanes = m.openLanes;
      if (m.localThreats > peakLocal) peakLocal = m.localThreats;
      if (m.nearestDist <= 42 || m.openLanes <= 3 || m.localThreats >= 3) {
        dangerFrames += 1;
      }

      if (zoneTarget) {
        let frameMinZoneGap = 999;
        let nearZoneBalls = 0;
        for (let bIdx = 0; bIdx < s.balls.length; bIdx++) {
          const b = s.balls[bIdx];
          const zGap = Math.hypot(b.x - zoneTarget.x, b.y - zoneTarget.y) - (zoneTarget.r + b.r);
          if (zGap < frameMinZoneGap) frameMinZoneGap = zGap;
          if (zGap <= 48) nearZoneBalls += 1;
        }
        if (frameMinZoneGap < minZoneThreatGap) minZoneThreatGap = frameMinZoneGap;
        if (frameMinZoneGap <= 28 || nearZoneBalls >= 2) zoneDangerFrames += 1;
        if (k === safeEnd) zoneClearAtEnd = frameMinZoneGap;
      }
    }

    const avgEval = count > 0 ? sumEval / count : 0;
    const dangerFrac = count > 0 ? dangerFrames / count : 0;
    const zoneDangerFrac = count > 0 ? zoneDangerFrames / count : 0;
    const endM = metrics[safeEnd];
    const waitedSec = snapshots[safeEnd].t - snapshots[safeStart].t;
    const hadDanger = minGap <= 40 || minLanes <= 3 || peakLocal >= 3 || dangerFrac >= 0.28;
    const zoneWasGuarded =
      zoneTarget !== undefined && (minZoneThreatGap <= 26 || zoneDangerFrac >= 0.25);
    const calmedAtAction =
      endM.nearestDist >= minGap + 14 ||
      endM.openLanes >= minLanes + 2 ||
      endM.evalScore >= peakDangerEval + 16;
    const zoneClearedAtGrab =
      zoneTarget !== undefined &&
      zoneWasGuarded &&
      zoneClearAtEnd >= Math.max(22, minZoneThreatGap + 18);

    return {
      startIdx: safeStart,
      holdStartTime: snapshots[safeStart].t,
      waitedSec,
      minGap: minGap === 999 ? 220 : minGap,
      minLanes,
      peakLocal,
      peakDangerIdx,
      peakDangerEval,
      avgEval,
      dangerFrac,
      hadDanger,
      zoneWasGuarded,
      minZoneThreatGap: minZoneThreatGap === 999 ? 220 : minZoneThreatGap,
      zoneClearAtEnd: zoneClearAtEnd === 999 ? 220 : zoneClearAtEnd,
      zoneClearedAtGrab,
      calmedAtAction,
      stillInDanger: endM.nearestDist <= 28 || endM.openLanes <= 2,
      focusThreat: metrics[peakDangerIdx]?.nearestBall ?? endM.nearestBall,
    };
  };

  // Track recent graze timestamps & cross-hand combos
  const recentGrazeTimes: { t: number; ballId?: number }[] = [];
  let lastKeyEv: { t: number; label: string; reactionMs: number } | null = null;
  let lastMarkEv: { t: number; name: string } | null = null;
  let cleanKeyStreak = 0;
  let cleanMarkStreak = 0;
  let lastComboT = -10;
  let lastKeyStreakT = -10;
  let lastMarkStreakT = -10;
  let lastGrazeStreakT = -10;

  // PASS 2A: Event-driven detections (true closest point of approach!)
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const baseIdx = clamp(ev.snapshotIndex, 0, Math.max(0, snapshots.length - 1));
    const surviving = deathTime - ev.t >= 0.5;

    if (ev.type === 'graze') {
      const winStart = findSnapshotAtOrBefore(snapshots, Math.max(0, ev.t - 0.14));
      const winEnd = findSnapshotAtOrBefore(snapshots, Math.min(deathTime - 0.08, ev.t + 0.44));
      let bestIdx = baseIdx;
      let bestGap = metrics[baseIdx]?.nearestDist ?? ev.value ?? 18;
      for (let k = winStart; k <= winEnd; k++) {
        if (metrics[k].nearestDist < bestGap) {
          bestGap = metrics[k].nearestDist;
          bestIdx = k;
        }
      }
      const bestM = metrics[bestIdx];
      const beforeIdx = findSnapshotAtOrBefore(snapshots, Math.max(0, snapshots[bestIdx].t - 0.35));
      const evalBefore = metrics[beforeIdx]?.evalScore ?? 0;
      const evalAfter = metrics[Math.min(snapshots.length - 1, bestIdx + 6)]?.evalScore ?? bestM.evalScore;
      const clearance = Math.max(1, Math.round(bestGap));
      const streak = ev.extra ?? 1;
      const threat = bestM.nearestBall;
      const threatName = threat ? ARCH_NAMES[threat.arch] : 'Orb';

      const prevWindowGrazes = recentGrazeTimes.filter((g) => Math.abs(snapshots[bestIdx].t - g.t) <= 0.85);
      const distinctPrevIds = new Set(prevWindowGrazes.map((g) => g.ballId).filter((x) => x !== undefined));
      if (threat?.id !== undefined) distinctPrevIds.add(threat.id);
      recentGrazeTimes.push({ t: snapshots[bestIdx].t, ballId: threat?.id });

      if (
        surviving &&
        ((distinctPrevIds.size >= 4 &&
          clearance <= 3 &&
          bestM.openLanes <= 1 &&
          bestM.localThreats >= 4) ||
          (clearance <= 1 &&
            bestM.oppositePinch &&
            bestM.openLanes === 0 &&
            bestM.localThreats >= 4))
      ) {
        rawMoments.push({
          id: nextId++,
          t: snapshots[bestIdx].t,
          grade: 'quadrilliant',
          action: 'graze',
          title: distinctPrevIds.size >= 3 ? 'Ghost Thread' : 'Pixel Split',
          detail:
            distinctPrevIds.size >= 3
              ? `Skimmed ${distinctPrevIds.size} different threats in under 0.85s (down to ${clearance}px) without clipping once.`
              : `Threaded a ${clearance}px hairline ${bestM.oppositePinch ? 'between opposite threats' : `with ${bestM.openLanes} lane${bestM.openLanes === 1 ? '' : 's'} left`}.`,
          metric: `${clearance}px gap`,
          evalBefore,
          evalAfter: Math.max(evalAfter, evalBefore + 30),
          snapshotIndex: bestIdx,
          focusBallId: threat?.id,
          openLanes: bestM.openLanes,
          showLanes: true,
        });
      } else if (surviving && prevWindowGrazes.length >= 2) {
        rawMoments.push({
          id: nextId++,
          t: snapshots[bestIdx].t,
          grade: 'best',
          action: 'graze',
          title: 'Multi-Threat Thread',
          detail: `Skimmed ${prevWindowGrazes.length + 1} threats within 0.85s (${clearance}px closest) while keeping ${bestM.openLanes} lanes.`,
          metric: `${clearance}px gap`,
          evalBefore,
          evalAfter: Math.max(evalAfter, evalBefore + 22),
          snapshotIndex: bestIdx,
          focusBallId: threat?.id,
          openLanes: bestM.openLanes,
        });
      } else if (
        surviving &&
        ((clearance <= 4 && (bestM.openLanes <= 3 || bestM.localThreats >= 3)) || streak >= 6)
      ) {
        rawMoments.push({
          id: nextId++,
          t: snapshots[bestIdx].t,
          grade: 'best',
          action: 'graze',
          title: streak >= 6 ? `Peak Chain ×${streak}` : `Hairline vs ${threatName}`,
          detail: `Cleared ${threatName} by just ${clearance}px with ${bestM.openLanes} open lane${bestM.openLanes === 1 ? '' : 's'}.`,
          metric: `${clearance}px gap`,
          evalBefore,
          evalAfter: Math.max(evalAfter, evalBefore + 22),
          snapshotIndex: bestIdx,
          focusBallId: threat?.id,
          openLanes: bestM.openLanes,
        });
      } else if (surviving && streak >= 5 && ev.t - lastGrazeStreakT >= 6.0) {
        lastGrazeStreakT = ev.t;
        rawMoments.push({
          id: nextId++,
          t: snapshots[bestIdx].t,
          grade: 'great',
          action: 'streak',
          title: `Graze Furnace ×${streak}`,
          detail: `Chained ${streak} consecutive close shaves without losing tempo.`,
          metric: `×${streak} streak`,
          evalBefore,
          evalAfter: Math.max(evalAfter, evalBefore + 14),
          snapshotIndex: bestIdx,
          focusBallId: threat?.id,
          openLanes: bestM.openLanes,
        });
      } else if (surviving && bestM.oppositePinch && clearance <= 18) {
        rawMoments.push({
          id: nextId++,
          t: snapshots[bestIdx].t,
          grade: clearance <= 10 ? 'great' : 'sharp',
          action: 'graze',
          title: 'Tunnel Squeeze',
          detail: `Slipped clean through an opposite-side pinch (${clearance}px closest gap).`,
          metric: `${clearance}px gap`,
          evalBefore,
          evalAfter: Math.max(evalAfter, evalBefore + 14),
          snapshotIndex: bestIdx,
          focusBallId: threat?.id,
          openLanes: bestM.openLanes,
          showLanes: true,
        });
      } else if (surviving && bestM.wallDist <= 38 && clearance <= 16) {
        rawMoments.push({
          id: nextId++,
          t: snapshots[bestIdx].t,
          grade: clearance <= 7 && bestM.localThreats >= 2 ? 'great' : clearance <= 11 ? 'sharp' : 'solid',
          action: 'graze',
          title: 'Split-Wall Slip',
          detail: `Threaded between ${threatName} (${clearance}px) and the arena wall (${Math.round(bestM.wallDist)}px).`,
          metric: `${clearance}px gap`,
          evalBefore,
          evalAfter: Math.max(evalAfter, evalBefore + 12),
          snapshotIndex: bestIdx,
          focusBallId: threat?.id,
          openLanes: bestM.openLanes,
        });
      } else if (surviving && (clearance <= 12 || streak >= 3)) {
        const isGreatGraze =
          (clearance <= 7 && bestM.localThreats >= 2) ||
          (clearance <= 10 && bestM.localThreats >= 3) ||
          streak >= 4;
        const isTightGraze =
          clearance <= 9 || bestM.localThreats >= 3 || bestM.openLanes <= 4 || streak >= 3;
        rawMoments.push({
          id: nextId++,
          t: snapshots[bestIdx].t,
          grade: isGreatGraze ? 'great' : isTightGraze ? 'sharp' : 'solid',
          action: 'graze',
          title: streak >= 3 ? `Sharp Chain ×${streak}` : `Shaved ${threatName}`,
          detail: `Threaded ${clearance}px past ${threatName} with ${bestM.localThreats} nearby threat${bestM.localThreats === 1 ? '' : 's'}.`,
          metric: `${clearance}px gap`,
          evalBefore,
          evalAfter: Math.max(evalAfter, evalBefore + 12),
          snapshotIndex: bestIdx,
          focusBallId: threat?.id,
          openLanes: bestM.openLanes,
        });
      } else if (
        surviving &&
        threat &&
        clearance <= 19 &&
        (threat.arch === 'sniper' || threat.arch === 'charger' || threat.arch === 'bouncer' || threat.arch === 'orbiter')
      ) {
        rawMoments.push({
          id: nextId++,
          t: snapshots[bestIdx].t,
          grade: clearance <= 9 && bestM.localThreats >= 2 ? 'sharp' : 'solid',
          action: 'graze',
          title:
            threat.arch === 'sniper'
              ? 'Dodged Sniper'
              : threat.arch === 'charger'
                ? 'Sidestepped Charger'
                : `Cleared ${threatName}`,
          detail: `Read the ${threatName.toLowerCase()} cleanly with ${clearance}px margin.`,
          metric: `${clearance}px gap`,
          evalBefore,
          evalAfter,
          snapshotIndex: bestIdx,
          focusBallId: threat.id,
          openLanes: bestM.openLanes,
        });
      }
    } else if (ev.type === 'zone_hit' || ev.type === 'blue_hit') {
      const timeLeft = ev.value ?? 1;
      const fracLeft = clamp(ev.extra ?? 0.5, 0, 1);
      const isBlue = ev.type === 'blue_hit';
      const targetName = isBlue ? 'Blue Orb' : 'Target Zone';
      const actionKind: MomentActionKind = isBlue ? 'blue' : 'zone';
      const fm = metrics[baseIdx];
      const beforeIdx = findSnapshotAtOrBefore(snapshots, Math.max(0, ev.t - 0.4));
      const evalBefore = metrics[beforeIdx]?.evalScore ?? 0;

      // Locate when this exact zone/orb appeared in snapshots so we can judge waiting vs rushing
      const refZone =
        snapshots[baseIdx]?.zone ?? (baseIdx > 0 ? snapshots[baseIdx - 1]?.zone : null);
      let zoneSpawnIdx = Math.max(0, baseIdx - 12);
      if (refZone) {
        zoneSpawnIdx = baseIdx;
        for (let k = baseIdx; k >= 0; k--) {
          const z = snapshots[k].zone;
          if (
            z &&
            z.kind === refZone.kind &&
            Math.abs(z.x - refZone.x) <= 2.5 &&
            Math.abs(z.y - refZone.y) <= 2.5
          ) {
            zoneSpawnIdx = k;
          } else if (k < baseIdx) {
            break;
          }
        }
      }
      const wait = measureWaitWindow(
        zoneSpawnIdx,
        baseIdx,
        refZone ? { x: refZone.x, y: refZone.y, r: refZone.r } : undefined,
      );
      const waitedPatiently =
        wait.waitedSec >= 0.72 && (wait.hadDanger || wait.zoneWasGuarded) && fracLeft >= 0.03;

      // Cross-hand dual-task sync check (mark + key within 0.65s under pressure)
      if (
        surviving &&
        lastKeyEv &&
        ev.t - lastKeyEv.t <= 0.65 &&
        ev.t - lastComboT >= 4.0 &&
        (fm.localThreats >= 2 || fm.nearestDist <= 44)
      ) {
        lastComboT = ev.t;
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: fm.nearestDist <= 18 ? 'best' : 'great',
          action: 'combo',
          title: `Dual-Task Sync (${lastKeyEv.label}+Mark)`,
          detail: `Hit ${lastKeyEv.label} and claimed the ${targetName.toLowerCase()} within ${(ev.t - lastKeyEv.t).toFixed(2)}s under live traffic.`,
          metric: `${(ev.t - lastKeyEv.t).toFixed(2)}s sync`,
          evalBefore,
          evalAfter: Math.max(fm.evalScore, evalBefore + 18),
          snapshotIndex: baseIdx,
          focusBallId: fm.nearestBall?.id,
          openLanes: fm.openLanes,
        });
      }
      if (fracLeft > 0.24 || wait.hadDanger || wait.zoneWasGuarded) {
        cleanMarkStreak += 1;
        if (surviving && cleanMarkStreak >= 3 && ev.t - lastMarkStreakT >= 7.0) {
          lastMarkStreakT = ev.t;
          rawMoments.push({
            id: nextId++,
            t: ev.t,
            grade: 'solid',
            action: 'streak',
            title: `Mark Rhythm ×${cleanMarkStreak}`,
            detail: `Claimed ${cleanMarkStreak} consecutive marks cleanly with solid lane awareness.`,
            metric: `×${cleanMarkStreak} run`,
            evalBefore,
            evalAfter: fm.evalScore,
            snapshotIndex: baseIdx,
            openLanes: fm.openLanes,
          });
        }
      } else {
        cleanMarkStreak = 0;
      }
      lastMarkEv = { t: ev.t, name: targetName };

      if (
        surviving &&
        ev.t < deathTime - 0.6 &&
        fm.openLanes === 0 &&
        fm.nearestDist <= 2 &&
        fm.localThreats >= 4
      ) {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'quadrilliant',
          action: actionKind,
          title: `Dead-Zone Steal (${targetName})`,
          detail: `Snatched the ${targetName.toLowerCase()} with 0 open lanes and ${Math.max(1, Math.round(fm.nearestDist))}px clearance — and walked out alive.`,
          metric: `0L · ${Math.max(1, Math.round(fm.nearestDist))}px`,
          evalBefore,
          evalAfter: Math.max(fm.evalScore, evalBefore + 32),
          snapshotIndex: baseIdx,
          focusBallId: fm.nearestBall?.id,
          openLanes: 0,
          showLanes: true,
        });
      } else if (surviving && fm.nearestDist <= 12 && fm.openLanes <= 2) {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'best',
          action: actionKind,
          title: `Peak ${targetName}`,
          detail: `Snatched the ${targetName.toLowerCase()} inside a collapsing pocket (${Math.round(fm.nearestDist)}px gap).`,
          metric: `${Math.round(fm.nearestDist)}px gap`,
          evalBefore,
          evalAfter: Math.max(fm.evalScore, evalBefore + 20),
          snapshotIndex: baseIdx,
          focusBallId: fm.nearestBall?.id,
          openLanes: fm.openLanes,
        });
      } else if (
        surviving &&
        waitedPatiently &&
        fracLeft <= 0.48 &&
        (wait.minZoneThreatGap <= 16 || wait.minGap <= 16 || wait.minLanes <= 2) &&
        (wait.zoneClearedAtGrab || wait.calmedAtAction)
      ) {
        patientZones += 1;
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'best',
          action: actionKind,
          title: `Zero-Panic ${targetName}`,
          detail: wait.zoneClearedAtGrab
            ? `Held off ${wait.waitedSec.toFixed(1)}s while the ${targetName.toLowerCase()} swarmed (${Math.round(Math.max(1, wait.minZoneThreatGap))}px), then claimed it clean with ${timeLeft.toFixed(2)}s left.`
            : `Waited ${wait.waitedSec.toFixed(1)}s through brutal pressure (${Math.round(Math.max(1, wait.minGap))}px), stayed alive first, and grabbed it with ${timeLeft.toFixed(2)}s left.`,
          metric: `Held ${wait.waitedSec.toFixed(1)}s`,
          evalBefore: Math.min(evalBefore, wait.peakDangerEval),
          evalAfter: Math.max(fm.evalScore, Math.min(evalBefore, wait.peakDangerEval) + 24),
          snapshotIndex: baseIdx,
          focusBallId: wait.focusThreat?.id,
          openLanes: fm.openLanes,
          holdStartTime: wait.holdStartTime,
        });
      } else if (
        surviving &&
        waitedPatiently &&
        (wait.zoneClearedAtGrab || wait.calmedAtAction)
      ) {
        patientZones += 1;
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'great',
          action: actionKind,
          title: wait.zoneClearedAtGrab ? `Timed Entry (${targetName})` : `Waited Out ${targetName}`,
          detail: wait.zoneClearedAtGrab
            ? `Let traffic clear off the ${targetName.toLowerCase()} for ${wait.waitedSec.toFixed(1)}s instead of diving in, then grabbed it cleanly.`
            : `Prioritized dodging for ${wait.waitedSec.toFixed(1)}s before routing into the ${targetName.toLowerCase()} once lanes opened (${timeLeft.toFixed(2)}s left).`,
          metric: `Held ${wait.waitedSec.toFixed(1)}s`,
          evalBefore: Math.min(evalBefore, wait.peakDangerEval),
          evalAfter: Math.max(fm.evalScore, Math.min(evalBefore, wait.peakDangerEval) + 18),
          snapshotIndex: baseIdx,
          focusBallId: wait.focusThreat?.id,
          openLanes: fm.openLanes,
          holdStartTime: wait.holdStartTime,
        });
      } else if (surviving && fm.nearestDist <= 38 && fm.localThreats >= 2) {
        const needleGrade: MoveGrade =
          fm.nearestDist <= 22 && fm.localThreats >= 2 ? 'great' : 'sharp';
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: needleGrade,
          action: actionKind,
          title: needleGrade === 'great' ? `Clutch ${targetName}` : `Needle ${targetName}`,
          detail: `Claimed the ${targetName.toLowerCase()} right past ${fm.localThreats} closing threats.`,
          metric: `${Math.round(fm.nearestDist)}px near`,
          evalBefore,
          evalAfter: Math.max(fm.evalScore, evalBefore + 14),
          snapshotIndex: baseIdx,
          focusBallId: fm.nearestBall?.id,
          openLanes: fm.openLanes,
        });
      } else if (
        surviving &&
        waitedPatiently &&
        fracLeft <= 0.48
      ) {
        patientZones += 1;
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'optimal',
          action: actionKind,
          title: `Patient ${targetName}`,
          detail: `Stayed focused on active threats instead of rushing early — claimed with ${timeLeft.toFixed(2)}s to spare.`,
          metric: `Held ${wait.waitedSec.toFixed(1)}s`,
          evalBefore,
          evalAfter: fm.evalScore,
          snapshotIndex: baseIdx,
          focusBallId: wait.focusThreat?.id,
          openLanes: fm.openLanes,
          holdStartTime: wait.holdStartTime,
        });
      } else if (fracLeft <= 0.24 && !wait.hadDanger && !wait.zoneWasGuarded) {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'slip',
          action: actionKind,
          title: `Late ${targetName}`,
          detail: `Waited in open space and cut the timer close on ${targetName.toLowerCase()} (${timeLeft.toFixed(2)}s left).`,
          metric: `${timeLeft.toFixed(2)}s left`,
          evalBefore,
          evalAfter: fm.evalScore,
          snapshotIndex: baseIdx,
          openLanes: fm.openLanes,
          holdStartTime: wait.holdStartTime,
        });
      } else if (
        surviving &&
        fracLeft >= 0.62 &&
        fm.openLanes <= 2 &&
        fm.nearestDist <= 28 &&
        !wait.zoneWasGuarded
      ) {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'slip',
          action: actionKind,
          title: `Rushed ${targetName}`,
          detail: `Dove straight into ${fm.openLanes} lane${fm.openLanes === 1 ? '' : 's'} with ${timeLeft.toFixed(1)}s still left on the clock.`,
          metric: `${timeLeft.toFixed(1)}s spare`,
          evalBefore,
          evalAfter: fm.evalScore,
          snapshotIndex: baseIdx,
          focusBallId: fm.nearestBall?.id,
          openLanes: fm.openLanes,
          showLanes: true,
        });
      } else if (fracLeft >= 0.56) {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'optimal',
          action: actionKind,
          title: `Early ${targetName}`,
          detail: `Routed safely to the ${targetName.toLowerCase()} with ${timeLeft.toFixed(1)}s left.`,
          metric: `${timeLeft.toFixed(2)}s left`,
          evalBefore,
          evalAfter: fm.evalScore,
          snapshotIndex: baseIdx,
          openLanes: fm.openLanes,
        });
      } else if (surviving) {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'solid',
          action: actionKind,
          title: `Clean ${targetName}`,
          detail: `Claimed the ${targetName.toLowerCase()} on tempo with ${timeLeft.toFixed(2)}s left and ${fm.openLanes} open lane${fm.openLanes === 1 ? '' : 's'}.`,
          metric: `${timeLeft.toFixed(2)}s left`,
          evalBefore,
          evalAfter: fm.evalScore,
          snapshotIndex: baseIdx,
          openLanes: fm.openLanes,
        });
      }
    } else if (ev.type === 'key_hit') {
      const reactionSec = ev.value ?? 0.6;
      const reactionMs = Math.round(reactionSec * 1000);
      const fracLeft = clamp(ev.extra ?? 0.5, 0, 1);
      totalKeyMs += reactionMs;
      keySamples += 1;
      if (fastestKeyMs === null || reactionMs < fastestKeyMs) fastestKeyMs = reactionMs;

      const fm = metrics[baseIdx];
      const beforeIdx = findSnapshotAtOrBefore(snapshots, Math.max(0, ev.t - 0.35));
      const evalBefore = metrics[beforeIdx]?.evalScore ?? 0;
      const keyLabel = ev.label ?? 'Key';

      // Trace the full active prompt window so holding a key during danger is credited properly
      const targetLower = keyLabel.toLowerCase();
      let promptStartIdx = findSnapshotAtOrBefore(snapshots, Math.max(0, ev.t - reactionSec));
      for (let k = baseIdx; k >= promptStartIdx; k--) {
        const kc = snapshots[k].keyChar?.toLowerCase();
        if (kc && kc !== targetLower && k < baseIdx) {
          promptStartIdx = Math.min(baseIdx, k + 1);
          break;
        }
      }
      const wait = measureWaitWindow(promptStartIdx, baseIdx);
      const heldThroughDanger =
        surviving && wait.hadDanger && reactionMs >= 460 && fracLeft >= 0.04;

      // Cross-hand dual-task sync check (key + mark within 0.65s under pressure)
      if (
        surviving &&
        lastMarkEv &&
        ev.t - lastMarkEv.t <= 0.65 &&
        ev.t - lastComboT >= 4.0 &&
        (fm.localThreats >= 2 || fm.nearestDist <= 44)
      ) {
        lastComboT = ev.t;
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: fm.nearestDist <= 18 ? 'best' : 'great',
          action: 'combo',
          title: `Dual-Task Sync (Mark+${keyLabel})`,
          detail: `Claimed ${lastMarkEv.name.toLowerCase()} and tapped ${keyLabel} within ${(ev.t - lastMarkEv.t).toFixed(2)}s through active threats.`,
          metric: `${(ev.t - lastMarkEv.t).toFixed(2)}s sync`,
          evalBefore,
          evalAfter: Math.max(fm.evalScore, evalBefore + 18),
          snapshotIndex: baseIdx,
          focusBallId: fm.nearestBall?.id,
          openLanes: fm.openLanes,
        });
      }
      if (reactionMs <= 620 || heldThroughDanger) {
        cleanKeyStreak += 1;
        if (surviving && cleanKeyStreak >= 3 && ev.t - lastKeyStreakT >= 7.0) {
          lastKeyStreakT = ev.t;
          rawMoments.push({
            id: nextId++,
            t: ev.t,
            grade: reactionMs <= 420 ? 'sharp' : 'optimal',
            action: 'streak',
            title: `Key Tempo ×${cleanKeyStreak}`,
            detail: `Nailed ${cleanKeyStreak} consecutive crisp or composed keys with zero hesitation.`,
            metric: `×${cleanKeyStreak} keys`,
            evalBefore,
            evalAfter: fm.evalScore,
            snapshotIndex: baseIdx,
            openLanes: fm.openLanes,
          });
        }
      } else {
        cleanKeyStreak = 0;
      }
      lastKeyEv = { t: ev.t, label: keyLabel, reactionMs };

      if (
        surviving &&
        ((reactionMs <= 165 &&
          fm.nearestDist <= 3 &&
          fm.openLanes <= 1 &&
          fm.localThreats >= 4) ||
          (heldThroughDanger &&
            reactionMs >= 950 &&
            wait.minGap <= 2 &&
            wait.minLanes === 0 &&
            wait.peakLocal >= 4))
      ) {
        if (heldThroughDanger) patientKeys += 1;
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'quadrilliant',
          action: 'key',
          title: heldThroughDanger ? `Quadrilliant Hold (${keyLabel})` : `Quadrilliant Tap (${keyLabel})`,
          detail: heldThroughDanger
            ? `Refused to panic during a ${Math.max(1, Math.round(wait.minGap))}px / ${wait.minLanes}-lane squeeze for ${(reactionMs / 1000).toFixed(2)}s, then tapped ${keyLabel} clean.`
            : `Snapped ${keyLabel} in ${reactionMs}ms mid-graze (${Math.max(1, Math.round(fm.nearestDist))}px from impact).`,
          metric: heldThroughDanger ? `Held ${(reactionMs / 1000).toFixed(2)}s` : `${reactionMs}ms`,
          evalBefore: heldThroughDanger ? Math.min(evalBefore, wait.peakDangerEval) : evalBefore,
          evalAfter: Math.max(fm.evalScore, evalBefore + 28),
          snapshotIndex: baseIdx,
          focusBallId: heldThroughDanger ? wait.focusThreat?.id : fm.nearestBall?.id,
          openLanes: fm.openLanes,
          holdStartTime: heldThroughDanger ? wait.holdStartTime : undefined,
        });
      } else if (surviving && reactionMs <= 260 && fm.nearestDist <= 28) {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'best',
          action: 'key',
          title: `Reflex Lock (${keyLabel})`,
          detail: `Cleared ${keyLabel} in ${reactionMs}ms with an orb ${Math.round(fm.nearestDist)}px away.`,
          metric: `${reactionMs}ms`,
          evalBefore,
          evalAfter: Math.max(fm.evalScore, evalBefore + 18),
          snapshotIndex: baseIdx,
          focusBallId: fm.nearestBall?.id,
          openLanes: fm.openLanes,
        });
      } else if (
        heldThroughDanger &&
        (wait.minGap <= 18 || wait.minLanes <= 2) &&
        (wait.calmedAtAction || reactionMs >= 620)
      ) {
        patientKeys += 1;
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'best',
          action: 'key',
          title: `Ice-Cold Key (${keyLabel})`,
          detail: `Held ${keyLabel} for ${(reactionMs / 1000).toFixed(2)}s through a ${Math.round(Math.max(1, wait.minGap))}px squeeze — dodged first, tapped cleanly after.`,
          metric: `Held ${(reactionMs / 1000).toFixed(2)}s`,
          evalBefore: Math.min(evalBefore, wait.peakDangerEval),
          evalAfter: Math.max(fm.evalScore, Math.min(evalBefore, wait.peakDangerEval) + 24),
          snapshotIndex: baseIdx,
          focusBallId: wait.focusThreat?.id,
          openLanes: fm.openLanes,
          holdStartTime: wait.holdStartTime,
        });
      } else if (
        heldThroughDanger &&
        reactionMs >= 520 &&
        wait.calmedAtAction
      ) {
        patientKeys += 1;
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'great',
          action: 'key',
          title: `Patient Key (${keyLabel})`,
          detail: `Deliberately held ${keyLabel} (${reactionMs}ms) to focus on dodging first, then pressed as lanes opened up.`,
          metric: `Held ${(reactionMs / 1000).toFixed(2)}s`,
          evalBefore: Math.min(evalBefore, wait.peakDangerEval),
          evalAfter: Math.max(fm.evalScore, Math.min(evalBefore, wait.peakDangerEval) + 18),
          snapshotIndex: baseIdx,
          focusBallId: wait.focusThreat?.id,
          openLanes: fm.openLanes,
          holdStartTime: wait.holdStartTime,
        });
      } else if (surviving && reactionMs <= 460 && (fm.nearestDist <= 38 || fm.localThreats >= 3)) {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'sharp',
          action: 'key',
          title: `Split-Hand (${keyLabel})`,
          detail: `Hit ${keyLabel} in ${reactionMs}ms while weaving through active traffic.`,
          metric: `${reactionMs}ms`,
          evalBefore,
          evalAfter: fm.evalScore,
          snapshotIndex: baseIdx,
          focusBallId: fm.nearestBall?.id,
          openLanes: fm.openLanes,
        });
      } else if (heldThroughDanger && reactionMs >= 520) {
        patientKeys += 1;
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'optimal',
          action: 'key',
          title: `Composed Key (${keyLabel})`,
          detail: `Didn't rush ${keyLabel} under pressure — kept eyes on the cursor (${Math.round(Math.max(1, wait.minGap))}px close) and tapped cleanly at ${reactionMs}ms.`,
          metric: `Held ${(reactionMs / 1000).toFixed(2)}s`,
          evalBefore,
          evalAfter: fm.evalScore,
          snapshotIndex: baseIdx,
          focusBallId: wait.focusThreat?.id,
          openLanes: fm.openLanes,
          holdStartTime: wait.holdStartTime,
        });
      } else if (reactionMs <= 340) {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'sharp',
          action: 'key',
          title: `Snap Key (${keyLabel})`,
          detail: `Blistering ${reactionMs}ms left-hand split reaction.`,
          metric: `${reactionMs}ms`,
          evalBefore,
          evalAfter: fm.evalScore,
          snapshotIndex: baseIdx,
          openLanes: fm.openLanes,
        });
      } else if ((fracLeft <= 0.24 || reactionMs >= 1100) && !wait.hadDanger) {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'slip',
          action: 'key',
          title: `Slow Key (${keyLabel})`,
          detail: `Open lanes were calm, yet waited ${reactionMs}ms before hitting ${keyLabel}.`,
          metric: `${reactionMs}ms`,
          evalBefore,
          evalAfter: fm.evalScore,
          snapshotIndex: baseIdx,
          openLanes: fm.openLanes,
          holdStartTime: wait.holdStartTime,
        });
      } else if (surviving && reactionMs <= 950) {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'solid',
          action: 'key',
          title: `Clean Key (${keyLabel})`,
          detail: `Steady ${reactionMs}ms key read under tempo.`,
          metric: `${reactionMs}ms`,
          evalBefore,
          evalAfter: fm.evalScore,
          snapshotIndex: baseIdx,
          openLanes: fm.openLanes,
        });
      }
    } else if (ev.type === 'anti_camp') {
      campTriggers += 1;
      const fm = metrics[baseIdx];
      rawMoments.push({
        id: nextId++,
        t: ev.t,
        grade: 'slip',
        action: 'camp',
        title: ev.nearWall ? 'Corner Trap Spawn' : 'Parked Too Long',
        detail: ev.nearWall
          ? `Edge camping triggered 2 Seekers. Best break was ${fm.engine.label} (${fm.engine.futureClearPx}px).`
          : `Staying stationary provoked 2 Seekers. Best break was ${fm.engine.label}.`,
        metric: '2 Seekers',
        evalBefore: fm.evalScore,
        evalAfter: Math.max(-96, fm.evalScore - 22),
        snapshotIndex: baseIdx,
        openLanes: fm.openLanes,
        showLanes: true,
        showEngineLine: true,
      });
    } else if (ev.type === 'wave_survived') {
      wavesSurvived += 1;
      const startEv = [...waveStarts].reverse().find((w) => w.t <= ev.t && ev.t - w.t <= 4.5);
      const startIdx = startEv ? findSnapshotAtOrBefore(snapshots, startEv.t) : Math.max(0, baseIdx - 25);
      let minWaveGap = 999;
      let minWaveLanes = 8;
      let peakWaveLocal = 0;
      for (let k = startIdx; k <= baseIdx; k++) {
        if (metrics[k].nearestDist < minWaveGap) minWaveGap = metrics[k].nearestDist;
        if (metrics[k].openLanes < minWaveLanes) minWaveLanes = metrics[k].openLanes;
        if (metrics[k].localThreats > peakWaveLocal) peakWaveLocal = metrics[k].localThreats;
      }
      const fm = metrics[baseIdx];
      if (minWaveGap <= 1 && minWaveLanes === 0 && peakWaveLocal >= 5 && surviving) {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'quadrilliant',
          action: 'wave',
          title: `Unbreakable Hold (${ev.label ?? 'Wave'})`,
          detail: `Cleared the entire ${ev.label ?? 'wave'} curtain down to ${Math.max(1, Math.round(minWaveGap))}px with 0 lanes and ${peakWaveLocal} nearby threats.`,
          metric: `${Math.max(1, Math.round(minWaveGap))}px min`,
          evalBefore: metrics[startIdx]?.evalScore ?? 0,
          evalAfter: Math.max(fm.evalScore, 30),
          snapshotIndex: baseIdx,
          openLanes: fm.openLanes,
        });
      } else if (minWaveGap <= 4 && minWaveLanes <= 2 && surviving) {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'best',
          action: 'wave',
          title: `Clutch Wave Hold (${ev.label ?? 'Wave'})`,
          detail: `Survived the ${ev.label ?? 'wave'} curtain down to ${Math.max(1, Math.round(minWaveGap))}px with ${minWaveLanes} lane${minWaveLanes === 1 ? '' : 's'} at peak.`,
          metric: `${Math.max(1, Math.round(minWaveGap))}px min`,
          evalBefore: metrics[startIdx]?.evalScore ?? 0,
          evalAfter: Math.max(fm.evalScore, 22),
          snapshotIndex: baseIdx,
          openLanes: fm.openLanes,
        });
      } else if (minWaveGap <= 10 && surviving) {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'great',
          action: 'wave',
          title: `Threaded ${ev.label ?? 'Wave'}`,
          detail: `Slipped past the ${ev.label ?? 'wave'} curtain with ${Math.round(minWaveGap)}px to spare.`,
          metric: `${Math.round(minWaveGap)}px min`,
          evalBefore: metrics[startIdx]?.evalScore ?? 0,
          evalAfter: fm.evalScore,
          snapshotIndex: baseIdx,
          openLanes: fm.openLanes,
        });
      } else {
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: 'solid',
          action: 'wave',
          title: `Cleared ${ev.label ?? 'Wave'}`,
          detail: `Found the gap early and maintained ${minWaveLanes}+ open lanes.`,
          metric: `${minWaveLanes} lanes`,
          evalBefore: metrics[startIdx]?.evalScore ?? 0,
          evalAfter: fm.evalScore,
          snapshotIndex: baseIdx,
          openLanes: fm.openLanes,
        });
      }
    } else if (ev.type === 'death') {
      const lower = failLabel.toLowerCase();
      const inputFail =
        lower.includes('wrong key') ||
        lower.includes('missed key') ||
        lower.includes('missed ') ||
        lower.includes('timed out');

      let minPreLanes = 8;
      let maxPreLanes = 0;
      let avgPreLanes = 0;
      let maxPreDist = 0;
      let maxPreLocal = 0;
      let samples = 0;
      let bestPreEngine: EngineBestVector | null = null;
      let turnPointTime: number | undefined;

      for (let k = snapshots.length - 1; k >= 0; k--) {
        const s = snapshots[k];
        if (s.t > ev.t - 0.08) continue;
        if (turnPointTime === undefined && s.t <= ev.t - 0.9 && metrics[k].openLanes >= 4) {
          turnPointTime = s.t;
        }
        if (s.t >= ev.t - 0.72) {
          const m = metrics[k];
          if (m.openLanes < minPreLanes) minPreLanes = m.openLanes;
          if (m.openLanes > maxPreLanes) maxPreLanes = m.openLanes;
          avgPreLanes += m.openLanes;
          if (m.nearestDist > maxPreDist) maxPreDist = m.nearestDist;
          if (m.localThreats > maxPreLocal) maxPreLocal = m.localThreats;
          if (!bestPreEngine || m.engine.futureClearPx > bestPreEngine.futureClearPx) {
            bestPreEngine = m.engine;
          }
          samples += 1;
        }
        if (s.t < ev.t - 3.6 && turnPointTime !== undefined) break;
      }

      if (samples > 0) avgPreLanes /= samples;
      else avgPreLanes = metrics[baseIdx]?.openLanes ?? 4;

      const deathSnap = snapshots[baseIdx];
      const killerBall =
        ev.killerId !== undefined && deathSnap
          ? deathSnap.balls.find((b) => b.id === ev.killerId)
          : undefined;
      const killerSpeed = killerBall ? Math.hypot(killerBall.vx ?? 0, killerBall.vy ?? 0) : 0;

      const trulyBoxedOut =
        !inputFail &&
        (avgPreLanes <= 2.2 || (minPreLanes <= 1 && maxPreLocal >= 4));

      // Distinguish genuine avoidable blunders from narrow/high-pressure slips
      const isAvoidableBlunder = inputFail
        ? avgPreLanes > 2.4 || maxPreLocal < 3
        : !trulyBoxedOut &&
          ((maxPreLanes >= 5 && avgPreLanes >= 3.6 && killerSpeed < 260) ||
            (maxPreLocal <= 1 && avgPreLanes >= 3.0) ||
            ((bestPreEngine?.futureClearPx ?? 0) >= 62 && avgPreLanes >= 3.4 && maxPreLocal <= 2));

      const deathGrade: MoveGrade = isAvoidableBlunder ? 'blunder' : 'slip';

      if (trulyBoxedOut) {
        const tpText =
          turnPointTime !== undefined
            ? ` Last wide exit was ${(ev.t - turnPointTime).toFixed(1)}s earlier.`
            : '';
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: deathGrade,
          action: 'death',
          title: failLabel,
          detail: `Squeezed under heavy pressure (${Math.round(avgPreLanes)} open lane${Math.round(avgPreLanes) === 1 ? '' : 's'}, ${maxPreLocal} local threats) — tough slip.${tpText}`,
          metric: `${Math.round(avgPreLanes)} lane${Math.round(avgPreLanes) === 1 ? '' : 's'}`,
          evalBefore: metrics[Math.max(0, baseIdx - 10)]?.evalScore ?? -55,
          evalAfter: -100,
          snapshotIndex: baseIdx,
          killerId: ev.killerId,
          openLanes: Math.round(avgPreLanes),
          showLanes: true,
          showEngineLine: true,
          turnPointTime,
        });
      } else {
        const engHint = bestPreEngine
          ? ` Best exit was ${bestPreEngine.label} (${bestPreEngine.futureClearPx}px clear).`
          : '';
        rawMoments.push({
          id: nextId++,
          t: ev.t,
          grade: deathGrade,
          action: 'death',
          title: failLabel,
          detail: inputFail
            ? isAvoidableBlunder
              ? `Avoidable input miss at ${score.toFixed(1)}s with ${Math.round(avgPreLanes)} open lanes.`
              : `Missed key under heavy crowding (${maxPreLocal} threats, ${Math.round(avgPreLanes)} lanes) — costly slip.`
            : isAvoidableBlunder
              ? `Clipped at ${score.toFixed(1)}s with ${Math.round(maxPreLanes)} escape lanes open.${engHint}`
              : `Narrow ${killerSpeed >= 235 ? 'high-speed ' : ''}slip at ${score.toFixed(1)}s (${maxPreLocal} threats nearby, ${Math.round(avgPreLanes)} avg lanes).${engHint}`,
          metric: `${Math.round(maxPreLanes)} lanes open`,
          evalBefore: metrics[Math.max(0, baseIdx - 10)]?.evalScore ?? -12,
          evalAfter: -100,
          snapshotIndex: baseIdx,
          killerId: ev.killerId,
          openLanes: Math.round(maxPreLanes),
          showLanes: true,
          showEngineLine: true,
          turnPointTime,
        });
      }
    }
  }

  // PASS 2B: Full continuous spatial & engine analysis between events
  let boxedStart: number | null = null;
  let boxedPeakIdx = 0;
  let boxedMinLanes = 8;
  let boxedNearWall = false;
  let flowStart: number | null = null;
  let edgeSlipStart: number | null = null;
  let lastJukeT = -10;
  let lastBoxedT = -10;
  let lastFlowT = -10;
  let lastEdgeT = -10;
  let lastDiveT = -10;
  let lastEngineReadT = -10;
  let lastSuboptT = -10;
  let lastDashT = -10;
  let lastAnchorT = -10;
  let lastStormT = -10;
  let lastWastedDashT = -10;
  let stormStart: number | null = null;
  let wallBreakStart: number | null = null;
  let lastWallBreakT = -10;

  for (let i = 0; i < snapshots.length - 1; i++) {
    const sn = snapshots[i];
    const fm = metrics[i];
    const nearDeath = deathTime - sn.t < 0.6;

    // 0A) Dash Save / No-Escape Dash / Wasted Dash
    const prevDash = i > 0 ? !!snapshots[i - 1].dashActive : false;
    if (sn.dashActive && !prevDash && !nearDeath) {
      const outIdx = findSnapshotAtOrBefore(snapshots, sn.t + 0.36);
      const outM = metrics[outIdx];
      if (fm.nearestDist <= 18 && outM.openLanes >= 4 && sn.t - lastDashT >= 3.2) {
        lastDashT = sn.t;
        rawMoments.push({
          id: nextId++,
          t: sn.t,
          grade: fm.nearestDist <= 8 && fm.openLanes <= 1 ? 'best' : fm.openLanes <= 2 ? 'great' : 'sharp',
          action: 'graze',
          title: 'Dash Save',
          detail: `Triggered dash at ${Math.max(1, Math.round(fm.nearestDist))}px gap and burst into ${outM.openLanes} open lanes.`,
          metric: `${Math.max(1, Math.round(fm.nearestDist))}px dash`,
          evalBefore: fm.evalScore,
          evalAfter: outM.evalScore,
          snapshotIndex: i,
          focusBallId: fm.nearestBall?.id,
          openLanes: fm.openLanes,
        });
      } else if (fm.openLanes <= 2 && outM.openLanes >= 5 && sn.t - lastDashT >= 3.2) {
        lastDashT = sn.t;
        rawMoments.push({
          id: nextId++,
          t: sn.t,
          grade: 'great',
          action: 'graze',
          title: 'No-Escape Dash',
          detail: `Burned dash out of ${fm.openLanes} lane${fm.openLanes === 1 ? '' : 's'} straight into ${outM.openLanes} open lanes.`,
          metric: `+${outM.openLanes - fm.openLanes} lanes`,
          evalBefore: fm.evalScore,
          evalAfter: outM.evalScore,
          snapshotIndex: i,
          openLanes: fm.openLanes,
          showLanes: true,
        });
      } else if (
        fm.openLanes >= 7 &&
        fm.nearestDist >= 95 &&
        !sn.zone &&
        sn.warnings.length === 0 &&
        sn.t - lastWastedDashT >= 8.0
      ) {
        lastWastedDashT = sn.t;
        rawMoments.push({
          id: nextId++,
          t: sn.t,
          grade: 'slip',
          action: 'drift',
          title: 'Panic Dash',
          detail: `Used dash with ${fm.openLanes} open lanes and no close threat (${Math.round(fm.nearestDist)}px clear).`,
          metric: `${Math.round(fm.nearestDist)}px clear`,
          evalBefore: fm.evalScore,
          evalAfter: fm.evalScore,
          snapshotIndex: i,
          openLanes: fm.openLanes,
        });
      }
    }

    // 0B) Still-Hand Micro-Dodge: calm tiny movement while >=2 threats zip right past!
    if (!nearDeath && sn.t >= 2.0 && sn.t - lastAnchorT >= 5.2 && fm.nearestDist <= 26 && fm.localThreats >= 2) {
      const startWin = findSnapshotAtOrBefore(snapshots, sn.t - 0.55);
      let maxDrift = 0;
      const closeIds = new Set<number>();
      for (let k = startWin; k <= i; k++) {
        const sk = snapshots[k];
        const drift = Math.hypot(sk.px - sn.px, sk.py - sn.py);
        if (drift > maxDrift) maxDrift = drift;
        for (let b = 0; b < sk.balls.length; b++) {
          const bl = sk.balls[b];
          const g = Math.hypot(bl.x - sk.px, bl.y - sk.py) - (PLAYER_RADIUS + bl.r);
          if (g <= 26) closeIds.add(bl.id);
        }
      }
      if (maxDrift <= 36 && closeIds.size >= 2) {
        lastAnchorT = sn.t;
        rawMoments.push({
          id: nextId++,
          t: sn.t,
          grade: closeIds.size >= 3 && fm.nearestDist <= 7 ? 'best' : closeIds.size >= 3 || fm.nearestDist <= 10 ? 'great' : 'optimal',
          action: 'anchor',
          title: 'Still-Hand Dodge',
          detail: `Barely moved (${Math.round(maxDrift)}px drift) while ${closeIds.size} threats zipped within 26px — surgical micro-spacing.`,
          metric: `${Math.round(maxDrift)}px drift`,
          evalBefore: fm.evalScore,
          evalAfter: Math.max(fm.evalScore, fm.evalScore + 12),
          snapshotIndex: i,
          focusBallId: fm.nearestBall?.id,
          openLanes: fm.openLanes,
        });
      }
    }

    // 0C) Eye of the Storm: holding center composure under >=4 nearby threats
    const centerDist = Math.hypot(sn.px - ARENA_WIDTH / 2, sn.py - ARENA_HEIGHT / 2);
    if (!nearDeath && centerDist <= 155 && fm.localThreats >= 4 && fm.openLanes >= 3) {
      if (stormStart === null) stormStart = sn.t;
      else if (sn.t - stormStart >= 1.6 && sn.t - lastStormT >= 8.5) {
        lastStormT = sn.t;
        rawMoments.push({
          id: nextId++,
          t: sn.t,
          grade: 'great',
          action: 'read',
          title: 'Eye of the Storm',
          detail: `Held calm center spacing for ${(sn.t - stormStart).toFixed(1)}s surrounded by ${fm.localThreats} threats.`,
          metric: `${fm.localThreats} near`,
          evalBefore: fm.evalScore,
          evalAfter: Math.max(fm.evalScore, fm.evalScore + 12),
          snapshotIndex: i,
          openLanes: fm.openLanes,
        });
        stormStart = null;
      }
    } else {
      stormStart = null;
    }

    // 0D) Wall-to-Center Breakout
    if (!nearDeath && fm.wallDist < 48 && fm.localThreats >= 2) {
      wallBreakStart = sn.t;
    } else if (
      wallBreakStart !== null &&
      sn.t - wallBreakStart <= 1.35 &&
      fm.wallDist >= 165 &&
      fm.openLanes >= 5 &&
      sn.t - lastWallBreakT >= 6.5 &&
      !nearDeath
    ) {
      const dur = sn.t - wallBreakStart;
      wallBreakStart = null;
      lastWallBreakT = sn.t;
      rawMoments.push({
        id: nextId++,
        t: sn.t,
        grade: 'optimal',
        action: 'breakout',
        title: 'Wall-to-Center',
        detail: `Reclaimed open center in ${dur.toFixed(1)}s with ${fm.openLanes} fresh escape lanes.`,
        metric: `${dur.toFixed(1)}s reset`,
        evalBefore: -10,
        evalAfter: fm.evalScore,
        snapshotIndex: i,
        openLanes: fm.openLanes,
      });
    } else if (wallBreakStart !== null && sn.t - wallBreakStart > 1.45) {
      wallBreakStart = null;
    }

    // 1) Opposite-side Double Pinch or sustained Boxed In -> Slip / Bait Breakout / Quadrilliant Zero-Exit!
    if ((fm.openLanes <= 2 || (fm.oppositePinch && fm.nearestDist <= 38)) && !nearDeath) {
      if (boxedStart === null) {
        boxedStart = sn.t;
        boxedPeakIdx = i;
        boxedMinLanes = fm.openLanes;
        boxedNearWall = fm.wallDist < 82;
      } else {
        if (
          fm.openLanes < boxedMinLanes ||
          (fm.openLanes === boxedMinLanes && fm.nearestDist < metrics[boxedPeakIdx].nearestDist)
        ) {
          boxedPeakIdx = i;
          boxedMinLanes = fm.openLanes;
        }
        if (fm.wallDist < 82) boxedNearWall = true;
      }
    } else if (boxedStart !== null) {
      const dur = sn.t - boxedStart;
      const peakM = metrics[boxedPeakIdx];
      if (
        !nearDeath &&
        boxedMinLanes === 0 &&
        peakM.localThreats >= 5 &&
        peakM.nearestDist <= 2 &&
        fm.openLanes >= 5 &&
        dur >= 0.45
      ) {
        lastJukeT = sn.t;
        rawMoments.push({
          id: nextId++,
          t: sn.t,
          grade: 'quadrilliant',
          action: 'breakout',
          title: 'Zero-Exit Escape',
          detail: `Every single compass lane hit 0 (${peakM.localThreats} threats, ${Math.max(1, Math.round(peakM.nearestDist))}px gap) — and you walked out to ${fm.openLanes} open lanes.`,
          metric: `0→${fm.openLanes} lanes`,
          evalBefore: peakM.evalScore,
          evalAfter: Math.max(fm.evalScore, peakM.evalScore + 34),
          snapshotIndex: i,
          openLanes: fm.openLanes,
          showLanes: true,
        });
      } else if (
        !nearDeath &&
        boxedMinLanes === 0 &&
        peakM.localThreats >= 3 &&
        peakM.nearestDist <= 9 &&
        fm.openLanes >= 4
      ) {
        lastJukeT = sn.t;
        rawMoments.push({
          id: nextId++,
          t: sn.t,
          grade: 'best',
          action: 'breakout',
          title: 'Dead-Pocket Escape',
          detail: `Slipped out of a 0-lane pocket (${peakM.localThreats} threats, ${Math.max(1, Math.round(peakM.nearestDist))}px gap) into ${fm.openLanes} open lanes.`,
          metric: `0→${fm.openLanes} lanes`,
          evalBefore: peakM.evalScore,
          evalAfter: Math.max(fm.evalScore, peakM.evalScore + 26),
          snapshotIndex: i,
          openLanes: fm.openLanes,
          showLanes: true,
        });
      } else if (dur >= 1.1 && !nearDeath) {
        if (fm.openLanes >= 5 && sn.t - lastJukeT >= 3.2) {
          lastJukeT = sn.t;
          rawMoments.push({
            id: nextId++,
            t: sn.t,
            grade: boxedNearWall && boxedMinLanes <= 1 ? 'tricky' : 'great',
            action: 'breakout',
            title: boxedNearWall ? 'Corner Bait' : 'Pocket Escape',
            detail: `Escaped ${dur.toFixed(1)}s of tight pressure (${boxedMinLanes} lane${boxedMinLanes === 1 ? '' : 's'}) out to ${fm.openLanes} open lanes.`,
            metric: `${fm.openLanes} lanes`,
            evalBefore: metrics[boxedPeakIdx].evalScore,
            evalAfter: fm.evalScore,
            snapshotIndex: i,
            openLanes: fm.openLanes,
            showLanes: true,
          });
        } else if (sn.t - lastBoxedT >= 4.0) {
          lastBoxedT = metrics[boxedPeakIdx].t;
          rawMoments.push({
            id: nextId++,
            t: metrics[boxedPeakIdx].t,
            grade: 'slip',
            action: 'pinned',
            title: metrics[boxedPeakIdx].oppositePinch
              ? 'Double Pinch'
              : boxedNearWall
                ? 'Wall Squeeze'
                : 'Boxed In',
            detail: `Down to ${boxedMinLanes} exit lane${boxedMinLanes === 1 ? '' : 's'} for ${dur.toFixed(1)}s. Engine exit was ${metrics[boxedPeakIdx].engine.label}.`,
            metric: `${boxedMinLanes} lane${boxedMinLanes === 1 ? '' : 's'}`,
            evalBefore: metrics[boxedPeakIdx].evalScore,
            evalAfter: fm.evalScore,
            snapshotIndex: boxedPeakIdx,
            openLanes: boxedMinLanes,
            showLanes: true,
            showEngineLine: true,
          });
        }
      }
      boxedStart = null;
    }

    // 2) Optimal Engine Read: picked optimal forward-simulated heading under real pressure!
    if (
      !nearDeath &&
      sn.t >= 1.2 &&
      sn.t - lastEngineReadT >= 3.5 &&
      fm.openLanes <= 5 &&
      fm.localThreats >= 1 &&
      fm.engineAlign !== null &&
      fm.engineAlign >= 0.72 &&
      fm.engine.futureClearPx >= 24
    ) {
      const nextIdx = findSnapshotAtOrBefore(snapshots, sn.t + 0.45);
      if (
        metrics[nextIdx].openLanes >= fm.openLanes + 1 ||
        metrics[nextIdx].nearestDist >= fm.nearestDist + 12
      ) {
        lastEngineReadT = sn.t;
        rawMoments.push({
          id: nextId++,
          t: sn.t,
          grade: 'optimal',
          action: 'engine',
          title: `Optimal Exit (${fm.engine.label})`,
          detail: `Matched the best escape vector out of ${fm.openLanes} lane${fm.openLanes === 1 ? '' : 's'} to gain +${Math.max(1, metrics[nextIdx].openLanes - fm.openLanes)} exit${metrics[nextIdx].openLanes - fm.openLanes === 1 ? '' : 's'}.`,
          metric: `${fm.engine.label} line`,
          evalBefore: fm.evalScore,
          evalAfter: metrics[nextIdx].evalScore,
          snapshotIndex: i,
          openLanes: fm.openLanes,
          showEngineLine: true,
        });
      }
    }

    // 3) Slip Suboptimal Cut: ignored wide open engine exit to move toward closing threat!
    if (
      !nearDeath &&
      !sn.zone &&
      sn.t >= 2.2 &&
      sn.t - lastSuboptT >= 6.5 &&
      fm.engineAlign !== null &&
      fm.engineAlign <= -0.58 &&
      fm.engine.futureClearPx >= 48 &&
      fm.nearestDist <= 56
    ) {
      const nextIdx = findSnapshotAtOrBefore(snapshots, sn.t + 0.35);
      const drop = fm.nearestDist - metrics[nextIdx].nearestDist;
      if (drop >= 24 && metrics[nextIdx].nearestDist <= 24) {
        lastSuboptT = sn.t;
        rawMoments.push({
          id: nextId++,
          t: sn.t,
          grade: 'slip',
          action: 'drift',
          title: `Missed ${fm.engine.label} Exit`,
          detail: `Turned away from the ${fm.engine.label} lane (${fm.engine.futureClearPx}px clear) straight toward traffic.`,
          metric: `Best ${fm.engine.label}`,
          evalBefore: fm.evalScore,
          evalAfter: metrics[nextIdx].evalScore,
          snapshotIndex: i,
          focusBallId: metrics[nextIdx].nearestBall?.id,
          openLanes: fm.openLanes,
          showEngineLine: true,
        });
      }
    }

    // 4) Smooth Flow stretch
    if (fm.openLanes >= 4 && fm.localThreats >= 1 && fm.evalScore >= 8 && !nearDeath) {
      if (flowStart === null) flowStart = sn.t;
      else if (sn.t - flowStart >= 1.8 && sn.t - lastFlowT >= 5.0) {
        lastFlowT = sn.t;
        rawMoments.push({
          id: nextId++,
          t: sn.t,
          grade: 'solid',
          action: 'wave',
          title: 'Clean Flow',
          detail: `Maintained ${fm.openLanes} open lanes for ${(sn.t - flowStart).toFixed(1)}s through live traffic.`,
          metric: `${fm.openLanes} lanes`,
          evalBefore: fm.evalScore - 6,
          evalAfter: fm.evalScore,
          snapshotIndex: i,
          openLanes: fm.openLanes,
        });
        flowStart = null;
      }
    } else {
      flowStart = null;
    }

    // 5) Wall Drift
    if (fm.wallDist < 34 && fm.localThreats >= 1 && fm.openLanes <= 3 && !nearDeath) {
      if (edgeSlipStart === null) edgeSlipStart = sn.t;
      else if (sn.t - edgeSlipStart >= 0.85 && sn.t - lastEdgeT >= 5.5) {
        lastEdgeT = sn.t;
        rawMoments.push({
          id: nextId++,
          t: sn.t,
          grade: 'slip',
          action: 'drift',
          title: 'Wall Drift',
          detail: `Backed within ${Math.round(fm.wallDist)}px of the wall. Engine suggests cutting ${fm.engine.label}.`,
          metric: `${fm.openLanes} lanes`,
          evalBefore: fm.evalScore + 12,
          evalAfter: fm.evalScore,
          snapshotIndex: i,
          openLanes: fm.openLanes,
          showLanes: true,
          showEngineLine: true,
        });
      }
    } else {
      edgeSlipStart = null;
    }

    // 6) Sharp Cut (normal crisp dodge) vs Tricky Feint/Reversal (strictly high-angle & high-speed!)
    if (
      !nearDeath &&
      sn.t >= 1.8 &&
      sn.t - lastJukeT >= 3.0 &&
      fm.nearestDist <= 62 &&
      (fm.incomingThreats >= 1 || fm.localThreats >= 2)
    ) {
      const prevIdx = findSnapshotAtOrBefore(snapshots, sn.t - 0.22);
      const nextIdx = findSnapshotAtOrBefore(snapshots, sn.t + 0.26);
      const sPrev = snapshots[prevIdx];
      const sNext = snapshots[nextIdx];
      const dt1 = sn.t - sPrev.t;
      const dt2 = sNext.t - sn.t;
      if (dt1 >= 0.14 && dt1 <= 0.34 && dt2 >= 0.16 && dt2 <= 0.36 && sNext.t < deathTime - 0.45) {
        const v1x = (sn.px - sPrev.px) / dt1;
        const v1y = (sn.py - sPrev.py) / dt1;
        const v2x = (sNext.px - sn.px) / dt2;
        const v2y = (sNext.py - sn.py) / dt2;
        const sp1 = Math.hypot(v1x, v1y);
        const sp2 = Math.hypot(v2x, v2y);
        if (sp1 >= 140 && sp2 >= 160) {
          const dot = clamp((v1x * v2x + v1y * v2y) / (sp1 * sp2), -1, 1);
          if (dot <= -0.35) {
            const laneGain = metrics[nextIdx].openLanes - fm.openLanes;
            const distGain = metrics[nextIdx].nearestDist - fm.nearestDist;
            if (laneGain >= 2 || distGain >= 24) {
              const turnDeg = Math.round((Math.acos(dot) * 180) / Math.PI);
              const target = fm.nearestBall;
              const isTrueTricky =
                sp1 >= 145 &&
                sp2 >= 160 &&
                fm.nearestDist <= 54 &&
                (laneGain >= 1 || distGain >= 24) &&
                (turnDeg >= 124 ||
                  (turnDeg >= 112 && (target?.arch === 'seeker' || target?.arch === 'charger')));
              const cutGrade: MoveGrade = isTrueTricky
                ? 'tricky'
                : fm.nearestDist <= 38 || distGain >= 30 || laneGain >= 2
                  ? 'sharp'
                  : (fm.engineAlign ?? 0) >= 0.4
                    ? 'optimal'
                    : 'solid';
              lastJukeT = sn.t;
              rawMoments.push({
                id: nextId++,
                t: sn.t,
                grade: cutGrade,
                action: 'juke',
                title: isTrueTricky
                  ? target?.arch === 'seeker'
                    ? 'Ankled Seeker'
                    : target?.arch === 'charger'
                      ? 'Feinted Charger'
                      : 'Snap Reversal'
                  : cutGrade === 'sharp'
                    ? 'Sharp Cut'
                    : cutGrade === 'optimal'
                      ? 'Clean Escape Cut'
                      : 'Pivot Dodge',
                detail: `Cut ${turnDeg}° ${target ? `past ${ARCH_NAMES[target.arch]}` : 'through traffic'} and gained +${Math.max(10, Math.round(distGain))}px clearance.`,
                metric: `${turnDeg}° cut`,
                evalBefore: fm.evalScore,
                evalAfter: Math.max(fm.evalScore + 12, metrics[nextIdx].evalScore),
                snapshotIndex: i,
                focusBallId: target?.id,
                jukeTurnDeg: turnDeg,
                openLanes: fm.openLanes,
              });
            }
          }
        }
      }
    }

    // 7) Slip Panic Dive
    if (!nearDeath && !sn.zone && sn.t >= 2.0 && sn.t - lastDiveT >= 6.0 && fm.openLanes >= 5) {
      const nextIdx = findSnapshotAtOrBefore(snapshots, sn.t + 0.35);
      const laneDrop = fm.openLanes - metrics[nextIdx].openLanes;
      const distDrop = fm.nearestDist - metrics[nextIdx].nearestDist;
      if (laneDrop >= 3 && distDrop >= 36 && metrics[nextIdx].nearestDist <= 26 && metrics[nextIdx].t < deathTime - 0.5) {
        lastDiveT = sn.t;
        rawMoments.push({
          id: nextId++,
          t: metrics[nextIdx].t,
          grade: 'slip',
          action: 'drift',
          title: 'Dived Into Traffic',
          detail: `Dropped from ${fm.openLanes} open lanes to ${metrics[nextIdx].openLanes} (${Math.round(metrics[nextIdx].nearestDist)}px gap).`,
          metric: `-${laneDrop} lanes`,
          evalBefore: fm.evalScore,
          evalAfter: metrics[nextIdx].evalScore,
          snapshotIndex: nextIdx,
          focusBallId: metrics[nextIdx].nearestBall?.id,
          openLanes: metrics[nextIdx].openLanes,
          showLanes: true,
          showEngineLine: true,
        });
      }
    }
  }

  // PASS 2C: Quiet-gap beat sampler — ensure every >= 2.2s stretch has its real best/worst evaluated beat
  if (snapshots.length >= 12) {
    const anchors = [
      snapshots[0].t + 0.4,
      ...rawMoments.map((m) => m.t).sort((a, b) => a - b),
      Math.max(snapshots[0].t + 0.4, deathTime - 0.55),
    ];
    let addedBeats = 0;
    for (let a = 0; a < anchors.length - 1 && addedBeats < 6; a++) {
      const gapStart = anchors[a];
      const gapEnd = anchors[a + 1];
      if (gapEnd - gapStart < 2.2) continue;

      const sIdx = findSnapshotAtOrBefore(snapshots, gapStart + 0.4);
      const eIdx = findSnapshotAtOrBefore(snapshots, gapEnd - 0.4);
      if (eIdx <= sIdx) continue;

      // Pick the highest-action snapshot inside this quiet stretch
      let bestK = Math.floor((sIdx + eIdx) / 2);
      let bestScore = -1;
      for (let k = sIdx; k <= eIdx; k++) {
        const fm = metrics[k];
        const interest =
          (fm.localThreats * 12) +
          (fm.nearestDist <= 42 ? 42 - fm.nearestDist : 0) +
          ((fm.engineAlign ?? 0) >= 0.5 ? 16 : 0) +
          (fm.openLanes <= 3 ? 14 : 0);
        if (interest > bestScore) {
          bestScore = interest;
          bestK = k;
        }
      }

      const fm = metrics[bestK];
      const prevK = Math.max(0, bestK - 6);
      const nextK = Math.min(snapshots.length - 1, bestK + 6);
      const evalBefore = metrics[prevK]?.evalScore ?? fm.evalScore;
      const evalAfter = metrics[nextK]?.evalScore ?? fm.evalScore;

      let grade: MoveGrade = 'solid';
      let action: MomentActionKind = 'wave';
      let title = 'Steady Spacing';
      let detail = `Kept ${fm.openLanes} open lane${fm.openLanes === 1 ? '' : 's'} with ${Math.round(fm.nearestDist)}px nearest clearance through mid-run tempo.`;
      let metric = `${fm.openLanes} lanes`;
      let showEngineLine = false;

      if (fm.nearestDist <= 22 && fm.openLanes <= 2 && fm.wallDist < 62) {
        grade = 'slip';
        action = 'pinned';
        title = 'Tight Wall Window';
        detail = `Squeezed down to ${Math.round(fm.nearestDist)}px near the edge (${fm.openLanes} lane${fm.openLanes === 1 ? '' : 's'}). Best escape was ${fm.engine.label}.`;
        metric = `${Math.round(fm.nearestDist)}px edge`;
        showEngineLine = true;
      } else if ((fm.engineAlign ?? 0) >= 0.52 && fm.openLanes >= 3) {
        grade = 'optimal';
        action = 'engine';
        title = `Clean Line (${fm.engine.label})`;
        detail = `Tracked the engine's ${fm.engine.label} heading cleanly with ${fm.openLanes} open lanes ahead.`;
        metric = `${fm.engine.label} line`;
        showEngineLine = true;
      } else if (fm.nearestDist <= 24 && fm.localThreats >= 2) {
        grade = 'sharp';
        action = 'graze';
        title = 'Tight Weave';
        detail = `Weaved past ${fm.localThreats} nearby threats down to ${Math.round(fm.nearestDist)}px clearance.`;
        metric = `${Math.round(fm.nearestDist)}px gap`;
      }

      rawMoments.push({
        id: nextId++,
        t: snapshots[bestK].t,
        grade,
        action,
        title,
        detail,
        metric,
        evalBefore,
        evalAfter,
        snapshotIndex: bestK,
        focusBallId: fm.nearestBall?.id,
        openLanes: fm.openLanes,
        showEngineLine,
      });
      addedBeats += 1;
    }
  }

  // Enrich every moment with exact Win-Probability Delta (ΔWP) before deduplication & ranking
  for (let i = 0; i < rawMoments.length; i++) {
    const m = rawMoments[i];
    const wpBefore = evalToWinProb(m.evalBefore);
    const wpAfter = m.action === 'death' ? 0 : evalToWinProb(m.evalAfter);
    m.wpBefore = wpBefore;
    m.wpAfter = wpAfter;
    m.wpDelta = Number((wpAfter - wpBefore).toFixed(1));
  }

  // PASS 3: Deduplicate & balance feed (ranked by Win-Probability Delta)
  rawMoments.sort(
    (a, b) =>
      a.t - b.t ||
      GRADE_PRIORITY[b.grade] - GRADE_PRIORITY[a.grade] ||
      Math.abs(b.wpDelta ?? 0) - Math.abs(a.wpDelta ?? 0),
  );
  const deduped: ReviewMoment[] = [];
  for (let i = 0; i < rawMoments.length; i++) {
    const cur = rawMoments[i];
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(cur.t - prev.t) < 0.55 && cur.action !== 'death' && prev.action !== 'death') {
      const curPri = GRADE_PRIORITY[cur.grade];
      const prevPri = GRADE_PRIORITY[prev.grade];
      if (
        curPri > prevPri ||
        (curPri === prevPri && Math.abs(cur.wpDelta ?? 0) > Math.abs(prev.wpDelta ?? 0))
      ) {
        deduped[deduped.length - 1] = cur;
      }
      continue;
    }
    deduped.push(cur);
  }

  const keepQuad = new Set(
    deduped
      .filter((m) => m.grade === 'quadrilliant')
      .sort((a, b) => (b.wpDelta ?? 0) - (a.wpDelta ?? 0))
      .slice(0, 1)
      .map((m) => m.id),
  );
  const keepBest = new Set(
    deduped
      .filter((m) => m.grade === 'best')
      .sort((a, b) => (b.wpDelta ?? 0) - (a.wpDelta ?? 0))
      .slice(0, 2)
      .map((m) => m.id),
  );
  const keepTricky = new Set(
    deduped
      .filter((m) => m.grade === 'tricky')
      .sort(
        (a, b) =>
          (b.jukeTurnDeg ?? 0) * 0.35 + (b.wpDelta ?? 0) - ((a.jukeTurnDeg ?? 0) * 0.35 + (a.wpDelta ?? 0)),
      )
      .slice(0, 2)
      .map((m) => m.id),
  );
  const keepGreat = new Set(
    deduped
      .filter((m) => m.grade === 'great')
      .sort((a, b) => (b.wpDelta ?? 0) - (a.wpDelta ?? 0))
      .slice(0, 5)
      .map((m) => m.id),
  );
  const balanced = deduped.filter((m) => {
    if (m.grade === 'quadrilliant') return keepQuad.has(m.id);
    if (m.grade === 'best') return keepBest.has(m.id);
    if (m.grade === 'tricky') return keepTricky.has(m.id);
    if (m.grade === 'great') return keepGreat.has(m.id);
    return true;
  });

  let curated = balanced;
  if (balanced.length > 34) {
    const mustKeep = balanced.filter(
      (m) =>
        m.grade === 'quadrilliant' ||
        m.grade === 'best' ||
        m.grade === 'tricky' ||
        m.grade === 'great' ||
        m.grade === 'blunder' ||
        m.action === 'death',
    );
    const others = balanced.filter((m) => !mustKeep.includes(m));
    curated = [...mustKeep, ...others.slice(0, Math.max(0, 34 - mustKeep.length))].sort(
      (a, b) => a.t - b.t || a.id - b.id,
    );
  }

  // Biggest recovery & collapse callouts (in Win-Probability Delta percentage points)
  let biggestRecovery: RunAnalysis['biggestRecovery'] = null;
  let biggestCollapse: RunAnalysis['biggestCollapse'] = null;
  for (let i = 0; i < curated.length; i++) {
    const m = curated[i];
    const delta = Number((m.wpDelta ?? evalToWinProb(m.evalAfter) - evalToWinProb(m.evalBefore)).toFixed(1));
    if (delta > 0 && (!biggestRecovery || delta > biggestRecovery.gain)) {
      biggestRecovery = { t: m.t, gain: delta, momentId: m.id };
    }
    if (delta < 0 && m.action !== 'death' && (!biggestCollapse || delta < biggestCollapse.drop)) {
      biggestCollapse = { t: m.t, drop: delta, momentId: m.id };
    }
  }

  // Build Threat Intel table (sorted by killedBy then closest danger!)
  const threatIntel: ThreatIntelRow[] = Array.from(archStats.entries())
    .map(([arch, st]) => ({
      arch,
      name: ARCH_NAMES[arch],
      closeCalls: st.closeIds.size,
      closestGapPx: Math.round(st.closest === 999 ? 0 : st.closest),
      avgLocalGapPx: st.count > 0 ? Math.round(st.sumGap / st.count) : 0,
      killedBy: st.killer,
    }))
    .sort((a, b) => (b.killedBy ? 1 : 0) - (a.killedBy ? 1 : 0) || b.closeCalls - a.closeCalls || a.closestGapPx - b.closestGapPx)
    .slice(0, 6);

  // Build lightweight spatial Heatmap points (path + danger + marks + death)
  const heatmapPoints: RunHeatmapPoint[] = [];
  const pathStep = Math.max(1, Math.floor(snapshots.length / 95));
  for (let i = 0; i < snapshots.length; i += pathStep) {
    const sn = snapshots[i];
    const m = metrics[i];
    heatmapPoints.push({
      x: sn.px,
      y: sn.py,
      kind: m.openLanes <= 2 || m.nearestDist <= 22 ? 'danger' : 'path',
    });
  }
  for (let i = 0; i < curated.length; i++) {
    const m = curated[i];
    const sn = snapshots[m.snapshotIndex];
    if (!sn) continue;
    if (m.action === 'zone' || m.action === 'blue') {
      heatmapPoints.push({ x: sn.px, y: sn.py, kind: 'mark' });
    } else if (m.action === 'death') {
      heatmapPoints.push({ x: sn.px, y: sn.py, kind: 'death' });
    }
  }

  const gradeCounts = countGrades(curated);
  const avgKeyMs = keySamples > 0 ? Math.round(totalKeyMs / keySamples) : null;
  const avgOpenLanes = snapshots.length > 0 ? Number((sumOpenLanes / snapshots.length).toFixed(1)) : 8;
  const cornerPct = snapshots.length > 0 ? Math.round((cornerFrames / snapshots.length) * 100) : 0;
  const engineAlignPct = alignCount > 0 ? Math.round((alignSum / alignCount) * 100) : null;

  // Aggregate Win-Probability stats & Lichess-style WP-Delta accuracy
  let sumWinProb = 0;
  let peakWinProb = 0;
  if (snapshots.length > 0) {
    for (let i = 0; i < snapshots.length; i++) {
      const wp = snapshots[i].winProb ?? evalToWinProb(snapshots[i].evalScore);
      sumWinProb += wp;
      if (wp > peakWinProb) peakWinProb = wp;
    }
  }
  const avgWinProb =
    snapshots.length > 0 ? Number((sumWinProb / snapshots.length).toFixed(1)) : 50;
  peakWinProb = Number(peakWinProb.toFixed(1));

  let wpAccSum = 0;
  let wpAccWeight = 0;
  let wpLossSum = 0;
  let wpLossCount = 0;
  for (let i = 0; i < curated.length; i++) {
    const m = curated[i];
    const wb = m.wpBefore ?? evalToWinProb(m.evalBefore);
    const wa = m.wpAfter ?? (m.action === 'death' ? 0 : evalToWinProb(m.evalAfter));
    const d = wa - wb;
    if (d < 0) {
      wpLossSum += -d;
      wpLossCount += 1;
    }
    const w = m.action === 'death' ? 0.55 : m.grade === 'quadrilliant' ? 1.45 : m.grade === 'best' ? 1.2 : 1.0;
    wpAccSum += wpDeltaToAccuracy(wb, wa) * w;
    wpAccWeight += w;
  }
  const avgWpLoss = wpLossCount > 0 ? Number((wpLossSum / wpLossCount).toFixed(1)) : 0;
  const momentWpAcc = wpAccWeight > 0 ? wpAccSum / wpAccWeight : avgWinProb;

  const patienceBonus = Math.min(8, patientKeys * 2.2 + patientZones * 2.2);
  const accuracy = clamp(
    Math.round(
      momentWpAcc * 0.62 +
        avgWinProb * 0.34 +
        patienceBonus * 0.5 +
        Math.min(8, gradeCounts.quadrilliant * 6 + gradeCounts.best * 2.5) -
        campTriggers * 1.5,
    ),
    18,
    99,
  );

  const modeBonus = mode === 'iq_max' ? 140 : 0;
  const adaptiveBonus = adaptive ? 60 : 0;
  const survivalPts = Math.min(1150, score * 21);
  const grazeRate = score > 1 ? grazes / (score / 10) : grazes;
  const ratingEstimate =
    Math.round(
      clamp(
        420 +
          survivalPts +
          (accuracy - 50) * 9.5 +
          Math.min(220, grazeRate * 48) +
          gradeCounts.sharp * 10 +
          gradeCounts.optimal * 12 +
          gradeCounts.great * 20 +
          gradeCounts.tricky * 34 +
          gradeCounts.best * 54 +
          gradeCounts.quadrilliant * 120 +
          (patientKeys + patientZones) * 18 +
          modeBonus +
          adaptiveBonus,
        350,
        2800,
      ) / 10,
    ) * 10;

  const phases = buildPhaseRatings(snapshots, metrics);
  const styleProfile = classifyStyleProfile({
    gradeCounts,
    cornerPct,
    avgOpenLanes,
    tightestPx: tightestEscapePx,
    avgKeyMs,
    engineAlignPct,
    patientKeys,
    patientZones,
    score,
  });

  let coachTip = 'Use the red edge bars early — rotate into open space before the wave launches.';
  if (gradeCounts.quadrilliant >= 1) {
    coachTip = 'Rare Quadrilliant unlocked — you pulled off a zero-margin escape most runs never see.';
  } else if (campTriggers >= 2) {
    coachTip = `Seekers locked onto you ${campTriggers}×. Keep wide steady arcs away from corners.`;
  } else if (failLabel.toLowerCase().includes('wrong key')) {
    coachTip = 'Wrong key ended an open run. Let your eyes lock onto the cursor letter a beat longer.';
  } else if (failLabel.toLowerCase().includes('missed key')) {
    coachTip = 'Keep your left hand hovering lightly on W-A-S-D so prompts never catch you late.';
  } else if (patientKeys + patientZones >= 2) {
    coachTip = `Smart patience (${patientKeys} key hold${patientKeys === 1 ? '' : 's'}, ${patientZones} zone wait${patientZones === 1 ? '' : 's'}) — prioritizing survival before committing keeps runs alive.`;
  } else if (gradeCounts.best >= 1) {
    coachTip = `Earned ${gradeCounts.best} rare Best save${gradeCounts.best === 1 ? '' : 's'} — calm micro-dodging kept this run alive.`;
  } else if (cornerPct >= 35) {
    coachTip = `Spent ${cornerPct}% of the run hugging edges — reclaiming center unlocks twice as many exits.`;
  } else if (gradeCounts.tricky >= 1) {
    coachTip = `Pulled ${gradeCounts.tricky} rare Tricky feint${gradeCounts.tricky === 1 ? '' : 's'} — sharp baits and reversals.`;
  } else if (gradeCounts.slip >= 3) {
    coachTip = 'Late timers and squeezed turns cost win probability. Follow the green Best Line earlier.';
  } else if (gradeCounts.blunder >= 1) {
    coachTip = 'Drag back 0.8s before the blunder to inspect the green Best Line exit.';
  }

  // ===== DEEP FORENSIC KINEMATICS, TTC, KO POINT-OF-NO-RETURN & HIDDEN PATTERNS =====
  const classifyApproach = (
    snap: RunSnapshot,
    ball: SnapshotBall,
    pvx: number,
    pvy: number,
  ): { kind: ApproachKind; angleDeg: number } => {
    const pSpd = Math.hypot(pvx, pvy);
    const toBx = ball.x - snap.px;
    const toBy = ball.y - snap.py;
    const dist = Math.hypot(toBx, toBy);
    if (dist < 0.5) return { kind: 'Head-on', angleDeg: 0 };

    const bvx = ball.vx ?? 0;
    const bvy = ball.vy ?? 0;
    const bSpd = Math.hypot(bvx, bvy);

    // Angle between player heading and vector toward the threat (fallback to ball incoming dir)
    if (pSpd >= 45) {
      const cos = clamp((pvx * toBx + pvy * toBy) / (pSpd * dist), -1, 1);
      const deg = Math.round((Math.acos(cos) * 180) / Math.PI);
      if (deg <= 48) return { kind: 'Head-on', angleDeg: deg };
      if (deg >= 132) return { kind: 'Blindside', angleDeg: deg };
      return { kind: 'Flank', angleDeg: deg };
    }
    if (bSpd >= 25) {
      const cos = clamp((bvx * -toBx + bvy * -toBy) / (bSpd * dist), -1, 1);
      const deg = Math.round((Math.acos(cos) * 180) / Math.PI);
      return { kind: deg <= 38 ? 'Head-on' : 'Cross', angleDeg: deg };
    }
    return { kind: 'Cross', angleDeg: 90 };
  };

  const computeTtcForBall = (
    snap: RunSnapshot,
    ball: SnapshotBall,
    pvx: number,
    pvy: number,
  ): number | null => {
    const rx = ball.x - snap.px;
    const ry = ball.y - snap.py;
    const dist = Math.hypot(rx, ry);
    const gap = dist - (PLAYER_RADIUS + ball.r);
    if (gap <= 0) return 0;
    const rvx = (ball.vx ?? 0) - pvx;
    const rvy = (ball.vy ?? 0) - pvy;
    const closingSpeed = -(rx * rvx + ry * rvy) / Math.max(1, dist);
    if (closingSpeed <= 18) return null;
    const ttc = gap / closingSpeed;
    return ttc <= 2.5 ? ttc : null;
  };

  let totalDistancePx = 0;
  let speedSum = 0;
  let peakSpeedPxS = 0;
  let directionReversals = 0;
  let lastMoveAngle: number | null = null;
  let lastRevTime = -9;

  let freezeFrames = 0;
  let inFreeze = false;
  let microFreezeCount = 0;
  let freezeTriggerTime: number | null = null;

  let jitterAccum = 0;
  let jitterSamples = 0;
  let prevHeading: number | null = null;
  let prevSpeedForJitter = 0;

  let minTimeToCollisionSec: number | null = null;
  let minTtcSum = 0;
  let minTtcCount = 0;
  let blindsideClose = 0;
  let totalCloseApproaches = 0;
  let blindsideWorstTime: number | null = null;

  let centerFrames = 0;
  const quadDanger = { NW: 0, NE: 0, SW: 0, SE: 0 };
  let quadDangerTotal = 0;

  let currentStreak = 0;
  let optimalDecisionStreak = 0;
  let sumAbsWpDelta = 0;
  let totalNegWpDelta = 0;
  let lateNegWpDelta = 0;
  let closestMissGap = 999;
  let closestMissTime: number | null = null;

  const endT = snapshots.length > 0 ? snapshots[snapshots.length - 1].t : 0;
  const startT = snapshots.length > 0 ? snapshots[0].t : 0;
  const runDur = Math.max(0.5, endT - startT);

  for (let i = 0; i < snapshots.length; i++) {
    const sn = snapshots[i];
    const m = metrics[i];
    const isLast = i === snapshots.length - 1;

    if (i > 0) {
      const prev = snapshots[i - 1];
      const stepDist = Math.hypot(sn.px - prev.px, sn.py - prev.py);
      totalDistancePx += stepDist;
      const wpPrev = prev.winProb ?? evalToWinProb(prev.evalScore);
      const wpCur = sn.winProb ?? evalToWinProb(sn.evalScore);
      const dw = wpCur - wpPrev;
      sumAbsWpDelta += Math.abs(dw);
      if (dw < 0) {
        totalNegWpDelta += -dw;
        if (endT - sn.t <= 2.0) lateNegWpDelta += -dw;
      }
    }

    speedSum += m.playerSpeed;
    if (m.playerSpeed > peakSpeedPxS) peakSpeedPxS = m.playerSpeed;

    // Direction reversals (> 90° snap at speed)
    if (m.playerSpeed >= 120) {
      const ang = Math.atan2(m.playerVy, m.playerVx);
      if (lastMoveAngle !== null) {
        let diff = Math.abs(ang - lastMoveAngle);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        if (diff >= Math.PI * 0.5 && sn.t - lastRevTime >= 0.22) {
          directionReversals += 1;
          lastRevTime = sn.t;
        }
      }
      lastMoveAngle = ang;
    }

    // Micro-freezes under active threat
    if (!isLast && m.localThreats >= 1 && m.playerSpeed < 35) {
      freezeFrames += 1;
      if (!inFreeze) {
        inFreeze = true;
        microFreezeCount += 1;
        if (freezeTriggerTime === null && m.nearestDist <= 68) {
          freezeTriggerTime = sn.t;
        }
      }
    } else {
      inFreeze = false;
    }

    // Steering jitter under pressure (heading swings + speed jerks)
    if (!isLast && m.localThreats >= 2 && m.nearestDist <= 105) {
      if (m.playerSpeed >= 65) {
        const ang = Math.atan2(m.playerVy, m.playerVx);
        if (prevHeading !== null) {
          let diff = Math.abs(ang - prevHeading);
          if (diff > Math.PI) diff = Math.PI * 2 - diff;
          const spdDelta = Math.abs(m.playerSpeed - prevSpeedForJitter) / 260;
          jitterAccum += clamp(diff / 1.45, 0, 1.4) + clamp(spdDelta, 0, 1.0);
          jitterSamples += 1;
        }
        prevHeading = ang;
        prevSpeedForJitter = m.playerSpeed;
      } else {
        prevHeading = null;
      }
    } else {
      prevHeading = null;
    }

    // Predictive TTC across every ball on frame
    let frameMinTtc: number | null = null;
    for (let bIdx = 0; bIdx < sn.balls.length; bIdx++) {
      const b = sn.balls[bIdx];
      const ttc = computeTtcForBall(sn, b, m.playerVx, m.playerVy);
      if (ttc !== null && (frameMinTtc === null || ttc < frameMinTtc)) {
        frameMinTtc = ttc;
      }
    }
    if (!isLast && frameMinTtc !== null) {
      minTtcSum += frameMinTtc;
      minTtcCount += 1;
      if (minTimeToCollisionSec === null || frameMinTtc < minTimeToCollisionSec) {
        minTimeToCollisionSec = frameMinTtc;
      }
    }

    // Blindside vs front close-approach ratio
    if (!isLast && m.nearestBall && m.nearestDist <= 58) {
      const app = classifyApproach(sn, m.nearestBall, m.playerVx, m.playerVy);
      totalCloseApproaches += 1;
      if (app.kind === 'Blindside') {
        blindsideClose += 1;
        if (blindsideWorstTime === null) blindsideWorstTime = sn.t;
      }
    }

    // Center control & danger quadrant bias
    if (Math.hypot(sn.px - ARENA_WIDTH / 2, sn.py - ARENA_HEIGHT / 2) <= 155) {
      centerFrames += 1;
    }
    if (m.openLanes <= 3 || m.nearestDist <= 68 || m.localThreats >= 2) {
      const qx = sn.px < ARENA_WIDTH / 2 ? 'W' : 'E';
      const qy = sn.py < ARENA_HEIGHT / 2 ? 'N' : 'S';
      quadDanger[`${qy}${qx}` as 'NW' | 'NE' | 'SW' | 'SE'] += 1;
      quadDangerTotal += 1;
    }

    // Closest non-death miss timestamp
    if (!isLast && m.nearestDist > 0 && m.nearestDist < closestMissGap) {
      closestMissGap = m.nearestDist;
      closestMissTime = sn.t;
    }

    // Longest optimal decision streak
    const wpNow = sn.winProb ?? evalToWinProb(sn.evalScore);
    const aligned = m.engineAlign === null ? m.openLanes >= 5 : m.engineAlign >= 0.45;
    if (!isLast && (aligned || wpNow >= 72) && m.openLanes >= 4) {
      currentStreak += 1;
      if (currentStreak > optimalDecisionStreak) optimalDecisionStreak = currentStreak;
    } else {
      currentStreak = 0;
    }
  }

  // Calm vs Pressure key split (real reaction delta under cognitive load)
  let calmKeySum = 0;
  let calmKeyCount = 0;
  let pressureKeySum = 0;
  let pressureKeyCount = 0;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.type !== 'key_hit' || !ev.value || ev.value <= 0) continue;
    const idx = clamp(ev.snapshotIndex, 0, Math.max(0, metrics.length - 1));
    const fm = metrics[idx];
    if (fm && (fm.localThreats >= 2 || fm.nearestDist <= 68 || fm.openLanes <= 3)) {
      pressureKeySum += ev.value;
      pressureKeyCount += 1;
    } else {
      calmKeySum += ev.value;
      calmKeyCount += 1;
    }
  }
  const calmKeyAvgMs = calmKeyCount > 0 ? Math.round(calmKeySum / calmKeyCount) : null;
  const pressureKeyAvgMs = pressureKeyCount > 0 ? Math.round(pressureKeySum / pressureKeyCount) : null;

  // Quadrant bias summary
  let quadrantBias: DeepRunTelemetry['quadrantBias'] = 'Balanced';
  let quadrantBiasPct = 25;
  if (quadDangerTotal >= 8) {
    const entries = (Object.entries(quadDanger) as ['NW' | 'NE' | 'SW' | 'SE', number][]).sort(
      (a, b) => b[1] - a[1],
    );
    const share = Math.round((entries[0][1] / quadDangerTotal) * 100);
    if (share >= 36) {
      quadrantBias = entries[0][0];
      quadrantBiasPct = share;
    } else {
      quadrantBiasPct = share;
    }
  }

  const deepStats: DeepRunTelemetry = {
    totalDistancePx: Math.round(totalDistancePx),
    avgSpeedPxS: snapshots.length > 0 ? Math.round(speedSum / snapshots.length) : 0,
    peakSpeedPxS: Math.round(peakSpeedPxS),
    directionReversals,
    microFreezeCount,
    freezeTimePct: snapshots.length > 0 ? Math.round((freezeFrames / snapshots.length) * 100) : 0,
    panicJitterScore:
      jitterSamples >= 3
        ? clamp(Math.round((jitterAccum / jitterSamples) * 46), 0, 100)
        : 0,
    minTimeToCollisionSec:
      minTimeToCollisionSec !== null ? Number(minTimeToCollisionSec.toFixed(2)) : null,
    avgMinTtcSec:
      minTtcCount > 0 ? Number((minTtcSum / minTtcCount).toFixed(2)) : null,
    blindsideSharePct:
      totalCloseApproaches > 0 ? Math.round((blindsideClose / totalCloseApproaches) * 100) : 0,
    centerControlPct:
      snapshots.length > 0 ? Math.round((centerFrames / snapshots.length) * 100) : 0,
    quadrantBias,
    quadrantBiasPct,
    optimalDecisionStreak,
    wpVolatility: Number((sumAbsWpDelta / runDur).toFixed(1)),
    latePanicRatioPct:
      totalNegWpDelta > 0.5 ? Math.round((lateNegWpDelta / totalNegWpDelta) * 100) : 0,
    closestMissTime: closestMissTime !== null ? Number(closestMissTime.toFixed(2)) : null,
    calmKeyAvgMs,
    pressureKeyAvgMs,
  };

  // ===== ENRICH EVERY CURATED MOMENT WITH REAL FORENSIC TELEMETRY =====
  for (let i = 0; i < curated.length; i++) {
    const cm = curated[i];
    const sn = snapshots[cm.snapshotIndex];
    const fm = metrics[cm.snapshotIndex];
    if (!sn || !fm) continue;

    cm.playerSpeedPxS = Math.round(fm.playerSpeed);
    cm.engineBestLabel = fm.engine.label;
    cm.engineGapPx = Math.round(fm.engine.futureClearPx);

    const targetBall =
      (cm.killerId !== undefined ? sn.balls.find((b) => b.id === cm.killerId) : undefined) ??
      (cm.focusBallId !== undefined ? sn.balls.find((b) => b.id === cm.focusBallId) : undefined) ??
      fm.nearestBall;

    if (targetBall) {
      const ttc = computeTtcForBall(sn, targetBall, fm.playerVx, fm.playerVy);
      if (ttc !== null) cm.ttcSec = Number(ttc.toFixed(2));
      cm.approachKind = classifyApproach(sn, targetBall, fm.playerVx, fm.playerVy).kind;
    }
  }

  // ===== KO POINT-OF-NO-RETURN FORENSICS =====
  let deathForensics: DeathForensics | null = null;
  if (deathEv && snapshots.length >= 2) {
    const deathIdx = clamp(deathEv.snapshotIndex, 0, snapshots.length - 1);
    const dSnap = snapshots[deathIdx];
    const dMet = metrics[deathIdx];
    const killerBall =
      (killerBallId !== undefined ? dSnap.balls.find((b) => b.id === killerBallId) : undefined) ??
      dMet.nearestBall;

    // Walk backward up to 2.2s to find the last instant with a truly escapable Best Line (>= 18px future clearance)
    let ponrIdx = Math.max(0, deathIdx - 1);
    for (let k = deathIdx - 1; k >= 0; k--) {
      if (dSnap.t - snapshots[k].t > 2.2) break;
      if (metrics[k].engine.futureClearPx >= 18) {
        ponrIdx = k;
        break;
      }
    }
    const ponrSnap = snapshots[ponrIdx];
    const ponrMet = metrics[ponrIdx];
    const ponrSec = Number(Math.max(0.05, dSnap.t - ponrSnap.t).toFixed(2));

    // Longest near-stationary freeze inside final 1.2s
    let maxFreezeFrames = 0;
    let curFreeze = 0;
    for (let k = Math.max(0, deathIdx - 24); k <= deathIdx; k++) {
      if (metrics[k].playerSpeed < 35) {
        curFreeze += 1;
        if (curFreeze > maxFreezeFrames) maxFreezeFrames = curFreeze;
      } else {
        curFreeze = 0;
      }
    }
    const freezeMs = Math.round(maxFreezeFrames * 50);

    const kSpeed = killerBall ? Math.round(Math.hypot(killerBall.vx ?? 0, killerBall.vy ?? 0)) : 0;
    const app = killerBall
      ? classifyApproach(dSnap, killerBall, dMet.playerVx, dMet.playerVy)
      : { kind: 'Cross' as ApproachKind, angleDeg: 90 };
    const kName = killerBall ? ARCH_NAMES[killerBall.arch] : 'Hazard';

    // Counterfactual survival WP estimate from the PONR Best Line clearance
    const cfClear = Math.max(0, Math.round(ponrMet.engine.futureClearPx));
    const cfEval = clamp(ponrMet.evalScore + Math.min(34, cfClear * 0.52), -85, 88);
    const cfWp = Number(evalToWinProb(cfEval).toFixed(1));

    const chainParts: string[] = [];
    if (dMet.wallDist < 58) chainParts.push('Wall pinch');
    else if (dMet.openLanes <= 2) chainParts.push('Lane collapse');
    else if (dMet.oppositePinch) chainParts.push('Cross-pinch');
    else chainParts.push(`${dMet.localThreats}-threat squeeze`);

    chainParts.push(`missed ${ponrMet.engine.label} (${ponrSec.toFixed(2)}s prior)`);
    if (freezeMs >= 200) chainParts.push(`${freezeMs}ms freeze`);
    chainParts.push(
      killerBall
        ? `${app.kind.toLowerCase()} ${kName}${kSpeed > 0 ? ` @ ${kSpeed} px/s` : ''}`
        : failLabel.toLowerCase(),
    );

    deathForensics = {
      deathTime: Number(dSnap.t.toFixed(2)),
      pointOfNoReturnSec: ponrSec,
      pointOfNoReturnT: Number(ponrSnap.t.toFixed(2)),
      killerArch: killerBall?.arch ?? null,
      killerName: kName,
      killerSpeedPxS: kSpeed,
      approachKind: app.kind,
      approachAngleDeg: app.angleDeg,
      freezeMs,
      counterfactualLabel: ponrMet.engine.label,
      counterfactualClearPx: cfClear,
      counterfactualWp: cfWp,
      causalChain: chainParts.join(' → '),
    };
  }

  // ===== AUTO-DETECTED HIDDEN BEHAVIORAL PATTERNS (max 4, real jump targets!) =====
  const patterns: ForensicPattern[] = [];

  if (deepStats.blindsideSharePct >= 34 && totalCloseApproaches >= 4) {
    patterns.push({
      id: 'blindside-drift',
      title: 'Blindside Drift',
      detail: `${deepStats.blindsideSharePct}% of close threats entered from behind your travel vector.`,
      metric: `${deepStats.blindsideSharePct}% rear`,
      t: blindsideWorstTime ?? undefined,
      tone: 'warn',
    });
  }

  if (deepStats.microFreezeCount >= 2 && deepStats.freezeTimePct >= 6) {
    patterns.push({
      id: 'micro-freeze',
      title: 'Micro-Freezes Detected',
      detail: `Paused ${deepStats.microFreezeCount}× while threats sat inside 155px (${deepStats.freezeTimePct}% of active time).`,
      metric: `${deepStats.microFreezeCount}× pause`,
      t: freezeTriggerTime ?? undefined,
      tone: 'warn',
    });
  }

  if (deepStats.latePanicRatioPct >= 52 && totalNegWpDelta >= 12) {
    patterns.push({
      id: 'late-collapse',
      title: 'Late ΔWP Cascade',
      detail: `${deepStats.latePanicRatioPct}% of your entire win-probability loss happened in the final 2.0s.`,
      metric: `${deepStats.latePanicRatioPct}% late`,
      t: deathForensics?.pointOfNoReturnT ?? (snapshots.length > 0 ? Math.max(0, endT - 1.8) : undefined),
      tone: 'warn',
    });
  }

  if (deepStats.quadrantBias !== 'Balanced' && deepStats.quadrantBiasPct >= 40) {
    patterns.push({
      id: 'quadrant-bias',
      title: `${deepStats.quadrantBias} Quadrant Gravity`,
      detail: `Under pressure, you drifted into the ${deepStats.quadrantBias} sector ${deepStats.quadrantBiasPct}% of the time.`,
      metric: `${deepStats.quadrantBias} ${deepStats.quadrantBiasPct}%`,
      tone: 'neutral',
    });
  }

  if (deepStats.panicJitterScore >= 58) {
    patterns.push({
      id: 'steering-jitter',
      title: 'High Steering Jitter',
      detail: `Sharp oscillation spikes inside 105px cut exit momentum. Smoother arcs open extra lanes.`,
      metric: `${deepStats.panicJitterScore}/100`,
      tone: 'warn',
    });
  }

  if (calmKeyAvgMs !== null && pressureKeyAvgMs !== null && calmKeyCount >= 1 && pressureKeyCount >= 1) {
    const diffMs = pressureKeyAvgMs - calmKeyAvgMs;
    if (Math.abs(diffMs) >= 85) {
      patterns.push({
        id: 'split-hand-load',
        title: diffMs > 0 ? 'Pressure Key Drag' : 'Clutch Split-Hand Focus',
        detail:
          diffMs > 0
            ? `Keys slowed by +${diffMs}ms under close threat (${pressureKeyAvgMs}ms vs ${calmKeyAvgMs}ms calm).`
            : `Keys actually sped up ${Math.abs(diffMs)}ms under threat (${pressureKeyAvgMs}ms vs ${calmKeyAvgMs}ms calm).`,
        metric: `${diffMs > 0 ? '+' : ''}${diffMs}ms`,
        tone: diffMs > 0 ? 'warn' : 'edge',
      });
    }
  }

  if (deepStats.optimalDecisionStreak >= 24) {
    patterns.push({
      id: 'flow-streak',
      title: 'Peak Engine Flow',
      detail: `Held a ${Number((deepStats.optimalDecisionStreak * 0.05).toFixed(1))}s streak aligned with open Best Lines.`,
      metric: `${(deepStats.optimalDecisionStreak * 0.05).toFixed(1)}s`,
      tone: 'edge',
    });
  }

  if (cornerPct >= 34 && patterns.length < 4) {
    patterns.push({
      id: 'wall-gravity',
      title: 'Rail Hugging',
      detail: `Spent ${cornerPct}% of the run within 68px of arena walls — cutting available escape lanes in half.`,
      metric: `${cornerPct}% edge`,
      tone: 'neutral',
    });
  }

  const topPatterns = patterns.slice(0, 4);

  return {
    mode,
    adaptive,
    score,
    accuracy,
    avgWinProb,
    peakWinProb,
    avgWpLoss,
    ratingEstimate,
    tierName,
    map,
    failLabel,
    snapshots,
    moments: curated,
    gradeCounts,
    phases,
    coachTip,
    styleProfile,
    threatIntel,
    heatmapPoints,
    biggestRecovery,
    biggestCollapse,
    deathForensics,
    deepStats,
    patterns: topPatterns,
    stats: {
      grazes,
      zonesHit,
      keysHit,
      avgKeyMs,
      fastestKeyMs,
      wavesSurvived,
      campTriggers,
      tightestEscapePx: tightestEscapePx !== null ? Math.round(tightestEscapePx) : null,
      peakThreats,
      peakLocalThreats,
      avgOpenLanes,
      cornerPct,
      engineAlignPct,
      patientKeys,
      patientZones,
    },
  };
}
