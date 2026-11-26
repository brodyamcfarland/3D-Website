import * as THREE from 'three';
import { toonColor } from '../render/materials';

/**
 * SCREAM KING (a hoodie, won by finishing every HALLOWEEN hunt): an ugly Halloween sweater. The
 * model takes the hood, pocket and drawstrings off and the ribbing goes orange (see
 * SkaterModel.setGear); this is what's knitted into it, laid just over the body as pixel-art
 * bands with the sweater showing between the stitches: a zigzag yoke round the chest, black bats and
 * pumpkins round the middle, SCREAM KING across the front, and a zigzag round each sleeve.
 */

/** The yarns: '.' is a gap, where the sweater itself shows. */
const YARN: Record<string, number> = {
  O: 0xff7a1a,
  W: 0xf4f1ea,
  G: 0x7ad13a,
  K: 0x15121a,
};

/** Knitted pixels, rows top down, as a texture (gaps see-through), repeated `across` times round. */
function knit(rows: string[], across = 1): THREE.DataTexture {
  const w = rows[0].length;
  const h = rows.length;
  const data = new Uint8Array(w * h * 4);
  rows.forEach((row, y) =>
    [...row].forEach((c, x) => {
      const yarn = YARN[c];
      if (yarn === undefined) return;
      // A DataTexture's first row is its bottom.
      const i = ((h - 1 - y) * w + x) * 4;
      data.set([(yarn >> 16) & 255, (yarn >> 8) & 255, yarn & 255, 255], i);
    }),
  );
  const texture = new THREE.DataTexture(data, w, h);
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.repeat.set(across, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Each knitted pattern's material, made the first time it's asked for and shared by every rider
 * wearing it (yours, friends', the title's): nothing about it changes, so one texture does.
 */
const knits = new Map<string, THREE.MeshToonMaterial>();
function knitted(name: string, rows: string[], across = 1): THREE.MeshToonMaterial {
  let material = knits.get(name);
  if (!material) {
    material = toonColor(0xffffff);
    material.map = knit(rows, across);
    material.alphaTest = 0.5;
    material.side = THREE.DoubleSide;
    knits.set(name, material);
  }
  return material;
}

/** A band round a lathed part (`sides` faces, as the body's lathed: see lathe in model.ts), one tile of its pattern a face. */
function band(profile: [number, number][], depth: number, sides: number, material: THREE.Material): THREE.Mesh {
  const g = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    sides,
    Math.PI / sides,
  ).scale(1, 1, depth);
  return new THREE.Mesh(g, material);
}

/** A zigzag between two lines, a tile a face. */
const ZIGZAG = ['OOOOOOOOOOOO', 'KKKKKKKKKKKK', '..W.....W...', 'G.....G.....', 'GG...GGG...G', '.GG.GG.GG.GG', '..GGG...GGG.', '...G.....G..', '.....W.....W', 'KKKKKKKKKKKK', 'OOOOOOOOOOOO'];
/** A pumpkin and a bat, a tile across two faces. */
const SPOOKS = [
  'OOOOOOOOOOOOOOOOOOOOOOOO',
  'KKKKKKKKKKKKKKKKKKKKKKKK',
  '.....G..........K.....K.',
  '...OOOOO.......KK.K.KK..',
  '..OOKOKOO.....KKKKKKKKK.',
  '.OOOOOOOOO....KK.KKK.KK.',
  '.OOKKKKKOO.......K.K....',
  '..OOOOOOO...............',
  '...OOOOO................',
  'W.....W.....W.....W.....',
  'KKKKKKKKKKKKKKKKKKKKKKKK',
  'OOOOOOOOOOOOOOOOOOOOOOOO',
];
/** The sleeves' zigzag, smaller. */
const SLEEVE = ['OOOOOOOO', 'G...G...', '.G.G.G.G', '..G...G.', 'OOOOOOOO'];

/** Pixel letters, 3 wide and 5 tall, for the chest. */
const LETTERS: Record<string, string[]> = {
  S: ['###', '#..', '###', '..#', '###'],
  C: ['###', '#..', '#..', '#..', '###'],
  R: ['##.', '#.#', '##.', '#.#', '#.#'],
  E: ['###', '#..', '##.', '#..', '###'],
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  M: ['#.#', '###', '###', '#.#', '#.#'],
  K: ['#.#', '#.#', '##.', '#.#', '#.#'],
  I: ['###', '.#.', '.#.', '.#.', '###'],
  N: ['#.#', '###', '###', '###', '#.#'],
  G: ['###', '#..', '#.#', '#.#', '###'],
};

/** SCREAM over KING on a `width` by 13 panel, KING between two pumpkins. */
export function chestPanel(width = 25): string[] {
  const rows = Array.from({ length: 13 }, () => [...'.'.repeat(width)]);
  const write = (word: string, top: number, yarn: string) => {
    const w = word.length * 4 - 1;
    let x = Math.floor((width - w) / 2);
    for (const ch of word) {
      LETTERS[ch].forEach((row, y) => [...row].forEach((c, dx) => c === '#' && (rows[top + y][x + dx] = yarn)));
      x += 4;
    }
  };
  write('SCREAM', 1, 'O');
  write('KING', 7, 'W');
  for (const x of [1, width - 4]) {
    rows[7][x + 1] = 'G';
    for (let y = 8; y <= 10; y++) for (let dx = 0; dx < 3; dx++) rows[y][x + dx] = 'O';
    rows[9][x + 1] = 'K';
  }
  return rows.map((r) => r.join(''));
}

/** How far out from the cloth the knitting sits (m). */
const OUT = 0.004;

/**
 * The knitting, hidden until worn: on the chest (which bends on its own) the yoke and the
 * lettering, on the body below it the bats and pumpkins, and on each upper sleeve its zigzag.
 * `depth` is the body's depth front to back as a share of its width (see HOODIE_DEPTH).
 */
export function screamSweater(chest: THREE.Object3D, body: THREE.Object3D, sleeves: THREE.Object3D[], depth: number): THREE.Object3D[] {
  // The yoke, round the chest above the lettering, following its profile (see buildTorso).
  const yoke = band(
    [
      [0.262 + OUT, 0.125],
      [0.256 + OUT, 0.215],
    ],
    depth,
    8,
    knitted('yoke', ZIGZAG, 8),
  );
  chest.add(yoke);
  // The lettering on the chest's flat front (0.21 wide), its face leaning back a touch as the chest narrows.
  const rows = chestPanel();
  const front = (r: number) => r * Math.cos(Math.PI / 8) * depth;
  const letters = new THREE.Mesh(new THREE.PlaneGeometry(0.205, (0.205 * rows.length) / rows[0].length), knitted('letters', rows));
  letters.position.set(0, 0.06, front(0.268) + OUT);
  letters.rotation.x = -Math.atan2(front(0.268) - front(0.262), 0.12);
  chest.add(letters);
  // Bats and pumpkins round the middle, where the pocket was.
  const middle = band(
    [
      [0.284 + OUT, 0.1],
      [0.28 + OUT, 0.21],
    ],
    depth,
    8,
    knitted('spooks', SPOOKS, 4),
  );
  body.add(middle);
  const parts: THREE.Object3D[] = [yoke, letters, middle];
  for (const sleeve of sleeves) {
    const stripe = band(
      [
        [0.112 + OUT, -0.24],
        [0.114 + OUT, -0.19],
      ],
      1,
      7,
      knitted('sleeve', SLEEVE, 7),
    );
    sleeve.add(stripe);
    parts.push(stripe);
  }
  for (const p of parts) p.visible = false;
  return parts;
}
