import { AdaptiveProfile, BallArchetype } from './types';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export const ADAPTIVE_MIN_RATING = 0;
export const ADAPTIVE_MAX_RATING = 120;
export const ADAPTIVE_BASE_START = 40;
export const ADAPTIVE_TARGET_SURVIVAL = 16;

export const DEFAULT_ADAPTIVE_PROFILE: AdaptiveProfile = {
  rating: ADAPTIVE_BASE_START,
  peakRating: ADAPTIVE_BASE_START,
  emaSurvival: 0,
  sessionsCount: 0,
  recentSurvivals: [],
  lastDelta: 0,
  lastReason: 'High-pressure baseline',
};

export interface AdaptiveParams {
  speedMultiplier: number;
  spawnInterval: number;
  doubleChance: number;
  initialBalls: number;
  waveGap: number;
  unlocked: BallArchetype[];
  tierIndex: number;
  tierLabel: string;
  tierName: string;
  tierProgress: number;
}

const ADAPTIVE_BANDS: {
  min: number;
  index: number;
  label: string;
  name: string;
  unlocked: BallArchetype[];
}[] = [
  { min: 0, index: 0, label: '01', name: 'Pressure', unlocked: ['standard', 'seeker', 'weaver', 'bouncer', 'orbiter'] },
  { min: 30, index: 1, label: '02', name: 'Drive', unlocked: ['standard', 'seeker', 'weaver', 'bouncer', 'splitter', 'orbiter', 'charger'] },
  { min: 40, index: 2, label: '03', name: 'Crossfire', unlocked: ['standard', 'seeker', 'weaver', 'bouncer', 'splitter', 'sniper', 'charger', 'orbiter', 'mine'] },
  { min: 52, index: 3, label: '04', name: 'Sharp', unlocked: ['standard', 'seeker', 'weaver', 'bouncer', 'splitter', 'sniper', 'charger', 'orbiter', 'mine'] },
  { min: 66, index: 4, label: '05', name: 'Peak', unlocked: ['standard', 'seeker', 'weaver', 'bouncer', 'splitter', 'sniper', 'charger', 'orbiter', 'mine'] },
  { min: 82, index: 5, label: '06', name: 'Apex', unlocked: ['standard', 'seeker', 'weaver', 'bouncer', 'splitter', 'sniper', 'charger', 'orbiter', 'mine'] },
  { min: 98, index: 6, label: '07', name: 'Brutal', unlocked: ['standard', 'seeker', 'weaver', 'bouncer', 'splitter', 'sniper', 'charger', 'orbiter', 'mine'] },
  { min: 112, index: 7, label: '08', name: 'Limit', unlocked: ['standard', 'seeker', 'weaver', 'bouncer', 'splitter', 'sniper', 'charger', 'orbiter', 'mine'] },
];

export function createAdaptiveParamsScratch(): AdaptiveParams {
  return {
    speedMultiplier: 1,
    spawnInterval: 0.4,
    doubleChance: 0.16,
    initialBalls: 9,
    waveGap: 7.6,
    unlocked: ADAPTIVE_BANDS[0].unlocked,
    tierIndex: 0,
    tierLabel: ADAPTIVE_BANDS[0].label,
    tierName: ADAPTIVE_BANDS[0].name,
    tierProgress: 0,
  };
}

export function computeAdaptiveParamsInto(
  effectiveRating: number,
  elapsed: number,
  out: AdaptiveParams,
): AdaptiveParams {
  const r = clamp(effectiveRating, ADAPTIVE_MIN_RATING, ADAPTIVE_MAX_RATING);

  // Matches and exceeds fixed Max curve (r=40 starts at ~1.76× and escalates steeply)
  const baseSpeed = 1.0 + r * 0.0155;
  const curve = Math.pow(r / 60, 1.18) * 0.34;
  out.speedMultiplier = Math.min(3.6, baseSpeed + curve);

  const floor = 0.095;
  const start = 0.42;
  const spawnBase = floor + (start - floor) * Math.exp(-r * 0.023);
  const breath = 1 + Math.sin(elapsed * 0.55) * 0.05;
  out.spawnInterval = Math.max(floor * 0.92, spawnBase * breath);

  out.doubleChance = clamp((r - 12) / 78, 0.16, 0.58);
  out.initialBalls = Math.round(clamp(7 + r * 0.09, 9, 15));
  out.waveGap = clamp(9.4 - r * 0.055, 4.4, 7.6);

  let current = ADAPTIVE_BANDS[0];
  let next = ADAPTIVE_BANDS[1] ?? null;
  for (let i = 0; i < ADAPTIVE_BANDS.length; i++) {
    if (r >= ADAPTIVE_BANDS[i].min) {
      current = ADAPTIVE_BANDS[i];
      next = ADAPTIVE_BANDS[i + 1] ?? null;
    }
  }

  out.unlocked = current.unlocked;
  out.tierIndex = current.index;
  out.tierLabel = current.label;
  out.tierName = current.name;
  out.tierProgress = next
    ? clamp((r - current.min) / (next.min - current.min), 0, 1)
    : 1;
  return out;
}

export function computeAdaptiveParams(effectiveRating: number, elapsed: number): AdaptiveParams {
  return computeAdaptiveParamsInto(effectiveRating, elapsed, createAdaptiveParamsScratch());
}

export function pickAdaptiveArchetype(effectiveRating: number): BallArchetype {
  const r = clamp(effectiveRating, ADAPTIVE_MIN_RATING, ADAPTIVE_MAX_RATING);
  const roll = Math.random();

  if (r < 30) {
    if (roll < 0.30) return 'standard';
    if (roll < 0.48) return 'seeker';
    if (roll < 0.66) return 'weaver';
    if (roll < 0.84) return 'bouncer';
    return 'orbiter';
  }
  if (r < 40) {
    if (roll < 0.24) return 'standard';
    if (roll < 0.38) return 'seeker';
    if (roll < 0.51) return 'weaver';
    if (roll < 0.64) return 'bouncer';
    if (roll < 0.77) return 'splitter';
    if (roll < 0.89) return 'orbiter';
    return 'charger';
  }

  // Full 9-threat roster active from Level 40+
  if (roll < 0.20) return 'standard';
  if (roll < 0.32) return 'seeker';
  if (roll < 0.43) return 'weaver';
  if (roll < 0.54) return 'bouncer';
  if (roll < 0.64) return 'splitter';
  if (roll < 0.74) return 'sniper';
  if (roll < 0.83) return 'charger';
  if (roll < 0.92) return 'orbiter';
  return 'mine';
}

export function getAdaptiveWaveMaxChoices(effectiveRating: number): number {
  if (effectiveRating < 36) return 5;
  if (effectiveRating < 44) return 7;
  return 9; // Unlocks all forced-skill waves including Minefield & Ambush
}

/**
 * Unforgiving upward-ratcheting Adaptive model:
 * - Refuses to drop more than 8 levels below your peak rating.
 * - Escalates aggressively whenever you survive past 12s.
 */
export function updateAdaptiveProfile(
  profile: AdaptiveProfile,
  params: {
    survival: number;
    grazes: number;
    drillAnswered?: number;
    drillCorrect?: number;
  },
): AdaptiveProfile {
  const { survival, grazes, drillAnswered = 0, drillCorrect = 0 } = params;

  let delta = 0;
  let reason = 'Hold the line · push past 12s';

  if (survival < 6) {
    delta = -2;
    reason = 'Fast hit · slight reset only';
  } else if (survival < 11) {
    delta = -1;
    reason = 'Short run · stay sharp';
  } else if (survival < 15) {
    delta = 1 + (grazes >= 4 ? 1 : 0);
    reason = 'Solid hold · turned up pressure';
  } else if (survival <= 24) {
    delta = 3 + clamp(grazes * 0.14, 0, 1.5);
    reason = 'Beating pace · scaled harder';
  } else if (survival <= 35) {
    delta = 6 + ((survival - 24) / 11) * 3;
    reason = 'Too comfortable · spiked up';
  } else {
    delta = clamp(9.5 + (survival - 35) * 0.22, 9.5, 15);
    reason = 'Outclassed tier · forced jump';
  }

  // Reward strong dual-task accuracy with extra escalation
  if (drillAnswered >= 4) {
    const acc = drillCorrect / drillAnswered;
    if (acc >= 0.8 && survival >= 10) {
      delta += 2;
      reason = 'Sharp dual-task · forced jump';
    } else if (acc < 0.5) {
      delta -= 1;
      reason = 'Drill slipped · held pace';
    }
  }

  // Ratchet floor: never coddle a proven player below (peak - 8) or 32
  const floorRating = Math.max(32, profile.peakRating - 8);
  const nextRating = Math.round(
    clamp(Math.max(floorRating, profile.rating + delta), ADAPTIVE_MIN_RATING, ADAPTIVE_MAX_RATING),
  );
  const actualDelta = nextRating - Math.round(profile.rating);

  const prevEma = profile.sessionsCount === 0 ? survival : profile.emaSurvival;
  const emaSurvival = Number((prevEma * 0.65 + survival * 0.35).toFixed(1));
  const recentSurvivals = [survival, ...profile.recentSurvivals].slice(0, 10);

  return {
    rating: nextRating,
    peakRating: Math.max(profile.peakRating, nextRating),
    emaSurvival,
    sessionsCount: profile.sessionsCount + 1,
    recentSurvivals,
    lastDelta: actualDelta,
    lastReason: reason,
  };
}
