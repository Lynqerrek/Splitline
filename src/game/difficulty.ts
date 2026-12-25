import { BallArchetype, GameMode, TierDefinition } from './types';

export const TIERS: TierDefinition[] = [
  {
    index: 0,
    label: '01',
    name: 'Fracture',
    minTime: 0,
    unlocked: ['standard', 'seeker', 'weaver', 'bouncer', 'splitter', 'orbiter', 'charger', 'mine'],
    description: 'High starting pace with 8 active ball types.',
  },
  {
    index: 1,
    label: '02',
    name: 'Volley',
    minTime: 8,
    unlocked: ['standard', 'seeker', 'weaver', 'bouncer', 'splitter', 'sniper', 'charger', 'orbiter', 'mine'],
    description: 'Telegraphed Sniper darts join the mix.',
  },
  {
    index: 2,
    label: '03',
    name: 'Crossfire',
    minTime: 22,
    unlocked: ['standard', 'seeker', 'weaver', 'bouncer', 'splitter', 'sniper', 'charger', 'orbiter', 'mine'],
    description: 'Tighter waves and higher speed.',
  },
  {
    index: 3,
    label: '04',
    name: 'Apex',
    minTime: 38,
    unlocked: ['standard', 'seeker', 'weaver', 'bouncer', 'splitter', 'sniper', 'charger', 'orbiter', 'mine'],
    description: 'Relentless peak-focus escalation.',
  },
];

export const CLASSIC_TIERS: TierDefinition[] = [
  { index: 0, label: '01', name: 'Swarm', minTime: 0, unlocked: ['standard'], description: 'Brisk starting pace.' },
  { index: 1, label: '02', name: 'Overdrive', minTime: 14, unlocked: ['standard'], description: 'Dense cross-angles.' },
  { index: 2, label: '03', name: 'Endurance', minTime: 32, unlocked: ['standard'], description: 'Relentless acceleration.' },
];

export interface TierProgressOut {
  tier: TierDefinition;
  progress: number;
}

export function getTierForTimeInto(
  elapsed: number,
  mode: GameMode,
  out: TierProgressOut,
): TierProgressOut {
  const list = mode === 'classic' ? CLASSIC_TIERS : TIERS;
  let current = list[0];
  let next: TierDefinition | null = list[1] ?? null;

  for (let i = 0; i < list.length; i++) {
    if (elapsed >= list[i].minTime) {
      current = list[i];
      next = list[i + 1] ?? null;
    }
  }

  out.tier = current;
  if (!next) {
    out.progress = 1;
    return out;
  }

  const span = next.minTime - current.minTime;
  const p = (elapsed - current.minTime) / span;
  out.progress = p < 0 ? 0 : p > 1 ? 1 : p;
  return out;
}

export function getTierForTime(
  elapsed: number,
  mode: GameMode,
): { tier: TierDefinition; progress: number } {
  const out: TierProgressOut = { tier: TIERS[0], progress: 0 };
  return getTierForTimeInto(elapsed, mode, out);
}

/**
 * Starts at ~40-second intensity from 0.0s and continues scaling upward.
 */
export function getSpeedMultiplier(elapsed: number, mode: GameMode): number {
  const effective = elapsed + 40;
  const base = mode === 'classic' ? 1.0 + effective * 0.017 : 1.0 + effective * 0.0145;
  const curve = Math.pow(effective / 65, 1.15) * (mode === 'classic' ? 0.35 : 0.28);
  return Math.min(3.5, base + curve);
}

/**
 * Starts at ~40-second spawn density right from 0.0s and tightens continuously.
 */
export function getSpawnInterval(elapsed: number, mode: GameMode): number {
  const effective = elapsed + 40;
  const floor = mode === 'classic' ? 0.1 : 0.12;
  const start = mode === 'classic' ? 0.36 : 0.44;
  const decay = mode === 'classic' ? 0.022 : 0.019;
  const base = floor + (start - floor) * Math.exp(-effective * decay);
  const breath = 1 + Math.sin(elapsed * 0.42) * 0.09;
  return Math.max(floor * 0.9, base * breath);
}

/**
 * Matches the ~40-second point of the escalation curve:
 * 5 archetypes live at 0s, Snipers join at 10s.
 */
export function pickArchetype(
  elapsed: number,
  mode: GameMode,
  rng: () => number = Math.random,
): BallArchetype {
  if (mode === 'classic') return 'standard';

  const r = rng();
  if (elapsed < 8) {
    if (r < 0.22) return 'standard';
    if (r < 0.35) return 'seeker';
    if (r < 0.47) return 'weaver';
    if (r < 0.59) return 'bouncer';
    if (r < 0.70) return 'splitter';
    if (r < 0.80) return 'orbiter';
    if (r < 0.90) return 'charger';
    return 'mine';
  }

  if (r < 0.19) return 'standard';
  if (r < 0.31) return 'seeker';
  if (r < 0.42) return 'weaver';
  if (r < 0.53) return 'bouncer';
  if (r < 0.63) return 'splitter';
  if (r < 0.73) return 'sniper';
  if (r < 0.82) return 'charger';
  if (r < 0.91) return 'orbiter';
  return 'mine';
}

export function calculateIqScore(params: {
  elapsed: number;
  grazes: number;
  tierIndex: number;
  dashUses: number;
  mode: GameMode;
}): number {
  const { elapsed, grazes } = params;
  return Math.round(elapsed + grazes);
}

export const ARCHETYPE_META: Record<
  Exclude<BallArchetype, 'shard'>,
  { name: string; hint: string; physics: 'bounce' | 'phase' }
> = {
  standard: {
    name: 'Drift',
    hint: 'Straight path from any angle',
    physics: 'bounce',
  },
  bouncer: {
    name: 'Bouncer',
    hint: 'Rebounds off walls & balls',
    physics: 'bounce',
  },
  splitter: {
    name: 'Splitter',
    hint: 'Splits into 3 fast shards',
    physics: 'bounce',
  },
  mine: {
    name: 'Burst',
    hint: 'Counts down, fires 6 shards',
    physics: 'bounce',
  },
  seeker: {
    name: 'Seeker',
    hint: 'Leads your velocity vector',
    physics: 'phase',
  },
  weaver: {
    name: 'Weaver',
    hint: 'Travels along a sine wave',
    physics: 'phase',
  },
  sniper: {
    name: 'Sniper',
    hint: 'Telegraphed straight dart',
    physics: 'phase',
  },
  charger: {
    name: 'Lunger',
    hint: 'Stops, locks on, lunges fast',
    physics: 'phase',
  },
  orbiter: {
    name: 'Curver',
    hint: 'Bends steadily along an arc',
    physics: 'phase',
  },
};
