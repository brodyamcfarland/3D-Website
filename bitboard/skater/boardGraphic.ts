import * as THREE from 'three';

/**
 * Board graphics from the locker (GRAPHIC): a pixel-art pattern made from the board colour (so
 * the BOARD you pick always shows, the graphic drawn in it and its shades), drawn
 * into a small texture laid along the board, nose to tail. The skateboard wears it on its
 * underside (where you see it in a flip), the snowboard on its top sheet.
 *
 * The texture is in board space: u runs the length of the board, v across it. Board meshes have
 * their UVs in metres (see popsicleSlab), so graphicTexture is scaled to the board's size.
 */
export type GraphicId = 'stock' | 'stripes' | 'checker' | 'flames' | 'sunset' | 'graffiti' | 'azulejo' | 'bitghost' | 'goldengate' | 'skatelab' | 'grandcru' | 'prayerflags';

/** Texture size in pixels: long and thin, like a board, chunky enough to read as pixel art. */
const LONG = 64;
const ACROSS = 20;

const c = new THREE.Color();
const shade = (hex: number, k: number) => c.setHex(hex).multiplyScalar(k).getHex();
/** `hex` mixed `k` of the way to white. */
const tint = (hex: number, k: number) => c.setHex(hex).lerp(new THREE.Color(0xffffff), k).getHex();

/** A fixed scatter of noise for a pixel, 0..1 (the same every time, so a graphic never shimmers). */
const hash = (x: number, y: number) => {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
};

/** The colour of each pixel of a graphic, over a board of colour `base`. x is along (0 the tail), y across. */
function pixel(id: GraphicId, base: number, x: number, y: number): number {
  switch (id) {
    case 'stripes':
      // Bold diagonal racing stripes.
      return Math.floor((x + y) / 4) % 3 === 0 ? 0xf4f1ea : base;
    case 'checker':
      return (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0 ? shade(base, 0.35) : base;
    case 'flames': {
      // Licks of flame up from the tail: yellow at the root, orange, then red tips.
      const lick = 22 + 7 * Math.sin(y * 0.9) + 4 * Math.sin(y * 2.3 + 1);
      if (x > lick) return base;
      const t = x / lick;
      return t < 0.45 ? 0xffd166 : t < 0.8 ? 0xff8e3c : 0xd9534f;
    }
    case 'sunset': {
      // A sunset in the board colour: sky bands from a pale tint of it at the tail to a deep shade at
      // the nose, a sun sinking into the sea on them, and the sea below.
      if (x < 10) return Math.floor(x / 3) % 2 === 0 ? 0x2c7db0 : 0x5aaed6;
      // The sun, its bottom just dipping into the sea, with the stripes across its lower half.
      const sun = Math.hypot(x - 17, y - ACROSS / 2);
      if (sun < 7) return x < 17 && x % 3 === 0 ? 0xff7aa8 : 0xffd27a;
      const bands = [tint(base, 0.55), tint(base, 0.25), base, shade(base, 0.7), shade(base, 0.45)];
      return bands[Math.min(bands.length - 1, Math.floor(((x - 10) / (LONG - 10)) * bands.length))];
    }
    case 'graffiti': {
      // Tags bombed over the board colour: fat blobby letters in neon green and pink, each
      // outlined dark, with paint dripping off them across the board.
      const tag = (cx: number, color: number) => {
        const dx = x - cx;
        const blob = Math.sin(dx * 0.75) * 2.6 + Math.sin(dx * 0.31 + cx) * 2;
        const top = 5 + blob;
        const bottom = 13 + blob * 0.6;
        const inside = Math.abs(dx) < 8 && y > top && y < bottom;
        const edge = Math.abs(dx) < 9 && y > top - 1 && y < bottom + 1;
        // A drip falls from some columns of the letters' bottoms.
        const drip = Math.abs(dx) < 8 && y >= bottom && y < bottom + 2 + hash(x, cx) * 6 && hash(x, 1) > 0.72;
        return inside ? (hash(x, y) > 0.93 ? 0xf4f1ea : color) : drip ? color : edge ? 0x1d1d22 : null;
      };
      return tag(12, 0x5cff3a) ?? tag(32, 0xff5ec4) ?? tag(52, 0x5cff3a) ?? (hash(x, y) > 0.97 ? 0xf4f1ea : base);
    }
    case 'azulejo': {
      // Blue and white Barcelona tiles: in each, a diamond ring in the board colour round a blue
      // dot, and quarter circles in the corners that make whole circles where four tiles meet.
      const TILE = 10;
      const u = x % TILE;
      const v = y % TILE;
      const dx = Math.abs(u - (TILE - 1) / 2);
      const dy = Math.abs(v - (TILE - 1) / 2);
      if (u === 0 || v === 0) return 0xc9d6e8;
      if (dx + dy < 1.5) return 0x1d3f8a;
      if (Math.abs(dx + dy - 3.5) < 0.6) return base;
      if (Math.hypot(Math.min(u, TILE - u), Math.min(v, TILE - v)) < 2.6) return 0x2b5fb3;
      // The glaze between, a pale wash of the board colour.
      return tint(base, 0.72);
    }
    case 'bitghost': {
      // A deck drawn as its own wireframe: cyan grid lines on a deep shade of the board colour, a
      // few rows glitched sideways (their lines in the board colour), the odd magenta pixel.
      const glitch = hash(1, y) > 0.8 ? Math.floor(hash(2, y) * 6) : 0;
      const gx = x + glitch;
      if (hash(gx, y) > 0.985) return 0xff2bd6;
      if (gx % 8 === 0 || y % 5 === 0 || y === ACROSS - 1) return glitch ? base : 0x3ef0ff;
      return shade(base, 0.18);
    }
    case 'goldengate': {
      // The bridge, side on along the board: two towers, the main cable sagging between them
      // and running down to the ends, suspenders hanging from it to the deck, fog rolling in
      // under the deck and the bay below. In International Orange, over a sky in the board colour.
      const ORANGE = 0xc0362c;
      const DARK = 0x86241d;
      const DECK = 13;
      const [a, b] = [18, 45];
      // Where the main cable is at x: tower tops at row 2, sagging to 11 between them, down to the deck past them.
      const u = (x - (a + b) / 2) / ((b - a) / 2);
      const cable = x < a ? 2 + ((a - x) / a) * (DECK - 3) : x > b ? 2 + ((x - b) / (LONG - 1 - b)) * (DECK - 3) : 2 + 9 * (1 - u * u);
      const tower = Math.abs(x - a) < 1.5 || Math.abs(x - b) < 1.5;
      if (tower && y >= 1 && y <= DECK + 4) return y % 4 === 1 ? DARK : ORANGE;
      if (y === DECK) return ORANGE;
      if (y === DECK + 1) return DARK;
      if (Math.abs(y - cable) < 0.7) return ORANGE;
      if (y < DECK && y > cable && x % 3 === 0) return DARK;
      // The bay: blue, with a little of the board colour's light on it.
      const bay = (hex: number) => c.setHex(hex).lerp(new THREE.Color(base), 0.3).getHex();
      if (y > DECK + 1) return bay((y + Math.floor(x / 5)) % 3 === 0 ? 0x2c7db0 : hash(x, y) > 0.95 ? 0xbfe3f2 : 0x1f5f8a);
      // Fog rolling in under the deck, the sky over it fading from a pale tint of the board colour
      // down to the board colour itself.
      const fog = y > DECK - 4 && Math.sin(x * 0.35) + Math.sin(x * 0.13 + 2) + (y - (DECK - 4)) * 0.6 > 1.2;
      if (fog) return tint(base, hash(x, y) > 0.9 ? 0.7 : 0.82);
      const pale = 0.5 - (y / DECK) * 0.6;
      return pale > 0 ? tint(base, pale) : base;
    }
    case 'skatelab': {
      // The lab's specimen: a glass flask lying along the board, bottom to the tail, half full of
      // bubbling neon green, more bubbles coming off its neck toward the nose, all over graph paper
      // in the board colour, with a yellow lightning bolt across the flask.
      const mid = (ACROSS - 1) / 2;
      const off = Math.abs(y - mid);
      // Its half width along it: the wide bottom narrowing to the neck, then the lip.
      const half = x < 16 || x > 47 ? -1 : x < 38 ? 8 - ((x - 16) * 6) / 22 : x < 46 ? 2.2 : 3.2;
      const bolt = x >= 20 && x <= 34 && Math.abs(y - (mid + 4 - (x - 20) * 0.6 + (x > 27 ? 3 : 0))) < 1.1;
      if (half > 0 && off < half) {
        if (off > half - 1.2 || x === 16 || x === 47) return 0x1d1d22;
        if (bolt) return 0xf2c94c;
        if (x < 29) return hash(x, y) > 0.88 ? 0xe9ffe0 : (x + y) % 7 === 0 ? 0x3ec22a : 0x5cff3a;
        // The glass above the liquid: a pale tint, a highlight down one side.
        return off > half - 2.4 && y < mid ? 0xffffff : tint(base, 0.75);
      }
      // Bubbles drifting off toward the nose.
      for (const [bx, by, r] of [[51, mid, 1.6], [56, mid + 3, 1.3], [61, mid - 2, 1]] as const) {
        const d = Math.hypot(x - bx, y - by);
        if (d < r) return d > r - 0.8 ? 0x5cff3a : 0xe9ffe0;
      }
      // Graph paper.
      return x % 4 === 0 || y % 4 === 0 ? tint(base, 0.35) : base;
    }
    case 'grandcru': {
      // A wine label in the middle of the board: cream paper in a dark frame, a bunch of grapes on
      // it with a leaf, lines of lettering under, over vines trailing along the board colour.
      const mid = (ACROSS - 1) / 2;
      if (x >= 20 && x <= 44 && y >= 3 && y <= 16) {
        if (x === 20 || x === 44 || y === 3 || y === 16) return 0x2a1a14;
        // The grapes: a triangle of round purple berries, the stem and a green leaf at the top.
        const gx = x - 27;
        const gy = Math.abs(y - mid);
        if (gx >= 0 && gx <= 8 && gy <= (8 - gx) * 0.55) return (gx + Math.round(y)) % 2 === 0 ? 0x5a1e5c : 0x7d2f80;
        if (gx === 9 && gy < 1) return 0x5b3a1e;
        if (gx >= 10 && gx <= 12 && y >= mid - 2 && y <= mid) return 0x4f8a3a;
        // The lettering: short dark bars.
        if (x >= 37 && x <= 42 && (y === 6 || y === 9 || y === 12) && hash(x, y) > 0.2) return 0x2a1a14;
        return 0xf1e6c8;
      }
      // Vines along the board.
      const vine = Math.round(mid + Math.sin(x * 0.35) * 6);
      if (y === vine) return shade(base, 0.55);
      if (Math.abs(y - vine) === 1 && x % 6 === 0) return 0x4f8a3a;
      return base;
    }
    case 'prayerflags': {
      // Two strings of prayer flags across the board, sagging between their ends, little squares
      // hanging off them in the five colours in turn, over the board colour.
      const FLAGS = [0x2a6fd6, 0xf4f1ea, 0xd9534f, 0x46a05a, 0xf2c94c];
      for (const [top, offset] of [[2, 0], [11, 4]] as const) {
        const along = x + offset;
        const string = top + Math.round(1.5 * Math.sin((along / LONG) * Math.PI * 2));
        if (y === string) return 0x3a3028;
        if (y > string && y <= string + 4 && along % 8 < 6) return FLAGS[Math.floor(along / 8) % FLAGS.length];
      }
      return base;
    }
    default:
      return base;
  }
}

/**
 * A board graphic as a texture for a board `length` by `width` metres (UVs in metres, centred),
 * over `base` (the BOARD colour). `flipAcross` mirrors it across the board, for the underside,
 * which you see from below. Null for the plain board: just its colour, no texture.
 */
export function graphicTexture(id: GraphicId, base: number, length: number, width: number, flipAcross = false): THREE.DataTexture | null {
  if (id === 'stock') return null;
  const data = new Uint8Array(LONG * ACROSS * 4);
  for (let y = 0; y < ACROSS; y++) {
    for (let x = 0; x < LONG; x++) {
      // The hex colour's own sRGB bytes: the texture is marked sRGB (below), as the grip's is.
      const hex = pixel(id, base, x, flipAcross ? ACROSS - 1 - y : y);
      const i = (y * LONG + x) * 4;
      data[i] = (hex >> 16) & 255;
      data[i + 1] = (hex >> 8) & 255;
      data[i + 2] = hex & 255;
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, LONG, ACROSS);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  // UVs are x and z in metres from the board's middle: map that onto 0..1.
  t.repeat.set(1 / length, 1 / width);
  t.offset.set(0.5, 0.5);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
