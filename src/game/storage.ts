import { DEFAULT_ADAPTIVE_PROFILE } from './adaptive';
import { DailyMedal, getLocalDateKey, getPreviousDateKey } from './daily';
import { ARCHETYPE_META } from './difficulty';
import {
  AdaptiveProfile,
  BallArchetype,
  BlueQuizStats,
  DailyRecord,
  DailyStats,
  GameMode,
  NemesisEntry,
  RunRecord,
  SavedStats,
} from './types';

const STORAGE_KEY = 'mousedash_iq_stats_v1';
export const NEMESIS_WINDOW_SIZE = 11; // current run + last 10 runs

const MEDAL_RANK: Record<DailyMedal, number> = {
  none: 0,
  bronze: 1,
  silver: 2,
  gold: 3,
};

function freshProfile(): AdaptiveProfile {
  return { ...DEFAULT_ADAPTIVE_PROFILE, recentSurvivals: [] };
}

function freshDailyStats(): DailyStats {
  return {
    records: {},
    currentStreak: 0,
    bestStreak: 0,
    lastCompletedDate: null,
  };
}

function getDefaultStats(): SavedStats {
  return {
    bestScores: {
      iq_max: 0,
      classic: 0,
    },
    bestIq: {
      iq_max: 100,
      classic: 100,
    },
    bestGrazes: {
      iq_max: 0,
      classic: 0,
    },
    recentRuns: [],
    preferredMode: 'iq_max',
    adaptiveEnabled: true,
    zonesEnabled: true,
    keysEnabled: true,
    mapsEnabled: true,
    muted: false,
    adaptiveProfiles: {
      iq_max: freshProfile(),
      classic: freshProfile(),
    },
    blueQuizStats: {
      answered: 0,
      exact: 0,
      totalOffBy: 0,
      streak: 0,
      bestStreak: 0,
    },
    dailyStats: freshDailyStats(),
    nemesisHistory: [],
  };
}

function sanitizeAdaptiveProfile(raw: unknown): AdaptiveProfile {
  if (!raw || typeof raw !== 'object') return freshProfile();
  const p = raw as Partial<AdaptiveProfile>;
  return {
    rating:
      typeof p.rating === 'number' && Number.isFinite(p.rating)
        ? Math.max(0, Math.min(120, Math.round(p.rating)))
        : DEFAULT_ADAPTIVE_PROFILE.rating,
    peakRating:
      typeof p.peakRating === 'number' && Number.isFinite(p.peakRating)
        ? Math.max(0, Math.min(120, Math.round(p.peakRating)))
        : DEFAULT_ADAPTIVE_PROFILE.peakRating,
    emaSurvival: Number(p.emaSurvival) || 0,
    sessionsCount: Number(p.sessionsCount) || 0,
    recentSurvivals: Array.isArray(p.recentSurvivals)
      ? p.recentSurvivals.slice(0, 10).map((n) => Number(n) || 0)
      : [],
    lastDelta: Number(p.lastDelta) || 0,
    lastReason:
      typeof p.lastReason === 'string' && p.lastReason.length > 0
        ? p.lastReason
        : DEFAULT_ADAPTIVE_PROFILE.lastReason,
  };
}

function sanitizeBlueQuizStats(raw: unknown): BlueQuizStats {
  if (!raw || typeof raw !== 'object') {
    return { answered: 0, exact: 0, totalOffBy: 0, streak: 0, bestStreak: 0 };
  }
  const s = raw as Partial<BlueQuizStats>;
  return {
    answered: Math.max(0, Number(s.answered) || 0),
    exact: Math.max(0, Number(s.exact) || 0),
    totalOffBy: Math.max(0, Number(s.totalOffBy) || 0),
    streak: Math.max(0, Number(s.streak) || 0),
    bestStreak: Math.max(0, Number(s.bestStreak) || 0),
  };
}

const VALID_ARCHETYPES = new Set<string>([
  'standard',
  'bouncer',
  'splitter',
  'mine',
  'seeker',
  'weaver',
  'sniper',
  'charger',
  'orbiter',
  'shard',
]);

function sanitizeNemesisHistory(raw: unknown): NemesisEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: NemesisEntry[] = [];
  for (let i = 0; i < raw.length && out.length < NEMESIS_WINDOW_SIZE; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const e = item as Partial<NemesisEntry>;
    if (typeof e.causeKey !== 'string' || typeof e.label !== 'string') continue;
    const archetype =
      typeof e.archetype === 'string' && VALID_ARCHETYPES.has(e.archetype)
        ? (e.archetype as BallArchetype)
        : undefined;
    out.push({
      causeKey: e.causeKey,
      label: e.label,
      archetype,
      timestamp: Number(e.timestamp) || Date.now(),
    });
  }
  return out;
}

function sanitizeDailyStats(raw: unknown): DailyStats {
  if (!raw || typeof raw !== 'object') return freshDailyStats();
  const s = raw as Partial<DailyStats>;
  const records: Record<string, DailyRecord> = {};
  if (s.records && typeof s.records === 'object') {
    const entries = Object.entries(s.records as Record<string, unknown>).slice(-60);
    for (const [key, val] of entries) {
      if (!val || typeof val !== 'object') continue;
      const r = val as Partial<DailyRecord>;
      const medal: DailyMedal =
        r.medal === 'gold' || r.medal === 'silver' || r.medal === 'bronze' ? r.medal : 'none';
      records[key] = {
        dateKey: typeof r.dateKey === 'string' ? r.dateKey : key,
        bestScore: Math.max(0, Number(r.bestScore) || 0),
        bestGrazes: Math.max(0, Number(r.bestGrazes) || 0),
        attempts: Math.max(0, Number(r.attempts) || 0),
        completed: Boolean(r.completed),
        medal,
        lastPlayedAt: Number(r.lastPlayedAt) || 0,
      };
    }
  }
  return {
    records,
    currentStreak: Math.max(0, Number(s.currentStreak) || 0),
    bestStreak: Math.max(0, Number(s.bestStreak) || 0),
    lastCompletedDate: typeof s.lastCompletedDate === 'string' ? s.lastCompletedDate : null,
  };
}

export function loadSavedStats(): SavedStats {
  if (typeof window === 'undefined') return getDefaultStats();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultStats();
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    const rawBestScores = (parsed.bestScores ?? {}) as Record<string, unknown>;
    const rawBestIq = (parsed.bestIq ?? {}) as Record<string, unknown>;
    const rawBestGrazes = (parsed.bestGrazes ?? {}) as Record<string, unknown>;
    const rawProfiles = (parsed.adaptiveProfiles ?? {}) as Record<string, unknown>;
    const legacyProfile = parsed.adaptiveProfile;

    const legacyMode = parsed.preferredMode;
    const preferredMode: GameMode = legacyMode === 'classic' ? 'classic' : 'iq_max';
    const adaptiveEnabled =
      typeof parsed.adaptiveEnabled === 'boolean'
        ? parsed.adaptiveEnabled
        : legacyMode === 'adaptive'
          ? true
          : false;

    const migratedMaxBest = Math.max(
      Number(rawBestScores.iq_max) || 0,
      Number(rawBestScores.adaptive) || 0,
    );
    const migratedMaxIq = Math.max(
      Number(rawBestIq.iq_max) || 100,
      Number(rawBestIq.adaptive) || 100,
    );
    const migratedMaxGrazes = Math.max(
      Number(rawBestGrazes.iq_max) || 0,
      Number(rawBestGrazes.adaptive) || 0,
    );

    const rawRuns = Array.isArray(parsed.recentRuns) ? parsed.recentRuns : [];
    const recentRuns: RunRecord[] = rawRuns.slice(0, 10).map((item) => {
      const r = item as Record<string, unknown>;
      const isLegacyAdaptive = r.mode === 'adaptive';
      const mode: GameMode = r.mode === 'classic' ? 'classic' : 'iq_max';
      return {
        id: String(r.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
        mode,
        adaptive: typeof r.adaptive === 'boolean' ? r.adaptive : isLegacyAdaptive,
        score: Number(r.score) || 0,
        iqScore: Number(r.iqScore) || 100,
        grazes: Number(r.grazes) || 0,
        tierName: typeof r.tierName === 'string' ? r.tierName : '—',
        timestamp: Number(r.timestamp) || Date.now(),
        levelAfter: typeof r.levelAfter === 'number' ? r.levelAfter : undefined,
        mapName: typeof r.mapName === 'string' ? r.mapName : undefined,
        dailyDateKey: typeof r.dailyDateKey === 'string' ? r.dailyDateKey : undefined,
      };
    });

    return {
      bestScores: {
        iq_max: migratedMaxBest,
        classic: Number(rawBestScores.classic) || 0,
      },
      bestIq: {
        iq_max: migratedMaxIq,
        classic: Number(rawBestIq.classic) || 100,
      },
      bestGrazes: {
        iq_max: migratedMaxGrazes,
        classic: Number(rawBestGrazes.classic) || 0,
      },
      recentRuns,
      preferredMode,
      adaptiveEnabled,
      zonesEnabled: typeof parsed.zonesEnabled === 'boolean' ? parsed.zonesEnabled : true,
      keysEnabled: typeof parsed.keysEnabled === 'boolean' ? parsed.keysEnabled : true,
      mapsEnabled: typeof parsed.mapsEnabled === 'boolean' ? parsed.mapsEnabled : true,
      muted: Boolean(parsed.muted),
      adaptiveProfiles: {
        iq_max: sanitizeAdaptiveProfile(rawProfiles.iq_max ?? legacyProfile),
        classic: sanitizeAdaptiveProfile(rawProfiles.classic),
      },
      blueQuizStats: sanitizeBlueQuizStats(parsed.blueQuizStats),
      dailyStats: sanitizeDailyStats(parsed.dailyStats),
      nemesisHistory: sanitizeNemesisHistory(parsed.nemesisHistory),
    };
  } catch {
    return getDefaultStats();
  }
}

export function saveStats(stats: SavedStats) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function recordRun(
  current: SavedStats,
  record: Omit<RunRecord, 'id' | 'timestamp'>,
  nextAdaptiveProfile?: AdaptiveProfile,
): { stats: SavedStats; isNewBest: boolean } {
  const mode: GameMode = record.mode;
  const isNewBest = record.score > current.bestScores[mode];
  const fullRecord: RunRecord = {
    ...record,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
  };

  const next: SavedStats = {
    ...current,
    bestScores: {
      ...current.bestScores,
      [mode]: Math.max(current.bestScores[mode], record.score),
    },
    bestIq: {
      ...current.bestIq,
      [mode]: Math.max(current.bestIq[mode], record.iqScore),
    },
    bestGrazes: {
      ...current.bestGrazes,
      [mode]: Math.max(current.bestGrazes[mode], record.grazes),
    },
    recentRuns: [fullRecord, ...current.recentRuns].slice(0, 10),
    adaptiveProfiles: nextAdaptiveProfile
      ? {
          ...current.adaptiveProfiles,
          [mode]: nextAdaptiveProfile,
        }
      : current.adaptiveProfiles,
  };

  saveStats(next);
  return { stats: next, isNewBest };
}

export interface NemesisBreakdownItem {
  causeKey: string;
  label: string;
  archetype?: BallArchetype;
  count: number;
  percent: number;
  isCurrent: boolean;
}

export function resolveNemesisCause(
  killedBy: BallArchetype | null,
  failReason: string | null,
): { causeKey: string; label: string; archetype?: BallArchetype } | null {
  if (killedBy) {
    return {
      causeKey: killedBy,
      label: killedBy === 'shard' ? 'Shard' : ARCHETYPE_META[killedBy].name,
      archetype: killedBy,
    };
  }
  if (!failReason) return null;
  const lower = failReason.toLowerCase();
  if (lower.includes('wrong key')) return { causeKey: 'wrong_key', label: 'Wrong Key' };
  if (lower.includes('missed key')) return { causeKey: 'missed_key', label: 'Missed Key' };
  if (lower.includes('blue orb')) return { causeKey: 'missed_orb', label: 'Missed Orb' };
  if (lower.includes('zone')) return { causeKey: 'missed_zone', label: 'Missed Zone' };
  return { causeKey: lower.replace(/[^a-z0-9]+/g, '_'), label: failReason };
}

export function recordNemesisDeath(
  current: SavedStats,
  killedBy: BallArchetype | null,
  failReason: string | null,
): SavedStats {
  const cause = resolveNemesisCause(killedBy, failReason);
  if (!cause) return current;
  const entry: NemesisEntry = {
    ...cause,
    timestamp: Date.now(),
  };
  const next: SavedStats = {
    ...current,
    nemesisHistory: [entry, ...current.nemesisHistory].slice(0, NEMESIS_WINDOW_SIZE),
  };
  saveStats(next);
  return next;
}

export function computeNemesisBreakdown(
  history: NemesisEntry[],
): { total: number; items: NemesisBreakdownItem[] } {
  const windowEntries = history.slice(0, NEMESIS_WINDOW_SIZE);
  const total = windowEntries.length;
  if (total === 0) return { total: 0, items: [] };

  const currentKey = windowEntries[0].causeKey;
  const map = new Map<
    string,
    { causeKey: string; label: string; archetype?: BallArchetype; count: number; lastTs: number }
  >();
  for (let i = 0; i < windowEntries.length; i++) {
    const e = windowEntries[i];
    const existing = map.get(e.causeKey);
    if (existing) {
      existing.count += 1;
      if (e.timestamp > existing.lastTs) existing.lastTs = e.timestamp;
    } else {
      map.set(e.causeKey, {
        causeKey: e.causeKey,
        label: e.label,
        archetype: e.archetype,
        count: 1,
        lastTs: e.timestamp,
      });
    }
  }

  const items: NemesisBreakdownItem[] = Array.from(map.values())
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      const aCur = a.causeKey === currentKey ? 1 : 0;
      const bCur = b.causeKey === currentKey ? 1 : 0;
      if (bCur !== aCur) return bCur - aCur;
      return b.lastTs - a.lastTs;
    })
    .map((entry) => ({
      causeKey: entry.causeKey,
      label: entry.label,
      archetype: entry.archetype,
      count: entry.count,
      percent: Math.round((entry.count / total) * 100),
      isCurrent: entry.causeKey === currentKey,
    }));

  return { total, items };
}

export function recordBlueQuizAnswer(current: SavedStats, diff: number): SavedStats {
  const prev = current.blueQuizStats;
  const isExact = diff === 0;
  const nextStreak = isExact ? prev.streak + 1 : 0;
  const next: SavedStats = {
    ...current,
    blueQuizStats: {
      answered: prev.answered + 1,
      exact: prev.exact + (isExact ? 1 : 0),
      totalOffBy: prev.totalOffBy + diff,
      streak: nextStreak,
      bestStreak: Math.max(prev.bestStreak, nextStreak),
    },
  };
  saveStats(next);
  return next;
}

export function getActiveDailyStreak(
  dailyStats: DailyStats,
  todayKey: string = getLocalDateKey(),
): number {
  if (!dailyStats.lastCompletedDate || dailyStats.currentStreak <= 0) return 0;
  const yesterdayKey = getPreviousDateKey(todayKey);
  if (
    dailyStats.lastCompletedDate === todayKey ||
    dailyStats.lastCompletedDate === yesterdayKey
  ) {
    return dailyStats.currentStreak;
  }
  return 0;
}

export function recordDailyRun(
  current: SavedStats,
  params: {
    dateKey: string;
    score: number;
    grazes: number;
    medal: DailyMedal;
    mode: GameMode;
    iqScore: number;
    tierName: string;
    mapName?: string;
    zonesHit?: number;
    keysHit?: number;
  },
): { stats: SavedStats; isNewDailyBest: boolean; newlyCompleted: boolean } {
  const prevDaily = current.dailyStats;
  const existing = prevDaily.records[params.dateKey];
  const prevBest = existing?.bestScore ?? 0;
  const isNewDailyBest = params.score > prevBest;
  const prevMedal: DailyMedal = existing?.medal ?? 'none';
  const bestMedal: DailyMedal =
    MEDAL_RANK[params.medal] >= MEDAL_RANK[prevMedal] ? params.medal : prevMedal;
  const completedNow = params.medal !== 'none';
  const newlyCompleted = completedNow && !existing?.completed;

  const updatedRecord: DailyRecord = {
    dateKey: params.dateKey,
    bestScore: Math.max(prevBest, params.score),
    bestGrazes: Math.max(existing?.bestGrazes ?? 0, params.grazes),
    attempts: (existing?.attempts ?? 0) + 1,
    completed: Boolean(existing?.completed) || completedNow,
    medal: bestMedal,
    lastPlayedAt: Date.now(),
  };

  let currentStreak = prevDaily.currentStreak;
  let lastCompletedDate = prevDaily.lastCompletedDate;
  if (newlyCompleted) {
    const yesterdayKey = getPreviousDateKey(params.dateKey);
    if (lastCompletedDate === yesterdayKey) {
      currentStreak = prevDaily.currentStreak + 1;
    } else if (lastCompletedDate !== params.dateKey) {
      currentStreak = 1;
    }
    lastCompletedDate = params.dateKey;
  }

  const nextBestStreak = Math.max(prevDaily.bestStreak, currentStreak);

  // Keep only the 60 most recent daily records
  const mergedRecords: Record<string, DailyRecord> = {
    ...prevDaily.records,
    [params.dateKey]: updatedRecord,
  };
  const keys = Object.keys(mergedRecords).sort();
  if (keys.length > 60) {
    for (let i = 0; i < keys.length - 60; i++) {
      delete mergedRecords[keys[i]];
    }
  }

  const fullRun: RunRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    mode: params.mode,
    adaptive: false,
    score: params.score,
    iqScore: params.iqScore,
    grazes: params.grazes,
    zonesHit: params.zonesHit,
    keysHit: params.keysHit,
    tierName: params.tierName,
    timestamp: Date.now(),
    mapName: params.mapName,
    dailyDateKey: params.dateKey,
  };

  const next: SavedStats = {
    ...current,
    recentRuns: [fullRun, ...current.recentRuns].slice(0, 10),
    dailyStats: {
      records: mergedRecords,
      currentStreak,
      bestStreak: nextBestStreak,
      lastCompletedDate,
    },
  };

  saveStats(next);
  return { stats: next, isNewDailyBest, newlyCompleted };
}
