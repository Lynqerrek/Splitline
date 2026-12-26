import { ProceduralMap } from './maps';
import { BallArchetype, GameMode } from './types';

export type MoveGrade =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder';

export interface GradeMeta {
  label: string;
  symbol: string;
  color: string;
  bg: string;
  border: string;
}

export const GRADE_META: Record<MoveGrade, GradeMeta> = {
  brilliant: {
    label: 'Brilliant',
    symbol: '!!',
    color: '#0F766E',
    bg: '#F0FDFA',
    border: '#5EEAD4',
  },
  great: {
    label: 'Great',
    symbol: '!',
    color: '#1D4ED8',
    bg: '#EFF6FF',
    border: '#93C5FD',
  },
  best: {
    label: 'Best',
    symbol: '★',
    color: '#15803D',
    bg: '#F0FDF4',
    border: '#86EFAC',
  },
  good: {
    label: 'Good',
    symbol: '✓',
    color: '#4D7C0F',
    bg: '#F7FEE7',
    border: '#BEF264',
  },
  inaccuracy: {
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#B45309',
    bg: '#FFFBEB',
    border: '#FCD34D',
  },
  mistake: {
    label: 'Mistake',
    symbol: '?',
    color: '#C2410C',
    bg: '#FFF7ED',
    border: '#FDBA74',
  },
  blunder: {
    label: 'Blunder',
    symbol: '??',
    color: '#DC2626',
    bg: '#FEF2F2',
    border: '#FCA5A5',
  },
};

export interface SnapshotBall {
  x: number;
  y: number;
  r: number;
  arch: BallArchetype;
}

export interface SnapshotWarning {
  edge: 'top' | 'bottom' | 'left' | 'right';
  start: number;
  end: number;
  gapStart: number | null;
  gapEnd: number | null;
}

export interface RunSnapshot {
  t: number;
  px: number;
  py: number;
  balls: SnapshotBall[];
  zone: {
    x: number;
    y: number;
    r: number;
    kind: 'blue' | 'zone';
  } | null;
  keyChar: string | null;
  warnings: SnapshotWarning[];
  evalScore: number; // -100 (crushed/hit) .. +100 (full control)
  nearestDist: number;
  activeThreats: number;
}

export interface ReviewMoment {
  id: number;
  t: number;
  grade: MoveGrade;
  title: string;
  detail: string;
  metric: string;
  evalBefore: number;
  evalAfter: number;
  snapshotIndex: number;
}

export interface PhaseRating {
  label: 'Opening' | 'Middlegame' | 'Endgame';
  accuracy: number;
  avgEval: number;
  note: string;
}

export interface RunAnalysis {
  mode: GameMode;
  adaptive: boolean;
  score: number;
  accuracy: number;
  ratingEstimate: number;
  tierName: string;
  map: ProceduralMap | null;
  failLabel: string;
  snapshots: RunSnapshot[];
  moments: ReviewMoment[];
  gradeCounts: Record<MoveGrade, number>;
  phases: PhaseRating[];
  coachTip: string;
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
  snapshotIndex: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function countGrades(moments: ReviewMoment[]): Record<MoveGrade, number> {
  const counts: Record<MoveGrade, number> = {
    brilliant: 0,
    great: 0,
    best: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
  };
  for (let i = 0; i < moments.length; i++) {
    counts[moments[i].grade] += 1;
  }
  return counts;
}

function buildPhaseRatings(snapshots: RunSnapshot[]): PhaseRating[] {
  const labels: ('Opening' | 'Middlegame' | 'Endgame')[] = ['Opening', 'Middlegame', 'Endgame'];
  if (snapshots.length < 3) {
    const avg =
      snapshots.length > 0
        ? Math.round(snapshots.reduce((s, sn) => s + sn.evalScore, 0) / snapshots.length)
        : 0;
    const acc = clamp(Math.round(58 + avg * 0.35), 25, 98);
    return [
      {
        label: 'Opening',
        accuracy: acc,
        avgEval: avg,
        note: 'Short run — build space early.',
      },
    ];
  }

  const out: PhaseRating[] = [];
  const total = snapshots.length;
  for (let p = 0; p < 3; p++) {
    const start = Math.floor((p / 3) * total);
    const end = p === 2 ? total : Math.max(start + 1, Math.floor(((p + 1) / 3) * total));
    let sumEval = 0;
    let dangerFrames = 0;
    let calmFrames = 0;
    const len = Math.max(1, end - start);
    for (let i = start; i < end; i++) {
      const ev = snapshots[i].evalScore;
      sumEval += ev;
      if (ev < -25) dangerFrames += 1;
      if (ev >= 20) calmFrames += 1;
    }
    const avgEval = Math.round(sumEval / len);
    const dangerFrac = dangerFrames / len;
    const calmFrac = calmFrames / len;
    const acc = clamp(Math.round(72 + calmFrac * 24 - dangerFrac * 34 + avgEval * 0.14), 22, 99);
    let note = 'Steady spacing.';
    if (acc >= 86) note = 'Clean control.';
    else if (dangerFrac > 0.38) note = 'Heavy pressure.';
    else if (avgEval < -10) note = 'Tight exits.';
    out.push({
      label: labels[p],
      accuracy: acc,
      avgEval,
      note,
    });
  }
  return out;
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

  const moments: ReviewMoment[] = [];
  let nextId = 1;
  let lastDangerMomentT = -10;
  let lastWaveT = -10;
  let lastRecoveryT = -10;
  let dangerRunStart: number | null = null;
  let dangerPeakNeg = 0;
  let dangerPeakSnap = 0;
  let wavesSurvived = 0;
  let campTriggers = 0;
  let totalKeyMs = 0;
  let keySamples = 0;
  let fastestKeyMs: number | null = null;
  let tightestEscapePx: number | null = null;
  let peakThreats = 0;

  for (let i = 0; i < snapshots.length; i++) {
    const sn = snapshots[i];
    if (sn.activeThreats > peakThreats) peakThreats = sn.activeThreats;
    if (i < snapshots.length - 1 && sn.nearestDist > 0 && sn.nearestDist < 120) {
      if (tightestEscapePx === null || sn.nearestDist < tightestEscapePx) {
        tightestEscapePx = sn.nearestDist;
      }
    }

    // Track prolonged pressure spikes -> Mistake if pinned for >= 1.5s without escaping
    const isFinalFrame = i === snapshots.length - 1;
    if (sn.evalScore <= -32 && !isFinalFrame) {
      if (dangerRunStart === null) {
        dangerRunStart = sn.t;
        dangerPeakNeg = sn.evalScore;
        dangerPeakSnap = i;
      } else if (sn.evalScore < dangerPeakNeg) {
        dangerPeakNeg = sn.evalScore;
        dangerPeakSnap = i;
      }
    } else if (dangerRunStart !== null) {
      const dur = sn.t - dangerRunStart;
      if (dur >= 1.5 && sn.t - lastDangerMomentT > 4.2 && !isFinalFrame) {
        lastDangerMomentT = sn.t;
        const evalAfter = sn.evalScore;
        if (evalAfter >= 15 && sn.t - lastRecoveryT > 4) {
          lastRecoveryT = sn.t;
          moments.push({
            id: nextId++,
            t: sn.t,
            grade: 'great',
            title: 'Clean Breakout',
            detail: `Escaped ${dur.toFixed(1)}s of heavy pressure back into open space.`,
            metric: `${Math.round(sn.nearestDist)}px clear`,
            evalBefore: dangerPeakNeg,
            evalAfter,
            snapshotIndex: i,
          });
        } else {
          moments.push({
            id: nextId++,
            t: snapshots[dangerPeakSnap].t,
            grade: 'mistake',
            title: 'Pinned Under Pressure',
            detail: `Stayed boxed in for ${dur.toFixed(1)}s with little escape room.`,
            metric: `${Math.round(snapshots[dangerPeakSnap].nearestDist)}px min`,
            evalBefore: dangerPeakNeg,
            evalAfter: Math.round(sn.evalScore),
            snapshotIndex: dangerPeakSnap,
          });
        }
      }
      dangerRunStart = null;
    }
  }

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const snapIdx = clamp(ev.snapshotIndex, 0, Math.max(0, snapshots.length - 1));
    const snap = snapshots[snapIdx];
    const prevSnap = snapshots[Math.max(0, snapIdx - 1)];
    const evalBefore = prevSnap ? prevSnap.evalScore : 0;
    const evalAfter = snap ? snap.evalScore : 0;

    if (ev.type === 'graze') {
      const clearance = Math.round(ev.value ?? snap?.nearestDist ?? 12);
      const streak = ev.extra ?? 1;
      const nearby = snap?.activeThreats ?? 0;
      if (clearance <= 10 || (streak >= 3 && evalBefore <= 5) || (evalBefore <= -25 && nearby >= 10)) {
        moments.push({
          id: nextId++,
          t: ev.t,
          grade: 'brilliant',
          title: streak >= 3 ? `Razor Graze ×${streak}` : 'Razor-Edge Dodge',
          detail: `Threaded a ${clearance}px gap with ${nearby} active threats on screen.`,
          metric: `${clearance}px gap`,
          evalBefore,
          evalAfter: Math.max(evalAfter, evalBefore + 18),
          snapshotIndex: snapIdx,
        });
      } else if (streak >= 2 && moments.length < 40) {
        moments.push({
          id: nextId++,
          t: ev.t,
          grade: 'great',
          title: `Graze Streak ×${streak}`,
          detail: `Read the trajectory cleanly to build rhythm through traffic.`,
          metric: `${clearance}px gap`,
          evalBefore,
          evalAfter: Math.max(evalAfter, evalBefore + 10),
          snapshotIndex: snapIdx,
        });
      }
    } else if (ev.type === 'zone_hit' || ev.type === 'blue_hit') {
      const timeLeft = ev.value ?? 1;
      const fracLeft = clamp(ev.extra ?? 0.5, 0, 1);
      const isBlue = ev.type === 'blue_hit';
      const targetName = isBlue ? 'Blue Orb' : 'Target Zone';
      if (fracLeft <= 0.18) {
        moments.push({
          id: nextId++,
          t: ev.t,
          grade: 'inaccuracy',
          title: `Late ${targetName}`,
          detail: `Caught the ${targetName.toLowerCase()} with only ${timeLeft.toFixed(2)}s left on the clock.`,
          metric: `${timeLeft.toFixed(2)}s left`,
          evalBefore,
          evalAfter,
          snapshotIndex: snapIdx,
        });
      } else if (evalBefore <= -20 && fracLeft >= 0.25) {
        moments.push({
          id: nextId++,
          t: ev.t,
          grade: 'brilliant',
          title: `Clutch ${targetName}`,
          detail: `Snagged the ${targetName.toLowerCase()} right through heavy crowd pressure.`,
          metric: `${timeLeft.toFixed(2)}s left`,
          evalBefore,
          evalAfter: Math.max(evalAfter, evalBefore + 16),
          snapshotIndex: snapIdx,
        });
      } else if (fracLeft >= 0.6) {
        moments.push({
          id: nextId++,
          t: ev.t,
          grade: 'best',
          title: `Clean ${targetName}`,
          detail: `Took the direct line early before threats could close the lane.`,
          metric: `${timeLeft.toFixed(2)}s left`,
          evalBefore,
          evalAfter,
          snapshotIndex: snapIdx,
        });
      }
    } else if (ev.type === 'key_hit') {
      const reactionSec = ev.value ?? 0.6;
      const reactionMs = Math.round(reactionSec * 1000);
      const fracLeft = clamp(ev.extra ?? 0.5, 0, 1);
      totalKeyMs += reactionMs;
      keySamples += 1;
      if (fastestKeyMs === null || reactionMs < fastestKeyMs) {
        fastestKeyMs = reactionMs;
      }
      if (reactionMs <= 340 && evalBefore <= -15) {
        moments.push({
          id: nextId++,
          t: ev.t,
          grade: 'brilliant',
          title: `Snap Key (${ev.label ?? 'Key'})`,
          detail: `Hit ${ev.label ?? 'the prompt'} in ${reactionMs}ms while under intense pressure.`,
          metric: `${reactionMs}ms`,
          evalBefore,
          evalAfter,
          snapshotIndex: snapIdx,
        });
      } else if (reactionMs <= 420) {
        moments.push({
          id: nextId++,
          t: ev.t,
          grade: 'great',
          title: `Fast Key (${ev.label ?? 'Key'})`,
          detail: `Crisp two-hand split reaction well ahead of the timer.`,
          metric: `${reactionMs}ms`,
          evalBefore,
          evalAfter,
          snapshotIndex: snapIdx,
        });
      } else if (fracLeft <= 0.16) {
        moments.push({
          id: nextId++,
          t: ev.t,
          grade: 'inaccuracy',
          title: `Close Key (${ev.label ?? 'Key'})`,
          detail: `Barely cleared ${ev.label ?? 'the prompt'} before timeout (${reactionMs}ms).`,
          metric: `${reactionMs}ms`,
          evalBefore,
          evalAfter,
          snapshotIndex: snapIdx,
        });
      }
    } else if (ev.type === 'anti_camp') {
      campTriggers += 1;
      moments.push({
        id: nextId++,
        t: ev.t,
        grade: 'inaccuracy',
        title: ev.nearWall ? 'Corner Trap' : 'Held Position Too Long',
        detail: ev.nearWall
          ? 'Lingering near the edge triggered a double Seeker lock.'
          : 'Staying stationary provoked two targeted Seekers.',
        metric: '2 Seekers',
        evalBefore,
        evalAfter: Math.min(evalAfter, evalBefore - 24),
        snapshotIndex: snapIdx,
      });
    } else if (ev.type === 'wave_survived') {
      wavesSurvived += 1;
      if (ev.t - lastWaveT > 3.2) {
        lastWaveT = ev.t;
        moments.push({
          id: nextId++,
          t: ev.t,
          grade: 'best',
          title: `Cleared ${ev.label ?? 'Wave'}`,
          detail: `Read the red warning bar and cleared the formation cleanly.`,
          metric: `${Math.round(snap?.nearestDist ?? 0)}px clear`,
          evalBefore,
          evalAfter: Math.max(evalAfter, evalBefore + 12),
          snapshotIndex: snapIdx,
        });
      }
    } else if (ev.type === 'death') {
      moments.push({
        id: nextId++,
        t: ev.t,
        grade: 'blunder',
        title: failLabel,
        detail: `Run ended here after ${score.toFixed(1)}s. Scrub back 1–2s to see where the exit closed.`,
        metric: `${score.toFixed(1)}s`,
        evalBefore,
        evalAfter: -100,
        snapshotIndex: snapIdx,
      });
    }
  }

  // Sort chronologically and cap so feed stays punchy & scannable (always keep blunders & brilliants)
  moments.sort((a, b) => a.t - b.t || a.id - b.id);
  let curated = moments;
  if (moments.length > 26) {
    const priority = moments.filter((m) => m.grade === 'blunder' || m.grade === 'brilliant' || m.grade === 'mistake');
    const rest = moments.filter((m) => m.grade !== 'blunder' && m.grade !== 'brilliant' && m.grade !== 'mistake');
    const keepRest = rest.slice(0, Math.max(0, 26 - priority.length));
    curated = [...priority, ...keepRest].sort((a, b) => a.t - b.t || a.id - b.id);
  }

  const gradeCounts = countGrades(curated);
  const avgKeyMs = keySamples > 0 ? Math.round(totalKeyMs / keySamples) : null;

  // Compute Control Accuracy (0..100%)
  let avgEval = 0;
  let calmRatio = 0;
  if (snapshots.length > 0) {
    let sum = 0;
    let calm = 0;
    for (let i = 0; i < snapshots.length; i++) {
      sum += snapshots[i].evalScore;
      if (snapshots[i].evalScore >= 0) calm += 1;
    }
    avgEval = sum / snapshots.length;
    calmRatio = calm / snapshots.length;
  }
  const keyBonus = avgKeyMs === null ? 0 : clamp((560 - avgKeyMs) * 0.03, -6, 9);
  const mistakePenalty = gradeCounts.mistake * 4.5 + gradeCounts.inaccuracy * 2.2 + campTriggers * 3;
  const playBonus = Math.min(10, gradeCounts.brilliant * 3 + gradeCounts.great * 1.4 + wavesSurvived * 1.2);
  const accuracy = clamp(
    Math.round(62 + calmRatio * 22 + avgEval * 0.14 + keyBonus + playBonus - mistakePenalty),
    20,
    99,
  );

  // Splitline Elo Performance Rating (chess.com style estimate)
  const modeBonus = mode === 'iq_max' ? 140 : 0;
  const adaptiveBonus = adaptive ? 60 : 0;
  const survivalPts = Math.min(1150, score * 21);
  const grazeRate = score > 1 ? grazes / (score / 10) : grazes;
  const ratingEstimate = Math.round(
    clamp(
      420 + survivalPts + (accuracy - 50) * 9.5 + Math.min(220, grazeRate * 48) + modeBonus + adaptiveBonus,
      350,
      2600,
    ) / 10,
  ) * 10;

  const phases = buildPhaseRatings(snapshots);

  // Context-aware concise Coach Takeaway
  let coachTip = 'Use the red warning bars early to pre-position near the open gap.';
  if (campTriggers >= 2) {
    coachTip = `Anti-camp triggered ${campTriggers}× — keep small steady arcs moving away from walls.`;
  } else if (failLabel.toLowerCase().includes('wrong key')) {
    coachTip = 'Pause a fraction longer on cursor prompts so two-hand splits stay accurate.';
  } else if (failLabel.toLowerCase().includes('missed key')) {
    coachTip = 'Keep your left hand hovering directly over W-A-S-D during high-speed waves.';
  } else if (failLabel.toLowerCase().includes('missed')) {
    coachTip = 'Start routing toward each mark as soon as it spawns rather than waiting for the ring to shrink.';
  } else if (gradeCounts.mistake >= 2) {
    coachTip = 'You got pinned near the edges multiple times — cut back through the center earlier.';
  } else if (gradeCounts.brilliant >= 2 && accuracy >= 80) {
    coachTip = 'Sharp composure under heavy threat density — your late escapes saved the run twice.';
  } else if (score < 10) {
    coachTip = 'Short warm-up run. Focus on smooth wide sweeps before chasing tight grazes.';
  } else if (wavesSurvived >= 2) {
    coachTip = `Cleared ${wavesSurvived} waves cleanly — push harder into open lanes after each curtain passes.`;
  }

  return {
    mode,
    adaptive,
    score,
    accuracy,
    ratingEstimate,
    tierName,
    map,
    failLabel,
    snapshots,
    moments: curated,
    gradeCounts,
    phases,
    coachTip,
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
    },
  };
}
