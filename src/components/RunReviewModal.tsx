import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import {
  GRADE_META,
  MoveGrade,
  RunAnalysis,
  RunSnapshot,
} from '../game/analysis';
import { ARENA_HEIGHT, ARENA_WIDTH, PLAYER_RADIUS } from '../game/constants';
import { ProceduralMap } from '../game/maps';

interface RunReviewModalProps {
  analysis: RunAnalysis;
  onClose: () => void;
}

const DISPLAY_GRADES: MoveGrade[] = [
  'brilliant',
  'great',
  'best',
  'inaccuracy',
  'mistake',
  'blunder',
];

function drawSnapshotToCanvas(
  canvas: HTMLCanvasElement,
  snapshot: RunSnapshot,
  map: ProceduralMap | null,
  gradeColor: string | null,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const viewW = canvas.clientWidth || 380;
  const viewH = canvas.clientHeight || 300;
  const targetW = Math.max(1, Math.round(viewW * dpr));
  const targetH = Math.max(1, Math.round(viewH * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.setTransform(
    (targetW / ARENA_WIDTH),
    0,
    0,
    (targetH / ARENA_HEIGHT),
    0,
    0,
  );

  // Arena paper base
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

  // Subtle drafting dot grid
  ctx.fillStyle = '#EBEBE7';
  for (let gx = 48; gx < ARENA_WIDTH; gx += 48) {
    for (let gy = 48; gy < ARENA_HEIGHT; gy += 48) {
      ctx.fillRect(gx - 1, gy - 1, 2, 2);
    }
  }

  // Procedural map walls (if active)
  if (map) {
    ctx.fillStyle = '#EAEAE6';
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2;
    for (let i = 0; i < map.walls.length; i++) {
      const w = map.walls[i];
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeRect(w.x, w.y, w.w, w.h);
    }
    for (let i = 0; i < map.triangles.length; i++) {
      const t = map.triangles[i];
      ctx.beginPath();
      ctx.moveTo(t.ax, t.ay);
      ctx.lineTo(t.bx, t.by);
      ctx.lineTo(t.cx, t.cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // Wave warning bars active at this snapshot
  for (let i = 0; i < snapshot.warnings.length; i++) {
    const w = snapshot.warnings[i];
    const segs: [number, number][] = [];
    if (w.gapStart !== null && w.gapEnd !== null) {
      if (w.gapStart > w.start + 4) segs.push([w.start, w.gapStart]);
      if (w.end > w.gapEnd + 4) segs.push([w.gapEnd, w.end]);
    } else {
      segs.push([w.start, w.end]);
    }
    ctx.fillStyle = 'rgba(220, 38, 38, 0.85)';
    for (let s = 0; s < segs.length; s++) {
      const [a, b] = segs[s];
      const span = b - a;
      if (w.edge === 'top') ctx.fillRect(a, 0, span, 8);
      else if (w.edge === 'bottom') ctx.fillRect(a, ARENA_HEIGHT - 8, span, 8);
      else if (w.edge === 'left') ctx.fillRect(0, a, 8, span);
      else ctx.fillRect(ARENA_WIDTH - 8, a, 8, span);
    }
  }

  // Active target zone or blue orb
  if (snapshot.zone) {
    const z = snapshot.zone;
    if (z.kind === 'blue') {
      ctx.fillStyle = '#EFF6FF';
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.save();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Nearest threat reference line
  let nearestBall: { x: number; y: number; r: number } | null = null;
  let nearestGap = Infinity;
  for (let i = 0; i < snapshot.balls.length; i++) {
    const b = snapshot.balls[i];
    const d = Math.hypot(b.x - snapshot.px, b.y - snapshot.py) - (PLAYER_RADIUS + b.r);
    if (d < nearestGap) {
      nearestGap = d;
      nearestBall = b;
    }
  }
  if (nearestBall && nearestGap < 95) {
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = gradeColor ?? 'rgba(220, 38, 38, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(snapshot.px, snapshot.py);
    ctx.lineTo(nearestBall.x, nearestBall.y);
    ctx.stroke();
    ctx.restore();
  }

  // Balls
  for (let i = 0; i < snapshot.balls.length; i++) {
    const b = snapshot.balls[i];
    if (b.arch === 'standard') {
      ctx.fillStyle = '#9CA3AF';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    } else if (b.arch === 'shard') {
      ctx.fillStyle = '#6B7280';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    } else if (b.arch === 'sniper') {
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    } else if (b.arch === 'charger') {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.moveTo(b.x, b.y - b.r);
      ctx.lineTo(b.x + b.r, b.y);
      ctx.lineTo(b.x, b.y + b.r);
      ctx.lineTo(b.x - b.r, b.y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      if (b.arch === 'seeker' || b.arch === 'mine') {
        ctx.fillStyle = b.arch === 'seeker' ? '#DC2626' : '#FFFFFF';
        ctx.beginPath();
        ctx.arc(b.x, b.y, 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (b.arch === 'bouncer') {
        ctx.strokeStyle = '#DC2626';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r + 1.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  // Highlight ring around player for graded moment
  if (gradeColor) {
    ctx.strokeStyle = gradeColor;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(snapshot.px, snapshot.py, PLAYER_RADIUS + 11, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Player dot
  ctx.fillStyle = '#111111';
  ctx.beginPath();
  ctx.arc(snapshot.px, snapshot.py, PLAYER_RADIUS, 0, Math.PI * 2);
  ctx.fill();

  if (snapshot.keyChar) {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 12px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(snapshot.keyChar.toUpperCase(), snapshot.px, snapshot.py + 0.5);
  }
}

export const RunReviewModal: React.FC<RunReviewModalProps> = ({ analysis, onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [snapIdx, setSnapIdx] = useState(() => {
    const blunder = analysis.moments.find((m) => m.grade === 'blunder');
    if (blunder) return Math.max(0, blunder.snapshotIndex);
    return Math.max(0, analysis.snapshots.length - 1);
  });
  const [isPlaying, setIsPlaying] = useState(false);

  const totalSnaps = analysis.snapshots.length;
  const activeSnap = analysis.snapshots[snapIdx] ?? analysis.snapshots[totalSnaps - 1];

  const activeMoment = useMemo(() => {
    let exact = analysis.moments.find((m) => m.snapshotIndex === snapIdx) ?? null;
    if (!exact) {
      let bestDiff = 2;
      for (let i = 0; i < analysis.moments.length; i++) {
        const diff = Math.abs(analysis.moments[i].snapshotIndex - snapIdx);
        if (diff <= bestDiff) {
          bestDiff = diff;
          exact = analysis.moments[i];
        }
      }
    }
    return exact;
  }, [analysis.moments, snapIdx]);

  const activeMomentIdx = activeMoment
    ? analysis.moments.findIndex((m) => m.id === activeMoment.id)
    : -1;

  // Replay timer (0.25s per snapshot -> plays at real-ish 1x cadence)
  useEffect(() => {
    if (!isPlaying || totalSnaps <= 1) return;
    const id = window.setInterval(() => {
      setSnapIdx((prev) => {
        if (prev >= totalSnaps - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 220);
    return () => window.clearInterval(id);
  }, [isPlaying, totalSnaps]);

  // Draw snapshot on canvas whenever index or size updates
  useEffect(() => {
    if (!canvasRef.current || !activeSnap) return;
    const gradeColor =
      activeMoment && Math.abs(activeMoment.snapshotIndex - snapIdx) <= 1
        ? GRADE_META[activeMoment.grade].color
        : null;
    drawSnapshotToCanvas(canvasRef.current, activeSnap, analysis.map, gradeColor);
  }, [activeSnap, activeMoment, analysis.map, snapIdx]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'escape' || k === 'v') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        if (snapIdx >= totalSnaps - 1) setSnapIdx(0);
        setIsPlaying((p) => !p);
      } else if (k === 'arrowleft') {
        e.preventDefault();
        e.stopPropagation();
        setIsPlaying(false);
        const prev = [...analysis.moments].reverse().find((m) => m.snapshotIndex < snapIdx);
        setSnapIdx(prev ? prev.snapshotIndex : Math.max(0, snapIdx - 1));
      } else if (k === 'arrowright') {
        e.preventDefault();
        e.stopPropagation();
        setIsPlaying(false);
        const next = analysis.moments.find((m) => m.snapshotIndex > snapIdx);
        setSnapIdx(next ? next.snapshotIndex : Math.min(totalSnaps - 1, snapIdx + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [analysis.moments, onClose, snapIdx, totalSnaps]);

  const jumpToMoment = (delta: -1 | 1) => {
    setIsPlaying(false);
    if (analysis.moments.length === 0) {
      setSnapIdx((prev) => Math.max(0, Math.min(totalSnaps - 1, prev + delta)));
      return;
    }
    if (delta === -1) {
      const prev = [...analysis.moments].reverse().find((m) => m.snapshotIndex < snapIdx);
      setSnapIdx(prev ? prev.snapshotIndex : analysis.moments[0].snapshotIndex);
    } else {
      const next = analysis.moments.find((m) => m.snapshotIndex > snapIdx);
      setSnapIdx(next ? next.snapshotIndex : analysis.moments[analysis.moments.length - 1].snapshotIndex);
    }
  };

  // Build SVG Eval Graph path
  const chartW = 360;
  const chartH = 92;
  const chartMid = chartH / 2;
  const { posAreaPath, negAreaPath, linePath, maxT } = useMemo(() => {
    const snaps = analysis.snapshots;
    if (snaps.length === 0) {
      return { posAreaPath: '', negAreaPath: '', linePath: '', maxT: 1 };
    }
    const maxTime = Math.max(0.5, snaps[snaps.length - 1].t);
    const pts = snaps.map((s) => {
      const x = (s.t / maxTime) * chartW;
      const y = chartMid - (s.evalScore / 100) * (chartH * 0.44);
      return { x, y, ev: s.evalScore };
    });

    const line = pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
    const fullClosed = `${line} L${chartW},${chartMid} L0,${chartMid} Z`;
    return {
      posAreaPath: fullClosed,
      negAreaPath: fullClosed,
      linePath: line,
      maxT: maxTime,
    };
  }, [analysis.snapshots]);

  const playheadX = activeSnap ? (activeSnap.t / maxT) * chartW : 0;
  const controlPct = activeSnap ? Math.max(2, Math.min(98, 50 + activeSnap.evalScore * 0.48)) : 50;

  const handleChartClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (analysis.snapshots.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetT = frac * maxT;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < analysis.snapshots.length; i++) {
      const d = Math.abs(analysis.snapshots[i].t - targetT);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    setIsPlaying(false);
    setSnapIdx(bestIdx);
  };

  const activeGradeMeta = activeMoment ? GRADE_META[activeMoment.grade] : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="run-review-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[820px] max-h-[calc(100dvh-28px)] flex flex-col bg-white border border-[#111111] shadow-[0_18px_56px_rgba(17,17,17,0.22)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3 border-b border-[#E6E6E2] shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#6B6B68] tabular-nums">
              <span className="text-[#111111] font-semibold">
                {analysis.mode === 'iq_max' ? 'Max' : 'Classic'}
                {analysis.adaptive ? ' · Adaptive' : ''}
              </span>
              <span>·</span>
              <span>{analysis.score.toFixed(1)}s</span>
              <span>·</span>
              <span>Tier {analysis.tierName}</span>
              {analysis.map && (
                <>
                  <span>·</span>
                  <span>{analysis.map.name}</span>
                </>
              )}
            </div>
            <h2
              id="run-review-title"
              className="mt-0.5 font-display text-[20px] font-bold tracking-tight text-[#111111] leading-tight"
            >
              Run Review
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close run review"
            className="inline-flex items-center justify-center w-8 h-8 text-[#6B6B68] hover:text-[#111111] rounded hover:bg-[#F2F2F0] transition-colors cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-[360px_1fr] gap-5">
          {/* Left column: Eval Bar + Snapshot Replay + Controls */}
          <div className="flex flex-col gap-3 min-w-0">
            <div className="flex items-stretch gap-2.5">
              {/* Vertical Eval Bar (Chess.com style: ink top = control, crimson bottom = danger) */}
              <div
                className="relative w-5 shrink-0 bg-[#111111] border border-[#111111] overflow-hidden flex flex-col justify-end"
                title={`Control eval: ${activeSnap ? (activeSnap.evalScore > 0 ? '+' : '') + activeSnap.evalScore : 0}`}
              >
                <div
                  className="w-full bg-[#DC2626] transition-[height] duration-150"
                  style={{ height: `${100 - controlPct}%` }}
                />
                <div className="absolute inset-x-0 top-1/2 h-px bg-white/45 pointer-events-none" />
                <div className="absolute top-1 inset-x-0 text-center font-mono text-[8px] font-semibold text-white/90 leading-none select-none">
                  {activeSnap && activeSnap.evalScore >= 0 ? activeSnap.evalScore : ''}
                </div>
                <div className="absolute bottom-1 inset-x-0 text-center font-mono text-[8px] font-semibold text-white leading-none select-none">
                  {activeSnap && activeSnap.evalScore < 0 ? Math.abs(activeSnap.evalScore) : ''}
                </div>
              </div>

              {/* Mini Replay Arena */}
              <div className="relative flex-1 min-w-0 aspect-[760/600] border border-[#111111] bg-white overflow-hidden">
                <canvas
                  ref={canvasRef}
                  className="w-full h-full block"
                />
                {activeSnap && (
                  <div className="absolute top-2 left-2 px-1.5 py-0.5 bg-white/90 border border-[#E6E6E2] font-mono text-[10px] font-semibold text-[#111111] tabular-nums">
                    {activeSnap.t.toFixed(1)}s
                  </div>
                )}
                {activeSnap && (
                  <div className="absolute top-2 right-2 px-1.5 py-0.5 bg-white/90 border border-[#E6E6E2] font-mono text-[10px] text-[#555552] tabular-nums">
                    {Math.round(activeSnap.nearestDist)}px clear
                  </div>
                )}
              </div>
            </div>

            {/* Scrubber */}
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10.5px] text-[#6B6B68] tabular-nums w-9">
                {activeSnap ? `${activeSnap.t.toFixed(1)}s` : '0.0s'}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, totalSnaps - 1)}
                value={Math.min(snapIdx, Math.max(0, totalSnaps - 1))}
                onChange={(e) => {
                  setIsPlaying(false);
                  setSnapIdx(Number(e.target.value));
                }}
                aria-label="Scrub run timeline"
                className="flex-1 accent-[#111111] cursor-pointer"
              />
              <span className="font-mono text-[10.5px] text-[#6B6B68] tabular-nums w-9 text-right">
                {analysis.score.toFixed(1)}s
              </span>
            </div>

            {/* Transport controls */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => jumpToMoment(-1)}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 bg-white text-[#111111] border border-[#D4D4D0] text-xs font-medium rounded-md hover:border-[#111111] transition-colors cursor-pointer"
              >
                <ChevronLeft size={14} />
                <span>Prev</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (snapIdx >= totalSnaps - 1) setSnapIdx(0);
                  setIsPlaying((p) => !p);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-[#111111] text-white text-xs font-medium rounded-md hover:bg-[#2A2A2A] transition-colors cursor-pointer"
              >
                {isPlaying ? <Pause size={13} /> : <Play size={13} fill="currentColor" />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => jumpToMoment(1)}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 bg-white text-[#111111] border border-[#D4D4D0] text-xs font-medium rounded-md hover:border-[#111111] transition-colors cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight size={14} />
              </button>
            </div>

            {/* Coach Takeaway + Phase Ratings */}
            <div className="border-t border-[#E6E6E2] pt-3">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#6B6B68]">
                Coach Takeaway
              </div>
              <p className="mt-1 text-[12.5px] text-[#111111] leading-snug">
                {analysis.coachTip}
              </p>

              <div className="mt-3 grid grid-cols-3 gap-2">
                {analysis.phases.map((ph) => (
                  <div key={ph.label} className="bg-[#F7F7F5] border border-[#E6E6E2] p-2">
                    <div className="font-mono text-[10px] text-[#6B6B68]">{ph.label}</div>
                    <div className="mt-0.5 font-mono text-[14px] font-semibold text-[#111111] tabular-nums">
                      {ph.accuracy}%
                    </div>
                    <div className="text-[10px] text-[#6B6B68] leading-tight mt-0.5">
                      {ph.note}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right column: Metrics, Eval Graph, Active Moment, Key Moments Feed */}
          <div className="flex flex-col gap-3.5 min-w-0">
            {/* Headline Metrics */}
            <div className="grid grid-cols-3 border border-[#E6E6E2] bg-[#F7F7F5] divide-x divide-[#E6E6E2] text-center font-mono tabular-nums">
              <div className="py-2.5 px-2">
                <div className="text-[10px] uppercase tracking-wider text-[#6B6B68]">Control</div>
                <div className="mt-0.5 text-[22px] font-semibold text-[#111111] leading-none">
                  {analysis.accuracy}%
                </div>
              </div>
              <div className="py-2.5 px-2">
                <div className="text-[10px] uppercase tracking-wider text-[#6B6B68]">Est. Rating</div>
                <div className="mt-0.5 text-[22px] font-semibold text-[#111111] leading-none">
                  {analysis.ratingEstimate}
                </div>
              </div>
              <div className="py-2.5 px-2">
                <div className="text-[10px] uppercase tracking-wider text-[#6B6B68]">Tightest</div>
                <div className="mt-0.5 text-[22px] font-semibold text-[#111111] leading-none">
                  {analysis.stats.tightestEscapePx !== null ? `${analysis.stats.tightestEscapePx}px` : '—'}
                </div>
              </div>
            </div>

            {/* Grade Tally Row */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 font-mono text-[10.5px] tabular-nums">
              {DISPLAY_GRADES.map((g) => {
                const meta = GRADE_META[g];
                const count = analysis.gradeCounts[g];
                return (
                  <div
                    key={g}
                    className={`border px-1.5 py-1 text-center ${count === 0 ? 'opacity-45' : ''}`}
                    style={{
                      backgroundColor: count > 0 ? meta.bg : '#F7F7F5',
                      borderColor: count > 0 ? meta.border : '#E6E6E2',
                    }}
                  >
                    <div className="font-bold leading-none" style={{ color: meta.color }}>
                      {meta.symbol} {count}
                    </div>
                    <div className="text-[9.5px] text-[#555552] mt-0.5 truncate">{meta.label}</div>
                  </div>
                );
              })}
            </div>

            {/* Interactive SVG Eval / Pressure Chart */}
            <div className="border border-[#E6E6E2] bg-white p-2">
              <div className="flex items-center justify-between font-mono text-[10px] text-[#6B6B68] mb-1 px-0.5">
                <span>Control vs Pressure Timeline</span>
                <span className="tabular-nums">Click chart to scrub</span>
              </div>
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full h-[92px] block cursor-crosshair select-none"
                onClick={handleChartClick}
              >
                <defs>
                  <clipPath id="rr-pos-clip">
                    <rect x="0" y="0" width={chartW} height={chartMid} />
                  </clipPath>
                  <clipPath id="rr-neg-clip">
                    <rect x="0" y={chartMid} width={chartW} height={chartMid} />
                  </clipPath>
                </defs>

                {/* Positive control area */}
                {posAreaPath && (
                  <path d={posAreaPath} clipPath="url(#rr-pos-clip)" fill="rgba(17, 17, 17, 0.12)" />
                )}
                {/* Negative pressure area */}
                {negAreaPath && (
                  <path d={negAreaPath} clipPath="url(#rr-neg-clip)" fill="rgba(220, 38, 38, 0.22)" />
                )}

                {/* Centerline */}
                <line
                  x1={0}
                  y1={chartMid}
                  x2={chartW}
                  y2={chartMid}
                  stroke="#DCDCD7"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />

                {/* Eval curve */}
                {linePath && (
                  <path d={linePath} fill="none" stroke="#111111" strokeWidth={1.6} />
                )}

                {/* Key moment dots */}
                {analysis.moments.map((m) => {
                  const mx = (m.t / maxT) * chartW;
                  const sn = analysis.snapshots[m.snapshotIndex];
                  const ev = sn ? sn.evalScore : 0;
                  const my = chartMid - (ev / 100) * (chartH * 0.44);
                  const isSel = activeMoment?.id === m.id;
                  return (
                    <circle
                      key={m.id}
                      cx={mx}
                      cy={my}
                      r={isSel ? 5 : 3.4}
                      fill={GRADE_META[m.grade].color}
                      stroke="#FFFFFF"
                      strokeWidth={isSel ? 1.8 : 1.1}
                    />
                  );
                })}

                {/* Playhead */}
                <line
                  x1={playheadX}
                  y1={0}
                  x2={playheadX}
                  y2={chartH}
                  stroke="#111111"
                  strokeWidth={1.4}
                />
              </svg>
            </div>

            {/* Active Moment Coach Card */}
            {activeMoment && activeGradeMeta ? (
              <div
                className="border p-3"
                style={{
                  backgroundColor: activeGradeMeta.bg,
                  borderColor: activeGradeMeta.border,
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="inline-flex items-center justify-center min-w-[26px] px-1 py-0.5 font-mono text-[11px] font-bold text-white rounded-[3px] shrink-0"
                      style={{ backgroundColor: activeGradeMeta.color }}
                    >
                      {activeGradeMeta.symbol}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[#111111] leading-tight truncate">
                        {activeMoment.title}
                      </div>
                      <div className="font-mono text-[10.5px] text-[#555552] tabular-nums">
                        {activeMoment.t.toFixed(1)}s · {activeGradeMeta.label}
                        {activeMomentIdx >= 0 ? ` · ${activeMomentIdx + 1}/${analysis.moments.length}` : ''}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-[#111111] tabular-nums shrink-0">
                    {activeMoment.metric}
                  </span>
                </div>
                <p className="mt-1.5 text-[12px] text-[#3F3F46] leading-snug">
                  {activeMoment.detail}
                </p>
              </div>
            ) : (
              <div className="border border-[#E6E6E2] bg-[#F7F7F5] p-3 text-[12px] text-[#555552]">
                Scrub the timeline or click a moment below to inspect positioning and pressure.
              </div>
            )}

            {/* Key Moments List */}
            <div className="border border-[#E6E6E2] divide-y divide-[#ECECE8] max-h-[168px] overflow-y-auto">
              {analysis.moments.length === 0 ? (
                <div className="p-3 text-[12px] text-[#6B6B68] text-center">
                  No major swings logged in this run.
                </div>
              ) : (
                analysis.moments.map((m) => {
                  const meta = GRADE_META[m.grade];
                  const selected = activeMoment?.id === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        setSnapIdx(m.snapshotIndex);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors cursor-pointer ${
                        selected ? 'bg-[#F2F2F0]' : 'bg-white hover:bg-[#F9F9F7]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="font-mono text-[10.5px] font-bold w-5 shrink-0 text-center"
                          style={{ color: meta.color }}
                        >
                          {meta.symbol}
                        </span>
                        <span className="text-[12px] font-medium text-[#111111] truncate">
                          {m.title}
                        </span>
                      </span>
                      <span className="font-mono text-[10.5px] text-[#6B6B68] tabular-nums shrink-0">
                        {m.t.toFixed(1)}s · {m.metric}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-2.5 border-t border-[#E6E6E2] flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-[#6B6B68] shrink-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
            <span>Waves cleared: <strong className="text-[#111111]">{analysis.stats.wavesSurvived}</strong></span>
            {analysis.stats.avgKeyMs !== null && (
              <span>Avg key: <strong className="text-[#111111]">{analysis.stats.avgKeyMs}ms</strong></span>
            )}
            <span>Peak threats: <strong className="text-[#111111]">{analysis.stats.peakThreats}</strong></span>
          </div>
          <span>← / → moments · Space play · Esc close</span>
        </div>
      </div>
    </div>
  );
};
