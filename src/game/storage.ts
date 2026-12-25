import { DEFAULT_ADAPTIVE_PROFILE } from './adaptive';
import { DailyMedal, getLocalDateKey, getPreviousDateKey } from './daily';
import {
  AdaptiveProfile,
  BlueQuizStats,
  DailyRecord,
  DailyStats,
  GameMode,
  RunRecord,
  SavedStats,
} from './types';

const STORAGE_KEY = 'mousedash_iq_stats_v1';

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
