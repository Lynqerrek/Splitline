import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Anchor,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Compass,
  Crosshair,
  Eye,
  Flame,
  Keyboard,
  Layers,
  Lock,
  Navigation,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  Shuffle,
  SkipBack,
  SkipForward,
  Skull,
  Sparkles,
  TrendingDown,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import {
  computeEscapeLanes,
  computeTopEngineMoves,
  evalToWinProb,
  formatWpDelta,
  GRADE_META,
  LANE_DIRS,
  MomentActionKind,
  MoveGrade,
  predictEnemyAt,
  ReviewMoment,
  RunAnalysis,
  RunSnapshot,
  SnapshotBall,
} from '../game/analysis';
import { soundEngine } from '../game/audio';
import { ARENA_HEIGHT, ARENA_WIDTH, PLAYER_RADIUS } from '../game/constants';
import { ProceduralMap } from '../game/maps';
import {
  ActiveMoveVfx,
  createMoveVfx,
  drawMoveVfxOverlay,
  getMoveVfxShake,
} from '../game/moveVfx';
import { MoveBadge } from './MoveBadge';

interface RunReviewModalProps {
  analysis: RunAnalysis;
  onClose: () => void;
}

const DISPLAY_GRADES: MoveGrade[] = [
  'quadrilliant',
  'best',
  'tricky',
  'great',
  'optimal',
  'sharp',
  'solid',
  'slip',
  'blunder',
];

const SPEEDS = [0.5, 1, 1.5, 2] as const;

type MomentFilter = 'all' | 'top' | 'sharp' | 'slips';
type RightTab = 'moments' | 'intel' | 'summary';

interface ActionMeta {
  label: string;
  Icon: React.FC<{ size?: number; className?: string; strokeWidth?: number }>;
}

const ACTION_META: Record<MomentActionKind, ActionMeta> = {
  graze: { label: 'Graze', Icon: Zap },
  juke: { label: 'Juke', Icon: Shuffle },
  zone: { label: 'Target Zone', Icon: Crosshair },
  blue: { label: 'Blue Orb', Icon: CircleDot },
  key: { label: 'Key Prompt', Icon: Keyboard },
  camp: { label: 'Anti-Camp', Icon: ShieldAlert },
  wave: { label: 'Wave Clear', Icon: Waves },
  breakout: { label: 'Bait Escape', Icon: ArrowUpRight },
  pinned: { label: 'Boxed', Icon: Lock },
  drift: { label: 'Drift / Dive', Icon: TrendingDown },
  engine: { label: 'Engine Line', Icon: Navigation },
  anchor: { label: 'Still-Hand', Icon: Anchor },
  combo: { label: 'Dual-Task', Icon: Layers },
  read: { label: 'Board Read', Icon: Eye },
  streak: { label: 'Hot Streak', Icon: Flame },
  death: { label: 'Impact', Icon: Skull },
};

interface InterpolatedBall extends SnapshotBall {
  alpha: number;
}

interface InterpolatedFrame {
  t: number;
  px: number;
  py: number;
  dashActive: boolean;
  balls: InterpolatedBall[];
  zone: {
    x: number;
    y: number;
    r: number;
    kind: 'blue' | 'zone';
    frac: number;
  } | null;
  keyChar: string | null;
  keyFrac: number;
  warnings: RunSnapshot['warnings'];
  evalScore: number;
  winProb: number;
  nearestDist: number;
  activeThreats: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function findSnapshotIdxAtOrBefore(snapshots: RunSnapshot[], targetT: number): number {
  let lo = 0;
  let hi = snapshots.length - 1;
  if (hi < 0) return -1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (snapshots[mid].t <= targetT) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  color: string,
  width = 2.4,
) {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const len = Math.hypot(dx, dy);
  if (len < 6) return;
  const angle = Math.atan2(dy, dx);
  const head = 9;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(fromX, fromY);
  ctx.lineTo(toX - Math.cos(angle) * (head * 0.6), toY - Math.sin(angle) * (head * 0.6));
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - Math.cos(angle - Math.PI / 6) * head, toY - Math.sin(angle - Math.PI / 6) * head);
  ctx.lineTo(toX - Math.cos(angle + Math.PI / 6) * head, toY - Math.sin(angle + Math.PI / 6) * head);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function sampleFrameAt(snapshots: RunSnapshot[], targetT: number): InterpolatedFrame | null {
  const n = snapshots.length;
  if (n === 0) return null;

  const first = snapshots[0];
  const last = snapshots[n - 1];
  const t = clamp(targetT, first.t, last.t);

  if (n === 1 || t <= first.t) {
    return {
      t: first.t,
      px: first.px,
      py: first.py,
      dashActive: !!first.dashActive,
      balls: first.balls.map((b) => ({ ...b, alpha: 1 })),
      zone: first.zone ? { ...first.zone, frac: first.zone.frac ?? 1 } : null,
      keyChar: first.keyChar,
      keyFrac: first.keyFrac ?? 1,
      warnings: first.warnings,
      evalScore: first.evalScore,
      winProb: first.winProb ?? evalToWinProb(first.evalScore),
      nearestDist: first.nearestDist,
      activeThreats: first.activeThreats,
    };
  }
  if (t >= last.t) {
    return {
      t: last.t,
      px: last.px,
      py: last.py,
      dashActive: !!last.dashActive,
      balls: last.balls.map((b) => ({ ...b, alpha: 1 })),
      zone: last.zone ? { ...last.zone, frac: last.zone.frac ?? 1 } : null,
      keyChar: last.keyChar,
      keyFrac: last.keyFrac ?? 1,
      warnings: last.warnings,
      evalScore: last.evalScore,
      winProb: last.winProb ?? evalToWinProb(last.evalScore),
      nearestDist: last.nearestDist,
      activeThreats: last.activeThreats,
    };
  }

  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (snapshots[mid].t <= t) lo = mid;
    else hi = mid;
  }

  const s0 = snapshots[lo];
  const s1 = snapshots[hi];
  const span = s1.t - s0.t;
  const alpha = span > 0.0001 ? clamp((t - s0.t) / span, 0, 1) : 0;

  const b1Map = new Map<number, SnapshotBall>();
  for (let i = 0; i < s1.balls.length; i++) {
    b1Map.set(s1.balls[i].id, s1.balls[i]);
  }
  const seen = new Set<number>();
  const balls: InterpolatedBall[] = [];

  for (let i = 0; i < s0.balls.length; i++) {
    const a = s0.balls[i];
    const b = b1Map.get(a.id);
    if (b) {
      seen.add(b.id);
      const distSq = (b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y);
      if (distSq < 180 * 180) {
        balls.push({
          id: a.id,
          x: lerp(a.x, b.x, alpha),
          y: lerp(a.y, b.y, alpha),
          vx: lerp(a.vx ?? 0, b.vx ?? 0, alpha),
          vy: lerp(a.vy ?? 0, b.vy ?? 0, alpha),
          r: lerp(a.r, b.r, alpha),
          arch: b.arch,
          bounces: b.bounces ?? a.bounces,
          alpha: 1,
        });
      } else {
        balls.push({ ...(alpha < 0.5 ? a : b), alpha: 1 });
      }
    } else if (alpha < 0.85) {
      balls.push({
        ...a,
        x: a.x + (a.vx ?? 0) * (span * alpha),
        y: a.y + (a.vy ?? 0) * (span * alpha),
        alpha: 1 - alpha,
      });
    }
  }

  for (let i = 0; i < s1.balls.length; i++) {
    const b = s1.balls[i];
    if (!seen.has(b.id) && alpha > 0.1) {
      balls.push({ ...b, alpha });
    }
  }

  let zone: InterpolatedFrame['zone'] = null;
  if (s0.zone && s1.zone && s0.zone.x === s1.zone.x && s0.zone.y === s1.zone.y && s0.zone.kind === s1.zone.kind) {
    zone = {
      x: s0.zone.x,
      y: s0.zone.y,
      r: lerp(s0.zone.r, s1.zone.r, alpha),
      kind: s0.zone.kind,
      frac: lerp(s0.zone.frac ?? 1, s1.zone.frac ?? 1, alpha),
    };
  } else {
    const srcZone = alpha < 0.5 ? s0.zone : s1.zone;
    if (srcZone) zone = { ...srcZone, frac: srcZone.frac ?? 1 };
  }

  const keyChar = alpha < 0.5 ? s0.keyChar : s1.keyChar;
  const keyFrac =
    s0.keyChar && s1.keyChar && s0.keyChar === s1.keyChar
      ? lerp(s0.keyFrac ?? 1, s1.keyFrac ?? 1, alpha)
      : (alpha < 0.5 ? s0.keyFrac : s1.keyFrac) ?? 1;

  return {
    t,
    px: lerp(s0.px, s1.px, alpha),
    py: lerp(s0.py, s1.py, alpha),
    dashActive: alpha < 0.5 ? !!s0.dashActive : !!s1.dashActive,
    balls,
    zone,
    keyChar,
    keyFrac,
    warnings: alpha < 0.5 ? s0.warnings : s1.warnings,
    evalScore: lerp(s0.evalScore, s1.evalScore, alpha),
    winProb: lerp(
      s0.winProb ?? evalToWinProb(s0.evalScore),
      s1.winProb ?? evalToWinProb(s1.evalScore),
      alpha,
    ),
    nearestDist: lerp(s0.nearestDist, s1.nearestDist, alpha),
    activeThreats: alpha < 0.5 ? s0.activeThreats : s1.activeThreats,
  };
}

function drawFrameToCanvas(
  canvas: HTMLCanvasElement,
  frame: InterpolatedFrame,
  snapshots: RunSnapshot[],
  map: ProceduralMap | null,
  activeMoment: ReviewMoment | null,
  pulsePhase: number,
  alwaysLanes: boolean,
  alwaysEngine: boolean,
  vfx: ActiveMoveVfx | null = null,
  nowMs = 0,
): { openLanes: number; engineLabel: string; vfxActive: boolean } {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { openLanes: 8, engineLabel: 'E', vfxActive: false };

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const viewW = canvas.clientWidth || 440;
  const viewH = canvas.clientHeight || 347;
  const targetW = Math.max(1, Math.round(viewW * dpr));
  const targetH = Math.max(1, Math.round(viewH * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const shake = getMoveVfxShake(vfx, nowMs);
  ctx.setTransform(targetW / ARENA_WIDTH, 0, 0, targetH / ARENA_HEIGHT, 0, 0);
  if (shake.dx !== 0 || shake.dy !== 0) {
    ctx.translate(shake.dx, shake.dy);
  }

  // Paper base (padded so micro camera shake never reveals edge gaps)
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(-24, -24, ARENA_WIDTH + 48, ARENA_HEIGHT + 48);

  // Drafting dot grid
  ctx.fillStyle = '#E5E5E0';
  for (let gx = 48; gx < ARENA_WIDTH; gx += 48) {
    for (let gy = 48; gy < ARENA_HEIGHT; gy += 48) {
      ctx.fillRect(gx - 1, gy - 1, 2, 2);
    }
  }

  // Map walls
  if (map) {
    ctx.fillStyle = 'rgba(17, 17, 17, 0.08)';
    for (let i = 0; i < map.walls.length; i++) {
      const w = map.walls[i];
      ctx.fillRect(w.x + 3, w.y + 3, w.w, w.h);
    }
    ctx.fillStyle = '#EAEAE6';
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2;
    for (let i = 0; i < map.walls.length; i++) {
      const w = map.walls[i];
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeRect(w.x, w.y, w.w, w.h);
    }
    for (let i = 0; i < map.triangles.length; i++) {
      const tr = map.triangles[i];
      ctx.beginPath();
      ctx.moveTo(tr.ax, tr.ay);
      ctx.lineTo(tr.bx, tr.by);
      ctx.lineTo(tr.cx, tr.cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // Wave warning bars
  for (let i = 0; i < frame.warnings.length; i++) {
    const w = frame.warnings[i];
    const segs: [number, number][] = [];
    if (w.gapStart !== null && w.gapEnd !== null) {
      if (w.gapStart > w.start + 4) segs.push([w.start, w.gapStart]);
      if (w.end > w.gapEnd + 4) segs.push([w.gapEnd, w.end]);
    } else {
      segs.push([w.start, w.end]);
    }
    const barAlpha = 0.55 + Math.sin(pulsePhase * 6) * 0.25;
    ctx.fillStyle = `rgba(220, 38, 38, ${barAlpha.toFixed(2)})`;
    for (let s = 0; s < segs.length; s++) {
      const [a, b] = segs[s];
      const span = b - a;
      if (w.edge === 'top') ctx.fillRect(a, 0, span, 9);
      else if (w.edge === 'bottom') ctx.fillRect(a, ARENA_HEIGHT - 9, span, 9);
      else if (w.edge === 'left') ctx.fillRect(0, a, 9, span);
      else ctx.fillRect(ARENA_WIDTH - 9, a, 9, span);
    }
  }

  const gradeColor = activeMoment ? GRADE_META[activeMoment.grade].color : null;

  // Target zone or blue orb
  if (frame.zone) {
    const z = frame.zone;
    const urgent = z.frac < 0.35;
    if (z.kind === 'blue') {
      ctx.save();
      ctx.fillStyle = '#EFF6FF';
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = urgent ? '#DC2626' : '#1D4ED8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.r + 4.5, -Math.PI / 2, -Math.PI / 2 + z.frac * Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.save();
      ctx.strokeStyle = urgent ? 'rgba(220, 38, 38, 0.35)' : 'rgba(17, 17, 17, 0.22)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = urgent ? '#DC2626' : '#111111';
      ctx.lineWidth = urgent ? 2.4 : 1.9;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.r + 4.5, -Math.PI / 2, -Math.PI / 2 + z.frac * Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = urgent ? '#DC2626' : '#111111';
      ctx.beginPath();
      ctx.arc(z.x, z.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Smooth fading player trail (O(log n) lookup via binary search)
  const trailDur = activeMoment ? 1.0 : 0.65;
  const trailStart = frame.t - trailDur;
  const trailPts: { x: number; y: number; t: number }[] = [];
  const trailEndIdx = findSnapshotIdxAtOrBefore(snapshots, frame.t);
  for (let i = trailEndIdx; i >= 0; i--) {
    const s = snapshots[i];
    if (s.t < trailStart) break;
    trailPts.push({ x: s.px, y: s.py, t: s.t });
  }
  trailPts.reverse();
  trailPts.push({ x: frame.px, y: frame.py, t: frame.t });

  if (trailPts.length >= 2) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < trailPts.length; i++) {
      const p0 = trailPts[i - 1];
      const p1 = trailPts[i];
      const ageFrac = clamp((p1.t - trailStart) / trailDur, 0, 1);
      ctx.strokeStyle = gradeColor
        ? hexToRgba(gradeColor, ageFrac * 0.56)
        : `rgba(17, 17, 17, ${(ageFrac * 0.3).toFixed(3)})`;
      ctx.lineWidth = 1.5 + ageFrac * (activeMoment ? 3.2 : 2.3);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Escape Lane Compass (live toggle OR moment annotation)
  const laneRes = computeEscapeLanes(frame, map);
  if (alwaysLanes || activeMoment?.showLanes) {
    ctx.save();
    ctx.lineCap = 'round';
    for (let d = 0; d < 8; d++) {
      const isOpen = (laneRes.openMask & (1 << d)) !== 0;
      const dx = LANE_DIRS[d][0];
      const dy = LANE_DIRS[d][1];
      const r0 = PLAYER_RADIUS + 13;
      const r1 = isOpen ? 76 : 42;
      ctx.strokeStyle = isOpen ? 'rgba(21, 128, 61, 0.7)' : 'rgba(220, 38, 38, 0.48)';
      ctx.lineWidth = isOpen ? 2.4 : 1.7;
      ctx.setLineDash(isOpen ? [] : [3, 3]);
      ctx.beginPath();
      ctx.moveTo(frame.px + dx * r0, frame.py + dy * r0);
      ctx.lineTo(frame.px + dx * r1, frame.py + dy * r1);
      ctx.stroke();

      if (isOpen) {
        ctx.fillStyle = 'rgba(21, 128, 61, 0.88)';
        ctx.beginPath();
        ctx.arc(frame.px + dx * r1, frame.py + dy * r1, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // Full-field Enemy Trajectory Projections + Top 2 Physics-Aware Optimal Moves (#1 BEST + #2 ALT)
  const showEngine = alwaysEngine || !!activeMoment?.showEngineLine;
  const moves = showEngine ? computeTopEngineMoves(frame, map, 2) : [];
  const primaryMove = moves[0] ?? null;

  if (showEngine) {
    // Project EVERY moving enemy's next 0.42s path (bounce-aware & seeker-curved!)
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < frame.balls.length; i++) {
      const b = frame.balls[i];
      const spd = Math.hypot(b.vx ?? 0, b.vy ?? 0);
      if (spd < 30) continue;
      const proj = predictEnemyAt(b, 0.42, frame.px, frame.py);
      const midProj = predictEnemyAt(b, 0.21, frame.px, frame.py);
      const near = Math.hypot(b.x - frame.px, b.y - frame.py) < 220;
      ctx.strokeStyle = near ? 'rgba(220, 38, 38, 0.28)' : 'rgba(17, 17, 17, 0.11)';
      ctx.lineWidth = near ? 1.5 : 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.quadraticCurveTo(midProj.x, midProj.y, proj.x, proj.y);
      ctx.stroke();

      if (near) {
        ctx.fillStyle = 'rgba(220, 38, 38, 0.32)';
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.setLineDash([]);
    ctx.restore();

    // Draw #2 ALT backup line first (subtle slate curve behind #1)
    const altMove = moves[1] ?? null;
    if (altMove && altMove.points.length >= 2 && altMove.kind !== 'hold') {
      const pts = altMove.points;
      ctx.save();
      ctx.strokeStyle = 'rgba(71, 85, 105, 0.5)';
      ctx.lineWidth = 1.9;
      ctx.setLineDash([4, 4]);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      if (pts.length >= 3) {
        ctx.quadraticCurveTo(pts[1].x, pts[1].y, pts[2].x, pts[2].y);
      } else {
        ctx.lineTo(pts[1].x, pts[1].y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      const tip = pts[pts.length - 1];
      ctx.fillStyle = 'rgba(71, 85, 105, 0.65)';
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '600 8.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ALT', clamp(tip.x, 18, ARENA_WIDTH - 18), clamp(tip.y - 10, 12, ARENA_HEIGHT - 12));
      ctx.restore();
    }

    // Draw #1 BEST optimal move (curved 2-step emerald path OR calm HOLD halo)
    if (primaryMove) {
      if (primaryMove.kind === 'hold') {
        ctx.save();
        ctx.strokeStyle = '#059669';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(frame.px, frame.py, PLAYER_RADIUS + 14 + Math.sin(pulsePhase * 4) * 2.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        const tag = `BEST · HOLD`;
        ctx.font = '700 9.5px "IBM Plex Mono", monospace';
        const tw = ctx.measureText(tag).width + 10;
        const lx = clamp(frame.px, tw / 2 + 6, ARENA_WIDTH - tw / 2 - 6);
        const ly = clamp(frame.py - PLAYER_RADIUS - 28, 14, ARENA_HEIGHT - 14);
        ctx.fillStyle = '#059669';
        roundRect(ctx, lx - tw / 2, ly - 8, tw, 16, 4);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, lx, ly + 0.5);
        ctx.restore();
      } else {
        const pts = primaryMove.points;
        const endPt = pts[pts.length - 1];
        const prevPt = pts.length >= 3 ? pts[1] : pts[0];
        ctx.save();
        ctx.strokeStyle = '#059669';
        ctx.lineWidth = primaryMove.kind === 'burst' ? 3.2 : 2.7;
        ctx.setLineDash(primaryMove.kind === 'burst' ? [] : [6, 4]);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        if (pts.length >= 3) {
          ctx.quadraticCurveTo(pts[1].x, pts[1].y, pts[2].x, pts[2].y);
        } else {
          ctx.lineTo(pts[1].x, pts[1].y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        if (pts.length >= 3) {
          // Subtle midpoint node showing where the curve bends
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = '#059669';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(pts[1].x, pts[1].y, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        const ang = Math.atan2(endPt.y - prevPt.y, endPt.x - prevPt.x);
        const head = 8.5;
        ctx.fillStyle = '#059669';
        ctx.beginPath();
        ctx.moveTo(endPt.x, endPt.y);
        ctx.lineTo(endPt.x - Math.cos(ang - Math.PI / 6) * head, endPt.y - Math.sin(ang - Math.PI / 6) * head);
        ctx.lineTo(endPt.x - Math.cos(ang + Math.PI / 6) * head, endPt.y - Math.sin(ang + Math.PI / 6) * head);
        ctx.closePath();
        ctx.fill();

        const tag = `BEST ${primaryMove.label}`;
        ctx.font = '700 9.5px "IBM Plex Mono", monospace';
        const tw = ctx.measureText(tag).width + 8;
        const lx = clamp(endPt.x + Math.cos(ang) * 18, tw / 2 + 6, ARENA_WIDTH - tw / 2 - 6);
        const ly = clamp(endPt.y + Math.sin(ang) * 14, 14, ARENA_HEIGHT - 14);
        ctx.fillStyle = '#059669';
        roundRect(ctx, lx - tw / 2, ly - 8, tw, 16, 4);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, lx, ly + 0.5);
        ctx.restore();
      }
    }
  }

  // Closest threat & exact tagged/killer ball
  let nearestBall: InterpolatedBall | null = null;
  let nearestGap = Infinity;
  let killerBall: InterpolatedBall | null = null;
  let taggedBall: InterpolatedBall | null = null;
  for (let i = 0; i < frame.balls.length; i++) {
    const b = frame.balls[i];
    if (activeMoment?.killerId !== undefined && b.id === activeMoment.killerId) {
      killerBall = b;
    }
    if (activeMoment?.focusBallId !== undefined && b.id === activeMoment.focusBallId) {
      taggedBall = b;
    }
    const d = Math.hypot(b.x - frame.px, b.y - frame.py) - (PLAYER_RADIUS + b.r);
    if (d < nearestGap) {
      nearestGap = d;
      nearestBall = b;
    }
  }
  const focusBall =
    activeMoment?.action === 'death' && killerBall
      ? killerBall
      : taggedBall ?? nearestBall;

  // Balls
  for (let i = 0; i < frame.balls.length; i++) {
    const b = frame.balls[i];
    ctx.save();
    ctx.globalAlpha = b.alpha;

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
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 0.48, 0, Math.PI * 2);
      ctx.stroke();
    } else if (b.arch === 'charger') {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.moveTo(b.x, b.y - b.r * 1.12);
      ctx.lineTo(b.x + b.r * 1.12, b.y);
      ctx.lineTo(b.x, b.y + b.r * 1.12);
      ctx.lineTo(b.x - b.r * 1.12, b.y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (b.arch === 'bouncer') {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r - 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = b.bounces && b.bounces > 0 ? '#DC2626' : '#9CA3AF';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r + 0.5, 0, Math.PI * 2);
      ctx.stroke();
      if (b.bounces !== undefined && b.bounces > 0) {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '600 9.5px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(b.bounces), b.x, b.y + 0.5);
      }
    } else if (b.arch === 'weaver') {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(b.x - b.r * 0.52, b.y);
      ctx.quadraticCurveTo(b.x - b.r * 0.2, b.y - 4.5, b.x, b.y);
      ctx.quadraticCurveTo(b.x + b.r * 0.2, b.y + 4.5, b.x + b.r * 0.52, b.y);
      ctx.stroke();
    } else if (b.arch === 'splitter') {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(b.x - b.r * 0.55, b.y);
      ctx.lineTo(b.x + b.r * 0.55, b.y);
      ctx.stroke();
    } else if (b.arch === 'orbiter') {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = b.arch === 'seeker' ? '#DC2626' : '#FFFFFF';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Moment-specific annotations
  if (activeMoment && gradeColor) {
    const pulse = 1 + Math.sin(pulsePhase * 4.5) * 0.1;

    if (
      focusBall &&
      (activeMoment.action === 'death' ||
        activeMoment.action === 'graze' ||
        activeMoment.action === 'juke' ||
        activeMoment.action === 'pinned' ||
        activeMoment.action === 'drift' ||
        activeMoment.action === 'key' ||
        activeMoment.action === 'zone' ||
        activeMoment.action === 'blue' ||
        activeMoment.action === 'anchor' ||
        activeMoment.action === 'combo' ||
        activeMoment.action === 'streak')
    ) {
      ctx.save();
      ctx.strokeStyle = gradeColor;
      ctx.lineWidth = activeMoment.action === 'death' ? 2.8 : 2.1;
      ctx.beginPath();
      ctx.arc(focusBall.x, focusBall.y, focusBall.r + 6 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const speed = Math.hypot(focusBall.vx ?? 0, focusBall.vy ?? 0);
      if (speed > 20) {
        const ux = (focusBall.vx ?? 0) / speed;
        const uy = (focusBall.vy ?? 0) / speed;
        const arrowLen = clamp(speed * 0.18, 28, 64);
        drawArrow(
          ctx,
          focusBall.x - ux * arrowLen,
          focusBall.y - uy * arrowLen,
          focusBall.x - ux * (focusBall.r + 4),
          focusBall.y - uy * (focusBall.r + 4),
          hexToRgba(gradeColor, 0.85),
          2.2,
        );

        // Projected forward TTC vector (0.35s lookahead path)
        if (activeMoment.action !== 'death') {
          const projLen = clamp(speed * 0.35, 30, 108);
          const tx = clamp(focusBall.x + ux * projLen, 10, ARENA_WIDTH - 10);
          const ty = clamp(focusBall.y + uy * projLen, 10, ARENA_HEIGHT - 10);
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = hexToRgba(gradeColor, 0.48);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(focusBall.x + ux * (focusBall.r + 2), focusBall.y + uy * (focusBall.r + 2));
          ctx.lineTo(tx, ty);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = hexToRgba(gradeColor, 0.58);
          ctx.beginPath();
          ctx.arc(tx, ty, 2.6, 0, Math.PI * 2);
          ctx.fill();
          if (activeMoment.ttcSec !== undefined && activeMoment.ttcSec <= 1.2) {
            const ttcLabel = `TTC ${activeMoment.ttcSec.toFixed(2)}s`;
            ctx.font = '600 9.5px "IBM Plex Mono", monospace';
            const lw = ctx.measureText(ttcLabel).width + 8;
            const lx = clamp(tx, lw / 2 + 6, ARENA_WIDTH - lw / 2 - 6);
            const ly = clamp(ty - 12, 12, ARENA_HEIGHT - 12);
            ctx.fillStyle = 'rgba(17, 17, 17, 0.78)';
            roundRect(ctx, lx - lw / 2, ly - 7.5, lw, 15, 3);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(ttcLabel, lx, ly + 0.5);
          }
          ctx.restore();
        }
      }

      if (activeMoment.action === 'graze' || (activeMoment.action === 'pinned' && nearestGap < 95)) {
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = gradeColor;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(frame.px, frame.py);
        ctx.lineTo(focusBall.x, focusBall.y);
        ctx.stroke();
        ctx.setLineDash([]);

        const mx = (frame.px + focusBall.x) / 2;
        const my = (frame.py + focusBall.y) / 2;
        const label = `${Math.max(1, Math.round(nearestGap))}px`;
        ctx.font = '600 11px "IBM Plex Mono", monospace';
        const tw = ctx.measureText(label).width + 10;
        ctx.fillStyle = gradeColor;
        roundRect(ctx, mx - tw / 2, my - 9, tw, 18, 4);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, mx, my + 0.5);
        ctx.restore();
      }
    }

    if (activeMoment.action === 'camp' || activeMoment.action === 'pinned') {
      const boxR = 32 * pulse;
      ctx.save();
      ctx.strokeStyle = hexToRgba(gradeColor, 0.65);
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 5]);
      roundRect(ctx, frame.px - boxR, frame.py - boxR, boxR * 2, boxR * 2, 8);
      ctx.stroke();
      ctx.restore();
    }

    if (activeMoment.action === 'juke' || (activeMoment.grade === 'tricky' && activeMoment.action === 'breakout')) {
      const nextIdx = findSnapshotIdxAtOrBefore(snapshots, frame.t + 0.26);
      const nextSnap =
        nextIdx >= 0 && snapshots[nextIdx].t > frame.t + 0.08
          ? snapshots[nextIdx]
          : nextIdx + 1 < snapshots.length
            ? snapshots[nextIdx + 1]
            : null;
      if (nextSnap) {
        const dxOut = nextSnap.px - frame.px;
        const dyOut = nextSnap.py - frame.py;
        const lenOut = Math.hypot(dxOut, dyOut);
        if (lenOut > 10) {
          const ux = dxOut / lenOut;
          const uy = dyOut / lenOut;
          const reach = clamp(lenOut * 1.1, 34, 72);
          ctx.save();
          ctx.setLineDash([5, 4]);
          drawArrow(
            ctx,
            frame.px + ux * (PLAYER_RADIUS + 4),
            frame.py + uy * (PLAYER_RADIUS + 4),
            frame.px + ux * reach,
            frame.py + uy * reach,
            gradeColor,
            2.6,
          );
          ctx.restore();
        }
        if (activeMoment.jukeTurnDeg) {
          const chipLabel = `${activeMoment.jukeTurnDeg}° cut`;
          ctx.save();
          ctx.font = '700 10.5px "IBM Plex Mono", monospace';
          const tw = ctx.measureText(chipLabel).width + 10;
          const cy = clamp(frame.py + PLAYER_RADIUS + 26, 16, ARENA_HEIGHT - 16);
          ctx.fillStyle = gradeColor;
          roundRect(ctx, frame.px - tw / 2, cy - 9, tw, 18, 4);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(chipLabel, frame.px, cy + 0.5);
          ctx.restore();
        }
      }
    }

    const ringR = PLAYER_RADIUS + 14 + Math.sin(pulsePhase * 3.8) * 3;
    ctx.save();
    ctx.strokeStyle = gradeColor;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(frame.px, frame.py, ringR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = hexToRgba(gradeColor, 0.14);
    ctx.beginPath();
    ctx.arc(frame.px, frame.py, ringR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (nearestBall && nearestGap < 85) {
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = nearestGap < 24 ? 'rgba(220, 38, 38, 0.55)' : 'rgba(17, 17, 17, 0.25)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(frame.px, frame.py);
    ctx.lineTo(nearestBall.x, nearestBall.y);
    ctx.stroke();
    ctx.restore();
  }

  if (frame.dashActive) {
    ctx.save();
    ctx.strokeStyle = 'rgba(17, 17, 17, 0.45)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(frame.px, frame.py, PLAYER_RADIUS + 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Player dot
  ctx.fillStyle = '#111111';
  ctx.beginPath();
  ctx.arc(frame.px, frame.py, PLAYER_RADIUS, 0, Math.PI * 2);
  ctx.fill();

  if (frame.keyChar) {
    const urgent = frame.keyFrac < 0.35;
    ctx.save();
    ctx.strokeStyle = urgent ? '#DC2626' : '#111111';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(
      frame.px,
      frame.py,
      PLAYER_RADIUS + 6,
      -Math.PI / 2,
      -Math.PI / 2 + frame.keyFrac * Math.PI * 2,
    );
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 12px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(frame.keyChar.toUpperCase(), frame.px, frame.py + 0.5);
  }

  const vfxActive = drawMoveVfxOverlay(ctx, vfx, frame.px, frame.py, nowMs);

  return {
    openLanes: laneRes.openCount,
    engineLabel: primaryMove ? primaryMove.label : '',
    vfxActive,
  };
}

export const RunReviewModal: React.FC<RunReviewModalProps> = ({ analysis, onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const evalDangerRef = useRef<HTMLDivElement | null>(null);
  const evalTopLabelRef = useRef<HTMLDivElement | null>(null);
  const evalBotLabelRef = useRef<HTMLDivElement | null>(null);
  const timePillRef = useRef<HTMLDivElement | null>(null);
  const clearPillRef = useRef<HTMLDivElement | null>(null);
  const scrubberTimeRef = useRef<HTMLSpanElement | null>(null);
  const scrubberFillRef = useRef<HTMLDivElement | null>(null);
  const scrubberThumbRef = useRef<HTMLDivElement | null>(null);
  const playheadRef = useRef<SVGLineElement | null>(null);
  const badgeOverlayRef = useRef<HTMLDivElement | null>(null);
  const hoverReadoutRef = useRef<HTMLSpanElement | null>(null);
  const momentRowRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const scrubbingRef = useRef(false);
  const chartScrubbingRef = useRef(false);
  const needsDrawRef = useRef(true);
  const activeVfxRef = useRef<ActiveMoveVfx | null>(null);
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    reducedMotionRef.current =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  }, []);

  const triggerMoveVfx = useCallback((moment: ReviewMoment | null) => {
    if (!moment || reducedMotionRef.current) {
      activeVfxRef.current = null;
      return;
    }
    activeVfxRef.current = createMoveVfx(moment, performance.now());
  }, []);

  const snapshots = analysis.snapshots;
  const minT = snapshots.length > 0 ? snapshots[0].t : 0;
  const maxT = snapshots.length > 0 ? Math.max(minT + 0.1, snapshots[snapshots.length - 1].t) : 1;

  const initialMoment = useMemo(() => {
    const endVerdict = analysis.moments.find((m) => m.grade === 'blunder');
    return endVerdict ?? analysis.moments[analysis.moments.length - 1] ?? null;
  }, [analysis.moments]);

  const initialT = initialMoment ? initialMoment.t : maxT;

  const playTimeRef = useRef<number>(initialT);
  const isPlayingRef = useRef<boolean>(false);
  const speedRef = useRef<number>(1);
  const pauseOnMomentsRef = useRef<boolean>(true);
  const alwaysLanesRef = useRef<boolean>(false);
  const alwaysEngineRef = useRef<boolean>(false);
  const skipMomentIdRef = useRef<number | null>(null);
  const activeMomentRef = useRef<ReviewMoment | null>(initialMoment);
  const pulseRef = useRef<number>(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [pauseOnMoments, setPauseOnMoments] = useState(true);
  const [alwaysLanes, setAlwaysLanes] = useState(false);
  const [alwaysEngine, setAlwaysEngine] = useState(false);
  const [activeMoment, setActiveMoment] = useState<ReviewMoment | null>(initialMoment);
  const [activeTab, setActiveTab] = useState<RightTab>('moments');
  const [momentFilter, setMomentFilter] = useState<MomentFilter>('all');
  const [showAllStats, setShowAllStats] = useState(false);
  const [badgeKey, setBadgeKey] = useState(0);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
    needsDrawRef.current = true;
  }, [isPlaying]);
  useEffect(() => {
    speedRef.current = playbackSpeed;
  }, [playbackSpeed]);
  useEffect(() => {
    pauseOnMomentsRef.current = pauseOnMoments;
  }, [pauseOnMoments]);
  useEffect(() => {
    alwaysLanesRef.current = alwaysLanes;
    needsDrawRef.current = true;
  }, [alwaysLanes]);
  useEffect(() => {
    alwaysEngineRef.current = alwaysEngine;
    needsDrawRef.current = true;
  }, [alwaysEngine]);
  useEffect(() => {
    activeMomentRef.current = activeMoment;
    needsDrawRef.current = true;
  }, [activeMoment]);
  useEffect(() => {
    needsDrawRef.current = true;
  }, [activeTab]);

  const filterCounts = useMemo(() => {
    const top = analysis.moments.filter(
      (m) =>
        m.grade === 'quadrilliant' ||
        m.grade === 'best' ||
        m.grade === 'tricky' ||
        m.grade === 'great',
    ).length;
    const sharp = analysis.moments.filter(
      (m) => m.grade === 'optimal' || m.grade === 'sharp' || m.grade === 'solid',
    ).length;
    const slips = analysis.moments.filter(
      (m) => m.grade === 'slip' || m.grade === 'blunder',
    ).length;
    return { all: analysis.moments.length, top, sharp, slips };
  }, [analysis.moments]);

  // Top 3 rarest & best positive moves for the spotlight strip beneath the replay bar
  const topHighlights = useMemo(() => {
    const rarityScore: Partial<Record<MoveGrade, number>> = {
      quadrilliant: 1200,
      best: 900,
      tricky: 700,
      great: 500,
      optimal: 320,
      sharp: 240,
      solid: 120,
    };
    return analysis.moments
      .filter((m) => rarityScore[m.grade] !== undefined && m.action !== 'death')
      .sort((a, b) => {
        const ra = rarityScore[a.grade] ?? 0;
        const rb = rarityScore[b.grade] ?? 0;
        if (rb !== ra) return rb - ra;
        const dA = a.wpDelta ?? (evalToWinProb(a.evalAfter) - evalToWinProb(a.evalBefore));
        const dB = b.wpDelta ?? (evalToWinProb(b.evalAfter) - evalToWinProb(b.evalBefore));
        const impactA = dA + (a.jukeTurnDeg ?? 0) * 0.2;
        const impactB = dB + (b.jukeTurnDeg ?? 0) * 0.2;
        return impactB - impactA;
      })
      .slice(0, 3);
  }, [analysis.moments]);

  const filteredMoments = useMemo(() => {
    if (momentFilter === 'top') {
      return analysis.moments.filter(
        (m) =>
          m.grade === 'quadrilliant' ||
          m.grade === 'best' ||
          m.grade === 'tricky' ||
          m.grade === 'great',
      );
    }
    if (momentFilter === 'sharp') {
      return analysis.moments.filter(
        (m) => m.grade === 'optimal' || m.grade === 'sharp' || m.grade === 'solid',
      );
    }
    if (momentFilter === 'slips') {
      return analysis.moments.filter(
        (m) => m.grade === 'slip' || m.grade === 'blunder',
      );
    }
    return analysis.moments;
  }, [analysis.moments, momentFilter]);

  const findMomentNear = useCallback(
    (t: number, windowSec = 0.22): ReviewMoment | null => {
      let best: ReviewMoment | null = null;
      let bestDiff = windowSec;
      for (let i = 0; i < analysis.moments.length; i++) {
        const m = analysis.moments[i];
        const diff = Math.abs(m.t - t);
        if (diff <= bestDiff) {
          bestDiff = diff;
          best = m;
        }
      }
      return best;
    },
    [analysis.moments],
  );

  const syncVisualsAtTime = useCallback(
    (t: number, currentMoment: ReviewMoment | null) => {
      const frame = sampleFrameAt(snapshots, t);
      if (!frame) return;

      let openLanes = 8;
      let vfxActive = false;
      if (canvasRef.current) {
        const res = drawFrameToCanvas(
          canvasRef.current,
          frame,
          snapshots,
          analysis.map,
          currentMoment,
          pulseRef.current,
          alwaysLanesRef.current,
          alwaysEngineRef.current,
          activeVfxRef.current,
          performance.now(),
        );
        openLanes = res.openLanes;
        vfxActive = res.vfxActive;
      }
      if (activeVfxRef.current && !vfxActive) {
        activeVfxRef.current = null;
      }

      const frac = clamp((t - minT) / (maxT - minT), 0, 1);
      const wpPct = clamp(frame.winProb, 0, 100);
      if (evalDangerRef.current) {
        evalDangerRef.current.style.height = `${clamp(100 - wpPct, 0, 100)}%`;
      }
      if (evalTopLabelRef.current) {
        evalTopLabelRef.current.textContent = wpPct >= 50 ? `${Math.round(wpPct)}%` : '';
      }
      if (evalBotLabelRef.current) {
        evalBotLabelRef.current.textContent =
          wpPct < 50 ? (wpPct <= 0.5 ? 'KO' : `${Math.round(wpPct)}%`) : '';
      }
      if (timePillRef.current) {
        timePillRef.current.textContent = `${t.toFixed(2)}s`;
      }
      if (clearPillRef.current) {
        clearPillRef.current.textContent = `${Math.max(0, Math.round(frame.nearestDist))}px · ${openLanes}L`;
      }
      if (scrubberTimeRef.current) {
        scrubberTimeRef.current.textContent = `${t.toFixed(1)}s`;
      }
      if (scrubberFillRef.current) {
        scrubberFillRef.current.style.width = `${(frac * 100).toFixed(2)}%`;
      }
      if (scrubberThumbRef.current) {
        scrubberThumbRef.current.style.left = `${(frac * 100).toFixed(2)}%`;
      }
      if (playheadRef.current) {
        const px = (frac * 360).toFixed(2);
        playheadRef.current.setAttribute('x1', px);
        playheadRef.current.setAttribute('x2', px);
      }

      if (badgeOverlayRef.current) {
        if (currentMoment) {
          const pctX = (frame.px / ARENA_WIDTH) * 100;
          const pctY = (frame.py / ARENA_HEIGHT) * 100;
          const flipLeft = pctX > 84;
          const flipDown = pctY < 16;
          const leftPct = clamp(pctX + (flipLeft ? -5.5 : 5.5), 7, 93);
          const topPct = clamp(pctY + (flipDown ? 8.2 : -8.2), 9, 91);
          badgeOverlayRef.current.style.left = `${leftPct.toFixed(2)}%`;
          badgeOverlayRef.current.style.top = `${topPct.toFixed(2)}%`;
          badgeOverlayRef.current.style.opacity = '1';
        } else {
          badgeOverlayRef.current.style.opacity = '0';
        }
      }
    },
    [analysis.map, maxT, minT, snapshots],
  );

  // Smooth 60fps RAF loop (coalesces dragging & avoids idle CPU burn!)
  useEffect(() => {
    let rafId = 0;
    let lastNow = performance.now();
    let lastPulseDraw = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      pulseRef.current += dt;

      if (isPlayingRef.current && snapshots.length > 1) {
        const prevT = playTimeRef.current;
        let nextT = prevT + dt * speedRef.current;

        if (pauseOnMomentsRef.current) {
          const crossed = analysis.moments.find(
            (m) => m.id !== skipMomentIdRef.current && m.t > prevT && m.t <= nextT,
          );
          if (crossed) {
            playTimeRef.current = crossed.t;
            isPlayingRef.current = false;
            setIsPlaying(false);
            activeMomentRef.current = crossed;
            setActiveMoment(crossed);
            setBadgeKey((k) => k + 1);
            soundEngine.playReviewCue(crossed.grade);
            triggerMoveVfx(crossed);
            needsDrawRef.current = false;
            syncVisualsAtTime(crossed.t, crossed);
            rafId = requestAnimationFrame(tick);
            return;
          }
        }

        if (skipMomentIdRef.current !== null) {
          const skipped = analysis.moments.find((m) => m.id === skipMomentIdRef.current);
          if (!skipped || nextT > skipped.t + 0.08) {
            skipMomentIdRef.current = null;
          }
        }

        if (nextT >= maxT) {
          nextT = maxT;
          isPlayingRef.current = false;
          setIsPlaying(false);
          const endMoment = findMomentNear(maxT, 0.28);
          activeMomentRef.current = endMoment;
          setActiveMoment(endMoment);
          if (endMoment) {
            setBadgeKey((k) => k + 1);
            soundEngine.playReviewCue(endMoment.grade);
            triggerMoveVfx(endMoment);
          }
        } else {
          const near = findMomentNear(nextT, 0.14);
          if (near?.id !== activeMomentRef.current?.id) {
            activeMomentRef.current = near;
            setActiveMoment(near);
            if (near) {
              setBadgeKey((k) => k + 1);
              triggerMoveVfx(near);
            }
          }
        }

        playTimeRef.current = nextT;
        needsDrawRef.current = false;
        syncVisualsAtTime(nextT, activeMomentRef.current);
      } else if (activeVfxRef.current !== null && !scrubbingRef.current && !chartScrubbingRef.current) {
        // Keep full 60fps while impact-frame VFX are playing, then auto-sleep cleanly
        needsDrawRef.current = false;
        lastPulseDraw = now;
        syncVisualsAtTime(playTimeRef.current, activeMomentRef.current);
      } else if (needsDrawRef.current) {
        needsDrawRef.current = false;
        lastPulseDraw = now;
        syncVisualsAtTime(playTimeRef.current, activeMomentRef.current);
      } else if (
        activeMomentRef.current &&
        !scrubbingRef.current &&
        !chartScrubbingRef.current &&
        now - lastPulseDraw >= 50
      ) {
        // Gentle ring pulse while stopped on a moment (~20Hz idle, zero lag)
        lastPulseDraw = now;
        syncVisualsAtTime(playTimeRef.current, activeMomentRef.current);
      }

      rafId = requestAnimationFrame(tick);
    };

    if (activeMomentRef.current) {
      triggerMoveVfx(activeMomentRef.current);
    }
    syncVisualsAtTime(playTimeRef.current, activeMomentRef.current);
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [analysis.moments, findMomentNear, maxT, snapshots.length, syncVisualsAtTime, triggerMoveVfx]);

  // Internal container scroll only (never scrollIntoView, which shakes the modal/page!)
  useEffect(() => {
    if (!activeMoment || activeTab !== 'moments') return;
    if (scrubbingRef.current || chartScrubbingRef.current) return;
    const row = momentRowRefs.current.get(activeMoment.id);
    const list = listContainerRef.current;
    if (!row || !list) return;
    const rowTop = row.offsetTop;
    const rowBottom = rowTop + row.offsetHeight;
    if (rowTop < list.scrollTop) {
      list.scrollTop = rowTop;
    } else if (rowBottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = rowBottom - list.clientHeight;
    }
  }, [activeMoment, activeTab]);

  const jumpToMoment = useCallback(
    (moment: ReviewMoment, withSound = true) => {
      if (isPlayingRef.current) {
        isPlayingRef.current = false;
        setIsPlaying(false);
      }
      skipMomentIdRef.current = null;
      playTimeRef.current = moment.t;
      activeMomentRef.current = moment;
      setActiveMoment(moment);
      setBadgeKey((k) => k + 1);
      triggerMoveVfx(moment);
      needsDrawRef.current = false;
      syncVisualsAtTime(moment.t, moment);
      if (withSound) soundEngine.playReviewCue(moment.grade);
    },
    [syncVisualsAtTime, triggerMoveVfx],
  );

  const stepMoment = useCallback(
    (delta: -1 | 1) => {
      const t = playTimeRef.current;
      if (analysis.moments.length === 0) {
        const nt = clamp(t + delta * 0.5, minT, maxT);
        if (isPlayingRef.current) {
          isPlayingRef.current = false;
          setIsPlaying(false);
        }
        playTimeRef.current = nt;
        needsDrawRef.current = false;
        syncVisualsAtTime(nt, null);
        return;
      }
      if (delta === -1) {
        const prev = [...analysis.moments].reverse().find((m) => m.t < t - 0.04);
        jumpToMoment(prev ?? analysis.moments[0]);
      } else {
        const next = analysis.moments.find((m) => m.t > t + 0.04);
        jumpToMoment(next ?? analysis.moments[analysis.moments.length - 1]);
      }
    },
    [analysis.moments, jumpToMoment, maxT, minT, syncVisualsAtTime],
  );

  const seekToTime = useCallback(
    (targetT: number, snapNearMoment = false, fromScrub = false) => {
      let clamped = clamp(targetT, minT, maxT);
      const near = findMomentNear(clamped, snapNearMoment ? 0.16 : 0.18);
      if (snapNearMoment && near) clamped = near.t;

      if (isPlayingRef.current) {
        isPlayingRef.current = false;
        setIsPlaying(false);
      }
      skipMomentIdRef.current = null;
      playTimeRef.current = clamped;
      if (near?.id !== activeMomentRef.current?.id) {
        activeMomentRef.current = near;
        setActiveMoment(near);
        if (near && !fromScrub) setBadgeKey((k) => k + 1);
      }
      if (fromScrub) {
        // Coalesce rapid pointermove events to a single smooth draw per animation frame!
        activeVfxRef.current = null;
        needsDrawRef.current = true;
      } else {
        needsDrawRef.current = false;
        syncVisualsAtTime(clamped, activeMomentRef.current);
      }
    },
    [findMomentNear, maxT, minT, syncVisualsAtTime],
  );

  const togglePlay = useCallback(() => {
    if (isPlayingRef.current) {
      isPlayingRef.current = false;
      setIsPlaying(false);
      return;
    }
    if (playTimeRef.current >= maxT - 0.02) {
      playTimeRef.current = minT;
      activeMomentRef.current = null;
      activeVfxRef.current = null;
      setActiveMoment(null);
      skipMomentIdRef.current = null;
    } else if (activeMomentRef.current && Math.abs(playTimeRef.current - activeMomentRef.current.t) < 0.08) {
      skipMomentIdRef.current = activeMomentRef.current.id;
      activeVfxRef.current = null;
    }
    soundEngine.unlock();
    isPlayingRef.current = true;
    setIsPlaying(true);
  }, [maxT, minT]);

  const replayLeadIn = useCallback(
    (startTime: number) => {
      const start = clamp(startTime, minT, Math.max(minT, maxT - 0.1));
      soundEngine.unlock();
      playTimeRef.current = start;
      activeMomentRef.current = null;
      activeVfxRef.current = null;
      setActiveMoment(null);
      skipMomentIdRef.current = null;
      pauseOnMomentsRef.current = true;
      setPauseOnMoments(true);
      isPlayingRef.current = true;
      setIsPlaying(true);
      syncVisualsAtTime(start, null);
    },
    [maxT, minT, syncVisualsAtTime],
  );

  // Keyboard shortcuts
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
        togglePlay();
      } else if (k === 'arrowleft') {
        e.preventDefault();
        e.stopPropagation();
        stepMoment(-1);
      } else if (k === 'arrowright') {
        e.preventDefault();
        e.stopPropagation();
        stepMoment(1);
      } else if (k === 'home') {
        e.preventDefault();
        e.stopPropagation();
        seekToTime(minT);
      } else if (k === 'end') {
        e.preventDefault();
        e.stopPropagation();
        seekToTime(maxT);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [maxT, minT, onClose, seekToTime, stepMoment, togglePlay]);

  // Real-time continuous pointer-capture scrubbing on Timeline Bar (1 draw per rAF, zero React thrashing!)
  const updateScrubFromClientX = useCallback(
    (el: HTMLElement, clientX: number) => {
      const rect = el.getBoundingClientRect();
      const frac = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      seekToTime(minT + frac * (maxT - minT), false, true);
    },
    [maxT, minT, seekToTime],
  );

  const handleScrubberPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    scrubbingRef.current = true;
    activeVfxRef.current = null;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    updateScrubFromClientX(e.currentTarget, e.clientX);
  };
  const handleScrubberPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    updateScrubFromClientX(e.currentTarget, e.clientX);
  };
  const handleScrubberPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    needsDrawRef.current = true;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  // Real-time continuous pointer-capture scrubbing on Eval Graph SVG (zero React state updates on move!)
  const chartW = 360;
  const chartH = 88;
  const chartMid = chartH / 2;

  const updateChartHoverAndScrub = useCallback(
    (el: SVGSVGElement, clientX: number, scrub: boolean) => {
      const rect = el.getBoundingClientRect();
      const frac = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      const t = minT + frac * (maxT - minT);
      const snapIdx = Math.min(
        snapshots.length - 1,
        Math.max(0, Math.round(frac * (snapshots.length - 1))),
      );
      const sn = snapshots[snapIdx];
      if (sn && hoverReadoutRef.current) {
        const wp = sn.winProb ?? evalToWinProb(sn.evalScore);
        hoverReadoutRef.current.textContent = `${t.toFixed(1)}s · ${wp.toFixed(1)}% WP · ${sn.openLanes ?? 4}L`;
      }
      if (scrub) {
        seekToTime(t, false, true);
      }
    },
    [maxT, minT, seekToTime, snapshots],
  );

  const handleChartPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.preventDefault();
    chartScrubbingRef.current = true;
    activeVfxRef.current = null;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    updateChartHoverAndScrub(e.currentTarget, e.clientX, true);
  };
  const handleChartPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    updateChartHoverAndScrub(e.currentTarget, e.clientX, chartScrubbingRef.current);
  };
  const handleChartPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!chartScrubbingRef.current) return;
    chartScrubbingRef.current = false;
    needsDrawRef.current = true;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  // Build Eval curve + subtle threat density bars
  const { areaPath, linePath, densityBars } = useMemo(() => {
    if (snapshots.length === 0) {
      return { areaPath: '', linePath: '', densityBars: [] as { x: number; h: number }[] };
    }
    const step = Math.max(1, Math.floor(snapshots.length / 220));
    const pts: { x: number; y: number }[] = [];
    const wpToY = (wp: number) => chartH - (0.04 + (clamp(wp, 0, 100) / 100) * 0.92) * chartH;
    for (let i = 0; i < snapshots.length; i += step) {
      const s = snapshots[i];
      const wp = s.winProb ?? evalToWinProb(s.evalScore);
      pts.push({
        x: ((s.t - minT) / (maxT - minT)) * chartW,
        y: wpToY(wp),
      });
    }
    const last = snapshots[snapshots.length - 1];
    pts.push({
      x: ((last.t - minT) / (maxT - minT)) * chartW,
      y: wpToY(last.winProb ?? evalToWinProb(last.evalScore)),
    });
    const line = pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');

    const bins = 48;
    const bars: { x: number; h: number }[] = [];
    for (let b = 0; b < bins; b++) {
      const idx = Math.min(snapshots.length - 1, Math.floor((b / bins) * snapshots.length));
      const local = snapshots[idx].localThreats ?? 0;
      bars.push({
        x: (b / bins) * chartW,
        h: Math.min(18, local * 3),
      });
    }

    return {
      areaPath: `${line} L${chartW},${chartMid} L0,${chartMid} Z`,
      linePath: line,
      densityBars: bars,
    };
  }, [maxT, minT, snapshots]);

  const activeGradeMeta = activeMoment ? GRADE_META[activeMoment.grade] : null;
  const activeActionMeta = activeMoment ? ACTION_META[activeMoment.action] : null;
  const activeMomentIdx = activeMoment
    ? analysis.moments.findIndex((m) => m.id === activeMoment.id)
    : -1;
  const activeWpBefore = activeMoment
    ? activeMoment.wpBefore ?? evalToWinProb(activeMoment.evalBefore)
    : 50;
  const activeWpAfter = activeMoment
    ? activeMoment.wpAfter ??
      (activeMoment.action === 'death' ? 0 : evalToWinProb(activeMoment.evalAfter))
    : 50;
  const activeWpDelta = activeMoment
    ? activeMoment.wpDelta ?? Number((activeWpAfter - activeWpBefore).toFixed(1))
    : 0;
  const maxGradeCount = Math.max(1, ...DISPLAY_GRADES.map((g) => analysis.gradeCounts[g]));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-2.5 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="run-review-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[960px] max-h-[calc(100dvh-20px)] flex flex-col bg-white border border-[#111111] shadow-[0_22px_64px_rgba(17,17,17,0.28)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-2.5 border-b border-[#E6E6E2] bg-[#FAF9F7] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#111111] text-white flex items-center justify-center shrink-0">
              <Sparkles size={15} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2
                  id="run-review-title"
                  className="font-display text-[19px] font-bold tracking-tight text-[#111111] leading-none"
                >
                  Run Breakdown
                </h2>
                <span className="hidden sm:inline-flex px-1.5 py-0.5 bg-[#111111] text-white font-mono text-[9.5px] font-semibold tracking-wide uppercase rounded-[3px]">
                  {analysis.styleProfile.title}
                </span>
                {analysis.gradeCounts.quadrilliant > 0 && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#111111] text-[#FDE68A] border border-[#F59E0B] font-mono text-[9.5px] font-bold tracking-wide uppercase rounded-[3px] rr-phantom-glow">
                    ❖ Quadrilliant
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] text-[#6B6B68] tabular-nums">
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
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close run review"
            className="inline-flex items-center justify-center w-8 h-8 text-[#6B6B68] hover:text-[#111111] rounded hover:bg-[#ECECE8] transition-colors cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Main 2-column Studio */}
        <div className="p-3.5 sm:p-5 overflow-y-auto grid grid-cols-1 lg:grid-cols-[minmax(0,1.22fr)_minmax(320px,0.92fr)] gap-4 sm:gap-5 items-start">
          {/* LEFT STAGE */}
          <div className="flex flex-col gap-2.5 min-w-0">
            <div className="flex items-stretch gap-2">
              {/* Vertical Win-Probability Bar */}
              <div
                className="relative w-7 shrink-0 bg-[#111111] border border-[#111111] overflow-hidden flex flex-col justify-end select-none"
                title="Survival / Win Probability (black = safe control, red = danger pressure)"
              >
                <div ref={evalDangerRef} className="w-full bg-[#DC2626]" style={{ height: '50%' }} />
                <div className="absolute inset-x-0 top-1/2 h-px bg-white/55 pointer-events-none" />
                <div
                  ref={evalTopLabelRef}
                  className="absolute top-1.5 inset-x-0 text-center font-mono text-[8.5px] font-bold text-white leading-none tabular-nums"
                />
                <div
                  ref={evalBotLabelRef}
                  className="absolute bottom-1.5 inset-x-0 text-center font-mono text-[8.5px] font-bold text-white leading-none tabular-nums"
                />
              </div>

              {/* 60 FPS Replay Arena */}
              <div className="relative flex-1 min-w-0 aspect-[760/600] border border-[#111111] bg-white overflow-hidden">
                <canvas ref={canvasRef} className="w-full h-full block" />

                {/* Floating Grade Badge */}
                <div
                  ref={badgeOverlayRef}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 opacity-0 transition-opacity duration-100 z-10"
                >
                  {activeMoment && activeGradeMeta && (
                    <div key={badgeKey} className="rr-badge-pop">
                      <MoveBadge
                        grade={activeMoment.grade}
                        size={42}
                        glow
                        className="drop-shadow-[0_6px_16px_rgba(17,17,17,0.34)]"
                      />
                    </div>
                  )}
                </div>

                <div
                  ref={timePillRef}
                  className="absolute top-2 left-2 px-1.5 py-0.5 bg-white/92 border border-[#E2E2DD] font-mono text-[10.5px] font-semibold text-[#111111] tabular-nums"
                >
                  0.00s
                </div>
                <div
                  ref={clearPillRef}
                  className="absolute top-2 right-2 px-1.5 py-0.5 bg-white/92 border border-[#E2E2DD] font-mono text-[10.5px] text-[#555552] tabular-nums"
                >
                  —
                </div>

                {activeMoment && activeGradeMeta && activeActionMeta && !isPlaying && (
                  <div
                    className="absolute bottom-2.5 left-1/2 -translate-x-1/2 max-w-[92%] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-white/80 shadow-[0_6px_20px_rgba(17,17,17,0.22)] text-white text-[11px] font-semibold whitespace-nowrap"
                    style={{ backgroundColor: activeGradeMeta.color }}
                  >
                    <activeActionMeta.Icon size={12} strokeWidth={2.5} />
                    <span className="truncate">{activeMoment.title}</span>
                    <span className="font-mono text-[10px] opacity-90 tabular-nums">
                      · {activeMoment.metric}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Real-time drag-scrubbable Timeline Bar with Moment Pins */}
            <div className="flex items-center gap-2.5 px-0.5">
              <span
                ref={scrubberTimeRef}
                className="font-mono text-[10.5px] font-semibold text-[#111111] tabular-nums w-9"
              >
                {initialT.toFixed(1)}s
              </span>
              <div
                className="relative flex-1 h-7 flex items-center cursor-ew-resize select-none touch-none"
                onPointerDown={handleScrubberPointerDown}
                onPointerMove={handleScrubberPointerMove}
                onPointerUp={handleScrubberPointerUp}
                onPointerCancel={handleScrubberPointerUp}
                onLostPointerCapture={handleScrubberPointerUp}
                role="slider"
                aria-label="Drag to scrub replay timeline"
                aria-valuemin={0}
                aria-valuemax={Math.round(maxT * 10)}
                tabIndex={0}
              >
                <div className="w-full h-2 bg-[#E6E6E2] rounded-full overflow-hidden">
                  <div
                    ref={scrubberFillRef}
                    className="h-full bg-[#111111] rounded-full"
                    style={{ width: '0%' }}
                  />
                </div>

                {analysis.moments.map((m) => {
                  const pct = clamp(((m.t - minT) / (maxT - minT)) * 100, 0, 100);
                  const meta = GRADE_META[m.grade];
                  const isActive = activeMoment?.id === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      title={`${meta.symbol} ${m.title} (${m.t.toFixed(1)}s)`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        jumpToMoment(m);
                      }}
                      className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white transition-transform cursor-pointer ${
                        isActive ? 'w-3.5 h-3.5 z-20 scale-110 shadow' : 'w-2.5 h-2.5 z-10 hover:scale-125'
                      }`}
                      style={{ left: `${pct}%`, backgroundColor: meta.color }}
                    />
                  );
                })}

                <div
                  ref={scrubberThumbRef}
                  className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-white border-2 border-[#111111] shadow z-30"
                  style={{ left: '0%' }}
                />
              </div>
              <span className="font-mono text-[10.5px] text-[#6B6B68] tabular-nums w-9 text-right">
                {analysis.score.toFixed(1)}s
              </span>
            </div>

            {/* Transport + Engine Overlays Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => seekToTime(minT)}
                  title="Jump to start (Home)"
                  aria-label="Jump to start"
                  className="inline-flex items-center justify-center w-8 h-8 bg-white text-[#111111] border border-[#D4D4D0] rounded-md hover:border-[#111111] transition-colors cursor-pointer"
                >
                  <SkipBack size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => stepMoment(-1)}
                  title="Previous moment (←)"
                  aria-label="Previous moment"
                  className="inline-flex items-center justify-center w-8 h-8 bg-white text-[#111111] border border-[#D4D4D0] rounded-md hover:border-[#111111] transition-colors cursor-pointer"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  title="Play / Pause (Space)"
                  className="inline-flex items-center justify-center gap-1.5 h-8 px-3.5 bg-[#111111] text-white text-xs font-semibold rounded-md hover:bg-[#2A2A2A] transition-colors cursor-pointer min-w-[82px]"
                >
                  {isPlaying ? <Pause size={13} /> : <Play size={13} fill="currentColor" />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => stepMoment(1)}
                  title="Next moment (→)"
                  aria-label="Next moment"
                  className="inline-flex items-center justify-center w-8 h-8 bg-white text-[#111111] border border-[#D4D4D0] rounded-md hover:border-[#111111] transition-colors cursor-pointer"
                >
                  <ChevronRight size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => seekToTime(maxT)}
                  title="Jump to end (End)"
                  aria-label="Jump to end"
                  className="inline-flex items-center justify-center w-8 h-8 bg-white text-[#111111] border border-[#D4D4D0] rounded-md hover:border-[#111111] transition-colors cursor-pointer"
                >
                  <SkipForward size={14} />
                </button>
              </div>

              <div className="inline-flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAlwaysEngine((v) => !v)}
                  title="Track every enemy's speed/bounces and show top 2 optimal escape lines"
                  className={`inline-flex items-center gap-1 h-8 px-2 text-[10.5px] font-medium border rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    alwaysEngine
                      ? 'bg-[#059669] text-white border-[#059669]'
                      : 'bg-white text-[#555552] border-[#D4D4D0] hover:border-[#111111]'
                  }`}
                >
                  <Navigation size={11} />
                  <span>Best Line</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAlwaysLanes((v) => !v)}
                  title="Always show 8-ray escape lane compass"
                  className={`inline-flex items-center gap-1 h-8 px-2 text-[10.5px] font-medium border rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    alwaysLanes
                      ? 'bg-[#111111] text-white border-[#111111]'
                      : 'bg-white text-[#555552] border-[#D4D4D0] hover:border-[#111111]'
                  }`}
                >
                  <Compass size={11} />
                  <span>Lanes</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPauseOnMoments((v) => !v)}
                  title="Stop playback automatically at each graded moment"
                  className={`inline-flex items-center gap-1 h-8 px-2 text-[10.5px] font-medium border rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    pauseOnMoments
                      ? 'bg-[#111111] text-white border-[#111111]'
                      : 'bg-white text-[#555552] border-[#D4D4D0] hover:border-[#111111]'
                  }`}
                >
                  <Pause size={11} />
                  <span>Stop</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPlaybackSpeed((cur) => {
                      const idx = SPEEDS.indexOf(cur as (typeof SPEEDS)[number]);
                      return SPEEDS[(idx + 1) % SPEEDS.length];
                    })
                  }
                  title="Change playback speed"
                  className="inline-flex items-center justify-center h-8 px-2 bg-white text-[#111111] border border-[#D4D4D0] font-mono text-[10.5px] font-semibold rounded-md hover:border-[#111111] transition-colors cursor-pointer tabular-nums min-w-[40px]"
                >
                  {playbackSpeed}×
                </button>
              </div>
            </div>

            {/* Top 3 Rarest & Best Moves Strip (clickable jump cards) */}
            {topHighlights.length > 0 && (
              <div className="pt-1.5 border-t border-[#ECECE8]">
                <div className="flex items-center justify-between px-0.5 mb-1.5 font-mono text-[9.5px] uppercase tracking-wider text-[#6B6B68]">
                  <span>Best &amp; Rarest</span>
                  <span>Top {topHighlights.length}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[0, 1, 2].map((slot) => {
                    const m = topHighlights[slot];
                    if (!m) {
                      return (
                        <div
                          key={`empty-${slot}`}
                          className="border border-dashed border-[#E2E2DD] bg-[#FAF9F7] px-2.5 py-2 flex items-center justify-center font-mono text-[10px] text-[#A1A19C]"
                        >
                          —
                        </div>
                      );
                    }
                    const meta = GRADE_META[m.grade];
                    const action = ACTION_META[m.action];
                    const isSelected = activeMoment?.id === m.id;
                    const mWpDelta =
                      m.wpDelta ??
                      Number((evalToWinProb(m.evalAfter) - evalToWinProb(m.evalBefore)).toFixed(1));
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => jumpToMoment(m)}
                        className="border p-2 text-left transition-all cursor-pointer min-w-0 hover:-translate-y-px"
                        style={{
                          backgroundColor: isSelected ? meta.bg : '#FFFFFF',
                          borderColor: isSelected ? meta.color : meta.border,
                          boxShadow: isSelected ? `0 0 0 1px ${meta.color}` : undefined,
                        }}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <MoveBadge grade={m.grade} size={22} glow />
                            <span
                              className="font-mono text-[9.5px] font-bold uppercase truncate"
                              style={{ color: meta.color }}
                            >
                              {meta.label}
                            </span>
                          </div>
                          <span
                            className={`font-mono text-[9px] font-bold tabular-nums shrink-0 ${
                              mWpDelta >= 0 ? 'text-[#15803D]' : 'text-[#DC2626]'
                            }`}
                          >
                            {formatWpDelta(mWpDelta)}
                          </span>
                        </div>
                        <div className="mt-1.5 text-[12px] font-bold text-[#111111] truncate leading-tight">
                          {m.title}
                        </div>
                        <div className="mt-1 flex items-center gap-1 font-mono text-[9.5px] text-[#555552] tabular-nums">
                          <action.Icon size={10} className="shrink-0" strokeWidth={2.3} />
                          <span className="truncate">
                            {m.t.toFixed(1)}s · {m.metric}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT SIDEBAR (clean single-focus view, zero wall of stats) */}
          <div className="flex flex-col gap-3 min-w-0">
            {/* Active Moment Callout Card (stable min-height prevents layout jump while scrubbing) */}
            {activeMoment && activeGradeMeta && activeActionMeta ? (
              <div
                className="border p-3 transition-colors min-h-[148px] flex flex-col justify-between"
                style={{
                  backgroundColor: activeGradeMeta.bg,
                  borderColor: activeGradeMeta.border,
                }}
              >
                <div className="flex items-start gap-2.5">
                  <MoveBadge
                    grade={activeMoment.grade}
                    size={42}
                    glow
                    className="drop-shadow-[0_3px_10px_rgba(17,17,17,0.18)]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[10.5px] font-mono font-bold uppercase tracking-wide"
                        style={{ color: activeGradeMeta.color }}
                      >
                        {activeGradeMeta.label}
                        {activeMomentIdx >= 0 ? ` · #${activeMomentIdx + 1}/${analysis.moments.length}` : ''}
                      </span>
                      <span
                        title={`Win probability ${activeWpBefore.toFixed(1)}% → ${activeWpAfter.toFixed(1)}%`}
                        className={`font-mono text-[10.5px] font-bold tabular-nums px-1.5 py-0.5 rounded-[3px] whitespace-nowrap ${
                          activeWpDelta >= 0
                            ? 'bg-white/85 text-[#15803D]'
                            : 'bg-white/85 text-[#DC2626]'
                        }`}
                      >
                        {formatWpDelta(activeWpDelta, true)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[14px] font-bold text-[#111111] leading-tight">
                      <activeActionMeta.Icon size={14} className="shrink-0" strokeWidth={2.4} />
                      <span className="truncate">{activeMoment.title}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-[#555552] tabular-nums">
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-white/75 border border-black/10 rounded-[3px]">
                        <activeActionMeta.Icon size={10} />
                        {activeActionMeta.label}
                      </span>
                      <span>{activeMoment.t.toFixed(1)}s</span>
                      <span>·</span>
                      <span className="font-semibold text-[#111111]">{activeMoment.metric}</span>
                      <span>·</span>
                      <span>
                        {activeWpBefore.toFixed(0)}%→{activeWpAfter.toFixed(0)}% WP
                      </span>
                    </div>
                  </div>
                </div>

                <p className="mt-2 text-[12px] text-[#27272A] leading-snug">
                  {activeMoment.detail}
                </p>

                {(activeMoment.ttcSec !== undefined ||
                  activeMoment.approachKind ||
                  activeMoment.playerSpeedPxS !== undefined ||
                  activeMoment.engineBestLabel) && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] text-[#4B4B47] tabular-nums">
                    {activeMoment.ttcSec !== undefined && (
                      <span className="px-1.5 py-0.5 bg-white/70 border border-black/10 rounded-[3px]">
                        TTC <strong className="text-[#111111]">{activeMoment.ttcSec.toFixed(2)}s</strong>
                      </span>
                    )}
                    {activeMoment.approachKind && (
                      <span className="px-1.5 py-0.5 bg-white/70 border border-black/10 rounded-[3px]">
                        {activeMoment.approachKind}
                      </span>
                    )}
                    {activeMoment.playerSpeedPxS !== undefined && activeMoment.playerSpeedPxS > 0 && (
                      <span className="px-1.5 py-0.5 bg-white/70 border border-black/10 rounded-[3px]">
                        {activeMoment.playerSpeedPxS} px/s
                      </span>
                    )}
                    {activeMoment.engineBestLabel && (
                      <span className="px-1.5 py-0.5 bg-white/70 border border-black/10 rounded-[3px]">
                        Best <strong className="text-[#059669]">{activeMoment.engineBestLabel}</strong>
                        {activeMoment.engineGapPx !== undefined && activeMoment.engineGapPx > 0
                          ? ` +${activeMoment.engineGapPx}px`
                          : ''}
                      </span>
                    )}
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/8">
                  <div className="inline-flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => replayLeadIn(activeMoment.t - 1.4)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#111111] hover:underline cursor-pointer"
                    >
                      <RotateCcw size={11} />
                      <span>-1.4s lead-in</span>
                    </button>
                    {activeMoment.holdStartTime !== undefined && (
                      <button
                        type="button"
                        onClick={() => replayLeadIn(activeMoment.holdStartTime!)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#7E22CE] hover:underline cursor-pointer"
                      >
                        <Play size={10} fill="currentColor" />
                        <span>Watch hold ({activeMoment.holdStartTime.toFixed(1)}s)</span>
                      </button>
                    )}
                    {activeMoment.turnPointTime !== undefined && (
                      <button
                        type="button"
                        onClick={() => seekToTime(activeMoment.turnPointTime!)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#059669] hover:underline cursor-pointer"
                      >
                        <Navigation size={11} />
                        <span>Turning pt ({activeMoment.turnPointTime.toFixed(1)}s)</span>
                      </button>
                    )}
                  </div>
                  {activeMomentIdx < analysis.moments.length - 1 && (
                    <button
                      type="button"
                      onClick={() => stepMoment(1)}
                      className="inline-flex items-center gap-0.5 text-[11px] font-semibold cursor-pointer hover:underline"
                      style={{ color: activeGradeMeta.color }}
                    >
                      <span>Next</span>
                      <ChevronRight size={13} />
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="border border-[#E6E6E2] bg-[#FAF9F7] p-3 min-h-[148px]">
                <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#6B6B68]">
                  Callout
                </div>
                <p className="mt-1 text-[12.5px] font-medium text-[#111111] leading-snug">
                  {analysis.coachTip}
                </p>
              </div>
            )}

            {/* 3 Clean Tabs */}
            <div className="flex items-center border border-[#E6E6E2] bg-[#F4F4F1] p-0.5">
              {(
                [
                  { id: 'moments', label: `Feed (${analysis.moments.length})` },
                  { id: 'intel', label: 'Intel' },
                  { id: 'summary', label: 'Stats' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-white text-[#111111] shadow-xs'
                      : 'text-[#6B6B68] hover:text-[#111111]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab === 'moments' && (
              <>
                {/* Live Drag-Scrubbable Eval Graph + Density Histogram */}
                <div className="border border-[#E6E6E2] bg-white p-2">
                  <div className="flex items-center justify-between font-mono text-[9.5px] text-[#6B6B68] mb-1 px-0.5 tabular-nums">
                    <span>Win Prob &amp; Pressure</span>
                    <span ref={hoverReadoutRef}>Drag to scrub</span>
                  </div>
                  <svg
                    viewBox={`0 0 ${chartW} ${chartH}`}
                    className="w-full h-[84px] block cursor-ew-resize select-none touch-none"
                    onPointerDown={handleChartPointerDown}
                    onPointerMove={handleChartPointerMove}
                    onPointerUp={handleChartPointerUp}
                    onPointerCancel={handleChartPointerUp}
                    onLostPointerCapture={handleChartPointerUp}
                    onPointerLeave={() => {
                      if (!chartScrubbingRef.current && hoverReadoutRef.current) {
                        hoverReadoutRef.current.textContent = 'Drag to scrub';
                      }
                    }}
                  >
                    <defs>
                      <clipPath id="rr-pos-clip">
                        <rect x="0" y="0" width={chartW} height={chartMid} />
                      </clipPath>
                      <clipPath id="rr-neg-clip">
                        <rect x="0" y={chartMid} width={chartW} height={chartMid} />
                      </clipPath>
                    </defs>

                    {/* Subtle local crowd-density ticks along bottom */}
                    {densityBars.map((b, idx) => (
                      <rect
                        key={idx}
                        x={b.x}
                        y={chartH - b.h}
                        width={Math.max(2, chartW / 54)}
                        height={b.h}
                        fill="rgba(220, 38, 38, 0.13)"
                      />
                    ))}

                    {areaPath && (
                      <>
                        <path d={areaPath} clipPath="url(#rr-pos-clip)" fill="rgba(17, 17, 17, 0.13)" />
                        <path d={areaPath} clipPath="url(#rr-neg-clip)" fill="rgba(220, 38, 38, 0.22)" />
                      </>
                    )}

                    <line
                      x1={0}
                      y1={chartMid}
                      x2={chartW}
                      y2={chartMid}
                      stroke="#DCDCD7"
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />

                    {linePath && <path d={linePath} fill="none" stroke="#111111" strokeWidth={1.6} />}

                    {analysis.moments.map((m) => {
                      const mx = ((m.t - minT) / (maxT - minT)) * chartW;
                      const sn = snapshots[m.snapshotIndex];
                      const wp =
                        m.wpAfter !== undefined
                          ? m.wpAfter
                          : sn
                            ? sn.winProb ?? evalToWinProb(sn.evalScore)
                            : 50;
                      const my = chartH - (0.04 + (clamp(wp, 0, 100) / 100) * 0.92) * chartH;
                      const isSel = activeMoment?.id === m.id;
                      return (
                        <circle
                          key={m.id}
                          cx={mx}
                          cy={my}
                          r={isSel ? 5.2 : 3.3}
                          fill={GRADE_META[m.grade].color}
                          stroke="#FFFFFF"
                          strokeWidth={isSel ? 1.8 : 1.1}
                        />
                      );
                    })}

                    <line
                      ref={playheadRef}
                      x1={0}
                      y1={0}
                      x2={0}
                      y2={chartH}
                      stroke="#111111"
                      strokeWidth={1.6}
                    />
                  </svg>
                </div>

                {/* Filters with live counts */}
                <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
                  {(
                    [
                      { id: 'all', label: `All ${filterCounts.all}` },
                      { id: 'top', label: `Top ${filterCounts.top}` },
                      { id: 'sharp', label: `Sharp ${filterCounts.sharp}` },
                      { id: 'slips', label: `Slips ${filterCounts.slips}` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setMomentFilter(f.id)}
                      className={`px-2 py-0.5 border rounded-[3px] cursor-pointer transition-colors tabular-nums ${
                        momentFilter === f.id
                          ? 'bg-[#111111] text-white border-[#111111]'
                          : 'bg-white text-[#6B6B68] border-[#E2E2DD] hover:border-[#111111]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Moment List */}
                <div
                  ref={listContainerRef}
                  className="relative border border-[#E6E6E2] divide-y divide-[#EFEFEA] max-h-[212px] overflow-y-auto bg-white"
                >
                  {filteredMoments.length === 0 ? (
                    <div className="p-4 text-[12px] text-[#6B6B68] text-center">
                      No matching moments in this run.
                    </div>
                  ) : (
                    filteredMoments.map((m) => {
                      const meta = GRADE_META[m.grade];
                      const action = ACTION_META[m.action];
                      const selected = activeMoment?.id === m.id;
                      const wpDelta =
                        m.wpDelta ??
                        Number((evalToWinProb(m.evalAfter) - evalToWinProb(m.evalBefore)).toFixed(1));
                      const fullIdx = analysis.moments.findIndex((x) => x.id === m.id);
                      return (
                        <button
                          key={m.id}
                          ref={(el) => {
                            if (el) momentRowRefs.current.set(m.id, el);
                            else momentRowRefs.current.delete(m.id);
                          }}
                          type="button"
                          onClick={() => jumpToMoment(m)}
                          className={`w-full flex items-center gap-2 px-2.5 py-2 text-left transition-colors cursor-pointer ${
                            selected ? 'bg-[#F2F2EE]' : 'bg-white hover:bg-[#FAF9F7]'
                          }`}
                        >
                          <span className="font-mono text-[10px] text-[#8E8E89] w-5 shrink-0 tabular-nums">
                            {fullIdx + 1}.
                          </span>
                          <MoveBadge grade={m.grade} size={26} glow />
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-[#F2F2EE] text-[#3F3F46] shrink-0">
                            <action.Icon size={11} strokeWidth={2.3} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-[12px] font-semibold text-[#111111] truncate leading-tight">
                              {m.title}
                            </div>
                            <div className="font-mono text-[9.5px] text-[#6B6B68] tabular-nums">
                              {m.t.toFixed(1)}s · {m.metric}
                            </div>
                          </div>
                          <span
                            className={`font-mono text-[10px] font-semibold tabular-nums shrink-0 ${
                              wpDelta >= 0 ? 'text-[#15803D]' : 'text-[#DC2626]'
                            }`}
                          >
                            {formatWpDelta(wpDelta)}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            )}

            {activeTab === 'intel' && (
              <div className="flex flex-col gap-3">
                {/* Spatial Movement & Danger Heatmap */}
                <div className="border border-[#E6E6E2] bg-white p-2">
                  <div className="flex items-center justify-between font-mono text-[9.5px] text-[#6B6B68] mb-1.5 px-0.5">
                    <span>Spatial Heatmap</span>
                    <span className="inline-flex items-center gap-2">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#DC2626]" />
                        Danger
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#15803D]" />
                        Mark
                      </span>
                    </span>
                  </div>
                  <svg
                    viewBox={`0 0 ${ARENA_WIDTH} ${ARENA_HEIGHT}`}
                    className="w-full aspect-[760/600] max-h-[155px] bg-[#FAF9F7] border border-[#E6E6E2] block"
                  >
                    {analysis.map?.walls.map((w, i) => (
                      <rect key={i} x={w.x} y={w.y} width={w.w} height={w.h} fill="#D8D8D2" />
                    ))}
                    {analysis.heatmapPoints.map((pt, i) => {
                      if (pt.kind === 'path') {
                        return <circle key={i} cx={pt.x} cy={pt.y} r={10} fill="rgba(17,17,17,0.09)" />;
                      }
                      if (pt.kind === 'danger') {
                        return <circle key={i} cx={pt.x} cy={pt.y} r={16} fill="rgba(220,38,38,0.22)" />;
                      }
                      if (pt.kind === 'mark') {
                        return <circle key={i} cx={pt.x} cy={pt.y} r={10} fill="rgba(21,128,61,0.55)" />;
                      }
                      return (
                        <g key={i} stroke="#DC2626" strokeWidth={5} strokeLinecap="round">
                          <line x1={pt.x - 14} y1={pt.y - 14} x2={pt.x + 14} y2={pt.y + 14} />
                          <line x1={pt.x + 14} y1={pt.y - 14} x2={pt.x - 14} y2={pt.y + 14} />
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {/* Biggest Swings */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!analysis.biggestRecovery}
                    onClick={() => {
                      if (analysis.biggestRecovery) seekToTime(analysis.biggestRecovery.t, true);
                    }}
                    className="border border-[#86EFAC] bg-[#F0FDF4] p-2 text-left disabled:opacity-45 cursor-pointer disabled:cursor-default hover:border-[#15803D] transition-colors"
                  >
                    <div className="font-mono text-[9.5px] text-[#15803D] uppercase font-bold">
                      Best Recovery (ΔWP)
                    </div>
                    <div className="mt-0.5 font-mono text-[14px] font-bold text-[#111111] tabular-nums">
                      {analysis.biggestRecovery ? formatWpDelta(analysis.biggestRecovery.gain) : '—'}
                    </div>
                    <div className="font-mono text-[9.5px] text-[#555552] tabular-nums">
                      {analysis.biggestRecovery ? `at ${analysis.biggestRecovery.t.toFixed(1)}s` : 'No swing'}
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={!analysis.biggestCollapse}
                    onClick={() => {
                      if (analysis.biggestCollapse) seekToTime(analysis.biggestCollapse.t, true);
                    }}
                    className="border border-[#FCA5A5] bg-[#FEF2F2] p-2 text-left disabled:opacity-45 cursor-pointer disabled:cursor-default hover:border-[#DC2626] transition-colors"
                  >
                    <div className="font-mono text-[9.5px] text-[#DC2626] uppercase font-bold">
                      Biggest Drop (ΔWP)
                    </div>
                    <div className="mt-0.5 font-mono text-[14px] font-bold text-[#111111] tabular-nums">
                      {analysis.biggestCollapse ? formatWpDelta(analysis.biggestCollapse.drop) : '—'}
                    </div>
                    <div className="font-mono text-[9.5px] text-[#555552] tabular-nums">
                      {analysis.biggestCollapse ? `at ${analysis.biggestCollapse.t.toFixed(1)}s` : 'No collapse'}
                    </div>
                  </button>
                </div>

                {/* KO Point-of-No-Return Forensics */}
                {analysis.deathForensics && (
                  <div className="border border-[#111111] bg-[#FAF9F7] p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[9.5px] uppercase tracking-wider font-bold text-[#111111]">
                        KO Forensics
                      </span>
                      <button
                        type="button"
                        onClick={() => seekToTime(analysis.deathForensics!.pointOfNoReturnT, true)}
                        className="font-mono text-[9.5px] font-semibold text-[#059669] hover:underline cursor-pointer tabular-nums"
                      >
                        Jump to PONR ({analysis.deathForensics.pointOfNoReturnT.toFixed(2)}s) →
                      </button>
                    </div>
                    <p className="text-[11px] text-[#27272A] leading-snug font-medium">
                      {analysis.deathForensics.causalChain}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[9.5px] text-[#555552] tabular-nums">
                      <div className="bg-white border border-[#E6E6E2] px-1.5 py-1 flex justify-between">
                        <span>No-return</span>
                        <strong className="text-[#DC2626]">
                          -{analysis.deathForensics.pointOfNoReturnSec.toFixed(2)}s
                        </strong>
                      </div>
                      <div className="bg-white border border-[#E6E6E2] px-1.5 py-1 flex justify-between">
                        <span>Approach</span>
                        <strong className="text-[#111111]">
                          {analysis.deathForensics.approachKind} {analysis.deathForensics.approachAngleDeg}°
                        </strong>
                      </div>
                      <div className="bg-white border border-[#E6E6E2] px-1.5 py-1 flex justify-between">
                        <span>{analysis.deathForensics.killerName}</span>
                        <strong className="text-[#111111]">
                          {analysis.deathForensics.killerSpeedPxS > 0
                            ? `${analysis.deathForensics.killerSpeedPxS} px/s`
                            : 'Static'}
                        </strong>
                      </div>
                      <div className="bg-white border border-[#E6E6E2] px-1.5 py-1 flex justify-between">
                        <span>Alt {analysis.deathForensics.counterfactualLabel}</span>
                        <strong className="text-[#059669]">
                          {analysis.deathForensics.counterfactualWp.toFixed(0)}% WP
                        </strong>
                      </div>
                    </div>
                  </div>
                )}

                {/* Auto-Detected Hidden Patterns */}
                {analysis.patterns.length > 0 && (
                  <div className="border border-[#E6E6E2] bg-white">
                    <div className="px-2.5 py-1.5 border-b border-[#EFEFEA] font-mono text-[9.5px] uppercase tracking-wider text-[#6B6B68] flex justify-between">
                      <span>Hidden Patterns</span>
                      <span>{analysis.patterns.length} found</span>
                    </div>
                    <div className="divide-y divide-[#F2F2EE]">
                      {analysis.patterns.map((pat) => {
                        const clickable = pat.t !== undefined;
                        const accentColor =
                          pat.tone === 'warn'
                            ? '#DC2626'
                            : pat.tone === 'edge'
                              ? '#059669'
                              : '#555552';
                        return (
                          <button
                            key={pat.id}
                            type="button"
                            disabled={!clickable}
                            onClick={() => {
                              if (pat.t !== undefined) seekToTime(pat.t, true);
                            }}
                            className={`w-full px-2.5 py-2 text-left transition-colors ${
                              clickable ? 'hover:bg-[#FAF9F7] cursor-pointer' : 'cursor-default'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-[#111111] truncate">
                                {pat.title}
                              </span>
                              <span
                                className="font-mono text-[9.5px] font-bold shrink-0 tabular-nums"
                                style={{ color: accentColor }}
                              >
                                {pat.metric}
                                {clickable ? ` · ${pat.t!.toFixed(1)}s` : ''}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[10.5px] text-[#555552] leading-snug">
                              {pat.detail}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Threat Breakdown */}
                <div className="border border-[#E6E6E2] bg-white">
                  <div className="px-2.5 py-1.5 border-b border-[#EFEFEA] font-mono text-[9.5px] uppercase tracking-wider text-[#6B6B68] flex justify-between">
                    <span>Threat Breakdown</span>
                    <span>Shaves · Min</span>
                  </div>
                  <div className="divide-y divide-[#F2F2EE] max-h-[145px] overflow-y-auto">
                    {analysis.threatIntel.length === 0 ? (
                      <div className="p-3 text-[11.5px] text-[#6B6B68] text-center">
                        No close threat interactions logged.
                      </div>
                    ) : (
                      analysis.threatIntel.map((row) => (
                        <div
                          key={row.arch}
                          className="px-2.5 py-1.5 flex items-center justify-between font-mono text-[11px] tabular-nums"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-[#111111] truncate">{row.name}</span>
                            {row.killedBy && (
                              <span className="px-1 py-0.5 text-[8.5px] font-bold bg-[#DC2626] text-white rounded-[2px]">
                                KO
                              </span>
                            )}
                          </div>
                          <span className="text-[#555552] shrink-0">
                            {row.closeCalls} · <strong className="text-[#111111]">{row.closestGapPx}px</strong>
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'summary' && (
              <div className="flex flex-col gap-2.5">
                {/* Headline Scores */}
                <div className="grid grid-cols-3 border border-[#E6E6E2] bg-[#FAF9F7] divide-x divide-[#E6E6E2] text-center font-mono tabular-nums">
                  <div className="py-2 px-2">
                    <div className="text-[9.5px] uppercase tracking-wider text-[#6B6B68]">Composure</div>
                    <div className="mt-0.5 text-[20px] font-bold text-[#111111] leading-none">
                      {analysis.accuracy}%
                    </div>
                  </div>
                  <div className="py-2 px-2">
                    <div className="text-[9.5px] uppercase tracking-wider text-[#6B6B68]">Rank Est.</div>
                    <div className="mt-0.5 text-[20px] font-bold text-[#111111] leading-none">
                      {analysis.ratingEstimate}
                    </div>
                  </div>
                  <div className="py-2 px-2">
                    <div className="text-[9.5px] uppercase tracking-wider text-[#6B6B68]">Tightest</div>
                    <div className="mt-0.5 text-[20px] font-bold text-[#111111] leading-none">
                      {analysis.stats.tightestEscapePx !== null ? `${analysis.stats.tightestEscapePx}px` : '—'}
                    </div>
                  </div>
                </div>

                {/* Playstyle Archetype Card */}
                <div className="border border-[#111111] bg-[#FAF9F7] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[9.5px] uppercase tracking-wider text-[#6B6B68]">
                      Run Profile
                    </span>
                    {analysis.stats.engineAlignPct !== null && (
                      <span className="font-mono text-[10px] font-semibold text-[#059669] tabular-nums">
                        {analysis.stats.engineAlignPct}% engine match
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 font-display text-[16px] font-bold text-[#111111]">
                    {analysis.styleProfile.title}
                  </div>
                  <p className="text-[11.5px] text-[#555552] leading-snug">
                    {analysis.styleProfile.summary}
                  </p>
                </div>

                {/* Grade Distribution */}
                <div className="border border-[#E6E6E2] bg-white p-2.5 space-y-1.5">
                  {DISPLAY_GRADES.map((g) => {
                    const meta = GRADE_META[g];
                    const count = analysis.gradeCounts[g];
                    const pct = (count / maxGradeCount) * 100;
                    return (
                      <div
                        key={g}
                        className="flex items-center gap-2 font-mono text-[10.5px] tabular-nums"
                        title={meta.tagline}
                      >
                        <MoveBadge grade={g} size={22} />
                        <span className="w-[78px] text-[#111111] font-medium truncate">
                          {meta.label}
                        </span>
                        <div className="flex-1 h-2 bg-[#F2F2EE] rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: g === 'quadrilliant' ? '#D97706' : meta.color,
                            }}
                          />
                        </div>
                        <span className="w-4 text-right font-bold text-[#111111]">{count}</span>
                      </div>
                    );
                  })}
                  {analysis.gradeCounts.quadrilliant === 0 && (
                    <div className="pt-1.5 mt-1.5 border-t border-[#F2F2EE] font-mono text-[9.5px] text-[#78716C]">
                      <strong className="text-[#111111]">❖ Quadrilliant</strong> (mythic): 0-lane 5-threat 2px escape, 4-orb 3px thread, 1px pinch split, or 0-lane 2px steal.
                    </div>
                  )}
                </div>

                {/* Progressive Disclosure for deeper numbers */}
                <button
                  type="button"
                  onClick={() => setShowAllStats((v) => !v)}
                  className="w-full py-1.5 border border-[#E6E6E2] bg-white hover:border-[#111111] font-mono text-[10.5px] font-semibold text-[#111111] transition-colors cursor-pointer"
                >
                  {showAllStats ? 'Hide extra stats' : 'Show phases & extra stats'}
                </button>

                {showAllStats && (
                  <>
                    <div className="grid grid-cols-3 gap-1.5">
                      {analysis.phases.map((ph) => (
                        <div key={ph.label} className="bg-[#FAF9F7] border border-[#E6E6E2] p-2">
                          <div className="font-mono text-[9.5px] text-[#6B6B68]">{ph.label}</div>
                          <div className="mt-0.5 font-mono text-[14px] font-bold text-[#111111] tabular-nums">
                            {ph.accuracy}%
                          </div>
                          <div className="font-mono text-[9px] text-[#555552] tabular-nums">
                            {ph.avgLanes}L · {ph.peakLocal} close
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px] text-[#555552] tabular-nums">
                      <div className="border border-[#E6E6E2] px-2 py-1 flex justify-between">
                        <span>Avg win prob</span>
                        <strong className="text-[#111111]">{analysis.avgWinProb.toFixed(1)}%</strong>
                      </div>
                      <div className="border border-[#E6E6E2] px-2 py-1 flex justify-between">
                        <span>Avg ΔWP loss</span>
                        <strong className="text-[#DC2626]">
                          {analysis.avgWpLoss > 0 ? `-${analysis.avgWpLoss.toFixed(1)}%` : '0.0%'}
                        </strong>
                      </div>
                      <div className="border border-[#E6E6E2] px-2 py-1 flex justify-between">
                        <span>Avg open lanes</span>
                        <strong className="text-[#111111]">{analysis.stats.avgOpenLanes}</strong>
                      </div>
                      <div className="border border-[#E6E6E2] px-2 py-1 flex justify-between">
                        <span>Edge time</span>
                        <strong className="text-[#111111]">{analysis.stats.cornerPct}%</strong>
                      </div>
                      <div className="border border-[#E6E6E2] px-2 py-1 flex justify-between">
                        <span>Grazes</span>
                        <strong className="text-[#111111]">{analysis.stats.grazes}</strong>
                      </div>
                      <div className="border border-[#E6E6E2] px-2 py-1 flex justify-between">
                        <span>Peak nearby</span>
                        <strong className="text-[#111111]">{analysis.stats.peakLocalThreats}</strong>
                      </div>
                      <div className="border border-[#E6E6E2] px-2 py-1 flex justify-between">
                        <span>Marks hit</span>
                        <strong className="text-[#111111]">{analysis.stats.zonesHit}</strong>
                      </div>
                      <div className="border border-[#E6E6E2] px-2 py-1 flex justify-between">
                        <span>Keys hit</span>
                        <strong className="text-[#111111]">{analysis.stats.keysHit}</strong>
                      </div>
                      <div className="border border-[#E6E6E2] px-2 py-1 flex justify-between">
                        <span>Key holds</span>
                        <strong className="text-[#111111]">{analysis.stats.patientKeys}</strong>
                      </div>
                      <div className="border border-[#E6E6E2] px-2 py-1 flex justify-between">
                        <span>Zone waits</span>
                        <strong className="text-[#111111]">{analysis.stats.patientZones}</strong>
                      </div>
                    </div>

                    <div className="border border-[#E6E6E2] bg-[#FAF9F7] p-2 space-y-1.5">
                      <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#6B6B68] font-bold">
                        Deep Kinematics
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px] text-[#555552] tabular-nums">
                        <div className="bg-white border border-[#E6E6E2] px-2 py-1 flex justify-between">
                          <span>Distance</span>
                          <strong className="text-[#111111]">{analysis.deepStats.totalDistancePx}px</strong>
                        </div>
                        <div className="bg-white border border-[#E6E6E2] px-2 py-1 flex justify-between">
                          <span>Avg / Peak</span>
                          <strong className="text-[#111111]">
                            {analysis.deepStats.avgSpeedPxS}/{analysis.deepStats.peakSpeedPxS}
                          </strong>
                        </div>
                        <div className="bg-white border border-[#E6E6E2] px-2 py-1 flex justify-between">
                          <span>Min TTC</span>
                          <strong className="text-[#111111]">
                            {analysis.deepStats.minTimeToCollisionSec !== null
                              ? `${analysis.deepStats.minTimeToCollisionSec.toFixed(2)}s`
                              : '—'}
                          </strong>
                        </div>
                        <div className="bg-white border border-[#E6E6E2] px-2 py-1 flex justify-between">
                          <span>Snaps (&gt;90°)</span>
                          <strong className="text-[#111111]">{analysis.deepStats.directionReversals}</strong>
                        </div>
                        <div className="bg-white border border-[#E6E6E2] px-2 py-1 flex justify-between">
                          <span>Micro-freezes</span>
                          <strong className="text-[#111111]">
                            {analysis.deepStats.microFreezeCount} ({analysis.deepStats.freezeTimePct}%)
                          </strong>
                        </div>
                        <div className="bg-white border border-[#E6E6E2] px-2 py-1 flex justify-between">
                          <span>Jitter score</span>
                          <strong className="text-[#111111]">{analysis.deepStats.panicJitterScore}/100</strong>
                        </div>
                        <div className="bg-white border border-[#E6E6E2] px-2 py-1 flex justify-between">
                          <span>Blindside %</span>
                          <strong className="text-[#111111]">{analysis.deepStats.blindsideSharePct}%</strong>
                        </div>
                        <div className="bg-white border border-[#E6E6E2] px-2 py-1 flex justify-between">
                          <span>Center ctrl</span>
                          <strong className="text-[#111111]">{analysis.deepStats.centerControlPct}%</strong>
                        </div>
                        <div className="bg-white border border-[#E6E6E2] px-2 py-1 flex justify-between">
                          <span>Danger sector</span>
                          <strong className="text-[#111111]">
                            {analysis.deepStats.quadrantBias === 'Balanced'
                              ? 'Balanced'
                              : `${analysis.deepStats.quadrantBias} ${analysis.deepStats.quadrantBiasPct}%`}
                          </strong>
                        </div>
                        <div className="bg-white border border-[#E6E6E2] px-2 py-1 flex justify-between">
                          <span>WP volatility</span>
                          <strong className="text-[#111111]">{analysis.deepStats.wpVolatility}%/s</strong>
                        </div>
                        <div className="bg-white border border-[#E6E6E2] px-2 py-1 flex justify-between">
                          <span>Flow streak</span>
                          <strong className="text-[#059669]">
                            {(analysis.deepStats.optimalDecisionStreak * 0.05).toFixed(1)}s
                          </strong>
                        </div>
                        <div className="bg-white border border-[#E6E6E2] px-2 py-1 flex justify-between">
                          <span>Late ΔWP loss</span>
                          <strong className="text-[#111111]">{analysis.deepStats.latePanicRatioPct}%</strong>
                        </div>
                        <div className="bg-white border border-[#E6E6E2] px-2 py-1 flex justify-between">
                          <span>Calm key</span>
                          <strong className="text-[#111111]">
                            {analysis.deepStats.calmKeyAvgMs !== null ? `${analysis.deepStats.calmKeyAvgMs}ms` : '—'}
                          </strong>
                        </div>
                        <div className="bg-white border border-[#E6E6E2] px-2 py-1 flex justify-between">
                          <span>Threat key</span>
                          <strong className="text-[#111111]">
                            {analysis.deepStats.pressureKeyAvgMs !== null
                              ? `${analysis.deepStats.pressureKeyAvgMs}ms`
                              : '—'}
                          </strong>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-2 border-t border-[#E6E6E2] bg-[#FAF9F7] flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[#6B6B68] shrink-0">
          <div className="flex flex-wrap items-center gap-x-3 tabular-nums">
            <span>
              Waves: <strong className="text-[#111111]">{analysis.stats.wavesSurvived}</strong>
            </span>
            {analysis.stats.avgKeyMs !== null && (
              <span>
                Avg key: <strong className="text-[#111111]">{analysis.stats.avgKeyMs}ms</strong>
              </span>
            )}
            <span>
              Peak threats: <strong className="text-[#111111]">{analysis.stats.peakThreats}</strong>
            </span>
          </div>
          <span>Drag bar or graph · ← / → moments · Space play · Esc close</span>
        </div>
      </div>
    </div>
  );
};
