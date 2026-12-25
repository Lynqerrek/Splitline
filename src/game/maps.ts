export const MAP_WIDTH = 760;
export const MAP_HEIGHT = 600;

export type MapKind =
  | 'octagon'
  | 'cross'
  | 'pillars'
  | 'corridors'
  | 'diamond'
  | 'twin_chambers'
  | 'courtyard'
  | 'zigzag';

export interface WallRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WallTriangle {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx: number;
  cy: number;
}

export interface ProceduralMap {
  seed: number;
  kind: MapKind;
  name: string;
  subtitle: string;
  walls: WallRect[];
  triangles: WallTriangle[];
  spawnX: number;
  spawnY: number;
}

export interface CircleCollisionResult {
  x: number;
  y: number;
  hit: boolean;
  nx: number;
  ny: number;
}

export function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function makeCornerTriangles(sizeX: number, sizeY: number): WallTriangle[] {
  const W = MAP_WIDTH;
  const H = MAP_HEIGHT;
  return [
    // Top-left
    { ax: 0, ay: 0, bx: sizeX, by: 0, cx: 0, cy: sizeY },
    // Top-right
    { ax: W, ay: 0, bx: W, by: sizeY, cx: W - sizeX, cy: 0 },
    // Bottom-right
    { ax: W, ay: H, bx: W - sizeX, by: H, cx: W, cy: H - sizeY },
    // Bottom-left
    { ax: 0, ay: H, bx: 0, by: H - sizeY, cx: sizeX, cy: H },
  ];
}

function makeCornerBlocks(bw: number, bh: number): WallRect[] {
  const W = MAP_WIDTH;
  const H = MAP_HEIGHT;
  return [
    { x: 0, y: 0, w: bw, h: bh },
    { x: W - bw, y: 0, w: bw, h: bh },
    { x: W - bw, y: H - bh, w: bw, h: bh },
    { x: 0, y: H - bh, w: bw, h: bh },
  ];
}

const MAP_KINDS: MapKind[] = [
  'cross',
  'diamond',
  'pillars',
  'corridors',
  'octagon',
  'twin_chambers',
  'courtyard',
  'zigzag',
];

export function generateProceduralMap(
  seed: number,
  forcedKind?: MapKind,
): ProceduralMap {
  const normalizedSeed = (seed >>> 0) || 1;
  const rng = createSeededRng(normalizedSeed);
  const kind = forcedKind ?? MAP_KINDS[(rng() * MAP_KINDS.length) | 0];
  const W = MAP_WIDTH;
  const H = MAP_HEIGHT;
  const cx = W / 2;
  const cy = H / 2;

  const walls: WallRect[] = [];
  let triangles: WallTriangle[] = [];
  let name = 'Dungeon';
  let subtitle = 'Shaped arena';

  if (kind === 'octagon') {
    name = 'Octagon Pit';
    subtitle = 'Chamfered walls';
    const cutX = Math.round(randRange(rng, 108, 165));
    const cutY = Math.round(randRange(rng, 92, 138));
    triangles = makeCornerTriangles(cutX, cutY);

    if (rng() > 0.35) {
      const pw = Math.round(randRange(rng, 34, 46));
      const ph = Math.round(randRange(rng, 34, 46));
      const spreadX = Math.round(randRange(rng, 135, 175));
      const spreadY = Math.round(randRange(rng, 85, 118));
      walls.push(
        { x: cx - spreadX - pw / 2, y: cy - spreadY - ph / 2, w: pw, h: ph },
        { x: cx + spreadX - pw / 2, y: cy + spreadY - ph / 2, w: pw, h: ph },
      );
      if (rng() > 0.5) {
        walls.push(
          { x: cx + spreadX - pw / 2, y: cy - spreadY - ph / 2, w: pw, h: ph },
          { x: cx - spreadX - pw / 2, y: cy + spreadY - ph / 2, w: pw, h: ph },
        );
      }
    }
  } else if (kind === 'diamond') {
    name = 'Diamond Keep';
    subtitle = 'Angled vault';
    const cutX = Math.round(randRange(rng, 215, 270));
    const cutY = Math.round(randRange(rng, 175, 222));
    triangles = makeCornerTriangles(cutX, cutY);

    // Optional small central diamond-flanking pillars
    if (rng() > 0.48) {
      const horizontal = rng() > 0.5;
      const off = Math.round(randRange(rng, 105, 132));
      const s = Math.round(randRange(rng, 28, 38));
      if (horizontal) {
        walls.push(
          { x: cx - off - s / 2, y: cy - s / 2, w: s, h: s },
          { x: cx + off - s / 2, y: cy - s / 2, w: s, h: s },
        );
      } else {
        walls.push(
          { x: cx - s / 2, y: cy - off - s / 2, w: s, h: s },
          { x: cx - s / 2, y: cy + off - s / 2, w: s, h: s },
        );
      }
    }
  } else if (kind === 'cross') {
    name = 'Cross Vault';
    subtitle = 'Four alcoves';
    const bw = Math.round(randRange(rng, 165, 228));
    const bh = Math.round(randRange(rng, 128, 172));
    walls.push(...makeCornerBlocks(bw, bh));

    // Optionally add small corner nibs so the cross feels carved
    if (rng() > 0.55) {
      const nib = 26;
      triangles.push(
        { ax: bw, ay: bh, bx: bw + nib, by: bh, cx: bw, cy: bh + nib },
        { ax: W - bw, ay: bh, bx: W - bw, by: bh + nib, cx: W - bw - nib, cy: bh },
        { ax: W - bw, ay: H - bh, bx: W - bw - nib, by: H - bh, cx: W - bw, cy: H - bh - nib },
        { ax: bw, ay: H - bh, bx: bw, by: H - bh - nib, cx: bw + nib, cy: H - bh },
      );
    }
  } else if (kind === 'pillars') {
    name = 'Four Pillars';
    subtitle = 'Columned hall';
    const pw = Math.round(randRange(rng, 48, 72));
    const ph = Math.round(randRange(rng, 48, 74));
    const offX = Math.round(randRange(rng, 148, 205));
    const offY = Math.round(randRange(rng, 112, 152));
    walls.push(
      { x: cx - offX - pw / 2, y: cy - offY - ph / 2, w: pw, h: ph },
      { x: cx + offX - pw / 2, y: cy - offY - ph / 2, w: pw, h: ph },
      { x: cx - offX - pw / 2, y: cy + offY - ph / 2, w: pw, h: ph },
      { x: cx + offX - pw / 2, y: cy + offY - ph / 2, w: pw, h: ph },
    );

    if (rng() > 0.5) {
      const cut = Math.round(randRange(rng, 48, 76));
      triangles = makeCornerTriangles(cut, Math.round(cut * 0.85));
    }
  } else if (kind === 'corridors') {
    name = 'Gatehouse';
    subtitle = 'Four rooms';
    const t = Math.round(randRange(rng, 22, 30));
    const gapCenter = Math.round(randRange(rng, 128, 168));
    const gapOuter = Math.round(randRange(rng, 92, 122));

    // Horizontal divider (left & right segments with center + outer openings)
    const hY = Math.round(cy - t / 2);
    const hSegStart = gapOuter;
    const hSegLen = Math.round(cx - gapCenter / 2 - hSegStart);
    if (hSegLen >= 58) {
      walls.push(
        { x: hSegStart, y: hY, w: hSegLen, h: t },
        { x: W - hSegStart - hSegLen, y: hY, w: hSegLen, h: t },
      );
    }

    // Vertical divider (top & bottom segments with center + outer openings)
    const vX = Math.round(cx - t / 2);
    const vGapOuter = Math.round(randRange(rng, 82, 108));
    const vGapCenter = Math.round(randRange(rng, 120, 152));
    const vSegLen = Math.round(cy - vGapCenter / 2 - vGapOuter);
    if (vSegLen >= 52) {
      walls.push(
        { x: vX, y: vGapOuter, w: t, h: vSegLen },
        { x: vX, y: H - vGapOuter - vSegLen, w: t, h: vSegLen },
      );
    }

    if (rng() > 0.45) {
      triangles = makeCornerTriangles(56, 48);
    }
  } else if (kind === 'twin_chambers') {
    name = 'Twin Rooms';
    subtitle = 'Split spine';
    const vertical = rng() > 0.42;
    const t = Math.round(randRange(rng, 26, 38));

    if (vertical) {
      const midGap = Math.round(randRange(rng, 118, 162));
      const edgeGap = Math.round(randRange(rng, 84, 112));
      const segLen = Math.round(cy - midGap / 2 - edgeGap);
      walls.push(
        { x: Math.round(cx - t / 2), y: edgeGap, w: t, h: segLen },
        { x: Math.round(cx - t / 2), y: Math.round(H - edgeGap - segLen), w: t, h: segLen },
      );
      // Offset side wing pillars in each chamber
      const wingW = Math.round(randRange(rng, 32, 46));
      const wingH = Math.round(randRange(rng, 68, 104));
      const wingX = Math.round(randRange(rng, 138, 178));
      const shift = rng() > 0.5 ? 1 : -1;
      walls.push(
        { x: wingX - wingW / 2, y: Math.round(cy + shift * 56 - wingH / 2), w: wingW, h: wingH },
        { x: W - wingX - wingW / 2, y: Math.round(cy - shift * 56 - wingH / 2), w: wingW, h: wingH },
      );
    } else {
      const midGap = Math.round(randRange(rng, 148, 198));
      const edgeGap = Math.round(randRange(rng, 92, 126));
      const segLen = Math.round(cx - midGap / 2 - edgeGap);
      walls.push(
        { x: edgeGap, y: Math.round(cy - t / 2), w: segLen, h: t },
        { x: Math.round(W - edgeGap - segLen), y: Math.round(cy - t / 2), w: segLen, h: t },
      );
      const pw = Math.round(randRange(rng, 44, 62));
      const ph = Math.round(randRange(rng, 30, 40));
      walls.push(
        { x: Math.round(cx - pw / 2), y: 112, w: pw, h: ph },
        { x: Math.round(cx - pw / 2), y: H - 112 - ph, w: pw, h: ph },
      );
    }
    triangles = makeCornerTriangles(48, 42);
  } else if (kind === 'courtyard') {
    name = 'Broken Sanctum';
    subtitle = 'Inner chamber';
    const t = Math.round(randRange(rng, 22, 28));
    const halfW = Math.round(randRange(rng, 142, 178));
    const halfH = Math.round(randRange(rng, 118, 146));
    const armX = Math.round(randRange(rng, 68, 96));
    const armY = Math.round(randRange(rng, 58, 82));

    // Four L-brackets leaving wide doors on all 4 cardinal sides
    const left = Math.round(cx - halfW);
    const right = Math.round(cx + halfW);
    const top = Math.round(cy - halfH);
    const bottom = Math.round(cy + halfH);

    walls.push(
      // Top-left L
      { x: left, y: top, w: armX, h: t },
      { x: left, y: top + t, w: t, h: armY - t },
      // Top-right L
      { x: right - armX, y: top, w: armX, h: t },
      { x: right - t, y: top + t, w: t, h: armY - t },
      // Bottom-right L
      { x: right - armX, y: bottom - t, w: armX, h: t },
      { x: right - t, y: bottom - armY, w: t, h: armY - t },
      // Bottom-left L
      { x: left, y: bottom - t, w: armX, h: t },
      { x: left, y: bottom - armY, w: t, h: armY - t },
    );
    if (rng() > 0.35) {
      triangles = makeCornerTriangles(58, 48);
    }
  } else {
    // zigzag
    name = 'Baffle Hall';
    subtitle = 'Alternating walls';
    const t = Math.round(randRange(rng, 24, 34));
    const flip = rng() > 0.5;
    const len = Math.round(randRange(rng, 195, 255));
    const x1 = Math.round(W * 0.28 - t / 2);
    const x2 = Math.round(W * 0.72 - t / 2);
    walls.push(
      { x: x1, y: flip ? 0 : H - len, w: t, h: len },
      { x: x2, y: flip ? H - len : 0, w: t, h: len },
    );
    // Optional flanking short baffle in the opposite vertical lane for extra rhythm
    if (rng() > 0.4) {
      const cap = Math.round(randRange(rng, 58, 86));
      walls.push(
        { x: x1, y: flip ? H - cap : 0, w: t, h: cap },
        { x: x2, y: flip ? 0 : H - cap, w: t, h: cap },
      );
    }
    triangles = makeCornerTriangles(42, 38);
  }

  return {
    seed: normalizedSeed,
    kind,
    name,
    subtitle,
    walls,
    triangles,
    spawnX: cx,
    spawnY: cy,
  };
}

function closestPointOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { x: number; y: number; distSq: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) {
    const dx = px - ax;
    const dy = py - ay;
    return { x: ax, y: ay, distSq: dx * dx + dy * dy };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const dx = px - cx;
  const dy = py - cy;
  return { x: cx, y: cy, distSq: dx * dx + dy * dy };
}

function pointInTriangle(
  px: number,
  py: number,
  tri: WallTriangle,
): boolean {
  const d1 = (px - tri.bx) * (tri.ay - tri.by) - (tri.ax - tri.bx) * (py - tri.by);
  const d2 = (px - tri.cx) * (tri.by - tri.cy) - (tri.bx - tri.cx) * (py - tri.cy);
  const d3 = (px - tri.ax) * (tri.cy - tri.ay) - (tri.cx - tri.ax) * (py - tri.ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function resolveCircleRect(
  x: number,
  y: number,
  r: number,
  rect: WallRect,
): CircleCollisionResult | null {
  const closestX = Math.max(rect.x, Math.min(x, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(y, rect.y + rect.h));
  const dx = x - closestX;
  const dy = y - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= r * r) return null;

  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    return {
      x: closestX + nx * r,
      y: closestY + ny * r,
      hit: true,
      nx,
      ny,
    };
  }

  // Center is inside rect — push out via shortest axis
  const leftPen = x - rect.x;
  const rightPen = rect.x + rect.w - x;
  const topPen = y - rect.y;
  const bottomPen = rect.y + rect.h - y;
  const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);

  if (minPen === leftPen) return { x: rect.x - r, y, hit: true, nx: -1, ny: 0 };
  if (minPen === rightPen) return { x: rect.x + rect.w + r, y, hit: true, nx: 1, ny: 0 };
  if (minPen === topPen) return { x, y: rect.y - r, hit: true, nx: 0, ny: -1 };
  return { x, y: rect.y + rect.h + r, hit: true, nx: 0, ny: 1 };
}

function resolveCircleTriangle(
  x: number,
  y: number,
  r: number,
  tri: WallTriangle,
): CircleCollisionResult | null {
  const e1 = closestPointOnSegment(x, y, tri.ax, tri.ay, tri.bx, tri.by);
  const e2 = closestPointOnSegment(x, y, tri.bx, tri.by, tri.cx, tri.cy);
  const e3 = closestPointOnSegment(x, y, tri.cx, tri.cy, tri.ax, tri.ay);

  let best = e1;
  if (e2.distSq < best.distSq) best = e2;
  if (e3.distSq < best.distSq) best = e3;

  const inside = pointInTriangle(x, y, tri);
  if (!inside && best.distSq >= r * r) return null;

  const dx = x - best.x;
  const dy = y - best.y;
  const dist = Math.sqrt(best.distSq);

  if (inside) {
    // Push outward through the nearest edge
    let nx = 0;
    let ny = -1;
    if (dist > 1e-5) {
      nx = -dx / dist;
      ny = -dy / dist;
    } else {
      // Degenerate center right on edge: point toward arena center
      const cx = MAP_WIDTH / 2 - x;
      const cy = MAP_HEIGHT / 2 - y;
      const cl = Math.sqrt(cx * cx + cy * cy) || 1;
      nx = cx / cl;
      ny = cy / cl;
    }
    return {
      x: best.x + nx * r,
      y: best.y + ny * r,
      hit: true,
      nx,
      ny,
    };
  }

  if (dist > 1e-5) {
    const nx = dx / dist;
    const ny = dy / dist;
    return {
      x: best.x + nx * r,
      y: best.y + ny * r,
      hit: true,
      nx,
      ny,
    };
  }

  const cx = MAP_WIDTH / 2 - x;
  const cy = MAP_HEIGHT / 2 - y;
  const cl = Math.sqrt(cx * cx + cy * cy) || 1;
  const nx = cx / cl;
  const ny = cy / cl;
  return { x: x + nx * r, y: y + ny * r, hit: true, nx, ny };
}

export function resolveCircleMapCollision(
  startX: number,
  startY: number,
  radius: number,
  map: ProceduralMap,
): CircleCollisionResult {
  let x = startX;
  let y = startY;
  let hit = false;
  let nx = 0;
  let ny = 0;

  // Two relaxation passes handle tight corners cleanly
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < map.walls.length; i++) {
      const res = resolveCircleRect(x, y, radius, map.walls[i]);
      if (res) {
        x = res.x;
        y = res.y;
        hit = true;
        nx = res.nx;
        ny = res.ny;
      }
    }
    for (let i = 0; i < map.triangles.length; i++) {
      const res = resolveCircleTriangle(x, y, radius, map.triangles[i]);
      if (res) {
        x = res.x;
        y = res.y;
        hit = true;
        nx = res.nx;
        ny = res.ny;
      }
    }
  }

  return { x, y, hit, nx, ny };
}

export function isPointClearInMap(
  x: number,
  y: number,
  clearance: number,
  map: ProceduralMap,
): boolean {
  for (let i = 0; i < map.walls.length; i++) {
    const r = map.walls[i];
    const cx = Math.max(r.x, Math.min(x, r.x + r.w));
    const cy = Math.max(r.y, Math.min(y, r.y + r.h));
    const dx = x - cx;
    const dy = y - cy;
    if (dx * dx + dy * dy < clearance * clearance) return false;
  }
  for (let i = 0; i < map.triangles.length; i++) {
    const t = map.triangles[i];
    if (pointInTriangle(x, y, t)) return false;
    const e1 = closestPointOnSegment(x, y, t.ax, t.ay, t.bx, t.by);
    const e2 = closestPointOnSegment(x, y, t.bx, t.by, t.cx, t.cy);
    const e3 = closestPointOnSegment(x, y, t.cx, t.cy, t.ax, t.ay);
    const minDistSq = Math.min(e1.distSq, e2.distSq, e3.distSq);
    if (minDistSq < clearance * clearance) return false;
  }
  return true;
}

export function movePlayerWithMapCollision(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  radius: number,
  map: ProceduralMap | null,
): { x: number; y: number } {
  const clampedX = Math.max(radius, Math.min(MAP_WIDTH - radius, toX));
  const clampedY = Math.max(radius, Math.min(MAP_HEIGHT - radius, toY));
  if (!map) {
    return { x: clampedX, y: clampedY };
  }

  const dx = clampedX - fromX;
  const dy = clampedY - fromY;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const steps = Math.max(1, Math.min(18, Math.ceil(dist / 10)));

  let x = fromX;
  let y = fromY;
  const stepX = dx / steps;
  const stepY = dy / steps;

  for (let s = 0; s < steps; s++) {
    x = Math.max(radius, Math.min(MAP_WIDTH - radius, x + stepX));
    y = Math.max(radius, Math.min(MAP_HEIGHT - radius, y + stepY));
    const res = resolveCircleMapCollision(x, y, radius, map);
    if (res.hit) {
      x = Math.max(radius, Math.min(MAP_WIDTH - radius, res.x));
      y = Math.max(radius, Math.min(MAP_HEIGHT - radius, res.y));
    }
  }

  return { x, y };
}
