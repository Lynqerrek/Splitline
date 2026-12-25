import { DEFAULT_ADAPTIVE_PROFILE } from './adaptive';
import { AdaptiveProfile, BlueQuizStats, GameMode, RunRecord, SavedStats } from './types';

const STORAGE_KEY = 'mousedash_iq_stats_v1';

function freshProfile(): AdaptiveProfile {
  return { ...DEFAULT_ADAPTIVE_PROFILE, recentSurvivals: [] };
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
      muted: Boolean(parsed.muted),
      adaptiveProfiles: {
        iq_max: sanitizeAdaptiveProfile(rawProfiles.iq_max ?? legacyProfile),
        classic: sanitizeAdaptiveProfile(rawProfiles.classic),
      },
      blueQuizStats: sanitizeBlueQuizStats(parsed.blueQuizStats),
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
