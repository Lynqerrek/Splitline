import { ARENA_HEIGHT, ARENA_WIDTH, TWO_PI } from './constants';
import { createSeededRng, ProceduralMap } from './maps';

export interface BallSprite {
  canvas: HTMLCanvasElement;
  halfW: number;
  halfH: number;
  drawW: number;
  drawH: number;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/**
 * DPR-aware offscreen sprite atlas & static layer cache.
 * Eliminates repeated dot-grid/wall/hatch redraws, double full-arena clears,
 * and per-ball multi-path vector tessellation during gameplay.
 */
export class SpriteCache {
  private dpr = 1;
  private hatchPattern: CanvasPattern | null = null;
  private filmGrainPattern: CanvasPattern | null = null;
  private halftonePattern: CanvasPattern | null = null;
  private fallbackNebulaCanvas: HTMLCanvasElement | null = null;

  // Static white arena + optional dot grid + shadow + hatched walls/triangles
  private mapLayerCanvas: HTMLCanvasElement | null = null;
  private mapLayerKey = '';

  // Pre-baked DPR-scaled static ball sprites (drawImage blits)
  public standardSprite: BallSprite | null = null;
  public shardSprite: BallSprite | null = null;
  public seekerSprite: BallSprite | null = null;
  public weaverSprite: BallSprite | null = null;
  public bouncerDiscSprite: BallSprite | null = null;
  public orbiterDiscSprite: BallSprite | null = null;
  public mineDiscSprite: BallSprite | null = null;
  public chargerIdleSprite: BallSprite | null = null;
  public chargerLockSprite: BallSprite | null = null;
  public playerSolidSprite: BallSprite | null = null;

  // Cached soft radial glow sprites for death scenes (replaces shadowBlur & per-frame radial gradients)
  public dustLightCanvas: HTMLCanvasElement | null = null;
  public dustMidCanvas: HTMLCanvasElement | null = null;
  public dustDarkCanvas: HTMLCanvasElement | null = null;
  public steamCanvas: HTMLCanvasElement | null = null;
  public lanternGlowCanvas: HTMLCanvasElement | null = null;
  public eyeGlowCanvas: HTMLCanvasElement | null = null;
  public whiteBloomCanvas: HTMLCanvasElement | null = null;
  public softMoteCanvas: HTMLCanvasElement | null = null;

  constructor(hostCtx: CanvasRenderingContext2D, dpr: number) {
    this.dpr = dpr;
    if (typeof document === 'undefined') return;
    this.hatchPattern = this.createHatchPattern(hostCtx);
    this.filmGrainPattern = this.createFilmGrainPattern(hostCtx);
    this.halftonePattern = this.createHalftonePattern(hostCtx);
    this.fallbackNebulaCanvas = this.createFallbackNebulaCanvas();
    this.buildGlowSprites();
    this.buildBallSprites(dpr);
  }

  public setDpr(dpr: number) {
    if (Math.abs(dpr - this.dpr) < 0.01) return;
    this.dpr = dpr;
    this.mapLayerKey = '';
    if (typeof document === 'undefined') return;
    this.buildBallSprites(dpr);
  }

  public getFilmGrainPattern(): CanvasPattern | null {
    return this.filmGrainPattern;
  }

  public getHalftonePattern(): CanvasPattern | null {
    return this.halftonePattern;
  }

  public getFallbackNebulaCanvas(): HTMLCanvasElement | null {
    return this.fallbackNebulaCanvas;
  }

  /**
   * Returns a cached DPR-scaled offscreen canvas containing the solid white arena
   * background and (if enabled) the dot grid, offset wall shadows, and hatched walls.
   */
  public getArenaLayer(map: ProceduralMap | null): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const key = map ? `${map.seed}@${this.dpr}` : `empty@${this.dpr}`;
    if (this.mapLayerCanvas && this.mapLayerKey === key) {
      return this.mapLayerCanvas;
    }

    const dpr = this.dpr;
    if (!this.mapLayerCanvas) {
      this.mapLayerCanvas = makeCanvas(ARENA_WIDTH * dpr, ARENA_HEIGHT * dpr);
    } else {
      const targetW = Math.round(ARENA_WIDTH * dpr);
      const targetH = Math.round(ARENA_HEIGHT * dpr);
      if (this.mapLayerCanvas.width !== targetW || this.mapLayerCanvas.height !== targetH) {
        this.mapLayerCanvas.width = targetW;
        this.mapLayerCanvas.height = targetH;
      }
    }

    const g = this.mapLayerCanvas.getContext('2d', { alpha: false });
    if (!g) return null;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Solid pure white arena paper base
    g.fillStyle = '#FFFFFF';
    g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    if (map) {
      // Subtle drafting dot grid on light paper arena
      g.fillStyle = '#E4E4E0';
      for (let gx = 38; gx < ARENA_WIDTH; gx += 38) {
        for (let gy = 38; gy < ARENA_HEIGHT; gy += 38) {
          g.fillRect(gx - 1, gy - 1, 2, 2);
        }
      }

      // Soft architectural offset shadow beneath walls
      g.fillStyle = 'rgba(17, 17, 17, 0.06)';
      for (let i = 0; i < map.walls.length; i++) {
        const w = map.walls[i];
        g.fillRect(w.x + 3, w.y + 3, w.w, w.h);
      }
      for (let i = 0; i < map.triangles.length; i++) {
        const t = map.triangles[i];
        g.beginPath();
        g.moveTo(t.ax + 3, t.ay + 3);
        g.lineTo(t.bx + 3, t.by + 3);
        g.lineTo(t.cx + 3, t.cy + 3);
        g.closePath();
        g.fill();
      }

      // Crisp light-hatched walls with ink borders
      g.fillStyle = this.hatchPattern ?? '#EAEAE6';
      g.strokeStyle = '#111111';
      g.lineWidth = 1.75;

      for (let i = 0; i < map.walls.length; i++) {
        const w = map.walls[i];
        g.fillRect(w.x, w.y, w.w, w.h);
        g.strokeRect(w.x, w.y, w.w, w.h);
      }

      for (let i = 0; i < map.triangles.length; i++) {
        const t = map.triangles[i];
        g.beginPath();
        g.moveTo(t.ax, t.ay);
        g.lineTo(t.bx, t.by);
        g.lineTo(t.cx, t.cy);
        g.closePath();
        g.fill();
        g.stroke();
      }
    }

    this.mapLayerKey = key;
    return this.mapLayerCanvas;
  }

  private bakeSprite(
    logicalW: number,
    logicalH: number,
    dpr: number,
    drawFn: (g: CanvasRenderingContext2D, cx: number, cy: number) => void,
  ): BallSprite {
    const pad = 2;
    const drawW = logicalW + pad * 2;
    const drawH = logicalH + pad * 2;
    const canvas = makeCanvas(drawW * dpr, drawH * dpr);
    const g = canvas.getContext('2d');
    if (g) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawFn(g, drawW * 0.5, drawH * 0.5);
    }
    return { canvas, halfW: drawW * 0.5, halfH: drawH * 0.5, drawW, drawH };
  }

  private buildBallSprites(dpr: number) {
    // Standard gray sphere (r=11.5)
    this.standardSprite = this.bakeSprite(24, 24, dpr, (g, cx, cy) => {
      g.fillStyle = '#9CA3AF';
      g.beginPath();
      g.arc(cx, cy, 11.5, 0, TWO_PI);
      g.fill();
    });

    // Shard sphere (r=7.5)
    this.shardSprite = this.bakeSprite(16, 16, dpr, (g, cx, cy) => {
      g.fillStyle = '#6B7280';
      g.beginPath();
      g.arc(cx, cy, 7.5, 0, TWO_PI);
      g.fill();
    });

    // Seeker (r=11.5: ink disc + white reticle ring + crimson core)
    this.seekerSprite = this.bakeSprite(24, 24, dpr, (g, cx, cy) => {
      const r = 11.5;
      g.fillStyle = '#111111';
      g.beginPath();
      g.arc(cx, cy, r, 0, TWO_PI);
      g.fill();
      g.strokeStyle = '#FFFFFF';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(cx, cy, r * 0.54, 0, TWO_PI);
      g.stroke();
      g.fillStyle = '#DC2626';
      g.beginPath();
      g.arc(cx, cy, 2.4, 0, TWO_PI);
      g.fill();
    });

    // Weaver (r=12: ink disc + white sine wave)
    this.weaverSprite = this.bakeSprite(26, 26, dpr, (g, cx, cy) => {
      g.fillStyle = '#111111';
      g.beginPath();
      g.arc(cx, cy, 12, 0, TWO_PI);
      g.fill();
      g.strokeStyle = '#FFFFFF';
      g.lineWidth = 1.65;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx - 6, cy);
      g.quadraticCurveTo(cx - 3, cy - 4.5, cx, cy);
      g.quadraticCurveTo(cx + 3, cy + 4.5, cx + 6, cy);
      g.stroke();
    });

    // Bouncer inner disc (paired with ring at r=11.7, lineWidth=1.6 => outer edge = exact 12.5px)
    this.bouncerDiscSprite = this.bakeSprite(24, 24, dpr, (g, cx, cy) => {
      g.fillStyle = '#111111';
      g.beginPath();
      g.arc(cx, cy, 10.2, 0, TWO_PI);
      g.fill();
    });

    // Orbiter base disc (r=11.5)
    this.orbiterDiscSprite = this.bakeSprite(24, 24, dpr, (g, cx, cy) => {
      g.fillStyle = '#111111';
      g.beginPath();
      g.arc(cx, cy, 11.5, 0, TWO_PI);
      g.fill();
    });

    // Mine core disc (exact r=13.5 hitbox match, white center dot)
    this.mineDiscSprite = this.bakeSprite(28, 28, dpr, (g, cx, cy) => {
      g.fillStyle = '#111111';
      g.beginPath();
      g.arc(cx, cy, 13.5, 0, TWO_PI);
      g.fill();
      g.fillStyle = '#FFFFFF';
      g.beginPath();
      g.arc(cx, cy, 2.9, 0, TWO_PI);
      g.fill();
    });

    // Charger / Lunger idle (r=12)
    this.chargerIdleSprite = this.bakeSprite(26, 26, dpr, (g, cx, cy) => {
      const r = 12;
      g.fillStyle = '#111111';
      g.beginPath();
      g.moveTo(cx, cy - r);
      g.lineTo(cx + r, cy);
      g.lineTo(cx, cy + r);
      g.lineTo(cx - r, cy);
      g.closePath();
      g.fill();
      g.strokeStyle = '#FFFFFF';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(cx, cy, 4.2, 0, TWO_PI);
      g.stroke();
      g.fillStyle = '#DC2626';
      g.beginPath();
      g.arc(cx, cy, 1.8, 0, TWO_PI);
      g.fill();
    });

    // Charger / Lunger locked (r=12)
    this.chargerLockSprite = this.bakeSprite(26, 26, dpr, (g, cx, cy) => {
      const r = 12;
      g.fillStyle = '#DC2626';
      g.beginPath();
      g.moveTo(cx, cy - r);
      g.lineTo(cx + r, cy);
      g.lineTo(cx, cy + r);
      g.lineTo(cx - r, cy);
      g.closePath();
      g.fill();
      g.strokeStyle = '#FFFFFF';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(cx, cy, 4.2, 0, TWO_PI);
      g.stroke();
      g.fillStyle = '#FFFFFF';
      g.beginPath();
      g.arc(cx, cy, 1.8, 0, TWO_PI);
      g.fill();
    });

    // Solid black player dot (r=10.5)
    this.playerSolidSprite = this.bakeSprite(22, 22, dpr, (g, cx, cy) => {
      g.fillStyle = '#111111';
      g.beginPath();
      g.arc(cx, cy, 10.5, 0, TWO_PI);
      g.fill();
    });
  }

  private bakeRadialDisc(size: number, stops: [number, string][]): HTMLCanvasElement {
    const c = makeCanvas(size, size);
    const g = c.getContext('2d');
    if (g) {
      const half = size * 0.5;
      const rad = g.createRadialGradient(half, half, half * 0.04, half, half, half);
      for (let i = 0; i < stops.length; i++) {
        rad.addColorStop(stops[i][0], stops[i][1]);
      }
      g.fillStyle = rad;
      g.fillRect(0, 0, size, size);
    }
    return c;
  }

  private buildGlowSprites() {
    this.dustLightCanvas = this.bakeRadialDisc(96, [
      [0, 'rgba(254, 215, 170, 0.48)'],
      [1, 'rgba(217, 119, 6, 0)'],
    ]);
    this.dustMidCanvas = this.bakeRadialDisc(96, [
      [0, 'rgba(180, 83, 9, 0.56)'],
      [1, 'rgba(120, 53, 15, 0)'],
    ]);
    this.dustDarkCanvas = this.bakeRadialDisc(96, [
      [0, 'rgba(67, 20, 7, 0.62)'],
      [1, 'rgba(20, 9, 4, 0)'],
    ]);
    this.steamCanvas = this.bakeRadialDisc(96, [
      [0, 'rgba(255, 251, 235, 0.54)'],
      [1, 'rgba(255, 251, 235, 0)'],
    ]);
    this.lanternGlowCanvas = this.bakeRadialDisc(68, [
      [0, 'rgba(253, 224, 71, 0.8)'],
      [0.35, 'rgba(239, 68, 68, 0.45)'],
      [1, 'rgba(239, 68, 68, 0)'],
    ]);
    // Replaces expensive shadowBlur = 18 on Titan glowing eyes
    this.eyeGlowCanvas = this.bakeRadialDisc(64, [
      [0, 'rgba(254, 243, 199, 0.95)'],
      [0.32, 'rgba(249, 115, 22, 0.62)'],
      [0.7, 'rgba(249, 115, 22, 0.16)'],
      [1, 'rgba(249, 115, 22, 0)'],
    ]);
    // Large soft white optical bloom for impact cores and aftermath lighting
    this.whiteBloomCanvas = this.bakeRadialDisc(192, [
      [0, 'rgba(255, 255, 255, 0.95)'],
      [0.18, 'rgba(255, 255, 255, 0.62)'],
      [0.45, 'rgba(255, 255, 255, 0.18)'],
      [0.75, 'rgba(255, 255, 255, 0.04)'],
      [1, 'rgba(255, 255, 255, 0)'],
    ]);
    // Soft circular bokeh mote for aftermath particles
    this.softMoteCanvas = this.bakeRadialDisc(32, [
      [0, 'rgba(255, 255, 255, 0.95)'],
      [0.42, 'rgba(255, 255, 255, 0.55)'],
      [0.78, 'rgba(255, 255, 255, 0.12)'],
      [1, 'rgba(255, 255, 255, 0)'],
    ]);
  }

  private createHatchPattern(hostCtx: CanvasRenderingContext2D): CanvasPattern | null {
    const tile = makeCanvas(10, 10);
    const tctx = tile.getContext('2d');
    if (!tctx) return null;
    tctx.fillStyle = '#EAEAE6';
    tctx.fillRect(0, 0, 10, 10);
    tctx.strokeStyle = '#D4D4CE';
    tctx.lineWidth = 1.25;
    tctx.beginPath();
    tctx.moveTo(-2, 8);
    tctx.lineTo(8, -2);
    tctx.moveTo(2, 12);
    tctx.lineTo(12, 2);
    tctx.stroke();
    return hostCtx.createPattern(tile, 'repeat');
  }

  private createFilmGrainPattern(hostCtx: CanvasRenderingContext2D): CanvasPattern | null {
    const c = makeCanvas(128, 128);
    const g = c.getContext('2d');
    if (!g) return null;
    const rng = createSeededRng(0x41c64e6d);
    for (let i = 0; i < 1900; i++) {
      const x = (rng() * 128) | 0;
      const y = (rng() * 128) | 0;
      g.fillStyle = rng() > 0.45 ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.34)';
      g.fillRect(x, y, 1, 1);
    }
    return hostCtx.createPattern(c, 'repeat');
  }

  private createHalftonePattern(hostCtx: CanvasRenderingContext2D): CanvasPattern | null {
    const tile = makeCanvas(12, 12);
    const g = tile.getContext('2d');
    if (!g) return null;
    g.fillStyle = 'rgba(255, 255, 255, 0.24)';
    g.beginPath();
    g.arc(3, 3, 1.55, 0, TWO_PI);
    g.arc(9, 9, 1.55, 0, TWO_PI);
    g.fill();
    return hostCtx.createPattern(tile, 'repeat');
  }

  private createFallbackNebulaCanvas(): HTMLCanvasElement | null {
    const c = makeCanvas(ARENA_WIDTH, ARENA_HEIGHT);
    const g = c.getContext('2d', { alpha: false });
    if (!g) return null;
    const rng = createSeededRng(0x7f4a7c15);

    // Deep velvet cosmic sky
    const base = g.createLinearGradient(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    base.addColorStop(0, '#020410');
    base.addColorStop(0.5, '#07051A');
    base.addColorStop(1, '#030816');
    g.fillStyle = base;
    g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Sweeping diagonal Milky Way galactic band with warm golden core bulge
    g.save();
    g.translate(ARENA_WIDTH * 0.5, ARENA_HEIGHT * 0.5);
    g.rotate(-0.42);
    const band = g.createLinearGradient(0, -195, 0, 195);
    band.addColorStop(0, 'rgba(15, 23, 42, 0)');
    band.addColorStop(0.28, 'rgba(56, 189, 248, 0.14)');
    band.addColorStop(0.45, 'rgba(192, 132, 252, 0.24)');
    band.addColorStop(0.54, 'rgba(253, 224, 71, 0.16)');
    band.addColorStop(0.72, 'rgba(244, 63, 94, 0.14)');
    band.addColorStop(1, 'rgba(15, 23, 42, 0)');
    g.fillStyle = band;
    g.fillRect(-540, -195, 1080, 390);
    g.restore();

    // Rich layered emission nebula clouds
    const glows: [number, number, number, string][] = [
      [130, 140, 290, 'rgba(14, 165, 233, 0.30)'],
      [380, 300, 260, 'rgba(236, 72, 153, 0.28)'],
      [560, 410, 280, 'rgba(251, 191, 36, 0.24)'],
      [250, 470, 290, 'rgba(139, 92, 246, 0.28)'],
      [630, 140, 250, 'rgba(20, 184, 166, 0.24)'],
      [420, 260, 140, 'rgba(255, 247, 237, 0.12)'],
    ];
    for (let i = 0; i < glows.length; i++) {
      const [cx, cy, r, col] = glows[i];
      const rad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      rad.addColorStop(0, col);
      rad.addColorStop(1, 'rgba(4, 6, 20, 0)');
      g.fillStyle = rad;
      g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    }

    // Subtle dark dust lane carving depth across the galactic core
    g.save();
    g.translate(ARENA_WIDTH * 0.5, ARENA_HEIGHT * 0.5);
    g.rotate(-0.42);
    for (let i = 0; i < 18; i++) {
      const dx = -420 + rng() * 840;
      const dy = (rng() - 0.5) * 65;
      const r = 28 + rng() * 52;
      const d = g.createRadialGradient(dx, dy, 0, dx, dy, r);
      d.addColorStop(0, 'rgba(3, 3, 12, 0.42)');
      d.addColorStop(1, 'rgba(3, 3, 12, 0)');
      g.fillStyle = d;
      g.beginPath();
      g.arc(dx, dy, r, 0, TWO_PI);
      g.fill();
    }
    g.restore();

    // Dense deep-field star dust & crisp 4-point diffraction hero stars
    for (let i = 0; i < 240; i++) {
      const x = rng() * ARENA_WIDTH;
      const y = rng() * ARENA_HEIGHT;
      const s = rng() < 0.88 ? 0.8 + rng() * 0.8 : 1.5 + rng() * 1.1;
      g.fillStyle =
        i % 7 === 0
          ? 'rgba(186, 230, 253, 0.78)'
          : i % 9 === 0
            ? 'rgba(254, 240, 138, 0.72)'
            : `rgba(255, 255, 255, ${(0.25 + rng() * 0.65).toFixed(2)})`;
      g.fillRect(x, y, s, s);
    }
    for (let i = 0; i < 8; i++) {
      const hx = 60 + rng() * (ARENA_WIDTH - 120);
      const hy = 50 + rng() * (ARENA_HEIGHT - 100);
      const len = 8 + rng() * 10;
      g.strokeStyle = 'rgba(255,255,255,0.68)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(hx - len, hy);
      g.lineTo(hx + len, hy);
      g.moveTo(hx, hy - len);
      g.lineTo(hx, hy + len);
      g.stroke();
      g.fillStyle = '#FFFFFF';
      g.beginPath();
      g.arc(hx, hy, 1.8, 0, TWO_PI);
      g.fill();
    }
    return c;
  }
}
