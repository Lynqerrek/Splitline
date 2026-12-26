import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Calendar, ChevronLeft, ChevronRight, Download, HelpCircle, Maximize2, Minimize2, Pause, Play, RotateCcw, Shuffle, Trophy, Volume2, VolumeX, X } from 'lucide-react';
import { ArchetypeGlyph } from './components/ArchetypeGlyph';
import { MapMiniPreview } from './components/MapMiniPreview';
import { RunReviewModal } from './components/RunReviewModal';
import { DEFAULT_ADAPTIVE_PROFILE, updateAdaptiveProfile } from './game/adaptive';
import { RunAnalysis } from './game/analysis';
import { soundEngine } from './game/audio';
import {
  createNextPrompt,
  DrillMode,
  DrillPrompt,
  DrillStats,
  INITIAL_DRILL_STATS,
} from './game/cognitive';
import {
  buildDailyChallenge,
  DailyChallenge,
  DailyMedal,
  formatDisplayDate,
  getLocalDateKey,
  getMedalForScore,
  getPreviousDateKey,
} from './game/daily';
import { ARCHETYPE_META } from './game/difficulty';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  DEATH_FRAME_LABELS,
  DEATH_FRAMES,
  DEATH_STYLE_LABELS,
  DEATH_STYLES,
  DeathFrame,
  DeathStyle,
  MouseDashEngine,
  ORB_DEATH_ANIMS,
  ORB_DEATH_LABELS,
  OrbDeathAnim,
} from './game/engine';
import { RunRecorder, SavedRecording } from './game/recorder';
import {
  computeNemesisBreakdown,
  getActiveDailyStreak,
  loadSavedStats,
  recordBlueQuizAnswer,
  recordDailyRun,
  recordNemesisDeath,
  recordRun,
  saveStats,
} from './game/storage';
import { BallArchetype, GameMode, HudSnapshot, SavedStats } from './game/types';

const ARCHETYPE_ORDER: Exclude<BallArchetype, 'shard'>[] = [
  'standard',
  'bouncer',
  'splitter',
  'mine',
  'seeker',
  'weaver',
  'sniper',
  'charger',
  'orbiter',
];

const DRILL_OPTIONS: { value: DrillMode; label: string; skill: string }[] = [
  { value: 'off', label: 'Off', skill: 'Pure dodge' },
  { value: 'math', label: 'Math', skill: 'Working memory & speed' },
  { value: 'stroop', label: 'Stroop', skill: 'Attention & inhibition' },
  { value: 'recall', label: 'Recall', skill: '1-back memory' },
];

const DRILL_SKILL_BY_MODE: Record<DrillMode, string> = {
  off: 'Pure dodge',
  math: 'Working memory & speed',
  stroop: 'Attention & inhibition',
  recall: '1-back memory',
};

const ThreatKeyGrid = React.memo(function ThreatKeyGrid({
  adaptiveEnabled,
  unlockedKey,
}: {
  adaptiveEnabled: boolean;
  unlockedKey: string;
}) {
  const unlockedSet = useMemo(() => new Set(unlockedKey ? unlockedKey.split(',') : []), [unlockedKey]);
  return (
    <section className="mt-3 pt-3 border-t border-[#DCDCD7]">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-3">
        {ARCHETYPE_ORDER.map((type) => {
          const meta = ARCHETYPE_META[type];
          const active = !adaptiveEnabled || unlockedSet.has(type);
          return (
            <div
              key={type}
              className={`flex items-start gap-2 transition-opacity duration-200 ${
                active ? 'opacity-100' : 'opacity-40'
              }`}
            >
              <div className="mt-0.5">
                <ArchetypeGlyph archetype={type} size={18} />
              </div>
              <div className="min-w-0">
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <span className="text-[12px] font-semibold text-[#111111] leading-tight truncate">
                    {meta.name}
                  </span>
                  <span
                    className={`font-mono text-[9.5px] leading-none shrink-0 ${
                      meta.physics === 'phase' ? 'text-[#DC2626]' : 'text-[#6B6B68]'
                    }`}
                  >
                    {meta.physics}
                  </span>
                </div>
                <p className="text-[11px] text-[#6B6B68] leading-snug mt-0.5">
                  {meta.hint}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
});

const INITIAL_HUD: HudSnapshot = {
  state: 'TITLE_MENU',
  mode: 'iq_max',
  adaptiveEnabled: true,
  score: 0,
  bestScore: 0,
  isNewBest: false,
  tierIndex: 0,
  tierLabel: '01',
  tierName: 'Fracture',
  nextTierProgress: 0,
  grazes: 0,
  grazeStreak: 0,
  dashReady: true,
  dashCharge: 1,
  iqScore: 0,
  activeThreats: 0,
  speedMultiplier: 1.7,
  waveBanner: null,
  killedBy: null,
  failReason: null,
  deathMomentActive: false,
  muted: false,
  unlockedArchetypes: ['standard', 'seeker', 'weaver', 'bouncer', 'splitter'],
  adaptiveLevel: DEFAULT_ADAPTIVE_PROFILE.rating,
  adaptiveBaseLevel: DEFAULT_ADAPTIVE_PROFILE.rating,
  adaptiveDelta: 0,
  adaptiveReason: DEFAULT_ADAPTIVE_PROFILE.lastReason,
  zonesEnabled: true,
  zonesHit: 0,
  zonesMissed: 0,
  zoneStreak: 0,
  keysEnabled: true,
  keysHit: 0,
  keysMissed: 0,
  keysStreak: 0,
  blueBallsSpawned: 0,
  mapsEnabled: true,
  mapName: null,
  mapSeed: 0,
  dailyActive: false,
  dailyDateKey: null,
  dailyTitle: null,
  dailyTargetBronze: 0,
  dailyTargetSilver: 0,
  dailyTargetGold: 0,
};

function getMedalLabel(medal: DailyMedal): string {
  if (medal === 'gold') return 'Gold';
  if (medal === 'silver') return 'Silver';
  if (medal === 'bronze') return 'Bronze';
  return 'Unclaimed';
}

function getMedalColorClass(medal: DailyMedal): string {
  if (medal === 'gold') return 'text-[#B45309]';
  if (medal === 'silver') return 'text-[#525252]';
  if (medal === 'bronze') return 'text-[#9A3412]';
  return 'text-[#737373]';
}

function formatTime(sec: number): string {
  return `${sec.toFixed(1)}s`;
}

function getArchetypeDisplayName(archetype: BallArchetype | null): string {
  if (!archetype) return '—';
  if (archetype === 'shard') return 'Shard';
  return ARCHETYPE_META[archetype].name;
}

export default function App() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<MouseDashEngine | null>(null);
  const recorderRef = useRef<RunRecorder | null>(null);
  const lastRunLabelRef = useRef<string>('max');
  const promptIdRef = useRef(1);
  const prevSymbolRef = useRef<string | null>(null);

  const [savedStats, setSavedStats] = useState<SavedStats>(() => loadSavedStats());
  const statsRef = useRef<SavedStats>(savedStats);
  statsRef.current = savedStats;

  const [hud, setHud] = useState<HudSnapshot>(() => {
    const initialProfile = savedStats.adaptiveProfiles[savedStats.preferredMode];
    return {
      ...INITIAL_HUD,
      mode: savedStats.preferredMode,
      adaptiveEnabled: savedStats.adaptiveEnabled,
      zonesEnabled: savedStats.zonesEnabled,
      keysEnabled: savedStats.keysEnabled,
      mapsEnabled: savedStats.mapsEnabled,
      bestScore: savedStats.bestScores[savedStats.preferredMode],
      muted: savedStats.muted,
      adaptiveLevel: initialProfile.rating,
      adaptiveBaseLevel: initialProfile.rating,
      adaptiveDelta: initialProfile.lastDelta,
      adaptiveReason: initialProfile.lastReason,
    };
  });

  const hudStateRef = useRef<HudSnapshot['state']>(hud.state);
  hudStateRef.current = hud.state;

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [showDaily, setShowDaily] = useState(false);
  const [deathArchiveIndex, setDeathArchiveIndex] = useState<number | null>(null);
  const [orbArchiveIndex, setOrbArchiveIndex] = useState<number>(0);
  const [orbLabIndex, setOrbLabIndex] = useState<number | null>(null);
  const [frameArchiveIndex, setFrameArchiveIndex] = useState<number>(0);
  const [frameLabIndex, setFrameLabIndex] = useState<number | null>(null);
  const [dailyDateKey] = useState<string>(() => getLocalDateKey());
  const dailyChallenge = useMemo<DailyChallenge>(
    () => buildDailyChallenge(dailyDateKey),
    [dailyDateKey],
  );
  const dailyChallengeRef = useRef<DailyChallenge>(dailyChallenge);
  dailyChallengeRef.current = dailyChallenge;
  const [lastDailyOutcome, setLastDailyOutcome] = useState<{
    medal: DailyMedal;
    isNewBest: boolean;
    newlyCompleted: boolean;
  } | null>(null);
  const [drillMode, setDrillMode] = useState<DrillMode>('off');
  const [drillPrompt, setDrillPrompt] = useState<DrillPrompt | null>(null);
  const [drillStats, setDrillStats] = useState<DrillStats>(INITIAL_DRILL_STATS);
  const [lastRecording, setLastRecording] = useState<SavedRecording | null>(null);
  const [isSavingVideo, setIsSavingVideo] = useState(false);
  const [videoExt, setVideoExt] = useState<'mp4' | 'webm'>('mp4');
  const [canRecordVideo, setCanRecordVideo] = useState(false);
  const [quizInput, setQuizInput] = useState('');
  const [quizResult, setQuizResult] = useState<{ guess: number; actual: number; diff: number } | null>(null);
  const [quizSkipped, setQuizSkipped] = useState(false);
  const [lastRunAnalysis, setLastRunAnalysis] = useState<RunAnalysis | null>(null);
  const [showReview, setShowReview] = useState(false);
  const quizInputRef = useRef<HTMLInputElement | null>(null);

  const drillModeRef = useRef<DrillMode>(drillMode);
  drillModeRef.current = drillMode;
  const drillPromptRef = useRef<DrillPrompt | null>(drillPrompt);
  drillPromptRef.current = drillPrompt;
  const drillStatsRef = useRef<DrillStats>(drillStats);
  drillStatsRef.current = drillStats;

  const showBlueQuiz =
    hud.state === 'GAME_OVER' && !hud.deathMomentActive && hud.blueBallsSpawned > 0 && !quizSkipped;
  const quizPending = showBlueQuiz && quizResult === null;

  useEffect(() => {
    if (!quizPending) return;
    const id = window.setTimeout(() => {
      quizInputRef.current?.focus({ preventScroll: true });
    }, 40);
    return () => window.clearTimeout(id);
  }, [quizPending]);

  useEffect(() => {
    soundEngine.setMuted(savedStats.muted);
  }, [savedStats.muted]);

  // Sync native fullscreen changes (e.g. pressing Esc)
  useEffect(() => {
    const onFullscreenChange = () => {
      if (document.fullscreenElement) {
        setIsFullscreen(true);
      } else {
        setIsFullscreen(false);
      }
      engineRef.current?.configureCanvasSize();
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const resetDrillSession = useCallback((mode: DrillMode) => {
    prevSymbolRef.current = null;
    setDrillStats(INITIAL_DRILL_STATS);
    if (mode === 'off') {
      setDrillPrompt(null);
      return;
    }
    const { prompt, nextSymbol } = createNextPrompt(mode, promptIdRef.current++, 0, null);
    prevSymbolRef.current = nextSymbol;
    setDrillPrompt(prompt);
  }, []);

  const handleDrillModeChange = useCallback(
    (mode: DrillMode) => {
      setDrillMode(mode);
      if (hud.state === 'PLAYING') {
        resetDrillSession(mode);
      } else {
        prevSymbolRef.current = null;
        setDrillStats(INITIAL_DRILL_STATS);
        setDrillPrompt(null);
      }
    },
    [hud.state, resetDrillSession],
  );

  const handleDrillAnswer = useCallback(
    (choice: 'left' | 'right') => {
      const currentPrompt = drillPromptRef.current;
      const mode = drillModeRef.current;
      if (!currentPrompt || mode === 'off') return;

      const reactionMs = Math.round(performance.now() - currentPrompt.shownAt);
      const isBaseline = Boolean(currentPrompt.isBaseline);
      const isCorrect = choice === currentPrompt.expected;

      let nextStreak = drillStatsRef.current.streak;
      if (!isBaseline) {
        nextStreak = isCorrect ? nextStreak + 1 : 0;
        engineRef.current?.notifyDrillFeedback(isCorrect);
        setDrillStats((prev) => ({
          answered: prev.answered + 1,
          correct: prev.correct + (isCorrect ? 1 : 0),
          streak: isCorrect ? prev.streak + 1 : 0,
          totalReactionMs: prev.totalReactionMs + reactionMs,
          lastResult: isCorrect ? 'correct' : 'wrong',
        }));
      }

      const { prompt, nextSymbol } = createNextPrompt(
        mode,
        promptIdRef.current++,
        nextStreak,
        prevSymbolRef.current,
      );
      prevSymbolRef.current = nextSymbol;
      setDrillPrompt(prompt);
    },
    [],
  );

  const toggleFullscreen = useCallback(async () => {
    const el = rootRef.current;
    if (!el) return;

    if (!isFullscreen) {
      try {
        if (el.requestFullscreen) {
          await el.requestFullscreen();
          setIsFullscreen(true);
        } else {
          setIsFullscreen(true);
        }
      } catch {
        // Fallback cleanly to full-viewport CSS mode inside restricted iframes
        setIsFullscreen(true);
      }
    } else {
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
        }
      } catch {
        // Ignore exit error
      }
      setIsFullscreen(false);
    }
    window.setTimeout(() => engineRef.current?.configureCanvasSize(), 40);
  }, [isFullscreen]);

  // Mount canvas engine once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new MouseDashEngine(
      canvas,
      {
        onHudUpdate: (snapshot) => {
          setHud(snapshot);
        },
        onFrameRendered: (dt) => {
          recorderRef.current?.captureFrame(dt);
        },
        onDeathMomentComplete: (finalScore) => {
          recorderRef.current?.stopWithTail(finalScore, 350);
        },
        onGameOver: (summary) => {
          setLastRunAnalysis(engine.getLastRunAnalysis());
          const currentStats = statsRef.current;

          if (summary.dailyDateKey) {
            const challenge = dailyChallengeRef.current;
            const medal = getMedalForScore(summary.score, challenge.targets);
            const { stats, isNewDailyBest, newlyCompleted } = recordDailyRun(currentStats, {
              dateKey: summary.dailyDateKey,
              score: summary.score,
              grazes: summary.grazes,
              medal,
              mode: summary.mode,
              iqScore: summary.iqScore,
              tierName: summary.tierName,
              mapName: summary.mapName ?? undefined,
              zonesHit: summary.zonesHit,
              keysHit: summary.keysHit,
            });
            const withNemesis = recordNemesisDeath(stats, summary.killedBy, summary.failReason);
            setLastDailyOutcome({
              medal,
              isNewBest: isNewDailyBest,
              newlyCompleted,
            });
            setSavedStats(withNemesis);
            lastRunLabelRef.current = `daily-${summary.dailyDateKey}`;
            return;
          }

          setLastDailyOutcome(null);
          const nextAdaptive = summary.adaptive
            ? updateAdaptiveProfile(currentStats.adaptiveProfiles[summary.mode], {
                survival: summary.score,
                grazes: summary.grazes,
                drillAnswered: drillStatsRef.current.answered,
                drillCorrect: drillStatsRef.current.correct,
              })
            : undefined;

          const { stats } = recordRun(
            currentStats,
            {
              mode: summary.mode,
              adaptive: summary.adaptive,
              score: summary.score,
              iqScore: summary.iqScore,
              grazes: summary.grazes,
              zonesHit: summary.zonesHit,
              keysHit: summary.keysHit,
              tierName: summary.tierName,
              levelAfter: nextAdaptive?.rating,
              mapName: summary.mapName ?? undefined,
            },
            nextAdaptive,
          );
          const withNemesis = recordNemesisDeath(stats, summary.killedBy, summary.failReason);
          setSavedStats(withNemesis);
          engine.setBestScores(withNemesis.bestScores);
          if (nextAdaptive) {
            engine.setAdaptiveProfile(nextAdaptive);
          }
          lastRunLabelRef.current =
            (summary.mode === 'iq_max' ? 'max' : 'classic') +
            (summary.adaptive ? '-adaptive' : '');
        },
      },
      statsRef.current.preferredMode,
      statsRef.current.adaptiveEnabled,
      statsRef.current.zonesEnabled,
      statsRef.current.keysEnabled,
      statsRef.current.mapsEnabled,
      statsRef.current.bestScores,
      statsRef.current.adaptiveProfiles[statsRef.current.preferredMode],
    );

    const recorder = new RunRecorder(canvas, (rec, saving) => {
      setLastRecording(rec);
      setIsSavingVideo(saving);
    });
    recorderRef.current = recorder;
    setCanRecordVideo(recorder.isSupported());
    setVideoExt(recorder.getExtension());

    engineRef.current = engine;
    engine.startLoop();

    const handleResize = () => engine.configureCanvasSize();
    const handleScroll = () => engine.invalidateBounds();
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => engine.invalidateBounds())
        : null;
    resizeObserver?.observe(canvas);

    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll);
      recorder.dispose();
      recorderRef.current = null;
      engine.stopLoop();
      engineRef.current = null;
    };
  }, []);

  const handleStart = useCallback(() => {
    setDeathArchiveIndex(null);
    setShowReview(false);
    setLastRunAnalysis(null);
    setQuizInput('');
    setQuizResult(null);
    setQuizSkipped(false);
    setLastDailyOutcome(null);
    resetDrillSession(drillModeRef.current);
    engineRef.current?.startGame();
    recorderRef.current?.start();
  }, [resetDrillSession]);

  const handleStartDaily = useCallback(() => {
    setDeathArchiveIndex(null);
    setShowDaily(false);
    setShowReview(false);
    setLastRunAnalysis(null);
    setQuizInput('');
    setQuizResult(null);
    setQuizSkipped(false);
    setLastDailyOutcome(null);
    resetDrillSession('off');
    setDrillMode('off');
    engineRef.current?.startDailyChallenge(dailyChallengeRef.current);
    recorderRef.current?.start();
  }, [resetDrillSession]);

  const handleTogglePause = useCallback(() => {
    const prevState = hudStateRef.current;
    engineRef.current?.togglePause();
    if (prevState === 'PLAYING') {
      recorderRef.current?.pause();
    } else if (prevState === 'PAUSED') {
      recorderRef.current?.resume();
    }
  }, []);

  const handleReturnTitle = useCallback(() => {
    setDeathArchiveIndex(null);
    setOrbLabIndex(null);
    setFrameLabIndex(null);
    setShowReview(false);
    setLastRunAnalysis(null);
    setQuizInput('');
    setQuizResult(null);
    setQuizSkipped(false);
    setLastDailyOutcome(null);
    setDrillPrompt(null);
    recorderRef.current?.abort();
    engineRef.current?.returnToTitle();
  }, []);

  const handleOpenOrbLab = useCallback(
    (orbIdx?: number) => {
      const target = orbIdx ?? orbLabIndex ?? orbArchiveIndex;
      const wrapped =
        ((target % ORB_DEATH_ANIMS.length) + ORB_DEATH_ANIMS.length) % ORB_DEATH_ANIMS.length;
      setDeathArchiveIndex(null);
      setFrameLabIndex(null);
      setOrbLabIndex(wrapped);
      setOrbArchiveIndex(wrapped);
      setShowGuide(false);
      setShowDaily(false);
      recorderRef.current?.abort();
      engineRef.current?.previewOrbDeath(ORB_DEATH_ANIMS[wrapped]);
      canvasRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
    [orbLabIndex, orbArchiveIndex],
  );

  const handleStepOrbLab = useCallback(
    (delta: number) => {
      if (orbLabIndex === null) return;
      handleOpenOrbLab(orbLabIndex + delta);
    },
    [orbLabIndex, handleOpenOrbLab],
  );

  const handleExitOrbLab = useCallback(() => {
    setOrbLabIndex(null);
    engineRef.current?.returnToTitle();
  }, []);

  const handleOpenFrameLab = useCallback(
    (frameIdx?: number) => {
      const target = frameIdx ?? frameLabIndex ?? frameArchiveIndex;
      const wrapped =
        ((target % DEATH_FRAMES.length) + DEATH_FRAMES.length) % DEATH_FRAMES.length;
      setDeathArchiveIndex(null);
      setOrbLabIndex(null);
      setFrameLabIndex(wrapped);
      setFrameArchiveIndex(wrapped);
      setShowGuide(false);
      setShowDaily(false);
      recorderRef.current?.abort();
      engineRef.current?.previewDeathFrame(DEATH_FRAMES[wrapped]);
      canvasRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
    [frameLabIndex, frameArchiveIndex],
  );

  const handleStepFrameLab = useCallback(
    (delta: number) => {
      if (frameLabIndex === null) return;
      handleOpenFrameLab(frameLabIndex + delta);
    },
    [frameLabIndex, handleOpenFrameLab],
  );

  const handleExitFrameLab = useCallback(() => {
    setFrameLabIndex(null);
    engineRef.current?.returnToTitle();
  }, []);

  const handleOpenArchiveIndex = useCallback(
    (idx: number, orbIdx?: number, frameIdx?: number) => {
      soundEngine.unlock();
      const wrapped = ((idx % DEATH_STYLES.length) + DEATH_STYLES.length) % DEATH_STYLES.length;
      const targetOrbIdx = orbIdx ?? orbArchiveIndex;
      const wrappedOrb =
        ((targetOrbIdx % ORB_DEATH_ANIMS.length) + ORB_DEATH_ANIMS.length) %
        ORB_DEATH_ANIMS.length;
      const targetFrameIdx = frameIdx ?? frameArchiveIndex;
      const wrappedFrame =
        ((targetFrameIdx % DEATH_FRAMES.length) + DEATH_FRAMES.length) % DEATH_FRAMES.length;
      setOrbLabIndex(null);
      setFrameLabIndex(null);
      setDeathArchiveIndex(wrapped);
      setOrbArchiveIndex(wrappedOrb);
      setFrameArchiveIndex(wrappedFrame);
      setShowGuide(false);
      setShowDaily(false);
      recorderRef.current?.abort();
      const style: DeathStyle = DEATH_STYLES[wrapped];
      const orbAnim: OrbDeathAnim = ORB_DEATH_ANIMS[wrappedOrb];
      const frame: DeathFrame = DEATH_FRAMES[wrappedFrame];
      engineRef.current?.previewDeathStyle(style, orbAnim, frame);
      canvasRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
    [orbArchiveIndex, frameArchiveIndex],
  );

  const handleSelectOrbArchive = useCallback(
    (orbIdx: number) => {
      handleOpenArchiveIndex(deathArchiveIndex ?? 0, orbIdx, frameArchiveIndex);
    },
    [deathArchiveIndex, frameArchiveIndex, handleOpenArchiveIndex],
  );

  const handleSelectFrameArchive = useCallback(
    (frameIdx: number) => {
      handleOpenArchiveIndex(deathArchiveIndex ?? 0, orbArchiveIndex, frameIdx);
    },
    [deathArchiveIndex, orbArchiveIndex, handleOpenArchiveIndex],
  );

  const handleStepArchive = useCallback(
    (delta: number) => {
      if (deathArchiveIndex === null) return;
      handleOpenArchiveIndex(deathArchiveIndex + delta);
    },
    [deathArchiveIndex, handleOpenArchiveIndex],
  );

  const handleStepOrbArchive = useCallback(
    (delta: number) => {
      if (deathArchiveIndex === null) return;
      handleOpenArchiveIndex(deathArchiveIndex, orbArchiveIndex + delta, frameArchiveIndex);
    },
    [deathArchiveIndex, orbArchiveIndex, frameArchiveIndex, handleOpenArchiveIndex],
  );

  const handleReplayArchive = useCallback(() => {
    if (deathArchiveIndex === null) return;
    handleOpenArchiveIndex(deathArchiveIndex, orbArchiveIndex, frameArchiveIndex);
  }, [deathArchiveIndex, orbArchiveIndex, frameArchiveIndex, handleOpenArchiveIndex]);

  const handleExitArchive = useCallback(() => {
    setDeathArchiveIndex(null);
    engineRef.current?.returnToTitle();
  }, []);

  const handleQuizSubmit = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault();
      if (hud.state !== 'GAME_OVER' || hud.blueBallsSpawned <= 0 || quizResult !== null) return;
      const trimmed = quizInput.trim();
      if (trimmed === '') return;
      const parsed = Math.max(0, Math.round(Number(trimmed)));
      if (!Number.isFinite(parsed)) return;
      const actual = hud.blueBallsSpawned;
      const diff = Math.abs(parsed - actual);
      setQuizResult({ guess: parsed, actual, diff });
      setSavedStats((prev) => recordBlueQuizAnswer(prev, diff));
      quizInputRef.current?.blur();
    },
    [hud.state, hud.blueBallsSpawned, quizInput, quizResult],
  );

  const handleQuizSkip = useCallback(() => {
    setQuizSkipped(true);
    quizInputRef.current?.blur();
  }, []);

  const handleSaveLastRun = useCallback(() => {
    recorderRef.current?.downloadLastRun(lastRunLabelRef.current);
  }, []);

  const handleModeChange = useCallback((mode: GameMode) => {
    setSavedStats((prev) => {
      const next: SavedStats = { ...prev, preferredMode: mode };
      saveStats(next);
      engineRef.current?.setAdaptiveProfile(next.adaptiveProfiles[mode]);
      return next;
    });
    engineRef.current?.setMode(mode);
  }, []);

  const handleToggleAdaptive = useCallback(() => {
    setSavedStats((prev) => {
      const nextEnabled = !prev.adaptiveEnabled;
      const next: SavedStats = { ...prev, adaptiveEnabled: nextEnabled };
      saveStats(next);
      engineRef.current?.setAdaptiveEnabled(nextEnabled);
      return next;
    });
  }, []);

  const handleToggleZones = useCallback(() => {
    setSavedStats((prev) => {
      const nextEnabled = !prev.zonesEnabled;
      const next: SavedStats = { ...prev, zonesEnabled: nextEnabled };
      saveStats(next);
      engineRef.current?.setZonesEnabled(nextEnabled);
      return next;
    });
  }, []);

  const handleToggleKeys = useCallback(() => {
    setSavedStats((prev) => {
      const nextEnabled = !prev.keysEnabled;
      const next: SavedStats = { ...prev, keysEnabled: nextEnabled };
      saveStats(next);
      engineRef.current?.setKeysEnabled(nextEnabled);
      return next;
    });
  }, []);

  const handleToggleMaps = useCallback(() => {
    setSavedStats((prev) => {
      const nextEnabled = !prev.mapsEnabled;
      const next: SavedStats = { ...prev, mapsEnabled: nextEnabled };
      saveStats(next);
      engineRef.current?.setMapsEnabled(nextEnabled);
      return next;
    });
  }, []);

  const handleRerollMap = useCallback(() => {
    engineRef.current?.rerollMap();
  }, []);

  const handleResetAdaptive = useCallback(() => {
    const fresh = { ...DEFAULT_ADAPTIVE_PROFILE, recentSurvivals: [] };
    setSavedStats((prev) => {
      const next: SavedStats = {
        ...prev,
        adaptiveProfiles: {
          ...prev.adaptiveProfiles,
          [hud.mode]: fresh,
        },
      };
      saveStats(next);
      return next;
    });
    engineRef.current?.setAdaptiveProfile(fresh);
  }, [hud.mode]);

  const handleToggleMute = useCallback(() => {
    setSavedStats((prev) => {
      const nextMuted = !prev.muted;
      soundEngine.setMuted(nextMuted);
      const next: SavedStats = { ...prev, muted: nextMuted };
      saveStats(next);
      setHud((h) => ({ ...h, muted: nextMuted }));
      return next;
    });
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const target = e.target as HTMLElement | null;
      const isInputFocused = target?.tagName === 'INPUT';

      if (
        !isInputFocused &&
        (e.code === 'Space' ||
          key === 'arrowup' ||
          key === 'arrowdown' ||
          key === 'arrowleft' ||
          key === 'arrowright')
      ) {
        e.preventDefault();
      }

      if (showReview) {
        return;
      }

      if (key === 'escape' && showGuide) {
        setShowGuide(false);
        return;
      }

      if (key === 'escape' && showDaily) {
        setShowDaily(false);
        return;
      }

      if (frameLabIndex !== null) {
        if (key === 'arrowleft' || key === 'a' || key === 'arrowup' || key === 'w') {
          e.preventDefault();
          handleStepFrameLab(-1);
        } else if (key === 'arrowright' || key === 'd' || key === 'arrowdown' || key === 's') {
          e.preventDefault();
          handleStepFrameLab(1);
        } else if (key >= '1' && key <= '8') {
          handleOpenFrameLab(Number(key) - 1);
        } else if (key === 'b') {
          engineRef.current?.toggleFrameLabBg();
        } else if (e.code === 'Space' || key === 'enter' || key === 'r') {
          e.preventDefault();
          handleOpenFrameLab(frameLabIndex);
        } else if (key === 'escape' || key === 'l') {
          handleExitFrameLab();
        } else if (key === 'o') {
          handleOpenOrbLab(orbArchiveIndex);
        }
        return;
      }

      if (orbLabIndex !== null) {
        const step = e.shiftKey ? 5 : 1;
        if (key === 'arrowleft' || key === 'a' || key === 'arrowup' || key === 'w') {
          e.preventDefault();
          handleStepOrbLab(-step);
        } else if (key === 'arrowright' || key === 'd' || key === 'arrowdown' || key === 's') {
          e.preventDefault();
          handleStepOrbLab(step);
        } else if (key >= '1' && key <= '9') {
          handleOpenOrbLab(Number(key) - 1);
        } else if (key === '0') {
          handleOpenOrbLab(9);
        } else if (key === '-') {
          handleOpenOrbLab(10);
        } else if (key === 'b') {
          engineRef.current?.toggleOrbLabBg();
        } else if (e.code === 'Space' || key === 'enter' || key === 'r') {
          e.preventDefault();
          handleOpenOrbLab(orbLabIndex);
        } else if (key === 'escape' || key === 'o') {
          handleExitOrbLab();
        } else if (key === 'l') {
          handleOpenFrameLab(frameArchiveIndex);
        }
        return;
      }

      if (deathArchiveIndex !== null) {
        if (key === 'arrowleft' || key === 'a') {
          handleStepArchive(-1);
        } else if (key === 'arrowright' || key === 'd') {
          handleStepArchive(1);
        } else if (key === 'arrowup' || key === 'w') {
          e.preventDefault();
          handleStepOrbArchive(-1);
        } else if (key === 'arrowdown' || key === 's') {
          e.preventDefault();
          handleStepOrbArchive(1);
        } else if (key === 'o') {
          handleOpenOrbLab(orbArchiveIndex);
        } else if (key === 'l') {
          handleOpenFrameLab(frameArchiveIndex);
        } else if (e.code === 'Space' || key === 'enter' || key === 'r') {
          handleReplayArchive();
        } else if (key === 'escape') {
          handleExitArchive();
        }
        return;
      }

      if (isInputFocused && hud.state === 'GAME_OVER') {
        if (key === 'escape' && quizPending) {
          handleQuizSkip();
        }
        return;
      }

      if (key === 'f' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        toggleFullscreen();
        return;
      }

      if (hud.state === 'PLAYING') {
        if (!e.repeat && (key === 'w' || key === 'a' || key === 's' || key === 'd')) {
          if (engineRef.current?.handleKeyPromptInput(key)) {
            return;
          }
        }
        if (drillModeRef.current !== 'off' && (key === 'a' || key === 'arrowleft')) {
          handleDrillAnswer('left');
          return;
        }
        if (drillModeRef.current !== 'off' && (key === 'd' || key === 'arrowright')) {
          handleDrillAnswer('right');
          return;
        }
        if (key === 'escape') {
          if (isFullscreen && !document.fullscreenElement) {
            setIsFullscreen(false);
          } else {
            handleTogglePause();
          }
        } else if (key === 'p') {
          handleTogglePause();
        } else if (key === 'm') {
          handleToggleMute();
        }
        return;
      }

      if (hud.state === 'PAUSED') {
        if (key === 'escape' || key === 'p' || e.code === 'Space') {
          handleTogglePause();
        } else if (key === 'r') {
          handleStart();
        }
        return;
      }

      if (hud.state === 'GAME_OVER') {
        if (hud.deathMomentActive) {
          if (e.code === 'Space' || key === 'enter' || key === 'r' || key === 'escape') {
            engineRef.current?.skipDeathMoment();
          }
          return;
        }
        if (quizPending && key === 'escape') {
          handleQuizSkip();
          return;
        }
        if (e.code === 'Space' || key === 'enter' || key === 'r') {
          if (quizPending && key === 'enter') {
            handleQuizSubmit();
            return;
          }
          handleStart();
        } else if (key === 'v' && !e.metaKey && !e.ctrlKey && !e.altKey && lastRunAnalysis) {
          setShowReview(true);
        } else if (key === 'o' && !e.metaKey && !e.ctrlKey && !e.altKey) {
          handleOpenOrbLab(orbArchiveIndex);
        } else if (key === 'l' && !e.metaKey && !e.ctrlKey && !e.altKey) {
          handleOpenFrameLab(frameArchiveIndex);
        } else if (key === 'escape') {
          if (isFullscreen && !document.fullscreenElement) {
            setIsFullscreen(false);
          } else {
            handleReturnTitle();
          }
        }
        return;
      }

      if (hud.state === 'TITLE_MENU') {
        if (showDaily || showGuide) return;
        if (e.code === 'Space' || key === 'enter') {
          handleStart();
        } else if (key === 'o' && !e.metaKey && !e.ctrlKey && !e.altKey) {
          handleOpenOrbLab(orbArchiveIndex);
        } else if (key === 'l' && !e.metaKey && !e.ctrlKey && !e.altKey) {
          handleOpenFrameLab(frameArchiveIndex);
        } else if (key === 'escape' && isFullscreen && !document.fullscreenElement) {
          setIsFullscreen(false);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hud.state, hud.deathMomentActive, isFullscreen, showGuide, showDaily, showReview, lastRunAnalysis, deathArchiveIndex, orbLabIndex, orbArchiveIndex, frameLabIndex, frameArchiveIndex, quizPending, toggleFullscreen, handleDrillAnswer, handleStart, handleTogglePause, handleReturnTitle, handleToggleMute, handleQuizSkip, handleQuizSubmit, handleStepArchive, handleStepOrbArchive, handleReplayArchive, handleExitArchive, handleOpenOrbLab, handleStepOrbLab, handleExitOrbLab, handleOpenFrameLab, handleStepFrameLab, handleExitFrameLab]);

  // Track pointer globally during active play
  useEffect(() => {
    if (hud.state !== 'PLAYING') return;
    const onWindowPointerMove = (e: PointerEvent) => {
      engineRef.current?.updatePointer(e.clientX, e.clientY);
    };
    window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', onWindowPointerMove);
  }, [hud.state]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    soundEngine.unlock();
    if (deathArchiveIndex !== null) {
      handleReplayArchive();
      return;
    }
    if (hud.state === 'GAME_OVER' && hud.deathMomentActive) {
      engineRef.current?.skipDeathMoment();
      return;
    }
    engineRef.current?.updatePointer(e.clientX, e.clientY);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (hud.state === 'PLAYING') return; // Handled once by global listener during active play
    engineRef.current?.updatePointer(e.clientX, e.clientY);
  };

  const handleCanvasPointerLeave = () => {
    engineRef.current?.setPointerInside(false);
  };

  const bestForMode = savedStats.bestScores[hud.mode];
  const currentAdaptiveProfile = savedStats.adaptiveProfiles[hud.mode];
  const todayDailyRecord = savedStats.dailyStats.records[dailyChallenge.dateKey];
  const activeDailyStreak = useMemo(
    () => getActiveDailyStreak(savedStats.dailyStats, dailyChallenge.dateKey),
    [savedStats.dailyStats, dailyChallenge.dateKey],
  );
  const last7Days = useMemo(() => {
    const out: { dateKey: string; label: string; medal: DailyMedal; completed: boolean }[] = [];
    let cursor = dailyChallenge.dateKey;
    for (let i = 0; i < 7; i++) {
      const rec = savedStats.dailyStats.records[cursor];
      out.unshift({
        dateKey: cursor,
        label: formatDisplayDate(cursor),
        medal: rec?.medal ?? 'none',
        completed: Boolean(rec?.completed),
      });
      cursor = getPreviousDateKey(cursor);
    }
    return out;
  }, [dailyChallenge.dateKey, savedStats.dailyStats.records]);
  const recentForMode = useMemo(
    () => savedStats.recentRuns.filter((r) => r.mode === hud.mode && !r.dailyDateKey).slice(0, 4),
    [savedStats.recentRuns, hud.mode],
  );
  const nemesisBreakdown = useMemo(
    () => computeNemesisBreakdown(savedStats.nemesisHistory),
    [savedStats.nemesisHistory],
  );
  const topNemesis = nemesisBreakdown.items[0] ?? null;
  const drillAccuracy =
    drillStats.answered > 0 ? Math.round((drillStats.correct / drillStats.answered) * 100) : null;
  const drillAvgMs =
    drillStats.answered > 0 ? Math.round(drillStats.totalReactionMs / drillStats.answered) : null;

  return (
    <div
      ref={rootRef}
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-[#F2F2F0] text-[#111111] flex flex-col items-center justify-center p-3 sm:p-5 overflow-hidden'
          : 'min-h-screen bg-[#F2F2F0] text-[#111111] flex flex-col'
      }
    >
      <div
        className={
          isFullscreen
            ? 'w-full h-full max-w-[1200px] flex flex-col items-center justify-center'
            : 'w-full max-w-[824px] mx-auto px-4 sm:px-6 pt-5 pb-8 flex-1 flex flex-col'
        }
      >
        {/* Header */}
        <header
          className={`flex flex-wrap items-center justify-between gap-3 w-full ${
            isFullscreen ? 'mb-2 max-w-[1000px]' : 'mb-3'
          }`}
        >
          <div className="flex items-baseline gap-3">
            <h1
              className="font-display text-[26px] sm:text-[32px] font-bold tracking-tight leading-none text-[#111111] cursor-pointer whitespace-nowrap shrink-0"
              onClick={handleReturnTitle}
            >
              Splitline
            </h1>
            <span className="font-mono text-xs text-[#6B6B68] whitespace-nowrap shrink-0">
              {hud.dailyActive
                ? `Daily · ${hud.dailyTitle ?? dailyChallenge.title}`
                : `${hud.mode === 'iq_max' ? 'Max' : 'Classic'}${hud.adaptiveEnabled ? ' · Adaptive' : ''}`}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {hud.state === 'PLAYING' || hud.state === 'PAUSED' ? (
              <button
                type="button"
                onClick={handleTogglePause}
                aria-label={hud.state === 'PAUSED' ? 'Resume game' : 'Pause game'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111111] bg-white border border-[#D4D4D0] rounded-md hover:border-[#111111] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {hud.state === 'PAUSED' ? <Play size={13} /> : <Pause size={13} />}
                <span>{hud.state === 'PAUSED' ? 'Resume' : 'Pause'}</span>
              </button>
            ) : (
              <>
                <div
                  className="inline-flex items-center p-0.5 bg-[#E6E6E2] rounded-md"
                  role="tablist"
                  aria-label="Game mode"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={hud.mode === 'iq_max'}
                    onClick={() => handleModeChange('iq_max')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      hud.mode === 'iq_max'
                        ? 'bg-white text-[#111111] shadow-xs'
                        : 'text-[#555552] hover:text-[#111111]'
                    }`}
                  >
                    Max
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={hud.mode === 'classic'}
                    onClick={() => handleModeChange('classic')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      hud.mode === 'classic'
                        ? 'bg-white text-[#111111] shadow-xs'
                        : 'text-[#555552] hover:text-[#111111]'
                    }`}
                  >
                    Classic
                  </button>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={hud.adaptiveEnabled}
                  onClick={handleToggleAdaptive}
                  title="Auto-adjust difficulty to your skill for this mode"
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    hud.adaptiveEnabled
                      ? 'bg-[#111111] text-white border-[#111111]'
                      : 'bg-white text-[#555552] border-[#D4D4D0] hover:border-[#111111] hover:text-[#111111]'
                  }`}
                >
                  Adaptive {hud.adaptiveEnabled ? 'On' : 'Off'}
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={hud.zonesEnabled}
                  onClick={handleToggleZones}
                  title="Alternate moving blue catch balls and dashed target zones"
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    hud.zonesEnabled
                      ? 'bg-[#111111] text-white border-[#111111]'
                      : 'bg-white text-[#555552] border-[#D4D4D0] hover:border-[#111111] hover:text-[#111111]'
                  }`}
                >
                  Marks {hud.zonesEnabled ? 'On' : 'Off'}
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={hud.keysEnabled}
                  onClick={handleToggleKeys}
                  title="Press W, A, S, or D when shown on your cursor dot"
                  className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    hud.keysEnabled
                      ? 'bg-[#111111] text-white border-[#111111]'
                      : 'bg-white text-[#555552] border-[#D4D4D0] hover:border-[#111111] hover:text-[#111111]'
                  }`}
                >
                  Keys {hud.keysEnabled ? 'On' : 'Off'}
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={hud.mapsEnabled}
                  onClick={handleToggleMaps}
                  title="Toggle procedural dungeon shapes and walls on/off"
                  className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    hud.mapsEnabled
                      ? 'bg-[#111111] text-white border-[#111111]'
                      : 'bg-white text-[#555552] border-[#D4D4D0] hover:border-[#111111] hover:text-[#111111]'
                  }`}
                >
                  Maps {hud.mapsEnabled ? 'On' : 'Off'}
                </button>

                <button
                  type="button"
                  onClick={() => setShowDaily(true)}
                  aria-label="Open daily challenge"
                  title={`Daily Challenge · ${dailyChallenge.displayDate}`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    todayDailyRecord?.completed
                      ? 'bg-[#F0FDF4] text-[#15803D] border-[#86EFAC] hover:border-[#15803D]'
                      : 'bg-white text-[#111111] border-[#D4D4D0] hover:border-[#111111]'
                  }`}
                >
                  <Calendar size={13} />
                  <span>Daily</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(true)}
              aria-label="Explain toggleable additions"
              title="How each toggle works"
              className="inline-flex items-center justify-center w-8 h-8 text-[#555552] hover:text-[#111111] bg-white border border-[#D4D4D0] rounded-md hover:border-[#111111] transition-colors shrink-0 cursor-pointer"
            >
              <HelpCircle size={15} />
            </button>

            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
              className="inline-flex items-center justify-center w-8 h-8 text-[#555552] hover:text-[#111111] bg-white border border-[#D4D4D0] rounded-md hover:border-[#111111] transition-colors shrink-0 cursor-pointer"
            >
              {hud.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
              className="inline-flex items-center justify-center w-8 h-8 text-[#555552] hover:text-[#111111] bg-white border border-[#D4D4D0] rounded-md hover:border-[#111111] transition-colors shrink-0 cursor-pointer"
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          </div>
        </header>

        {/* Quiet unboxed live telemetry row */}
        <div
          className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[12px] font-mono text-[#555552] tabular-nums w-full ${
            isFullscreen ? 'mb-1.5 max-w-[1000px]' : 'mb-2'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            {hud.dailyActive ? (
              <>
                <span>
                  Daily Best{' '}
                  <strong className="font-semibold text-[#111111]">
                    {formatTime(todayDailyRecord?.bestScore ?? 0)}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-[#C4C4BF]">·</span>
                <span>
                  Targets{' '}
                  <strong className="font-semibold text-[#111111]">
                    {hud.dailyTargetBronze}/{hud.dailyTargetSilver}/{hud.dailyTargetGold}s
                  </strong>
                </span>
                {hud.mapName && (
                  <>
                    <span aria-hidden="true" className="text-[#C4C4BF]">·</span>
                    <span>{hud.mapName}</span>
                  </>
                )}
              </>
            ) : (
              <>
                <span>
                  Best <strong className="font-semibold text-[#111111]">{formatTime(bestForMode)}</strong>
                </span>
                <span aria-hidden="true" className="text-[#C4C4BF]">·</span>
                {hud.adaptiveEnabled ? (
                  <span>
                    Level{' '}
                    <strong className="font-semibold text-[#111111]">{hud.adaptiveLevel}</strong>
                  </span>
                ) : (
                  <span>
                    Tier {hud.tierLabel}{' '}
                    <strong className="font-semibold text-[#111111]">{hud.tierName}</strong>
                  </span>
                )}
                <span aria-hidden="true" className="text-[#C4C4BF]">·</span>
                <span>{hud.speedMultiplier.toFixed(2)}×</span>
                {hud.mapsEnabled && hud.mapName && (
                  <>
                    <span aria-hidden="true" className="text-[#C4C4BF]">·</span>
                    <span className="inline-flex items-center gap-1">
                      <span className="text-[#111111] font-medium">{hud.mapName}</span>
                      {hud.state !== 'PLAYING' && hud.state !== 'PAUSED' && (
                        <button
                          type="button"
                          onClick={handleRerollMap}
                          title="Generate a new procedural map"
                          aria-label="Generate a new procedural map"
                          className="inline-flex items-center justify-center p-0.5 text-[#6B6B68] hover:text-[#111111] transition-colors cursor-pointer"
                        >
                          <Shuffle size={12} />
                        </button>
                      )}
                    </span>
                  </>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {hud.zonesEnabled && (
              <>
                <span>
                  Marks <strong className="font-semibold text-[#111111]">{hud.zonesHit}</strong>
                </span>
                <span aria-hidden="true" className="text-[#C4C4BF]">·</span>
              </>
            )}
            {hud.keysEnabled && (
              <>
                <span>
                  Keys <strong className="font-semibold text-[#111111]">{hud.keysHit}</strong>
                </span>
                <span aria-hidden="true" className="text-[#C4C4BF]">·</span>
              </>
            )}
            <span>
              Grazes <strong className="font-semibold text-[#111111]">{hud.grazes}</strong>
            </span>
          </div>
        </div>

        {/* Active Dual-Task Cognitive Drill bar — sits cleanly ABOVE the arena, never obstructing balls */}
        {drillMode !== 'off' && hud.state === 'PLAYING' && drillPrompt && (
          <div
            className={`w-full mb-2 px-3.5 py-2 bg-white border border-[#111111] flex flex-wrap items-center justify-between gap-3 ${
              isFullscreen ? 'max-w-[1000px]' : ''
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className="font-mono text-[18px] sm:text-[20px] font-semibold tracking-tight leading-none whitespace-nowrap"
                style={{ color: drillPrompt.inkColor ?? '#111111' }}
              >
                {drillPrompt.text}
              </span>
              <span className="text-xs text-[#6B6B68] whitespace-nowrap">
                {drillPrompt.subLabel}
              </span>
              {drillStats.lastResult && !drillPrompt.isBaseline && (
                <span
                  className={`font-mono text-xs font-semibold ${
                    drillStats.lastResult === 'correct' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                  }`}
                >
                  {drillStats.lastResult === 'correct' ? '✓' : '✗'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 shrink-0 font-mono text-xs tabular-nums">
              {drillAccuracy !== null && (
                <span className="hidden sm:inline text-[#555552]">
                  {drillAccuracy}% · {drillAvgMs}ms
                </span>
              )}
              {drillPrompt.isBaseline ? (
                <button
                  type="button"
                  onClick={() => handleDrillAnswer('right')}
                  className="px-2.5 py-1 border border-[#D4D4D0] rounded text-[#111111] hover:border-[#111111] cursor-pointer whitespace-nowrap"
                >
                  → Got it
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleDrillAnswer('left')}
                    className="px-2.5 py-1 border border-[#D4D4D0] rounded text-[#111111] hover:border-[#111111] cursor-pointer whitespace-nowrap"
                  >
                    ← {drillPrompt.leftLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDrillAnswer('right')}
                    className="px-2.5 py-1 border border-[#D4D4D0] rounded text-[#111111] hover:border-[#111111] cursor-pointer whitespace-nowrap"
                  >
                    {drillPrompt.rightLabel} →
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Dominant Arena Frame */}
        <div
          className={`relative bg-white border border-[#111111] overflow-hidden shadow-[0_1px_0_rgba(17,17,17,0.04)] ${
            isFullscreen ? 'h-[calc(100vh-124px)] w-auto max-w-full min-h-0' : 'w-full'
          }`}
          style={{ aspectRatio: `${ARENA_WIDTH} / ${ARENA_HEIGHT}` }}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerLeave={handleCanvasPointerLeave}
            className={`block w-full h-full ${
              hud.state === 'PLAYING' ? 'arena-canvas' : 'arena-canvas-idle'
            }`}
          />

          {/* TITLE MENU overlay */}
          {hud.state === 'TITLE_MENU' && (
            <div className="absolute inset-0 flex items-center justify-center bg-white/80 backdrop-blur-[1.5px] p-6">
              <div className="max-w-[420px] w-full text-center">
                <h2 className="font-display text-[30px] sm:text-[36px] font-bold tracking-tight text-[#111111] leading-[1.08] text-balance">
                  Outread every angle.
                </h2>
                <p className="mt-2.5 text-[14px] text-[#555552] leading-relaxed">
                  {hud.mode === 'iq_max'
                    ? hud.adaptiveEnabled
                      ? '9 threat types, no dash. Solid balls bounce off each other; danger types phase straight through traffic. Ratchets harder every run past 12s.'
                      : '9 threat types at 40-second speed with no dash. Solid balls bounce off each other while smart threats slice straight through traffic.'
                    : hud.adaptiveEnabled
                      ? 'Pure gray spheres only. Ratchets speed and density upward against your Classic peak level.'
                      : 'Pure survival at 40-second speed. Spheres bounce off each other and accelerate continuously.'}
                </p>

                <div className="mt-6 flex items-center justify-center gap-2.5 flex-wrap">
                  <button
                    type="button"
                    onClick={handleStart}
                    className="inline-flex items-center justify-center gap-2 px-7 py-2.5 bg-[#111111] text-white text-sm font-medium rounded-md hover:bg-[#2A2A2A] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                  >
                    <Play size={15} fill="currentColor" />
                    <span>Play</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDaily(true)}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white text-[#111111] border border-[#D4D4D0] text-sm font-medium rounded-md hover:border-[#111111] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                  >
                    <Calendar size={14} />
                    <span>Daily</span>
                  </button>
                </div>

                {/* Compact Daily Challenge teaser strip */}
                <button
                  type="button"
                  onClick={() => setShowDaily(true)}
                  className="mt-4 w-full flex items-center gap-3 px-3 py-2.5 bg-white border border-[#D4D4D0] hover:border-[#111111] rounded-md text-left transition-colors cursor-pointer"
                >
                  <MapMiniPreview map={dailyChallenge.map} className="w-[54px] h-[42px]" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10.5px] text-[#6B6B68]">
                        Daily · {dailyChallenge.displayDate}
                      </span>
                      <span
                        className={`font-mono text-[10.5px] font-medium ${
                          todayDailyRecord?.completed
                            ? getMedalColorClass(todayDailyRecord.medal)
                            : 'text-[#6B6B68]'
                        }`}
                      >
                        {todayDailyRecord?.completed
                          ? `${getMedalLabel(todayDailyRecord.medal)} · ${todayDailyRecord.bestScore.toFixed(1)}s`
                          : activeDailyStreak > 0
                            ? `${activeDailyStreak}d streak`
                            : `Goal ${dailyChallenge.targets.bronze}s`}
                      </span>
                    </div>
                    <div className="text-[13px] font-semibold text-[#111111] leading-tight truncate">
                      {dailyChallenge.title}
                    </div>
                    <div className="font-mono text-[10.5px] text-[#555552] truncate mt-0.5">
                      {dailyChallenge.modifiers.join(' · ')}
                    </div>
                  </div>
                </button>

                <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 font-mono text-xs text-[#6B6B68] tabular-nums">
                  {hud.adaptiveEnabled ? (
                    <span>
                      {hud.mode === 'iq_max' ? 'Max' : 'Classic'} Level {currentAdaptiveProfile.rating}
                      {currentAdaptiveProfile.sessionsCount > 0
                        ? ` · Peak ${currentAdaptiveProfile.peakRating}`
                        : ''}
                    </span>
                  ) : (
                    bestForMode > 0 && <span>Personal best {formatTime(bestForMode)}</span>
                  )}
                  {hud.mapsEnabled && hud.mapName && (
                    <button
                      type="button"
                      onClick={handleRerollMap}
                      className="inline-flex items-center gap-1 text-[#555552] hover:text-[#111111] underline underline-offset-2 cursor-pointer"
                    >
                      <Shuffle size={11} />
                      <span>{hud.mapName}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* PAUSED overlay */}
          {hud.state === 'PAUSED' && (
            <div className="absolute inset-0 flex items-center justify-center bg-white/82 backdrop-blur-[1.5px] p-6">
              <div className="text-center">
                <h2 className="font-display text-[28px] font-bold tracking-tight text-[#111111]">
                  Paused
                </h2>
                <p className="mt-1 font-mono text-xs text-[#6B6B68] tabular-nums">
                  {formatTime(hud.score)} · Tier {hud.tierLabel} {hud.tierName}
                </p>
                <div className="mt-5 flex items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleTogglePause}
                    className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#111111] text-white text-sm font-medium rounded-md hover:bg-[#2A2A2A] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Play size={14} fill="currentColor" />
                    <span>Resume</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleStart}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-white text-[#111111] border border-[#D4D4D0] text-sm font-medium rounded-md hover:border-[#111111] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw size={14} />
                    <span>Restart</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* GAME OVER overlay (waits for the player to advance out of the cosmic death finale) */}
          {hud.state === 'GAME_OVER' && !hud.deathMomentActive && orbLabIndex === null && frameLabIndex === null && deathArchiveIndex === null && (
            <div className="absolute inset-0 flex items-center justify-center bg-white/82 backdrop-blur-[1.5px] p-4 sm:p-6">
              <div className="w-full max-w-[368px] bg-white border border-[#111111] p-5 text-center shadow-[0_12px_36px_rgba(17,17,17,0.08)]">
                <p className="font-mono text-xs text-[#DC2626] font-medium">
                  {hud.dailyActive
                    ? lastDailyOutcome?.newlyCompleted
                      ? `Daily complete · ${getMedalLabel(lastDailyOutcome.medal)} medal`
                      : lastDailyOutcome?.isNewBest
                        ? 'New daily best'
                        : hud.failReason ?? `Hit by ${getArchetypeDisplayName(hud.killedBy)}`
                    : hud.isNewBest
                      ? 'New personal best'
                      : hud.failReason ?? `Hit by ${getArchetypeDisplayName(hud.killedBy)}`}
                </p>

                <div className="mt-1.5 font-mono text-[42px] font-semibold tracking-tight leading-none text-[#111111] tabular-nums">
                  {hud.score.toFixed(1)}
                  <span className="text-[18px] text-[#6B6B68] ml-0.5">s</span>
                </div>

                {(() => {
                  const showMarks = (hud.zonesEnabled || hud.zonesHit > 0) && drillStats.answered === 0;
                  const showKeys = (hud.keysEnabled || hud.keysHit > 0) && drillStats.answered === 0;
                  const colCount =
                    drillStats.answered > 0
                      ? 4
                      : 2 + (showMarks ? 1 : 0) + (showKeys ? 1 : 0);
                  const gridColsClass =
                    colCount === 4
                      ? 'grid-cols-4'
                      : colCount === 3
                        ? 'grid-cols-3'
                        : 'grid-cols-2';
                  return (
                    <div className={`mt-5 grid ${gridColsClass} border-t border-b border-[#E6E6E2] py-3 font-mono tabular-nums`}>
                      <div className="border-r border-[#E6E6E2]">
                        <div className="text-[11px] text-[#6B6B68]">Grazes</div>
                        <div className="mt-0.5 text-[15px] font-semibold text-[#111111]">
                          {hud.grazes}
                        </div>
                      </div>
                      {showMarks && (
                        <div className="border-r border-[#E6E6E2]">
                          <div className="text-[11px] text-[#6B6B68]">Marks</div>
                          <div className="mt-0.5 text-[15px] font-semibold text-[#111111]">
                            {hud.zonesHit}
                          </div>
                        </div>
                      )}
                      {showKeys && (
                        <div className="border-r border-[#E6E6E2]">
                          <div className="text-[11px] text-[#6B6B68]">Keys</div>
                          <div className="mt-0.5 text-[15px] font-semibold text-[#111111]">
                            {hud.keysHit}
                          </div>
                        </div>
                      )}
                      <div className={drillStats.answered > 0 ? 'border-r border-[#E6E6E2]' : ''}>
                        <div className="text-[11px] text-[#6B6B68]">
                          {hud.dailyActive ? 'Daily Best' : 'Best'}
                        </div>
                        <div className="mt-0.5 text-[15px] font-semibold text-[#111111]">
                          {(hud.dailyActive ? (todayDailyRecord?.bestScore ?? hud.score) : bestForMode).toFixed(1)}s
                        </div>
                      </div>
                      {drillStats.answered > 0 && (
                        <>
                          <div className="border-r border-[#E6E6E2]">
                            <div className="text-[11px] text-[#6B6B68]">Acc</div>
                            <div className="mt-0.5 text-[15px] font-semibold text-[#111111]">
                              {drillAccuracy}%
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-[#6B6B68]">Avg</div>
                            <div className="mt-0.5 text-[15px] font-semibold text-[#111111]">
                              {drillAvgMs}ms
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })()}

                {hud.dailyActive ? (
                  <div className="mt-3 text-xs font-mono tabular-nums text-[#555552]">
                    <div className="flex items-center justify-center gap-3">
                      <span className={hud.score >= hud.dailyTargetBronze ? 'text-[#9A3412] font-semibold' : 'text-[#A3A39E]'}>
                        B {hud.dailyTargetBronze}s
                      </span>
                      <span className={hud.score >= hud.dailyTargetSilver ? 'text-[#3F3F46] font-semibold' : 'text-[#A3A39E]'}>
                        S {hud.dailyTargetSilver}s
                      </span>
                      <span className={hud.score >= hud.dailyTargetGold ? 'text-[#B45309] font-semibold' : 'text-[#A3A39E]'}>
                        G {hud.dailyTargetGold}s
                      </span>
                    </div>
                    <span className="block text-[11px] text-[#6B6B68] mt-1">
                      {hud.dailyTitle} · {activeDailyStreak > 0 ? `${activeDailyStreak}d streak` : 'Reach Bronze to start streak'}
                    </span>
                  </div>
                ) : hud.adaptiveEnabled ? (
                  <p className="mt-3 text-xs font-mono tabular-nums text-[#555552]">
                    Level {currentAdaptiveProfile.rating - currentAdaptiveProfile.lastDelta} →{' '}
                    <strong className="text-[#111111] font-semibold">
                      {currentAdaptiveProfile.rating}
                    </strong>
                    {currentAdaptiveProfile.lastDelta !== 0 && (
                      <span
                        className={`ml-1 font-semibold ${
                          currentAdaptiveProfile.lastDelta > 0
                            ? 'text-[#16A34A]'
                            : 'text-[#DC2626]'
                        }`}
                      >
                        ({currentAdaptiveProfile.lastDelta > 0 ? '+' : ''}
                        {currentAdaptiveProfile.lastDelta})
                      </span>
                    )}
                    <span className="block text-[11px] text-[#6B6B68] mt-0.5">
                      {currentAdaptiveProfile.lastReason}
                    </span>
                  </p>
                ) : (
                  <p className="mt-3 text-xs text-[#6B6B68] font-mono">
                    Tier {hud.tierLabel} · {hud.tierName}
                    {hud.mapName ? ` · ${hud.mapName}` : ''}
                    {hud.isNewBest
                      ? ` · ${hud.failReason ?? `Hit by ${getArchetypeDisplayName(hud.killedBy)}`}`
                      : ''}
                  </p>
                )}

                {topNemesis && (
                  <p className="mt-2.5 pt-2.5 border-t border-[#E6E6E2] font-mono text-[11px] text-[#6B6B68] tabular-nums flex items-center justify-center gap-1.5">
                    <span>Nemesis</span>
                    {topNemesis.archetype ? (
                      <ArchetypeGlyph archetype={topNemesis.archetype} size={13} />
                    ) : null}
                    <strong className="font-semibold text-[#111111]">{topNemesis.label}</strong>
                    <span>
                      {topNemesis.count}/{nemesisBreakdown.total} · {topNemesis.percent}%
                    </span>
                    {topNemesis.isCurrent && (
                      <span className="text-[#DC2626] font-semibold">· this run</span>
                    )}
                  </p>
                )}

                {showBlueQuiz && (
                  <div className="mt-3.5 bg-[#F7F7F5] border border-[#E6E6E2] px-3 py-2.5 text-left">
                    {quizResult === null ? (
                      <form onSubmit={handleQuizSubmit} className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="blue-orb-quiz-input"
                            className="inline-flex items-center gap-2 text-[12px] font-medium text-[#111111]"
                          >
                            <span
                              aria-hidden="true"
                              className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#EFF6FF] border-[1.5px] border-[#2563EB] text-[#2563EB] font-mono text-[10px] font-bold leading-none shrink-0"
                            >
                              +
                            </span>
                            <span>How many blue orbs spawned?</span>
                          </label>
                          <button
                            type="button"
                            onClick={handleQuizSkip}
                            className="text-[11px] font-mono text-[#6B6B68] hover:text-[#111111] cursor-pointer whitespace-nowrap"
                          >
                            Skip
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            ref={quizInputRef}
                            id="blue-orb-quiz-input"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            max={999}
                            step={1}
                            placeholder="Enter count"
                            value={quizInput}
                            onChange={(e) => setQuizInput(e.target.value)}
                            className="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-[#D4D4D0] rounded text-[13px] font-mono tabular-nums text-[#111111] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#111111]"
                          />
                          <button
                            type="submit"
                            disabled={quizInput.trim() === ''}
                            className="px-3 py-1.5 bg-[#111111] text-white text-xs font-medium rounded hover:bg-[#2A2A2A] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Check
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div
                            className={`text-[12px] font-semibold font-mono ${
                              quizResult.diff === 0
                                ? 'text-[#15803D]'
                                : quizResult.diff === 1
                                  ? 'text-[#B45309]'
                                  : 'text-[#DC2626]'
                            }`}
                          >
                            {quizResult.diff === 0
                              ? `Exact! ${quizResult.actual} / ${quizResult.actual}`
                              : quizResult.diff === 1
                                ? `Close — off by 1`
                                : `Off by ${quizResult.diff}`}
                          </div>
                          <div className="mt-0.5 text-[11px] font-mono text-[#555552] tabular-nums">
                            {quizResult.diff === 0
                              ? savedStats.blueQuizStats.streak >= 2
                                ? `${savedStats.blueQuizStats.streak} exact streak`
                                : 'Sharp tracking'
                              : `Guessed ${quizResult.guess} · Actual: ${quizResult.actual}`}
                          </div>
                        </div>
                        <div className="text-right font-mono text-[10.5px] text-[#6B6B68] tabular-nums shrink-0">
                          <div className="font-semibold text-[#111111]">
                            {savedStats.blueQuizStats.exact}/{savedStats.blueQuizStats.answered}
                          </div>
                          <div>exact</div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-4 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleStart}
                    className="inline-flex items-center justify-center gap-2 flex-1 px-5 py-2 bg-[#111111] text-white text-sm font-medium rounded-md hover:bg-[#2A2A2A] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw size={14} />
                    <span>{hud.dailyActive ? 'Retry Daily' : 'Play Again'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleReturnTitle}
                    className="px-4 py-2 bg-white text-[#111111] border border-[#D4D4D0] text-sm font-medium rounded-md hover:border-[#111111] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {hud.dailyActive ? 'Exit Daily' : 'Menu'}
                  </button>
                </div>

                {lastRunAnalysis && (
                  <button
                    type="button"
                    onClick={() => setShowReview(true)}
                    className="mt-2 w-full inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#F0FDFA] text-[#0F766E] border border-[#5EEAD4] text-xs font-semibold rounded-md hover:border-[#0F766E] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Activity size={13} />
                    <span>
                      Review Run · {lastRunAnalysis.accuracy}% · Est. {lastRunAnalysis.ratingEstimate}
                    </span>
                    <span className="font-mono text-[10px] opacity-70">(V)</span>
                  </button>
                )}

                {canRecordVideo && (lastRecording || isSavingVideo) && (
                  <button
                    type="button"
                    onClick={handleSaveLastRun}
                    disabled={isSavingVideo || !lastRecording}
                    className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-4 py-1.5 bg-[#F7F7F5] text-[#111111] border border-[#D4D4D0] text-xs font-medium rounded-md hover:border-[#111111] disabled:opacity-60 disabled:cursor-wait transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download size={13} />
                    <span>
                      {isSavingVideo
                        ? 'Saving clip…'
                        : `Save ${videoExt === 'mp4' ? 'MP4' : '.webm'} (${lastRecording ? lastRecording.durationSec.toFixed(1) : '0.0'}s)`}
                    </span>
                  </button>
                )}

                <p className="mt-2.5 font-mono text-[11px] text-[#6B6B68]">
                  {quizPending ? 'Enter to check · Esc to skip' : 'Press Space or Enter to restart'}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Hidden Death Screen Archive controls (appears once discovered via bottom easter egg) */}
        {deathArchiveIndex !== null && (
          <section className="mt-3 p-3 bg-white border border-[#111111] w-full max-w-[760px] mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E6E6E2]">
              <div className="flex items-baseline gap-2.5">
                <span className="font-display text-sm font-bold text-[#111111]">
                  {DEATH_STYLE_LABELS[DEATH_STYLES[deathArchiveIndex]]}
                </span>
                <span className="font-mono text-[11px] text-[#6B6B68] tabular-nums">
                  {deathArchiveIndex + 1} / {DEATH_STYLES.length} ·{' '}
                  {ORB_DEATH_LABELS[ORB_DEATH_ANIMS[orbArchiveIndex]]} ·{' '}
                  {DEATH_FRAME_LABELS[DEATH_FRAMES[frameArchiveIndex]]}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleStepArchive(-1)}
                  aria-label="Previous death screen"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white text-[#111111] border border-[#D4D4D0] rounded hover:border-[#111111] transition-colors cursor-pointer"
                >
                  <ChevronLeft size={13} />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  onClick={handleReplayArchive}
                  aria-label="Replay current death screen"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#111111] text-white border border-[#111111] rounded hover:bg-[#2A2A2A] transition-colors cursor-pointer"
                >
                  <RotateCcw size={12} />
                  <span>Replay</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenOrbLab(orbArchiveIndex)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white text-[#111111] border border-[#111111] rounded hover:bg-[#F2F2F0] transition-colors cursor-pointer"
                >
                  <span>Orb lab (O)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenFrameLab(frameArchiveIndex)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white text-[#111111] border border-[#111111] rounded hover:bg-[#F2F2F0] transition-colors cursor-pointer"
                >
                  <span>Frame lab (L)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleStepArchive(1)}
                  aria-label="Next death screen"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white text-[#111111] border border-[#D4D4D0] rounded hover:border-[#111111] transition-colors cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight size={13} />
                </button>
                <button
                  type="button"
                  onClick={handleExitArchive}
                  aria-label="Exit death archive"
                  className="inline-flex items-center justify-center w-7 h-7 ml-1 text-[#6B6B68] hover:text-[#111111] rounded hover:bg-[#F2F2F0] transition-colors cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {DEATH_STYLES.map((style, idx) => {
                const active = idx === deathArchiveIndex;
                return (
                  <button
                    key={style}
                    type="button"
                    onClick={() => handleOpenArchiveIndex(idx)}
                    className={`px-2 py-1 font-mono text-[10.5px] rounded border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#111111] text-white border-[#111111]'
                        : 'bg-[#F7F7F5] text-[#555552] border-[#DCDCD7] hover:border-[#111111] hover:text-[#111111]'
                    }`}
                  >
                    {DEATH_STYLE_LABELS[style]}
                  </button>
                );
              })}
            </div>
            <div className="mt-2.5 pt-2.5 border-t border-[#E6E6E2] flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#6B6B68] mr-1">
                Orb death
              </span>
              {ORB_DEATH_ANIMS.map((orbAnim, idx) => {
                const active = idx === orbArchiveIndex;
                return (
                  <button
                    key={orbAnim}
                    type="button"
                    onClick={() => handleSelectOrbArchive(idx)}
                    className={`px-2 py-1 font-mono text-[10.5px] rounded border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#111111] text-white border-[#111111]'
                        : 'bg-[#F7F7F5] text-[#555552] border-[#DCDCD7] hover:border-[#111111] hover:text-[#111111]'
                    }`}
                  >
                    {ORB_DEATH_LABELS[orbAnim]}
                  </button>
                );
              })}
            </div>
            <div className="mt-2.5 pt-2.5 border-t border-[#E6E6E2] flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#6B6B68] mr-1">
                Death frame
              </span>
              {DEATH_FRAMES.map((frame, idx) => {
                const active = idx === frameArchiveIndex;
                return (
                  <button
                    key={frame}
                    type="button"
                    onClick={() => handleSelectFrameArchive(idx)}
                    className={`px-2 py-1 font-mono text-[10.5px] rounded border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#111111] text-white border-[#111111]'
                        : 'bg-[#F7F7F5] text-[#555552] border-[#DCDCD7] hover:border-[#111111] hover:text-[#111111]'
                    }`}
                  >
                    {DEATH_FRAME_LABELS[frame]}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Dual-task Mind Drill selector + threat key (hidden cleanly in fullscreen while playing) */}
        {!isFullscreen && (
          <>
            <section className="mt-4 pt-3 border-t border-[#DCDCD7] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-medium text-[#111111] whitespace-nowrap">
                  Cognitive drill
                </span>
                <div
                  className="inline-flex items-center p-0.5 bg-[#E6E6E2] rounded-md"
                  role="tablist"
                  aria-label="Cognitive drill mode"
                >
                  {DRILL_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      role="tab"
                      aria-selected={drillMode === opt.value}
                      onClick={() => handleDrillModeChange(opt.value)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-[4px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        drillMode === opt.value
                          ? 'bg-white text-[#111111] shadow-xs'
                          : 'text-[#555552] hover:text-[#111111]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <span className="text-[11px] font-mono text-[#6B6B68]">
                {drillMode === 'off'
                  ? 'F fullscreen · P pause · M mute'
                  : `${DRILL_SKILL_BY_MODE[drillMode]} · Answer with ← / → or A / D`}
              </span>
            </section>

            {/* Below-arena threat key */}
            {hud.mode !== 'classic' ? (
              <ThreatKeyGrid
                adaptiveEnabled={hud.adaptiveEnabled}
                unlockedKey={hud.unlockedArchetypes.join(',')}
              />
            ) : (
              <section className="mt-3 pt-3 border-t border-[#DCDCD7] flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B6B68]">
                <span>Classic mode: gray spheres accelerate continuously from every edge and angle.</span>
                <span className="font-mono">P pause · M mute</span>
              </section>
            )}

            {/* Recent runs history + Save last run + Adaptive reset */}
            {(recentForMode.length > 0 || hud.adaptiveEnabled || (canRecordVideo && lastRecording)) && (
              <section className="mt-3 pt-3 border-t border-[#DCDCD7] flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono text-[#6B6B68] tabular-nums">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                  {recentForMode.length > 0 && (
                    <>
                      <span className="font-sans font-medium text-[#555552]">Recent</span>
                      {recentForMode.map((run) => (
                        <span key={run.id} className="whitespace-nowrap">
                          <strong className="text-[#111111] font-medium">{run.score.toFixed(1)}s</strong>
                          <span className="text-[#C4C4BF] mx-1">/</span>
                          {run.adaptive && run.levelAfter !== undefined
                            ? `Lv ${run.levelAfter}`
                            : run.tierName}
                        </span>
                      ))}
                    </>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  {canRecordVideo && lastRecording && !isSavingVideo && (
                    <button
                      type="button"
                      onClick={handleSaveLastRun}
                      className="font-sans text-[11px] text-[#555552] hover:text-[#111111] underline underline-offset-2 cursor-pointer whitespace-nowrap"
                    >
                      Save last run (.{lastRecording.extension})
                    </button>
                  )}
                  {hud.adaptiveEnabled && currentAdaptiveProfile.sessionsCount > 0 && (
                    <button
                      type="button"
                      onClick={handleResetAdaptive}
                      className="font-sans text-[11px] text-[#555552] hover:text-[#111111] underline underline-offset-2 cursor-pointer whitespace-nowrap"
                    >
                      Reset level
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* Threat Nemesis breakdown (current run + previous 10 runs) */}
            {nemesisBreakdown.total > 0 && (
              <section className="mt-3 pt-3 border-t border-[#DCDCD7]">
                <div className="flex items-baseline justify-between gap-2 mb-2">
                  <span className="text-[11px] font-sans font-medium text-[#555552]">
                    Threat nemesis
                  </span>
                  <span className="text-[10.5px] font-mono text-[#6B6B68] tabular-nums">
                    {nemesisBreakdown.total >= 11
                      ? 'Last 10 + current (11)'
                      : `${nemesisBreakdown.total} ${nemesisBreakdown.total === 1 ? 'run' : 'runs'} tracked`}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-2.5">
                  {nemesisBreakdown.items.slice(0, 4).map((item, idx) => (
                    <div key={item.causeKey} className="min-w-0">
                      <div className="flex items-center justify-between gap-1.5 text-[11px] font-mono tabular-nums">
                        <span className="flex items-center gap-1.5 min-w-0">
                          {item.archetype ? (
                            <ArchetypeGlyph archetype={item.archetype} size={14} />
                          ) : (
                            <span
                              className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border border-[#111111] text-[8px] font-semibold leading-none text-[#111111]"
                              aria-hidden="true"
                            >
                              {item.causeKey === 'wrong_key' || item.causeKey === 'missed_key'
                                ? 'K'
                                : item.causeKey === 'missed_orb'
                                  ? 'O'
                                  : 'Z'}
                            </span>
                          )}
                          <span
                            className={`font-sans truncate ${
                              idx === 0 ? 'font-semibold text-[#111111]' : 'text-[#3F3F46]'
                            }`}
                          >
                            {item.label}
                          </span>
                          {item.isCurrent && (
                            <span className="text-[9px] font-semibold text-[#DC2626] shrink-0">
                              NOW
                            </span>
                          )}
                        </span>
                        <span className="text-[#6B6B68] shrink-0">
                          {item.count} · {item.percent}%
                        </span>
                      </div>
                      <div className="mt-1 h-[3px] w-full bg-[#E6E6E2] overflow-hidden">
                        <div
                          className={idx === 0 ? 'h-full bg-[#DC2626]' : 'h-full bg-[#111111]'}
                          style={{ width: `${Math.max(6, item.percent)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Subtle hidden easter egg buttons tucked quietly at the bottom */}
            <div className="mt-6 flex justify-end items-center gap-2">
              <button
                type="button"
                onClick={() => handleOpenFrameLab(frameArchiveIndex)}
                aria-label="Open death frame lab"
                title="Press L anytime for Frame Lab"
                className="px-2 py-1 font-mono text-[10px] tracking-widest text-[#111111] opacity-[0.22] hover:opacity-80 focus-visible:opacity-100 transition-opacity cursor-pointer select-none"
              >
                □ L
              </button>
              <button
                type="button"
                onClick={() => handleOpenOrbLab(orbArchiveIndex)}
                aria-label="Open orb death lab"
                title="Press O anytime for Orb Lab"
                className="px-2 py-1 font-mono text-[10px] tracking-widest text-[#111111] opacity-[0.22] hover:opacity-80 focus-visible:opacity-100 transition-opacity cursor-pointer select-none"
              >
                ○ O
              </button>
              <button
                type="button"
                onClick={() => handleOpenArchiveIndex(deathArchiveIndex ?? 0)}
                aria-label="Hidden death screen archive"
                title="..."
                className="px-2 py-1 font-mono text-[10px] tracking-widest text-[#111111] opacity-[0.14] hover:opacity-80 focus-visible:opacity-100 transition-opacity cursor-pointer select-none"
              >
                ◈
              </button>
            </div>
          </>
        )}
      </div>

      {/* Additions guide modal */}
      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="additions-guide-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-[440px] max-h-[calc(100dvh-24px)] flex flex-col bg-white border border-[#111111] p-4 sm:p-5 shadow-[0_16px_48px_rgba(17,17,17,0.16)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-[#E6E6E2] shrink-0">
              <div>
                <h2
                  id="additions-guide-title"
                  className="font-display text-[17px] font-bold tracking-tight text-[#111111] leading-tight"
                >
                  Toggleable additions
                </h2>
                <p className="mt-0.5 text-[11.5px] text-[#6B6B68]">
                  Mix and match any layer in Max or Classic.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close guide"
                className="inline-flex items-center justify-center w-7 h-7 text-[#6B6B68] hover:text-[#111111] rounded hover:bg-[#F2F2F0] transition-colors cursor-pointer shrink-0"
              >
                <X size={15} />
              </button>
            </div>

            <div className="divide-y divide-[#ECECE8] text-[12px] leading-snug overflow-y-auto min-h-0 pr-1">
              <div className="py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-[#111111]">Adaptive</span>
                  <span className="font-mono text-[10.5px] text-[#6B6B68]">
                    {hud.adaptiveEnabled ? 'On' : 'Off'}
                  </span>
                </div>
                <p className="mt-0.5 text-[#555552]">
                  Scales threat speed, spawn rate, and wave variety per mode. Starts at 40s pace, climbs every second, and keeps a floor near your peak rating.
                </p>
              </div>

              <div className="py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-[#111111]">Marks</span>
                  <span className="font-mono text-[10.5px] text-[#6B6B68]">
                    {hud.zonesEnabled ? 'On' : 'Off'}
                  </span>
                </div>
                <p className="mt-0.5 text-[#555552]">
                  Alternates one target at a time: a fast-bouncing{' '}
                  <strong className="font-medium text-[#2563EB]">light-blue orb (+)</strong> and a{' '}
                  <strong className="font-medium text-[#111111]">dashed target zone</strong> placed away from you. Missing either ends the run immediately.
                </p>
              </div>

              <div className="py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-[#111111]">Keys</span>
                  <span className="font-mono text-[10.5px] text-[#6B6B68]">
                    {hud.keysEnabled ? 'On' : 'Off'}
                  </span>
                </div>
                <p className="mt-0.5 text-[#555552]">
                  Shows <span className="font-mono text-[#111111]">W</span>,{' '}
                  <span className="font-mono text-[#111111]">A</span>,{' '}
                  <span className="font-mono text-[#111111]">S</span>, or{' '}
                  <span className="font-mono text-[#111111]">D</span> inside your cursor dot (1.65s → 0.95s). Wrong key or timeout ends the run immediately.
                </p>
              </div>

              <div className="py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-[#111111]">Maps</span>
                  <span className="font-mono text-[10.5px] text-[#6B6B68]">
                    {hud.mapsEnabled ? 'On' : 'Off'}
                  </span>
                </div>
                <p className="mt-0.5 text-[#555552]">
                  Turns the square arena into procedural dungeon layouts (angled keeps, cross vaults, pillars, gatehouses, baffles). Solid balls bounce off walls while phasing threats slice straight through. Toggle off anytime for the classic open square.
                </p>
              </div>

              <div className="py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-[#111111]">Daily challenge</span>
                  <span className="font-mono text-[10.5px] text-[#6B6B68]">
                    {dailyChallenge.displayDate}
                  </span>
                </div>
                <p className="mt-0.5 text-[#555552]">
                  One deterministic seeded run per day with fixed modifiers and map. Reach Bronze, Silver, or Gold survival targets to keep your daily streak alive.
                </p>
              </div>

              <div className="py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-[#111111]">Cognitive drill</span>
                  <span className="font-mono text-[10.5px] text-[#6B6B68] capitalize">
                    {drillMode}
                  </span>
                </div>
                <p className="mt-0.5 text-[#555552]">
                  Optional top bar (<span className="font-medium text-[#111111]">Math</span>,{' '}
                  <span className="font-medium text-[#111111]">Stroop</span>,{' '}
                  <span className="font-medium text-[#111111]">Recall</span>). Answer with{' '}
                  <span className="font-mono text-[#111111]">←</span> /{' '}
                  <span className="font-mono text-[#111111]">→</span> (or{' '}
                  <span className="font-mono text-[#111111]">A</span> /{' '}
                  <span className="font-mono text-[#111111]">D</span> when Keys is off).
                </p>
              </div>
            </div>

            <div className="pt-2.5 border-t border-[#E6E6E2] flex items-center justify-between gap-3 shrink-0">
              <span className="font-mono text-[10px] text-[#6B6B68]">
                F fullscreen · P pause · M mute
              </span>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-3.5 py-1.5 bg-[#111111] text-white text-xs font-medium rounded-md hover:bg-[#2A2A2A] transition-colors cursor-pointer whitespace-nowrap"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Daily Challenge modal */}
      {showDaily && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="daily-challenge-title"
          onClick={() => setShowDaily(false)}
        >
          <div
            className="w-full max-w-[460px] bg-white border border-[#111111] p-5 shadow-[0_16px_48px_rgba(17,17,17,0.16)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E6E6E2]">
              <div>
                <div className="flex items-center gap-2 font-mono text-[11px] text-[#6B6B68]">
                  <span>Daily Challenge</span>
                  <span>·</span>
                  <span>{dailyChallenge.displayDate}</span>
                  {activeDailyStreak > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-[#15803D] font-semibold">{activeDailyStreak}d streak</span>
                    </>
                  )}
                </div>
                <h2
                  id="daily-challenge-title"
                  className="mt-0.5 font-display text-[22px] font-bold tracking-tight text-[#111111] leading-tight"
                >
                  {dailyChallenge.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowDaily(false)}
                aria-label="Close daily challenge"
                className="inline-flex items-center justify-center w-7 h-7 text-[#6B6B68] hover:text-[#111111] rounded hover:bg-[#F2F2F0] transition-colors cursor-pointer shrink-0"
              >
                <X size={15} />
              </button>
            </div>

            <div className="mt-4 flex items-start gap-4">
              <MapMiniPreview map={dailyChallenge.map} className="w-[128px] h-[101px]" />
              <div className="min-w-0 flex-1">
                <div className="font-mono text-[11px] font-semibold text-[#111111]">
                  {dailyChallenge.modifiers.join(' · ')}
                </div>
                <p className="mt-1.5 text-[12px] text-[#555552] leading-snug">
                  {dailyChallenge.ruleSummary}
                </p>
                {dailyChallenge.map && (
                  <p className="mt-2 font-mono text-[10.5px] text-[#6B6B68]">
                    Layout: {dailyChallenge.map.name} ({dailyChallenge.map.subtitle.toLowerCase()})
                  </p>
                )}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 border-t border-b border-[#E6E6E2] py-3 text-center font-mono tabular-nums">
              {(['bronze', 'silver', 'gold'] as const).map((tier, idx) => {
                const target = dailyChallenge.targets[tier];
                const achieved = (todayDailyRecord?.bestScore ?? 0) >= target;
                return (
                  <div
                    key={tier}
                    className={idx < 2 ? 'border-r border-[#E6E6E2]' : ''}
                  >
                    <div
                      className={`inline-flex items-center gap-1 text-[10.5px] uppercase tracking-wider ${
                        achieved ? getMedalColorClass(tier) : 'text-[#6B6B68]'
                      }`}
                    >
                      <Trophy size={11} />
                      <span>{tier}</span>
                    </div>
                    <div className="mt-0.5 text-[15px] font-semibold text-[#111111]">
                      {target}s
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-3 flex items-center justify-between gap-3">
              <div className="font-mono text-[11px] text-[#555552] tabular-nums">
                {todayDailyRecord
                  ? `Best ${todayDailyRecord.bestScore.toFixed(1)}s · ${todayDailyRecord.attempts} ${todayDailyRecord.attempts === 1 ? 'try' : 'tries'}`
                  : 'Not attempted yet'}
                {savedStats.dailyStats.bestStreak > 0
                  ? ` · Max streak ${savedStats.dailyStats.bestStreak}d`
                  : ''}
              </div>
              <div className="flex items-center gap-1" aria-label="Last 7 days completion">
                {last7Days.map((day) => (
                  <span
                    key={day.dateKey}
                    title={`${day.label}: ${day.completed ? getMedalLabel(day.medal) : 'Incomplete'}`}
                    className={`w-3.5 h-3.5 rounded-[2px] border ${
                      day.medal === 'gold'
                        ? 'bg-[#D97706] border-[#B45309]'
                        : day.medal === 'silver'
                          ? 'bg-[#A1A1AA] border-[#52525B]'
                          : day.medal === 'bronze'
                            ? 'bg-[#C2410C] border-[#9A3412]'
                            : day.dateKey === dailyChallenge.dateKey
                              ? 'bg-white border-[#111111]'
                              : 'bg-[#F2F2F0] border-[#D4D4D0]'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] text-[#6B6B68]">
                Seed #{dailyChallenge.seed.toString(16).slice(0, 6).toUpperCase()}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowDaily(false)}
                  className="px-3.5 py-2 bg-white text-[#111111] border border-[#D4D4D0] text-xs font-medium rounded-md hover:border-[#111111] transition-colors cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleStartDaily}
                  className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#111111] text-white text-xs font-medium rounded-md hover:bg-[#2A2A2A] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                >
                  <Play size={13} fill="currentColor" />
                  <span>{todayDailyRecord ? 'Play Again' : 'Play Daily'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Chess.com-style Run Review modal */}
      {showReview && lastRunAnalysis && (
        <RunReviewModal
          analysis={lastRunAnalysis}
          onClose={() => setShowReview(false)}
        />
      )}
    </div>
  );
}
