import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pixelMaterial } from '../render/materials';
import { paint, PALETTE, type Builder } from './builder';
import { StackSmoke, type SmokeStack } from './smoke';
import type { World } from './world';

/**
 * Props. Two kinds:
 * - Static street furniture (café tables, surfboards, plants, bikes, hydrants, string lights),
 *   built through the Builder so it merges into the chunk's one decor mesh: free to draw.
 * - Live props that react to the rider (cones, bins, A-frame signs and each map's own breakables you can knock flying,
 *   pigeons that scatter). Each kind is one InstancedMesh for the whole world, and a prop only
 *   costs anything while it's moving: resting ones sleep until the rider comes close.
 */

// ------------------------------------------------------------------ live props

export type KnockKind =
  | 'cone' | 'bin' | 'sign' | 'bottle' | 'glass'
  // Each map's own (placed by each map's builder): something that fits there to knock flying.
  | 'surfboard' | 'newsbox' | 'lantern' | 'can' | 'crate' | 'cart' | 'chair' | 'tyre' | 'gnome'
  | 'amphora' | 'book' | 'tray' | 'pint' | 'keg' | 'wetsign' | 'bag' | 'snowman';

interface KnockSpec {
  /** How close the rider's feet must come (m), how tall it stands, and the height it lies at once knocked down. */
  radius: number;
  height: number;
  lie: number;
  /** Heavier things fly less far. */
  mass: number;
}

const KNOCK: Record<KnockKind, KnockSpec> = {
  cone: { radius: 0.2, height: 0.38, lie: 0.16, mass: 1 },
  bin: { radius: 0.3, height: 0.83, lie: 0.28, mass: 2.4 },
  sign: { radius: 0.32, height: 0.78, lie: 0.06, mass: 1.4 },
  // Down a long table on the Vineyard: wide enough a reach that a board grinding the table's edge
  // clears them out, light enough to go flying.
  bottle: { radius: 0.12, height: 0.32, lie: 0.04, mass: 0.45 },
  glass: { radius: 0.1, height: 0.16, lie: 0.035, mass: 0.3 },
  // Venice: a board stood on its tail in the rack, tall and light, so it topples a long way.
  surfboard: { radius: 0.26, height: 1.9, lie: 0.04, mass: 1.1 },
  // San Fran: a coin-op newspaper box on its post, solid but not bolted down.
  newsbox: { radius: 0.28, height: 0.92, lie: 0.22, mass: 2.2 },
  // Tokyo: a paper lantern on its stand, and a drink can left on a ledge (cans go miles).
  lantern: { radius: 0.15, height: 0.5, lie: 0.13, mass: 0.4 },
  can: { radius: 0.06, height: 0.12, lie: 0.033, mass: 0.25 },
  // Bronx: two milk crates stacked.
  crate: { radius: 0.24, height: 0.64, lie: 0.16, mass: 1.5 },
  // LA River: a shopping cart, heavy, so it only rolls off a little way.
  cart: { radius: 0.42, height: 1.0, lie: 0.28, mass: 4.5 },
  // Barcelona: a café chair.
  chair: { radius: 0.24, height: 0.84, lie: 0.2, mass: 1.0 },
  // Skatelab: three tyres stacked.
  tyre: { radius: 0.32, height: 0.6, lie: 0.3, mass: 2.6 },
  // Sidewalk: a garden gnome.
  gnome: { radius: 0.14, height: 0.46, lie: 0.11, mass: 0.8 },
  // Athens: a clay amphora, round-bellied and heavy.
  amphora: { radius: 0.2, height: 0.7, lie: 0.17, mass: 1.8 },
  // School: a couple of books left on a ledge or bench, and a lunch tray.
  book: { radius: 0.13, height: 0.1, lie: 0.09, mass: 0.35 },
  tray: { radius: 0.2, height: 0.07, lie: 0.15, mass: 0.45 },
  // Dublin: a pint left on a sill or a table outside, and a keg by the pub door (barely moves).
  pint: { radius: 0.06, height: 0.16, lie: 0.04, mass: 0.3 },
  keg: { radius: 0.22, height: 0.6, lie: 0.21, mass: 5 },
  // The Mall: a yellow wet-floor sign, and a shopping bag set down by a bench.
  wetsign: { radius: 0.2, height: 0.62, lie: 0.05, mass: 0.7 },
  bag: { radius: 0.16, height: 0.4, lie: 0.07, mass: 0.35 },
  // The mountains: a snowman, three packed snowballs, about as heavy as a prop gets.
  snowman: { radius: 0.36, height: 1.25, lie: 0.32, mass: 6 },
};
const KINDS = Object.keys(KNOCK) as KnockKind[];

/** What the pigeons are for the theme (see PropField.setBirds). */
export type Birds = 'pigeon' | 'bat' | 'turkey';

export interface Knockable {
  kind: KnockKind;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  awake: boolean;
  /** Seconds before the rider can knock it again (so one pass is one hit). */
  cooldown: number;
}

export interface Pigeon {
  home: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  state: 'peck' | 'fly' | 'gone';
  time: number;
  phase: number;
}

/** What a chunk added to the prop field, so it can take them out again. */
export interface PropHandles {
  knockables: Knockable[];
  pigeons: Pigeon[];
  stacks: SmokeStack[];
}

const GRAVITY = 14;
const MAX_PER_KIND = 600;
const MAX_PIGEONS = 400;
/** Pigeons notice a rider this close, come back once the rider is this far off, and only animate this near. */
const SCATTER = 5;
const RETURN = 32;
const ANIMATE = 45;

const up = new THREE.Vector3(0, 1, 0);
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const v = new THREE.Vector3();
const v2 = new THREE.Vector3();
const scaleOne = new THREE.Vector3(1, 1, 1);
/** A prop's up, to see how upright it still stands. */
const propUp = new THREE.Vector3();
/** How far under the rider's feet the bottom of the wheels is (m): clearing a prop's top by less still hits it. */
const BOARD_UNDER = 0.12;
const wingLocal = new THREE.Matrix4();
const wingWorld = new THREE.Matrix4();

function coneGeometry(): THREE.BufferGeometry {
  const orange = 0xff8e6e;
  return mergeGeometries([
    paint(new THREE.BoxGeometry(0.36, 0.04, 0.36).translate(0, 0.02, 0), orange),
    paint(new THREE.CylinderGeometry(0.04, 0.15, 0.24, 8).translate(0, 0.16, 0), orange),
    paint(new THREE.CylinderGeometry(0.03, 0.045, 0.1, 8).translate(0, 0.33, 0), orange),
    // Reflective white collar.
    paint(new THREE.CylinderGeometry(0.045, 0.075, 0.08, 8).translate(0, 0.32, 0).scale(1.02, 1, 1.02), 0xfff8ec),
  ])!;
}

function binGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    paint(new THREE.CylinderGeometry(0.28, 0.25, 0.78, 10).translate(0, 0.39, 0), 0x2e6b4f),
    paint(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 10).translate(0, 0.8, 0), 0x1f4a37),
    paint(new THREE.CylinderGeometry(0.29, 0.29, 0.05, 10).translate(0, 0.52, 0), 0x3e8e5c),
  ])!;
}

function signGeometry(): THREE.BufferGeometry {
  // A-frame sandwich board: two boards with their feet apart leaning in to meet at the top (a
  // board 0.78 tall leaning 0.2 rad comes in 0.155), a chalk panel on each outer face.
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const board = new THREE.BoxGeometry(0.56, 0.78, 0.035).translate(0, 0.39, 0);
    board.rotateX(-side * 0.2).translate(0, 0, side * 0.16);
    parts.push(paint(board, 0x3a2818));
    const panel = new THREE.BoxGeometry(0.46, 0.5, 0.01).translate(0, 0.42, 0.02 * side);
    panel.rotateX(-side * 0.2).translate(0, 0, side * 0.16);
    parts.push(paint(panel, 0x1f2a24));
    const chalk = new THREE.BoxGeometry(0.3, 0.06, 0.012).translate(0, 0.5, 0.026 * side);
    chalk.rotateX(-side * 0.2).translate(0, 0, side * 0.16);
    parts.push(paint(chalk, 0xf4ead0));
  }
  return mergeGeometries(parts)!;
}

function pigeonBodyGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    paint(new THREE.BoxGeometry(0.12, 0.1, 0.2).translate(0, 0.09, 0), 0x8a8290),
    paint(new THREE.BoxGeometry(0.08, 0.08, 0.08).translate(0, 0.16, 0.1), 0x5b5663),
    paint(new THREE.BoxGeometry(0.03, 0.02, 0.04).translate(0, 0.15, 0.16), 0xffb07c),
    paint(new THREE.BoxGeometry(0.1, 0.03, 0.08).translate(0, 0.08, -0.13), 0x5b5663),
  ])!;
}

function pigeonWingGeometry(): THREE.BufferGeometry {
  // One wing, hinged at x = 0 and reaching out along +x; mirrored for the other side.
  return paint(new THREE.BoxGeometry(0.2, 0.02, 0.12).translate(0.1, 0, 0), 0x9fb4c8);
}

/** A wine bottle: dark glass, a long neck, a foil cap, a cream label. */
function bottleGeometry(): THREE.BufferGeometry {
  const glass = 0x2f4a2a;
  return mergeGeometries([
    paint(new THREE.CylinderGeometry(0.038, 0.038, 0.2, 8).translate(0, 0.1, 0), glass),
    paint(new THREE.CylinderGeometry(0.016, 0.034, 0.06, 8).translate(0, 0.23, 0), glass),
    paint(new THREE.CylinderGeometry(0.015, 0.015, 0.05, 6).translate(0, 0.285, 0), 0x6b1f3a),
    paint(new THREE.CylinderGeometry(0.0395, 0.0395, 0.07, 8).translate(0, 0.1, 0), 0xf4ead0),
  ])!;
}

/** A wine glass: a foot, a stem, a bowl with a little red in it. */
function glassGeometry(): THREE.BufferGeometry {
  const clear = 0xe8f2f4;
  return mergeGeometries([
    paint(new THREE.CylinderGeometry(0.035, 0.035, 0.008, 8).translate(0, 0.004, 0), clear),
    paint(new THREE.CylinderGeometry(0.006, 0.006, 0.07, 5).translate(0, 0.043, 0), clear),
    paint(new THREE.CylinderGeometry(0.038, 0.02, 0.07, 8).translate(0, 0.113, 0), clear),
    paint(new THREE.CylinderGeometry(0.03, 0.02, 0.03, 8).translate(0, 0.095, 0), 0x7a1f35),
  ])!;
}

// Each map's breakable, chunky like the rest: a few painted boxes and low cylinders, standing on y = 0.
function block(w: number, h: number, d: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry {
  return paint(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), color);
}

function drum(top: number, bottom: number, h: number, y: number, color: number, segments = 8): THREE.BufferGeometry {
  return paint(new THREE.CylinderGeometry(top, bottom, h, segments).translate(0, y + h / 2, 0), color);
}

/** A surfboard stood up on its tail: a long slab, a stringer down it, a darker nose. */
function surfboardGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    block(0.44, 1.7, 0.06, 0, 0, 0, 0x9fd3e6),
    block(0.3, 0.2, 0.06, 0, 1.7, 0, 0x9fd3e6),
    block(0.03, 1.8, 0.065, 0, 0.05, 0, 0x8b6b47),
    block(0.12, 0.08, 0.06, 0, 0, 0.05, 0x2b2b2b),
  ])!;
}

/** A coin-op newspaper box on a short post: a coloured cabinet, a window, a coin slot. */
function newsboxGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    block(0.1, 0.3, 0.1, 0, 0, 0, 0x2b2b2b),
    block(0.5, 0.6, 0.42, 0, 0.3, 0, 0xd9534f),
    block(0.38, 0.24, 0.02, 0, 0.56, 0.21, 0xd6e2ff),
    block(0.52, 0.04, 0.44, 0, 0.9, 0, 0xa83a36),
    block(0.06, 0.08, 0.02, 0.17, 0.42, 0.21, 0x9aa3ad),
  ])!;
}

/** A red paper lantern on a little stand, black caps top and bottom, a warm band round its middle. */
function lanternGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    drum(0.1, 0.1, 0.04, 0, 0x2b2b2b, 6),
    drum(0.11, 0.13, 0.18, 0.04, 0xd23a2e),
    drum(0.135, 0.135, 0.05, 0.2, 0xffd27a),
    drum(0.13, 0.11, 0.18, 0.24, 0xd23a2e),
    drum(0.08, 0.08, 0.06, 0.42, 0x2b2b2b, 6),
  ])!;
}

/** A drink can: a coloured body, a silver top. */
function canGeometry(): THREE.BufferGeometry {
  return mergeGeometries([drum(0.033, 0.033, 0.11, 0, 0x3a86ff, 6), drum(0.028, 0.033, 0.012, 0.11, 0xc9d1d9, 6)])!;
}

/** Two milk crates stacked: each a coloured box with dark slots on its sides. */
function crateGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  [0x2e6bc4, 0xd9534f].forEach((color, i) => {
    const y = i * 0.32;
    parts.push(block(0.4, 0.3, 0.4, 0, y, 0, color));
    // The slots, a dark band inset on all four faces (one box a hair wider and deeper each way).
    parts.push(block(0.405, 0.12, 0.34, 0, y + 0.1, 0, 0x1a1a1a), block(0.34, 0.12, 0.405, 0, y + 0.1, 0, 0x1a1a1a));
  });
  return mergeGeometries(parts)!;
}

/** A shopping cart: a wire basket up on a frame, a handle, four little wheels. */
function cartGeometry(): THREE.BufferGeometry {
  const wire = 0xc9d1d9;
  const parts = [
    block(0.55, 0.42, 0.85, 0, 0.5, 0, wire),
    block(0.5, 0.38, 0.8, 0, 0.53, 0.0, 0x6b7680),
    block(0.6, 0.04, 0.04, 0, 0.98, -0.46, 0xd23a2e),
    block(0.04, 0.4, 0.04, -0.26, 0.12, -0.38, wire),
    block(0.04, 0.4, 0.04, 0.26, 0.12, -0.38, wire),
    block(0.04, 0.4, 0.04, -0.2, 0.12, 0.36, wire),
    block(0.04, 0.4, 0.04, 0.2, 0.12, 0.36, wire),
    block(0.5, 0.03, 0.75, 0, 0.18, 0, wire),
  ];
  for (const [x, z] of [[-0.26, -0.38], [0.26, -0.38], [-0.2, 0.36], [0.2, 0.36]]) parts.push(block(0.04, 0.12, 0.1, x, 0, z, 0x2b2b2b));
  return mergeGeometries(parts)!;
}

/** A café chair: four legs, a seat, a slatted back. */
function chairGeometry(): THREE.BufferGeometry {
  const frame = 0x3a3f45;
  const parts = [block(0.4, 0.04, 0.4, 0, 0.44, 0, 0xc96a4a)];
  for (const x of [-0.17, 0.17]) for (const z of [-0.17, 0.17]) parts.push(block(0.035, 0.44, 0.035, x, 0, z, frame));
  for (const x of [-0.17, 0.17]) parts.push(block(0.035, 0.4, 0.035, x, 0.48, -0.17, frame));
  parts.push(block(0.38, 0.06, 0.03, 0, 0.62, -0.17, 0xc96a4a), block(0.38, 0.06, 0.03, 0, 0.76, -0.17, 0xc96a4a));
  return mergeGeometries(parts)!;
}

/** Three old tyres stacked: black rings with a grey hole showing on top. */
function tyreGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) parts.push(drum(0.3, 0.3, 0.19, i * 0.2, i === 1 ? 0x2b2b2b : 0x1f1f1f, 10));
  parts.push(drum(0.16, 0.16, 0.012, 0.6, 0x5b5663, 8));
  return mergeGeometries(parts)!;
}

/** A garden gnome: boots, a blue coat, a white beard, a pink nose, a tall red hat. */
function gnomeGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    block(0.18, 0.05, 0.14, 0, 0, 0.01, 0x3a2818),
    block(0.18, 0.16, 0.14, 0, 0.05, 0, 0x3a5f8f),
    block(0.14, 0.1, 0.12, 0, 0.21, 0, 0xf1c9a5),
    block(0.14, 0.1, 0.04, 0, 0.17, 0.07, 0xfff8ec),
    block(0.03, 0.03, 0.03, 0, 0.25, 0.075, 0xf7a9b8),
    paint(new THREE.ConeGeometry(0.09, 0.16, 6).translate(0, 0.38, 0), 0xd23a2e),
  ])!;
}

/** A clay amphora: a narrow foot, a round belly with a black-figure band, a neck, a lip, two handles. */
function amphoraGeometry(): THREE.BufferGeometry {
  const clay = 0xc96a3a;
  return mergeGeometries([
    drum(0.1, 0.06, 0.1, 0, clay),
    drum(0.19, 0.1, 0.18, 0.1, clay),
    drum(0.17, 0.195, 0.12, 0.28, 0x2b2018),
    drum(0.07, 0.17, 0.16, 0.4, clay),
    drum(0.06, 0.06, 0.1, 0.56, clay),
    drum(0.09, 0.07, 0.04, 0.66, clay),
    block(0.03, 0.18, 0.03, -0.13, 0.42, 0, clay),
    block(0.03, 0.18, 0.03, 0.13, 0.42, 0, clay),
  ])!;
}

/** Two school books, one on the other a little askew. */
function bookGeometry(): THREE.BufferGeometry {
  const top = new THREE.BoxGeometry(0.2, 0.045, 0.26).rotateY(0.3).translate(0, 0.07, 0);
  return mergeGeometries([
    block(0.22, 0.05, 0.28, 0, 0, 0, 0x3a86ff),
    block(0.21, 0.04, 0.005, 0, 0.005, 0.14, 0xfff8ec),
    paint(top, 0xe63946),
  ])!;
}

/** A lunch tray: an orange tray, a carton of milk, a slice of pizza, a dab of peas. */
function trayGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    block(0.4, 0.02, 0.3, 0, 0, 0, 0xf4a261),
    block(0.06, 0.05, 0.06, 0.12, 0.02, 0.07, 0xfff8ec),
    block(0.14, 0.015, 0.1, -0.06, 0.02, -0.04, 0xffd27a),
    block(0.07, 0.015, 0.07, 0.1, 0.02, -0.07, 0x6ab04c),
  ])!;
}

/** A pint of stout: the black body and its cream head. */
function pintGeometry(): THREE.BufferGeometry {
  return mergeGeometries([drum(0.04, 0.032, 0.13, 0, 0x1a120c, 6), drum(0.042, 0.04, 0.03, 0.13, 0xf4ead0, 6)])!;
}

/** A steel beer keg: the barrel, two rings round it, a coupler on top. */
function kegGeometry(): THREE.BufferGeometry {
  const steel = 0xb7c0c8;
  return mergeGeometries([
    drum(0.2, 0.2, 0.56, 0.02, steel, 10),
    drum(0.21, 0.21, 0.04, 0, 0x8a939b, 10),
    drum(0.21, 0.21, 0.04, 0.56, 0x8a939b, 10),
    drum(0.06, 0.06, 0.05, 0.58, 0x2b2b2b, 6),
  ])!;
}

/** A yellow wet-floor sign: two panels leaning in to meet at the top, a black stripe across each. */
function wetsignGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const panel = new THREE.BoxGeometry(0.3, 0.62, 0.02).translate(0, 0.31, 0);
    panel.rotateX(-side * 0.18).translate(0, 0, side * 0.1);
    parts.push(paint(panel, 0xffd23a));
    const stripe = new THREE.BoxGeometry(0.24, 0.06, 0.01).translate(0, 0.4, 0.012 * side);
    stripe.rotateX(-side * 0.18).translate(0, 0, side * 0.1);
    parts.push(paint(stripe, 0x1a1a1a));
  }
  return mergeGeometries(parts)!;
}

/** A shopping bag: a paper bag in a shop's colour, a white band, two cord handles, tissue sticking out. */
function bagGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    block(0.28, 0.3, 0.12, 0, 0, 0, 0xe85d8a),
    block(0.285, 0.05, 0.125, 0, 0.18, 0, 0xfff8ec),
    block(0.18, 0.06, 0.08, 0, 0.3, 0, 0xfff8ec),
    block(0.02, 0.1, 0.02, -0.07, 0.3, 0, 0x2b2b2b),
    block(0.02, 0.1, 0.02, 0.07, 0.3, 0, 0x2b2b2b),
    block(0.16, 0.02, 0.02, 0, 0.39, 0, 0x2b2b2b),
  ])!;
}

/** A snowman: three snowballs, coal eyes, a carrot nose, a stick arm each side, a red scarf. */
function snowmanGeometry(): THREE.BufferGeometry {
  const snow = 0xf4f8fb;
  return mergeGeometries([
    drum(0.3, 0.34, 0.5, 0, snow),
    drum(0.22, 0.27, 0.36, 0.5, snow),
    drum(0.23, 0.23, 0.05, 0.84, 0xd23a2e),
    drum(0.16, 0.19, 0.3, 0.89, snow),
    block(0.04, 0.04, 0.02, -0.06, 1.06, 0.17, 0x1a1a1a),
    block(0.04, 0.04, 0.02, 0.06, 1.06, 0.17, 0x1a1a1a),
    paint(new THREE.ConeGeometry(0.03, 0.14, 4).rotateX(Math.PI / 2).translate(0, 1.01, 0.24), 0xf28c28),
    block(0.36, 0.03, 0.03, -0.38, 0.68, 0, 0x5a3820),
    block(0.36, 0.03, 0.03, 0.38, 0.68, 0, 0x5a3820),
  ])!;
}

/** THANKSGIVING's mini turkey (see setBirds): a brown body, a fan of tail feathers, a red wattle. */
function turkeyBodyGeometry(): THREE.BufferGeometry {
  const parts = [
    paint(new THREE.BoxGeometry(0.14, 0.12, 0.18).translate(0, 0.1, 0), 0x6b4226),
    paint(new THREE.BoxGeometry(0.05, 0.1, 0.05).translate(0, 0.19, 0.09), 0x8a5a3a),
    paint(new THREE.BoxGeometry(0.06, 0.06, 0.06).translate(0, 0.25, 0.1), 0xc9b9a8),
    paint(new THREE.BoxGeometry(0.02, 0.02, 0.03).translate(0, 0.25, 0.14), 0xf2b04a),
    paint(new THREE.BoxGeometry(0.02, 0.05, 0.015).translate(0, 0.21, 0.135), 0xd23a2e),
  ];
  // The tail fanned up behind, banded orange, brown and cream.
  const bands = [0xc7642a, 0x6b4226, 0xe8c48a];
  for (let i = -2; i <= 2; i++) {
    const feather = new THREE.BoxGeometry(0.05, 0.16, 0.015).translate(0, 0.08, 0);
    feather.rotateZ(i * 0.32).translate(0, 0.12, -0.11);
    parts.push(paint(feather, bands[(i + 2) % 3]));
  }
  return mergeGeometries(parts)!;
}

/** A turkey's wing: short and brown, hinged at x = 0 like the pigeon's. */
function turkeyWingGeometry(): THREE.BufferGeometry {
  return paint(new THREE.BoxGeometry(0.16, 0.02, 0.12).translate(0.08, 0, 0), 0x5a3820);
}

/** HALLOWEEN's bat (see setBats): a furry black body, pointed ears, red eyes. */
function batBodyGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    paint(new THREE.BoxGeometry(0.1, 0.1, 0.16).translate(0, 0.1, 0), 0x1a1420),
    paint(new THREE.BoxGeometry(0.08, 0.07, 0.07).translate(0, 0.15, 0.09), 0x1a1420),
    paint(new THREE.BoxGeometry(0.02, 0.05, 0.02).translate(-0.025, 0.2, 0.09), 0x1a1420),
    paint(new THREE.BoxGeometry(0.02, 0.05, 0.02).translate(0.025, 0.2, 0.09), 0x1a1420),
    paint(new THREE.BoxGeometry(0.015, 0.015, 0.01).translate(-0.02, 0.16, 0.128), 0xff3a2a),
    paint(new THREE.BoxGeometry(0.015, 0.015, 0.01).translate(0.02, 0.16, 0.128), 0xff3a2a),
  ])!;
}

/** A bat's wing: wide and leathery, ragged at the trailing edge, hinged at x = 0 like the pigeon's. */
function batWingGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    paint(new THREE.BoxGeometry(0.3, 0.015, 0.12).translate(0.15, 0, 0.01), 0x2a1f30),
    paint(new THREE.BoxGeometry(0.06, 0.015, 0.06).translate(0.06, 0, -0.07), 0x2a1f30),
    paint(new THREE.BoxGeometry(0.06, 0.015, 0.06).translate(0.18, 0, -0.07), 0x2a1f30),
  ])!;
}

const SHAPES: Record<KnockKind, () => THREE.BufferGeometry> = {
  cone: coneGeometry, bin: binGeometry, sign: signGeometry, bottle: bottleGeometry, glass: glassGeometry,
  surfboard: surfboardGeometry, newsbox: newsboxGeometry, lantern: lanternGeometry, can: canGeometry,
  crate: crateGeometry, cart: cartGeometry, chair: chairGeometry, tyre: tyreGeometry, gnome: gnomeGeometry,
  amphora: amphoraGeometry, book: bookGeometry, tray: trayGeometry, pint: pintGeometry, keg: kegGeometry,
  wetsign: wetsignGeometry, bag: bagGeometry, snowman: snowmanGeometry,
};

function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, count: number, name: string): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = name;
  mesh.count = 0;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // Its own (plain) shadow material: sharing three's one between instanced and ordinary meshes
  // switches its shader back and forth every frame.
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial();
  // Instances move about; one mesh for the whole world is cheap enough not to cull.
  mesh.frustumCulled = false;
  return mesh;
}

export class PropField {
  group = new THREE.Group();
  knockables: Knockable[] = [];
  pigeons: Pigeon[] = [];
  private meshes: Partial<Record<KnockKind, THREE.InstancedMesh>> = {};
  private readonly material = pixelMaterial();
  private lists = Object.fromEntries(KINDS.map((kind) => [kind, [] as Knockable[]])) as Record<KnockKind, Knockable[]>;
  private pigeonBodies: THREE.InstancedMesh;
  private pigeonWings: THREE.InstancedMesh;
  private dirty = true;
  /** The kinds with a prop tumbling this tick, the only ones written again (see update). */
  private moving = new Set<KnockKind>();
  private time = 0;
  /** What the pigeons are dressed as for the theme (see setBirds), and each one's geometry, made when first wanted. */
  private birds: Birds = 'pigeon';
  private birdShapes: Partial<Record<Birds, [THREE.BufferGeometry, THREE.BufferGeometry]>> = {};
  /** Chimney pots puffing smoke (see smoke.ts). */
  readonly smoke = new StackSmoke();

  constructor() {
    this.group.name = 'props';
    this.pigeonBodies = instanced(pigeonBodyGeometry(), this.material, MAX_PIGEONS, 'pigeons');
    this.pigeonWings = instanced(pigeonWingGeometry(), this.material, MAX_PIGEONS * 2, 'pigeon wings');
    this.pigeonWings.castShadow = false;
    this.group.add(this.pigeonBodies, this.pigeonWings, this.smoke.mesh);
  }

  /**
   * A kind's one mesh, made the first time the map places one: a map only has the few kinds it
   * uses, not a mesh (and a draw) for every map's breakables.
   */
  private meshFor(kind: KnockKind): THREE.InstancedMesh {
    let mesh = this.meshes[kind];
    if (!mesh) {
      mesh = this.meshes[kind] = instanced(SHAPES[kind](), this.material, MAX_PER_KIND, `${kind}s`);
      this.group.add(mesh);
    }
    return mesh;
  }

  /**
   * HALLOWEEN (see theme.ts): every pigeon a bat, black with red eyes, moving just as the
   * pigeons do (pecking about, scattering from the rider). Off again, pigeons. Cheap to call every frame: it only swaps when it changes.
   */
  setBats(on: boolean): void {
    this.setBirds(on ? 'bat' : 'pigeon');
  }

  /**
   * The pigeons dressed for the theme (see theme.ts): bats at HALLOWEEN, mini turkeys at
   * THANKSGIVING, moving just as the pigeons do. Cheap to call every frame: it only swaps when it changes.
   */
  setBirds(birds: Birds): void {
    if (birds === this.birds) return;
    this.birdShapes.pigeon ??= [this.pigeonBodies.geometry, this.pigeonWings.geometry];
    this.birds = birds;
    this.birdShapes[birds] ??= birds === 'bat' ? [batBodyGeometry(), batWingGeometry()] : [turkeyBodyGeometry(), turkeyWingGeometry()];
    const [body, wing] = this.birdShapes[birds]!;
    this.pigeonBodies.geometry = body;
    this.pigeonWings.geometry = wing;
    this.dirty = true;
  }

  /** A cone, bin, sign, bottle, glass or one of the maps' own breakables standing at (x, y, z), turned `yaw`. */
  knockable(kind: KnockKind, x: number, y: number, z: number, yaw = 0): Knockable | null {
    if (this.lists[kind].length >= MAX_PER_KIND) return null;
    this.meshFor(kind);
    const k: Knockable = {
      kind,
      pos: new THREE.Vector3(x, y, z),
      quat: new THREE.Quaternion().setFromAxisAngle(up, yaw),
      vel: new THREE.Vector3(),
      spin: new THREE.Vector3(),
      awake: false,
      cooldown: 0,
    };
    this.knockables.push(k);
    this.lists[kind].push(k);
    this.dirty = true;
    return k;
  }

  /** A little flock pecking about around (x, y, z). */
  flock(x: number, y: number, z: number, count: number, rand: () => number): Pigeon[] {
    const made: Pigeon[] = [];
    for (let i = 0; i < count && this.pigeons.length < MAX_PIGEONS; i++) {
      const home = new THREE.Vector3(x + (rand() - 0.5) * 2.4, y, z + (rand() - 0.5) * 2.4);
      const p: Pigeon = { home, pos: home.clone(), vel: new THREE.Vector3(), yaw: rand() * Math.PI * 2, state: 'peck', time: 0, phase: rand() * 10 };
      this.pigeons.push(p);
      made.push(p);
    }
    this.dirty = true;
    return made;
  }

  /** Takes a streamed-out chunk's props away. */
  remove(handles: PropHandles): void {
    if (handles.knockables.length) {
      const gone = new Set(handles.knockables);
      this.knockables = this.knockables.filter((k) => !gone.has(k));
      for (const kind of Object.keys(this.lists) as KnockKind[]) this.lists[kind] = this.lists[kind].filter((k) => !gone.has(k));
    }
    if (handles.pigeons.length) {
      const gone = new Set(handles.pigeons);
      this.pigeons = this.pigeons.filter((p) => !gone.has(p));
    }
    this.smoke.remove(handles.stacks);
    this.dirty = true;
  }

  /** How many props there are now, to know what a build added. */
  mark(): { knockables: number; pigeons: number; stacks: number } {
    return { knockables: this.knockables.length, pigeons: this.pigeons.length, stacks: this.smoke.stacks.length };
  }

  since(mark: { knockables: number; pigeons: number; stacks: number }): PropHandles {
    return { knockables: this.knockables.slice(mark.knockables), pigeons: this.pigeons.slice(mark.pigeons), stacks: this.smoke.stacks.slice(mark.stacks) };
  }

  /** Knocks, tumbles and settles the live props, and flies the pigeons. `rider` is where the rider is and how fast. */
  update(dt: number, riderPos: THREE.Vector3, riderVel: THREE.Vector3, world: World): void {
    this.time += dt;
    const speed = Math.hypot(riderVel.x, riderVel.z);
    const moving = this.moving;
    moving.clear();
    for (const k of this.knockables) {
      if (k.cooldown > 0) k.cooldown = Math.max(0, k.cooldown - dt);
      const spec = KNOCK[k.kind];
      const dx = k.pos.x - riderPos.x;
      const dz = k.pos.z - riderPos.z;
      // Hit only where the board would really touch it: within its own width (and the board's
      // half), and below its top (standing, or lying down), so an ollie that clears it leaves it be.
      // (The cheap test first: nearly all of them are nowhere near.)
      if (dx * dx + dz * dz < (spec.radius + 0.16) ** 2 && speed > 0.8 && k.cooldown === 0) {
        const upright = Math.abs(propUp.set(0, 1, 0).applyQuaternion(k.quat).y);
        const top = THREE.MathUtils.lerp(spec.lie * 2, spec.height, upright);
        const above = riderPos.y - k.pos.y;
        if (above > -0.4 && above - BOARD_UNDER < top) this.knock(k, riderVel, speed, dx, dz);
      }
      if (k.awake) {
        this.tumble(k, spec, dt, world);
        moving.add(k.kind);
      }
    }
    // Only what moved is written again (all of it when props came or went).
    if (this.dirty || moving.size) this.writeKnockables(this.dirty ? null : moving);
    this.flyPigeons(dt, riderPos);
    this.smoke.update(dt, riderPos);
    this.dirty = false;
  }

  private knock(k: Knockable, riderVel: THREE.Vector3, speed: number, dx: number, dz: number): void {
    const spec = KNOCK[k.kind];
    const away = v.set(dx, 0, dz);
    if (away.lengthSq() < 1e-4) away.set(riderVel.x, 0, riderVel.z);
    away.normalize();
    // Carried along with the rider, pushed off to the side it was hit on, and popped up a little.
    k.vel.set(riderVel.x, 0, riderVel.z).multiplyScalar(0.85 / Math.sqrt(spec.mass));
    k.vel.addScaledVector(away, (1.2 + speed * 0.15) / spec.mass);
    k.vel.y = (1.4 + speed * 0.18) / Math.sqrt(spec.mass);
    // Tumble end over end about the axis across its flight.
    const axis = v2.set(k.vel.z, 0, -k.vel.x).normalize();
    k.spin.copy(axis).multiplyScalar((5 + speed * 0.6) / spec.mass);
    k.awake = true;
    k.cooldown = 0.6;
  }

  private tumble(k: Knockable, spec: KnockSpec, dt: number, world: World): void {
    k.vel.y -= GRAVITY * dt;
    k.pos.addScaledVector(k.vel, dt);
    const angle = k.spin.length() * dt;
    if (angle > 1e-5) {
      q.setFromAxisAngle(v.copy(k.spin).normalize(), angle);
      k.quat.premultiply(q).normalize();
    }
    const ground = world.groundAt(k.pos.x, k.pos.z, k.pos.y + 0.5).height;
    const lie = this.lyingHeight(k, spec);
    if (k.pos.y <= ground + lie) {
      k.pos.y = ground + lie;
      if (k.vel.y < 0) k.vel.y *= -0.3;
      k.vel.x *= 0.72;
      k.vel.z *= 0.72;
      k.spin.multiplyScalar(0.6);
      // Settle onto its side (or back upright if it landed that way).
      q2.copy(this.restingPose(k));
      k.quat.slerp(q2, 0.25);
      if (k.vel.lengthSq() < 0.04 && k.spin.lengthSq() < 0.2) {
        k.quat.copy(q2);
        k.pos.y = ground + this.lyingHeight(k, spec);
        k.vel.set(0, 0, 0);
        k.spin.set(0, 0, 0);
        k.awake = false;
      }
    }
  }

  /** Upright stands on its base; anything else lies on its side. */
  private lyingHeight(k: Knockable, spec: KnockSpec): number {
    return v.copy(up).applyQuaternion(k.quat).y > 0.8 ? 0 : spec.lie;
  }

  private restingPose(k: Knockable): THREE.Quaternion {
    const top = v.copy(up).applyQuaternion(k.quat);
    if (top.y > 0.8) {
      // Back on its base: keep the heading.
      const fwd = v2.set(0, 0, 1).applyQuaternion(k.quat).setY(0);
      return q.setFromAxisAngle(up, Math.atan2(fwd.x, fwd.z));
    }
    // On its side: its top points out along the ground the way it's leaning.
    top.setY(0);
    if (top.lengthSq() < 1e-4) top.set(1, 0, 0);
    return q.setFromUnitVectors(up, top.normalize());
  }

  private writeKnockables(only: Set<KnockKind> | null): void {
    for (const kind of Object.keys(this.lists) as KnockKind[]) {
      if (only && !only.has(kind)) continue;
      const mesh = this.meshes[kind];
      if (!mesh) continue;
      const list = this.lists[kind];
      list.forEach((k, i) => mesh.setMatrixAt(i, m4.compose(k.pos, k.quat, scaleOne)));
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private flyPigeons(dt: number, riderPos: THREE.Vector3): void {
    const bodies = this.pigeonBodies;
    const wings = this.pigeonWings;
    let wrote = this.dirty;
    this.pigeons.forEach((p, i) => {
      const dx = p.pos.x - riderPos.x;
      const dz = p.pos.z - riderPos.z;
      const d2 = dx * dx + dz * dz;
      const far = d2 > ANIMATE * ANIMATE;
      if (p.state === 'peck' && d2 < SCATTER * SCATTER && Math.abs(riderPos.y - p.pos.y) < 3) {
        // Up and away from the rider, a touch of randomness each.
        p.state = 'fly';
        p.time = 0;
        const d = Math.sqrt(d2) || 1;
        p.vel.set((dx / d) * (2.5 + Math.sin(p.phase) * 0.8), 3.2 + Math.cos(p.phase * 1.7), (dz / d) * (2.5 + Math.cos(p.phase) * 0.8));
        p.yaw = Math.atan2(p.vel.x, p.vel.z);
      }
      if (p.state === 'fly') {
        p.time += dt;
        p.vel.y += 1.2 * dt;
        p.vel.x *= 1 + 0.4 * dt;
        p.vel.z *= 1 + 0.4 * dt;
        p.pos.addScaledVector(p.vel, dt);
        if (p.time > 6) p.state = 'gone';
      } else if (p.state === 'gone') {
        // Back to the same patch once the rider's well away.
        if ((p.home.x - riderPos.x) ** 2 + (p.home.z - riderPos.z) ** 2 > RETURN * RETURN) {
          p.state = 'peck';
          p.pos.copy(p.home);
          p.vel.set(0, 0, 0);
        }
      } else if (far && !this.dirty) {
        return; // Pecking out of sight: leave it as it was.
      } else {
        // Shuffle round a little while pecking.
        p.yaw += Math.sin((this.time + p.phase) * 0.7) * 0.4 * dt;
      }
      wrote = true;
      this.writePigeon(p, i, bodies, wings);
    });
    if (wrote) {
      bodies.count = this.pigeons.length;
      wings.count = this.pigeons.length * 2;
      bodies.instanceMatrix.needsUpdate = true;
      wings.instanceMatrix.needsUpdate = true;
    }
  }

  private writePigeon(p: Pigeon, i: number, bodies: THREE.InstancedMesh, wings: THREE.InstancedMesh): void {
    if (p.state === 'gone') {
      m4.makeScale(0, 0, 0);
      bodies.setMatrixAt(i, m4);
      wings.setMatrixAt(i * 2, m4);
      wings.setMatrixAt(i * 2 + 1, m4);
      return;
    }
    const t = this.time + p.phase;
    let flap: number;
    const body = q.setFromAxisAngle(up, p.yaw);
    if (p.state === 'fly') {
      flap = Math.sin(t * 22) * 0.9;
      // Nose up as it climbs away.
      body.multiply(q2.setFromAxisAngle(v.set(1, 0, 0), -0.35));
    } else {
      // Pecking: now and then dip the head and shuffle round.
      const peck = Math.max(0, Math.sin(t * 2.3)) ** 6;
      body.multiply(q2.setFromAxisAngle(v.set(1, 0, 0), peck * 0.5));
      flap = -1.25;
    }
    m4.compose(p.pos, body, scaleOne);
    bodies.setMatrixAt(i, m4);
    for (const side of [-1, 1]) {
      // Hinged at the shoulder, raised and lowered about the body's length.
      wingLocal.compose(v.set(side * 0.05, 0.11, 0.01), q2.setFromAxisAngle(v2.set(0, 0, 1), side * flap), v2.set(side, 1, 1));
      wingWorld.multiplyMatrices(m4, wingLocal);
      wings.setMatrixAt(i * 2 + (side > 0 ? 1 : 0), wingWorld);
    }
  }
}

// ------------------------------------------------------------------ static street furniture

/** Round café table with two chairs under a striped umbrella. */
export function cafeSet(b: Builder, x: number, z: number, rand: () => number): void {
  const canvas = [0xe63946, 0x2a9d8f, 0xf4a261, 0x3a86ff, 0xf7a9b8][Math.floor(rand() * 5)];
  b.cylinder(x, 0, z, 0.05, 0.72, PALETTE.metalDark, 6);
  b.cylinder(x, 0.72, z, 0.45, 0.04, 0xf4f1e6, 10);
  b.cylinder(x, 0, z, 0.22, 0.03, PALETTE.metalDark, 8);
  for (const side of [-1, 1]) {
    const cx = x + side * 0.62;
    b.box(cx, 0, z, 0.36, 0.42, 0.36, PALETTE.metalDark);
    b.box(cx + side * 0.16, 0.42, z, 0.04, 0.4, 0.36, PALETTE.metalDark);
  }
  // Umbrella: pole and a shallow cone canopy, panels alternating white.
  b.cylinder(x, 0.76, z, 0.025, 1.5, 0xf4f1e6, 6);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const g = new THREE.CylinderGeometry(0.02, 1.05, 0.32, 8, 1, false, a, Math.PI / 4).translate(x, 2.1, z);
    b.geometry(g, i % 2 ? canvas : 0xfff8ec);
  }
  const table = b.blocker(x, z, 0.5, 0.5, 0.75);
  // A local on each chair (see npc/bots.ts), sat back on it facing the table.
  for (const side of [-1, 1]) b.world.hangouts.push({ pos: new THREE.Vector3(x + side * 0.7, 0.42, z), facing: new THREE.Vector3(-side, 0, 0), pose: 'sit', anchor: table });
}

/** Surfboards leaning against a wall, their tails on the ground. `face` is the wall's outward direction (±z). */
export function surfboards(b: Builder, x: number, z: number, face: 1 | -1, rand: () => number): void {
  const count = 2 + Math.floor(rand() * 3);
  const colors = [0xfff8ec, 0x9fd3e6, 0xf7a9b8, 0xffd27a, 0x06d6a0, 0xffb07c];
  for (let i = 0; i < count; i++) {
    const len = 1.8 + rand() * 0.6;
    const bx = x + (i - (count - 1) / 2) * 0.55;
    const g = new THREE.BoxGeometry(0.46, len, 0.06).translate(0, len / 2, 0);
    g.rotateX(-face * 0.22).translate(bx, 0, z + face * 0.25);
    b.geometry(g, colors[Math.floor(rand() * colors.length)]);
    // Stringer down the middle and a nose tip: over the deck it lies on (see Builder.over).
    const s = new THREE.BoxGeometry(0.03, len * 0.9, 0.065).translate(0, len / 2, 0);
    s.rotateX(-face * 0.22).translate(bx, 0, z + face * 0.25);
    b.over(() => b.geometry(s, 0x8b6b47));
  }
}

/**
 * A surf rack against a wall (the wall off toward +z, or -z with `back` -1): two posts and a bar,
 * with `boards` surfboards stood up in front of it on their tails in its slotted foot, live, so they go flying.
 */
export function surfRack(b: Builder, x: number, z: number, boards: number, d: { next(): number }, back: 1 | -1 = 1): void {
  const half = boards * 0.28 + 0.05;
  for (const side of [-1, 1]) b.box(x + side * half, 0, z + back * 0.14, 0.06, 1.2, 0.06, PALETTE.metalDark);
  b.box(x, 1.05, z + back * 0.14, half * 2 + 0.06, 0.06, 0.06, PALETTE.metalDark);
  b.box(x, 0, z, half * 2, 0.08, 0.3, 0x5b5663);
  for (let i = 0; i < boards; i++) b.world.props?.knockable('surfboard', x + (i - (boards - 1) / 2) * 0.55, 0, z, (d.next() - 0.5) * 0.2);
}

/**
 * A little café table with a chair either side of it along x, the chairs live to knock flying.
 * `y` is where the table stands in the builder, `propY` where that is in the world (they differ
 * on a map that builds a piece at one level and lowers it into place: see barcelona.ts).
 */
export function cafeChairs(b: Builder, x: number, z: number, d: { next(): number }, y = 0, propY = y): void {
  b.cylinder(x, y, z, 0.04, 0.72, PALETTE.metalDark, 6);
  b.cylinder(x, y + 0.72, z, 0.32, 0.04, 0xf4f1e6, 8);
  b.cylinder(x, y, z, 0.18, 0.03, PALETTE.metalDark, 6);
  b.blocker(x, z, 0.34, 0.34, 0.75, y);
  for (const side of [-1, 1]) b.world.props?.knockable('chair', x + side * 0.55, propY, z + (d.next() - 0.5) * 0.15, -side * Math.PI / 2 + (d.next() - 0.5) * 0.4);
}

/** A potted plant: a pot and a leafy clump. */
export function pottedPlant(b: Builder, x: number, z: number, rand: () => number, y = 0): void {
  const pot = [0xc96a4a, 0xd8b89a, 0x6e2a35, 0x5b5663][Math.floor(rand() * 4)];
  const h = 0.35 + rand() * 0.2;
  b.cylinder(x, y, z, 0.24, h, pot, 8, 0.3);
  b.cylinder(x, y + h, z, 0.3, 0.04, 0x3a2818, 8);
  for (let i = 0; i < 4; i++) {
    const a = rand() * Math.PI * 2;
    const r = 0.1 + rand() * 0.12;
    const size = 0.24 + rand() * 0.14;
    b.box(x + Math.cos(a) * r, y + h + 0.02 + rand() * 0.25, z + Math.sin(a) * r, size, size * 1.2, size, i % 2 ? PALETTE.palmLeaf : PALETTE.palmLeafLight, a, 'leaves');
  }
}

/** A bike leaning on a stand: two wheels, a frame, bars and a seat. Runs along x. */
export function bike(b: Builder, x: number, z: number, rand: () => number, y = 0): void {
  const frame = [0xe63946, 0x3a86ff, 0x06d6a0, 0xffbe0b, 0xfff8ec][Math.floor(rand() * 5)];
  for (const wx of [-0.5, 0.5]) {
    const wheel = new THREE.CylinderGeometry(0.33, 0.33, 0.04, 12).rotateX(Math.PI / 2).translate(x + wx, y + 0.33, z);
    b.geometry(wheel, 0x2b2b2b);
    const hub = new THREE.CylinderGeometry(0.25, 0.25, 0.045, 12).rotateX(Math.PI / 2).translate(x + wx, y + 0.33, z);
    b.geometry(hub, 0x9aa3ad);
  }
  const tube = (ax: number, ay: number, bx: number, by: number) => {
    const len = Math.hypot(bx - ax, by - ay);
    const g = new THREE.BoxGeometry(len, 0.04, 0.04).rotateZ(Math.atan2(by - ay, bx - ax)).translate(x + (ax + bx) / 2, y + (ay + by) / 2, z);
    b.geometry(g, frame);
  };
  tube(-0.5, 0.33, -0.05, 0.36);
  tube(-0.05, 0.36, 0.38, 0.62);
  tube(-0.5, 0.33, -0.12, 0.66);
  tube(-0.12, 0.66, 0.38, 0.62);
  tube(0.38, 0.62, 0.5, 0.33);
  tube(-0.12, 0.66, -0.1, 0.8);
  b.box(x - 0.1, y + 0.8, z, 0.2, 0.04, 0.08, 0x2b2b2b);
  b.box(x + 0.42, y + 0.82, z, 0.04, 0.04, 0.44, 0x2b2b2b);
  b.box(x + 0.38, y + 0.62, z, 0.04, 0.22, 0.04, frame);
}

/** A red fire hydrant with its caps. */
export function hydrant(b: Builder, x: number, z: number, y = 0): void {
  const red = 0xd9534f;
  b.cylinder(x, y, z, 0.13, 0.5, red, 8);
  b.cylinder(x, y + 0.5, z, 0.1, 0.12, red, 8, 0.05);
  b.box(x, y + 0.3, z, 0.36, 0.1, 0.1, red);
  b.box(x, y + 0.3, z, 0.1, 0.1, 0.3, 0xf2c94c);
  b.cylinder(x, y, z, 0.17, 0.05, 0x6e2a35, 8);
  b.blocker(x, z, 0.16, 0.16, 0.6, y);
}

/** Newspaper vending box on its stand. */
export function newsBox(b: Builder, x: number, z: number, yaw: number, rand: () => number, y = 0): void {
  const color = [0x3a5f8f, 0xd9534f, 0x2e6b4f, 0xf2c94c][Math.floor(rand() * 4)];
  b.box(x, y, z, 0.1, 0.3, 0.1, PALETTE.metalDark, yaw);
  b.box(x, y + 0.3, z, 0.5, 0.62, 0.42, color, yaw);
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  b.box(x + s * 0.21, y + 0.62, z + c * 0.21, 0.38, 0.24, 0.02, 0xd6e2ff, yaw);
  b.blocker(x, z, 0.26, 0.26, 0.92, y, yaw);
}

/** A street tree in a square iron grate. */
export function streetTree(b: Builder, x: number, z: number, rand: () => number, y = 0): void {
  b.box(x, y + 0.005, z, 1.1, 0.02, 1.1, 0x3a2818);
  const h = 2.4 + rand() * 1.2;
  b.cylinder(x, y, z, 0.12, h, PALETTE.palmTrunk, 6, 0.09, 'planks');
  for (let i = 0; i < 6; i++) {
    const a = rand() * Math.PI * 2;
    const r = rand() * 0.7;
    const s = 0.7 + rand() * 0.5;
    b.box(x + Math.cos(a) * r, y + h - 0.3 + rand() * 0.9, z + Math.sin(a) * r, s, s * 0.8, s, i % 2 ? PALETTE.palmLeaf : PALETTE.palmLeafLight, a, 'leaves');
  }
  b.blocker(x, z, 0.14, 0.14, h, y);
}

/** A string of warm bulbs sagging between two points. */
export function stringLights(b: Builder, from: THREE.Vector3, to: THREE.Vector3, sag = 0.5, rand: () => number = Math.random): void {
  const span = from.distanceTo(to);
  const bulbs = Math.max(3, Math.round(span / 0.6));
  const colors = [0xffd27a, 0xffe0a8, 0xf7a9b8, 0x9fd3e6, 0xffc070];
  let prev = from.clone();
  for (let i = 1; i <= bulbs; i++) {
    const t = i / bulbs;
    const p = from.clone().lerp(to, t);
    p.y -= Math.sin(t * Math.PI) * sag;
    // Wire.
    const mid = prev.clone().add(p).multiplyScalar(0.5);
    const len = prev.distanceTo(p);
    const wire = new THREE.BoxGeometry(len, 0.015, 0.015);
    wire.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), p.clone().sub(prev).normalize()));
    wire.translate(mid.x, mid.y, mid.z);
    b.geometry(wire, 0x2b2b2b);
    if (i < bulbs) b.box(p.x, p.y - 0.13, p.z, 0.11, 0.13, 0.11, colors[Math.floor(rand() * colors.length)], 0, 'glow');
    prev = p;
  }
}
