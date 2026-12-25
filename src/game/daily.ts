import { createSeededRng, generateProceduralMap, hashString, MapKind, ProceduralMap } from './maps';
import { GameMode } from './types';

export type DailyMedal = 'none' | 'bronze' | 'silver' | 'gold';

export interface DailyChallenge {
  dateKey: string;
  displayDate: string;
  seed: number;
  title: string;
  mode: GameMode;
  zonesEnabled: boolean;
  keysEnabled: boolean;
  mapsEnabled: boolean;
  map: ProceduralMap | null;
  targets: {
    bronze: number;
    silver: number;
    gold: number;
  };
  modifiers: string[];
  ruleSummary: string;
}

const ADJECTIVES = [
  'Iron',
  'Silent',
  'Narrow',
  'Obsidian',
  'Sharp',
  'Hollow',
  'Brisk',
  'Mirror',
  'Stone',
  'Split',
  'Cobalt',
  'Stark',
  'Static',
  'Cold',
] as const;

const NOUNS = [
  'Passage',
  'Trial',
  'Gauntlet',
  'Pulse',
  'Circuit',
  'Chamber',
  'Vector',
  'Drift',
  'Cadence',
  'Cross',
  'Line',
  'Run',
  'Keep',
  'Grid',
] as const;

const DAILY_MAP_KINDS: MapKind[] = [
  'cross',
  'diamond',
  'pillars',
  'corridors',
  'octagon',
  'twin_chambers',
  'courtyard',
  'zigzag',
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPreviousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) - 1);
  return getLocalDateKey(dt);
}

export function formatDisplayDate(dateKey: string): string {
  const [, m, d] = dateKey.split('-').map(Number);
  const month = MONTHS[Math.max(0, Math.min(11, (m || 1) - 1))];
  return `${month} ${d || 1}`;
}

export function getMedalForScore(score: number, targets: DailyChallenge['targets']): DailyMedal {
  if (score >= targets.gold) return 'gold';
  if (score >= targets.silver) return 'silver';
  if (score >= targets.bronze) return 'bronze';
  return 'none';
}

export function buildDailyChallenge(dateKey: string = getLocalDateKey()): DailyChallenge {
  const seed = hashString(`splitline-daily:${dateKey}`);
  const rng = createSeededRng(seed);

  const adj = ADJECTIVES[(rng() * ADJECTIVES.length) | 0];
  const noun = NOUNS[(rng() * NOUNS.length) | 0];
  const title = `${adj} ${noun}`;

  // Mostly Max tactical mode, occasional Classic endurance day
  const mode: GameMode = rng() < 0.72 ? 'iq_max' : 'classic';

  // Ensure at least one secondary layer or map twist is active
  const mapRoll = rng();
  const mapsEnabled = mapRoll < 0.85;
  const mapKind = DAILY_MAP_KINDS[(rng() * DAILY_MAP_KINDS.length) | 0];
  const mapSeed = hashString(`splitline-daily-map:${dateKey}`);
  const map = mapsEnabled ? generateProceduralMap(mapSeed, mapKind) : null;

  let zonesEnabled = rng() < 0.65;
  let keysEnabled = rng() < 0.6;
  if (!mapsEnabled && !zonesEnabled && !keysEnabled) {
    zonesEnabled = true;
    keysEnabled = true;
  }

  // Fair tiered targets calibrated to modifier intensity
  let bronze = mode === 'classic' ? 14 : 11;
  if (zonesEnabled) bronze -= 1;
  if (keysEnabled) bronze -= 1;
  if (mapsEnabled) bronze -= 1;
  bronze = Math.max(8, bronze);

  const silver = bronze + (mode === 'classic' ? 10 : 8);
  const gold = silver + (mode === 'classic' ? 14 : 11);

  const modifiers: string[] = [mode === 'iq_max' ? 'Max' : 'Classic'];
  if (mapsEnabled && map) modifiers.push(map.name);
  else modifiers.push('Open Arena');
  if (zonesEnabled) modifiers.push('Marks');
  if (keysEnabled) modifiers.push('Keys');

  const parts: string[] = [
    mode === 'iq_max' ? 'All 9 threat types' : 'Gray spheres only',
    mapsEnabled && map ? `${map.name.toLowerCase()} layout` : 'open square arena',
  ];
  if (zonesEnabled && keysEnabled) parts.push('alternating Marks + WASD Keys');
  else if (zonesEnabled) parts.push('alternating Marks');
  else if (keysEnabled) parts.push('WASD Keys');

  return {
    dateKey,
    displayDate: formatDisplayDate(dateKey),
    seed,
    title,
    mode,
    zonesEnabled,
    keysEnabled,
    mapsEnabled,
    map,
    targets: { bronze, silver, gold },
    modifiers,
    ruleSummary: `${parts.join(', ')}. Same seeded run for everyone today.`,
  };
}
