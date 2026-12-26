import {
  AKATSUKI_PALETTE,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  ARRAKIS_PALETTE,
  BLOOD_MOON_PALETTE,
  clamp,
  DASH_DEATH_LINE,
  DASH_DEATH_TETHER,
  DASH_EMPTY,
  DASH_GRACE,
  DEATH_BEAT_BLACK,
  DEATH_BEAT_CRIMSON,
  DEATH_BEAT_HITSTOP,
  DEATH_BEAT_NEGATIVE,
  DEATH_BEAT_WHITE,
  DEATH_CONTINUE_REVEAL,
  DEATH_FRAME_LABELS,
  DEATH_FRAMES,
  DeathFrame,
  DEATH_PALETTES,
  DEATH_STYLE_LABELS,
  DEATH_STYLES,
  DeathPalette,
  DeathStyle,
  FONT_DEATH_KEY_ECHO,
  FONT_DEATH_META,
  FONT_DEATH_SCORE,
  FONT_DEATH_TAG,
  FONT_DEATH_TITLE,
  FONT_SCORE,
  KI_PALETTE,
  ORB_DEATH_ANIMS,
  ORB_DEATH_LABELS,
  OrbDeathAnim,
  PLAYER_RADIUS,
  SHRINE_PALETTE,
  TITAN_PALETTE,
  TWO_PI,
} from './constants';
import { ARCHETYPE_META } from './difficulty';
import { createSeededRng } from './maps';
import { SpriteCache } from './sprites';
import { Ball, BallArchetype } from './types';

interface DeathShard {
  angle: number;
  speed: number;
  drag: number;
  size: number;
  aspect: number;
  rot: number;
  rotSpeed: number;
  color: string;
  kind: 'tri' | 'sliver' | 'diamond';
}

interface DeathSpeedLine {
  angle: number;
  innerR: number;
  length: number;
  halfWidth: number;
  tone: 'white' | 'primary' | 'secondary';
}

interface AmbientStar {
  x: number;
  y: number;
  size: number;
  phase: number;
  speed: number;
  color: string;
}

interface DeathCrackPoint {
  x: number;
  y: number;
}

interface DeathCrack {
  points: DeathCrackPoint[];
  branches: DeathCrackPoint[][];
  width: number;
  accent: boolean;
}

interface DeathEmber {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  tone: number;
}

interface DeathSpiralParticle {
  baseAngle: number;
  baseRadius: number;
  arm: number;
  size: number;
  speed: number;
  color: string;
  phase: number;
}

interface DeathMeteor {
  x: number;
  y: number;
  speed: number;
  len: number;
  width: number;
  delay: number;
  period: number;
  color: string;
}

interface DeathPrismSlice {
  offset: number;
  height: number;
  shift: number;
  color: string;
}

interface DeathGlassPane {
  cx: number;
  cy: number;
  verts: { x: number; y: number }[];
  vx: number;
  vy: number;
  rotSpeed: number;
  delay: number;
}

interface DeathBoltSeg {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  width: number;
  depth: number;
}

interface DeathDustPlume {
  dx: number;
  dy: number;
  vx: number;
  vy: number;
  baseR: number;
  growR: number;
  tone: 'light' | 'mid' | 'dark';
  delay: number;
  phase: number;
}

interface DeathSandClod {
  angle: number;
  speed: number;
  size: number;
  rot: number;
  rotSpeed: number;
  gravity: number;
  isSpice: boolean;
  isBlueSpice: boolean;
}

interface DeathPetal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  rotSpeed: number;
  phase: number;
  tone: number;
}

interface DeathAccretionStreak {
  angle: number;
  rStart: number;
  len: number;
  speed: number;
  width: number;
  phase: number;
  upper: boolean;
}

interface DeathCrow {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  flapSpeed: number;
  phase: number;
  isFeather: boolean;
}

interface DeathShrineSlash {
  x: number;
  y: number;
  angle: number;
  len: number;
  width: number;
  delay: number;
  period: number;
}

interface DeathSparkRibbon {
  angle: number;
  speed: number;
  drag: number;
  curl: number;
  tailLen: number;
  width: number;
  delay: number;
  tone: number;
}

interface DeathTwinkle {
  x: number;
  y: number;
  size: number;
  delay: number;
  period: number;
  rot: number;
  gold: boolean;
}

interface OrbDeathPiece {
  angle: number;
  speed: number;
  drag: number;
  size: number;
  aspect: number;
  rot: number;
  rotSpeed: number;
  delay: number;
  gx: number;
  gy: number;
  swirl: number;
  tone: number;
  verts: { x: number; y: number }[];
}

export interface DeathRenderContext {
  t: number;
  ix: number;
  iy: number;
  px: number;
  py: number;
  slashAngle: number;
  killerOriginX: number;
  killerOriginY: number;
  killerBall: Ball | null;
  deathCause: 'ball' | 'orb' | 'zone' | 'key' | null;
  killedBy: BallArchetype | null;
  deathPressedKey: string | null;
  keyPromptChar: string;
  zoneActive: boolean;
  zoneX: number;
  zoneY: number;
  zoneRadius: number;
  deathMomentActive: boolean;
  isPreviewingDeath: boolean;
  isNewBest: boolean;
  elapsed: number;
  scoreText: string;
  grazes: number;
  zonesEnabled: boolean;
  zonesHit: number;
  keysEnabled: boolean;
  keysHit: number;
  activeMapName: string | null;
  cosmicTime: number;
  reducedMotion: boolean;
  renderKillerBall: (ctx: CanvasRenderingContext2D, b: Ball) => void;
  renderPlayer: (ctx: CanvasRenderingContext2D) => void;
}

function makeOffscreen(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Self-contained 14-finale procedural death renderer.
 * Caches static scene backdrop layers & gradients once per death event
 * and eliminates all shadowBlur calls for silky 60+ FPS even during intense finales.
 */
export class DeathRenderer {
  private sprites: SpriteCache;
  private style: DeathStyle = 'supernova_rift';
  private orbAnim: OrbDeathAnim = 'bisect_slice';
  private frame: DeathFrame = 'manga_focus';
  private palette: DeathPalette = DEATH_PALETTES[0];
  private styleBag: DeathStyle[] = [];
  private orbAnimBag: OrbDeathAnim[] = [];
  private frameBag: DeathFrame[] = [];
  private paletteBag: DeathPalette[] = [];
  private lastStyle: DeathStyle | null = null;
  private lastOrbAnim: OrbDeathAnim | null = null;
  private lastFrame: DeathFrame | null = null;
  private lastPaletteId: string | null = null;
  private ambientStars: AmbientStar[] = [];

  private shards: DeathShard[] = [];
  private speedLines: DeathSpeedLine[] = [];
  private cracks: DeathCrack[] = [];
  private embers: DeathEmber[] = [];
  private spiral: DeathSpiralParticle[] = [];
  private meteors: DeathMeteor[] = [];
  private prismSlices: DeathPrismSlice[] = [];
  private glassPanes: DeathGlassPane[] = [];
  private boltSegs: DeathBoltSeg[] = [];
  private dustPlumes: DeathDustPlume[] = [];
  private sandClods: DeathSandClod[] = [];
  private petals: DeathPetal[] = [];
  private accretionStreaks: DeathAccretionStreak[] = [];
  private crows: DeathCrow[] = [];
  private shrineSlashes: DeathShrineSlash[] = [];
  private sparkRibbons: DeathSparkRibbon[] = [];
  private twinkles: DeathTwinkle[] = [];
  private orbPieces: OrbDeathPiece[] = [];

  // Cached static layer canvas per death finale (rebuilt ONLY once in build())
  private staticBackdrop: HTMLCanvasElement | null = null;
  private pixelCanvas: HTMLCanvasElement | null = null;
  private orbFxCanvas: HTMLCanvasElement | null = null;
  private orbPixCanvas: HTMLCanvasElement | null = null;
  private cachedStyleKey = '';
  // Cached reusable gradients tied to active palette / impact position
  private vignetteActiveGrad: CanvasGradient | null = null;
  private vignetteIdleGrad: CanvasGradient | null = null;
  private ruleGrad: CanvasGradient | null = null;
  private flareGrad: CanvasGradient | null = null;
  private cachedGradKey = '';

  constructor(sprites: SpriteCache) {
    this.sprites = sprites;
    this.ambientStars = this.createAmbientStars();
    if (typeof document !== 'undefined') {
      this.staticBackdrop = makeOffscreen(ARENA_WIDTH, ARENA_HEIGHT);
      this.pixelCanvas = makeOffscreen(ARENA_WIDTH, ARENA_HEIGHT);
      this.orbFxCanvas = makeOffscreen(300, 300);
      this.orbPixCanvas = makeOffscreen(300, 300);
    }
  }

  public getPalette(): DeathPalette {
    return this.palette;
  }

  public getStyle(): DeathStyle {
    return this.style;
  }

  public getOrbAnim(): OrbDeathAnim {
    return this.orbAnim;
  }

  private createAmbientStars(): AmbientStar[] {
    const rng = createSeededRng(0x9e3779b9);
    const palette = ['#FFFFFF', '#E0F2FE', '#FDE68A', '#FBCFE8', '#C4B5FD'];
    const out: AmbientStar[] = [];
    for (let i = 0; i < 96; i++) {
      out.push({
        x: rng() * ARENA_WIDTH,
        y: rng() * ARENA_HEIGHT,
        size: i < 14 ? 1.8 + rng() * 1.4 : 0.8 + rng() * 1.4,
        phase: rng() * TWO_PI,
        speed: 0.7 + rng() * 2.1,
        color: palette[(rng() * palette.length) | 0],
      });
    }
    return out;
  }

  private pickNextStyle(): DeathStyle {
    if (this.styleBag.length === 0) {
      this.styleBag = [...DEATH_STYLES];
      for (let i = this.styleBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = this.styleBag[i];
        this.styleBag[i] = this.styleBag[j];
        this.styleBag[j] = tmp;
      }
      if (this.lastStyle && this.styleBag[0] === this.lastStyle) {
        const swapIdx = 1 + Math.floor(Math.random() * (this.styleBag.length - 1));
        const tmp = this.styleBag[0];
        this.styleBag[0] = this.styleBag[swapIdx];
        this.styleBag[swapIdx] = tmp;
      }
    }
    const chosen = this.styleBag.shift()!;
    this.lastStyle = chosen;
    return chosen;
  }

  private pickNextOrbAnim(): OrbDeathAnim {
    if (this.orbAnimBag.length === 0) {
      this.orbAnimBag = [...ORB_DEATH_ANIMS];
      for (let i = this.orbAnimBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = this.orbAnimBag[i];
        this.orbAnimBag[i] = this.orbAnimBag[j];
        this.orbAnimBag[j] = tmp;
      }
      if (this.lastOrbAnim && this.orbAnimBag[0] === this.lastOrbAnim) {
        const swapIdx = 1 + Math.floor(Math.random() * (this.orbAnimBag.length - 1));
        const tmp = this.orbAnimBag[0];
        this.orbAnimBag[0] = this.orbAnimBag[swapIdx];
        this.orbAnimBag[swapIdx] = tmp;
      }
    }
    const chosen = this.orbAnimBag.shift()!;
    this.lastOrbAnim = chosen;
    return chosen;
  }

  private pickNextPalette(): DeathPalette {
    if (this.paletteBag.length === 0) {
      this.paletteBag = [...DEATH_PALETTES];
      for (let i = this.paletteBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = this.paletteBag[i];
        this.paletteBag[i] = this.paletteBag[j];
        this.paletteBag[j] = tmp;
      }
      if (this.lastPaletteId && this.paletteBag[0].id === this.lastPaletteId) {
        const swapIdx = 1 + Math.floor(Math.random() * (this.paletteBag.length - 1));
        const tmp = this.paletteBag[0];
        this.paletteBag[0] = this.paletteBag[swapIdx];
        this.paletteBag[swapIdx] = tmp;
      }
    }
    const chosen = this.paletteBag.shift()!;
    this.lastPaletteId = chosen.id;
    return chosen;
  }

  private pickNextFrame(): DeathFrame {
    if (this.frameBag.length === 0) {
      this.frameBag = [...DEATH_FRAMES];
      for (let i = this.frameBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = this.frameBag[i];
        this.frameBag[i] = this.frameBag[j];
        this.frameBag[j] = tmp;
      }
      if (this.lastFrame && this.frameBag[0] === this.lastFrame) {
        const swapIdx = 1 + Math.floor(Math.random() * (this.frameBag.length - 1));
        const tmp = this.frameBag[0];
        this.frameBag[0] = this.frameBag[swapIdx];
        this.frameBag[swapIdx] = tmp;
      }
    }
    const chosen = this.frameBag.shift()!;
    this.lastFrame = chosen;
    return chosen;
  }

  public getFrame(): DeathFrame {
    return this.frame;
  }

  public build(
    ix: number,
    iy: number,
    slashAng: number,
    elapsed: number,
    overrideStyle?: DeathStyle,
    overrideOrbAnim?: OrbDeathAnim,
    overrideFrame?: DeathFrame,
  ): void {
    this.style = overrideStyle ?? this.pickNextStyle();
    this.orbAnim = overrideOrbAnim ?? this.pickNextOrbAnim();
    this.frame = overrideFrame ?? this.pickNextFrame();
    this.palette =
      this.style === 'shai_hulud'
        ? ARRAKIS_PALETTE
        : this.style === 'crimson_moon'
          ? BLOOD_MOON_PALETTE
          : this.style === 'crimson_pole'
            ? AKATSUKI_PALETTE
            : this.style === 'domain_shrine'
              ? SHRINE_PALETTE
              : this.style === 'titan_wall'
                ? TITAN_PALETTE
                : this.style === 'spirit_beam'
                  ? KI_PALETTE
                  : this.pickNextPalette();

    const seed = ((Date.now() ^ (Math.round(elapsed * 1000) * 2654435761)) >>> 0) || 1;
    const rng = createSeededRng(seed);
    const pal = this.palette;

    // 1. Debris shards tinted by chosen palette
    const shards: DeathShard[] = [];
    for (let i = 0; i < 68; i++) {
      const aligned = i < 24;
      const baseAngle = aligned
        ? slashAng + (i % 2 === 0 ? 0 : Math.PI) + (rng() - 0.5) * 0.52
        : rng() * TWO_PI;
      const speed = aligned ? 240 + rng() * 520 : 100 + rng() * 440;
      const cRoll = rng();
      const color =
        cRoll < 0.3
          ? pal.primary
          : cRoll < 0.58
            ? pal.secondary
            : cRoll < 0.8
              ? pal.gold
              : '#FFFFFF';
      const kRoll = rng();
      const kind: DeathShard['kind'] =
        kRoll < 0.44 ? 'sliver' : kRoll < 0.76 ? 'tri' : 'diamond';
      shards.push({
        angle: baseAngle,
        speed,
        drag: 2.0 + rng() * 2.0,
        size: kind === 'sliver' ? 10 + rng() * 20 : 5 + rng() * 12,
        aspect: kind === 'sliver' ? 0.13 + rng() * 0.14 : 0.42 + rng() * 0.35,
        rot: baseAngle + (rng() - 0.5) * 0.85,
        rotSpeed: (rng() - 0.5) * 14,
        color,
        kind,
      });
    }
    this.shards = shards;

    // 2. Radial speed lines
    const speedLines: DeathSpeedLine[] = [];
    for (let i = 0; i < 96; i++) {
      const angle = (i / 96) * TWO_PI + (rng() - 0.5) * 0.06;
      const tRoll = rng();
      const tone: DeathSpeedLine['tone'] =
        tRoll < 0.28 ? 'primary' : tRoll < 0.58 ? 'secondary' : 'white';
      speedLines.push({
        angle,
        innerR: 34 + rng() * 165,
        length: 240 + rng() * 520,
        halfWidth: 0.8 + rng() * 4.4,
        tone,
      });
    }
    this.speedLines = speedLines;

    // 3. Jagged branching fracture cracks
    const cracks: DeathCrack[] = [];
    for (let i = 0; i < 12; i++) {
      const baseAngle =
        i < 2
          ? slashAng + i * Math.PI + (rng() - 0.5) * 0.1
          : (i / 12) * TWO_PI + (rng() - 0.5) * 0.32;
      const pts: DeathCrackPoint[] = [{ x: ix, y: iy }];
      const branches: DeathCrackPoint[][] = [];
      let cx = ix;
      let cy = iy;
      let curAng = baseAngle;
      const steps = 6 + ((rng() * 5) | 0);
      for (let s = 0; s < steps; s++) {
        const segLen = 36 + rng() * 94;
        curAng += (rng() - 0.5) * 0.42;
        cx += Math.cos(curAng) * segLen;
        cy += Math.sin(curAng) * segLen;
        pts.push({ x: cx, y: cy });

        if (s >= 1 && s <= steps - 2 && rng() < 0.6) {
          const bPts: DeathCrackPoint[] = [{ x: cx, y: cy }];
          let bx = cx;
          let by = cy;
          let bAng = curAng + (rng() < 0.5 ? -1 : 1) * (0.45 + rng() * 0.45);
          const bSteps = 2 + ((rng() * 2) | 0);
          for (let bs = 0; bs < bSteps; bs++) {
            const bLen = 22 + rng() * 54;
            bAng += (rng() - 0.5) * 0.36;
            bx += Math.cos(bAng) * bLen;
            by += Math.sin(bAng) * bLen;
            bPts.push({ x: bx, y: by });
          }
          branches.push(bPts);
        }
      }
      cracks.push({
        points: pts,
        branches,
        width: i < 2 ? 2.4 : 1.05 + rng() * 1.4,
        accent: i < 2 || rng() < 0.32,
      });
    }
    this.cracks = cracks;

    // 4. Drifting embers
    const embers: DeathEmber[] = [];
    for (let i = 0; i < 36; i++) {
      embers.push({
        x: rng() * ARENA_WIDTH,
        y: rng() * ARENA_HEIGHT,
        vx: (rng() - 0.45) * 20,
        vy: -7 - rng() * 20,
        size: 1.5 + rng() * 3.0,
        phase: rng() * TWO_PI,
        tone: (rng() * 4) | 0,
      });
    }
    this.embers = embers;

    // 5. Spiral galaxy particles
    const spiralColors = [pal.primary, pal.secondary, pal.accent, pal.gold, '#FFFFFF'];
    const spiral: DeathSpiralParticle[] = [];
    for (let i = 0; i < 116; i++) {
      const arm = i % 3;
      const baseRadius = 18 + Math.pow(rng(), 0.72) * 320;
      const twist = baseRadius * 0.0145;
      spiral.push({
        baseAngle: (arm * TWO_PI) / 3 + twist + (rng() - 0.5) * 0.48,
        baseRadius,
        arm,
        size: 1.2 + rng() * 3.2,
        speed: 0.25 + (1 - baseRadius / 360) * 0.75,
        color: spiralColors[(rng() * spiralColors.length) | 0],
        phase: rng() * TWO_PI,
      });
    }
    this.spiral = spiral;

    // 6. Meteors
    const meteors: DeathMeteor[] = [];
    for (let i = 0; i < 18; i++) {
      meteors.push({
        x: -60 + rng() * (ARENA_WIDTH + 180),
        y: -40 + rng() * (ARENA_HEIGHT * 0.72),
        speed: 210 + rng() * 280,
        len: 46 + rng() * 98,
        width: 1.2 + rng() * 2.2,
        delay: rng() * 2.2,
        period: 1.9 + rng() * 2.4,
        color: spiralColors[(rng() * spiralColors.length) | 0],
      });
    }
    this.meteors = meteors;

    // 7. Prism refraction slices
    const slices: DeathPrismSlice[] = [];
    const bandCount = 5;
    let cursorY = 0;
    for (let i = 0; i < bandCount; i++) {
      const h = i === bandCount - 1 ? ARENA_HEIGHT - cursorY : 95 + rng() * 55;
      slices.push({
        offset: cursorY,
        height: h,
        shift: (i % 2 === 0 ? 1 : -1) * (18 + rng() * 34),
        color: spiralColors[i % spiralColors.length],
      });
      cursorY += h;
    }
    this.prismSlices = slices;

    // 8. Paper-glass shatter panes
    const panes: DeathGlassPane[] = [];
    const cols = 6;
    const rows = 5;
    const cellW = ARENA_WIDTH / cols;
    const cellH = ARENA_HEIGHT / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x0 = c * cellW;
        const y0 = r * cellH;
        const x1 = x0 + cellW;
        const y1 = y0 + cellH;
        const mx = x0 + cellW * (0.28 + rng() * 0.44);
        const my = y0 + cellH * (0.28 + rng() * 0.44);
        const tris = [
          [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: mx, y: my }],
          [{ x: x1, y: y0 }, { x: x1, y: y1 }, { x: mx, y: my }],
          [{ x: x1, y: y1 }, { x: x0, y: y1 }, { x: mx, y: my }],
          [{ x: x0, y: y1 }, { x: x0, y: y0 }, { x: mx, y: my }],
        ];
        for (let k = 0; k < tris.length; k++) {
          const verts = tris[k];
          const cx = (verts[0].x + verts[1].x + verts[2].x) / 3;
          const cy = (verts[0].y + verts[1].y + verts[2].y) / 3;
          const dx = cx - ix;
          const dy = cy - iy;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          panes.push({
            cx,
            cy,
            verts,
            vx: (dx / dist) * (80 + rng() * 190) + (rng() - 0.5) * 70,
            vy: (dy / dist) * (60 + rng() * 160) + 120 + rng() * 150,
            rotSpeed: (rng() - 0.5) * 4.8,
            delay: (dist / 620) * 0.24 + rng() * 0.06,
          });
        }
      }
    }
    this.glassPanes = panes;

    // 9. Multi-forked lightning bolt tree
    const boltSegs: DeathBoltSeg[] = [];
    const buildBranch = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      steps: number,
      jitter: number,
      width: number,
      depth: number,
    ) => {
      let px = x0;
      let py = y0;
      for (let s = 1; s <= steps; s++) {
        const f = s / steps;
        const nx = s === steps ? x1 : x0 + (x1 - x0) * f + (rng() - 0.5) * jitter;
        const ny = s === steps ? y1 : y0 + (y1 - y0) * f + (rng() - 0.5) * (jitter * 0.25);
        boltSegs.push({ x0: px, y0: py, x1: nx, y1: ny, width, depth });
        if (depth < 2 && s > 0 && s < steps && rng() < (depth === 0 ? 0.55 : 0.35)) {
          const bDir = rng() < 0.5 ? -1 : 1;
          const bLen = (depth === 0 ? 110 : 52) + rng() * (depth === 0 ? 140 : 60);
          const bAng = Math.PI * 0.5 + bDir * (0.35 + rng() * 0.55);
          buildBranch(
            nx,
            ny,
            nx + Math.cos(bAng) * bLen,
            ny + Math.sin(bAng) * bLen,
            depth === 0 ? 5 : 3,
            depth === 0 ? 34 : 18,
            width * 0.48,
            depth + 1,
          );
        }
        px = nx;
        py = ny;
      }
    };
    const skyStartX = clamp(ix + (rng() - 0.5) * 190, 80, ARENA_WIDTH - 80);
    buildBranch(skyStartX, -12, ix, iy, 13, 62, 6.2, 0);
    this.boltSegs = boltSegs;

    // 10. Sand breach plumes & flying debris / spice
    const plumes: DeathDustPlume[] = [];
    for (let i = 0; i < 34; i++) {
      const spreadX = (rng() - 0.5) * 280;
      const toneRoll = rng();
      plumes.push({
        dx: spreadX,
        dy: -16 + rng() * 58,
        vx: spreadX * (0.35 + rng() * 0.55) + (rng() - 0.5) * 35,
        vy: -14 - rng() * 48,
        baseR: 26 + rng() * 44,
        growR: 34 + rng() * 62,
        tone: toneRoll < 0.34 ? 'light' : toneRoll < 0.72 ? 'mid' : 'dark',
        delay: rng() * 0.25,
        phase: rng() * TWO_PI,
      });
    }
    this.dustPlumes = plumes;

    const clods: DeathSandClod[] = [];
    for (let i = 0; i < 82; i++) {
      const isSpice = i >= 44;
      clods.push({
        angle: -Math.PI * 0.1 - rng() * Math.PI * 0.8 + (rng() - 0.5) * 0.18,
        speed: isSpice ? 70 + rng() * 280 : 140 + rng() * 420,
        size: isSpice ? 1.5 + rng() * 3.1 : 2.5 + rng() * 6.5,
        rot: rng() * TWO_PI,
        rotSpeed: (rng() - 0.5) * 10,
        gravity: isSpice ? 26 + rng() * 38 : 260 + rng() * 240,
        isSpice,
        isBlueSpice: isSpice && rng() < 0.28,
      });
    }
    this.sandClods = clods;

    // 11. Drifting petals
    const petals: DeathPetal[] = [];
    for (let i = 0; i < 42; i++) {
      petals.push({
        x: rng() * ARENA_WIDTH,
        y: rng() * ARENA_HEIGHT,
        vx: -28 - rng() * 44,
        vy: 14 + rng() * 28,
        size: 3.5 + rng() * 5.2,
        rot: rng() * TWO_PI,
        rotSpeed: (rng() - 0.5) * 2.8,
        phase: rng() * TWO_PI,
        tone: (rng() * 3) | 0,
      });
    }
    this.petals = petals;

    // 12. Relativistic accretion streaks
    const streaks: DeathAccretionStreak[] = [];
    for (let i = 0; i < 48; i++) {
      streaks.push({
        angle: rng() * TWO_PI,
        rStart: 78 + rng() * 260,
        len: 0.22 + rng() * 0.45,
        speed: 0.45 + rng() * 0.95,
        width: 1.0 + rng() * 2.4,
        phase: rng() * TWO_PI,
        upper: i % 2 === 0,
      });
    }
    this.accretionStreaks = streaks;

    // 13. Crows & feathers
    const crows: DeathCrow[] = [];
    for (let i = 0; i < 42; i++) {
      const isFeather = i >= 18;
      const ang = (rng() - 0.5) * TWO_PI;
      const speed = isFeather ? 32 + rng() * 90 : 95 + rng() * 195;
      crows.push({
        x: ARENA_WIDTH * 0.5 + (rng() - 0.5) * 90,
        y: 240 + (rng() - 0.5) * 70,
        vx: Math.cos(ang) * speed + (rng() - 0.5) * 40,
        vy: Math.sin(ang) * speed * 0.65 - (isFeather ? 8 : 34),
        size: isFeather ? 4 + rng() * 4.5 : 10 + rng() * 13,
        flapSpeed: isFeather ? 1.8 + rng() * 2.4 : 7.5 + rng() * 5,
        phase: rng() * TWO_PI,
        isFeather,
      });
    }
    this.crows = crows;

    // 14. Shrine cleave slashes
    const sSlashes: DeathShrineSlash[] = [];
    for (let i = 0; i < 20; i++) {
      sSlashes.push({
        x: 60 + rng() * (ARENA_WIDTH - 120),
        y: 45 + rng() * (ARENA_HEIGHT - 130),
        angle: -0.9 + rng() * 1.8,
        len: 140 + rng() * 340,
        width: 2.2 + rng() * 4.2,
        delay: rng() * 1.8,
        period: 0.75 + rng() * 1.1,
      });
    }
    this.shrineSlashes = sSlashes;

    // 15. Curved luminous spark ribbons bursting from impact
    const ribbons: DeathSparkRibbon[] = [];
    for (let i = 0; i < 30; i++) {
      const biasAlongSlash = i < 12;
      const angle = biasAlongSlash
        ? slashAng + (i % 2 === 0 ? 0 : Math.PI) + (rng() - 0.5) * 0.72
        : rng() * TWO_PI;
      ribbons.push({
        angle,
        speed: biasAlongSlash ? 420 + rng() * 520 : 220 + rng() * 480,
        drag: 3.1 + rng() * 2.2,
        curl: (rng() - 0.5) * 1.15,
        tailLen: 0.08 + rng() * 0.14,
        width: 1.3 + rng() * 2.2,
        delay: rng() * 0.08,
        tone: (rng() * 4) | 0,
      });
    }
    this.sparkRibbons = ribbons;

    // 16. Staggered 4-point crystal glint twinkles
    const twinkles: DeathTwinkle[] = [];
    for (let i = 0; i < 22; i++) {
      const nearImpact = i < 10;
      const r = nearImpact ? 28 + rng() * 160 : 120 + rng() * 290;
      const a = rng() * TWO_PI;
      twinkles.push({
        x: nearImpact
          ? clamp(ix + Math.cos(a) * r, 24, ARENA_WIDTH - 24)
          : 36 + rng() * (ARENA_WIDTH - 72),
        y: nearImpact
          ? clamp(iy + Math.sin(a) * r, 62, ARENA_HEIGHT - 108)
          : 64 + rng() * (ARENA_HEIGHT - 170),
        size: nearImpact ? 8 + rng() * 14 : 6 + rng() * 11,
        delay: rng() * 0.65,
        period: 1.1 + rng() * 1.1,
        rot: rng() < 0.72 ? 0 : Math.PI * 0.25,
        gold: rng() < 0.42,
      });
    }
    this.twinkles = twinkles;

    // 17. Deterministic pieces for the 11 player-orb death animations
    const orbPieces: OrbDeathPiece[] = [];
    for (let i = 0; i < 48; i++) {
      const baseAngle = (i / 48) * TWO_PI + (rng() - 0.5) * 0.34;
      const vCount = 3 + ((rng() * 3) | 0);
      const verts: { x: number; y: number }[] = [];
      for (let v = 0; v < vCount; v++) {
        const va = (v / vCount) * TWO_PI + (rng() - 0.5) * 0.52;
        const vr = 0.5 + rng() * 0.8;
        verts.push({ x: Math.cos(va) * vr, y: Math.sin(va) * vr });
      }
      orbPieces.push({
        angle: baseAngle,
        speed: 55 + rng() * 195,
        drag: 1.9 + rng() * 2.8,
        size: 2.2 + rng() * 5.4,
        aspect: 0.42 + rng() * 0.95,
        rot: rng() * TWO_PI,
        rotSpeed: (rng() - 0.5) * 16,
        delay: rng() * 0.22,
        gx: (rng() - 0.5) * 2,
        gy: (rng() - 0.5) * 2,
        swirl: (rng() < 0.5 ? -1 : 1) * (0.7 + rng() * 1.5),
        tone: (rng() * 4) | 0,
        verts,
      });
    }
    this.orbPieces = orbPieces;

    // Invalidate static backdrop & cached gradients so they bake once on first render
    this.cachedStyleKey = '';
    this.cachedGradKey = '';
  }

  private ensureScreenGrads(ctx: CanvasRenderingContext2D, iy: number) {
    const key = `${this.palette.id}|${Math.round(iy)}`;
    if (this.cachedGradKey === key) return;
    const pal = this.palette;

    const va = ctx.createRadialGradient(
      ARENA_WIDTH / 2,
      ARENA_HEIGHT / 2,
      180,
      ARENA_WIDTH / 2,
      ARENA_HEIGHT / 2,
      490,
    );
    va.addColorStop(0, 'rgba(4, 5, 16, 0)');
    va.addColorStop(1, 'rgba(4, 5, 16, 0.42)');
    this.vignetteActiveGrad = va;

    const vi = ctx.createRadialGradient(
      ARENA_WIDTH / 2,
      ARENA_HEIGHT / 2,
      180,
      ARENA_WIDTH / 2,
      ARENA_HEIGHT / 2,
      490,
    );
    vi.addColorStop(0, 'rgba(4, 5, 16, 0)');
    vi.addColorStop(1, 'rgba(4, 5, 16, 0.22)');
    this.vignetteIdleGrad = vi;

    const rg = ctx.createLinearGradient(0, 0, ARENA_WIDTH, 0);
    rg.addColorStop(0, pal.secondary);
    rg.addColorStop(0.38, pal.accent);
    rg.addColorStop(0.7, pal.primary);
    rg.addColorStop(1, pal.gold);
    this.ruleGrad = rg;

    const fg = ctx.createLinearGradient(0, iy, ARENA_WIDTH, iy);
    fg.addColorStop(0, 'rgba(0,0,0,0)');
    fg.addColorStop(0.5, pal.secondary);
    fg.addColorStop(1, 'rgba(0,0,0,0)');
    this.flareGrad = fg;

    this.cachedGradKey = key;
  }

  /**
   * Bakes the static non-moving backdrop of each death scene ONCE into an offscreen canvas
   * (skies, moons, mountain silhouettes, dunes, torii gate, 3-tier solid shrine, fortress wall, etc.).
   */
  private ensureStaticBackdrop(ix: number, iy: number): HTMLCanvasElement | null {
    const c = this.staticBackdrop;
    if (!c) return null;
    const style = this.style;
    const pal = this.palette;
    const key = `${style}|${pal.id}|${Math.round(ix)}|${Math.round(iy)}`;
    if (this.cachedStyleKey === key) return c;

    const g = c.getContext('2d', { alpha: false });
    if (!g) return null;

    if (style === 'shai_hulud') {
      const skyGrad = g.createLinearGradient(0, 0, 0, ARENA_HEIGHT);
      skyGrad.addColorStop(0, '#180B05');
      skyGrad.addColorStop(0.28, '#451A03');
      skyGrad.addColorStop(0.54, '#9A3412');
      skyGrad.addColorStop(0.76, '#D97706');
      skyGrad.addColorStop(1, '#451A03');
      g.fillStyle = skyGrad;
      g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

      const sunX = clamp(ARENA_WIDTH - ix * 0.4, 170, ARENA_WIDTH - 150);
      const sunY = 235;
      const sunHalo = g.createRadialGradient(sunX, sunY, 10, sunX, sunY, 270);
      sunHalo.addColorStop(0, 'rgba(254, 243, 199, 0.72)');
      sunHalo.addColorStop(0.24, 'rgba(251, 191, 36, 0.42)');
      sunHalo.addColorStop(0.6, 'rgba(217, 119, 6, 0.16)');
      sunHalo.addColorStop(1, 'rgba(217, 119, 6, 0)');
      g.fillStyle = sunHalo;
      g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

      const bigMoonX = sunX > ARENA_WIDTH * 0.5 ? 165 : ARENA_WIDTH - 165;
      const bigMoonY = 128;
      g.save();
      g.globalAlpha = 0.82;
      g.fillStyle = '#FEF3C7';
      g.beginPath();
      g.arc(bigMoonX, bigMoonY, 54, 0, TWO_PI);
      g.fill();
      g.fillStyle = '#3B1606';
      g.beginPath();
      g.arc(bigMoonX - 18, bigMoonY - 12, 48, 0, TWO_PI);
      g.fill();
      g.fillStyle = 'rgba(253, 230, 138, 0.65)';
      g.beginPath();
      g.arc(bigMoonX + 86, bigMoonY - 38, 12, 0, TWO_PI);
      g.fill();
      g.restore();

      this.drawDuneRidge(g, 336, 26, 12, 0.4, '#7C2D12', 'rgba(253, 230, 138, 0.3)');
      this.drawDuneRidge(g, 392, 32, 14, 1.8, '#5C220B', 'rgba(251, 191, 36, 0.34)');

      const fromRight = ix < ARENA_WIDTH * 0.5;
      const breachX = fromRight ? ARENA_WIDTH * 0.82 : ARENA_WIDTH * 0.18;
      const breachY = ARENA_HEIGHT - 125;
      const backMist = g.createRadialGradient(breachX, breachY - 30, 30, breachX, breachY - 30, 300);
      backMist.addColorStop(0, 'rgba(251, 191, 36, 0.32)');
      backMist.addColorStop(0.5, 'rgba(180, 83, 9, 0.22)');
      backMist.addColorStop(1, 'rgba(120, 53, 15, 0)');
      g.fillStyle = backMist;
      g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    } else if (style === 'crimson_pole') {
      const sky = g.createLinearGradient(0, 0, 0, ARENA_HEIGHT);
      sky.addColorStop(0, '#070204');
      sky.addColorStop(0.5, '#1F0409');
      sky.addColorStop(0.84, '#450A0A');
      sky.addColorStop(1, '#090204');
      g.fillStyle = sky;
      g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

      const moonX = ARENA_WIDTH * 0.5;
      const moonY = 248;
      const moonR = 198;
      const halo = g.createRadialGradient(moonX, moonY, moonR * 0.82, moonX, moonY, moonR * 1.9);
      halo.addColorStop(0, 'rgba(239, 68, 68, 0.58)');
      halo.addColorStop(0.42, 'rgba(153, 27, 27, 0.25)');
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = halo;
      g.beginPath();
      g.arc(moonX, moonY, moonR * 1.9, 0, TWO_PI);
      g.fill();

      const moonGrad = g.createRadialGradient(moonX - 28, moonY - 32, 18, moonX, moonY, moonR);
      moonGrad.addColorStop(0, '#FECACA');
      moonGrad.addColorStop(0.28, '#EF4444');
      moonGrad.addColorStop(0.75, '#991B1B');
      moonGrad.addColorStop(1, '#450A0A');
      g.fillStyle = moonGrad;
      g.beginPath();
      g.arc(moonX, moonY, moonR, 0, TWO_PI);
      g.fill();
    } else if (style === 'domain_shrine') {
      const horizonY = 416;
      const cx = ARENA_WIDTH * 0.5;
      const sky = g.createLinearGradient(0, 0, 0, horizonY);
      sky.addColorStop(0, '#090103');
      sky.addColorStop(0.5, '#3B070C');
      sky.addColorStop(1, '#991B1B');
      g.fillStyle = sky;
      g.fillRect(0, 0, ARENA_WIDTH, horizonY);

      const water = g.createLinearGradient(0, horizonY, 0, ARENA_HEIGHT);
      water.addColorStop(0, '#450A0A');
      water.addColorStop(0.45, '#1C0305');
      water.addColorStop(1, '#080102');
      g.fillStyle = water;
      g.fillRect(0, horizonY, ARENA_WIDTH, ARENA_HEIGHT - horizonY);

      const aura = g.createRadialGradient(cx, 285, 25, cx, 285, 310);
      aura.addColorStop(0, 'rgba(239, 68, 68, 0.52)');
      aura.addColorStop(0.5, 'rgba(127, 29, 29, 0.22)');
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = aura;
      g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

      // Solid 3-tier traditional Shrine silhouette (zero gaps between tiers)
      const drawRoof = (y: number, halfW: number, h: number, flip = 1, withRim = false) => {
        g.beginPath();
        g.moveTo(cx - halfW - 22, y - 6 * flip);
        g.quadraticCurveTo(cx - halfW * 0.62, y - h * 0.22 * flip, cx - halfW * 0.34, y - h * flip);
        g.lineTo(cx + halfW * 0.34, y - h * flip);
        g.quadraticCurveTo(cx + halfW * 0.62, y - h * 0.22 * flip, cx + halfW + 22, y - 6 * flip);
        g.quadraticCurveTo(cx + halfW * 0.72, y + 6 * flip, cx, y + 2 * flip);
        g.quadraticCurveTo(cx - halfW * 0.72, y + 6 * flip, cx - halfW - 22, y - 6 * flip);
        g.closePath();
        g.fill();
        if (withRim) {
          g.save();
          g.strokeStyle = 'rgba(248, 113, 113, 0.48)';
          g.lineWidth = 1.6;
          g.beginPath();
          g.moveTo(cx - halfW - 22, y - 6 * flip);
          g.quadraticCurveTo(cx - halfW * 0.62, y - h * 0.22 * flip, cx - halfW * 0.34, y - h * flip);
          g.lineTo(cx + halfW * 0.34, y - h * flip);
          g.quadraticCurveTo(cx + halfW * 0.62, y - h * 0.22 * flip, cx + halfW + 22, y - 6 * flip);
          g.stroke();
          g.restore();
        }
      };

      g.fillStyle = '#090203';
      g.fillRect(cx - 132, horizonY - 22, 264, 24);
      g.fillRect(cx - 106, horizonY - 36, 212, 16);
      g.fillRect(cx - 58, horizonY - 134, 116, 100);
      for (const px of [-92, -56, 56, 92]) {
        g.fillRect(cx + px - 6, horizonY - 132, 12, 98);
      }

      if (this.sprites.lanternGlowCanvas) {
        g.drawImage(this.sprites.lanternGlowCanvas, cx - 74 - 34, horizonY - 82 - 34, 68, 68);
        g.drawImage(this.sprites.lanternGlowCanvas, cx + 74 - 34, horizonY - 82 - 34, 68, 68);
      }

      g.fillStyle = '#090203';
      g.fillRect(cx - 104, horizonY - 136, 208, 10);
      drawRoof(horizonY - 132, 148, 44, 1, true);

      // Solid Tier 2 wooden story connecting Tier 1 roof directly up into Tier 2 roof
      g.fillRect(cx - 68, horizonY - 200, 136, 48);
      g.fillRect(cx - 76, horizonY - 170, 152, 6);
      g.fillStyle = 'rgba(239, 68, 68, 0.28)';
      for (const wx of [-42, -14, 14, 42]) {
        g.fillRect(cx + wx - 4, horizonY - 190, 8, 16);
      }

      g.fillStyle = '#090203';
      drawRoof(horizonY - 194, 118, 40, 1, true);

      // Solid Tier 3 upper shrine story connecting Tier 2 roof directly up into Tier 3 roof
      g.fillRect(cx - 46, horizonY - 252, 92, 42);
      g.fillStyle = 'rgba(251, 146, 60, 0.24)';
      for (const wx of [-22, 0, 22]) {
        g.fillRect(cx + wx - 3, horizonY - 242, 6, 13);
      }

      g.fillStyle = '#090203';
      drawRoof(horizonY - 246, 86, 36, 1, true);

      g.fillRect(cx - 34, horizonY - 286, 68, 6);
      g.beginPath();
      g.moveTo(cx - 34, horizonY - 284);
      g.quadraticCurveTo(cx - 42, horizonY - 298, cx - 32, horizonY - 304);
      g.quadraticCurveTo(cx - 30, horizonY - 294, cx - 25, horizonY - 284);
      g.closePath();
      g.fill();
      g.beginPath();
      g.moveTo(cx + 34, horizonY - 284);
      g.quadraticCurveTo(cx + 42, horizonY - 298, cx + 32, horizonY - 304);
      g.quadraticCurveTo(cx + 30, horizonY - 294, cx + 25, horizonY - 284);
      g.closePath();
      g.fill();

      // Solid shrine reflection across the crimson water floor
      g.save();
      g.globalAlpha = 0.22;
      g.fillStyle = '#090203';
      g.fillRect(cx - 64, horizonY + 2, 128, 86);
      drawRoof(horizonY + 86, 136, 32, -1);
      g.restore();
    } else if (style === 'titan_wall') {
      const sky = g.createLinearGradient(0, 0, 0, ARENA_HEIGHT);
      sky.addColorStop(0, '#1F1612');
      sky.addColorStop(0.38, '#7C2D12');
      sky.addColorStop(0.7, '#D97706');
      sky.addColorStop(1, '#29150B');
      g.fillStyle = sky;
      g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

      const cx = ARENA_WIDTH * 0.5;
      const sunHalo = g.createRadialGradient(cx, 250, 20, cx, 250, 320);
      sunHalo.addColorStop(0, 'rgba(254, 243, 199, 0.72)');
      sunHalo.addColorStop(0.4, 'rgba(249, 115, 22, 0.32)');
      sunHalo.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = sunHalo;
      g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    } else if (style === 'spirit_beam') {
      const sky = g.createLinearGradient(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      sky.addColorStop(0, '#020617');
      sky.addColorStop(0.5, '#0C244A');
      sky.addColorStop(1, '#082F49');
      g.fillStyle = sky;
      g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    } else if (style === 'crimson_moon') {
      const sky = g.createLinearGradient(0, 0, 0, ARENA_HEIGHT);
      sky.addColorStop(0, '#090205');
      sky.addColorStop(0.45, '#2A0710');
      sky.addColorStop(0.75, '#7F1D1D');
      sky.addColorStop(1, '#130306');
      g.fillStyle = sky;
      g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    } else {
      // Cosmic nebula base + per-palette impact wash baked once!
      const nebula = this.sprites.getFallbackNebulaCanvas();
      if (nebula) {
        g.drawImage(nebula, 0, 0);
      } else {
        g.fillStyle = pal.deep;
        g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      }
      const wash = g.createRadialGradient(ix, iy, 24, ix, iy, 490);
      wash.addColorStop(0, `${pal.tintRgba}0.34)`);
      wash.addColorStop(0.55, `${pal.tintRgba}0.12)`);
      wash.addColorStop(1, 'rgba(4, 6, 18, 0.58)');
      g.fillStyle = wash;
      g.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    }

    this.cachedStyleKey = key;
    return c;
  }

  private drawDuneRidge(
    ctx: CanvasRenderingContext2D,
    baseY: number,
    amp1: number,
    amp2: number,
    phase: number,
    fill: string,
    crestCol: string,
  ) {
    ctx.beginPath();
    ctx.moveTo(0, ARENA_HEIGHT);
    for (let x = 0; x <= ARENA_WIDTH; x += 24) {
      const y =
        baseY +
        Math.sin(x * 0.0062 + phase) * amp1 +
        Math.cos(x * 0.0135 + phase * 1.4) * amp2;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(ARENA_WIDTH, ARENA_HEIGHT);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();

    ctx.beginPath();
    for (let x = 0; x <= ARENA_WIDTH; x += 24) {
      const y =
        baseY +
        Math.sin(x * 0.0062 + phase) * amp1 +
        Math.cos(x * 0.0135 + phase * 1.4) * amp2;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = crestCol;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  private renderCosmicBackdrop(
    ctx: CanvasRenderingContext2D,
    ix: number,
    iy: number,
    alpha: number,
    cosmicTime: number,
    reducedMotion: boolean,
  ) {
    const pal = this.palette;
    const base = this.ensureStaticBackdrop(ix, iy);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (base) {
      ctx.drawImage(base, 0, 0);
    } else {
      ctx.fillStyle = pal.deep;
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    }
    if (!reducedMotion && this.ambientStars.length > 0) {
      const stars = this.ambientStars;
      for (let i = 0; i < stars.length; i++) {
        const st = stars[i];
        const a = alpha * (0.28 + 0.62 * (0.5 + 0.5 * Math.sin(cosmicTime * st.speed + st.phase)));
        ctx.globalAlpha = a;
        ctx.fillStyle = i % 5 === 0 ? pal.secondary : st.color;
        ctx.fillRect(st.x, st.y, st.size, st.size);
      }
    }
    ctx.restore();
  }

  private traceCrackPolyline(ctx: CanvasRenderingContext2D, pts: DeathCrackPoint[]) {
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();
  }

  private renderDeathCracks(
    ctx: CanvasRenderingContext2D,
    color: string,
    alpha: number,
    widthScale: number,
    progress = 1,
  ) {
    if (alpha <= 0.01) return;
    const pal = this.palette;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'miter';
    for (let i = 0; i < this.cracks.length; i++) {
      const c = this.cracks[i];
      ctx.strokeStyle =
        color === 'auto' ? (c.accent ? pal.primary : pal.secondary) : color;
      ctx.lineWidth = c.width * widthScale;
      const maxPts = Math.max(2, Math.ceil(c.points.length * progress));
      ctx.beginPath();
      ctx.moveTo(c.points[0].x, c.points[0].y);
      for (let p = 1; p < maxPts; p++) {
        ctx.lineTo(c.points[p].x, c.points[p].y);
      }
      ctx.stroke();

      if (progress > 0.45) {
        ctx.lineWidth = Math.max(0.75, c.width * 0.55 * widthScale);
        for (let b = 0; b < c.branches.length; b++) {
          this.traceCrackPolyline(ctx, c.branches[b]);
        }
      }
    }
    ctx.restore();
  }

  private renderDeathSpeedLines(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    mode: 'dark' | 'accent' | 'lingering',
    alpha: number,
  ) {
    if (alpha <= 0.01) return;
    const pal = this.palette;
    ctx.save();
    ctx.globalAlpha = alpha;
    for (let i = 0; i < this.speedLines.length; i++) {
      const sl = this.speedLines[i];
      if (mode === 'lingering' && i % 2 === 1) continue;
      const cos = Math.cos(sl.angle);
      const sin = Math.sin(sl.angle);
      const px = -sin;
      const py = cos;
      const innerR = mode === 'lingering' ? sl.innerR + 145 : sl.innerR;
      const outerR = innerR + sl.length;
      const tipX = ox + cos * innerR;
      const tipY = oy + sin * innerR;
      const baseX = ox + cos * outerR;
      const baseY = oy + sin * outerR;
      const hw = mode === 'lingering' ? sl.halfWidth * 0.72 : sl.halfWidth * 1.45;

      if (mode === 'dark') {
        ctx.fillStyle =
          sl.tone === 'primary' ? pal.primary : sl.tone === 'secondary' ? pal.secondary : '#FFFFFF';
      } else if (mode === 'accent') {
        ctx.fillStyle = sl.tone === 'white' ? '#FFFFFF' : sl.tone === 'secondary' ? pal.gold : pal.deep;
      } else {
        ctx.fillStyle =
          sl.tone === 'primary'
            ? pal.primary
            : sl.tone === 'secondary'
              ? pal.secondary
              : 'rgba(248, 250, 252, 0.72)';
      }

      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(baseX + px * hw, baseY + py * hw);
      ctx.lineTo(baseX - px * hw, baseY - py * hw);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private renderDeathSlashArc(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    angle: number,
    length: number,
    width: number,
    color: string,
    alpha: number,
  ) {
    if (alpha <= 0.01 || width <= 0.1) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(ox, oy);
    ctx.rotate(angle);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-length, 0);
    ctx.quadraticCurveTo(0, -width, length, 0);
    ctx.quadraticCurveTo(0, width, -length, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private renderStarFlare(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    outerLen: number,
    innerR: number,
    color: string,
    rotOffset: number,
  ) {
    const spikes = 8;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(rotOffset);
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i / (spikes * 2)) * TWO_PI;
      const r = i % 2 === 0 ? (i % 4 === 0 ? outerLen : outerLen * 0.54) : innerR;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private renderAuroraCurtains(ctx: CanvasRenderingContext2D, age: number, alpha: number) {
    const pal = this.palette;
    const layers = [
      { yBase: 265, amp: 32, freq: 0.0085, speed: 0.65, height: 195, color: pal.accent, op: 0.36 },
      { yBase: 315, amp: 26, freq: 0.011, speed: -0.52, height: 175, color: pal.secondary, op: 0.32 },
      { yBase: 220, amp: 38, freq: 0.0068, speed: 0.41, height: 160, color: pal.primary, op: 0.26 },
    ];
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let l = 0; l < layers.length; l++) {
      const ly = layers[l];
      const grad = ctx.createLinearGradient(0, ly.yBase - ly.height, 0, ly.yBase + 60);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.55, ly.color);
      grad.addColorStop(0.92, '#FFFFFF');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = alpha * ly.op;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, ly.yBase + 60);
      for (let x = 0; x <= ARENA_WIDTH; x += 24) {
        const y =
          ly.yBase +
          Math.sin(x * ly.freq + age * ly.speed + l * 1.9) * ly.amp +
          Math.sin(x * ly.freq * 2.1 - age * ly.speed * 0.6) * (ly.amp * 0.35);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(ARENA_WIDTH, ly.yBase - ly.height);
      for (let x = ARENA_WIDTH; x >= 0; x -= 24) {
        const y =
          ly.yBase -
          ly.height +
          Math.sin(x * ly.freq + age * ly.speed + l * 1.9 + 0.7) * (ly.amp * 0.7);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = l === 1 ? '#FFFFFF' : ly.color;
      ctx.lineWidth = 1.6;
      for (let x = 18; x < ARENA_WIDTH; x += 26) {
        const shimmer = 0.25 + 0.75 * Math.max(0, Math.sin(x * 0.04 + age * 1.4 + l * 2.1));
        if (shimmer < 0.45) continue;
        const base = ly.yBase + Math.sin(x * ly.freq + age * ly.speed + l * 1.9) * ly.amp;
        ctx.globalAlpha = alpha * ly.op * shimmer * 0.85;
        ctx.beginPath();
        ctx.moveTo(x, base + 12);
        ctx.lineTo(x, base - ly.height * (0.45 + shimmer * 0.4));
        ctx.stroke();
      }
    }
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = alpha * 0.92;
    const limbR = 1320;
    const limbCY = ARENA_HEIGHT + limbR - 54;
    const limbGlow = ctx.createRadialGradient(
      ARENA_WIDTH * 0.5,
      limbCY,
      limbR - 14,
      ARENA_WIDTH * 0.5,
      limbCY,
      limbR + 58,
    );
    limbGlow.addColorStop(0, '#020612');
    limbGlow.addColorStop(0.24, '#38BDF8');
    limbGlow.addColorStop(0.45, 'rgba(45, 212, 191, 0.35)');
    limbGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = limbGlow;
    ctx.beginPath();
    ctx.arc(ARENA_WIDTH * 0.5, limbCY, limbR + 58, 0, TWO_PI);
    ctx.fill();
    ctx.fillStyle = '#03050D';
    ctx.beginPath();
    ctx.arc(ARENA_WIDTH * 0.5, limbCY, limbR, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
  }

  private renderSpiralCore(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    slashAngle: number,
    age: number,
    alpha: number,
    reducedMotion: boolean,
  ) {
    const pal = this.palette;
    const expand = reducedMotion ? 1 : 1 - Math.exp(-age * 2.6);
    const spin = reducedMotion ? 0 : age * 0.48;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(slashAngle * 0.35 + 0.25);
    ctx.scale(1, 0.56);

    const halo = ctx.createRadialGradient(0, 0, 14, 0, 0, 220 * expand + 20);
    halo.addColorStop(0, `${pal.tintRgba}0.55)`);
    halo.addColorStop(0.35, `${pal.tintRgba}0.22)`);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, 240, 0, TWO_PI);
    ctx.fill();

    ctx.globalAlpha = alpha * 0.72;
    ctx.strokeStyle = pal.gold;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, (44 + Math.sin(age * 1.6) * 3) * expand + 12, 0, TWO_PI);
    ctx.stroke();

    ctx.strokeStyle = pal.secondary;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 88 * expand + 20, spin, spin + TWO_PI * 0.72);
    ctx.stroke();

    for (let i = 0; i < this.spiral.length; i++) {
      const p = this.spiral[i];
      const ang = p.baseAngle + spin * p.speed;
      const r = p.baseRadius * (0.28 + expand * 0.78);
      const sx = Math.cos(ang) * r;
      const sy = Math.sin(ang) * r;
      ctx.globalAlpha = alpha * (0.55 + 0.45 * Math.sin(age * 3.1 + p.phase)) * 0.92;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(sx, sy, p.size, 0, TWO_PI);
      ctx.fill();
    }
    ctx.restore();
  }

  private renderEclipseCorona(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    slashAngle: number,
    age: number,
    alpha: number,
    reducedMotion: boolean,
  ) {
    const pal = this.palette;
    const grow = reducedMotion ? 1 : 1 - Math.exp(-age * 4.2);
    const moonR = 26 + grow * 24;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const corona = ctx.createRadialGradient(ox, oy, moonR * 0.85, ox, oy, moonR * 4.4);
    corona.addColorStop(0, '#FFFFFF');
    corona.addColorStop(0.16, pal.gold);
    corona.addColorStop(0.36, pal.primary);
    corona.addColorStop(0.66, `${pal.tintRgba}0.24)`);
    corona.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha * 0.92;
    ctx.fillStyle = corona;
    ctx.beginPath();
    ctx.arc(ox, oy, moonR * 4.4, 0, TWO_PI);
    ctx.fill();

    this.renderStarFlare(ctx, ox, oy, moonR * 3.8, moonR * 0.95, pal.secondary, age * 0.14);
    this.renderStarFlare(ctx, ox, oy, moonR * 2.7, moonR * 0.85, pal.gold, -age * 0.09 + 0.4);
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 3.2;
    ctx.globalAlpha = alpha * 0.68;
    for (let p = 0; p < 3; p++) {
      const pa = p * (TWO_PI / 3) + 0.65 + age * 0.08;
      const sx = ox + Math.cos(pa - 0.18) * moonR;
      const sy = oy + Math.sin(pa - 0.18) * moonR;
      const ex = ox + Math.cos(pa + 0.18) * moonR;
      const ey = oy + Math.sin(pa + 0.18) * moonR;
      const cx = ox + Math.cos(pa) * (moonR + 28 + Math.sin(age * 2 + p) * 6);
      const cy = oy + Math.sin(pa) * (moonR + 28 + Math.sin(age * 2 + p) * 6);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(cx, cy, ex, ey);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#04040A';
    ctx.beginPath();
    ctx.arc(ox, oy, moonR, 0, TWO_PI);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(ox, oy, moonR, 0, TWO_PI);
    ctx.stroke();

    const glintAng = slashAngle - 0.55;
    this.renderStarFlare(
      ctx,
      ox + Math.cos(glintAng) * moonR,
      oy + Math.sin(glintAng) * moonR,
      54 + Math.sin(age * 4) * 6,
      3.6,
      '#FFFFFF',
      0.25,
    );
    ctx.restore();
  }

  private renderMeteorShower(ctx: CanvasRenderingContext2D, age: number, alpha: number) {
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < this.meteors.length; i++) {
      const m = this.meteors[i];
      const localT = (age + m.delay) % m.period;
      const p = localT / m.period;
      if (p > 0.78) continue;
      const fade = Math.sin((p / 0.78) * Math.PI);
      const dist = localT * m.speed;
      const headX = m.x + dist * 0.84;
      const headY = m.y + dist * 0.54;
      const tailX = headX - m.len * 0.84;
      const tailY = headY - m.len * 0.54;
      const grad = ctx.createLinearGradient(tailX, tailY, headX, headY);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.7, m.color);
      grad.addColorStop(1, '#FFFFFF');
      ctx.globalAlpha = alpha * fade * 0.9;
      ctx.strokeStyle = grad;
      ctx.lineWidth = m.width;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(headX, headY);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderShaiHuludScene(
    ctx: CanvasRenderingContext2D,
    ix: number,
    iy: number,
    age: number,
    alpha: number,
    reducedMotion: boolean,
  ) {
    ctx.save();
    ctx.globalAlpha = alpha;

    // Blit cached sky, sun halo, twin moons, distant dunes & back mist in 1 drawImage!
    const bg = this.ensureStaticBackdrop(ix, iy);
    if (bg) ctx.drawImage(bg, 0, 0);

    const riseP = reducedMotion ? 1 : 1 - Math.pow(1 - clamp(age / 0.85, 0, 1), 3);
    const sway = reducedMotion ? 0 : Math.sin(age * 0.9) * 9;
    const fromRight = ix < ARENA_WIDTH * 0.5;
    const mawTargetX = clamp(ix + (fromRight ? 72 : -72), 185, ARENA_WIDTH - 185);
    const mawTargetY = clamp(iy - 42, 165, 315);

    const breachX = fromRight ? ARENA_WIDTH * 0.82 : ARENA_WIDTH * 0.18;
    const breachY = ARENA_HEIGHT - 125;
    const segCount = 18;
    const mawX = breachX + (mawTargetX - breachX) * riseP + sway * 0.6;
    const mawY = breachY + (mawTargetY - breachY) * riseP + Math.cos(age * 0.7) * 5;
    const ctrlX = fromRight ? ARENA_WIDTH * 0.88 : ARENA_WIDTH * 0.12;
    const ctrlY = 58 + sway * 0.9;

    // Ground shadow cast beneath the colossal arch
    ctx.save();
    ctx.globalAlpha = alpha * 0.42;
    ctx.fillStyle = '#120702';
    ctx.beginPath();
    ctx.ellipse(
      (breachX + mawX) * 0.5,
      breachY + 22,
      Math.max(120, Math.abs(mawX - breachX) * 0.72),
      44,
      0,
      0,
      TWO_PI,
    );
    ctx.fill();
    ctx.restore();

    for (let i = 0; i < segCount; i++) {
      const u = i / (segCount - 1);
      const inv = 1 - u;
      const ptx = inv * inv * breachX + 2 * inv * u * ctrlX + u * u * mawX;
      const pty = inv * inv * breachY + 2 * inv * u * ctrlY + u * u * mawY;
      const u2 = u + 0.04 > 1 ? 1 : u + 0.04;
      const inv2 = 1 - u2;
      const nx = inv2 * inv2 * breachX + 2 * inv2 * u2 * ctrlX + u2 * u2 * mawX;
      const ny = inv2 * inv2 * breachY + 2 * inv2 * u2 * ctrlY + u2 * u2 * mawY;
      const segAng = Math.atan2(ny - pty, nx - ptx);
      const girth = (96 + Math.sin(u * Math.PI) * 34 + u * 28) * (0.62 + 0.38 * riseP);

      ctx.save();
      ctx.translate(ptx, pty);
      ctx.rotate(segAng);

      const plateGrad = ctx.createLinearGradient(0, -girth, 0, girth);
      plateGrad.addColorStop(0, '#FDE68A');
      plateGrad.addColorStop(0.14, '#D97706');
      plateGrad.addColorStop(0.45, '#78350F');
      plateGrad.addColorStop(0.78, '#2C1206');
      plateGrad.addColorStop(1, '#120703');

      ctx.fillStyle = plateGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, girth * 0.48, girth, 0, 0, TWO_PI);
      ctx.fill();

      ctx.strokeStyle = 'rgba(254, 243, 199, 0.28)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(girth * 0.08, 0, girth * 0.44, girth * 0.96, 0, -Math.PI * 0.62, Math.PI * 0.56);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(14, 6, 2, 0.72)';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.ellipse(-girth * 0.08, 0, girth * 0.46, girth * 0.99, 0, 0, TWO_PI);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(217, 119, 6, 0.22)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let r = -4; r <= 4; r++) {
        const ry = (r / 4.8) * girth * 0.85;
        ctx.moveTo(-girth * 0.34, ry);
        ctx.lineTo(girth * 0.36, ry);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Monumental gaping maw packed with concentric crystalline baleen teeth
    const mawR = (116 + Math.sin(age * 1.4) * 4) * (0.45 + 0.55 * riseP);
    ctx.save();
    ctx.translate(mawX, mawY);

    const lipGrad = ctx.createRadialGradient(0, -mawR * 0.16, mawR * 0.55, 0, 0, mawR * 1.18);
    lipGrad.addColorStop(0, '#451A03');
    lipGrad.addColorStop(0.68, '#92400E');
    lipGrad.addColorStop(0.86, '#D97706');
    lipGrad.addColorStop(1, '#2B1105');
    ctx.fillStyle = lipGrad;
    ctx.beginPath();
    ctx.arc(0, 0, mawR * 1.14, 0, TWO_PI);
    ctx.fill();

    ctx.strokeStyle = 'rgba(20, 9, 4, 0.65)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let lobe = 0; lobe < 3; lobe++) {
      const a = (lobe * TWO_PI) / 3 - Math.PI * 0.5 + (fromRight ? 0.12 : -0.12);
      ctx.moveTo(Math.cos(a) * mawR * 0.72, Math.sin(a) * mawR * 0.72);
      ctx.lineTo(Math.cos(a) * mawR * 1.12, Math.sin(a) * mawR * 1.12);
    }
    ctx.stroke();

    const throatGrad = ctx.createRadialGradient(0, 0, mawR * 0.05, 0, 0, mawR * 0.94);
    throatGrad.addColorStop(0, '#050201');
    throatGrad.addColorStop(0.58, '#110602');
    throatGrad.addColorStop(0.85, '#431407');
    throatGrad.addColorStop(1, '#78350F');
    ctx.fillStyle = throatGrad;
    ctx.beginPath();
    ctx.arc(0, 0, mawR * 0.92, 0, TWO_PI);
    ctx.fill();

    const coreGlow = ctx.createRadialGradient(0, 0, 4, 0, 0, mawR * 0.68);
    coreGlow.addColorStop(0, 'rgba(251, 146, 60, 0.34)');
    coreGlow.addColorStop(0.5, 'rgba(234, 88, 12, 0.12)');
    coreGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = coreGlow;
    ctx.beginPath();
    ctx.arc(0, 0, mawR * 0.68, 0, TWO_PI);
    ctx.fill();

    const rings: [number, number, number, number, string][] = [
      [0.93, 0.56, 38, 0.08, '#FEF3C7'],
      [0.84, 0.44, 32, 0.15, '#FDE68A'],
      [0.72, 0.28, 24, 0.04, '#F59E0B'],
    ];
    for (let rk = 0; rk < rings.length; rk++) {
      const [outerF, tipF, count, halfSpan, col] = rings[rk];
      ctx.fillStyle = col;
      ctx.globalAlpha = alpha * (rk === 0 ? 0.94 : rk === 1 ? 0.78 : 0.58);
      ctx.beginPath();
      for (let ti = 0; ti < count; ti++) {
        const a = (ti / count) * TWO_PI + rk * 0.11;
        const lenJit = 0.88 + Math.sin(ti * 3.7 + rk * 2.1) * 0.12;
        const rBase = mawR * outerF;
        const rTip = mawR * (outerF - (outerF - tipF) * lenJit);
        ctx.moveTo(Math.cos(a - halfSpan) * rBase, Math.sin(a - halfSpan) * rBase);
        ctx.lineTo(Math.cos(a + 0.015) * rTip, Math.sin(a + 0.015) * rTip);
        ctx.lineTo(Math.cos(a + halfSpan) * rBase, Math.sin(a + halfSpan) * rBase);
        ctx.closePath();
      }
      ctx.fill();
    }
    ctx.globalAlpha = alpha;

    // Pouring sand waterfalls
    const sandFallGrad = ctx.createLinearGradient(0, mawR * 0.65, 0, mawR * 1.9);
    sandFallGrad.addColorStop(0, 'rgba(253, 230, 138, 0.52)');
    sandFallGrad.addColorStop(0.45, 'rgba(217, 119, 6, 0.28)');
    sandFallGrad.addColorStop(1, 'rgba(217, 119, 6, 0)');
    ctx.fillStyle = sandFallGrad;
    ctx.beginPath();
    for (let sf = -3; sf <= 3; sf++) {
      const sx = sf * mawR * 0.22;
      const swayOff = Math.sin(age * 2.5 + sf * 1.4) * 6;
      const w = 8 + Math.abs(sf) * 2.5;
      ctx.moveTo(sx - w * 0.5, mawR * 0.82);
      ctx.quadraticCurveTo(sx + swayOff, mawR * 1.38, sx - w * 0.9 + swayOff, mawR * 1.95);
      ctx.lineTo(sx + w * 0.9 + swayOff, mawR * 1.95);
      ctx.quadraticCurveTo(sx + swayOff + w * 0.4, mawR * 1.38, sx + w * 0.5, mawR * 0.82);
      ctx.closePath();
    }
    ctx.fill();
    ctx.restore();

    // Foreground dune + tiny stillsuit figure & thumper beacon
    this.drawDuneRidge(ctx, 468, 28, 10, 3.1, '#2B1105', 'rgba(245, 158, 11, 0.46)');
    const figX = fromRight ? 182 : ARENA_WIDTH - 182;
    const figY =
      468 + Math.sin(figX * 0.0062 + 3.1) * 28 + Math.cos(figX * 0.0135 + 3.1 * 1.4) * 10;
    ctx.fillStyle = '#140803';
    ctx.beginPath();
    ctx.arc(figX, figY - 19, 2.8, 0, TWO_PI);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(figX - 3.5, figY + 1);
    ctx.lineTo(figX - 2, figY - 16);
    ctx.lineTo(figX + 2.5, figY - 16);
    ctx.lineTo(figX + 9 + Math.sin(age * 4) * 2.5, figY - 2);
    ctx.lineTo(figX + 3, figY + 1);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(figX + (fromRight ? 16 : -18), figY - 12, 2, 13);
    ctx.save();
    ctx.fillStyle = '#38BDF8';
    ctx.globalAlpha = alpha * (0.4 + 0.55 * Math.sin(age * 5));
    ctx.fillRect(figX + (fromRight ? 15.5 : -18.5), figY - 13, 3, 3);
    ctx.restore();

    // Wind-blown sand streaks (batched into 1 stroke!)
    if (!reducedMotion) {
      ctx.strokeStyle = 'rgba(254, 243, 199, 0.14)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let ws = 0; ws < 9; ws++) {
        const wy = 240 + ws * 32;
        const wx = ((ws * 130 + age * (140 + ws * 16)) % (ARENA_WIDTH + 240)) - 120;
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + 95 + (ws % 3) * 40, wy + 5);
      }
      ctx.stroke();
    }

    // Boiling dust breach plumes using cached radial glow discs (ZERO per-frame gradient allocs!)
    const lightDisc = this.sprites.dustLightCanvas;
    const midDisc = this.sprites.dustMidCanvas;
    const darkDisc = this.sprites.dustDarkCanvas;
    if (lightDisc && midDisc && darkDisc) {
      for (let i = 0; i < this.dustPlumes.length; i++) {
        const pl = this.dustPlumes[i];
        const dt = age - pl.delay;
        const ease = dt > 0 ? 1 - Math.exp(-dt * 1.8) : 0;
        const px = breachX + pl.dx * 0.5 + pl.vx * ease + Math.sin(age * 0.7 + pl.phase) * 10;
        const py = breachY + pl.dy * 0.5 + pl.vy * ease;
        const r = pl.baseR + pl.growR * ease;
        const d = r * 2;
        const img = pl.tone === 'light' ? lightDisc : pl.tone === 'mid' ? midDisc : darkDisc;
        ctx.drawImage(img, px - r, py - r, d, d);
      }
    }

    // Flying boulders & spice flecks
    for (let i = 0; i < this.sandClods.length; i++) {
      const c = this.sandClods[i];
      const t = reducedMotion ? 0.5 : age * (c.isSpice ? 0.85 : 1.0);
      const originX = c.isSpice ? mawX * 0.45 + breachX * 0.55 : breachX;
      const originY = c.isSpice ? mawY * 0.35 + breachY * 0.65 : breachY;
      const x = originX + Math.cos(c.angle) * c.speed * (c.isSpice ? t : Math.min(t, 2.2));
      const y = originY + Math.sin(c.angle) * c.speed * t + 0.5 * c.gravity * t * t;
      if (y > ARENA_HEIGHT + 30 || x < -40 || x > ARENA_WIDTH + 40) continue;

      if (c.isSpice) {
        ctx.globalAlpha = alpha * (0.45 + 0.55 * Math.sin(age * 4.2 + i)) * 0.9;
        ctx.fillStyle = c.isBlueSpice ? '#38BDF8' : '#FDE68A';
        ctx.beginPath();
        ctx.arc(x, y, c.size, 0, TWO_PI);
        ctx.fill();
      } else {
        ctx.globalAlpha = alpha;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(c.rot + c.rotSpeed * t);
        ctx.fillStyle = i % 2 === 0 ? '#271005' : '#78350F';
        ctx.fillRect(-c.size * 0.5, -c.size * 0.4, c.size, c.size * 0.8);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  private renderBlackHoleScene(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    age: number,
    alpha: number,
    reducedMotion: boolean,
  ) {
    const pal = this.palette;
    const grow = reducedMotion ? 1 : 1 - Math.exp(-age * 2.5);
    const holeR = 44 + grow * 36;
    const tilt = -0.22 + (reducedMotion ? 0 : Math.sin(age * 0.3) * 0.03);

    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(tilt);

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const outerHalo = ctx.createRadialGradient(0, 0, holeR * 0.9, 0, 0, holeR * 4.2);
    outerHalo.addColorStop(0, 'rgba(255, 255, 255, 0.88)');
    outerHalo.addColorStop(0.18, pal.gold);
    outerHalo.addColorStop(0.42, `${pal.tintRgba}0.38)`);
    outerHalo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha * 0.88;
    ctx.fillStyle = outerHalo;
    ctx.beginPath();
    ctx.arc(0, 0, holeR * 4.2, 0, TWO_PI);
    ctx.fill();

    ctx.strokeStyle = pal.gold;
    ctx.lineWidth = 10 * grow + 2;
    ctx.globalAlpha = alpha * 0.72;
    ctx.beginPath();
    ctx.ellipse(0, 0, holeR * 1.18, holeR * 1.56, 0, Math.PI * 1.02, Math.PI * 1.98);
    ctx.stroke();

    ctx.strokeStyle = pal.secondary;
    ctx.lineWidth = 6 * grow + 1;
    ctx.globalAlpha = alpha * 0.56;
    ctx.beginPath();
    ctx.ellipse(0, 0, holeR * 1.16, holeR * 1.48, 0, 0.04, Math.PI - 0.04);
    ctx.stroke();

    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 18 * grow + 4;
    ctx.globalAlpha = alpha * 0.65;
    ctx.beginPath();
    ctx.ellipse(0, 0, holeR * 3.1, holeR * 0.42, 0, Math.PI, TWO_PI);
    ctx.stroke();

    for (let i = 0; i < this.accretionStreaks.length; i++) {
      const s = this.accretionStreaks[i];
      const ang = s.angle + (reducedMotion ? 0 : age * s.speed);
      const rx = s.rStart * (0.55 + 0.45 * grow);
      const ry = rx * (s.upper ? 0.16 : 0.92);
      ctx.globalAlpha = alpha * (0.35 + 0.45 * (0.5 + 0.5 * Math.sin(age * 2 + s.phase)));
      ctx.strokeStyle = i % 3 === 0 ? '#FFFFFF' : i % 3 === 1 ? pal.gold : pal.secondary;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      ctx.ellipse(0, 0, Math.max(holeR * 1.08, rx), Math.max(holeR * 0.25, ry), s.upper ? 0 : 0.18, ang, ang + s.len);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#020206';
    ctx.beginPath();
    ctx.arc(0, 0, holeR, 0, TWO_PI);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const discGrad = ctx.createLinearGradient(-holeR * 3.4, 0, holeR * 3.4, 0);
    discGrad.addColorStop(0, 'rgba(0,0,0,0)');
    discGrad.addColorStop(0.22, pal.secondary);
    discGrad.addColorStop(0.5, '#FFFFFF');
    discGrad.addColorStop(0.78, pal.gold);
    discGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha * 0.96;
    ctx.strokeStyle = discGrad;
    ctx.lineWidth = 14 * grow + 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, holeR * 3.25, holeR * 0.34, 0, 0.05, Math.PI - 0.05);
    ctx.stroke();

    ctx.lineWidth = 4;
    ctx.strokeStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(0, 0, holeR * 2.85, holeR * 0.28, 0, 0.08, Math.PI - 0.08);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  private renderLightningTempestScene(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    age: number,
    alpha: number,
    reducedMotion: boolean,
  ) {
    const pal = this.palette;
    const pulse = reducedMotion
      ? 0.9
      : age < 0.45
        ? 1
        : 0.45 + 0.55 * Math.max(0, Math.sin(age * 9.5) * Math.sin(age * 2.7));

    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    const cloudGrad = ctx.createLinearGradient(0, 0, 0, 210);
    cloudGrad.addColorStop(0, '#070918');
    cloudGrad.addColorStop(0.65, '#1E1B4B');
    cloudGrad.addColorStop(1, 'rgba(30, 27, 75, 0)');
    ctx.fillStyle = cloudGrad;
    ctx.fillRect(0, 0, ARENA_WIDTH, 220);

    if (pulse > 0.72) {
      const sheet = ctx.createRadialGradient(ox, 45, 20, ox, 45, 340);
      sheet.addColorStop(0, `${pal.tintRgba}${(pulse - 0.65) * 0.8})`);
      sheet.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sheet;
      ctx.fillRect(0, 0, ARENA_WIDTH, 320);
    }

    const impactGlow = ctx.createRadialGradient(ox, oy, 8, ox, oy, 220);
    impactGlow.addColorStop(0, '#FFFFFF');
    impactGlow.addColorStop(0.24, pal.secondary);
    impactGlow.addColorStop(0.55, `${pal.tintRgba}0.28)`);
    impactGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = alpha * (0.4 + pulse * 0.55);
    ctx.fillStyle = impactGlow;
    ctx.beginPath();
    ctx.arc(ox, oy, 220, 0, TWO_PI);
    ctx.fill();

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const segs = this.boltSegs;
    for (let pass = 0; pass < 3; pass++) {
      ctx.strokeStyle = pass === 0 ? pal.primary : pass === 1 ? pal.secondary : '#FFFFFF';
      ctx.globalAlpha =
        alpha *
        (pass === 0 ? 0.35 * pulse : pass === 1 ? 0.78 * pulse : 0.96 * Math.max(0.5, pulse));
      const mult = pass === 0 ? 3.8 : pass === 1 ? 1.9 : 0.78;
      // Group by depth width (3 widths instead of N stroke switches)
      for (let depth = 0; depth <= 2; depth++) {
        let width = 0;
        let hasAny = false;
        ctx.beginPath();
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          if (s.depth !== depth) continue;
          if (!hasAny) {
            width = s.width * mult;
            hasAny = true;
          }
          ctx.moveTo(s.x0, s.y0);
          ctx.lineTo(s.x1, s.y1);
        }
        if (hasAny) {
          ctx.lineWidth = width;
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  private renderOrbitalBeamScene(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    age: number,
    alpha: number,
    reducedMotion: boolean,
  ) {
    const pal = this.palette;
    const beamExpand = reducedMotion ? 1 : 1 - Math.exp(-age * 6);
    const beamW = (44 + Math.sin(age * 16) * 6) * beamExpand;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    const outerGrad = ctx.createLinearGradient(ox - beamW * 4, 0, ox + beamW * 4, 0);
    outerGrad.addColorStop(0, 'rgba(0,0,0,0)');
    outerGrad.addColorStop(0.32, `${pal.tintRgba}0.35)`);
    outerGrad.addColorStop(0.5, pal.secondary);
    outerGrad.addColorStop(0.68, `${pal.tintRgba}0.35)`);
    outerGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha * 0.85;
    ctx.fillStyle = outerGrad;
    ctx.fillRect(ox - beamW * 4, 0, beamW * 8, ARENA_HEIGHT);

    ctx.globalAlpha = alpha * 0.94;
    ctx.fillStyle = pal.secondary;
    ctx.fillRect(ox - beamW * 0.72, 0, beamW * 1.44, ARENA_HEIGHT);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(ox - beamW * 0.34, 0, beamW * 0.68, ARENA_HEIGHT);

    const domeR = 68 + (reducedMotion ? 1 : 1 - Math.exp(-age * 2.4)) * 185;
    const dome = ctx.createRadialGradient(ox, oy, 10, ox, oy, domeR);
    dome.addColorStop(0, '#FFFFFF');
    dome.addColorStop(0.28, pal.gold);
    dome.addColorStop(0.62, `${pal.tintRgba}0.4)`);
    dome.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha * 0.88;
    ctx.fillStyle = dome;
    ctx.beginPath();
    ctx.arc(ox, oy, domeR, 0, TWO_PI);
    ctx.fill();

    ctx.globalAlpha = alpha * 0.72;
    ctx.lineWidth = 2.6;
    for (let r = 0; r < 5; r++) {
      const cy = (((oy - ((age * 140 + r * 120) % 600)) + 600) % 600);
      const rw = beamW * (1.5 + (r % 3) * 0.5);
      ctx.strokeStyle = r % 2 === 0 ? '#FFFFFF' : pal.gold;
      ctx.beginPath();
      ctx.ellipse(ox, cy, rw, 12, 0, 0, TWO_PI);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderCrimsonMoonScene(
    ctx: CanvasRenderingContext2D,
    age: number,
    alpha: number,
    reducedMotion: boolean,
  ) {
    ctx.save();
    ctx.globalAlpha = alpha;
    const bg = this.ensureStaticBackdrop(0, 0);
    if (bg) ctx.drawImage(bg, 0, 0);

    const rise = reducedMotion ? 1 : 1 - Math.exp(-age * 1.4);
    const moonX = ARENA_WIDTH * 0.5;
    const moonY = 305 - rise * 45;
    const moonR = 192;

    const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.85, moonX, moonY, moonR * 1.85);
    halo.addColorStop(0, 'rgba(248, 113, 113, 0.55)');
    halo.addColorStop(0.5, 'rgba(185, 28, 28, 0.22)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR * 1.85, 0, TWO_PI);
    ctx.fill();

    const moonGrad = ctx.createRadialGradient(moonX - 35, moonY - 40, 20, moonX, moonY, moonR);
    moonGrad.addColorStop(0, '#FEE2E2');
    moonGrad.addColorStop(0.32, '#EF4444');
    moonGrad.addColorStop(0.78, '#991B1B');
    moonGrad.addColorStop(1, '#450A0A');
    ctx.fillStyle = moonGrad;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, TWO_PI);
    ctx.fill();

    ctx.fillStyle = 'rgba(69, 10, 10, 0.22)';
    ctx.beginPath();
    ctx.ellipse(moonX + 48, moonY - 38, 42, 24, -0.3, 0, TWO_PI);
    ctx.ellipse(moonX - 58, moonY + 18, 56, 30, 0.25, 0, TWO_PI);
    ctx.fill();

    const horizonY = 420;
    ctx.fillStyle = '#090204';
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    for (let x = 0; x <= ARENA_WIDTH; x += 28) {
      const ridge = Math.sin(x * 0.008 + 0.5) * 26 + Math.abs(Math.sin(x * 0.017)) * 18;
      ctx.lineTo(x, horizonY - 12 - ridge * 0.72);
    }
    ctx.lineTo(ARENA_WIDTH, horizonY + 180);
    ctx.lineTo(0, horizonY + 180);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#070103';
    const tx = moonX;
    const ty = horizonY + 8;
    ctx.fillRect(tx - 46, ty - 74, 92, 6);
    ctx.fillRect(tx - 54, ty - 82, 108, 7);
    ctx.fillRect(tx - 38, ty - 61, 76, 5);
    ctx.fillRect(tx - 29, ty - 76, 7, 78);
    ctx.fillRect(tx + 22, ty - 76, 7, 78);

    const mistGrad = ctx.createLinearGradient(0, horizonY - 26, 0, horizonY + 18);
    mistGrad.addColorStop(0, 'rgba(248, 113, 113, 0)');
    mistGrad.addColorStop(0.6, 'rgba(248, 113, 113, 0.14)');
    mistGrad.addColorStop(1, 'rgba(9, 2, 4, 0)');
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, horizonY - 26, ARENA_WIDTH, 44);

    ctx.save();
    ctx.globalAlpha = alpha * 0.44;
    ctx.fillStyle = '#FCA5A5';
    for (let ry = 0; ry < 4; ry++) {
      const wy = horizonY + 16 + ry * 9;
      const w = (155 - ry * 7) * (0.9 + Math.sin(age * 2.2 + ry * 1.1) * 0.14);
      const sx = Math.sin(age * 1.8 + ry * 0.9) * 9;
      ctx.fillRect(moonX - w * 0.5 + sx, wy, w, 3.2);
    }
    ctx.fillStyle = '#DC2626';
    for (let ry = 4; ry < 14; ry++) {
      const wy = horizonY + 16 + ry * 9;
      const w = (155 - ry * 7) * (0.9 + Math.sin(age * 2.2 + ry * 1.1) * 0.14);
      const sx = Math.sin(age * 1.8 + ry * 0.9) * 9;
      ctx.fillRect(moonX - w * 0.5 + sx, wy, w, 3.2);
    }
    ctx.restore();

    const pColors = ['#FEE2E2', '#FCA5A5', '#EF4444'];
    ctx.globalAlpha = alpha * 0.85;
    for (let i = 0; i < this.petals.length; i++) {
      const p = this.petals[i];
      const px = (((p.x + p.vx * age) % ARENA_WIDTH) + ARENA_WIDTH) % ARENA_WIDTH;
      const py =
        (((p.y + p.vy * age + Math.sin(age * 1.4 + p.phase) * 14) % ARENA_HEIGHT) + ARENA_HEIGHT) %
        ARENA_HEIGHT;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(p.rot + p.rotSpeed * age);
      ctx.fillStyle = pColors[p.tone];
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size, p.size * 0.46, 0, 0, TWO_PI);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  private renderCrimsonPoleScene(
    ctx: CanvasRenderingContext2D,
    age: number,
    alpha: number,
    reducedMotion: boolean,
  ) {
    ctx.save();
    ctx.globalAlpha = alpha;
    const bg = this.ensureStaticBackdrop(0, 0);
    if (bg) ctx.drawImage(bg, 0, 0);

    const moonX = ARENA_WIDTH * 0.5;
    const moonY = 248;

    // Rotating 3-tomoe iris motif etched softly across the moon face
    ctx.save();
    ctx.translate(moonX, moonY);
    ctx.rotate(reducedMotion ? 0 : age * 0.14);
    ctx.globalAlpha = alpha * 0.22;
    ctx.strokeStyle = '#180406';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 108, 0, TWO_PI);
    ctx.stroke();
    ctx.fillStyle = '#180406';
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, TWO_PI);
    ctx.fill();
    for (let k = 0; k < 3; k++) {
      const a = (k * TWO_PI) / 3 - Math.PI * 0.5;
      ctx.save();
      ctx.translate(Math.cos(a) * 108, Math.sin(a) * 108);
      ctx.rotate(a + Math.PI * 0.5);
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, TWO_PI);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.quadraticCurveTo(32, -8, 22, 24);
      ctx.quadraticCurveTo(10, 8, -4, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Drifting blood-lit night cloud bands
    ctx.fillStyle = 'rgba(18, 3, 6, 0.44)';
    const cDrift = reducedMotion ? 0 : age * 14;
    ctx.beginPath();
    ctx.ellipse(((240 + cDrift) % 1040) - 140, 185, 160, 22, 0, 0, TWO_PI);
    ctx.ellipse(((620 - cDrift * 0.7) % 1040) - 140, 315, 190, 26, 0, 0, TWO_PI);
    ctx.fill();

    // Sweeping power lines + Japanese village eaves silhouettes
    ctx.strokeStyle = '#090204';
    ctx.lineWidth = 2;
    const poleX = ARENA_WIDTH * 0.5;
    const poleTopY = 294;
    ctx.beginPath();
    ctx.moveTo(0, 274);
    ctx.quadraticCurveTo(poleX * 0.5, 344, poleX - 60, poleTopY + 20);
    ctx.moveTo(poleX + 60, poleTopY + 20);
    ctx.quadraticCurveTo(poleX + (ARENA_WIDTH - poleX) * 0.5, 354, ARENA_WIDTH, 286);
    ctx.moveTo(0, 314);
    ctx.quadraticCurveTo(poleX * 0.45, 382, poleX - 42, poleTopY + 42);
    ctx.moveTo(poleX + 42, poleTopY + 42);
    ctx.quadraticCurveTo(poleX + (ARENA_WIDTH - poleX) * 0.55, 392, ARENA_WIDTH, 326);
    ctx.stroke();

    ctx.fillStyle = '#070103';
    ctx.beginPath();
    ctx.moveTo(0, ARENA_HEIGHT);
    ctx.lineTo(0, 446);
    ctx.lineTo(135, 428);
    ctx.lineTo(165, 448);
    ctx.lineTo(275, 458);
    ctx.lineTo(310, 474);
    ctx.lineTo(450, 474);
    ctx.lineTo(485, 454);
    ctx.lineTo(605, 436);
    ctx.lineTo(632, 422);
    ctx.lineTo(ARENA_WIDTH, 446);
    ctx.lineTo(ARENA_WIDTH, ARENA_HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Distant utility pole with flat top cap & narrow crossarms
    ctx.beginPath();
    ctx.moveTo(poleX - 7.5, ARENA_HEIGHT);
    ctx.lineTo(poleX - 4.2, poleTopY);
    ctx.lineTo(poleX + 4.2, poleTopY);
    ctx.lineTo(poleX + 7.5, ARENA_HEIGHT);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(poleX - 9, poleTopY - 1.5, 18, 4);
    ctx.fillRect(poleX - 68, poleTopY + 18, 136, 5);
    ctx.fillRect(poleX - 48, poleTopY + 40, 96, 4.5);
    ctx.fillRect(poleX - 62, poleTopY + 12, 4, 7);
    ctx.fillRect(poleX - 34, poleTopY + 12, 4, 7);
    ctx.fillRect(poleX + 30, poleTopY + 12, 4, 7);
    ctx.fillRect(poleX + 58, poleTopY + 12, 4, 7);
    ctx.fillRect(poleX - 42, poleTopY + 34, 4, 7);
    ctx.fillRect(poleX + 38, poleTopY + 34, 4, 7);
    ctx.fillRect(poleX + 6, poleTopY + 76, 14, 24);

    // Distant iconic wide-crouched silhouette (0.62×) matching reference image
    const sway = reducedMotion ? 0 : Math.sin(age * 3.4);
    ctx.save();
    ctx.translate(poleX, poleTopY - 1);
    ctx.scale(0.62, 0.62);
    ctx.fillStyle = '#090512';

    // Tall diagonal katana hilt/scabbard behind left shoulder
    ctx.beginPath();
    ctx.moveTo(-6, -54);
    ctx.lineTo(-19, -86);
    ctx.lineTo(-13, -87);
    ctx.lineTo(-1, -55);
    ctx.closePath();
    ctx.fill();

    // Twin symmetrical angled blades/hilts behind left & right thighs
    ctx.beginPath();
    ctx.moveTo(-17, -23);
    ctx.lineTo(-26, -39);
    ctx.lineTo(-22, -40);
    ctx.lineTo(-13, -24);
    ctx.closePath();
    ctx.moveTo(18, -23);
    ctx.lineTo(27, -40);
    ctx.lineTo(23, -41);
    ctx.lineTo(14, -24);
    ctx.closePath();
    ctx.fill();

    // Flowing headband/hair ribbon streaming left with organic S-curve breeze
    const ry1 = sway * 2.2;
    const ry2 = sway * 4.5;
    ctx.beginPath();
    ctx.moveTo(-10, -59);
    ctx.bezierCurveTo(-24, -62 + ry1 * 0.5, -36, -61 + ry1, -43, -53 + ry2 * 0.7);
    ctx.quadraticCurveTo(-48, -46 + ry2, -49, -40 + ry2);
    ctx.quadraticCurveTo(-45, -45 + ry2 * 0.9, -40, -51 + ry2 * 0.6);
    ctx.bezierCurveTo(-33, -57 + ry1, -22, -58 + ry1 * 0.4, -10, -55);
    ctx.closePath();
    ctx.fill();

    // Two straight calves/boots gripping the pole cap with crisp sky gap
    ctx.beginPath();
    ctx.moveTo(-11, 0);
    ctx.lineTo(-12, -13);
    ctx.lineTo(-3.5, -13);
    ctx.lineTo(-3, 0);
    ctx.closePath();
    ctx.moveTo(3, 0);
    ctx.lineTo(3.5, -13);
    ctx.lineTo(12, -13);
    ctx.lineTo(11, 0);
    ctx.closePath();
    ctx.fill();

    // Wide splayed crouching left & right knees/cloaked thighs
    ctx.beginPath();
    ctx.moveTo(-12, -10);
    ctx.lineTo(-18, -11);
    ctx.lineTo(-39, -20);
    ctx.quadraticCurveTo(-42, -26, -34, -31);
    ctx.quadraticCurveTo(-22, -28, -12, -20);
    ctx.closePath();
    ctx.moveTo(12, -10);
    ctx.lineTo(19, -11);
    ctx.lineTo(42, -21);
    ctx.quadraticCurveTo(45, -28, 35, -34);
    ctx.quadraticCurveTo(22, -29, 12, -20);
    ctx.closePath();
    ctx.fill();

    // Central crouched torso tapering cleanly to broad rounded shoulders
    ctx.beginPath();
    ctx.moveTo(-13, -12);
    ctx.lineTo(-14, -32);
    ctx.quadraticCurveTo(-18, -46, -15, -54);
    ctx.quadraticCurveTo(-9, -60, 0, -60);
    ctx.quadraticCurveTo(9, -60, 15, -54);
    ctx.quadraticCurveTo(18, -46, 14, -32);
    ctx.lineTo(13, -12);
    ctx.closePath();
    ctx.fill();

    // Compact rounded head nestled cleanly on shoulders
    ctx.beginPath();
    ctx.moveTo(-9.5, -56);
    ctx.bezierCurveTo(-11, -67, -8, -77, 0, -77);
    ctx.bezierCurveTo(8, -77, 11, -67, 9.5, -56);
    ctx.closePath();
    ctx.fill();

    // Subtle distant rim glint
    ctx.strokeStyle = '#FCA5A5';
    ctx.lineCap = 'round';
    ctx.globalAlpha = alpha * 0.34;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, -68, 10.6, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();
    ctx.restore();

    // Exploding flock of crows & feathers
    for (let i = 0; i < this.crows.length; i++) {
      const c = this.crows[i];
      const t = reducedMotion ? 0.65 : age;
      const cx = c.x + c.vx * t + Math.sin(t * 2 + c.phase) * (c.isFeather ? 16 : 6);
      const cy = c.y + c.vy * t + Math.cos(t * 1.6 + c.phase) * (c.isFeather ? 12 : 4);
      if (cx < -40 || cx > ARENA_WIDTH + 40 || cy < -40 || cy > ARENA_HEIGHT + 40) continue;

      ctx.save();
      ctx.translate(cx, cy);
      if (c.isFeather) {
        ctx.rotate(t * c.flapSpeed + c.phase);
        ctx.fillStyle = '#090204';
        ctx.beginPath();
        ctx.ellipse(0, 0, c.size, c.size * 0.32, 0, 0, TWO_PI);
        ctx.fill();
      } else {
        const wing = Math.sin(t * c.flapSpeed + c.phase) * 0.72;
        ctx.fillStyle = '#060103';
        ctx.strokeStyle = '#060103';
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-c.size, -c.size * wing);
        ctx.quadraticCurveTo(-c.size * 0.45, -c.size * (0.4 + wing * 0.5), 0, 0);
        ctx.quadraticCurveTo(c.size * 0.45, -c.size * (0.4 + wing * 0.5), c.size, -c.size * wing);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(0, 1, c.size * 0.24, c.size * 0.14, 0, 0, TWO_PI);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  private renderDomainShrineScene(ctx: CanvasRenderingContext2D, age: number, alpha: number) {
    ctx.save();
    ctx.globalAlpha = alpha;
    // Blit entire pre-rendered sky, water, aura, solid 3-tier shrine, lanterns & reflection!
    const bg = this.ensureStaticBackdrop(0, 0);
    if (bg) ctx.drawImage(bg, 0, 0);

    const horizonY = 416;
    const cx = ARENA_WIDTH * 0.5;
    ctx.strokeStyle = 'rgba(252, 165, 165, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let r = 0; r < 6; r++) {
      const rw = 80 + r * 36 + Math.sin(age * 2 + r) * 14;
      const ry = horizonY + 12 + r * 14;
      ctx.moveTo(cx - rw, ry);
      ctx.lineTo(cx + rw, ry);
    }
    ctx.stroke();

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < this.shrineSlashes.length; i++) {
      const s = this.shrineSlashes[i];
      const local = (age + s.delay) % s.period;
      const p = local / s.period;
      if (p > 0.38) continue;
      const env = Math.sin((p / 0.38) * Math.PI);
      const dx = Math.cos(s.angle) * s.len * 0.5;
      const dy = Math.sin(s.angle) * s.len * 0.5;
      ctx.globalAlpha = alpha * env * 0.92;
      ctx.strokeStyle = i % 3 === 0 ? '#FFFFFF' : '#EF4444';
      ctx.lineWidth = s.width * (0.4 + env * 0.8);
      ctx.beginPath();
      ctx.moveTo(s.x - dx, s.y - dy);
      ctx.lineTo(s.x + dx, s.y + dy);
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
  }

  private renderTitanWallScene(
    ctx: CanvasRenderingContext2D,
    age: number,
    alpha: number,
    reducedMotion: boolean,
  ) {
    ctx.save();
    ctx.globalAlpha = alpha;
    const bg = this.ensureStaticBackdrop(0, 0);
    if (bg) ctx.drawImage(bg, 0, 0);

    const cx = ARENA_WIDTH * 0.5;
    const rise = reducedMotion ? 1 : 1 - Math.pow(1 - clamp(age / 0.7, 0, 1), 3);
    const wallY = 398;
    const headY = wallY - 120 * rise;

    ctx.fillStyle = '#2B0E09';
    ctx.beginPath();
    ctx.moveTo(cx - 255, wallY + 40);
    ctx.quadraticCurveTo(cx - 235, headY + 60, cx - 102, headY + 38);
    ctx.lineTo(cx + 102, headY + 38);
    ctx.quadraticCurveTo(cx + 235, headY + 60, cx + 255, wallY + 40);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(251, 146, 60, 0.34)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let m = -5; m <= 5; m++) {
      ctx.moveTo(cx + m * 36, headY + 62);
      ctx.quadraticCurveTo(cx + m * 42, wallY - 35, cx + m * 46, wallY + 18);
    }
    ctx.stroke();

    ctx.fillStyle = '#1E0A06';
    ctx.beginPath();
    ctx.ellipse(cx, headY - 8, 72, 92, 0, 0, TWO_PI);
    ctx.fill();

    // Glowing blazing amber eyes using cached radial glow sprite (ZERO shadowBlur!)
    const eyeGlow = this.sprites.eyeGlowCanvas;
    if (eyeGlow) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.drawImage(eyeGlow, cx - 26 - 30, headY - 16 - 24, 60, 48);
      ctx.drawImage(eyeGlow, cx + 26 - 30, headY - 16 - 24, 60, 48);
      ctx.restore();
    }
    ctx.fillStyle = '#FEF3C7';
    ctx.beginPath();
    ctx.ellipse(cx - 26, headY - 16, 13, 6.5, 0.14, 0, TWO_PI);
    ctx.ellipse(cx + 26, headY - 16, 13, 6.5, -0.14, 0, TWO_PI);
    ctx.fill();

    // Monumental billowing white-hot steam plumes using cached radial disc sprite!
    const steam = this.sprites.steamCanvas;
    if (steam) {
      for (let i = 0; i < 20; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const sx = cx + side * (55 + ((i * 29) % 190));
        const sy = wallY - 10 - ((age * 38 + i * 32) % 270);
        const sr = 38 + (i % 5) * 16;
        ctx.drawImage(steam, sx - sr, sy - sr, sr * 2, sr * 2);
      }
    }

    // Stone fortress wall spanning full width
    ctx.fillStyle = '#1A130F';
    ctx.fillRect(0, wallY, ARENA_WIDTH, ARENA_HEIGHT - wallY);
    ctx.fillStyle = '#573F2E';
    ctx.fillRect(0, wallY, ARENA_WIDTH, 14);
    ctx.fillStyle = '#291D16';
    for (let bx = 0; bx < ARENA_WIDTH; bx += 54) {
      ctx.fillRect(bx, wallY - 14, 34, 16);
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let row = 1; row < 5; row++) {
      const wy = wallY + 14 + row * 38;
      ctx.moveTo(0, wy);
      ctx.lineTo(ARENA_WIDTH, wy);
    }
    ctx.stroke();
    ctx.restore();
  }

  private renderSpiritBeamScene(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    slashAngle: number,
    age: number,
    alpha: number,
    reducedMotion: boolean,
  ) {
    ctx.save();
    ctx.globalAlpha = alpha;
    const bg = this.ensureStaticBackdrop(ox, oy);
    if (bg) ctx.drawImage(bg, 0, 0);

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.25)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const ly = 36 + i * 36;
      const lx = ((age * (260 + i * 24) + i * 97) % (ARENA_WIDTH + 220)) - 110;
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 115, ly);
    }
    ctx.stroke();

    const grow = reducedMotion ? 1 : 1 - Math.exp(-age * 7);
    const beamH = (96 + Math.sin(age * 24) * 9) * grow;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(slashAngle);
    ctx.globalCompositeOperation = 'screen';

    const outer = ctx.createLinearGradient(0, -beamH * 1.4, 0, beamH * 1.4);
    outer.addColorStop(0, 'rgba(56, 189, 248, 0)');
    outer.addColorStop(0.28, 'rgba(14, 165, 233, 0.65)');
    outer.addColorStop(0.5, '#FFFFFF');
    outer.addColorStop(0.72, 'rgba(14, 165, 233, 0.65)');
    outer.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = outer;
    ctx.fillRect(-520, -beamH * 1.4, 1180, beamH * 2.8);

    ctx.fillStyle = '#E0F2FE';
    ctx.fillRect(-480, -beamH * 0.48, 1120, beamH * 0.96);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-460, -beamH * 0.25, 1100, beamH * 0.5);

    ctx.lineWidth = 3.2;
    for (let r = 0; r < 5; r++) {
      const rx = -240 + ((age * 360 + r * 150) % 720);
      ctx.strokeStyle = r % 2 === 0 ? '#FFFFFF' : '#7DD3FC';
      ctx.beginPath();
      ctx.ellipse(rx, 0, 18, beamH * (0.72 + (r % 2) * 0.28), 0, 0, TWO_PI);
      ctx.stroke();
    }

    const core = ctx.createRadialGradient(-220, 0, 10, -220, 0, 130 * grow + 20);
    core.addColorStop(0, '#FFFFFF');
    core.addColorStop(0.32, '#7DD3FC');
    core.addColorStop(0.7, 'rgba(56, 189, 248, 0.28)');
    core.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(-220, 0, 145, 0, TWO_PI);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.strokeStyle = '#FDE047';
    ctx.lineWidth = 2.4;
    for (let k = 0; k < 5; k++) {
      const pulse = Math.sin(age * 16 + k * 2.1);
      if (pulse < -0.1) continue;
      ctx.globalAlpha = alpha * (0.55 + pulse * 0.45);
      let bx = ox + Math.cos(k * 1.25) * 35;
      let by = oy + Math.sin(k * 1.25) * 35;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      for (let s = 0; s < 6; s++) {
        bx += Math.cos(slashAngle + (s % 2 === 0 ? 0.85 : -0.85)) * 28;
        by += Math.sin(slashAngle + (s % 2 === 0 ? 0.85 : -0.85)) * 28;
        ctx.lineTo(bx, by);
      }
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
  }

  public renderWorldOverlay(ctx: CanvasRenderingContext2D, d: DeathRenderContext) {
    const { t, ix, iy, px, py, killerBall, reducedMotion } = d;
    const pal = this.palette;
    const style = this.style;
    const showCosmos = t >= DEATH_BEAT_HITSTOP || reducedMotion;
    const afterAge = Math.max(0, t - DEATH_BEAT_NEGATIVE);

    if (showCosmos) {
      const revealAlpha = reducedMotion
        ? 0.94
        : style === 'aurora_shatter' ||
            style === 'shai_hulud' ||
            style === 'crimson_moon' ||
            style === 'crimson_pole' ||
            style === 'domain_shrine' ||
            style === 'titan_wall' ||
            style === 'spirit_beam'
          ? 0.98
          : clamp((t - DEATH_BEAT_HITSTOP) / 0.34, 0.35, 0.92);

      if (style === 'shai_hulud') {
        this.renderShaiHuludScene(ctx, ix, iy, afterAge, revealAlpha, reducedMotion);
      } else if (style === 'crimson_moon') {
        this.renderCrimsonMoonScene(ctx, afterAge, revealAlpha, reducedMotion);
      } else if (style === 'crimson_pole') {
        this.renderCrimsonPoleScene(ctx, afterAge, revealAlpha, reducedMotion);
      } else if (style === 'domain_shrine') {
        this.renderDomainShrineScene(ctx, afterAge, revealAlpha);
      } else if (style === 'titan_wall') {
        this.renderTitanWallScene(ctx, afterAge, revealAlpha, reducedMotion);
      } else if (style === 'spirit_beam') {
        this.renderSpiritBeamScene(ctx, ix, iy, d.slashAngle, afterAge, revealAlpha, reducedMotion);
      } else if (style === 'supernova_rift' && !reducedMotion) {
        const openP = 1 - Math.pow(1 - clamp((t - DEATH_BEAT_NEGATIVE) / 0.85, 0, 1), 3);
        const halfOpen = 14 + openP * 560;
        ctx.save();
        ctx.translate(ix, iy);
        ctx.rotate(d.slashAngle);
        ctx.beginPath();
        ctx.rect(-920, -halfOpen, 1840, halfOpen * 2);
        ctx.clip();
        ctx.rotate(-d.slashAngle);
        ctx.translate(-ix, -iy);
        this.renderCosmicBackdrop(ctx, ix, iy, revealAlpha, d.cosmicTime, reducedMotion);
        ctx.restore();
      } else {
        this.renderCosmicBackdrop(ctx, ix, iy, revealAlpha, d.cosmicTime, reducedMotion);
      }

      if (style === 'aurora_shatter') {
        this.renderAuroraCurtains(ctx, afterAge, d.deathMomentActive ? 0.95 : 0.45);
      } else if (style === 'eclipse_bloom') {
        this.renderEclipseCorona(ctx, ix, iy, d.slashAngle, afterAge, d.deathMomentActive ? 0.96 : 0.45, reducedMotion);
      } else if (style === 'spiral_singularity') {
        this.renderSpiralCore(ctx, ix, iy, d.slashAngle, afterAge, d.deathMomentActive ? 0.96 : 0.48, reducedMotion);
      } else if (style === 'prism_cascade') {
        this.renderMeteorShower(ctx, afterAge, d.deathMomentActive ? 0.94 : 0.45);
      } else if (style === 'black_hole') {
        this.renderBlackHoleScene(ctx, ix, iy, afterAge, d.deathMomentActive ? 0.96 : 0.48, reducedMotion);
      } else if (style === 'lightning_tempest') {
        this.renderLightningTempestScene(ctx, ix, iy, afterAge, d.deathMomentActive ? 0.96 : 0.45, reducedMotion);
      } else if (style === 'orbital_beam') {
        this.renderOrbitalBeamScene(ctx, ix, iy, afterAge, d.deathMomentActive ? 0.96 : 0.45, reducedMotion);
      }
    }

    if (
      (t >= DEATH_BEAT_NEGATIVE || reducedMotion) &&
      (style === 'supernova_rift' || style === 'aurora_shatter' || style === 'lightning_tempest')
    ) {
      this.renderDeathCracks(ctx, 'auto', d.deathMomentActive ? 0.56 : 0.28, 1.0, 1);
    }

    if (d.deathCause === 'ball' && killerBall && (t >= DEATH_BEAT_NEGATIVE || reducedMotion)) {
      ctx.save();
      ctx.strokeStyle = pal.lineColor;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.6;
      ctx.setLineDash(DASH_DEATH_LINE);
      ctx.beginPath();
      ctx.moveTo(d.killerOriginX, d.killerOriginY);
      ctx.lineTo(killerBall.x, killerBall.y);
      ctx.stroke();
      ctx.setLineDash(DASH_EMPTY);
      ctx.restore();
    }

    if (style === 'aurora_shatter' && !reducedMotion && d.deathMomentActive && t >= DEATH_BEAT_NEGATIVE) {
      const simT = t - DEATH_BEAT_NEGATIVE;
      if (simT < 1.9) {
        ctx.save();
        for (let i = 0; i < this.glassPanes.length; i++) {
          const gp = this.glassPanes[i];
          const dt = simT - gp.delay;
          if (dt <= 0) {
            ctx.globalAlpha = 0.88;
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = pal.secondary;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(gp.verts[0].x, gp.verts[0].y);
            ctx.lineTo(gp.verts[1].x, gp.verts[1].y);
            ctx.lineTo(gp.verts[2].x, gp.verts[2].y);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            continue;
          }
          const fade = clamp(1 - dt / 1.15, 0, 1);
          if (fade <= 0.02) continue;
          ctx.save();
          ctx.globalAlpha = fade * 0.82;
          ctx.translate(gp.cx + gp.vx * dt, gp.cy + gp.vy * dt + 190 * dt * dt);
          ctx.rotate(gp.rotSpeed * dt);
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = pal.accent;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(gp.verts[0].x - gp.cx, gp.verts[0].y - gp.cy);
          ctx.lineTo(gp.verts[1].x - gp.cx, gp.verts[1].y - gp.cy);
          ctx.lineTo(gp.verts[2].x - gp.cx, gp.verts[2].y - gp.cy);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }
    }

    if (
      !reducedMotion &&
      t >= DEATH_BEAT_NEGATIVE &&
      style !== 'aurora_shatter' &&
      style !== 'shai_hulud' &&
      style !== 'crimson_moon' &&
      style !== 'crimson_pole' &&
      style !== 'domain_shrine' &&
      style !== 'titan_wall'
    ) {
      const simT = t - DEATH_BEAT_NEGATIVE;
      const animeTime = 0.3 * (1 - Math.exp(-simT * 3.8)) + simT * 0.045;
      ctx.save();
      ctx.globalAlpha = d.deathMomentActive ? 0.9 : 0.24;
      for (let i = 0; i < this.shards.length; i++) {
        const s = this.shards[i];
        const dist = (s.speed / s.drag) * (1 - Math.exp(-s.drag * animeTime * 2.1));
        const sx = ix + Math.cos(s.angle) * dist + Math.sin(simT * 0.75 + i) * Math.min(8, simT * 3.5);
        const sy = iy + Math.sin(s.angle) * dist + Math.cos(simT * 0.65 + i * 1.7) * Math.min(8, simT * 3.5);
        const w = s.size;
        const h = s.size * s.aspect;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(s.rot + s.rotSpeed * animeTime * 0.42);
        ctx.fillStyle = s.color;
        if (s.kind === 'sliver') {
          ctx.beginPath();
          ctx.moveTo(-w, 0);
          ctx.lineTo(0, -h);
          ctx.lineTo(w, 0);
          ctx.lineTo(0, h);
          ctx.closePath();
          ctx.fill();
        } else if (s.kind === 'tri') {
          ctx.beginPath();
          ctx.moveTo(w * 0.9, 0);
          ctx.lineTo(-w * 0.6, -h * 1.1);
          ctx.lineTo(-w * 0.4, h * 0.9);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
        }
        ctx.restore();
      }
      ctx.restore();
    }

    if (
      !reducedMotion &&
      d.deathMomentActive &&
      t >= DEATH_BEAT_NEGATIVE &&
      style !== 'eclipse_bloom' &&
      style !== 'crimson_moon'
    ) {
      const rings: [number, number, number, string, number][] = [
        [0, 0.72, 225, pal.primary, 6.5],
        [0.09, 0.92, 170, pal.secondary, 3.2],
        [0.18, 1.15, 315, pal.gold, 4.0],
      ];
      for (let i = 0; i < rings.length; i++) {
        const [delay, dur, maxR, col, baseW] = rings[i];
        const p = clamp((t - DEATH_BEAT_NEGATIVE - delay) / dur, 0, 1);
        if (p <= 0 || p >= 1) continue;
        const e = 1 - Math.pow(1 - p, 3);
        ctx.save();
        ctx.globalAlpha = (1 - e) * 0.92;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1, (1 - e) * baseW);
        ctx.beginPath();
        ctx.arc(ix, iy, 12 + e * maxR, 0, TWO_PI);
        ctx.stroke();
        ctx.restore();
      }
    }

    if (d.deathMomentActive && t >= DEATH_BEAT_NEGATIVE && style === 'supernova_rift') {
      const age = t - DEATH_BEAT_NEGATIVE;
      const scarAlpha = 0.24 + clamp(1 - age / 1.4, 0, 1) * 0.68;
      const scarWidth = 1.1 + clamp(1 - age / 1.1, 0, 1) * 8.5;
      this.renderDeathSlashArc(ctx, ix, iy, d.slashAngle, 560, scarWidth, pal.primary, scarAlpha);
      this.renderDeathSlashArc(ctx, ix, iy, d.slashAngle, 490, scarWidth * 0.34, '#FFFFFF', scarAlpha);
    }

    if ((d.deathCause === 'orb' || d.deathCause === 'zone') && d.zoneActive) {
      ctx.strokeStyle = pal.lineColor;
      ctx.lineWidth = 2;
      ctx.setLineDash(DASH_DEATH_TETHER);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(d.zoneX, d.zoneY);
      ctx.stroke();
      ctx.setLineDash(DASH_EMPTY);

      const r = d.zoneRadius;
      if (d.deathCause === 'orb') {
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(d.zoneX, d.zoneY, r, 0, TWO_PI);
        ctx.fill();
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(d.zoneX - 5, d.zoneY);
        ctx.lineTo(d.zoneX + 5, d.zoneY);
        ctx.moveTo(d.zoneX, d.zoneY - 5);
        ctx.lineTo(d.zoneX, d.zoneY + 5);
        ctx.stroke();
      } else {
        ctx.fillStyle = `${pal.tintRgba}0.24)`;
        ctx.beginPath();
        ctx.arc(d.zoneX, d.zoneY, r, 0, TWO_PI);
        ctx.fill();
        ctx.strokeStyle = pal.lineColor;
        ctx.lineWidth = 2.2;
        ctx.setLineDash(DASH_GRACE);
        ctx.stroke();
        ctx.setLineDash(DASH_EMPTY);
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(d.zoneX, d.zoneY, 3.8, 0, TWO_PI);
        ctx.fill();
      }

      if (d.deathMomentActive && t >= DEATH_BEAT_NEGATIVE) {
        const tagY =
          d.zoneY + r + 22 > ARENA_HEIGHT - 96 ? d.zoneY - r - 16 : d.zoneY + r + 19;
        ctx.font = FONT_DEATH_TAG;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = pal.lineColor;
        ctx.fillText('MISSED', d.zoneX, tagY);
      }
    }

    if (d.deathCause === 'ball' && killerBall) {
      const pulse = reducedMotion ? 0 : Math.sin(t * 3.2) * 1.6;
      if (this.sprites.whiteBloomCanvas) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = 0.28;
        const glowSize = (killerBall.radius + 26) * 2;
        ctx.drawImage(
          this.sprites.whiteBloomCanvas,
          killerBall.x - glowSize * 0.5,
          killerBall.y - glowSize * 0.5,
          glowSize,
          glowSize,
        );
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(killerBall.x, killerBall.y, killerBall.radius + 5.5 + pulse, 0, TWO_PI);
      ctx.stroke();
      d.renderKillerBall(ctx, killerBall);
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(killerBall.x, killerBall.y, killerBall.radius + 5.5 + pulse, 0, TWO_PI);
      ctx.stroke();
    }

    if (d.deathCause === 'key' && d.deathMomentActive) {
      ctx.save();
      ctx.globalAlpha = 0.3;
      ctx.font = FONT_DEATH_KEY_ECHO;
      ctx.fillStyle = pal.primary;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(d.keyPromptChar.toUpperCase(), px, py + 4);
      ctx.restore();
    }

    if (d.deathMomentActive && !reducedMotion && t >= DEATH_BEAT_NEGATIVE) {
      this.renderOrbWithFx(ctx, d, t - DEATH_BEAT_NEGATIVE, false);
    } else {
      d.renderPlayer(ctx);
    }

    if (d.deathCause === 'ball' && killerBall) {
      const ringPulse = reducedMotion ? 0 : Math.sin(t * 2.8) * 1.8;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.42)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(ix, iy, 16 + ringPulse, 0, TWO_PI);
      ctx.stroke();

      ctx.lineCap = 'round';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(ix - 5.2, iy - 5.2);
      ctx.lineTo(ix + 5.2, iy + 5.2);
      ctx.moveTo(ix + 5.2, iy - 5.2);
      ctx.lineTo(ix - 5.2, iy + 5.2);
      ctx.stroke();
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }

    if (d.deathCause === 'key' && d.deathPressedKey && d.deathMomentActive && t >= DEATH_BEAT_NEGATIVE) {
      const labelY = py - PLAYER_RADIUS - 24 < 66 ? py + PLAYER_RADIUS + 24 : py - PLAYER_RADIUS - 24;
      const text = `PRESSED ${d.deathPressedKey}`;
      ctx.font = FONT_DEATH_TAG;
      const tw = ctx.measureText(text).width + 14;
      const bx = clamp(px - tw / 2, 14, ARENA_WIDTH - tw - 14);
      ctx.fillStyle = pal.deep;
      ctx.fillRect(bx, labelY - 10, tw, 20);
      ctx.fillStyle = pal.primary;
      ctx.fillRect(bx, labelY - 10, 3, 20);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + tw / 2 + 1.5, labelY + 0.5);
    }
  }

  public renderOrbLab(
    ctx: CanvasRenderingContext2D,
    d: DeathRenderContext,
    age: number,
    darkBg = false,
  ) {
    const cx = ARENA_WIDTH * 0.5;
    const cy = ARENA_HEIGHT * 0.5;
    const animIdx = Math.max(0, ORB_DEATH_ANIMS.indexOf(this.orbAnim));
    const accent = this.getLightAccent(this.orbAnim);
    const onLight = !darkBg;
    const fg = onLight ? '#0A0D17' : '#F8FAFC';
    const subFg = onLight ? 'rgba(17, 17, 17, 0.52)' : 'rgba(248, 250, 252, 0.58)';
    const gridCol = onLight ? 'rgba(17, 17, 17, 0.045)' : 'rgba(255, 255, 255, 0.05)';
    const guideCol = onLight ? 'rgba(17, 17, 17, 0.09)' : 'rgba(255, 255, 255, 0.12)';
    const accentCol = onLight ? accent.primary : accent.highlight;

    // Crisp studio backdrop (white by default, press B to toggle dark studio)
    ctx.save();
    ctx.fillStyle = onLight ? '#FFFFFF' : '#070914';
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Ultra-delicate architectural drafting grid & crosshairs
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 40; x < ARENA_WIDTH; x += 40) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, ARENA_HEIGHT);
    }
    for (let y = 40; y < ARENA_HEIGHT; y += 40) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(ARENA_WIDTH, y + 0.5);
    }
    ctx.stroke();

    // Subtle concentric calibration rings & center axis hairlines
    ctx.strokeStyle = guideCol;
    ctx.beginPath();
    ctx.moveTo(cx, 56);
    ctx.lineTo(cx, ARENA_HEIGHT - 56);
    ctx.moveTo(76, cy);
    ctx.lineTo(ARENA_WIDTH - 76, cy);
    ctx.stroke();

    ctx.strokeStyle = gridCol;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.arc(cx, cy, 88, 0, TWO_PI);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = guideCol;
    ctx.beginPath();
    ctx.arc(cx, cy, 152, 0, TWO_PI);
    ctx.stroke();

    // Hero-scale orb death animation with localized impact frames, tweens & pixelisation
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(2.15, 2.15);
    ctx.translate(-d.px, -d.py);
    this.renderOrbWithFx(ctx, d, age, onLight);
    ctx.restore();

    // Crisp minimal top-left header inside canvas (no scrolling needed)
    ctx.save();
    ctx.fillStyle = accentCol;
    ctx.translate(28, 28);
    ctx.rotate(Math.PI * 0.25);
    ctx.fillRect(-3.5, -3.5, 7, 7);
    ctx.restore();

    ctx.font = FONT_DEATH_META;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = fg;
    ctx.fillText('ORB LAB', 42, 28);
    ctx.fillStyle = subFg;
    const counter = `${String(animIdx + 1).padStart(2, '0')} / ${ORB_DEATH_ANIMS.length}`;
    ctx.fillText(`·  ${counter}`, 92, 28);

    // Subtle hairline top-right progress bar showing active slot
    const pipW = 6;
    const pipGap = 2.5;
    const totalW = ORB_DEATH_ANIMS.length * pipW + (ORB_DEATH_ANIMS.length - 1) * pipGap;
    const startX = ARENA_WIDTH - 28 - totalW;
    for (let i = 0; i < ORB_DEATH_ANIMS.length; i++) {
      ctx.fillStyle = i === animIdx ? accentCol : guideCol;
      ctx.fillRect(startX + i * (pipW + pipGap), 26.5, pipW, i === animIdx ? 3.5 : 2);
    }

    // Bottom-left bold animation title
    ctx.font = '700 28px "Bricolage Grotesque", ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = fg;
    ctx.fillText(ORB_DEATH_LABELS[this.orbAnim], 28, ARENA_HEIGHT - 24);

    // Accent bar under title
    ctx.fillStyle = accentCol;
    ctx.fillRect(28, ARENA_HEIGHT - 16, 36, 2.5);

    // Bottom-right compact key hints
    ctx.font = FONT_DEATH_META;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = subFg;
    ctx.fillText(
      '← → SWITCH   ·   SHIFT ±5   ·   B BG   ·   R REPLAY   ·   ESC EXIT',
      ARENA_WIDTH - 28,
      ARENA_HEIGHT - 24,
    );

    ctx.restore();
  }

  public renderFrameLab(
    ctx: CanvasRenderingContext2D,
    age: number,
    darkBg = false,
  ) {
    const cx = ARENA_WIDTH * 0.5;
    const cy = ARENA_HEIGHT * 0.5;
    const fIdx = Math.max(0, DEATH_FRAMES.indexOf(this.frame));
    const onLight = !darkBg;
    const fg = onLight ? '#0A0D17' : '#F8FAFC';
    const subFg = onLight ? 'rgba(17, 17, 17, 0.52)' : 'rgba(248, 250, 252, 0.58)';
    const gridCol = onLight ? 'rgba(17, 17, 17, 0.04)' : 'rgba(255, 255, 255, 0.045)';
    const accent = onLight ? '#E11D48' : this.palette.primary;

    ctx.save();
    ctx.fillStyle = onLight ? '#FFFFFF' : '#070914';
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Subtle background drafting grid
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 40; x < ARENA_WIDTH; x += 40) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, ARENA_HEIGHT);
    }
    for (let y = 40; y < ARENA_HEIGHT; y += 40) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(ARENA_WIDTH, y + 0.5);
    }
    ctx.stroke();

    // Full-viewport live animated death frame
    this.renderAnimatedFrame(ctx, age, 0, ARENA_HEIGHT, onLight, this.palette, 1);

    // Crisp centered title card
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = FONT_DEATH_META;
    ctx.fillStyle = accent;
    ctx.fillText(`FRAME LAB  ·  ${String(fIdx + 1).padStart(2, '0')} / ${String(DEATH_FRAMES.length).padStart(2, '0')}`, cx, cy - 28);

    ctx.font = '700 44px "Bricolage Grotesque", ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = fg;
    ctx.fillText(DEATH_FRAME_LABELS[this.frame], cx, cy + 8);

    // Minimal slot pips beneath title
    const pipW = 14;
    const pipGap = 4;
    const totalW = DEATH_FRAMES.length * pipW + (DEATH_FRAMES.length - 1) * pipGap;
    const sx = cx - totalW * 0.5;
    for (let i = 0; i < DEATH_FRAMES.length; i++) {
      ctx.fillStyle = i === fIdx ? accent : onLight ? 'rgba(17,17,17,0.16)' : 'rgba(255,255,255,0.2)';
      ctx.fillRect(sx + i * (pipW + pipGap), cy + 40, pipW, i === fIdx ? 3.5 : 2);
    }

    ctx.font = FONT_DEATH_META;
    ctx.fillStyle = subFg;
    ctx.fillText('← → SWITCH   ·   1–8 JUMP   ·   B BG   ·   R REPLAY   ·   ESC EXIT', cx, cy + 68);
    ctx.restore();
  }

  private renderAnimatedFrame(
    ctx: CanvasRenderingContext2D,
    age: number,
    yTop: number,
    yBot: number,
    onLight: boolean,
    pal: DeathPalette,
    alpha: number,
  ) {
    if (alpha <= 0.02) return;
    const h = Math.max(40, yBot - yTop);
    const w = ARENA_WIDTH;
    const ink = onLight ? '#0A0D17' : '#FFFFFF';
    const pri = onLight ? '#E11D48' : pal.primary;
    const sec = onLight ? '#0284C7' : pal.secondary;
    const hi = onLight ? '#D97706' : pal.gold;
    const frame = this.frame;

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);

    if (frame === 'manga_focus') {
      // Dynamic stepped-rate shonen manga speed-line border around all 4 edges
      const stepT = Math.floor(age * 12) / 12;
      const cx = w * 0.5;
      const cy = yTop + h * 0.5;
      ctx.beginPath();
      ctx.rect(0, yTop, w, h);
      ctx.clip();

      const count = 56;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TWO_PI + Math.sin(stepT * 7 + i * 3.1) * 0.04;
        const pulse = 0.72 + 0.28 * Math.abs(Math.sin(stepT * 11 + i * 1.9));
        const innerR = Math.min(w, h) * (0.4 + pulse * 0.08);
        const outerR = Math.hypot(w, h) * 0.62;
        const spread = (i % 3 === 0 ? 0.032 : 0.016) * pulse;
        ctx.fillStyle = i % 7 === 0 ? pri : ink;
        ctx.globalAlpha = alpha * (i % 3 === 0 ? 0.85 : 0.52);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR);
        ctx.lineTo(cx + Math.cos(a - spread) * outerR, cy + Math.sin(a - spread) * outerR);
        ctx.lineTo(cx + Math.cos(a + spread) * outerR, cy + Math.sin(a + spread) * outerR);
        ctx.closePath();
        ctx.fill();
      }
      // Crisp panel gutter frame
      ctx.globalAlpha = alpha * 0.9;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 5;
      ctx.strokeRect(2.5, yTop + 2.5, w - 5, h - 5);
    } else if (frame === 'vhs_crt') {
      // Animated retro CRT/VHS broadcast frame with moving tracking glitch bar & timecode
      const scanY = yTop + ((age * 110) % h);
      ctx.globalAlpha = alpha * (onLight ? 0.07 : 0.14);
      ctx.fillStyle = ink;
      ctx.fillRect(0, scanY, w, 18);
      ctx.fillStyle = sec;
      ctx.fillRect(0, (scanY + h * 0.48) % h + yTop, w, 4);

      // Subtle CRT scanlines along top/bottom margins
      ctx.globalAlpha = alpha * (onLight ? 0.08 : 0.12);
      for (let y = yTop; y < yBot; y += 6) {
        if (y < yTop + 44 || y > yBot - 44) {
          ctx.fillRect(0, y, w, 1);
        }
      }

      // Corner broadcast viewfinder L-brackets
      ctx.globalAlpha = alpha * 0.88;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.6;
      const m = 18;
      const bl = 26;
      ctx.beginPath();
      ctx.moveTo(m, yTop + m + bl); ctx.lineTo(m, yTop + m); ctx.lineTo(m + bl, yTop + m);
      ctx.moveTo(w - m - bl, yTop + m); ctx.lineTo(w - m, yTop + m); ctx.lineTo(w - m, yTop + m + bl);
      ctx.moveTo(m, yBot - m - bl); ctx.lineTo(m, yBot - m); ctx.lineTo(m + bl, yBot - m);
      ctx.moveTo(w - m - bl, yBot - m); ctx.lineTo(w - m, yBot - m); ctx.lineTo(w - m, yBot - m - bl);
      ctx.stroke();

      // Blinking REC dot & live timecode
      const recOn = Math.floor(age * 2.2) % 2 === 0;
      if (recOn) {
        ctx.fillStyle = '#EF4444';
        ctx.beginPath();
        ctx.arc(m + 14, yTop + m + 16, 4.5, 0, TWO_PI);
        ctx.fill();
      }
      ctx.font = FONT_DEATH_META;
      ctx.fillStyle = ink;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('REC  SP', m + 25, yTop + m + 16);
      const secStr = String(Math.floor(age) % 60).padStart(2, '0');
      const frmStr = String(Math.floor((age * 30) % 30)).padStart(2, '0');
      ctx.textAlign = 'right';
      ctx.fillText(`00:00:${secStr}:${frmStr}`, w - m - 10, yBot - m - 14);
    } else if (frame === 'cyber_hud') {
      // Tactical mech visor: sliding diagonal hazard chevrons + rotating corner rangefinders
      ctx.beginPath();
      ctx.rect(0, yTop, w, h);
      ctx.clip();
      const shift = (age * 48) % 28;
      ctx.fillStyle = pri;
      ctx.globalAlpha = alpha * 0.72;
      for (let x = -28; x < w + 28; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x + shift, yTop);
        ctx.lineTo(x + shift + 12, yTop);
        ctx.lineTo(x + shift + 4, yTop + 10);
        ctx.lineTo(x + shift - 8, yTop + 10);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(w - (x + shift), yBot);
        ctx.lineTo(w - (x + shift) - 12, yBot);
        ctx.lineTo(w - (x + shift) - 4, yBot - 10);
        ctx.lineTo(w - (x + shift) + 8, yBot - 10);
        ctx.closePath();
        ctx.fill();
      }

      // Rotating corner rangefinder arcs
      ctx.strokeStyle = sec;
      ctx.lineWidth = 1.8;
      const corners = [
        [24, yTop + 24],
        [w - 24, yTop + 24],
        [24, yBot - 24],
        [w - 24, yBot - 24],
      ];
      for (let i = 0; i < 4; i++) {
        const [cx, cy] = corners[i];
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(age * (i % 2 === 0 ? 1.4 : -1.4));
        ctx.beginPath();
        ctx.arc(0, 0, 14, 0, Math.PI * 1.15);
        ctx.stroke();
        ctx.restore();
      }

      // Side tick ruler bars
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = alpha * 0.55;
      for (let y = yTop + 56; y < yBot - 56; y += 18) {
        const len = ((Math.round((y + age * 20) / 18)) % 3 === 0) ? 12 : 6;
        ctx.beginPath();
        ctx.moveTo(8, y); ctx.lineTo(8 + len, y);
        ctx.moveTo(w - 8, y); ctx.lineTo(w - 8 - len, y);
        ctx.stroke();
      }
    } else if (frame === 'gilded_cinema') {
      // Art-deco 35mm filmstrip sprockets gliding smoothly + shimmering gilded double border
      const stripW = 24;
      ctx.fillStyle = onLight ? '#0A0D17' : 'rgba(5,7,20,0.88)';
      ctx.fillRect(0, yTop, stripW, h);
      ctx.fillRect(w - stripW, yTop, stripW, h);

      const offset = (age * 64) % 34;
      ctx.fillStyle = onLight ? '#FFFFFF' : '#0F172A';
      for (let y = yTop - 34; y < yBot + 34; y += 34) {
        ctx.fillRect(6, y + offset, 12, 16);
        ctx.fillRect(w - 18, y + offset, 12, 16);
      }

      // Shimmering double gold inner borders
      const shimmer = 0.65 + 0.35 * Math.sin(age * 3.8);
      ctx.strokeStyle = hi;
      ctx.globalAlpha = alpha * shimmer;
      ctx.lineWidth = 2;
      ctx.strokeRect(stripW + 8, yTop + 10, w - (stripW + 8) * 2, h - 20);
      ctx.lineWidth = 1;
      ctx.strokeRect(stripW + 13, yTop + 15, w - (stripW + 13) * 2, h - 30);
    } else if (frame === 'prism_neon') {
      // Racing multi-color chromatic light-tube segments orbiting the perimeter
      const pad = 10;
      const fw = w - pad * 2;
      const fh = h - pad * 2;
      const perim = (fw + fh) * 2;
      const colors = ['#EF4444', '#F59E0B', '#22C55E', '#06B6D4', '#6366F1', '#EC4899'];

      const pointOnRect = (d: number): [number, number] => {
        const u = ((d % perim) + perim) % perim;
        if (u < fw) return [pad + u, yTop + pad];
        if (u < fw + fh) return [pad + fw, yTop + pad + (u - fw)];
        if (u < fw * 2 + fh) return [pad + fw - (u - fw - fh), yTop + pad + fh];
        return [pad, yTop + pad + fh - (u - fw * 2 - fh)];
      };

      // Faint base track
      ctx.strokeStyle = onLight ? 'rgba(17,17,17,0.1)' : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 4;
      ctx.strokeRect(pad, yTop + pad, fw, fh);

      // 6 orbiting racing light segments
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const start = age * 260 + (i / 6) * perim;
        const segLen = perim / 10;
        ctx.strokeStyle = colors[i];
        ctx.beginPath();
        for (let k = 0; k <= 12; k++) {
          const [px, py] = pointOnRect(start + (k / 12) * segLen);
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    } else if (frame === 'shatter_glass') {
      // Spiderwebbed crystalline fracture webs creeping inward from all 4 corners
      const grow = 1 - Math.pow(1 - clamp(age / 0.55, 0, 1), 3);
      const corners = [
        [0, yTop, 1, 1],
        [w, yTop, -1, 1],
        [0, yBot, 1, -1],
        [w, yBot, -1, -1],
      ];
      for (let c = 0; c < 4; c++) {
        const [cx, cy, sx, sy] = corners[c];
        for (let rIdx = 0; rIdx < 5; rIdx++) {
          const ang = (rIdx / 4) * (Math.PI * 0.5);
          const len = (56 + (rIdx % 2) * 34) * grow;
          const mx = cx + sx * Math.cos(ang + 0.08) * len * 0.55;
          const my = cy + sy * Math.sin(ang - 0.08) * len * 0.55;
          const ex = cx + sx * Math.cos(ang) * len;
          const ey = cy + sy * Math.sin(ang) * len;
          ctx.strokeStyle = rIdx % 2 === 0 ? ink : sec;
          ctx.lineWidth = rIdx % 2 === 0 ? 2.2 : 1.2;
          ctx.globalAlpha = alpha * (0.7 + 0.3 * Math.sin(age * 6 + c + rIdx));
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(mx, my);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = alpha * 0.45;
      ctx.strokeStyle = sec;
      ctx.lineWidth = 2;
      ctx.strokeRect(4, yTop + 4, w - 8, h - 8);
    } else if (frame === 'lightning_cage') {
      // Live crackling Tesla electric arcs leaping along all 4 perimeter edges
      const stepT = Math.floor(age * 20);
      const jitter = (idx: number, seed: number) =>
        Math.sin(stepT * 13.7 + idx * 5.3 + seed * 19.1) * 7.5;

      const drawEdge = (x0: number, y0: number, x1: number, y1: number, seed: number) => {
        ctx.beginPath();
        const segs = 14;
        for (let i = 0; i <= segs; i++) {
          const f = i / segs;
          const mx = x0 + (x1 - x0) * f + (i === 0 || i === segs ? 0 : (y0 === y1 ? 0 : jitter(i, seed)));
          const my = y0 + (y1 - y0) * f + (i === 0 || i === segs ? 0 : (x0 === x1 ? 0 : jitter(i, seed)));
          if (i === 0) ctx.moveTo(mx, my);
          else ctx.lineTo(mx, my);
        }
        ctx.stroke();
      };

      const p = 10;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = sec;
      ctx.lineWidth = 4;
      ctx.globalAlpha = alpha * 0.45;
      drawEdge(p, yTop + p, w - p, yTop + p, 1);
      drawEdge(w - p, yTop + p, w - p, yBot - p, 2);
      drawEdge(w - p, yBot - p, p, yBot - p, 3);
      drawEdge(p, yBot - p, p, yTop + p, 4);

      ctx.strokeStyle = onLight ? '#0284C7' : '#FFFFFF';
      ctx.lineWidth = 1.8;
      ctx.globalAlpha = alpha * 0.95;
      drawEdge(p, yTop + p, w - p, yTop + p, 1);
      drawEdge(w - p, yTop + p, w - p, yBot - p, 2);
      drawEdge(w - p, yBot - p, p, yBot - p, 3);
      drawEdge(p, yBot - p, p, yTop + p, 4);

      // Corner Tesla coil nodes
      ctx.fillStyle = hi;
      for (const [nx, ny] of [[p, yTop + p], [w - p, yTop + p], [w - p, yBot - p], [p, yBot - p]]) {
        ctx.beginPath();
        ctx.arc(nx, ny, 4.5 + Math.sin(age * 30) * 1.4, 0, TWO_PI);
        ctx.fill();
      }
    } else if (frame === 'sakura_ink') {
      // Calligraphic sumi-e tapered dry-brush frame with drifting rim petals & red hanko stamp
      const sweep = 1 - Math.pow(1 - clamp(age / 0.52, 0, 1), 3);
      ctx.strokeStyle = ink;
      ctx.lineCap = 'round';
      ctx.lineWidth = 7;
      ctx.globalAlpha = alpha * 0.9;
      ctx.beginPath();
      ctx.moveTo(12, yTop + 12); ctx.lineTo(12 + (w - 24) * sweep, yTop + 12);
      ctx.moveTo(w - 12, yBot - 12); ctx.lineTo(w - 12 - (w - 24) * sweep, yBot - 12);
      ctx.stroke();
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(12, yTop + 12); ctx.lineTo(12, yTop + 12 + (h - 24) * sweep);
      ctx.moveTo(w - 12, yBot - 12); ctx.lineTo(w - 12, yBot - 12 - (h - 24) * sweep);
      ctx.stroke();

      // Red hanko square seal stamp in bottom-right corner
      ctx.fillStyle = '#DC2626';
      ctx.globalAlpha = alpha * clamp(age * 2.5, 0, 0.92);
      ctx.fillRect(w - 42, yBot - 42, 18, 18);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(w - 39, yBot - 39, 12, 12);

      // Softly drifting sakura rim petals
      ctx.fillStyle = onLight ? '#DB2777' : '#FBCFE8';
      for (let i = 0; i < 8; i++) {
        const px = ((age * (28 + (i % 3) * 14) + i * 97) % w);
        const py = i % 2 === 0 ? yTop + 20 + Math.sin(age * 3 + i) * 10 : yBot - 22 + Math.cos(age * 2.7 + i) * 10;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(age * 2 + i);
        ctx.globalAlpha = alpha * 0.85;
        ctx.beginPath();
        ctx.ellipse(0, 0, 5.5, 2.8, 0, 0, TWO_PI);
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.restore();
  }

  private getOrbImpactProfile(anim: OrbDeathAnim): {
    impactAt: number;
    impactDur: number;
    secondImpactAt?: number;
    pixStart: number;
    pixEnd: number;
    pixMax: number;
    punchScale: number;
    jitterAmp: number;
    speedLines: number;
    style: 'invert' | 'slash' | 'ring' | 'glitch';
  } {
    switch (anim) {
      case 'bisect_slice':
        return { impactAt: 0.03, impactDur: 0.13, pixStart: 0.03, pixEnd: 0.21, pixMax: 5, punchScale: 0.24, jitterAmp: 5.5, speedLines: 14, style: 'slash' };
      case 'glass_shatter':
        return { impactAt: 0.1, impactDur: 0.13, pixStart: 0.1, pixEnd: 0.28, pixMax: 6, punchScale: 0.22, jitterAmp: 6.0, speedLines: 18, style: 'invert' };
      case 'void_implode':
        return { impactAt: 0.3, impactDur: 0.14, pixStart: 0.27, pixEnd: 0.48, pixMax: 7, punchScale: 0.34, jitterAmp: 7.0, speedLines: 20, style: 'ring' };
      case 'pixel_dissolve':
        return { impactAt: 0.06, impactDur: 0.12, secondImpactAt: 0.24, pixStart: 0.02, pixEnd: 0.52, pixMax: 7, punchScale: 0.18, jitterAmp: 4.5, speedLines: 12, style: 'glitch' };
      case 'chromatic_glitch':
        return { impactAt: 0.04, impactDur: 0.12, secondImpactAt: 0.28, pixStart: 0.02, pixEnd: 0.58, pixMax: 8, punchScale: 0.2, jitterAmp: 8.5, speedLines: 14, style: 'glitch' };
      case 'ink_splatter':
        return { impactAt: 0.02, impactDur: 0.12, pixStart: 0.02, pixEnd: 0.18, pixMax: 4, punchScale: 0.28, jitterAmp: 6.5, speedLines: 16, style: 'invert' };
      case 'petal_scatter':
        return { impactAt: 0.04, impactDur: 0.11, pixStart: 0.04, pixEnd: 0.19, pixMax: 3.5, punchScale: 0.16, jitterAmp: 3.0, speedLines: 12, style: 'ring' };
      case 'plasma_pop':
        return { impactAt: 0.21, impactDur: 0.09, secondImpactAt: 0.25, pixStart: 0.22, pixEnd: 0.46, pixMax: 7, punchScale: 0.32, jitterAmp: 8.0, speedLines: 22, style: 'invert' };
      case 'solar_eclipse':
        return { impactAt: 0.05, impactDur: 0.14, pixStart: 0.05, pixEnd: 0.25, pixMax: 5, punchScale: 0.26, jitterAmp: 5.0, speedLines: 18, style: 'ring' };
      case 'origami_fold':
        return { impactAt: 0.04, impactDur: 0.12, pixStart: 0.04, pixEnd: 0.2, pixMax: 4, punchScale: 0.2, jitterAmp: 4.0, speedLines: 12, style: 'slash' };
      case 'quantum_bloom':
        return { impactAt: 0.07, impactDur: 0.13, pixStart: 0.06, pixEnd: 0.24, pixMax: 4.5, punchScale: 0.24, jitterAmp: 3.5, speedLines: 16, style: 'ring' };
      case 'supernova_ring':
        return { impactAt: 0.12, impactDur: 0.15, pixStart: 0.11, pixEnd: 0.36, pixMax: 7, punchScale: 0.34, jitterAmp: 7.5, speedLines: 22, style: 'invert' };
      case 'chain_snap':
        return { impactAt: 0.24, impactDur: 0.15, pixStart: 0.23, pixEnd: 0.42, pixMax: 5.5, punchScale: 0.28, jitterAmp: 7.0, speedLines: 18, style: 'slash' };
      case 'vapor_evap':
        return { impactAt: 0.08, impactDur: 0.13, pixStart: 0.08, pixEnd: 0.34, pixMax: 5, punchScale: 0.18, jitterAmp: 3.5, speedLines: 10, style: 'ring' };
      case 'chrono_rewind':
        return { impactAt: 0.16, impactDur: 0.15, pixStart: 0.14, pixEnd: 0.42, pixMax: 6, punchScale: 0.24, jitterAmp: 5.0, speedLines: 16, style: 'glitch' };
      case 'prism_split':
        return { impactAt: 0.06, impactDur: 0.14, pixStart: 0.07, pixEnd: 0.28, pixMax: 5, punchScale: 0.22, jitterAmp: 4.5, speedLines: 16, style: 'slash' };
      case 'magnetic_rip':
        return { impactAt: 0.26, impactDur: 0.15, pixStart: 0.25, pixEnd: 0.46, pixMax: 6, punchScale: 0.3, jitterAmp: 6.5, speedLines: 18, style: 'invert' };
      case 'crystal_freeze':
        return { impactAt: 0.08, impactDur: 0.14, pixStart: 0.08, pixEnd: 0.28, pixMax: 5, punchScale: 0.22, jitterAmp: 4.5, speedLines: 16, style: 'ring' };
      case 'black_hole':
        return { impactAt: 0.14, impactDur: 0.16, pixStart: 0.13, pixEnd: 0.36, pixMax: 6.5, punchScale: 0.32, jitterAmp: 6.0, speedLines: 20, style: 'ring' };
      case 'meteor_impact':
        return { impactAt: 0.16, impactDur: 0.16, pixStart: 0.15, pixEnd: 0.38, pixMax: 7, punchScale: 0.36, jitterAmp: 9.0, speedLines: 22, style: 'invert' };
      case 'portal_warp':
        return { impactAt: 0.18, impactDur: 0.14, secondImpactAt: 0.34, pixStart: 0.16, pixEnd: 0.44, pixMax: 6, punchScale: 0.26, jitterAmp: 5.0, speedLines: 16, style: 'glitch' };
      case 'rune_seal':
        return { impactAt: 0.22, impactDur: 0.14, pixStart: 0.21, pixEnd: 0.4, pixMax: 5, punchScale: 0.26, jitterAmp: 4.5, speedLines: 18, style: 'ring' };
      case 'liquid_melt':
        return { impactAt: 0.08, impactDur: 0.12, pixStart: 0.08, pixEnd: 0.26, pixMax: 4, punchScale: 0.2, jitterAmp: 3.0, speedLines: 10, style: 'ring' };
      case 'sound_wave':
        return { impactAt: 0.05, impactDur: 0.12, secondImpactAt: 0.24, pixStart: 0.05, pixEnd: 0.36, pixMax: 5, punchScale: 0.28, jitterAmp: 6.5, speedLines: 20, style: 'ring' };
    }
  }

  private renderOrbWithFx(
    ctx: CanvasRenderingContext2D,
    d: DeathRenderContext,
    age: number,
    onLight: boolean,
  ) {
    const prof = this.getOrbImpactProfile(this.orbAnim);
    const px = d.px;
    const py = d.py;
    const ang = d.slashAngle;
    const pal = this.palette;
    const lp = this.getLightAccent(this.orbAnim);

    const easeOutBack = (t: number) => {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    };

    // Determine if currently inside a localized impact frame window
    const inFirst = age >= prof.impactAt && age < prof.impactAt + prof.impactDur;
    const inSecond =
      prof.secondImpactAt !== undefined &&
      age >= prof.secondImpactAt &&
      age < prof.secondImpactAt + prof.impactDur * 0.85;
    const inImpact = inFirst || inSecond;
    const impStart = inSecond && prof.secondImpactAt !== undefined ? prof.secondImpactAt : prof.impactAt;
    const impNorm = inImpact ? clamp((age - impStart) / prof.impactDur, 0, 1) : 0;

    // Expressive anticipation & overshoot tween scale/shake applied ONLY to the orb region
    let tweenScale = 1;
    let shakeX = 0;
    let shakeY = 0;
    if (age < prof.impactAt && prof.impactAt > 0.04) {
      const pre = clamp(age / prof.impactAt, 0, 1);
      // Subtle anticipation squash-pull before detonation
      tweenScale = 1 - Math.sin(pre * Math.PI) * 0.14;
      shakeX = Math.sin(age * 190) * pre * 1.4;
      shakeY = Math.cos(age * 215) * pre * 1.4;
    } else if (age >= prof.impactAt && age < prof.impactAt + 0.42) {
      const post = clamp((age - prof.impactAt) / 0.42, 0, 1);
      const spring = easeOutBack(post);
      tweenScale = 1 + (1 - clamp(spring, 0, 1.35)) * prof.punchScale + (inImpact ? prof.punchScale * 0.55 * (1 - impNorm) : 0);
      const decay = Math.pow(1 - post, 2.2);
      shakeX = Math.sin(age * 210 + 0.7) * prof.jitterAmp * decay;
      shakeY = Math.cos(age * 245 + 1.2) * prof.jitterAmp * decay;
    }

    // Best-moment localized pixelisation strictly inside the orb's own buffer
    let pixBlock = 1;
    if (age >= prof.pixStart && age < prof.pixEnd) {
      const pn = (age - prof.pixStart) / (prof.pixEnd - prof.pixStart);
      if (this.orbAnim === 'chromatic_glitch' || this.orbAnim === 'chrono_rewind') {
        const stepIdx = Math.floor(age * 24) % 4;
        pixBlock = stepIdx === 0 ? prof.pixMax : stepIdx === 1 ? 2 : stepIdx === 2 ? Math.max(2, prof.pixMax * 0.65) : 1;
      } else {
        // Stepped crisp mosaic ramp down to HD
        pixBlock = pn < 0.28 ? prof.pixMax : pn < 0.56 ? Math.max(2, prof.pixMax * 0.62) : pn < 0.82 ? Math.max(2, prof.pixMax * 0.36) : 2;
      }
    }

    // Localized impact frame background disc + spiky speed lines (STRICTLY around the orb, never fullscreen)
    if (inImpact) {
      const flashA = Math.pow(1 - impNorm, 0.75);
      const burstR = PLAYER_RADIUS * (4.6 + (1 - impNorm) * 1.4);
      const hitBg = onLight ? (impNorm < 0.38 ? '#0A0D17' : lp.primary) : impNorm < 0.4 ? '#FFFFFF' : pal.primary;
      const hitLine = onLight ? (impNorm < 0.38 ? '#FFFFFF' : '#0A0D17') : impNorm < 0.4 ? '#050714' : '#FFFFFF';

      ctx.save();
      ctx.translate(px + shakeX, py + shakeY);

      if (prof.style === 'slash') {
        // Directional impact wedge strip cropped around orb
        ctx.rotate(ang);
        ctx.globalAlpha = flashA * 0.92;
        ctx.fillStyle = hitBg;
        ctx.beginPath();
        ctx.moveTo(-burstR * 1.35, 0);
        ctx.lineTo(0, -PLAYER_RADIUS * 1.75 * flashA);
        ctx.lineTo(burstR * 1.35, 0);
        ctx.lineTo(0, PLAYER_RADIUS * 1.75 * flashA);
        ctx.closePath();
        ctx.fill();
      } else if (prof.style === 'glitch') {
        // Compact corrupted offset box flash strictly around orb
        ctx.globalAlpha = flashA * 0.82;
        ctx.fillStyle = onLight ? lp.secondary : '#22D3EE';
        ctx.fillRect(-burstR * 0.92 - 6, -burstR * 0.42, burstR * 1.84, burstR * 0.84);
        ctx.fillStyle = hitBg;
        ctx.fillRect(-burstR * 0.82 + 4, -burstR * 0.32, burstR * 1.64, burstR * 0.64);
      } else {
        // Circular/ring localized anime impact punch disc
        ctx.globalAlpha = flashA * 0.88;
        ctx.fillStyle = hitBg;
        ctx.beginPath();
        ctx.arc(0, 0, PLAYER_RADIUS * (2.6 + (1 - impNorm) * 1.35), 0, TWO_PI);
        ctx.fill();
        ctx.strokeStyle = hitLine;
        ctx.lineWidth = 2.6 * flashA;
        ctx.beginPath();
        ctx.arc(0, 0, PLAYER_RADIUS * (3.15 + impNorm * 1.9), 0, TWO_PI);
        ctx.stroke();
      }

      // Localized spiky radial impact speed lines ONLY around the orb
      ctx.strokeStyle = hitLine;
      ctx.globalAlpha = flashA * 0.95;
      for (let i = 0; i < prof.speedLines; i++) {
        const la = (i / prof.speedLines) * TWO_PI + (inSecond ? 0.22 : 0) + ang * 0.4;
        const inner = PLAYER_RADIUS * (i % 2 === 0 ? 1.55 : 2.15);
        const outer = PLAYER_RADIUS * (i % 3 === 0 ? 5.6 : 4.1) * (0.85 + flashA * 0.35);
        ctx.lineWidth = i % 3 === 0 ? 2.4 : 1.3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(la) * inner, Math.sin(la) * inner);
        ctx.lineTo(Math.cos(la) * outer, Math.sin(la) * outer);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Draw orb animation cleanly into localized offscreen buffer for pixelisation & tweening
    const fx = this.orbFxCanvas;
    const pix = this.orbPixCanvas;
    if (pixBlock > 1.05 && fx && pix) {
      const fCtx = fx.getContext('2d');
      const pCtx = pix.getContext('2d');
      if (fCtx && pCtx) {
        const box = fx.width;
        const half = box * 0.5;
        fCtx.clearRect(0, 0, box, box);
        fCtx.save();
        fCtx.translate(half, half);
        fCtx.scale(tweenScale, tweenScale);
        fCtx.translate(-px, -py);
        this.renderOrbDeathAnim(fCtx, d, age, onLight);
        fCtx.restore();

        // Downscale to crisp mosaic resolution then blit nearest-neighbor strictly over the orb
        const tw = Math.max(14, Math.round(box / pixBlock));
        const th = Math.max(14, Math.round(box / pixBlock));
        pCtx.clearRect(0, 0, tw, th);
        pCtx.imageSmoothingEnabled = false;
        pCtx.drawImage(fx, 0, 0, box, box, 0, 0, tw, th);

        ctx.save();
        ctx.imageSmoothingEnabled = false;
        // Brief chromatic echo split strictly on the orb during impact frames
        if (inImpact && impNorm < 0.65) {
          ctx.globalAlpha = 0.38;
          ctx.drawImage(pix, 0, 0, tw, th, px - half + shakeX - 5, py - half + shakeY, box, box);
          ctx.drawImage(pix, 0, 0, tw, th, px - half + shakeX + 5, py - half + shakeY, box, box);
          ctx.globalAlpha = 1;
        }
        ctx.drawImage(pix, 0, 0, tw, th, px - half + shakeX, py - half + shakeY, box, box);
        ctx.restore();
        return;
      }
    }

    // Crisp HD tweened draw when outside the pixelisation climax window
    ctx.save();
    ctx.translate(px + shakeX, py + shakeY);
    ctx.scale(tweenScale, tweenScale);
    ctx.translate(-px, -py);
    this.renderOrbDeathAnim(ctx, d, age, onLight);
    ctx.restore();

    // Secondary concentric shock ripple echoing right after the primary impact frame
    const ripAge = age - prof.impactAt;
    if (ripAge > 0 && ripAge < 0.72) {
      const rp = ripAge / 0.72;
      const easeR = 1 - Math.pow(1 - rp, 3.2);
      ctx.save();
      ctx.globalAlpha = (1 - rp) * 0.58;
      ctx.strokeStyle = onLight ? lp.secondary : pal.gold;
      ctx.lineWidth = Math.max(0.8, 2.2 * (1 - rp));
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS * (1.8 + easeR * 5.2), 0, TWO_PI);
      ctx.stroke();
      ctx.restore();
    }

    // Subtle floating crystal glint sparkles around the lingering aftermath
    if (age > prof.impactAt + 0.08) {
      const spA = clamp(1 - (age - prof.impactAt) * 0.32, 0.28, 0.9);
      for (let i = 0; i < 4; i++) {
        const p = this.orbPieces[36 + i];
        if (!p) continue;
        const sa = p.angle + age * 0.28;
        const sr = PLAYER_RADIUS * (2.6 + (i % 2) * 1.45) + Math.sin(age * 2.5 + i) * 3;
        const tw = 0.45 + 0.55 * Math.abs(Math.sin(age * 4.2 + p.rot));
        const len = (3.4 + (i % 2) * 2.2) * tw;
        const sx = px + Math.cos(sa) * sr;
        const sy = py + Math.sin(sa) * sr;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(age * 0.5 + i);
        ctx.globalAlpha = spA * tw;
        ctx.fillStyle = onLight ? (i % 2 === 0 ? lp.primary : lp.highlight) : '#FFFFFF';
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const ka = (k / 8) * TWO_PI;
          const kl = k % 2 === 0 ? len : 0.9;
          if (k === 0) ctx.moveTo(Math.cos(ka) * kl, Math.sin(ka) * kl);
          else ctx.lineTo(Math.cos(ka) * kl, Math.sin(ka) * kl);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private getLightAccent(anim: OrbDeathAnim) {
    switch (anim) {
      case 'bisect_slice':
        return { core: '#0B0D17', primary: '#E11D48', secondary: '#0EA5E9', highlight: '#F59E0B' };
      case 'glass_shatter':
        return { core: '#0F172A', primary: '#0284C7', secondary: '#38BDF8', highlight: '#7C3AED' };
      case 'void_implode':
        return { core: '#05070F', primary: '#6D28D9', secondary: '#EC4899', highlight: '#F59E0B' };
      case 'pixel_dissolve':
        return { core: '#111827', primary: '#059669', secondary: '#14B8A6', highlight: '#F59E0B' };
      case 'chromatic_glitch':
        return { core: '#0B0D17', primary: '#E11D48', secondary: '#06B6D4', highlight: '#8B5CF6' };
      case 'ink_splatter':
        return { core: '#09090B', primary: '#DC2626', secondary: '#1E293B', highlight: '#F97316' };
      case 'petal_scatter':
        return { core: '#18181B', primary: '#DB2777', secondary: '#F43F5E', highlight: '#D97706' };
      case 'plasma_pop':
        return { core: '#090D1A', primary: '#2563EB', secondary: '#06B6D4', highlight: '#F59E0B' };
      case 'solar_eclipse':
        return { core: '#05060C', primary: '#EA580C', secondary: '#DC2626', highlight: '#F59E0B' };
      case 'origami_fold':
        return { core: '#0F172A', primary: '#4F46E5', secondary: '#0EA5E9', highlight: '#F43F5E' };
      case 'quantum_bloom':
        return { core: '#0B1120', primary: '#7C3AED', secondary: '#0D9488', highlight: '#D97706' };
      case 'supernova_ring':
        return { core: '#090D18', primary: '#F97316', secondary: '#E11D48', highlight: '#EAB308' };
      case 'chain_snap':
        return { core: '#0F172A', primary: '#475569', secondary: '#DC2626', highlight: '#F59E0B' };
      case 'vapor_evap':
        return { core: '#18181B', primary: '#64748B', secondary: '#EA580C', highlight: '#F59E0B' };
      case 'chrono_rewind':
        return { core: '#0B1020', primary: '#0891B2', secondary: '#4F46E5', highlight: '#D97706' };
      case 'prism_split':
        return { core: '#0A0D17', primary: '#EC4899', secondary: '#06B6D4', highlight: '#EAB308' };
      case 'magnetic_rip':
        return { core: '#090D1A', primary: '#DC2626', secondary: '#2563EB', highlight: '#8B5CF6' };
      case 'crystal_freeze':
        return { core: '#0C4A6E', primary: '#0284C7', secondary: '#38BDF8', highlight: '#6366F1' };
      case 'black_hole':
        return { core: '#05060C', primary: '#D97706', secondary: '#7C3AED', highlight: '#F59E0B' };
      case 'meteor_impact':
        return { core: '#111827', primary: '#EA580C', secondary: '#DC2626', highlight: '#FACC15' };
      case 'portal_warp':
        return { core: '#090D1A', primary: '#0891B2', secondary: '#DB2777', highlight: '#8B5CF6' };
      case 'rune_seal':
        return { core: '#0F172A', primary: '#B45309', secondary: '#DC2626', highlight: '#F59E0B' };
      case 'liquid_melt':
        return { core: '#090D1A', primary: '#10B981', secondary: '#06B6D4', highlight: '#A855F7' };
      case 'sound_wave':
        return { core: '#0A0D17', primary: '#2563EB', secondary: '#E11D48', highlight: '#06B6D4' };
    }
  }

  private renderOrbDeathAnim(
    ctx: CanvasRenderingContext2D,
    d: DeathRenderContext,
    age: number,
    onLight: boolean,
  ) {
    const px = d.px;
    const py = d.py;
    const r = PLAYER_RADIUS;
    const ang = d.slashAngle;
    const pal = this.palette;
    const lightPal = this.getLightAccent(this.orbAnim);
    const pieces = this.orbPieces;
    const anim = this.orbAnim;

    const coreCol = onLight ? lightPal.core : '#FFFFFF';
    const inkCol = onLight ? '#0A0D17' : pal.deep;
    const priCol = onLight ? lightPal.primary : pal.primary;
    const secCol = onLight ? lightPal.secondary : pal.secondary;
    const hiCol = onLight ? lightPal.highlight : pal.gold;
    const contrastCol = onLight ? '#FFFFFF' : '#050714';

    const pickTone = (tone: number): string => {
      if (tone === 0) return coreCol;
      if (tone === 1) return priCol;
      if (tone === 2) return secCol;
      return hiCol;
    };

    const drawGlow = (x: number, y: number, radius: number, alpha: number) => {
      if (alpha <= 0.01) return;
      if (onLight) {
        // Subtle crisp radial halo tint on pure white canvas
        ctx.save();
        ctx.globalAlpha = clamp(alpha * 0.22, 0, 0.26);
        ctx.fillStyle = priCol;
        ctx.beginPath();
        ctx.arc(x, y, radius * 0.72, 0, TWO_PI);
        ctx.fill();
        ctx.restore();
        return;
      }
      if (!this.sprites.whiteBloomCanvas) return;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = clamp(alpha, 0, 1);
      const sz = radius * 2;
      ctx.drawImage(this.sprites.whiteBloomCanvas, x - radius, y - radius, sz, sz);
      ctx.restore();
    };

    const drawMote = (x: number, y: number, radius: number, alpha: number) => {
      if (onLight || !this.sprites.softMoteCanvas || alpha <= 0.01) return;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = clamp(alpha, 0, 1);
      const sz = radius * 2;
      ctx.drawImage(this.sprites.softMoteCanvas, x - radius, y - radius, sz, sz);
      ctx.restore();
    };

    const drawFourStar = (x: number, y: number, len: number, width: number, rot: number, color: string, alpha: number) => {
      if (alpha <= 0.01 || len <= 0.5) return;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const ka = (k / 8) * TWO_PI;
        const kl = k % 2 === 0 ? len : width;
        if (k === 0) ctx.moveTo(Math.cos(ka) * kl, Math.sin(ka) * kl);
        else ctx.lineTo(Math.cos(ka) * kl, Math.sin(ka) * kl);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    ctx.save();

    if (anim === 'bisect_slice') {
      // Dramatic sword-draw katana cleave: wide flash line, recoil halves, crescent wake arcs, tapered spark fan
      const splitP = clamp((age - 0.04) / 0.52, 0, 1);
      const easeOut = 1 - Math.pow(1 - splitP, 3.4);
      const drift = easeOut * (r * 2.55 + 10) + Math.min(age, 2.5) * 2.4;
      const tilt = easeOut * 0.44;
      const nx = -Math.sin(ang);
      const ny = Math.cos(ang);

      // Sweeping full-length blade ribbon flash
      const slashA = clamp(1 - age / 0.95, 0.24, 1);
      drawGlow(px, py, r * (3.8 + easeOut * 1.6), slashA * 0.52);

      // Expanding diagonal crescent shockwaves
      if (age < 0.78) {
        const ringP = 1 - Math.pow(1 - clamp(age / 0.78, 0, 1), 3);
        ctx.save();
        ctx.globalAlpha = (1 - age / 0.78) * 0.85;
        ctx.strokeStyle = secCol;
        ctx.lineWidth = 2.4 * (1 - age / 0.78);
        ctx.beginPath();
        ctx.arc(px, py, r * (1.2 + ringP * 5.2), ang - 0.9, ang + 0.9);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(px, py, r * (1.2 + ringP * 5.2), ang + Math.PI - 0.9, ang + Math.PI + 0.9);
        ctx.stroke();
        ctx.restore();
      }

      // Razor slash line + chromatic echo offset line
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      const bladeLen = age < 0.16 ? r * (6.8 - age * 10) : r * (4.4 + easeOut * 1.1);
      const cutW = age < 0.11 ? 5.2 : 1.9;

      // Chromatic echo slash
      ctx.strokeStyle = secCol;
      ctx.globalAlpha = slashA * 0.6;
      ctx.lineWidth = cutW * 0.85;
      ctx.beginPath();
      ctx.moveTo(-bladeLen * 0.9, 2.2);
      ctx.lineTo(bladeLen * 0.9, 2.2);
      ctx.stroke();

      // Primary glowing tapered diamond slash
      ctx.fillStyle = priCol;
      ctx.globalAlpha = slashA * 0.92;
      ctx.beginPath();
      ctx.moveTo(-bladeLen, 0);
      ctx.lineTo(0, -cutW * 1.45);
      ctx.lineTo(bladeLen, 0);
      ctx.lineTo(0, cutW * 1.45);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = coreCol;
      ctx.globalAlpha = slashA;
      ctx.beginPath();
      ctx.moveTo(-bladeLen * 0.85, 0);
      ctx.lineTo(0, -cutW * 0.62);
      ctx.lineTo(bladeLen * 0.85, 0);
      ctx.lineTo(0, cutW * 0.62);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Brief sharp impact diamond flare at center
      if (age < 0.36) {
        const fa = 1 - age / 0.36;
        drawFourStar(px, py, r * (4.8 * fa + 1.2), 2.4 * fa, ang, hiCol, fa);
        drawFourStar(px, py, r * (3.1 * fa + 0.8), 1.4 * fa, ang + Math.PI * 0.25, coreCol, fa * 0.9);
      }

      // Two clipped halves drifting apart with crisp rims & internal slice glow
      for (let side = -1; side <= 1; side += 2) {
        const hx = px + nx * drift * side;
        const hy = py + ny * drift * side;
        ctx.save();
        ctx.translate(hx, hy);
        ctx.rotate(ang + tilt * side);
        ctx.globalAlpha = clamp(1 - Math.max(0, age - 1.1) * 0.1, 0.78, 1);

        // Trailing slice wake arc
        if (age < 0.55) {
          ctx.strokeStyle = priCol;
          ctx.globalAlpha = (1 - age / 0.55) * 0.45;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, -side * 5, r + 6.5, side > 0 ? 0.15 : Math.PI + 0.15, side > 0 ? Math.PI - 0.15 : TWO_PI - 0.15);
          ctx.stroke();
          ctx.globalAlpha = clamp(1 - Math.max(0, age - 1.1) * 0.1, 0.78, 1);
        }

        // Bold outer arc rim
        ctx.strokeStyle = priCol;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, r + 4.8, side > 0 ? 0 : Math.PI, side > 0 ? Math.PI : TWO_PI);
        ctx.stroke();

        // Main orb hemisphere
        ctx.fillStyle = coreCol;
        ctx.beginPath();
        ctx.arc(0, 0, r, side > 0 ? 0 : Math.PI, side > 0 ? Math.PI : TWO_PI);
        ctx.closePath();
        ctx.fill();

        // Razor bright cut edge
        ctx.strokeStyle = hiCol;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-r - 1.5, 0);
        ctx.lineTo(r + 1.5, 0);
        ctx.stroke();
        ctx.restore();
      }

      // 22 high-velocity spark needles spraying along the cut axis
      const sparkAlpha = clamp(1 - age / 1.05, 0.25, 1);
      for (let i = 0; i < 22; i++) {
        const p = pieces[i];
        const dir = i % 2 === 0 ? ang : ang + Math.PI;
        const a = dir + p.gx * 0.42;
        const dist = (1 - Math.exp(-age * p.drag)) * (p.speed * 0.56);
        const sx = px + Math.cos(a) * dist;
        const sy = py + Math.sin(a) * dist;
        const tail = 5 + sparkAlpha * 13;
        ctx.globalAlpha = sparkAlpha;
        ctx.strokeStyle = pickTone(p.tone);
        ctx.lineWidth = i % 3 === 0 ? 2.4 : 1.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - Math.cos(a) * tail, sy - Math.sin(a) * tail);
        ctx.stroke();
      }
    } else if (anim === 'glass_shatter') {
      // Crystal Voronoi shatter: spiderweb crack freeze -> two-tier tumbling jewel shards + micro-dust
      const ghostA = clamp(0.65 - age * 0.14, 0.24, 0.65);
      ctx.save();
      ctx.globalAlpha = ghostA;
      ctx.strokeStyle = onLight ? 'rgba(15,23,42,0.45)' : 'rgba(255,255,255,0.68)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(px, py, r + 4.5, 0, TWO_PI);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      if (age < 0.13) {
        const cp = age / 0.13;
        const jitterX = Math.sin(age * 240) * 1.6 * cp;
        const jitterY = Math.cos(age * 210) * 1.6 * cp;
        drawGlow(px, py, r * 3.8, 0.72 * (1 - cp * 0.3));

        // Spiderweb cracks shooting past edge
        ctx.fillStyle = coreCol;
        ctx.beginPath();
        ctx.arc(px + jitterX, py + jitterY, r * (1 + cp * 0.16), 0, TWO_PI);
        ctx.fill();

        ctx.strokeStyle = contrastCol;
        ctx.lineWidth = 2;
        for (let i = 0; i < 8; i++) {
          const ca = (i / 8) * TWO_PI + ang * 0.5;
          const reach = r * (0.7 + cp * 1.9);
          ctx.beginPath();
          ctx.moveTo(px + jitterX, py + jitterY);
          ctx.lineTo(px + jitterX + Math.cos(ca + 0.18) * r * 0.55, py + jitterY + Math.sin(ca + 0.18) * r * 0.55);
          ctx.lineTo(px + jitterX + Math.cos(ca) * reach, py + jitterY + Math.sin(ca) * reach);
          ctx.stroke();
        }
        drawFourStar(px, py, r * (2.6 * cp + 0.8), 1.8, 0, hiCol, 0.9);
      } else {
        const dt = age - 0.1;
        drawGlow(px, py, r * 3.2, clamp(0.55 - dt * 0.65, 0, 0.55));

        // Fast crisp pressure ring
        if (dt < 0.65) {
          const rp = 1 - Math.pow(1 - dt / 0.65, 3);
          ctx.globalAlpha = (1 - dt / 0.65) * 0.75;
          ctx.strokeStyle = secCol;
          ctx.lineWidth = 2.6 * (1 - dt / 0.65);
          ctx.beginPath();
          ctx.arc(px, py, r * (1.2 + rp * 5.2), 0, TWO_PI);
          ctx.stroke();
        }

        // 20 faceted jewel shards across two velocity tiers
        for (let i = 0; i < 20; i++) {
          const p = pieces[i];
          const fast = i < 10;
          const dist = (1 - Math.exp(-dt * (fast ? p.drag : p.drag * 1.25))) * (p.speed * (fast ? 0.66 : 0.4)) + r * 0.3;
          const sx = px + Math.cos(p.angle) * dist;
          const sy = py + Math.sin(p.angle) * dist;
          const scale = p.size * (fast ? 1.55 : 2.1);
          const shardA = clamp(1 - Math.max(0, dt - 1.3) * 0.14, 0.42, 1);

          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(p.rot + p.rotSpeed * Math.min(dt, 1.0) * 0.55);
          ctx.globalAlpha = shardA;
          ctx.beginPath();
          for (let v = 0; v < p.verts.length; v++) {
            const vx = p.verts[v].x * scale;
            const vy = p.verts[v].y * scale * p.aspect;
            if (v === 0) ctx.moveTo(vx, vy);
            else ctx.lineTo(vx, vy);
          }
          ctx.closePath();
          const fill = i % 4 === 0 ? coreCol : i % 4 === 1 ? priCol : i % 4 === 2 ? secCol : hiCol;
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.strokeStyle = onLight ? '#0F172A' : '#FFFFFF';
          ctx.lineWidth = onLight ? 1.15 : 1.1;
          ctx.stroke();

          // Inner specular facet highlight line
          ctx.strokeStyle = 'rgba(255,255,255,0.68)';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(p.verts[0].x * scale * 0.6, p.verts[0].y * scale * p.aspect * 0.6);
          ctx.lineTo(0, 0);
          ctx.stroke();
          ctx.restore();
        }

        // Glittering diamond micro-dust
        for (let i = 20; i < 36; i++) {
          const p = pieces[i];
          const dist = (1 - Math.exp(-dt * (p.drag * 0.85))) * (p.speed * 0.72) + r * 0.5;
          drawFourStar(
            px + Math.cos(p.angle) * dist,
            py + Math.sin(p.angle) * dist,
            2.6 + (p.size * 0.65),
            0.9,
            dt * 2 + p.rot,
            i % 2 === 0 ? hiCol : secCol,
            clamp(0.9 - dt * 0.25, 0.3, 0.9),
          );
        }
      }
    } else if (anim === 'void_implode') {
      // Gravitational singularity: spiral suction ribbons -> dark blink -> accretion lens starburst detonation
      if (age < 0.32) {
        const p = age / 0.32;
        const shrink =
          p < 0.24
            ? 1 + (p / 0.24) * 0.38
            : Math.max(0.06, 1.38 * (1 - Math.pow((p - 0.24) / 0.76, 2.3)));

        // 6 swirling logarithmic suction arcs rushing inward
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(age * 18);
        for (let i = 0; i < 6; i++) {
          const a0 = (i / 6) * TWO_PI;
          ctx.strokeStyle = i % 3 === 0 ? coreCol : i % 3 === 1 ? priCol : hiCol;
          ctx.globalAlpha = 0.85 * (1 - p * 0.25);
          ctx.lineWidth = i % 2 === 0 ? 2.6 : 1.7;
          ctx.beginPath();
          ctx.arc(0, 0, r * (4.1 - p * 3.1 + (i % 2) * 0.5), a0, a0 + 1.05);
          ctx.stroke();
        }
        ctx.restore();

        // 18 debris motes dragged straight into the singularity
        for (let i = 0; i < 18; i++) {
          const pc = pieces[i];
          const pull = Math.pow(p, 1.6);
          const dist = r * (4.4 - pull * 4.1) * (0.7 + Math.abs(pc.gx) * 0.35);
          const ma = pc.angle + pull * 2.2;
          ctx.globalAlpha = 0.82;
          ctx.fillStyle = pickTone(pc.tone);
          ctx.beginPath();
          ctx.arc(px + Math.cos(ma) * dist, py + Math.sin(ma) * dist, Math.max(1.2, 2.6 * (1 - pull * 0.5)), 0, TWO_PI);
          ctx.fill();
        }

        // Collapsing hazard ring + white-hot/obsidian core
        ctx.strokeStyle = hiCol;
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.94;
        ctx.beginPath();
        ctx.arc(px, py, r * (3.4 - p * 2.9), 0, TWO_PI);
        ctx.stroke();

        ctx.fillStyle = p > 0.7 ? hiCol : coreCol;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(px, py, r * shrink, 0, TWO_PI);
        ctx.fill();
      } else {
        const post = age - 0.32;
        const popE = 1 - Math.pow(1 - clamp(post / 0.5, 0, 1), 3.2);

        drawGlow(px, py, r * (3.8 + Math.sin(age * 4) * 0.25), clamp(0.75 - post * 0.32, 0.3, 0.75));

        // Relativistic horizontal accretion lens streak
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang * 0.35);
        const streakLen = r * (5.6 - Math.min(post, 0.6) * 1.4);
        ctx.fillStyle = hiCol;
        ctx.globalAlpha = clamp(0.9 - post * 0.35, 0.35, 0.9);
        ctx.beginPath();
        ctx.moveTo(-streakLen, 0);
        ctx.lineTo(0, -3.2);
        ctx.lineTo(streakLen, 0);
        ctx.lineTo(0, 3.2);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = priCol;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 2.9, r * 0.62, 0, 0, TWO_PI);
        ctx.stroke();
        ctx.restore();

        // Double expanding shockwave rings
        const ringA = clamp(1 - post / 0.78, 0, 1);
        if (ringA > 0.02) {
          ctx.globalAlpha = ringA;
          ctx.strokeStyle = hiCol;
          ctx.lineWidth = 3.6 * ringA;
          ctx.beginPath();
          ctx.arc(px, py, r * (1 + popE * 5.8), 0, TWO_PI);
          ctx.stroke();
          ctx.strokeStyle = secCol;
          ctx.lineWidth = 2.2 * ringA;
          ctx.beginPath();
          ctx.arc(px, py, r * (0.9 + popE * 4.1), 0, TWO_PI);
          ctx.stroke();
        }

        // Sharp 8-point starburst behind spinning singularity core
        drawFourStar(px, py, r * (3.8 + (1 - popE) * 4.2), 2.5, post * 0.32, coreCol, clamp(0.95 - post * 0.35, 0.45, 0.95));
        drawFourStar(px, py, r * (2.6 + (1 - popE) * 2.8), 1.8, -post * 0.48 + Math.PI * 0.25, priCol, clamp(0.85 - post * 0.3, 0.4, 0.85));

        // Jet-black singularity disc ringed with crisp photon halo
        ctx.fillStyle = inkCol;
        ctx.beginPath();
        ctx.arc(px, py, r * 0.95, 0, TWO_PI);
        ctx.fill();
        ctx.strokeStyle = hiCol;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(px, py, r * 1.02, 0, TWO_PI);
        ctx.stroke();
        ctx.strokeStyle = onLight ? priCol : '#FFFFFF';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(px, py, r * 1.65, post * 1.2, post * 1.2 + TWO_PI);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (anim === 'pixel_dissolve') {
      // Sweeping diagonal voxel cascade with pop-scale cubes, scan echoes & corner brackets
      const step = 3.2;
      const halfCells = Math.ceil(r / step);
      let idx = 0;

      // Dotted ghost ring + corner reticle brackets
      const frameR = r + 14 + clamp(age, 0, 0.5) * 26;
      ctx.save();
      ctx.globalAlpha = clamp(0.65 - age * 0.14, 0.28, 0.65);
      ctx.strokeStyle = priCol;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.arc(px, py, r + 4, 0, TWO_PI);
      ctx.stroke();
      ctx.setLineDash([]);

      // 4 crisp corner brackets framing disintegration zone
      ctx.strokeStyle = coreCol;
      ctx.lineWidth = 1.8;
      const bL = 7;
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(px + sx * frameR, py + sy * (frameR - bL));
          ctx.lineTo(px + sx * frameR, py + sy * frameR);
          ctx.lineTo(px + sx * (frameR - bL), py + sy * frameR);
          ctx.stroke();
        }
      }
      ctx.restore();

      for (let gx = -halfCells; gx <= halfCells; gx++) {
        for (let gy = -halfCells; gy <= halfCells; gy++) {
          const ox = gx * step;
          const oy = gy * step;
          if (ox * ox + oy * oy > (r + 1.4) * (r + 1.4)) continue;
          const p = pieces[idx % pieces.length];
          idx++;
          const diagOrder = ((gx + gy) / (halfCells * 2) + 1) * 0.14;
          const localAge = Math.max(0, age - diagOrder - p.delay * 0.6);
          const moveP = clamp(localAge / 0.9, 0, 1);
          const ease = 1 - Math.pow(1 - moveP, 2.7);
          const driftX = ox + Math.cos(p.angle) * ease * (26 + p.speed * 0.28);
          const driftY = oy + Math.sin(p.angle) * ease * (20 + p.speed * 0.24) - ease * (24 + p.size * 3.8);
          const popScale = moveP > 0 && moveP < 0.22 ? 1.55 : 1 - ease * 0.28;
          const vSize = Math.max(2, step * popScale);
          const alpha = clamp(1 - Math.max(0, moveP - 0.6) * 1.15, 0.28, 1);

          // Tiny echo trail rectangle for moving voxels
          if (moveP > 0.08 && moveP < 0.72) {
            ctx.globalAlpha = alpha * 0.35;
            ctx.fillStyle = secCol;
            ctx.fillRect(
              Math.round(px + driftX - vSize * 0.5),
              Math.round(py + driftY + 5 - vSize * 0.5),
              Math.max(1.5, Math.round(vSize * 0.8)),
              Math.max(1.5, Math.round(vSize * 0.8)),
            );
          }

          ctx.globalAlpha = alpha;
          ctx.fillStyle = moveP < 0.14 ? hiCol : moveP < 0.42 ? priCol : pickTone(p.tone);
          ctx.fillRect(
            Math.round(px + driftX - vSize * 0.5),
            Math.round(py + driftY - vSize * 0.5),
            Math.round(vSize),
            Math.round(vSize),
          );
        }
      }
      drawGlow(px, py, r * 2.8, clamp(0.45 - age * 0.38, 0, 0.45));
    } else if (anim === 'chromatic_glitch') {
      // Violent 11-slice stepped signal tear, jagged horizontal glitch bars, RGB split halos & corrupted reticles
      const steppedT = Math.floor(age * 24) / 24;
      const chaos = clamp(1 - steppedT / 0.95, 0.28, 1);
      const bands = 11;
      const bandH = (r * 2.6) / bands;

      // Triple RGB offset ghost rings
      ctx.save();
      ctx.globalAlpha = 0.65 * (0.55 + 0.45 * Math.sin(steppedT * 38));
      ctx.strokeStyle = secCol;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(px - 8 * chaos, py - 2 * chaos, r + 5, 0, TWO_PI);
      ctx.stroke();
      ctx.strokeStyle = priCol;
      ctx.beginPath();
      ctx.arc(px + 8 * chaos, py + 2 * chaos, r + 5, 0, TWO_PI);
      ctx.stroke();
      ctx.restore();

      for (let b = 0; b < bands; b++) {
        const y0 = py - r * 1.3 + b * bandH;
        const p = pieces[b];
        const flicker = Math.sin(steppedT * 46 + b * 2.9);
        const shift = (p.gx * 24 + flicker * 18) * chaos;
        const gap = Math.abs(flicker) > 0.88 && age < 0.6 ? 0.28 : 1;

        for (let pass = 0; pass < 3; pass++) {
          const dx = pass === 0 ? -6.5 * chaos : pass === 1 ? 6.5 * chaos : 0;
          ctx.save();
          ctx.beginPath();
          ctx.rect(px - r * 5.5, y0, r * 11, bandH - 0.5);
          ctx.clip();
          ctx.globalAlpha = (pass === 2 ? 0.96 : 0.72) * gap;
          ctx.fillStyle = pass === 0 ? secCol : pass === 1 ? priCol : coreCol;
          ctx.beginPath();
          ctx.arc(px + shift + dx, py, r * 1.04, 0, TWO_PI);
          ctx.fill();
          ctx.restore();
        }
      }

      // Full-width horizontal tear bars & digital signal dashes
      for (let i = 0; i < 16; i++) {
        const p = pieces[11 + i];
        const side = i % 2 === 0 ? 1 : -1;
        const bw = 10 + p.size * 5.8 * (0.45 + 0.55 * chaos);
        const bx = px + side * (r * 0.6 + Math.abs(p.gx) * 44 * (0.35 + 0.65 * chaos)) - (side < 0 ? bw : 0);
        const by = py + p.gy * r * 2.4;
        ctx.globalAlpha = 0.84 * (0.45 + 0.55 * Math.cos(steppedT * 32 + i * 1.3));
        ctx.fillStyle = i % 4 === 0 ? secCol : i % 4 === 1 ? priCol : i % 4 === 2 ? hiCol : coreCol;
        ctx.fillRect(bx, by, bw, i < 5 ? 3.2 : 1.9);
      }
    } else if (anim === 'ink_splatter') {
      // Calligraphic sumi-e burst: explosive crowned splash core + 28 tapered brush whip-streaks & droplets
      const splatE = 1 - Math.pow(1 - clamp(age / 0.32, 0, 1), 3.6);
      const nx = Math.cos(ang);
      const ny = Math.sin(ang);

      // Wide outer accent aura ring on initial slap
      if (age < 0.5) {
        const rp = 1 - Math.pow(1 - age / 0.5, 3);
        ctx.globalAlpha = (1 - age / 0.5) * 0.65;
        ctx.strokeStyle = priCol;
        ctx.lineWidth = 3 * (1 - age / 0.5);
        ctx.beginPath();
        ctx.arc(px, py, r * (1.2 + rp * 4.4), 0, TWO_PI);
        ctx.stroke();
      }

      // 28 outward brush whip-streaks & stuck droplets
      for (let i = 0; i < 28; i++) {
        const p = pieces[i];
        const biasAngle = i < 12 ? ang + p.gx * 0.9 : p.angle;
        const travel = (1 - Math.exp(-age * (p.drag + 1.5))) * (r * 1.65 + p.speed * 0.44);
        const dx = px + Math.cos(biasAngle) * travel + nx * splatE * 5;
        const dy = py + Math.sin(biasAngle) * travel + ny * splatE * 5;
        const dropR = Math.max(1.5, p.size * (0.55 + 0.35 * splatE));

        if (i < 16) {
          ctx.strokeStyle = i % 3 === 0 ? coreCol : i % 3 === 1 ? priCol : inkCol;
          ctx.lineWidth = dropR * 0.95;
          ctx.lineCap = 'round';
          ctx.globalAlpha = 0.92;
          ctx.beginPath();
          ctx.moveTo(px + Math.cos(biasAngle) * travel * 0.28, py + Math.sin(biasAngle) * travel * 0.28);
          ctx.lineTo(dx, dy);
          ctx.stroke();
        }
        ctx.globalAlpha = 0.96;
        ctx.fillStyle = i % 5 === 0 ? hiCol : i % 3 === 0 ? priCol : coreCol;
        ctx.beginPath();
        ctx.arc(dx, dy, dropR, 0, TWO_PI);
        ctx.fill();
      }

      // Layered irregular crowned ink pool core
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.scale(1 + splatE * 0.85, 1 - splatE * 0.14);
      ctx.fillStyle = priCol;
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TWO_PI;
        const lobe = r * (0.95 + 0.62 * Math.abs(Math.sin(i * 2.7 + 0.5)) * splatE);
        if (i === 0) ctx.moveTo(Math.cos(a) * lobe, Math.sin(a) * lobe);
        else ctx.lineTo(Math.cos(a) * lobe, Math.sin(a) * lobe);
      }
      ctx.closePath();
      ctx.fill();

      ctx.scale(0.76, 0.76);
      ctx.fillStyle = inkCol;
      ctx.fill();
      // Specular liquid glint arcs
      ctx.strokeStyle = 'rgba(255,255,255,0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.65, -2.3, -1.1);
      ctx.stroke();
      ctx.restore();
    } else if (anim === 'petal_scatter') {
      // Blossom cyclone: twin-spiral wind ribbons + 28 fluttering layered petals + inner midribs
      const swirlRingA = clamp(0.75 - age * 0.2, 0.24, 0.75);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(age * 0.65);
      ctx.globalAlpha = swirlRingA;
      for (let s = 0; s < 2; s++) {
        ctx.strokeStyle = s === 0 ? priCol : hiCol;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let k = 0; k <= 24; k++) {
          const frac = k / 24;
          const ra = s * Math.PI + frac * Math.PI * 1.45;
          const rr = r * (0.8 + frac * (3.6 + Math.min(age, 1.2) * 1.8));
          if (k === 0) ctx.moveTo(Math.cos(ra) * rr, Math.sin(ra) * rr);
          else ctx.lineTo(Math.cos(ra) * rr, Math.sin(ra) * rr);
        }
        ctx.stroke();
      }
      ctx.restore();

      drawGlow(px, py, r * 3.1, clamp(0.55 - age * 0.35, 0.12, 0.55));

      for (let i = 0; i < 28; i++) {
        const p = pieces[i];
        const tLocal = Math.max(0, age - p.delay * 0.55);
        const breeze = 1 - Math.exp(-tLocal * 1.42);
        const swirlAng = p.angle + breeze * p.swirl * 1.18;
        const dist = breeze * (r * 3.2 + p.speed * 0.38) + tLocal * 6;
        const wx = px + Math.cos(swirlAng) * dist;
        const wy = py + Math.sin(swirlAng) * dist + Math.sin(age * 3.5 + p.rot) * 6 - tLocal * 4;
        const sz = p.size * (i < 10 ? 1.85 : 1.25);
        const flutter = 0.44 + 0.56 * Math.abs(Math.cos(age * 4.4 + p.rot));

        drawMote(wx, wy, sz * 1.9, 0.28);
        ctx.save();
        ctx.translate(wx, wy);
        ctx.rotate(p.rot + age * p.rotSpeed * 0.34);
        ctx.scale(1, flutter);
        ctx.globalAlpha = clamp(1 - Math.max(0, age - 1.6) * 0.12, 0.45, 0.98);
        const fill = i % 4 === 0 ? priCol : i % 4 === 1 ? secCol : i % 4 === 2 ? hiCol : coreCol;
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(0, -sz);
        ctx.quadraticCurveTo(sz * 0.92, -sz * 0.1, 0, sz * 1.35);
        ctx.quadraticCurveTo(-sz * 0.92, -sz * 0.1, 0, -sz);
        ctx.closePath();
        ctx.fill();
        // Crisp inner petal midrib vein
        ctx.strokeStyle = onLight ? 'rgba(255,255,255,0.68)' : 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(0, -sz * 0.72);
        ctx.lineTo(0, sz * 0.95);
        ctx.stroke();
        ctx.restore();
      }
    } else if (anim === 'plasma_pop') {
      // Arc-reactor overload: swelling shudder with 7 branching lightning bolts -> triple shockwave + 30 pin-sparks
      if (age < 0.25) {
        const p = age / 0.25;
        const swell = 1 + p * 0.72;
        const jx = Math.sin(age * 195) * 3.1 * p;
        const jy = Math.cos(age * 225) * 3.1 * p;

        drawGlow(px + jx, py + jy, r * (3.2 + p * 2.5), 0.52 + p * 0.45);
        ctx.fillStyle = p > 0.72 ? hiCol : coreCol;
        ctx.beginPath();
        ctx.arc(px + jx, py + jy, r * swell, 0, TWO_PI);
        ctx.fill();
        ctx.strokeStyle = priCol;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(px + jx, py + jy, r * swell + 2.8, 0, TWO_PI);
        ctx.stroke();

        // 7 branching zigzag Tesla bolts crawling out
        for (let i = 0; i < 7; i++) {
          const baseA = (i / 7) * TWO_PI + age * 24;
          ctx.strokeStyle = i % 2 === 0 ? priCol : secCol;
          ctx.lineWidth = 2.1;
          ctx.beginPath();
          for (let s = 0; s <= 5; s++) {
            const sr = r * swell + s * 6.2;
            const sa = baseA + (s % 2 === 0 ? 0.18 : -0.18);
            const sx = px + jx + Math.cos(sa) * sr;
            const sy = py + jy + Math.sin(sa) * sr;
            if (s === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
        }
      } else {
        const post = age - 0.25;
        const e = 1 - Math.pow(1 - clamp(post / 0.54, 0, 1), 3.3);

        // Triple concentric plasma shockwave shells
        const shellA = clamp(1 - post / 0.85, 0, 1);
        if (shellA > 0.02) {
          ctx.globalAlpha = shellA;
          ctx.strokeStyle = coreCol;
          ctx.lineWidth = 4.8 * shellA;
          ctx.beginPath();
          ctx.arc(px, py, r * (1.2 + e * 6.4), 0, TWO_PI);
          ctx.stroke();
          ctx.strokeStyle = priCol;
          ctx.lineWidth = 3.1 * shellA;
          ctx.beginPath();
          ctx.arc(px, py, r * (1.0 + e * 4.8), 0, TWO_PI);
          ctx.stroke();
          ctx.strokeStyle = secCol;
          ctx.lineWidth = 2 * shellA;
          ctx.beginPath();
          ctx.arc(px, py, r * (0.9 + e * 3.4), 0, TWO_PI);
          ctx.stroke();
        }

        // Charred pulsing filament core + residual jumping arcs
        drawGlow(px, py, r * 2.8, clamp(0.5 - post * 0.2, 0.22, 0.5));
        ctx.strokeStyle = priCol;
        ctx.lineWidth = 2.4;
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        ctx.arc(px, py, r * 1.05, 0, TWO_PI);
        ctx.stroke();
        ctx.strokeStyle = hiCol;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(px, py, r * 0.68, post * 1.5, post * 1.5 + TWO_PI);
        ctx.stroke();
        ctx.setLineDash([]);

        // 30 blazing electric pin-sparks
        for (let i = 0; i < 30; i++) {
          const p = pieces[i];
          const dist = r * 0.95 + (1 - Math.exp(-post * (p.drag + 0.95))) * (p.speed * 0.68);
          const sx = px + Math.cos(p.angle) * dist;
          const sy = py + Math.sin(p.angle) * dist;
          const tail = 4 + clamp(1 - post / 0.9, 0, 1) * 14;
          ctx.globalAlpha = clamp(1 - Math.max(0, post - 1.1) * 0.2, 0.36, 1);
          ctx.strokeStyle = pickTone(p.tone);
          ctx.lineWidth = i % 3 === 0 ? 2.2 : 1.4;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx - Math.cos(p.angle) * tail, sy - Math.sin(p.angle) * tail);
          ctx.stroke();
        }
      }
    } else if (anim === 'solar_eclipse') {
      // NEW: Total Eclipse — jet-black corona moon, 18 solar flare rays, sweeping prominences & diamond-ring glint
      const e = 1 - Math.pow(1 - clamp(age / 0.55, 0, 1), 3);
      const flareScale = 1 + e * 0.55;
      const raySpin = age * 0.22;

      drawGlow(px, py, r * 4.4, clamp(0.72 - age * 0.14, 0.32, 0.72));

      // Expanding totality wave
      if (age < 0.9) {
        const tp = 1 - Math.pow(1 - age / 0.9, 3);
        ctx.globalAlpha = (1 - age / 0.9) * 0.85;
        ctx.strokeStyle = hiCol;
        ctx.lineWidth = 3.2 * (1 - age / 0.9);
        ctx.beginPath();
        ctx.arc(px, py, r * (1.2 + tp * 5.8), 0, TWO_PI);
        ctx.stroke();
      }

      // 18 sweeping tapered corona rays around the eclipse disc
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(raySpin);
      for (let i = 0; i < 18; i++) {
        const ra = (i / 18) * TWO_PI;
        const p = pieces[i];
        const rayLen = r * (i % 3 === 0 ? 4.4 : i % 2 === 0 ? 3.2 : 2.3) * flareScale * (0.85 + Math.sin(age * 3 + p.rot) * 0.15);
        const halfW = i % 3 === 0 ? 0.14 : 0.085;
        ctx.fillStyle = i % 3 === 0 ? hiCol : i % 2 === 0 ? priCol : secCol;
        ctx.globalAlpha = clamp(0.88 - age * 0.1, 0.5, 0.88);
        ctx.beginPath();
        ctx.moveTo(Math.cos(ra - halfW) * r * 1.15, Math.sin(ra - halfW) * r * 1.15);
        ctx.lineTo(Math.cos(ra) * rayLen, Math.sin(ra) * rayLen);
        ctx.lineTo(Math.cos(ra + halfW) * r * 1.15, Math.sin(ra + halfW) * r * 1.15);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Blazing chromosphere ring + jet-black moon disc
      ctx.strokeStyle = hiCol;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.arc(px, py, r * 1.38, 0, TWO_PI);
      ctx.stroke();
      ctx.strokeStyle = priCol;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(px, py, r * 1.56, 0, TWO_PI);
      ctx.stroke();

      ctx.fillStyle = inkCol;
      ctx.beginPath();
      ctx.arc(px, py, r * 1.28, 0, TWO_PI);
      ctx.fill();

      // Sweeping orbital crescent halo
      ctx.strokeStyle = onLight ? priCol : '#FFFFFF';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, r * 2.25, -Math.PI * 0.72 + age * 0.3, Math.PI * 0.18 + age * 0.3);
      ctx.stroke();

      // Iconic diamond-ring lens glint on rim
      const da = -Math.PI * 0.25 + clamp(age * 0.16, 0, 0.35);
      const dx = px + Math.cos(da) * r * 1.36;
      const dy = py + Math.sin(da) * r * 1.36;
      drawFourStar(dx, dy, r * (2.6 + Math.sin(age * 5) * 0.45), 2.3, 0, onLight ? hiCol : '#FFFFFF', 0.96);
      drawFourStar(dx, dy, r * 1.5, 1.4, Math.PI * 0.25, priCol, 0.85);
    } else if (anim === 'origami_fold') {
      // NEW: Kinetic Origami — flattens along crease cross, unfolds into 16 crisp duo-tone paper shards spiraling out
      const creaseE = 1 - Math.pow(1 - clamp(age / 0.68, 0, 1), 3);

      // Hairline crease guide lines radiating from center
      ctx.save();
      ctx.globalAlpha = clamp(0.65 - age * 0.16, 0.22, 0.65);
      ctx.strokeStyle = onLight ? 'rgba(15,23,42,0.3)' : 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([3, 4]);
      for (let i = 0; i < 6; i++) {
        const ca = (i / 6) * TWO_PI + ang * 0.25;
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(ca) * r * 0.6, py + Math.sin(ca) * r * 0.6);
        ctx.lineTo(px + Math.cos(ca) * r * (2.4 + creaseE * 3.2), py + Math.sin(ca) * r * (2.4 + creaseE * 3.2));
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();

      // 16 faceted duo-tone folded paper triangles/kites catching light & shadow
      for (let i = 0; i < 16; i++) {
        const p = pieces[i];
        const tLocal = Math.max(0, age - p.delay * 0.48);
        const glide = 1 - Math.exp(-tLocal * 1.75);
        const sa = p.angle + glide * p.swirl * 0.55;
        const dist = glide * (r * 3.4 + p.speed * 0.36) + tLocal * 5;
        const ox = px + Math.cos(sa) * dist;
        const oy = py + Math.sin(sa) * dist;
        const sz = (i < 8 ? 10 : 7.2) + p.size * 0.8;
        const foldFlap = 0.38 + 0.62 * Math.abs(Math.cos(age * 3.4 + p.rot));

        ctx.save();
        ctx.translate(ox, oy);
        ctx.rotate(sa + Math.PI * 0.5 + Math.sin(age * 2.5 + p.rot) * 0.25);
        ctx.scale(foldFlap, 1);
        ctx.globalAlpha = clamp(1 - Math.max(0, age - 1.5) * 0.1, 0.5, 1);

        // Left lit facet
        ctx.fillStyle = i % 3 === 0 ? (onLight ? '#E2E8F0' : '#FFFFFF') : i % 3 === 1 ? priCol : secCol;
        ctx.beginPath();
        ctx.moveTo(0, -sz);
        ctx.lineTo(-sz * 0.72, sz * 0.55);
        ctx.lineTo(0, sz * 0.15);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = onLight ? '#0F172A' : '#FFFFFF';
        ctx.lineWidth = 0.9;
        ctx.stroke();

        // Right shaded fold facet
        ctx.fillStyle = i % 3 === 0 ? coreCol : i % 3 === 1 ? inkCol : hiCol;
        ctx.beginPath();
        ctx.moveTo(0, -sz);
        ctx.lineTo(sz * 0.72, sz * 0.55);
        ctx.lineTo(0, sz * 0.15);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    } else if (anim === 'quantum_bloom') {
      // NEW: Sacred-geometry lotus nova — 3 counter-rotating petal/blade rings, compass ring & constellation nodes
      const pop = 1 - Math.pow(1 - clamp(age / 0.62, 0, 1), 3.2);
      const breathe = 1 + Math.sin(age * 2.4) * 0.04;
      const outerR = r * (0.9 + pop * 3.8) * breathe;
      const innerR = r * (0.6 + pop * 2.35) * breathe;

      // Expanding harmonic ripple rings
      for (let w = 0; w < 2; w++) {
        const wa = clamp(0.75 - (age - w * 0.18) * 0.45, 0.14, 0.75);
        if (age > w * 0.18) {
          ctx.save();
          ctx.globalAlpha = wa;
          ctx.strokeStyle = w === 0 ? priCol : secCol;
          ctx.lineWidth = w === 0 ? 1.8 : 1.2;
          ctx.beginPath();
          ctx.arc(px, py, outerR * (1.12 + w * 0.25), 0, TWO_PI);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Outer tier: 6 sweeping pointed lotus petals
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(age * 0.28);
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate((i / 6) * TWO_PI);
        ctx.globalAlpha = clamp(0.9 - age * 0.06, 0.55, 0.9);
        ctx.fillStyle = i % 2 === 0 ? priCol : secCol;
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.4);
        ctx.quadraticCurveTo(outerR * 0.36, -outerR * 0.55, 0, -outerR);
        ctx.quadraticCurveTo(-outerR * 0.36, -outerR * 0.55, 0, -r * 0.4);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = onLight ? coreCol : '#FFFFFF';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // Middle tier: 8 crisp counter-rotating diamond blades
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-age * 0.45);
      for (let i = 0; i < 8; i++) {
        ctx.save();
        ctx.rotate((i / 8) * TWO_PI);
        ctx.fillStyle = i % 2 === 0 ? coreCol : hiCol;
        ctx.globalAlpha = 0.92;
        ctx.beginPath();
        ctx.moveTo(0, -innerR * 0.32);
        ctx.lineTo(innerR * 0.18, -innerR * 0.68);
        ctx.lineTo(0, -innerR);
        ctx.lineTo(-innerR * 0.18, -innerR * 0.68);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // 6 orbiting constellation micro-nodes connected by hairline tethers
      const nodeRing = outerR * 1.24;
      ctx.save();
      ctx.strokeStyle = onLight ? 'rgba(15,23,42,0.28)' : 'rgba(255,255,255,0.42)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) {
        const na = (i / 6) * TWO_PI + age * 0.38;
        const nx = px + Math.cos(na) * nodeRing;
        const ny = py + Math.sin(na) * nodeRing;
        if (i === 0) ctx.moveTo(nx, ny);
        else ctx.lineTo(nx, ny);
      }
      ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const na = (i / 6) * TWO_PI + age * 0.38;
        const nx = px + Math.cos(na) * nodeRing;
        const ny = py + Math.sin(na) * nodeRing;
        ctx.fillStyle = i % 2 === 0 ? hiCol : priCol;
        ctx.beginPath();
        ctx.arc(nx, ny, 3.2, 0, TWO_PI);
        ctx.fill();
        drawFourStar(nx, ny, 6.2, 1.1, age, coreCol, 0.85);
      }
      ctx.restore();

      // Crisp jewel center core
      drawGlow(px, py, r * 2.4, 0.55);
      ctx.fillStyle = onLight ? '#FFFFFF' : '#050714';
      ctx.beginPath();
      ctx.arc(px, py, r * 0.58, 0, TWO_PI);
      ctx.fill();
      ctx.strokeStyle = hiCol;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    } else if (anim === 'supernova_ring') {
      // NEW 12: Tilted 3D double equatorial shock-rings + blazing cross-flare + 28 flaring nebula sparks
      if (age < 0.13) {
        const cp = age / 0.13;
        drawGlow(px, py, r * (2.6 + cp * 2.4), 0.65);
        ctx.fillStyle = cp > 0.7 ? hiCol : coreCol;
        ctx.beginPath();
        ctx.arc(px, py, r * (1 - cp * 0.36), 0, TWO_PI);
        ctx.fill();
        ctx.strokeStyle = priCol;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(px, py, r * (1.8 - cp * 0.8), 0, TWO_PI);
        ctx.stroke();
      } else {
        const post = age - 0.13;
        const e = 1 - Math.pow(1 - clamp(post / 0.68, 0, 1), 3.3);
        drawGlow(px, py, r * 4.4, clamp(0.75 - post * 0.25, 0.25, 0.75));

        // Double tilted 3D shockwave ellipses
        for (let tIdx = 0; tIdx < 2; tIdx++) {
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(ang + (tIdx === 0 ? -0.35 : 0.62));
          ctx.globalAlpha = clamp(0.95 - post * 0.2, 0.45, 0.95);
          ctx.strokeStyle = tIdx === 0 ? priCol : secCol;
          ctx.lineWidth = tIdx === 0 ? 4.2 : 2.8;
          ctx.beginPath();
          ctx.ellipse(0, 0, r * (1.3 + e * 5.2), r * (0.45 + e * 1.65), 0, 0, TWO_PI);
          ctx.stroke();
          ctx.strokeStyle = hiCol;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.ellipse(0, 0, r * (1.1 + e * 4.4), r * (0.35 + e * 1.3), 0, 0, TWO_PI);
          ctx.stroke();
          ctx.restore();
        }

        // Blazing supernova cross-flare
        drawFourStar(px, py, r * (3.8 + (1 - e) * 3.8), 2.8, age * 0.18, hiCol, clamp(0.95 - post * 0.3, 0.45, 0.95));
        drawFourStar(px, py, r * (2.5 + (1 - e) * 2.4), 1.7, -age * 0.28 + Math.PI * 0.25, coreCol, 0.9);

        // 28 flaring ember arcs radiating outward
        for (let i = 0; i < 28; i++) {
          const p = pieces[i];
          const dist = (1 - Math.exp(-post * (p.drag * 0.95))) * (r * 1.8 + p.speed * 0.56);
          const ex = px + Math.cos(p.angle) * dist;
          const ey = py + Math.sin(p.angle) * dist;
          ctx.globalAlpha = clamp(1 - Math.max(0, post - 1.2) * 0.16, 0.38, 1);
          ctx.fillStyle = pickTone(p.tone);
          ctx.beginPath();
          ctx.arc(ex, ey, Math.max(1.4, p.size * 0.72), 0, TWO_PI);
          ctx.fill();
        }
      }
    } else if (anim === 'chain_snap') {
      // NEW 13: Interlocking cross-chains rattle taut under tension -> violently snap & fling spinning links
      const snapAt = 0.24;
      if (age < snapAt) {
        const tp = age / snapAt;
        const rattleX = Math.sin(age * 210) * tp * 2.4;
        const rattleY = Math.cos(age * 240) * tp * 2.4;
        ctx.fillStyle = coreCol;
        ctx.beginPath();
        ctx.arc(px + rattleX, py + rattleY, r * (1 + tp * 0.18), 0, TWO_PI);
        ctx.fill();

        // Crossed tension chain links wrapping around orb
        for (let c = 0; c < 2; c++) {
          ctx.save();
          ctx.translate(px + rattleX, py + rattleY);
          ctx.rotate(ang + (c === 0 ? 0.65 : -0.65));
          for (let l = -3; l <= 3; l++) {
            const lx = l * 9.5;
            ctx.strokeStyle = Math.abs(l) <= 1 ? hiCol : priCol;
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.ellipse(lx, 0, 5.5, l % 2 === 0 ? 3.2 : 1.5, 0, 0, TWO_PI);
            ctx.stroke();
          }
          ctx.restore();
        }
      } else {
        const post = age - snapAt;
        drawGlow(px, py, r * 3.4, clamp(0.65 - post * 0.45, 0.18, 0.65));

        // Central fractured anchor mark
        ctx.strokeStyle = secCol;
        ctx.lineWidth = 2.2;
        ctx.globalAlpha = clamp(0.9 - post * 0.35, 0.32, 0.9);
        ctx.beginPath();
        ctx.arc(px, py, r * (0.9 + Math.min(post, 0.5) * 1.4), 0, TWO_PI);
        ctx.stroke();

        // 16 spinning broken chain links flung outward
        for (let i = 0; i < 16; i++) {
          const p = pieces[i];
          const dist = (1 - Math.exp(-post * (p.drag * 0.95))) * (r * 1.6 + p.speed * 0.54);
          const lx = px + Math.cos(p.angle) * dist;
          const ly = py + Math.sin(p.angle) * dist;
          ctx.save();
          ctx.translate(lx, ly);
          ctx.rotate(p.rot + post * p.rotSpeed * 0.7);
          ctx.globalAlpha = clamp(1 - Math.max(0, post - 1.3) * 0.14, 0.45, 1);
          ctx.strokeStyle = i % 3 === 0 ? coreCol : i % 3 === 1 ? priCol : secCol;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.ellipse(0, 0, 7.2, 3.8, 0, i % 2 === 0 ? 0.3 : 0, i % 2 === 0 ? TWO_PI - 0.3 : TWO_PI);
          ctx.stroke();
          ctx.restore();
        }

        // 14 hot metallic spark needles
        for (let i = 16; i < 30; i++) {
          const p = pieces[i];
          const dist = (1 - Math.exp(-post * (p.drag + 0.6))) * (r * 2 + p.speed * 0.62);
          const sx = px + Math.cos(p.angle) * dist;
          const sy = py + Math.sin(p.angle) * dist;
          ctx.globalAlpha = clamp(1 - post * 0.9, 0.25, 1);
          ctx.strokeStyle = hiCol;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx - Math.cos(p.angle) * 9, sy - Math.sin(p.angle) * 9);
          ctx.stroke();
        }
      }
    } else if (anim === 'vapor_evap') {
      // NEW 14: Superheated evaporation — boiling scorch ring + rising layered geometric smoke puffs & steam ribbons
      const boil = clamp(age / 0.5, 0, 1);

      // Scorch base ring lingering beneath rising vapor
      ctx.strokeStyle = secCol;
      ctx.lineWidth = 2.2;
      ctx.globalAlpha = clamp(0.85 - age * 0.2, 0.28, 0.85);
      ctx.beginPath();
      ctx.ellipse(px, py + r * 0.65, r * (1.3 + boil * 0.85), r * 0.38, 0, 0, TWO_PI);
      ctx.stroke();

      // 18 rising expanding geometric smoke puffs drifting upward
      for (let i = 0; i < 18; i++) {
        const p = pieces[i];
        const tLoc = Math.max(0, age - p.delay * 0.7);
        const rise = tLoc * (28 + p.speed * 0.24);
        const sway = Math.sin(age * 3.8 + p.rot) * (8 + tLoc * 14);
        const vx = px + p.gx * r * 1.4 + sway;
        const vy = py - rise + p.gy * r * 0.6;
        const puffR = Math.max(2.5, (p.size * 1.1 + tLoc * 12) * clamp(1 - tLoc * 0.22, 0.35, 1));
        ctx.globalAlpha = clamp(0.82 - tLoc * 0.3, 0.16, 0.82);
        ctx.fillStyle = i % 3 === 0 ? coreCol : i % 3 === 1 ? priCol : secCol;
        ctx.beginPath();
        ctx.arc(vx, vy, puffR, 0, TWO_PI);
        ctx.fill();
        ctx.strokeStyle = onLight ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // 4 curled rising steam ribbons
      ctx.lineCap = 'round';
      for (let s = 0; s < 4; s++) {
        const baseX = px + (s - 1.5) * 9;
        ctx.strokeStyle = s % 2 === 0 ? hiCol : priCol;
        ctx.lineWidth = 1.8;
        ctx.globalAlpha = clamp(0.85 - age * 0.25, 0.22, 0.85);
        ctx.beginPath();
        for (let k = 0; k <= 12; k++) {
          const frac = k / 12;
          const sy = py - frac * (r * 4.8 + age * 18);
          const sx = baseX + Math.sin(frac * 5.2 - age * 4.5 + s) * 8;
          if (k === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }
    } else if (anim === 'chrono_rewind') {
      // NEW 15: Clockface time-fracture — ticking radial dial whips backward leaving 4 ghost orb echoes
      const e = 1 - Math.pow(1 - clamp(age / 0.52, 0, 1), 3);
      const dialR = r * (1.8 + e * 2.5);

      // Clock dial outer ring & 12 crisp hour ticks
      ctx.save();
      ctx.translate(px, py);
      ctx.strokeStyle = coreCol;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.88;
      ctx.beginPath();
      ctx.arc(0, 0, dialR, 0, TWO_PI);
      ctx.stroke();
      ctx.strokeStyle = priCol;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, dialR * 0.78, -age * 1.4, -age * 1.4 + TWO_PI);
      ctx.stroke();
      ctx.setLineDash([]);

      for (let i = 0; i < 12; i++) {
        const ta = (i / 12) * TWO_PI;
        const inner = i % 3 === 0 ? dialR * 0.78 : dialR * 0.88;
        ctx.strokeStyle = i % 3 === 0 ? hiCol : coreCol;
        ctx.lineWidth = i % 3 === 0 ? 2.4 : 1.3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ta) * inner, Math.sin(ta) * inner);
        ctx.lineTo(Math.cos(ta) * (dialR - 1.5), Math.sin(ta) * (dialR - 1.5));
        ctx.stroke();
      }

      // Whipping clock hands spinning backward
      const handSpin = -Math.pow(clamp(age / 0.7, 0, 1), 0.7) * Math.PI * 5.2 - age * 0.6;
      ctx.strokeStyle = priCol;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(handSpin) * dialR * 0.72, Math.sin(handSpin) * dialR * 0.72);
      ctx.stroke();
      ctx.strokeStyle = hiCol;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(handSpin * 0.25) * dialR * 0.5, Math.sin(handSpin * 0.25) * dialR * 0.5);
      ctx.stroke();
      ctx.restore();

      // 4 trailing ghost orb echoes spiraling backward along time-arc
      for (let g = 3; g >= 0; g--) {
        const ga = -age * 4.2 + g * 0.62;
        const gr = r * (0.4 + g * 0.72 * e);
        ctx.globalAlpha = (1 - g * 0.22) * 0.78;
        ctx.fillStyle = g === 0 ? coreCol : g % 2 === 1 ? priCol : secCol;
        ctx.beginPath();
        ctx.arc(px + Math.cos(ga) * gr, py + Math.sin(ga) * gr, r * (0.72 - g * 0.11), 0, TWO_PI);
        ctx.fill();
      }
    } else if (anim === 'prism_split') {
      // NEW 16: Faceted triangular prism refracting an impact beam into 7 rainbow spectral rays + ghost orbs
      const e = 1 - Math.pow(1 - clamp(age / 0.48, 0, 1), 3);
      const spectrum = ['#EF4444', '#F97316', '#EAB308', '#22C55E', '#06B6D4', '#3B82F6', '#A855F7'];

      // Incoming razor white/ink beam from left
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.strokeStyle = coreCol;
      ctx.lineWidth = 3.2 * (1 - e * 0.35);
      ctx.globalAlpha = clamp(0.95 - age * 0.28, 0.35, 0.95);
      ctx.beginPath();
      ctx.moveTo(-r * 6.5, 0);
      ctx.lineTo(0, 0);
      ctx.stroke();

      // 7 fanned rainbow spectral rays & tumbling ghost orbs shooting right
      for (let i = 0; i < 7; i++) {
        const spread = (i - 3) * 0.17 * e;
        const rayLen = r * (2.6 + e * 4.6);
        ctx.strokeStyle = spectrum[i];
        ctx.lineWidth = 2.6;
        ctx.globalAlpha = 0.92;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(spread) * rayLen, Math.sin(spread) * rayLen);
        ctx.stroke();

        ctx.fillStyle = spectrum[i];
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        ctx.arc(Math.cos(spread) * rayLen * 0.82, Math.sin(spread) * rayLen * 0.82, 3.6 + (1 - Math.abs(i - 3) * 0.25), 0, TWO_PI);
        ctx.fill();
      }

      // Faceted center triangular prism
      const pr = r * (1.35 + e * 0.35);
      ctx.rotate(Math.sin(age * 1.5) * 0.08);
      ctx.fillStyle = onLight ? 'rgba(255,255,255,0.88)' : 'rgba(15,23,42,0.88)';
      ctx.beginPath();
      for (let v = 0; v < 3; v++) {
        const va = (v / 3) * TWO_PI - Math.PI * 0.5;
        if (v === 0) ctx.moveTo(Math.cos(va) * pr, Math.sin(va) * pr);
        else ctx.lineTo(Math.cos(va) * pr, Math.sin(va) * pr);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = coreCol;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    } else if (anim === 'magnetic_rip') {
      // NEW 17: Opposing N/S polarity yanks orb apart across elastic curved flux lines before snapping free
      const ripAt = 0.26;
      const pullP = clamp(age / ripAt, 0, 1);
      const sep = age < ripAt ? pullP * r * 2.1 : r * 2.1 + (1 - Math.exp(-(age - ripAt) * 4.5)) * r * 2.6;
      const nx = Math.cos(ang);
      const ny = Math.sin(ang);

      // Curved dipole flux field lines arching between N and S lobes
      const fluxA = age < ripAt ? 0.92 : clamp(0.95 - (age - ripAt) * 0.65, 0.25, 0.95);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.globalAlpha = fluxA;
      for (let f = -2; f <= 2; f++) {
        const bow = f * (14 + (age < ripAt ? pullP * 14 : 24));
        ctx.strokeStyle = f === 0 ? hiCol : f < 0 ? priCol : secCol;
        ctx.lineWidth = f === 0 ? (age < ripAt ? 3.2 : 1.2) : 1.6;
        ctx.beginPath();
        ctx.moveTo(-sep, 0);
        ctx.quadraticCurveTo(0, bow, sep, 0);
        ctx.stroke();
      }
      ctx.restore();

      // North & South stretched polarity lobes with rings
      for (let side = -1; side <= 1; side += 2) {
        const lx = px + nx * sep * side;
        const ly = py + ny * sep * side;
        const col = side < 0 ? priCol : secCol;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.88, 0, TWO_PI);
        ctx.fill();
        ctx.strokeStyle = coreCol;
        ctx.lineWidth = 2;
        ctx.stroke();

        // Crisp dipole ring wave radiating off each separated lobe
        if (age >= ripAt) {
          const rp = clamp((age - ripAt) / 0.6, 0, 1);
          ctx.globalAlpha = 1 - rp;
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.4 * (1 - rp);
          ctx.beginPath();
          ctx.arc(0, 0, r * (1 + rp * 2.8), 0, TWO_PI);
          ctx.stroke();
        }
        ctx.restore();
      }
    } else if (anim === 'crystal_freeze') {
      // NEW 18: Flash-freezes into ornate 6-point snowflake spire -> cracks into drifting frost hexagons
      const growE = 1 - Math.pow(1 - clamp(age / 0.34, 0, 1), 3.4);
      const crackP = clamp((age - 0.32) / 0.65, 0, 1);
      const armLen = r * (1.2 + growE * 3.8);

      // Ornate 6-pointed geometric frost snowflake spire
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang * 0.25 + crackP * 0.14);
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate((i / 6) * TWO_PI);
        const shift = crackP * 14;
        ctx.globalAlpha = clamp(0.95 - crackP * 0.35, 0.42, 0.95);
        ctx.strokeStyle = i % 2 === 0 ? priCol : secCol;
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, -shift);
        ctx.lineTo(0, -armLen - shift);
        ctx.stroke();

        // Branching chevron ice needles along each arm
        for (let b = 1; b <= 2; b++) {
          const by = -armLen * (0.42 + b * 0.24) - shift;
          const bl = r * (0.9 - b * 0.2) * growE;
          ctx.strokeStyle = b === 1 ? coreCol : hiCol;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(0, by);
          ctx.lineTo(-bl, by + bl * 0.65);
          ctx.moveTo(0, by);
          ctx.lineTo(bl, by + bl * 0.65);
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.restore();

      // 12 drifting frost hexagons scattering outward
      for (let i = 0; i < 12; i++) {
        const p = pieces[i];
        const dist = crackP * (r * 2.4 + p.speed * 0.34);
        const hx = px + Math.cos(p.angle) * (r * 1.1 + dist);
        const hy = py + Math.sin(p.angle) * (r * 1.1 + dist);
        const hs = 3.2 + p.size * 0.85;
        ctx.save();
        ctx.translate(hx, hy);
        ctx.rotate(p.rot + age * 1.4);
        ctx.globalAlpha = clamp(0.9 - crackP * 0.35, 0.35, 0.9);
        ctx.fillStyle = i % 3 === 0 ? (onLight ? '#E0F2FE' : '#FFFFFF') : i % 3 === 1 ? secCol : priCol;
        ctx.beginPath();
        for (let v = 0; v < 6; v++) {
          const va = (v / 6) * TWO_PI;
          if (v === 0) ctx.moveTo(Math.cos(va) * hs, Math.sin(va) * hs);
          else ctx.lineTo(Math.cos(va) * hs, Math.sin(va) * hs);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = coreCol;
        ctx.lineWidth = 0.9;
        ctx.stroke();
        ctx.restore();
      }
    } else if (anim === 'black_hole') {
      // NEW 19: Gargantua gravitational singularity — bent Einstein ring, tilted swirling accretion disc & spaghettified debris
      const e = 1 - Math.pow(1 - clamp(age / 0.65, 0, 1), 3);
      const discR = r * (2.6 + e * 2.2);

      // Rear bent gravitational lensing halo
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang * 0.25);
      ctx.strokeStyle = hiCol;
      ctx.lineWidth = 3.2;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(0, 0, r * (1.7 + e * 0.4), Math.PI, TWO_PI);
      ctx.stroke();
      ctx.strokeStyle = priCol;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * (2.0 + e * 0.5), 0.15, Math.PI - 0.15);
      ctx.stroke();

      // Tilted swirling accretion disc bands
      for (let b = 0; b < 3; b++) {
        ctx.strokeStyle = b === 0 ? hiCol : b === 1 ? priCol : secCol;
        ctx.lineWidth = 4.2 - b * 1.05;
        ctx.globalAlpha = 0.86 - b * 0.18;
        ctx.beginPath();
        ctx.ellipse(0, 0, discR * (0.72 + b * 0.2), r * (0.48 + b * 0.22), 0, 0, TWO_PI);
        ctx.stroke();
      }

      // Orbiting spaghettified matter streaks spiraling inward
      for (let i = 0; i < 14; i++) {
        const p = pieces[i];
        const oa = p.angle + age * (2.2 + (i % 3) * 0.65);
        const rx = discR * (0.58 + (i % 4) * 0.14);
        const ry = rx * 0.28;
        ctx.strokeStyle = pickTone(p.tone);
        ctx.lineWidth = 1.8;
        ctx.globalAlpha = 0.78;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, oa, oa + 0.38);
        ctx.stroke();
      }

      // Jet-black event horizon disc with crisp photon Einstein rim
      ctx.fillStyle = inkCol;
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.25, 0, TWO_PI);
      ctx.fill();
      ctx.strokeStyle = onLight ? hiCol : '#FFFFFF';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    } else if (anim === 'meteor_impact') {
      // NEW 20: Blazing diagonal meteor strike -> ground crater fissures, billowing smoke plumes & molten parabolic chunks
      const hitAt = 0.16;
      if (age < hitAt) {
        const mp = age / hitAt;
        const mx = px + (1 - mp) * r * 6.5;
        const my = py - (1 - mp) * r * 6.5;
        ctx.strokeStyle = hiCol;
        ctx.lineWidth = 6.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(mx + r * 3.5, my - r * 3.5);
        ctx.lineTo(mx, my);
        ctx.stroke();
        ctx.fillStyle = coreCol;
        ctx.beginPath();
        ctx.arc(mx, my, r * 0.95, 0, TWO_PI);
        ctx.fill();
        ctx.fillStyle = priCol;
        ctx.globalAlpha = 0.6;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, TWO_PI);
        ctx.fill();
      } else {
        const post = age - hitAt;
        const e = 1 - Math.pow(1 - clamp(post / 0.52, 0, 1), 3);
        drawGlow(px, py, r * 4.4, clamp(0.78 - post * 0.35, 0.22, 0.78));

        // Ground crater radial shock fissures
        ctx.save();
        ctx.translate(px, py + r * 0.35);
        ctx.scale(1, 0.42);
        ctx.strokeStyle = inkCol;
        ctx.lineWidth = 2.2;
        ctx.globalAlpha = clamp(0.95 - post * 0.25, 0.45, 0.95);
        ctx.beginPath();
        ctx.arc(0, 0, r * (1.5 + e * 2.6), 0, TWO_PI);
        ctx.stroke();
        for (let i = 0; i < 8; i++) {
          const fa = (i / 8) * TWO_PI + 0.2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(fa) * r * 1.1, Math.sin(fa) * r * 1.1);
          ctx.lineTo(Math.cos(fa + 0.14) * r * (2.6 + e * 2.2), Math.sin(fa + 0.14) * r * (2.6 + e * 2.2));
          ctx.stroke();
        }
        ctx.restore();

        // Billowing smoke plume puffs
        for (let i = 0; i < 12; i++) {
          const p = pieces[i];
          const pr = r * (0.6 + e * 1.15) * (0.7 + (i % 3) * 0.22);
          const sx = px + Math.cos(p.angle) * (e * (r * 1.8 + p.speed * 0.18));
          const sy = py + Math.sin(p.angle) * (e * r * 1.1) - post * 16;
          ctx.globalAlpha = clamp(0.75 - post * 0.28, 0.18, 0.75);
          ctx.fillStyle = i % 3 === 0 ? coreCol : i % 3 === 1 ? priCol : secCol;
          ctx.beginPath();
          ctx.arc(sx, sy, pr, 0, TWO_PI);
          ctx.fill();
        }

        // Molten rock chunks flying on parabolic arcs
        for (let i = 12; i < 28; i++) {
          const p = pieces[i];
          const vx = Math.cos(-Math.PI * 0.15 - Math.abs(p.gx) * Math.PI * 0.7) * (40 + p.speed * 0.45);
          const vy = -Math.abs(Math.sin(p.angle)) * (110 + p.speed * 0.38) - 45;
          const rx = px + vx * Math.min(post, 1.1);
          const ry = py + vy * Math.min(post, 1.1) + 190 * Math.pow(Math.min(post, 1.1), 2);
          ctx.globalAlpha = clamp(1 - post * 0.55, 0.3, 1);
          ctx.fillStyle = i % 2 === 0 ? hiCol : priCol;
          ctx.fillRect(rx - 2.6, ry - 2.6, 5.2, 5.2);
        }
      }
    } else if (anim === 'portal_warp') {
      // NEW 21: Spinning counter-rotating concentric warp portal swallowing an elongated orb ribbon
      const e = 1 - Math.pow(1 - clamp(age / 0.55, 0, 1), 3);
      const shrink = clamp(1 - (age - 0.18) / 0.45, 0, 1);
      const portalR = r * (2.6 * e + 0.6) * (age > 0.75 ? clamp(1 - (age - 0.75) * 0.18, 0.72, 1) : 1);

      ctx.save();
      ctx.translate(px, py);
      // 4 counter-rotating segmented vortex arcs
      for (let i = 0; i < 4; i++) {
        const dir = i % 2 === 0 ? 1 : -1;
        ctx.save();
        ctx.rotate(age * (2.6 + i * 0.9) * dir);
        ctx.strokeStyle = i % 2 === 0 ? priCol : secCol;
        ctx.lineWidth = 4.2 - i * 0.65;
        ctx.globalAlpha = clamp(0.95 - i * 0.12, 0.45, 0.95);
        for (let s = 0; s < 3; s++) {
          const a0 = (s / 3) * TWO_PI;
          ctx.beginPath();
          ctx.arc(0, 0, portalR * (1 - i * 0.19), a0, a0 + 1.25);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Elongating orb warping inward into the abyssal center
      if (shrink > 0.04) {
        ctx.rotate(age * 6);
        ctx.fillStyle = coreCol;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * shrink * 1.4, r * shrink * 0.55, 0, 0, TWO_PI);
        ctx.fill();
      } else {
        drawFourStar(0, 0, r * 1.9, 1.4, age * 2, hiCol, 0.92);
      }
      ctx.restore();
    } else if (anim === 'rune_seal') {
      // NEW 22: Double sacred magic circle, rotating hexagram star, 6 cardinal sigils & rising seal beams
      const e = 1 - Math.pow(1 - clamp(age / 0.48, 0, 1), 3);
      const sealR = r * (1.8 + e * 2.6);

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(age * 0.35);

      // Outer & inner arcane rings
      ctx.strokeStyle = priCol;
      ctx.lineWidth = 2.6;
      ctx.globalAlpha = clamp(0.95 - Math.max(0, age - 1.4) * 0.15, 0.5, 0.95);
      ctx.beginPath();
      ctx.arc(0, 0, sealR, 0, TWO_PI);
      ctx.stroke();
      ctx.strokeStyle = hiCol;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, sealR * 0.84, 0, TWO_PI);
      ctx.stroke();

      // Rotating interlocking hexagram triangles
      for (let tIdx = 0; tIdx < 2; tIdx++) {
        ctx.strokeStyle = tIdx === 0 ? coreCol : secCol;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let v = 0; v < 3; v++) {
          const va = (v / 3) * TWO_PI + tIdx * Math.PI;
          const vx = Math.cos(va) * sealR * 0.82;
          const vy = Math.sin(va) * sealR * 0.82;
          if (v === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
        ctx.stroke();
      }

      // 6 glowing diamond sigil nodes around perimeter
      for (let i = 0; i < 6; i++) {
        const na = (i / 6) * TWO_PI;
        ctx.save();
        ctx.translate(Math.cos(na) * sealR, Math.sin(na) * sealR);
        ctx.rotate(na + Math.PI * 0.25);
        ctx.fillStyle = i % 2 === 0 ? hiCol : secCol;
        ctx.fillRect(-3.6, -3.6, 7.2, 7.2);
        ctx.restore();
      }
      ctx.restore();

      // Vertical seal-break light pillar fading into sky
      const beamA = clamp(0.75 - age * 0.28, 0.16, 0.75);
      ctx.fillStyle = hiCol;
      ctx.globalAlpha = beamA * 0.45;
      ctx.fillRect(px - r * 0.9, py - r * 6, r * 1.8, r * 12);
      ctx.fillStyle = coreCol;
      ctx.beginPath();
      ctx.arc(px, py, r * 0.65, 0, TWO_PI);
      ctx.fill();
    } else if (anim === 'liquid_melt') {
      // NEW 23: Glossy liquid melt — orb slumps into undulating puddle with hanging drips & rising bubbles
      const melt = 1 - Math.pow(1 - clamp(age / 0.72, 0, 1), 2.8);
      const puddleW = r * (1.2 + melt * 2.9);
      const puddleH = r * (1.1 - melt * 0.56);

      // Concentric ripple rings around puddle base
      ctx.strokeStyle = secCol;
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = clamp(0.72 - age * 0.18, 0.24, 0.72);
      ctx.beginPath();
      ctx.ellipse(px, py + r * 0.85, puddleW * (1.18 + Math.sin(age * 3) * 0.06), puddleH * 0.85, 0, 0, TWO_PI);
      ctx.stroke();

      // Glossy undulating melted blob body
      ctx.save();
      ctx.translate(px, py + melt * r * 0.68);
      ctx.fillStyle = priCol;
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * TWO_PI;
        const wobble = 1 + Math.sin(a * 5 + age * 4.2) * 0.12 * melt;
        const bx = Math.cos(a) * puddleW * wobble;
        const by = Math.sin(a) * puddleH * wobble;
        if (i === 0) ctx.moveTo(bx, by);
        else ctx.lineTo(bx, by);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = coreCol;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Specular glossy reflection crescent
      ctx.strokeStyle = onLight ? 'rgba(255,255,255,0.78)' : 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(-puddleW * 0.28, -puddleH * 0.25, puddleW * 0.3, puddleH * 0.18, -0.2, Math.PI, TWO_PI);
      ctx.stroke();
      ctx.restore();

      // Popping surface bubbles & stretched droplets
      for (let i = 0; i < 8; i++) {
        const p = pieces[i];
        const by = py + r * 0.3 - ((age * 22 + i * 8) % 34) * melt;
        const bx = px + p.gx * puddleW * 0.72;
        ctx.fillStyle = i % 2 === 0 ? secCol : hiCol;
        ctx.globalAlpha = clamp(0.88 - age * 0.1, 0.42, 0.88);
        ctx.beginPath();
        ctx.arc(bx, by, 2.2 + (i % 3) * 1.4, 0, TWO_PI);
        ctx.fill();
      }
    } else if (anim === 'sound_wave') {
      // NEW 24: Acoustic sonic detonation — jagged waveform rings & booming radial equalizer bars
      const bars = 24;
      const baseR = r * (1.2 + Math.min(age, 0.5) * 1.8);

      // 3 expanding jagged acoustic waveform shock rings
      for (let w = 0; w < 3; w++) {
        const waveAge = age - w * 0.12;
        if (waveAge <= 0) continue;
        const wp = clamp(waveAge / 0.85, 0, 1);
        const wr = r * (1.1 + (1 - Math.pow(1 - wp, 2.8)) * 5.2);
        ctx.strokeStyle = w === 0 ? priCol : w === 1 ? secCol : hiCol;
        ctx.lineWidth = Math.max(1.2, 3.2 * (1 - wp * 0.6));
        ctx.globalAlpha = clamp(1 - wp * 0.78, 0.22, 1);
        ctx.beginPath();
        for (let i = 0; i <= 40; i++) {
          const a = (i / 40) * TWO_PI;
          const amp = (1 - wp) * 7.5 * Math.sin(i * 4 + age * 28 + w * 2);
          const rx = px + Math.cos(a) * (wr + amp);
          const ry = py + Math.sin(a) * (wr + amp);
          if (i === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
        ctx.closePath();
        ctx.stroke();
      }

      // 24 radial booming equalizer bars pulsing around center
      ctx.lineCap = 'round';
      for (let i = 0; i < bars; i++) {
        const ba = (i / bars) * TWO_PI;
        const pulse = Math.abs(Math.sin(age * 9.5 + i * 0.85)) * clamp(1 - age * 0.22, 0.28, 1);
        const len = r * (0.45 + pulse * 1.9);
        ctx.strokeStyle = i % 3 === 0 ? priCol : i % 3 === 1 ? secCol : coreCol;
        ctx.lineWidth = 2.4;
        ctx.globalAlpha = 0.92;
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(ba) * baseR, py + Math.sin(ba) * baseR);
        ctx.lineTo(px + Math.cos(ba) * (baseR + len), py + Math.sin(ba) * (baseR + len));
        ctx.stroke();
      }

      // Center resonant speaker core
      ctx.fillStyle = coreCol;
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(px, py, r * (0.68 + Math.sin(age * 24) * 0.12), 0, TWO_PI);
      ctx.fill();
    }

    ctx.restore();

    // Preserve the missed key prompt badge if the player died to a missed key
    if (!onLight && d.deathCause === 'key') {
      ctx.save();
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, r + 8, 0, TWO_PI);
      ctx.stroke();
      ctx.restore();
    }
  }

  private renderSmearDisc(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    angle: number,
    stretch: number,
    color: string,
  ) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(stretch, 1 / Math.sqrt(stretch));
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
  }

  /**
   * Downscales the rendered frame onto a low-res offscreen buffer and blits it back
   * with nearest-neighbor sampling for a crisp arcade mosaic pixelisation pass.
   */
  private applyPixelationPass(
    ctx: CanvasRenderingContext2D,
    pixelSize: number,
    gridAlpha = 0,
  ) {
    const buf = this.pixelCanvas;
    if (!buf || pixelSize < 2) return;
    const src = ctx.canvas;
    const pg = buf.getContext('2d', { alpha: false });
    if (!pg || src.width <= 0 || src.height <= 0) return;

    const sw = Math.max(8, Math.round(ARENA_WIDTH / pixelSize));
    const sh = Math.max(8, Math.round(ARENA_HEIGHT / pixelSize));

    pg.imageSmoothingEnabled = false;
    pg.drawImage(src, 0, 0, src.width, src.height, 0, 0, sw, sh);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buf, 0, 0, sw, sh, 0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    if (gridAlpha > 0.01 && pixelSize >= 4) {
      const stepX = ARENA_WIDTH / sw;
      const stepY = ARENA_HEIGHT / sh;
      ctx.globalAlpha = gridAlpha;
      ctx.fillStyle = '#04050E';
      for (let x = stepX; x < ARENA_WIDTH; x += stepX) {
        ctx.fillRect(Math.round(x), 0, 1, ARENA_HEIGHT);
      }
      for (let y = stepY; y < ARENA_HEIGHT; y += stepY) {
        ctx.fillRect(0, Math.round(y), ARENA_WIDTH, 1);
      }
    }
    ctx.restore();
  }

  private renderHalftoneBurst(
    ctx: CanvasRenderingContext2D,
    ix: number,
    iy: number,
    innerR: number,
    outerR: number,
    alpha: number,
  ) {
    const ht = this.sprites.getHalftonePattern();
    if (!ht || alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = ht;
    ctx.beginPath();
    ctx.arc(ix, iy, outerR, 0, TWO_PI);
    ctx.arc(ix, iy, innerR, 0, TWO_PI, true);
    ctx.fill('evenodd');
    ctx.restore();
  }

  private renderStyleImpactMark(
    ctx: CanvasRenderingContext2D,
    style: DeathStyle,
    ix: number,
    iy: number,
    angle: number,
    primary: string,
    secondary: string,
    step: number,
  ) {
    const jitter = (step % 2 === 0 ? 1 : -1) * 0.06;
    if (style === 'domain_shrine') {
      // Triple razor cross-cleave bars
      this.renderDeathSlashArc(ctx, ix, iy, angle + 0.55 + jitter, 980, 14, primary, 0.96);
      this.renderDeathSlashArc(ctx, ix, iy, angle - 0.55 - jitter, 980, 10, secondary, 0.94);
      this.renderDeathSlashArc(ctx, ix, iy, 0.02 + jitter * 0.5, 960, 5, primary, 0.85);
    } else if (style === 'crimson_pole' || style === 'crimson_moon') {
      // Stark eclipse disc with radial crow-wing wedges
      const mx = ARENA_WIDTH * 0.5;
      const my = 248;
      ctx.save();
      ctx.strokeStyle = primary;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(mx, my, 152 + (step % 2) * 8, 0, TWO_PI);
      ctx.stroke();
      ctx.fillStyle = secondary;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TWO_PI + angle * 0.3 + step * 0.09;
        ctx.beginPath();
        ctx.moveTo(ix + Math.cos(a) * 32, iy + Math.sin(a) * 32);
        ctx.lineTo(ix + Math.cos(a - 0.07) * 440, iy + Math.sin(a - 0.07) * 440);
        ctx.lineTo(ix + Math.cos(a + 0.07) * 440, iy + Math.sin(a + 0.07) * 440);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    } else if (style === 'spirit_beam' || style === 'orbital_beam') {
      // Thick incandescent energy lance with parallel rail lines
      const beamAng = style === 'orbital_beam' ? Math.PI * 0.5 : angle;
      ctx.save();
      ctx.translate(ix, iy);
      ctx.rotate(beamAng);
      ctx.fillStyle = primary;
      ctx.fillRect(-920, -28 - (step % 2) * 6, 1840, 56 + (step % 2) * 12);
      ctx.fillStyle = secondary;
      ctx.fillRect(-920, -9, 1840, 18);
      ctx.fillRect(-920, -52, 1840, 2.5);
      ctx.fillRect(-920, 50, 1840, 2.5);
      ctx.restore();
    } else if (style === 'lightning_tempest') {
      // Multi-forked burning bolt cutting down to impact
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < this.boltSegs.length; i++) {
        const seg = this.boltSegs[i];
        ctx.strokeStyle = seg.depth === 0 ? secondary : primary;
        ctx.lineWidth = seg.width * (step % 2 === 0 ? 1.85 : 1.3);
        ctx.beginPath();
        ctx.moveTo(seg.x0, seg.y0);
        ctx.lineTo(seg.x1, seg.y1);
        ctx.stroke();
      }
      ctx.restore();
    } else if (style === 'titan_wall') {
      // Heavy concentric breach cracks + fierce horizontal eye flash
      this.renderDeathCracks(ctx, primary, 0.96, 2.2, 1);
      ctx.save();
      ctx.strokeStyle = secondary;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(ix, iy, 92 + (step % 2) * 12, 0, TWO_PI);
      ctx.stroke();
      ctx.fillStyle = secondary;
      ctx.beginPath();
      ctx.ellipse(ARENA_WIDTH * 0.5 - 26, 260, 22, 6, 0.14, 0, TWO_PI);
      ctx.ellipse(ARENA_WIDTH * 0.5 + 26, 260, 22, 6, -0.14, 0, TWO_PI);
      ctx.fill();
      ctx.restore();
    } else if (style === 'shai_hulud') {
      // Ringed worm aperture teeth
      ctx.save();
      ctx.strokeStyle = primary;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(ix, iy, 134 + (step % 2) * 8, 0, TWO_PI);
      ctx.stroke();
      ctx.fillStyle = secondary;
      ctx.beginPath();
      for (let ti = 0; ti < 24; ti++) {
        const a = (ti / 24) * TWO_PI + step * 0.05;
        ctx.moveTo(ix + Math.cos(a - 0.09) * 130, iy + Math.sin(a - 0.09) * 130);
        ctx.lineTo(ix + Math.cos(a) * 66, iy + Math.sin(a) * 66);
        ctx.lineTo(ix + Math.cos(a + 0.09) * 130, iy + Math.sin(a + 0.09) * 130);
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    } else {
      // Crisp double-diamond optical cross for cosmic styles
      this.renderStarFlare(ctx, ix, iy, 330, 14, secondary, angle + jitter);
      this.renderStarFlare(ctx, ix, iy, 235, 9, primary, angle + 0.39 - jitter);
    }
  }

  public renderScreenOverlay(ctx: CanvasRenderingContext2D, d: DeathRenderContext) {
    const { t, ix, iy, px, py, killerBall, reducedMotion } = d;
    const pal = this.palette;
    const style = this.style;
    const step = Math.floor(t * 28);

    // BEAT 0: ANTICIPATION HITSTOP FREEZE (0.00s – 0.09s)
    if (!reducedMotion && d.deathMomentActive && t < DEATH_BEAT_HITSTOP) {
      const lineP = clamp(t / (DEATH_BEAT_HITSTOP * 0.78), 0, 1);

      // Subtle inward vacuum vignette tightening focus toward impact
      const vac = ctx.createRadialGradient(ix, iy, 18, ix, iy, 420 - lineP * 120);
      vac.addColorStop(0, 'rgba(0,0,0,0)');
      vac.addColorStop(1, `rgba(6, 8, 18, ${(lineP * 0.36).toFixed(3)})`);
      ctx.fillStyle = vac;
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

      // Contracting thin vacuum ring pulling energy into the collision
      ctx.save();
      ctx.strokeStyle = pal.primary;
      ctx.globalAlpha = 0.65 * lineP;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(ix, iy, 108 - lineP * 78, 0, TWO_PI);
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.globalAlpha = 0.55 * lineP;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(ix, iy, 68 - lineP * 48, 0, TWO_PI);
      ctx.stroke();
      ctx.restore();

      if (style === 'shai_hulud') {
        for (let r = 0; r < 3; r++) {
          ctx.strokeStyle = r === 0 ? pal.primary : pal.gold;
          ctx.lineWidth = 3 - r * 0.7;
          ctx.globalAlpha = 0.85 - r * 0.25;
          ctx.beginPath();
          ctx.arc(ix, iy, 18 + lineP * 90 + r * 36, 0, TWO_PI);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      } else if (style === 'orbital_beam') {
        const rad = 110 - lineP * 76;
        ctx.strokeStyle = pal.secondary;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(ix, iy, rad, 0, TWO_PI);
        ctx.moveTo(ix - rad - 18, iy);
        ctx.lineTo(ix + rad + 18, iy);
        ctx.moveTo(ix, 0);
        ctx.lineTo(ix, ARENA_HEIGHT);
        ctx.stroke();
      } else if (style === 'lightning_tempest') {
        ctx.strokeStyle = pal.secondary;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(ix, 0);
        ctx.lineTo(ix, iy);
        ctx.stroke();
      } else if (style === 'eclipse_bloom' || style === 'black_hole') {
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(ix, iy, 95 - lineP * 72, 0, TWO_PI);
        ctx.stroke();
      } else if (style === 'crimson_moon' || style === 'crimson_pole') {
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(ARENA_WIDTH * 0.5, 248, 120 - lineP * 68, 0, TWO_PI);
        ctx.stroke();
      } else if (style === 'domain_shrine') {
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(ix - 240 * lineP, iy - 140 * lineP);
        ctx.lineTo(ix + 240 * lineP, iy + 140 * lineP);
        ctx.moveTo(ix + 240 * lineP, iy - 140 * lineP);
        ctx.lineTo(ix - 240 * lineP, iy + 140 * lineP);
        ctx.stroke();
      } else if (style === 'titan_wall') {
        ctx.fillStyle = '#FEF3C7';
        ctx.beginPath();
        ctx.ellipse(ARENA_WIDTH * 0.5 - 26, 260, 14, 5, 0.14, 0, TWO_PI);
        ctx.ellipse(ARENA_WIDTH * 0.5 + 26, 260, 14, 5, -0.14, 0, TWO_PI);
        ctx.fill();
      } else {
        this.renderDeathSlashArc(ctx, ix, iy, d.slashAngle, 40 + lineP * 880, 1.8 + lineP * 1.4, pal.primary, 0.95);
        this.renderDeathSlashArc(ctx, ix, iy, d.slashAngle, 30 + lineP * 820, 0.9, '#FFFFFF', 0.95);
      }
      return;
    }

    // BEAT 1: STARK WHITE IMPACT FLASH
    if (!reducedMotion && d.deathMomentActive && t < DEATH_BEAT_WHITE) {
      ctx.fillStyle = '#FAF9F6';
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

      if (style === 'prism_cascade') {
        ctx.globalAlpha = 0.58;
        for (let i = 0; i < this.prismSlices.length; i++) {
          const sl = this.prismSlices[i];
          ctx.fillStyle = sl.color;
          ctx.fillRect(sl.shift * 0.65, sl.offset, ARENA_WIDTH, sl.height);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, sl.offset, ARENA_WIDTH, 1.5);
        }
        ctx.globalAlpha = 1;
      } else if (style === 'eclipse_bloom') {
        ctx.fillStyle = pal.deep;
        ctx.beginPath();
        ctx.arc(ix, iy, 74, 0, TWO_PI);
        ctx.fill();
        ctx.strokeStyle = pal.gold;
        ctx.lineWidth = 5;
        ctx.stroke();
        this.renderDeathSpeedLines(ctx, ix, iy, 'accent', 0.35);
      } else {
        this.renderDeathSpeedLines(ctx, ix, iy, 'lingering', 0.42);
        this.renderStyleImpactMark(ctx, style, ix, iy, d.slashAngle, pal.deep, pal.primary, step);
        this.renderDeathCracks(ctx, pal.deep, 0.85, 1.35, 0.78);
      }

      // Crisp shock ring + elongated smear silhouettes
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(ix, iy, 46, 0, TWO_PI);
      ctx.stroke();

      this.renderSmearDisc(ctx, px, py, PLAYER_RADIUS * 1.18, d.slashAngle, 1.55, pal.deep);
      if (killerBall) {
        this.renderSmearDisc(
          ctx,
          killerBall.x,
          killerBall.y,
          killerBall.radius * 1.2,
          d.slashAngle + Math.PI,
          1.45,
          pal.primary,
        );
      }
      this.applyPixelationPass(ctx, 14, 0.07);
      return;
    }

    // BEAT 2: COSMIC VOID INVERTED IMPACT FRAME (with stepped "on 2s" crackle)
    if (!reducedMotion && d.deathMomentActive && t < DEATH_BEAT_BLACK) {
      const beatNorm = (t - DEATH_BEAT_WHITE) / (DEATH_BEAT_BLACK - DEATH_BEAT_WHITE);
      const midFlash = beatNorm > 0.44 && beatNorm < 0.54;
      ctx.fillStyle = midFlash ? '#111428' : pal.deep;
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

      this.renderHalftoneBurst(ctx, ix, iy, 120, 460, 0.24);

      if (style === 'prism_cascade') {
        this.renderCosmicBackdrop(ctx, ix, iy, 0.5, d.cosmicTime, reducedMotion);
        for (let i = 0; i < this.prismSlices.length; i++) {
          const sl = this.prismSlices[i];
          const shiftMult = step % 2 === 0 ? 1.45 : -0.9;
          ctx.fillStyle = sl.color;
          ctx.globalAlpha = 0.34;
          ctx.fillRect(sl.shift * shiftMult, sl.offset, ARENA_WIDTH, sl.height - 5);
          ctx.globalAlpha = 0.92;
          ctx.fillRect(0, sl.offset, ARENA_WIDTH, 2);
        }
        ctx.globalAlpha = 1;
      } else {
        this.renderDeathSpeedLines(ctx, ix, iy, 'dark', 0.94);
        this.renderStyleImpactMark(ctx, style, ix, iy, d.slashAngle, pal.primary, '#FFFFFF', step);
        this.renderDeathCracks(ctx, '#FFFFFF', 0.92, step % 2 === 0 ? 1.55 : 1.15, 1);
      }

      if (this.sprites.whiteBloomCanvas) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = 0.55;
        ctx.drawImage(this.sprites.whiteBloomCanvas, ix - 135, iy - 135, 270, 270);
        ctx.restore();
      }

      // Chromatic echo + stretched white silhouette
      this.renderSmearDisc(ctx, px + 6, py - 3, PLAYER_RADIUS * 1.26, d.slashAngle, 1.45, pal.secondary);
      this.renderSmearDisc(ctx, px - 4, py + 3, PLAYER_RADIUS * 1.18, d.slashAngle, 1.35, pal.primary);
      this.renderSmearDisc(ctx, px, py, PLAYER_RADIUS * 1.2, d.slashAngle, 1.4, '#FFFFFF');

      if (killerBall) {
        this.renderSmearDisc(
          ctx,
          killerBall.x - 6,
          killerBall.y + 3,
          killerBall.radius * 1.34,
          d.slashAngle,
          1.35,
          pal.primary,
        );
        this.renderSmearDisc(
          ctx,
          killerBall.x,
          killerBall.y,
          killerBall.radius * 1.2,
          d.slashAngle,
          1.28,
          '#FFFFFF',
        );
      }

      // Paired shockwave rings
      ctx.strokeStyle = pal.gold;
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.arc(ix, iy, 58 + beatNorm * 58, 0, TWO_PI);
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(ix, iy, 36 + beatNorm * 124, 0, TWO_PI);
      ctx.stroke();
      this.applyPixelationPass(ctx, step % 2 === 0 ? 11 : 14, 0.09);
      return;
    }

    // BEAT 3: PALETTE-PRIMARY POSTER SNAP FRAME
    if (!reducedMotion && d.deathMomentActive && t < DEATH_BEAT_CRIMSON) {
      ctx.fillStyle = pal.primary;
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      this.renderHalftoneBurst(ctx, ix, iy, 75, 420, 0.34);
      this.renderDeathSpeedLines(ctx, ix, iy, 'accent', 0.92);
      this.renderStyleImpactMark(ctx, style, ix, iy, d.slashAngle, pal.deep, '#FFFFFF', step);
      this.renderDeathCracks(ctx, pal.deep, 0.95, 1.8, 1);

      this.renderSmearDisc(ctx, px, py, PLAYER_RADIUS * 1.15, d.slashAngle, 1.25, '#FFFFFF');
      if (killerBall) {
        ctx.fillStyle = pal.deep;
        ctx.beginPath();
        ctx.arc(killerBall.x, killerBall.y, killerBall.radius * 1.32, 0, TWO_PI);
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
      this.applyPixelationPass(ctx, 9, 0.08);
      return;
    }

    // BEAT 4: SOFTENED NEGATIVE EXIT FLASH
    if (!reducedMotion && d.deathMomentActive && t < DEATH_BEAT_NEGATIVE) {
      ctx.fillStyle = '#F5F6FA';
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      const edgeTint = ctx.createRadialGradient(ix, iy, 60, ix, iy, 520);
      edgeTint.addColorStop(0, 'rgba(255,255,255,0)');
      edgeTint.addColorStop(1, `${pal.tintRgba}0.38)`);
      ctx.fillStyle = edgeTint;
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

      this.renderDeathCracks(ctx, pal.deep, 0.88, 1.8, 1);
      this.renderStarFlare(ctx, ix, iy, 210, 9, pal.accent, d.slashAngle + 0.08);
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(ix, iy, 128, 0, TWO_PI);
      ctx.stroke();
      ctx.fillStyle = pal.deep;
      ctx.beginPath();
      ctx.arc(px, py, PLAYER_RADIUS, 0, TWO_PI);
      ctx.fill();
      this.applyPixelationPass(ctx, 7, 0.06);
      return;
    }

    this.ensureScreenGrads(ctx, iy);

    // BEAT 5 & 6: LIVING AFTERMATH + VOLUMETRIC BLOOM + LIGHT LEAK + BOKEH + ANAMORPHIC FLARE
    if (!reducedMotion && d.deathMomentActive) {
      const age = t - DEATH_BEAT_NEGATIVE;
      const lingerFade = clamp(1 - age / 1.25, 0.08, 1);

      if (
        style !== 'crimson_moon' &&
        style !== 'crimson_pole' &&
        style !== 'domain_shrine' &&
        style !== 'titan_wall'
      ) {
        this.renderDeathSpeedLines(ctx, ix, iy, 'lingering', lingerFade * 0.22);
      }

      // Soft optical bloom centered on the impact point
      if (this.sprites.whiteBloomCanvas) {
        const bloomSize = 210 + (1 - lingerFade) * 90;
        const bloomAlpha = 0.14 + lingerFade * 0.42;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = bloomAlpha;
        ctx.drawImage(
          this.sprites.whiteBloomCanvas,
          ix - bloomSize * 0.5,
          iy - bloomSize * 0.5,
          bloomSize,
          bloomSize,
        );
        ctx.restore();
      }

      // Gentle breathing corner light leak tied to active palette
      const leakPulse = 0.72 + Math.sin(age * 0.9) * 0.28;
      const leakGrad = ctx.createRadialGradient(0, 0, 10, 0, 0, 380);
      leakGrad.addColorStop(0, `${pal.tintRgba}${(0.22 * leakPulse).toFixed(3)})`);
      leakGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = leakGrad;
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.restore();

      // Multi-layered anamorphic lens flare (wide palette wash + crisp filament core)
      if (this.flareGrad) {
        const flareAlpha = clamp(1 - age / 2.1, 0.16, 0.62);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = flareAlpha * 0.3;
        ctx.fillStyle = this.flareGrad;
        ctx.fillRect(0, iy - 12, ARENA_WIDTH, 24);
        ctx.globalAlpha = flareAlpha * 0.62;
        ctx.fillRect(0, iy - 2.2, ARENA_WIDTH, 4.4);
        ctx.globalAlpha = flareAlpha * 0.75;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(ix - 110, iy - 0.7, 220, 1.4);
        ctx.restore();
      }

      // Juicy expanding white-crest shock ring right as aftermath opens
      if (age < 0.85) {
        const sp = age / 0.85;
        const se = 1 - Math.pow(1 - sp, 3.6);
        const sAlpha = (1 - sp) * (1 - sp);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = sAlpha * 0.85;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(0.8, 5.5 * (1 - sp));
        ctx.beginPath();
        ctx.arc(ix, iy, 18 + se * 380, 0, TWO_PI);
        ctx.stroke();
        ctx.globalAlpha = sAlpha * 0.65;
        ctx.strokeStyle = pal.gold;
        ctx.lineWidth = Math.max(0.8, 3.2 * (1 - sp));
        ctx.beginPath();
        ctx.arc(ix, iy, 8 + se * 305, 0, TWO_PI);
        ctx.stroke();
        ctx.restore();
      }

      // Rotating precision reticle ticks that smoothly snap around the impact
      const tickIn = 1 - Math.pow(1 - clamp(age / 0.45, 0, 1), 3);
      const tickR = 68 - tickIn * 36 + Math.sin(age * 1.4) * 2;
      const tickAlpha = clamp(1 - age / 2.6, 0.22, 0.72) * tickIn;
      if (tickAlpha > 0.04) {
        ctx.save();
        ctx.translate(ix, iy);
        ctx.rotate(d.slashAngle + (1 - tickIn) * 0.9);
        ctx.globalAlpha = tickAlpha;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.4;
        for (let k = 0; k < 4; k++) {
          const ang = (k * Math.PI) / 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * tickR, Math.sin(ang) * tickR);
          ctx.lineTo(Math.cos(ang) * (tickR + 8), Math.sin(ang) * (tickR + 8));
          ctx.stroke();
        }
        ctx.restore();
      }

      // Curved luminous spark ribbons bursting out with fast snap + dreamy slow-mo drag
      const ribbonFade = clamp(1 - (age - 0.55) / 1.05, 0, 1);
      if (ribbonFade > 0.02) {
        const ribCols = [pal.primary, pal.secondary, pal.gold, '#FFFFFF'];
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.lineCap = 'round';
        for (let i = 0; i < this.sparkRibbons.length; i++) {
          const rb = this.sparkRibbons[i];
          const lt = age - rb.delay;
          if (lt <= 0) continue;
          const slowT = 0.24 * (1 - Math.exp(-lt * 4.5)) + lt * 0.095;
          const headD = (rb.speed / rb.drag) * (1 - Math.exp(-rb.drag * slowT * 2.2));
          const tailSlow = Math.max(0, slowT - rb.tailLen * (1 - lt * 0.28));
          const tailD = (rb.speed / rb.drag) * (1 - Math.exp(-rb.drag * tailSlow * 2.2));
          const midD = (headD + tailD) * 0.5;
          const headAng = rb.angle + rb.curl * slowT * 1.4;
          const tailAng = rb.angle + rb.curl * tailSlow * 1.4;
          const midAng = (headAng + tailAng) * 0.5 + rb.curl * 0.08;
          const hx = ix + Math.cos(headAng) * headD;
          const hy = iy + Math.sin(headAng) * headD;
          const mx = ix + Math.cos(midAng) * midD;
          const my = iy + Math.sin(midAng) * midD;
          const tx = ix + Math.cos(tailAng) * tailD;
          const ty = iy + Math.sin(tailAng) * tailD;
          const alpha = ribbonFade * clamp(1 - lt / 1.65, 0, 1);
          if (alpha <= 0.03) continue;

          ctx.globalAlpha = alpha * 0.72;
          ctx.strokeStyle = ribCols[rb.tone];
          ctx.lineWidth = rb.width * (0.5 + alpha * 0.85);
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.quadraticCurveTo(mx, my, hx, hy);
          ctx.stroke();

          ctx.globalAlpha = alpha * 0.96;
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(hx, hy, rb.width * 0.65, 0, TWO_PI);
          ctx.fill();
        }
        ctx.restore();
      }

      // Soft circular bokeh motes & subtle diamond glints
      if (
        style !== 'shai_hulud' &&
        style !== 'crimson_moon' &&
        style !== 'crimson_pole' &&
        style !== 'titan_wall'
      ) {
        const emberPalette = [pal.primary, pal.secondary, pal.gold, '#FFFFFF'];
        const moteSprite = this.sprites.softMoteCanvas;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < this.embers.length; i++) {
          const em = this.embers[i];
          const depth = 0.65 + (i % 3) * 0.35;
          const ex =
            (((em.x + em.vx * age * depth + Math.sin(age * 0.95 + em.phase) * 16) % ARENA_WIDTH) +
              ARENA_WIDTH) %
            ARENA_WIDTH;
          const ey = (((em.y + em.vy * age * depth) % ARENA_HEIGHT) + ARENA_HEIGHT) % ARENA_HEIGHT;
          const tw = 0.5 + 0.5 * Math.sin(age * 2.1 + em.phase);
          if (moteSprite && i % 3 !== 0) {
            const sz = em.size * (3.6 + depth * 2.2);
            ctx.globalAlpha = (0.18 + tw * 0.32) * (depth > 1 ? 0.85 : 0.65);
            ctx.drawImage(moteSprite, ex - sz * 0.5, ey - sz * 0.5, sz, sz);
          } else {
            ctx.globalAlpha = 0.35 + tw * 0.45;
            ctx.fillStyle = emberPalette[em.tone];
            const s = em.size * 0.9;
            ctx.save();
            ctx.translate(ex, ey);
            ctx.rotate(Math.PI * 0.25 + age * 0.45 + em.phase);
            ctx.fillRect(-s * 0.5, -s * 0.5, s, s);
            ctx.restore();
          }
        }
        ctx.restore();
      }

      // Staggered 4-point crystal glint twinkles
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < this.twinkles.length; i++) {
        const tw = this.twinkles[i];
        const lt = age - tw.delay;
        if (lt <= 0) continue;
        const phase = (lt % tw.period) / tw.period;
        const pop = Math.sin(phase * Math.PI);
        if (pop <= 0.14) continue;
        const sz = tw.size * Math.pow(pop, 0.72);
        ctx.globalAlpha = Math.pow(pop, 1.35) * 0.92;
        this.renderStarFlare(ctx, tw.x, tw.y, sz, sz * 0.12, tw.gold ? pal.gold : '#FFFFFF', tw.rot);
      }
      ctx.restore();

      // Silky diagonal holographic light sheen sweeping across the scene
      if (age > 0.12 && age < 0.88) {
        const sp = (age - 0.12) / 0.76;
        const sx = -260 + sp * (ARENA_WIDTH + 520);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.translate(sx, ARENA_HEIGHT * 0.5);
        ctx.rotate(0.32);
        const sheen = ctx.createLinearGradient(-110, 0, 110, 0);
        sheen.addColorStop(0, 'rgba(255,255,255,0)');
        sheen.addColorStop(0.32, `${pal.tintRgba}0.16)`);
        sheen.addColorStop(0.5, 'rgba(255,255,255,0.28)');
        sheen.addColorStop(0.68, `${pal.tintRgba}0.14)`);
        sheen.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sheen;
        ctx.fillRect(-110, -ARENA_HEIGHT, 220, ARENA_HEIGHT * 2);
        ctx.restore();
      }

      // Smooth stepped de-pixelation resolve from chunky mosaic back to crisp native HD
      if (age < 0.48) {
        const resP = age / 0.48;
        const pxSize =
          resP < 0.2 ? 10 : resP < 0.42 ? 6 : resP < 0.64 ? 4 : resP < 0.84 ? 3 : 2;
        const gAlpha = resP < 0.64 ? (1 - resP) * 0.085 : 0;
        this.applyPixelationPass(ctx, pxSize, gAlpha);
      }
    }

    // Subtle organic drifting film grain
    const grain = this.sprites.getFilmGrainPattern();
    if (grain) {
      const gx = reducedMotion ? 0 : ((step * 19) % 128);
      const gy = reducedMotion ? 0 : ((step * 31) % 128);
      ctx.save();
      ctx.globalAlpha = 0.042;
      ctx.translate(-gx, -gy);
      ctx.fillStyle = grain;
      ctx.fillRect(gx, gy, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.restore();
    }

    const vig = d.deathMomentActive ? this.vignetteActiveGrad : this.vignetteIdleGrad;
    if (vig) {
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    }

    if (!d.deathMomentActive) {
      ctx.font = FONT_SCORE;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(d.scoreText, 14, 13);
      return;
    }

    // Theatrical dark-glass letterbox bars with subtle depth gradient
    const barProgress = reducedMotion ? 1 : 1 - Math.pow(1 - clamp((t - 0.5) / 0.34, 0, 1), 4);
    const barHeightTop = Math.round(44 * barProgress);
    const barHeightBottom = Math.round(88 * barProgress);

    const topBarGrad = ctx.createLinearGradient(0, 0, 0, barHeightTop + 14);
    topBarGrad.addColorStop(0, 'rgba(4, 6, 16, 0.96)');
    topBarGrad.addColorStop(0.78, 'rgba(5, 7, 18, 0.9)');
    topBarGrad.addColorStop(1, 'rgba(5, 7, 18, 0)');
    ctx.fillStyle = topBarGrad;
    ctx.fillRect(0, 0, ARENA_WIDTH, barHeightTop + 14);

    const botBarGrad = ctx.createLinearGradient(0, ARENA_HEIGHT - barHeightBottom - 16, 0, ARENA_HEIGHT);
    botBarGrad.addColorStop(0, 'rgba(5, 7, 18, 0)');
    botBarGrad.addColorStop(0.18, 'rgba(5, 7, 18, 0.92)');
    botBarGrad.addColorStop(1, 'rgba(4, 6, 16, 0.98)');
    ctx.fillStyle = botBarGrad;
    ctx.fillRect(0, ARENA_HEIGHT - barHeightBottom - 16, ARENA_WIDTH, barHeightBottom + 16);

    // Spectrum hairline rules with delicate soft glow & travelling comet glints
    if (this.ruleGrad) {
      const ruleP = reducedMotion ? 1 : 1 - Math.pow(1 - clamp((t - 0.62) / 0.45, 0, 1), 3);
      const ruleHalfW = ARENA_WIDTH * 0.5 * ruleP;
      const cx = ARENA_WIDTH * 0.5;
      ctx.save();
      ctx.fillStyle = this.ruleGrad;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(cx - ruleHalfW, barHeightTop - 3, ruleHalfW * 2, 4.5);
      ctx.fillRect(cx - ruleHalfW, ARENA_HEIGHT - barHeightBottom - 1.5, ruleHalfW * 2, 4.5);
      ctx.globalAlpha = 0.96;
      ctx.fillRect(cx - ruleHalfW, barHeightTop - 1.5, ruleHalfW * 2, 1.5);
      ctx.fillRect(cx - ruleHalfW, ARENA_HEIGHT - barHeightBottom, ruleHalfW * 2, 1.5);

      // Leading white spark tips while rules draw outward
      if (!reducedMotion && ruleP > 0.04 && ruleP < 0.99) {
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = '#FFFFFF';
        ctx.globalAlpha = 0.95;
        ctx.fillRect(cx + ruleHalfW - 14, barHeightTop - 2, 16, 2.5);
        ctx.fillRect(cx - ruleHalfW - 2, barHeightTop - 2, 16, 2.5);
        ctx.fillRect(cx + ruleHalfW - 14, ARENA_HEIGHT - barHeightBottom - 0.5, 16, 2.5);
        ctx.fillRect(cx - ruleHalfW - 2, ARENA_HEIGHT - barHeightBottom - 0.5, 16, 2.5);
      } else if (!reducedMotion && t > 1.07) {
        // Gentle travelling holo bead glinting smoothly across both bars
        const sweep = ((t - 1.07) * 0.34) % 1;
        const bx = -40 + sweep * (ARENA_WIDTH + 80);
        const bead = ctx.createLinearGradient(bx - 48, 0, bx + 48, 0);
        bead.addColorStop(0, 'rgba(255,255,255,0)');
        bead.addColorStop(0.5, 'rgba(255,255,255,0.92)');
        bead.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = bead;
        ctx.fillRect(bx - 48, barHeightTop - 2, 96, 2.5);
        ctx.fillRect(ARENA_WIDTH - bx - 48, ARENA_HEIGHT - barHeightBottom - 0.5, 96, 2.5);
      }
      ctx.restore();
    }

    const topFade = reducedMotion ? 1 : clamp((t - 0.72) / 0.28, 0, 1);
    if (topFade > 0.02) {
      ctx.save();
      ctx.globalAlpha = topFade;
      // Crisp tiny diamond pip beside title
      ctx.fillStyle = pal.primary;
      ctx.translate(22, barHeightTop * 0.5);
      ctx.rotate(Math.PI * 0.25);
      ctx.fillRect(-3, -3, 6, 6);
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = topFade;
      ctx.font = FONT_DEATH_META;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(241, 245, 249, 0.88)';
      ctx.fillText(
        `SPLITLINE  ·  ${DEATH_STYLE_LABELS[style]}  ·  ${ORB_DEATH_LABELS[this.orbAnim]}  ·  ${DEATH_FRAME_LABELS[this.frame]}`,
        34,
        barHeightTop * 0.5,
      );
      ctx.restore();
    }

    // Active animated death frame orbiting inside the letterbox chrome
    if (topFade > 0.05) {
      this.renderAnimatedFrame(
        ctx,
        Math.max(0, t - DEATH_BEAT_NEGATIVE),
        barHeightTop,
        ARENA_HEIGHT - barHeightBottom,
        false,
        pal,
        topFade * 0.86,
      );
    }

    const continueFade = reducedMotion ? 1 : clamp((t - DEATH_CONTINUE_REVEAL) / 0.45, 0, 1);
    if (continueFade > 0.02) {
      const breath = reducedMotion
        ? 1
        : 0.72 + Math.sin((t - DEATH_CONTINUE_REVEAL) * 2.6) * 0.28;
      ctx.save();
      ctx.globalAlpha = continueFade * breath;
      ctx.font = FONT_DEATH_META;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(
        d.isPreviewingDeath
          ? 'DEATH ARCHIVE  ·  ← / → OR ESC'
          : 'CONTINUE  ▸  SPACE OR CLICK',
        ARENA_WIDTH - 22,
        barHeightTop * 0.5,
      );
      ctx.restore();
    }

    const eyebrowFade = reducedMotion ? 1 : clamp((t - 0.72) / 0.28, 0, 1);
    const titleFade = reducedMotion ? 1 : clamp((t - 0.84) / 0.3, 0, 1);
    const scoreP = reducedMotion ? 1 : 1 - Math.pow(1 - clamp((t - 0.78) / 0.55, 0, 1), 3);
    const statsFade = reducedMotion ? 1 : clamp((t - 1.06) / 0.35, 0, 1);

    if (eyebrowFade > 0.02) {
      const centerBottomY = ARENA_HEIGHT - barHeightBottom * 0.5;
      let causeTitle = 'DEFEATED';
      let eyebrow = 'RUN TERMINATED';
      if (d.isPreviewingDeath) {
        causeTitle = DEATH_STYLE_LABELS[style];
        eyebrow = 'DEATH SCREEN ARCHIVE';
      } else if (d.deathCause === 'ball' && d.killedBy) {
        const name = d.killedBy === 'shard' ? 'SHARD' : ARCHETYPE_META[d.killedBy].name.toUpperCase();
        causeTitle = `HIT BY ${name}`;
        eyebrow = d.isNewBest ? 'NEW PERSONAL BEST' : 'TERMINAL IMPACT';
      } else if (d.deathCause === 'key' && d.deathPressedKey) {
        causeTitle = `WRONG KEY  ·  ${d.deathPressedKey} → ${d.keyPromptChar.toUpperCase()}`;
        eyebrow = d.isNewBest ? 'NEW PERSONAL BEST' : 'KEY REACTION FAILED';
      } else if (d.deathCause === 'key') {
        causeTitle = `MISSED KEY  ·  ${d.keyPromptChar.toUpperCase()}`;
        eyebrow = d.isNewBest ? 'NEW PERSONAL BEST' : 'INPUT TIMEOUT';
      } else if (d.deathCause === 'orb') {
        causeTitle = 'MISSED BLUE ORB';
        eyebrow = d.isNewBest ? 'NEW PERSONAL BEST' : 'OBJECTIVE EXPIRED';
      } else if (d.deathCause === 'zone') {
        causeTitle = 'MISSED ZONE';
        eyebrow = d.isNewBest ? 'NEW PERSONAL BEST' : 'OBJECTIVE EXPIRED';
      }

      // Soft warm accent halo for personal bests
      if (d.isNewBest && this.sprites.whiteBloomCanvas) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = eyebrowFade * 0.16;
        ctx.drawImage(this.sprites.whiteBloomCanvas, ARENA_WIDTH - 190, centerBottomY - 68, 220, 136);
        ctx.restore();
      }

      ctx.fillStyle = d.isNewBest ? pal.gold : pal.primary;
      const accentH = 46 * eyebrowFade;
      ctx.fillRect(22, centerBottomY - accentH * 0.5, 3.5, accentH);

      ctx.save();
      ctx.globalAlpha = eyebrowFade;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = FONT_DEATH_META;
      ctx.fillStyle = d.isNewBest ? pal.gold : pal.lineColor;
      ctx.fillText(eyebrow, 35, centerBottomY - 18);
      ctx.restore();

      if (titleFade > 0.02) {
        const slide = reducedMotion ? 0 : (1 - titleFade) * 10;
        ctx.save();
        ctx.globalAlpha = titleFade;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = FONT_DEATH_TITLE;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(causeTitle, 35, centerBottomY + 2 + slide);
        ctx.restore();
      }

      if (statsFade > 0.02) {
        const parts: string[] = [`${d.grazes} GRAZES`];
        if (d.zonesEnabled || d.zonesHit > 0) parts.push(`${d.zonesHit} MARKS`);
        if (d.keysEnabled || d.keysHit > 0) parts.push(`${d.keysHit} KEYS`);
        if (d.activeMapName) parts.push(d.activeMapName.toUpperCase());

        ctx.save();
        ctx.globalAlpha = statsFade;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = FONT_DEATH_META;
        ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
        ctx.fillText(parts.join('  ·  '), 35, centerBottomY + 23);
        ctx.restore();
      }

      // Celebratory gold sparkle fountain along the bottom edge for personal bests
      if (d.isNewBest && !reducedMotion && t > 0.78) {
        const nbAge = t - 0.78;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < 16; i++) {
          const cycle = ((nbAge * (0.55 + (i % 4) * 0.14) + i * 0.19) % 1.15);
          const x = ARENA_WIDTH - 24 - (i * 15 + Math.sin(nbAge * 2.2 + i) * 10);
          const y = ARENA_HEIGHT - barHeightBottom - 2 - cycle * (32 + (i % 3) * 20);
          const a = Math.sin(clamp(cycle / 1.15, 0, 1) * Math.PI);
          ctx.globalAlpha = a * 0.9;
          this.renderStarFlare(ctx, x, y, 4.5 + (i % 3) * 2.2, 0.8, i % 3 === 0 ? '#FFFFFF' : pal.gold, 0);
        }
        ctx.restore();
      }

      const displayScore = d.elapsed * scoreP;
      // Satisfying elastic scale-pop right as the score count-up lands
      let scoreScale = 1;
      let scoreFlash = 0;
      if (!reducedMotion && t >= 1.24 && t <= 1.72) {
        const lp = (t - 1.24) / 0.48;
        scoreScale = 1 + Math.sin(lp * Math.PI) * Math.exp(-lp * 2.6) * 0.18;
        scoreFlash = Math.pow(1 - lp, 2) * 0.45;
      }

      if (scoreFlash > 0.02 && this.sprites.whiteBloomCanvas) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = scoreFlash;
        ctx.drawImage(this.sprites.whiteBloomCanvas, ARENA_WIDTH - 150, centerBottomY - 52, 160, 104);
        ctx.restore();
      }

      ctx.save();
      ctx.globalAlpha = Math.max(eyebrowFade, scoreP);
      ctx.translate(ARENA_WIDTH - 22, centerBottomY - 1);
      ctx.scale(scoreScale, scoreScale);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.font = FONT_DEATH_SCORE;
      ctx.fillStyle = d.isNewBest ? pal.gold : '#FFFFFF';
      ctx.fillText(`${displayScore.toFixed(1)}s`, 0, 0);
      ctx.restore();
    }
  }
}
