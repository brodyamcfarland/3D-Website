import * as THREE from 'three';
import { toonColor } from '../render/materials';

/**
 * The skate shoe, shaped like a shoe rather than built from blocks: a low-top basketball-style
 * skate shoe (the classic two-tone panelled low-top, no logo), pointing across the board (+Z), its
 * heel at z = −0.1 and its toe at z = 0.2, standing on y = 0.
 *
 * Each part is a tube run heel to toe, its cross-section a rounded square (a superellipse) that
 * follows the shoe's footprint: a rounded heel, in a little at the arch, out wide across the
 * ball of the foot, round to the toe. The toe springs up off the ground the way a worn shoe's
 * does. Bottom up:
 *
 * - a thin flat midsole (white, or gum, or whatever the colourway's is) over an outsole in the shoe's colour;
 * - the upper in the base colour: rounded over the top, high at the padded collar, sloping down
 *   over the laces to a low rounded toe box, perforated across the top;
 * - the overlays in the shoe's colour, two-tone like the classic low-top: the mudguard wrapped
 *   low round the toe, the eyestay down the lace panel and dropping to the sole at midfoot, the
 *   heel counter sweeping forward from the heel, and the padded collar;
 * - wide flat laces and a fat padded tongue standing up, in the base colour.
 *
 * An overlay is the upper's own shape grown a touch, cut to a band (see TubeSpec.floor and cap):
 * the cut follows the surface exactly, so its edges come out clean and straight.
 *
 * Ten points round each tube and a dozen or so along it: a couple of thousand points a shoe.
 * Its parts are left unnamed so mergeRig folds each colour into one draw call.
 */

/** The footprint: [z, half-width] heel to toe (m). */
const PLAN: [number, number][] = [
  [-0.1, 0.034],
  [-0.093, 0.048],
  [-0.08, 0.057],
  [-0.055, 0.062],
  [-0.02, 0.063],
  [0.03, 0.068],
  [0.08, 0.077],
  [0.12, 0.079],
  [0.15, 0.074],
  [0.172, 0.063],
  [0.188, 0.047],
  [0.197, 0.03],
  [0.2, 0.014],
];

/** The top of the upper along its middle: [z, height] heel to toe (m). */
const TOP: [number, number][] = [
  [-0.1, 0.13],
  [-0.075, 0.148],
  [-0.045, 0.152],
  [-0.015, 0.15],
  [0.025, 0.136],
  [0.065, 0.12],
  [0.105, 0.103],
  [0.14, 0.088],
  [0.17, 0.076],
  [0.2, 0.06],
];

/** Where the toe starts to spring up, and how high its tip lifts (m). */
const SPRING_FROM = 0.13;
const SPRING = 0.012;
/** Points round each tube, and stations heel to toe along the whole shoe (a shorter part, fewer). */
const SIDES = 10;
const STATIONS = 14;

/** `table` read at z, straight between its entries. */
function lookup(table: [number, number][], z: number): number {
  if (z <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [z1, v1] = table[i];
    if (z <= z1) {
      const [z0, v0] = table[i - 1];
      return v0 + ((v1 - v0) * (z - z0)) / (z1 - z0);
    }
  }
  return table[table.length - 1][1];
}

/** How far the sole lifts off the ground at z: the toe spring. */
export function toeSpring(z: number): number {
  const t = Math.max(0, (z - SPRING_FROM) / (0.2 - SPRING_FROM));
  return SPRING * t * t;
}

/** The footprint's half-width at z, and the upper's top along its middle. */
export const shoePlan = (z: number): number => lookup(PLAN, z);
export const shoeTop = (z: number): number => lookup(TOP, z);

interface TubeSpec {
  /** Heel and toe ends of this part (m along the shoe). */
  from: number;
  to: number;
  /** Its bottom and top at z, before the toe spring. */
  bottom: (z: number) => number;
  top: (z: number) => number;
  /** Out past the footprint (m), so it sits over what's under it. */
  grow: number;
  /** How square its cross-section is: 2 an ellipse, higher squarer. */
  square: number;
  /** An overlay's band: only the surface from `floor` up to `cap` at z (m, before the toe spring); the rest folded onto its edges. */
  floor?: (z: number) => number;
  cap?: (z: number) => number;
}

/** One part: a closed tube heel to toe, capped at both ends. */
function tube(spec: TubeSpec, color: number): THREE.Mesh {
  const positions: number[] = [];
  const index: number[] = [];
  const e = 2 / spec.square;
  const stations = Math.max(4, Math.round((STATIONS * (spec.to - spec.from)) / 0.3));
  const ring = (z: number) => {
    const w = shoePlan(z) + spec.grow;
    const lift = toeSpring(z);
    const yb = spec.bottom(z) + lift;
    const yt = spec.top(z) + lift + spec.grow * 0.5;
    const mid = (yb + yt) / 2;
    const half = (yt - yb) / 2;
    const lo = spec.floor ? spec.floor(z) + lift : -Infinity;
    const hi = spec.cap ? spec.cap(z) + lift : Infinity;
    for (let j = 0; j < SIDES; j++) {
      const a = ((j + 0.5) / SIDES) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      let x = w * Math.sign(c) * Math.abs(c) ** e;
      let y = mid + half * Math.sign(s) * Math.abs(s) ** e;
      // Outside the band: moved along the surface to its edge (the point on the outline at that height).
      if (y < lo || y > hi) {
        y = Math.min(Math.max(y, lo), hi);
        const t = Math.min(1, Math.abs((y - mid) / half));
        x = Math.sign(c) * w * Math.max(0, 1 - t ** spec.square) ** (1 / spec.square);
      }
      positions.push(x, y, z);
    }
  };
  for (let i = 0; i < stations; i++) ring(spec.from + ((spec.to - spec.from) * i) / (stations - 1));
  for (let i = 0; i < stations - 1; i++)
    for (let j = 0; j < SIDES; j++) {
      const a = i * SIDES + j;
      const b = i * SIDES + ((j + 1) % SIDES);
      index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
  // The ends: a point in the middle of each, fanned round.
  for (const [i, flip] of [
    [0, true],
    [stations - 1, false],
  ] as const) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let j = 0; j < SIDES; j++) {
      x += positions[(i * SIDES + j) * 3];
      y += positions[(i * SIDES + j) * 3 + 1];
      z += positions[(i * SIDES + j) * 3 + 2];
    }
    const centre = positions.length / 3;
    positions.push(x / SIDES, y / SIDES, z / SIDES);
    for (let j = 0; j < SIDES; j++) {
      const a = i * SIDES + j;
      const b = i * SIDES + ((j + 1) % SIDES);
      if (flip) index.push(centre, b, a);
      else index.push(centre, a, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, toonColor(color));
  return mesh;
}

/** A small box, placed and tipped (x radians) like the lace panel under it. */
function piece(w: number, h: number, d: number, color: number, x: number, z: number, above: number): THREE.Mesh {
  const y = shoeTop(z) + toeSpring(z) + above;
  const slope = Math.atan2(shoeTop(z + 0.01) - shoeTop(z - 0.01), 0.02);
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toonColor(color));
  m.position.set(x, y, z);
  m.rotation.x = -slope;
  return m;
}

/** How far an overlay stands proud of the upper (m). */
const PROUD = 0.0025;

/**
 * The shoe's parts, in a group standing on the ground, toe toward +Z, in its colourway: `paint`
 * the overlays and the outsole, `base` the upper, laces and tongue, `mid` the midsole, `inside`
 * the dark of the ankle opening. (The locker repaints each by its colour: see SkaterModel.setGear.)
 */
export function buildShoe(paint: number, base: number, mid: number, inside = 0x141217): THREE.Group {
  const g = new THREE.Group();
  const HEEL = -0.1;
  const TOE = 0.2;
  const upper = { bottom: () => 0.022, top: shoeTop, square: 2.8 };
  // Outsole and midsole: thin and flat.
  g.add(tube({ from: HEEL, to: TOE, bottom: () => 0, top: () => 0.008, grow: 0.002, square: 8 }, paint));
  g.add(tube({ from: HEEL, to: TOE, bottom: () => 0.006, top: () => 0.028, grow: 0.0035, square: 7 }, mid));
  // The upper.
  g.add(tube({ from: HEEL + 0.004, to: TOE - 0.004, ...upper, grow: -0.002 }, base));
  // The overlays. The mudguard, low round the toe, rising a little over the very front.
  g.add(tube({ from: 0.035, to: TOE - 0.003, ...upper, grow: PROUD, cap: (z) => 0.042 + 0.008 * Math.max(0, (z - 0.15) / 0.05) }, paint));
  // The heel counter, up to under the collar at the heel, sweeping down and forward to midfoot.
  const heelTop = shoeTop(-0.07) - 0.03;
  g.add(tube({ from: HEEL + 0.002, to: -0.02, ...upper, grow: PROUD, cap: (z) => (z < -0.07 ? shoeTop(z) - 0.03 : heelTop + ((0.042 - heelTop) * (z + 0.07)) / 0.05) }, paint));
  // The eyestay: along the top either side of the laces, and its drop down the side to the sole at midfoot.
  g.add(tube({ from: -0.03, to: 0.125, ...upper, grow: PROUD * 1.6, floor: (z) => shoeTop(z) - 0.016 }, paint));
  g.add(tube({ from: 0.022, to: 0.042, ...upper, grow: PROUD * 1.2 }, paint));
  // Perforations across the top of the toe box.
  for (const z of [0.14, 0.158, 0.176]) for (const x of [-0.02, 0, 0.02]) g.add(piece(0.005, 0.004, 0.005, shade(base, 0.7), x + (z === 0.158 ? 0.01 : 0), z, -0.0005));
  // Wide flat laces across the panel, in the base colour.
  for (const z of [0.0, 0.026, 0.052, 0.078, 0.104]) g.add(piece(0.05, 0.007, 0.012, base, 0, z, 0.0035));
  // The fat padded tongue, standing up out of the laces.
  const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.045, 0.03), toonColor(base));
  tongue.position.set(0, 0.163, -0.022);
  tongue.rotation.x = -0.35;
  g.add(tongue);
  // The padded collar round the ankle opening, and the dark opening inside it.
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 14), toonColor(paint));
  collar.scale.set(0.052, 0.018, 0.044);
  collar.position.set(0, 0.144, -0.052);
  g.add(collar);
  const opening = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 14), toonColor(inside));
  opening.scale.set(0.04, 0.004, 0.033);
  opening.position.set(0, 0.154, -0.052);
  g.add(opening);
  return g;
}

/** A colour darkened (or lightened, past 1) by `k`. */
function shade(color: number, k: number): number {
  return new THREE.Color(color).multiplyScalar(k).getHex();
}
