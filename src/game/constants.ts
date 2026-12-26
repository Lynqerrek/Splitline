import { BallArchetype } from './types';

export const ARENA_WIDTH = 760;
export const ARENA_HEIGHT = 600;
export const PLAYER_RADIUS = 10.5;
export const DASH_DURATION = 0.22;
export const DASH_COOLDOWN = 4.5;
export const SPAWN_GRACE_DURATION = 0.55;
export const GRAZE_MARGIN = 22;
export const GRAZE_COOLDOWN_REDUCTION = 0.65;
export const HIT_FORGIVENESS = 1.6;
export const MAX_DT = 0.05;
export const TWO_PI = Math.PI * 2;
export const HALF_PI = Math.PI / 2;
export const MAX_BALL_POOL = 96;
export const EXIT_MARGIN = 95;
export const ANTI_CAMP_DIST_SQ = 56 * 56;
export const SPAWN_FAR_DIST_SQ = 220 * 220;
export const ATTRACT_SAFE_DIST_SQ = 70 * 70;
export const CROWD_RADIUS_SQ = 95 * 95;

export const FONT_SCORE = '500 14px "IBM Plex Mono", ui-monospace, monospace';
export const FONT_BANNER = '500 12px "IBM Plex Mono", ui-monospace, monospace';
export const FONT_MAP_LABEL = '500 11px "IBM Plex Mono", ui-monospace, monospace';
export const FONT_BOUNCE = '600 9px "IBM Plex Mono", monospace';
export const FONT_KEY = '700 12px "IBM Plex Mono", ui-monospace, monospace';
export const FONT_DEATH_TAG = '600 10px "IBM Plex Mono", ui-monospace, monospace';
export const FONT_DEATH_TITLE = '700 22px "Bricolage Grotesque", ui-sans-serif, system-ui, sans-serif';
export const FONT_DEATH_SCORE = '600 32px "IBM Plex Mono", ui-monospace, monospace';
export const FONT_DEATH_META = '500 9.5px "IBM Plex Mono", ui-monospace, monospace';
export const FONT_DEATH_KEY_ECHO = '700 132px "Bricolage Grotesque", ui-sans-serif, sans-serif';

export const DEATH_RECORD_STOP_AT = 2.5;
export const DEATH_SKIP_LOCK = 0.45;
export const DEATH_BEAT_HITSTOP = 0.09;
export const DEATH_BEAT_WHITE = 0.16;
export const DEATH_BEAT_BLACK = 0.29;
export const DEATH_BEAT_CRIMSON = 0.36;
export const DEATH_BEAT_NEGATIVE = 0.4;
export const DEATH_CONTINUE_REVEAL = 1.45;

export const KEY_PROMPTS = ['w', 'a', 's', 'd'] as const;
export const DASH_EMPTY: number[] = [];
export const DASH_SNIPER: number[] = [7, 6];
export const DASH_SEEKER: number[] = [4, 5];
export const DASH_GRACE: number[] = [4, 4];
export const DASH_DEATH_LINE: number[] = [4, 6];
export const DASH_DEATH_TETHER: number[] = [6, 5];
export const SHARD_OFFSETS = [-0.95, 0, 0.95] as const;
export const BOUNCE_LABELS = ['', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

// Fast integer archetype IDs eliminate string chains in hot physics & render loops
export const ARCH_STANDARD = 0;
export const ARCH_SEEKER = 1;
export const ARCH_WEAVER = 2;
export const ARCH_BOUNCER = 3;
export const ARCH_SPLITTER = 4;
export const ARCH_SNIPER = 5;
export const ARCH_CHARGER = 6;
export const ARCH_ORBITER = 7;
export const ARCH_MINE = 8;
export const ARCH_SHARD = 9;

export const ARCH_TO_ID: Record<BallArchetype, number> = {
  standard: ARCH_STANDARD,
  seeker: ARCH_SEEKER,
  weaver: ARCH_WEAVER,
  bouncer: ARCH_BOUNCER,
  splitter: ARCH_SPLITTER,
  sniper: ARCH_SNIPER,
  charger: ARCH_CHARGER,
  orbiter: ARCH_ORBITER,
  mine: ARCH_MINE,
  shard: ARCH_SHARD,
};

// 1 = solid (bounces off walls & other solid balls), 0 = phasing
export const ARCH_IS_SOLID = new Uint8Array([1, 0, 0, 1, 1, 0, 0, 0, 1, 0]);

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function distSqPointToSegment(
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
  const tRaw = ((px - ax) * abx + (py - ay) * aby) / lenSq;
  const t = tRaw < 0 ? 0 : tRaw > 1 ? 1 : tRaw;
  const dx = px - (ax + abx * t);
  const dy = py - (ay + aby * t);
  return dx * dx + dy * dy;
}

/** Single source of truth for a pulsing splitter's exact rendered & collision radius. */
export function getSplitterVisualRadius(baseRadius: number, age: number, splitAtAge: number): number {
  const timeLeft = splitAtAge - age;
  if (timeLeft < 0.45 && timeLeft > 0) {
    return baseRadius * (1 + Math.sin(age * 36) * 0.08);
  }
  return baseRadius;
}

export interface PolySweepOut {
  dist: number;
  t: number;
}

function pointInConvexQuadCCW(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
): boolean {
  const c0 = (x1 - x0) * (py - y0) - (y1 - y0) * (px - x0);
  const c1 = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
  const c2 = (x3 - x2) * (py - y2) - (y3 - y2) * (px - x2);
  const c3 = (x0 - x3) * (py - y3) - (y0 - y3) * (px - x3);
  return (c0 >= 0 && c1 >= 0 && c2 >= 0 && c3 >= 0) || (c0 <= 0 && c1 <= 0 && c2 <= 0 && c3 <= 0);
}

function distSqPointToQuadBoundary(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
): number {
  let m = distSqPointToSegment(px, py, x0, y0, x1, y1);
  const d1 = distSqPointToSegment(px, py, x1, y1, x2, y2);
  if (d1 < m) m = d1;
  const d2 = distSqPointToSegment(px, py, x2, y2, x3, y3);
  if (d2 < m) m = d2;
  const d3 = distSqPointToSegment(px, py, x3, y3, x0, y0);
  if (d3 < m) m = d3;
  return m;
}

function segIntersectT(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): number {
  const rX = bx - ax;
  const rY = by - ay;
  const sX = dx - cx;
  const sY = dy - cy;
  const denom = rX * sY - rY * sX;
  if (denom > -1e-9 && denom < 1e-9) return 2;
  const qpx = cx - ax;
  const qpy = cy - ay;
  const t = (qpx * sY - qpy * sX) / denom;
  const u = (qpx * rY - qpy * rX) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return t;
  return 2;
}

/**
 * Exact minimum Euclidean distance and earliest parameter t in [0, 1] between
 * relative point motion (ax,ay)->(bx,by) and a convex 4-vertex polygon centered at origin.
 * Because distance to a convex polygon along a segment is piecewise convex, checking
 * endpoints, edge intersections, and vertex projections is mathematically exact.
 */
export function sweptMinDistToQuadInto(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  out: PolySweepOut,
): void {
  if (pointInConvexQuadCCW(ax, ay, x0, y0, x1, y1, x2, y2, x3, y3)) {
    out.dist = 0;
    out.t = 0;
    return;
  }

  let hitT = 2;
  let t = segIntersectT(ax, ay, bx, by, x0, y0, x1, y1);
  if (t < hitT) hitT = t;
  t = segIntersectT(ax, ay, bx, by, x1, y1, x2, y2);
  if (t < hitT) hitT = t;
  t = segIntersectT(ax, ay, bx, by, x2, y2, x3, y3);
  if (t < hitT) hitT = t;
  t = segIntersectT(ax, ay, bx, by, x3, y3, x0, y0);
  if (t < hitT) hitT = t;
  if (hitT <= 1) {
    out.dist = 0;
    out.t = hitT;
    return;
  }

  let bestDSq = distSqPointToQuadBoundary(ax, ay, x0, y0, x1, y1, x2, y2, x3, y3);
  let bestT = 0;

  const endDSq = pointInConvexQuadCCW(bx, by, x0, y0, x1, y1, x2, y2, x3, y3)
    ? 0
    : distSqPointToQuadBoundary(bx, by, x0, y0, x1, y1, x2, y2, x3, y3);
  if (endDSq < bestDSq) {
    bestDSq = endDSq;
    bestT = 1;
  }

  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq > 1e-6) {
    const vxs0 = x0;
    const vys0 = y0;
    const vxs1 = x1;
    const vys1 = y1;
    const vxs2 = x2;
    const vys2 = y2;
    const vxs3 = x3;
    const vys3 = y3;

    // Project each polygon vertex onto relative motion segment and evaluate exact quad distance there
    let vt = ((vxs0 - ax) * abx + (vys0 - ay) * aby) / abLenSq;
    if (vt > 0 && vt < 1) {
      const px = ax + abx * vt;
      const py = ay + aby * vt;
      const d = distSqPointToQuadBoundary(px, py, x0, y0, x1, y1, x2, y2, x3, y3);
      if (d < bestDSq) {
        bestDSq = d;
        bestT = vt;
      }
    }
    vt = ((vxs1 - ax) * abx + (vys1 - ay) * aby) / abLenSq;
    if (vt > 0 && vt < 1) {
      const px = ax + abx * vt;
      const py = ay + aby * vt;
      const d = distSqPointToQuadBoundary(px, py, x0, y0, x1, y1, x2, y2, x3, y3);
      if (d < bestDSq) {
        bestDSq = d;
        bestT = vt;
      }
    }
    vt = ((vxs2 - ax) * abx + (vys2 - ay) * aby) / abLenSq;
    if (vt > 0 && vt < 1) {
      const px = ax + abx * vt;
      const py = ay + aby * vt;
      const d = distSqPointToQuadBoundary(px, py, x0, y0, x1, y1, x2, y2, x3, y3);
      if (d < bestDSq) {
        bestDSq = d;
        bestT = vt;
      }
    }
    vt = ((vxs3 - ax) * abx + (vys3 - ay) * aby) / abLenSq;
    if (vt > 0 && vt < 1) {
      const px = ax + abx * vt;
      const py = ay + aby * vt;
      const d = distSqPointToQuadBoundary(px, py, x0, y0, x1, y1, x2, y2, x3, y3);
      if (d < bestDSq) {
        bestDSq = d;
        bestT = vt;
      }
    }
  }

  out.dist = bestDSq > 0 ? Math.sqrt(bestDSq) : 0;
  out.t = bestT;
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

export interface DeathPalette {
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

export type OrbDeathAnim =
  | 'bisect_slice'
  | 'glass_shatter'
  | 'void_implode'
  | 'pixel_dissolve'
  | 'chromatic_glitch'
  | 'ink_splatter'
  | 'petal_scatter'
  | 'plasma_pop'
  | 'solar_eclipse'
  | 'origami_fold'
  | 'quantum_bloom'
  | 'supernova_ring'
  | 'chain_snap'
  | 'vapor_evap'
  | 'chrono_rewind'
  | 'prism_split'
  | 'magnetic_rip'
  | 'crystal_freeze'
  | 'black_hole'
  | 'meteor_impact'
  | 'portal_warp'
  | 'rune_seal'
  | 'liquid_melt'
  | 'sound_wave';

export const ORB_DEATH_ANIMS: readonly OrbDeathAnim[] = [
  'bisect_slice',
  'glass_shatter',
  'void_implode',
  'pixel_dissolve',
  'chromatic_glitch',
  'ink_splatter',
  'petal_scatter',
  'plasma_pop',
  'solar_eclipse',
  'origami_fold',
  'quantum_bloom',
  'supernova_ring',
  'chain_snap',
  'vapor_evap',
  'chrono_rewind',
  'prism_split',
  'magnetic_rip',
  'crystal_freeze',
  'black_hole',
  'meteor_impact',
  'portal_warp',
  'rune_seal',
  'liquid_melt',
  'sound_wave',
];

export const ORB_DEATH_LABELS: Record<OrbDeathAnim, string> = {
  bisect_slice: 'SLICE',
  glass_shatter: 'SHATTER',
  void_implode: 'IMPLODE',
  pixel_dissolve: 'PIXELS',
  chromatic_glitch: 'GLITCH',
  ink_splatter: 'SPLAT',
  petal_scatter: 'PETALS',
  plasma_pop: 'OVERLOAD',
  solar_eclipse: 'ECLIPSE',
  origami_fold: 'ORIGAMI',
  quantum_bloom: 'BLOOM',
  supernova_ring: 'NOVA',
  chain_snap: 'CHAINS',
  vapor_evap: 'VAPOR',
  chrono_rewind: 'REWIND',
  prism_split: 'PRISM',
  magnetic_rip: 'MAGNET',
  crystal_freeze: 'FREEZE',
  black_hole: 'SINGULAR',
  meteor_impact: 'METEOR',
  portal_warp: 'PORTAL',
  rune_seal: 'SEAL',
  liquid_melt: 'MELT',
  sound_wave: 'SONIC',
};

export type DeathFrame =
  | 'manga_focus'
  | 'vhs_crt'
  | 'cyber_hud'
  | 'gilded_cinema'
  | 'prism_neon'
  | 'shatter_glass'
  | 'lightning_cage'
  | 'sakura_ink';

export const DEATH_FRAMES: readonly DeathFrame[] = [
  'manga_focus',
  'vhs_crt',
  'cyber_hud',
  'gilded_cinema',
  'prism_neon',
  'shatter_glass',
  'lightning_cage',
  'sakura_ink',
];

export const DEATH_FRAME_LABELS: Record<DeathFrame, string> = {
  manga_focus: 'MANGA',
  vhs_crt: 'VHS',
  cyber_hud: 'HUD',
  gilded_cinema: 'NOIR',
  prism_neon: 'PRISM',
  shatter_glass: 'CRACK',
  lightning_cage: 'VOLT',
  sakura_ink: 'BRUSH',
};

export const ARRAKIS_PALETTE: DeathPalette = {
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

export const BLOOD_MOON_PALETTE: DeathPalette = {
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

export const AKATSUKI_PALETTE: DeathPalette = {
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

export const SHRINE_PALETTE: DeathPalette = {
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

export const TITAN_PALETTE: DeathPalette = {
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

export const KI_PALETTE: DeathPalette = {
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

export const DEATH_PALETTES: readonly DeathPalette[] = [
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
