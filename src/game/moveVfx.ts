import { MoveGrade, ReviewMoment } from './analysis';
import { ARENA_HEIGHT, ARENA_WIDTH, PLAYER_RADIUS } from './constants';

export interface ActiveMoveVfx {
  momentId: number;
  grade: MoveGrade;
  action: ReviewMoment['action'];
  startedAt: number; // performance.now()
  duration: number; // ms
  seed: number;
}

const VFX_DURATION_MS: Record<MoveGrade, number> = {
  quadrilliant: 980,
  best: 780,
  tricky: 680,
  great: 640,
  optimal: 540,
  sharp: 580,
  solid: 480,
  slip: 580,
  blunder: 780,
};

export function createMoveVfx(moment: ReviewMoment, nowMs: number): ActiveMoveVfx {
  return {
    momentId: moment.id,
    grade: moment.grade,
    action: moment.action,
    startedAt: nowMs,
    duration: VFX_DURATION_MS[moment.grade],
    seed: (moment.id * 2654435761) >>> 0,
  };
}

function hash01(seed: number, idx: number): number {
  let x = (seed ^ (idx * 374761393)) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 2246822507) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 3266489909) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

/**
 * Computes crisp micro camera shake offset (in arena px) for hitstop impact frames.
 */
export function getMoveVfxShake(
  vfx: ActiveMoveVfx | null,
  nowMs: number,
): { dx: number; dy: number } {
  if (!vfx) return { dx: 0, dy: 0 };
  const elapsed = nowMs - vfx.startedAt;
  if (elapsed < 0 || elapsed > 220) return { dx: 0, dy: 0 };

  let amp = 0;
  if (vfx.grade === 'quadrilliant') amp = 8.5;
  else if (vfx.grade === 'best' || vfx.grade === 'blunder') amp = 5.8;
  else if (vfx.grade === 'tricky' || vfx.grade === 'great') amp = 3.2;
  else if (vfx.grade === 'sharp' || vfx.grade === 'slip') amp = 2.0;
  else return { dx: 0, dy: 0 };

  const decay = Math.pow(1 - elapsed / 220, 2);
  const f = elapsed * 0.085;
  return {
    dx: Math.sin(f * 3.7 + vfx.seed) * amp * decay,
    dy: Math.cos(f * 4.3 + vfx.seed * 0.5) * amp * decay,
  };
}

function drawSpeedLines(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  seed: number,
  count: number,
  innerR: number,
  outerR: number,
  color: string,
  maxHalfW: number,
  alpha: number,
) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + (hash01(seed, i) - 0.5) * 0.22;
    const r0 = innerR + hash01(seed, i + 40) * 58;
    const r1 = outerR + hash01(seed, i + 90) * 140;
    const hw = maxHalfW * (0.45 + hash01(seed, i + 150) * 0.75);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const nx = -sa;
    const ny = ca;
    ctx.beginPath();
    ctx.moveTo(px + ca * r0, py + sa * r0);
    ctx.lineTo(px + ca * r1 + nx * hw, py + sa * r1 + ny * hw);
    ctx.lineTo(px + ca * r1 - nx * hw, py + sa * r1 - ny * hw);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawStarBurst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points: number,
  rot: number,
  color: string,
  alpha: number,
) {
  if (alpha <= 0.01 || outerR <= 1) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / points;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawShards(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  seed: number,
  p: number,
  count: number,
  maxDist: number,
  colorA: string,
  colorB: string,
  alpha: number,
) {
  if (alpha <= 0.01) return;
  const e = easeOutCubic(p);
  ctx.save();
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + (hash01(seed, i + 200) - 0.5) * 0.45;
    const spd = 0.55 + hash01(seed, i + 260) * 0.72;
    const d = PLAYER_RADIUS + 8 + maxDist * spd * e;
    const x = px + Math.cos(ang) * d;
    const y = py + Math.sin(ang) * d;
    const sz = (4.5 + hash01(seed, i + 320) * 6.5) * (1 - p * 0.55);
    const rot = ang + p * (hash01(seed, i + 380) - 0.5) * 5;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = i % 2 === 0 ? colorA : colorB;
    ctx.beginPath();
    ctx.moveTo(sz * 1.35, 0);
    ctx.lineTo(0, sz * 0.42);
    ctx.lineTo(-sz * 0.9, 0);
    ctx.lineTo(0, -sz * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawLightningArcs(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  seed: number,
  count: number,
  radius: number,
  color: string,
  alpha: number,
) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < count; i++) {
    const baseA = (i / count) * Math.PI * 2 + hash01(seed, i + 450) * 0.9;
    const segs = 5;
    ctx.lineWidth = i % 2 === 0 ? 2.4 : 1.6;
    ctx.beginPath();
    ctx.moveTo(px + Math.cos(baseA) * 14, py + Math.sin(baseA) * 14);
    for (let s = 1; s <= segs; s++) {
      const f = s / segs;
      const rr = 14 + radius * f;
      const jitter = s < segs ? (hash01(seed, i * 17 + s * 31) - 0.5) * 0.48 : 0;
      ctx.lineTo(px + Math.cos(baseA + jitter) * rr, py + Math.sin(baseA + jitter) * rr);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws full anime/manga-inspired impact frames & celebratory VFX onto the replay canvas.
 * Returns `true` while the animation is still active so the caller keeps animating smoothly.
 */
export function drawMoveVfxOverlay(
  ctx: CanvasRenderingContext2D,
  vfx: ActiveMoveVfx | null,
  px: number,
  py: number,
  nowMs: number,
): boolean {
  if (!vfx) return false;
  const elapsed = nowMs - vfx.startedAt;
  if (elapsed < 0 || elapsed >= vfx.duration) return false;

  const p = elapsed / vfx.duration; // 0..1
  const out = easeOutExpo(p);
  const fade = Math.max(0, 1 - Math.pow(p, 1.35));

  // ---------- ❖ QUADRILLIANT (FULL MANGA HITSTOP + GOLD LIGHTNING + CREST) ----------
  if (vfx.grade === 'quadrilliant') {
    if (elapsed < 95) {
      // Dramatic high-contrast obsidian negative hitstop flash!
      const flashA = elapsed < 42 ? 0.86 : 0.48;
      ctx.save();
      ctx.fillStyle = elapsed < 42 ? '#111111' : '#FEF3C7';
      ctx.globalAlpha = flashA;
      ctx.fillRect(-24, -24, ARENA_WIDTH + 48, ARENA_HEIGHT + 48);
      ctx.restore();
      drawSpeedLines(ctx, px, py, vfx.seed, 34, 48, 460, elapsed < 42 ? '#F59E0B' : '#111111', 6.5, 0.9);
      drawStarBurst(ctx, px, py, 92, 16, 8, elapsed * 0.015, elapsed < 42 ? '#FDE68A' : '#111111', 0.95);
    } else {
      drawSpeedLines(ctx, px, py, vfx.seed, 28, 56 + p * 80, 480, '#111111', 4.5, Math.max(0, 0.42 - p * 0.52));
      drawSpeedLines(ctx, px, py, vfx.seed + 7, 16, 40 + p * 95, 420, '#F59E0B', 3.2, Math.max(0, 0.48 - p * 0.58));
    }

    // Twin expanding gold & obsidian shockwaves
    ctx.save();
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = Math.max(1.5, 8 * (1 - p));
    ctx.globalAlpha = fade * 0.9;
    ctx.beginPath();
    ctx.arc(px, py, PLAYER_RADIUS + 8 + out * 165, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#111111';
    ctx.lineWidth = Math.max(1, 4.5 * (1 - p));
    ctx.globalAlpha = fade * 0.72;
    ctx.beginPath();
    ctx.arc(px, py, PLAYER_RADIUS + 4 + easeOutCubic(Math.min(1, p * 1.25)) * 112, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Rotating geometric astral crest around the player
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(p * 1.45);
    ctx.strokeStyle = '#D97706';
    ctx.lineWidth = 2.2;
    ctx.globalAlpha = fade * 0.88;
    const cr = PLAYER_RADIUS + 18 + out * 34;
    for (let k = 0; k < 2; k++) {
      ctx.rotate(Math.PI / 4);
      ctx.strokeRect(-cr * 0.72, -cr * 0.72, cr * 1.44, cr * 1.44);
    }
    ctx.restore();

    drawLightningArcs(ctx, px, py, vfx.seed, 5, 46 + out * 100, '#F59E0B', Math.max(0, (1 - p * 1.35) * 0.92));
    drawShards(ctx, px, py, vfx.seed, p, 18, 175, '#F59E0B', '#111111', fade);
    drawStarBurst(ctx, px, py, 56 * (1 - p * 0.45), 9, 4, p * 0.9, '#FEF3C7', Math.max(0, 0.95 - p * 1.35));
    return true;
  }

  // ---------- ★ BEST (TEAL HITSTOP FLASH + DOUBLE SHOCKWAVE + SHARDS) ----------
  if (vfx.grade === 'best') {
    if (elapsed < 72) {
      ctx.save();
      ctx.fillStyle = elapsed < 34 ? '#042F2E' : '#CCFBF1';
      ctx.globalAlpha = elapsed < 34 ? 0.56 : 0.45;
      ctx.fillRect(-24, -24, ARENA_WIDTH + 48, ARENA_HEIGHT + 48);
      ctx.restore();
      drawSpeedLines(ctx, px, py, vfx.seed, 24, 52, 420, elapsed < 34 ? '#2DD4BF' : '#0F766E', 5, 0.78);
    } else {
      drawSpeedLines(ctx, px, py, vfx.seed, 16, 48 + p * 75, 400, '#0D9488', 3, Math.max(0, 0.34 - p * 0.48));
    }

    ctx.save();
    ctx.strokeStyle = '#0D9488';
    ctx.lineWidth = Math.max(1.2, 6.5 * (1 - p));
    ctx.globalAlpha = fade * 0.9;
    ctx.beginPath();
    ctx.arc(px, py, PLAYER_RADIUS + 6 + out * 130, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#14B8A6';
    ctx.lineWidth = Math.max(1, 3 * (1 - p));
    ctx.globalAlpha = fade * 0.65;
    ctx.beginPath();
    ctx.arc(px, py, PLAYER_RADIUS + 10 + easeOutCubic(p) * 86, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    drawShards(ctx, px, py, vfx.seed, p, 14, 138, '#0D9488', '#5EEAD4', fade);
    drawStarBurst(ctx, px, py, 44 * (1 - p * 0.4), 6.5, 4, p * 0.6, '#FFFFFF', Math.max(0, 0.9 - p * 1.4));
    return true;
  }

  // ---------- ◈ GREAT (INDIGO SLASH + SHOCKWAVE + SHARDS) ----------
  if (vfx.grade === 'great') {
    if (elapsed < 48) {
      ctx.save();
      ctx.fillStyle = '#EEF2FF';
      ctx.globalAlpha = 0.36;
      ctx.fillRect(-24, -24, ARENA_WIDTH + 48, ARENA_HEIGHT + 48);
      ctx.restore();
    }

    const slashAng = (hash01(vfx.seed, 5) - 0.5) * 1.3 - 0.65;
    const len = 115 + out * 140;
    const halfW = Math.max(0.5, 9 * (1 - p));
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(slashAng);
    ctx.fillStyle = '#4338CA';
    ctx.globalAlpha = fade * 0.85;
    ctx.beginPath();
    ctx.moveTo(-len * 0.7, 0);
    ctx.quadraticCurveTo(0, -halfW, len, 0);
    ctx.quadraticCurveTo(0, halfW, -len * 0.7, 0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.globalAlpha = Math.max(0, 0.95 - p * 1.6);
    ctx.beginPath();
    ctx.moveTo(-len * 0.5, 0);
    ctx.quadraticCurveTo(0, -halfW * 0.45, len * 0.8, 0);
    ctx.quadraticCurveTo(0, halfW * 0.45, -len * 0.5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = '#4338CA';
    ctx.lineWidth = Math.max(1, 4.5 * (1 - p));
    ctx.globalAlpha = fade * 0.78;
    ctx.beginPath();
    ctx.arc(px, py, PLAYER_RADIUS + 8 + out * 88, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    drawShards(ctx, px, py, vfx.seed, p, 9, 106, '#4338CA', '#A5B4FC', fade);
    return true;
  }

  // ---------- ~ TRICKY (DUAL VIOLET WHIP RIBBONS + SNAP SPARK) ----------
  if (vfx.grade === 'tricky') {
    const r = PLAYER_RADIUS + 14 + out * 68;
    ctx.save();
    ctx.lineCap = 'round';
    for (let arm = 0; arm < 2; arm++) {
      const startA = arm * Math.PI + p * 4.2;
      ctx.strokeStyle = arm === 0 ? '#7E22CE' : '#C084FC';
      ctx.lineWidth = Math.max(1.5, 5.5 * (1 - p * 0.8));
      ctx.globalAlpha = fade * 0.88;
      ctx.beginPath();
      ctx.arc(px, py, r + arm * 8, startA, startA + 1.85);
      ctx.stroke();
    }
    ctx.restore();

    drawShards(ctx, px, py, vfx.seed, p, 10, 96, '#7E22CE', '#D8B4FE', fade);
    drawStarBurst(ctx, px, py, 32 * (1 - p * 0.45), 6, 4, -p * 1.6, '#E9D5FF', Math.max(0, 0.85 - p * 1.3));
    return true;
  }

  // ---------- ◎ OPTIMAL (SKY ENGINE RETICLE LOCK) ----------
  if (vfx.grade === 'optimal') {
    const r = PLAYER_RADIUS + 10 + out * 62;
    ctx.save();
    ctx.strokeStyle = '#0284C7';
    ctx.lineWidth = Math.max(1.2, 3.8 * (1 - p));
    ctx.globalAlpha = fade * 0.85;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2;
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(a) * (r - 6), py + Math.sin(a) * (r - 6));
      ctx.lineTo(px + Math.cos(a) * (r + 7), py + Math.sin(a) * (r + 7));
      ctx.stroke();
    }
    ctx.restore();
    return true;
  }

  // ---------- ⚡ SHARP (EMERALD QUICK GLINT + SLIVERS) ----------
  if (vfx.grade === 'sharp') {
    const slashAng = (hash01(vfx.seed, 9) - 0.5) * 1.4 - 0.45;
    const len = 72 + out * 88;
    const halfW = Math.max(0.5, 6 * (1 - p));
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(slashAng);
    ctx.fillStyle = '#059669';
    ctx.globalAlpha = fade * 0.8;
    ctx.beginPath();
    ctx.moveTo(-len * 0.65, 0);
    ctx.quadraticCurveTo(0, -halfW, len * 0.85, 0);
    ctx.quadraticCurveTo(0, halfW, -len * 0.65, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    drawShards(ctx, px, py, vfx.seed, p, 7, 84, '#059669', '#6EE7B7', fade);
    return true;
  }

  // ---------- ○ SOLID (CLEAN GREEN PULSE RING) ----------
  if (vfx.grade === 'solid') {
    const r = PLAYER_RADIUS + 8 + out * 52;
    ctx.save();
    ctx.strokeStyle = '#15803D';
    ctx.lineWidth = Math.max(1.2, 3.2 * (1 - p));
    ctx.globalAlpha = fade * 0.72;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return true;
  }

  // ---------- ! SLIP (INWARD AMBER CLAMP BRACKETS) ----------
  if (vfx.grade === 'slip') {
    const boxR = 58 - out * 24;
    const arm = 12;
    ctx.save();
    ctx.strokeStyle = '#B45309';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = fade * 0.88;
    const corners: [number, number][] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (let c = 0; c < corners.length; c++) {
      const [sx, sy] = corners[c];
      const cx = px + sx * boxR;
      const cy = py + sy * boxR;
      ctx.beginPath();
      ctx.moveTo(cx - sx * arm, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy - sy * arm);
      ctx.stroke();
    }
    ctx.restore();
    return true;
  }

  // ---------- ✕ BLUNDER (MANGA CRIMSON IMPACT CRACK) ----------
  const isFumble = vfx.grade === 'blunder';
  const mainCol = '#DC2626';
  if (elapsed < 80) {
    ctx.save();
    ctx.fillStyle = elapsed < 36 ? (isFumble ? '#7F1D1D' : '#1C1917') : '#FEE2E2';
    ctx.globalAlpha = elapsed < 36 ? 0.56 : 0.4;
    ctx.fillRect(-24, -24, ARENA_WIDTH + 48, ARENA_HEIGHT + 48);
    ctx.restore();
    drawSpeedLines(ctx, px, py, vfx.seed, 28, 44, 440, elapsed < 36 ? '#EF4444' : '#111111', 6, 0.8);
  }

  // Jagged radial fracture cracks
  drawLightningArcs(ctx, px, py, vfx.seed, 6, 36 + out * 94, '#111111', fade * 0.65);
  drawLightningArcs(ctx, px, py, vfx.seed + 3, 3, 28 + out * 76, mainCol, fade * 0.82);

  ctx.save();
  ctx.strokeStyle = mainCol;
  ctx.lineWidth = Math.max(1.4, 7 * (1 - p));
  ctx.globalAlpha = fade * 0.85;
  ctx.beginPath();
  ctx.arc(px, py, PLAYER_RADIUS + 6 + out * 124, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  drawShards(ctx, px, py, vfx.seed, p, 14, 134, mainCol, '#111111', fade);
  return true;
}
