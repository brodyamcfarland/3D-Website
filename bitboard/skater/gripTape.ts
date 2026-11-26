import * as THREE from 'three';

/**
 * Griptape from the locker: a design (GRIPTAPE) in a colour (GRIP COLOR), picked and bought
 * separately so any design goes in any colour. Drawn as a pixel texture over the deck's top,
 * sandpaper grain and all, the design's marks in a contrast colour (light on dark grip, dark on
 * light) and the cutout showing the maple through.
 *
 * Like the board graphic (see boardGraphic.ts) it's in board space: x along the deck from the
 * tail, y across, with the deck's UVs in metres from its middle.
 */
export type GripId = 'stock' | 'stripes' | 'checker' | 'cutout' | 'offset' | 'flames' | 'hazard';

/** Pixels along and across: about a grain every 1.3 cm, as the plain grip always had. */
const LONG = 58;
const ACROSS = 16;

const mix = (a: number, b: number, k: number) => new THREE.Color(a).lerp(new THREE.Color(b), k).getHex();
const light = (hex: number) => {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.45;
};

/**
 * What a design puts at pixel (x, y), on a deck `length` long: its mark (`'mark'`), the maple
 * showing through (`'wood'`), a flame colour, or nothing (the plain grip).
 */
function design(id: GripId, x: number, y: number, length: number): 'mark' | 'wood' | number | null {
  const metres = (x / LONG - 0.5) * length;
  switch (id) {
    case 'stripes':
      // Bold diagonal stripes, nose to tail.
      return Math.floor((x + y) / 3) % 3 === 0 ? 'mark' : null;
    case 'checker':
      return (Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0 ? 'mark' : null;
    case 'cutout': {
      // A strip cut out across the deck just inside the back bolts, the maple showing, its
      // edges a little ragged where it was cut by hand.
      // (On a snowboard's little stomp pad, the same strip across its back end.)
      const ragged = y % 3 === 0 ? 0.008 : 0;
      if (length < 0.4) return x > LONG * 0.18 + (ragged ? 1 : 0) && x < LONG * 0.34 - (ragged ? 1 : 0) ? 'wood' : null;
      return metres > -0.235 + ragged && metres < -0.185 - ragged ? 'wood' : null;
    }
    case 'offset':
      // One thin line the length of the deck, off to one side of the middle.
      return y === Math.round(ACROSS * 0.3) ? 'mark' : null;
    case 'flames': {
      // Licks of flame back from the nose: yellow at the root, then orange, red tips.
      const fromNose = LONG - 1 - x;
      const lick = 20 + 6 * Math.sin(y * 0.9) + 4 * Math.sin(y * 2.3 + 1);
      if (fromNose > lick) return null;
      const t = fromNose / lick;
      return t < 0.45 ? 0xffd166 : t < 0.8 ? 0xff8e3c : 0xd9534f;
    }
    case 'hazard': {
      // Skatelab's warehouse floor: yellow and black hazard stripes over the nose and the tail,
      // and a lightning bolt in the middle in the design's mark colour.
      const end = Math.min(x, LONG - 1 - x);
      if (end < 9) return Math.floor((x + y) / 3) % 2 === 0 ? 0xf2c94c : 0x1d1d22;
      const u = x - LONG / 2;
      const zig = u < 0 ? ACROSS / 2 + 3 + u * 0.5 : ACROSS / 2 - 3 + u * 0.5;
      return Math.abs(u) < 7 && Math.abs(y - zig) < 1.4 ? 'mark' : null;
    }
    default:
      return null;
  }
}

/**
 * The griptape as a texture for a deck `length` by `width` metres (UVs in metres, centred): the
 * design in colour `color`, the cutout showing `wood`.
 */
export function gripTexture(id: GripId, color: number, wood: number, length: number, width: number): THREE.DataTexture {
  const mark = light(color) ? 0x1d1d22 : 0xf4f1ea;
  // The grain, over the grip and its marks alike: mostly the colour, a scatter of grit a touch
  // toward grey, the odd fleck lighter (darker on light grip).
  const grain = (base: number, r: number) =>
    r > 0.95 ? mix(base, light(base) ? 0x000000 : 0xffffff, 0.22) : r > 0.62 ? mix(base, 0x808080, 0.12) : base;
  const data = new Uint8Array(LONG * ACROSS * 4);
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < ACROSS; y++) {
    for (let x = 0; x < LONG; x++) {
      const r = rand();
      const what = design(id, x, y, length);
      const hex = what === 'wood' ? wood : grain(what === 'mark' ? mark : what ?? color, r);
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
  t.repeat.set(1 / length, 1 / width);
  t.offset.set(0.5, 0.5);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
