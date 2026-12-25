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

// Scratch scalars avoid allocating { x, y, distSq } objects on every edge × ball × frame
let _segX = 0;
let _segY = 0;
let _segDistSq = 0;

function closestPointOnSegmentFast(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): void {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) {
    _segX = ax;
    _segY = ay;
    const dx = px - ax;
    const dy = py - ay;
    _segDistSq = dx * dx + dy * dy;
    return;
  }
  const tRaw = ((px - ax) * abx + (py - ay) * aby) / lenSq;
  const t = tRaw < 0 ? 0 : tRaw > 1 ? 1 : tRaw;
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  _segX = cx;
  _segY = cy;
  const dx = px - cx;
  const dy = py - cy;
  _segDistSq = dx * dx + dy * dy;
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

// Fast triangle AABB reject cache (weak-keyed by map object to preserve public WallTriangle interface)
interface TriangleBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
const triBoundsCache = new WeakMap<ProceduralMap, TriangleBounds[]>();

function getTriBounds(map: ProceduralMap): TriangleBounds[] {
  let cached = triBoundsCache.get(map);
  if (!cached) {
    const tris = map.triangles;
    cached = new Array(tris.length);
    for (let i = 0; i < tris.length; i++) {
      const t = tris[i];
      cached[i] = {
        minX: Math.min(t.ax, t.bx, t.cx),
        minY: Math.min(t.ay, t.by, t.cy),
        maxX: Math.max(t.ax, t.bx, t.cx),
        maxY: Math.max(t.ay, t.by, t.cy),
      };
    }
    triBoundsCache.set(map, cached);
  }
  return cached;
}

export interface Point2DOut {
  x: number;
  y: number;
}

export function resolveCircleMapCollisionInto(
  startX: number,
  startY: number,
  radius: number,
  map: ProceduralMap,
  out: CircleCollisionResult,
): boolean {
  let x = startX;
  let y = startY;
  let hit = false;
  let nx = 0;
  let ny = 0;
  const rSq = radius * radius;
  const walls = map.walls;
  const wallCount = walls.length;
  const tris = map.triangles;
  const triCount = tris.length;
  const bounds = triCount > 0 ? getTriBounds(map) : null;

  // Two relaxation passes handle tight corners cleanly
  for (let pass = 0; pass < 2; pass++) {
    let passHit = false;

    for (let i = 0; i < wallCount; i++) {
      const rect = walls[i];
      const rx = rect.x;
      const ry = rect.y;
      const rx2 = rx + rect.w;
      const ry2 = ry + rect.h;
      const closestX = x < rx ? rx : x > rx2 ? rx2 : x;
      const closestY = y < ry ? ry : y > ry2 ? ry2 : y;
      const dx = x - closestX;
      const dy = y - closestY;
      const distSq = dx * dx + dy * dy;

      if (distSq >= rSq) continue;

      if (distSq > 1e-6) {
        const invDist = 1 / Math.sqrt(distSq);
        nx = dx * invDist;
        ny = dy * invDist;
        x = closestX + nx * radius;
        y = closestY + ny * radius;
      } else {
        const leftPen = x - rx;
        const rightPen = rx2 - x;
        const topPen = y - ry;
        const bottomPen = ry2 - y;
        const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
        if (minPen === leftPen) {
          x = rx - radius;
          nx = -1;
          ny = 0;
        } else if (minPen === rightPen) {
          x = rx2 + radius;
          nx = 1;
          ny = 0;
        } else if (minPen === topPen) {
          y = ry - radius;
          nx = 0;
          ny = -1;
        } else {
          y = ry2 + radius;
          nx = 0;
          ny = 1;
        }
      }
      hit = true;
      passHit = true;
    }

    if (triCount > 0 && bounds) {
      for (let i = 0; i < triCount; i++) {
        const b = bounds[i];
        if (
          x + radius <= b.minX ||
          x - radius >= b.maxX ||
          y + radius <= b.minY ||
          y - radius >= b.maxY
        ) {
          continue;
        }

        const tri = tris[i];
        closestPointOnSegmentFast(x, y, tri.ax, tri.ay, tri.bx, tri.by);
        let bestX = _segX;
        let bestY = _segY;
        let bestDistSq = _segDistSq;

        closestPointOnSegmentFast(x, y, tri.bx, tri.by, tri.cx, tri.cy);
        if (_segDistSq < bestDistSq) {
          bestX = _segX;
          bestY = _segY;
          bestDistSq = _segDistSq;
        }

        closestPointOnSegmentFast(x, y, tri.cx, tri.cy, tri.ax, tri.ay);
        if (_segDistSq < bestDistSq) {
          bestX = _segX;
          bestY = _segY;
          bestDistSq = _segDistSq;
        }

        const inside = pointInTriangle(x, y, tri);
        if (!inside && bestDistSq >= rSq) continue;

        const dx = x - bestX;
        const dy = y - bestY;
        const dist = Math.sqrt(bestDistSq);

        if (dist > 1e-5) {
          const inv = inside ? -1 / dist : 1 / dist;
          nx = dx * inv;
          ny = dy * inv;
          x = bestX + nx * radius;
          y = bestY + ny * radius;
        } else {
          const cx = MAP_WIDTH * 0.5 - x;
          const cy = MAP_HEIGHT * 0.5 - y;
          const cl = Math.sqrt(cx * cx + cy * cy) || 1;
          nx = cx / cl;
          ny = cy / cl;
          x = (inside ? bestX : x) + nx * radius;
          y = (inside ? bestY : y) + ny * radius;
        }
        hit = true;
        passHit = true;
      }
    }

    // Early out on second relaxation pass if first pass had no contact
    if (!passHit) break;
  }

  out.x = x;
  out.y = y;
  out.hit = hit;
  out.nx = nx;
  out.ny = ny;
  return hit;
}

const _sharedColOut: CircleCollisionResult = { x: 0, y: 0, hit: false, nx: 0, ny: 0 };

export function resolveCircleMapCollision(
  startX: number,
  startY: number,
  radius: number,
  map: ProceduralMap,
): CircleCollisionResult {
  resolveCircleMapCollisionInto(startX, startY, radius, map, _sharedColOut);
  return {
    x: _sharedColOut.x,
    y: _sharedColOut.y,
    hit: _sharedColOut.hit,
    nx: _sharedColOut.nx,
    ny: _sharedColOut.ny,
  };
}

export function isPointClearInMap(
  x: number,
  y: number,
  clearance: number,
  map: ProceduralMap,
): boolean {
  const cSq = clearance * clearance;
  const walls = map.walls;
  for (let i = 0; i < walls.length; i++) {
    const r = walls[i];
    const rx = r.x;
    const ry = r.y;
    const rx2 = rx + r.w;
    const ry2 = ry + r.h;
    const cx = x < rx ? rx : x > rx2 ? rx2 : x;
    const cy = y < ry ? ry : y > ry2 ? ry2 : y;
    const dx = x - cx;
    const dy = y - cy;
    if (dx * dx + dy * dy < cSq) return false;
  }
  const tris = map.triangles;
  if (tris.length > 0) {
    const bounds = getTriBounds(map);
    for (let i = 0; i < tris.length; i++) {
      const b = bounds[i];
      if (
        x + clearance <= b.minX ||
        x - clearance >= b.maxX ||
        y + clearance <= b.minY ||
        y - clearance >= b.maxY
      ) {
        continue;
      }
      const t = tris[i];
      if (pointInTriangle(x, y, t)) return false;
      closestPointOnSegmentFast(x, y, t.ax, t.ay, t.bx, t.by);
      if (_segDistSq < cSq) return false;
      closestPointOnSegmentFast(x, y, t.bx, t.by, t.cx, t.cy);
      if (_segDistSq < cSq) return false;
      closestPointOnSegmentFast(x, y, t.cx, t.cy, t.ax, t.ay);
      if (_segDistSq < cSq) return false;
    }
  }
  return true;
}

export function movePlayerWithMapCollisionInto(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  radius: number,
  map: ProceduralMap | null,
  out: Point2DOut,
): void {
  const maxX = MAP_WIDTH - radius;
  const maxY = MAP_HEIGHT - radius;
  const clampedX = toX < radius ? radius : toX > maxX ? maxX : toX;
  const clampedY = toY < radius ? radius : toY > maxY ? maxY : toY;
  if (!map) {
    out.x = clampedX;
    out.y = clampedY;
    return;
  }

  const dx = clampedX - fromX;
  const dy = clampedY - fromY;
  const distSq = dx * dx + dy * dy;
  if (distSq < 1e-4) {
    out.x = clampedX;
    out.y = clampedY;
    return;
  }

  const steps = Math.max(1, Math.min(18, Math.ceil(Math.sqrt(distSq) * 0.1)));
  let x = fromX;
  let y = fromY;
  const stepX = dx / steps;
  const stepY = dy / steps;

  for (let s = 0; s < steps; s++) {
    x += stepX;
    y += stepY;
    if (x < radius) x = radius;
    else if (x > maxX) x = maxX;
    if (y < radius) y = radius;
    else if (y > maxY) y = maxY;

    if (resolveCircleMapCollisionInto(x, y, radius, map, _sharedColOut)) {
      const rx = _sharedColOut.x;
      const ry = _sharedColOut.y;
      x = rx < radius ? radius : rx > maxX ? maxX : rx;
      y = ry < radius ? radius : ry > maxY ? maxY : ry;
    }
  }

  out.x = x;
  out.y = y;
}

export function movePlayerWithMapCollision(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  radius: number,
  map: ProceduralMap | null,
): { x: number; y: number } {
  const out = { x: 0, y: 0 };
  movePlayerWithMapCollisionInto(fromX, fromY, toX, toY, radius, map, out);
  return out;
}
