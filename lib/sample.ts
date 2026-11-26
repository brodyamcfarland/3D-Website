import { DISPLAY_FAMILY, fontReady } from "./fonts";

/**
 * Turning flat things into particles. Both samplers return packed Float32Arrays ready to hand to a
 * BufferGeometry: `pos` (xyz, centred on the origin, in world units) and `bright` (0..1 per point).
 */
export interface Sampled {
  pos: Float32Array;
  bright: Float32Array;
  /** rgb per point (display values), when it has its own colours; otherwise the dust's grey */
  color?: Float32Array;
  count: number;
}

const finish = (pos: number[], bright: number[], color?: number[]): Sampled => ({
  pos: new Float32Array(pos),
  bright: new Float32Array(bright),
  color: color ? new Float32Array(color) : undefined,
  count: bright.length,
});

/** Cheap deterministic jitter, so a formation looks the same on every visit. */
const rng = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

/**
 * An image as a cloud of points: one candidate per `step` px, kept with a probability that follows
 * the pixel's brightness, so light areas read as dense bright dust and ink lines as gaps. Points get a
 * little depth from their brightness, which is what makes the portrait feel sculpted rather than flat.
 */
export const sampleImage = async (src: string, height: number, step: number): Promise<Sampled> => {
  const img = await loadImage(src);
  const w = img.naturalWidth,
    h = img.naturalHeight;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, w, h).data;
  const scale = height / h;
  const rand = rng(7);
  const pos: number[] = [];
  const bright: number[] = [];
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      const a = data[i + 3] / 255;
      if (a < 0.5) continue;
      const lum = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
      // a floor keeps the darker tones (beanie, shirt) faintly present instead of punching holes
      const keep = 0.08 + lum * 0.92;
      if (rand() > keep) continue;
      const jx = (rand() - 0.5) * step,
        jy = (rand() - 0.5) * step;
      pos.push((x + jx - w / 2) * scale, (h / 2 - y - jy) * scale, (lum - 0.5) * 2.2 + (rand() - 0.5) * 0.8);
      bright.push(0.25 + lum * 0.75);
    }
  }
  return finish(pos, bright);
};

export interface TextLine {
  text: string;
  /** cap height-ish in world units */
  size: number;
  weight?: number;
  /** extra spacing in em */
  tracking?: number;
  /** vertical gap after this line, world units */
  gap?: number;
  bright?: number;
}

export interface TextOptions {
  /** canvas px per world unit: higher reads better for small text, at more points */
  px?: number;
  /** "center" (the default) centres the block on the origin; "top-left" puts its top-left corner there and lines it up on the left */
  anchor?: "center" | "top-left";
  /** shrink any line wider than this (world units) to fit */
  maxWidth?: number;
}

/** Lines of Syne text as points, stacked and centred (or hung from the top-left). */
export const sampleText = async (lines: TextLine[], step: number, opts: TextOptions = {}): Promise<Sampled> => {
  await fontReady(800, DISPLAY_FAMILY);
  await fontReady(600, DISPLAY_FAMILY);
  const PX = opts.px ?? 7; // canvas px per world unit
  const left = opts.anchor === "top-left";
  const PAD = left ? 4 : 20;
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  type Ctx = CanvasRenderingContext2D & { letterSpacing?: string };
  // each line's size, shrunk to fit the width if it has one
  const fit = lines.map(() => 1);
  const fontOf = (l: TextLine, i: number) => `${l.weight ?? 800} ${Math.round(l.size * fit[i] * PX * 1.35)}px ${DISPLAY_FAMILY}`;
  const measure = (l: TextLine, i: number) => {
    ctx.font = fontOf(l, i);
    (ctx as Ctx).letterSpacing = `${(l.tracking ?? 0) * l.size * fit[i] * PX * 1.35}px`;
    return ctx.measureText(l.text).width;
  };
  const widths = lines.map((l, i) => {
    const w = measure(l, i);
    if (!opts.maxWidth || w <= opts.maxWidth * PX) return w;
    fit[i] = (opts.maxWidth * PX) / w;
    return measure(l, i);
  });
  const heights = lines.map((l, i) => l.size * fit[i] * PX * 1.6);
  const W = Math.ceil(Math.max(...widths) + PAD * 2);
  const H = Math.ceil(heights.reduce((a, b, i) => a + b + (lines[i].gap ?? 0) * PX, 0) + PAD * 2);
  c.width = W;
  c.height = H;

  // one pass per line so each can carry its own brightness
  const pos: number[] = [];
  const bright: number[] = [];
  const rand = rng(11);
  let top = PAD;
  lines.forEach((l, li) => {
    ctx.clearRect(0, 0, W, H);
    ctx.font = fontOf(l, li);
    (ctx as Ctx).letterSpacing = `${(l.tracking ?? 0) * l.size * fit[li] * PX * 1.35}px`;
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const y = top + heights[li] / 2;
    ctx.fillText(l.text, left ? PAD : (W - widths[li]) / 2, y);
    const y0 = Math.max(0, Math.floor(top)),
      y1 = Math.min(H, Math.ceil(top + heights[li]));
    const data = ctx.getImageData(0, y0, W, y1 - y0).data;
    for (let py = 0; py < y1 - y0; py += step) {
      for (let px = 0; px < W; px += step) {
        if (data[(py * W + px) * 4 + 3] < 128) continue;
        const jx = (rand() - 0.5) * step,
          jy = (rand() - 0.5) * step;
        // (small text keeps flatter, so it stays sharp)
        const x = left ? px + jx - PAD : px + jx - W / 2,
          yy = left ? PAD - (py + y0) - jy : H / 2 - (py + y0) - jy;
        pos.push(x / PX, yy / PX, (rand() - 0.5) * Math.min(0.9, l.size * 0.25));
        bright.push(l.bright ?? 1);
      }
    }
    top += heights[li] + (l.gap ?? 0) * PX;
  });
  return finish(pos, bright);
};

export interface CardShape {
  /** the card's size and corner radius, world units, centred on the origin */
  w: number;
  h: number;
  r: number;
  /** where the picture sits on it: its box (x0, y0)-(x1, y1) */
  img: { x0: number; y0: number; x1: number; y1: number };
  /** the gap between points, world units */
  spacing: number;
}

/**
 * A project card as points: the screenshot in its own colours, filling its box the way the 2-D
 * site's card does (object-cover, kept to the top) and melting into the card at the bottom, and the
 * card's rounded edge as a dotted hairline.
 */
export const sampleCard = async (src: string, card: CardShape): Promise<Sampled> => {
  const img = await loadImage(src);
  const { x0, y0, x1, y1 } = card.img;
  const s = card.spacing;
  const cw = Math.max(1, Math.round((x1 - x0) / s)),
    ch = Math.max(1, Math.round((y1 - y0) / s));
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  // cover, top-aligned
  const k = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, (cw - img.naturalWidth * k) / 2, 0, img.naturalWidth * k, img.naturalHeight * k);
  const data = ctx.getImageData(0, 0, cw, ch).data;
  const rand = rng(5);
  const pos: number[] = [];
  const bright: number[] = [];
  const color: number[] = [];
  const rad = 1.0;
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const wx = x0 + (x + 0.5) * s,
        wy = y1 - (y + 0.5) * s;
      // the picture's own rounded corners
      const qx = Math.max(Math.abs(wx - (x0 + x1) / 2) - ((x1 - x0) / 2 - rad), 0),
        qy = Math.max(Math.abs(wy - (y0 + y1) / 2) - ((y1 - y0) / 2 - rad), 0);
      if (qx * qx + qy * qy > rad * rad) continue;
      const i = (y * cw + x) * 4;
      const r = data[i] / 255,
        g = data[i + 1] / 255,
        b = data[i + 2] / 255;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      // the bottom of the shot melts away into the card
      const fade = Math.min(1, (1 - (y + 0.5) / ch) / 0.3);
      const keep = (0.45 + lum * 0.55) * (0.35 + 0.65 * fade);
      if (rand() > keep) continue;
      pos.push(wx + (rand() - 0.5) * s * 0.6, wy + (rand() - 0.5) * s * 0.6, (rand() - 0.5) * 0.25);
      bright.push((0.45 + 0.55 * lum) * (0.3 + 0.7 * fade));
      color.push(r, g, b);
    }
  }
  // the card's edge, a dotted hairline round its rounded rectangle
  const hw = card.w / 2,
    hh = card.h / 2,
    cr = card.r;
  const edge = (x: number, y: number) => {
    pos.push(x, y, 0);
    bright.push(0.5);
    color.push(0.85, 0.87, 0.92);
  };
  const gap = s * 1.6;
  const straight = [
    [-hw + cr, hh, hw - cr, hh],
    [hw, hh - cr, hw, -hh + cr],
    [hw - cr, -hh, -hw + cr, -hh],
    [-hw, -hh + cr, -hw, hh - cr],
  ];
  for (const [ax, ay, bx, by] of straight) {
    const n = Math.round(Math.hypot(bx - ax, by - ay) / gap);
    for (let i = 0; i <= n; i++) edge(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n);
  }
  const corners = [
    [hw - cr, hh - cr, 0],
    [hw - cr, -hh + cr, -Math.PI / 2],
    [-hw + cr, -hh + cr, Math.PI],
    [-hw + cr, hh - cr, Math.PI / 2],
  ];
  const arc = Math.max(2, Math.round((cr * Math.PI) / 2 / gap));
  for (const [cx, cy, a0] of corners) {
    for (let i = 1; i < arc; i++) edge(cx + Math.cos(a0 + (i / arc) * (Math.PI / 2)) * cr, cy + Math.sin(a0 + (i / arc) * (Math.PI / 2)) * cr);
  }
  return finish(pos, bright, color);
};
