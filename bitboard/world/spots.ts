import * as THREE from 'three';
import { Builder, Frame, PALETTE } from './builder';
import type { Rng } from '../rng';

/**
 * Street spots. Each builds in its own frame (+X is the main line through the
 * spot) and reports the local rectangle it occupies so the layout can avoid overlaps.
 */

export interface Footprint {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface Spot {
  name: string;
  footprint: Footprint;
  build(b: Builder, f: Frame): void;
}

const RISER = 0.22;
const TREAD = 0.5;

function concrete(rng: Rng): number {
  return rng.pick([PALETTE.concrete, PALETTE.concreteDark, 0xc4b8a8, 0xd4c9b6]);
}

/** Platform with an entry bank behind it and stairs down, optionally with a handrail and hubba. */
export function stairset(rng: Rng, steps = rng.int(4, 8)): Spot {
  const width = rng.range(4.5, 7);
  const height = steps * RISER;
  const platform = rng.range(4.5, 6.5);
  const bank = Math.max(3, height * 4.2);
  const run = steps * TREAD;
  const handrail = rng.chance(0.75);
  const railSide = handrail ? rng.pick([0, 1, -1]) : 0;
  const hubba = rng.chance(0.55);
  const landing = run + 7;
  const hubbaZ = width / 2 + 0.3;
  return {
    name: `${steps}-stair`,
    footprint: { minX: -platform - bank, maxX: landing, minZ: -width / 2 - (hubba ? 0.6 : 0), maxZ: width / 2 + (hubba ? 0.6 : 0) },
    build(b, f) {
      const color = concrete(rng);
      b.solid(f, { lx: -platform / 2, lz: 0, hx: platform / 2, hz: width / 2, profile: { kind: 'flat', height }, color });
      b.solid(f, { lx: -platform - bank / 2, lz: 0, hx: bank / 2, hz: width / 2, profile: { kind: 'wedge', from: 0, to: height }, color });
      for (let i = 0; i < steps - 1; i++) {
        b.solid(f, {
          lx: (i + 0.5) * TREAD,
          lz: 0,
          // A hair wider than the tread so neighbouring steps overlap and leave no seam.
          hx: TREAD / 2 + 0.01,
          hz: width / 2,
          profile: { kind: 'flat', height: height - (i + 1) * RISER },
          color,
        });
      }
      if (handrail) {
        const z = railSide * (width / 2 - 0.4);
        // Handrail height above the step edges: a proper rail, reached with a good pop. It runs
        // straight down the stairs with no kinks (stairs are too steep to kink smoothly), from
        // the top lip to past the last step, where you drop off the end.
        const h = 0.95;
        // On past the last step, down the same slope, until it's 0.4 over the ground.
        const over = ((h - 0.4) * TREAD) / RISER;
        const points = [f.v3(0, height + h, z), f.v3(run + over, h - (over * RISER) / TREAD, z)];
        b.rail(points, PALETTE.metal, true, f.y);
      }
      if (hubba) {
        // Standing well up off the stairs, like a real hubba.
        const top = 0.8;
        b.solid(f, { lx: -2.4, lz: hubbaZ, hx: 2.4, hz: 0.25, profile: { kind: 'flat', height: height + top }, color, grind: 'long', edgeColor: PALETTE.metal });
        b.solid(f, { lx: run / 2, lz: hubbaZ, hx: run / 2, hz: 0.25, profile: { kind: 'wedge', from: height + top, to: top }, color, grind: 'long', edgeColor: PALETTE.metal });
      }
    },
  };
}

/**
 * Heights for flat-ground ledges and rails, low, mid or high. A tap of an ollie clears about
 * 0.5 m and a full one about 1.4 m, so even the high ones still take only a good pop.
 */
const GRIND_HEIGHTS = {
  low: [0.3, 0.45],
  mid: [0.45, 0.7],
  high: [0.7, 0.95],
} as const;

function grindHeight(rng: Rng): { tier: keyof typeof GRIND_HEIGHTS; height: number } {
  const tier = rng.pick(['low', 'mid', 'mid', 'high'] as const);
  const [min, max] = GRIND_HEIGHTS[tier];
  return { tier, height: rng.range(min, max) };
}

export function ledge(rng: Rng): Spot {
  const length = rng.range(12, 24);
  const { tier, height } = grindHeight(rng);
  const depth = rng.range(0.5, 0.9);
  return {
    name: tier === 'mid' ? 'ledge' : `${tier} ledge`,
    footprint: { minX: -length / 2 - 3, maxX: length / 2 + 3, minZ: -depth / 2 - 2, maxZ: depth / 2 + 2 },
    build(b, f) {
      b.solid(f, { lx: 0, lz: 0, hx: length / 2, hz: depth / 2, profile: { kind: 'flat', height }, color: concrete(rng), grind: 'long', edgeColor: PALETTE.metal });
    },
  };
}

/** Double ledge: a low one and a high one side by side, like a curb-cut plaza. */
export function doubleLedge(rng: Rng): Spot {
  const length = rng.range(14, 24);
  const low = rng.range(0.3, 0.45);
  const high = low + rng.range(0.25, 0.45);
  return {
    name: 'double ledge',
    footprint: { minX: -length / 2 - 3, maxX: length / 2 + 3, minZ: -2.5, maxZ: 2.5 },
    build(b, f) {
      const color = concrete(rng);
      // The low one grinds only on its outside: its inside edge runs into the high one's wall.
      b.solid(f, { lx: 0, lz: -0.35, hx: length / 2, hz: 0.35, profile: { kind: 'flat', height: low }, color, grind: 'near', edgeColor: PALETTE.metal });
      b.solid(f, { lx: 0, lz: 0.35, hx: length / 2, hz: 0.35, profile: { kind: 'flat', height: high }, color, grind: 'long', edgeColor: PALETTE.metal });
    },
  };
}

export function manualPad(rng: Rng): Spot {
  const length = rng.range(8, 13);
  const width = rng.range(1.5, 2.5);
  return {
    name: 'manual pad',
    footprint: { minX: -length / 2 - 3, maxX: length / 2 + 3, minZ: -width / 2 - 1.5, maxZ: width / 2 + 1.5 },
    build(b, f) {
      b.solid(f, { lx: 0, lz: 0, hx: length / 2, hz: width / 2, profile: { kind: 'flat', height: 0.18 }, color: concrete(rng), grind: 'all', edgeColor: PALETTE.metal });
    },
  };
}

export function flatbar(rng: Rng): Spot {
  const length = rng.range(12, 22);
  const { tier, height } = grindHeight(rng);
  return {
    name: tier === 'mid' ? 'flat bar' : `${tier} flat bar`,
    footprint: { minX: -length / 2 - 3, maxX: length / 2 + 3, minZ: -1.5, maxZ: 1.5 },
    build(b, f) {
      b.rail([f.v3(-length / 2, height, 0), f.v3(length / 2, height, 0)], rng.pick([PALETTE.metal, PALETTE.red, PALETTE.paintYellow]), true, f.y);
    },
  };
}

/** Pole jam sizes (length along the pole, m), the smaller ones turning up more often. */
const POLE_SIZES: readonly { name: string; length: [number, number] }[] = [
  { name: 'pole jam', length: [1.5, 2.1] },
  { name: 'pole jam', length: [1.5, 2.1] },
  { name: 'tall pole jam', length: [2.3, 3.0] },
  { name: 'tall pole jam', length: [2.3, 3.0] },
  { name: 'big pole jam', length: [3.2, 4.2] },
];

/** What a pole jam sometimes has past its top, a short gap on (null: nothing, about half the time). */
type PoleAfter = 'pad' | 'ledge' | 'rail';
const POLE_AFTER: readonly (PoleAfter | null)[] = [null, null, null, 'pad', 'ledge', 'rail'];
const POLE_AFTER_NAMES: Record<PoleAfter, string> = { pad: 'manual pad', ledge: 'ledge', rail: 'rail' };

/**
 * A pole jam: a bent-over post sticking up out of the ground at 30-45°. Roll straight at its foot
 * and the front truck rides up onto it (see Skater.tryPoleJam), then grind on up and launch off
 * the top. It always rises along world +X, the way every map is skated, so you come to its foot
 * first, whichever way round the frame is turned: the footprint's the same either way round
 * (the maps only ever turn spots half round), with room to line up behind the foot.
 */
export function poleJam(rng: Rng): Spot {
  // Small, a bent bollard; big, a toppled lamp post you need some speed to get to the top of.
  const size = rng.pick(POLE_SIZES);
  const angle = (rng.range(30, 45) * Math.PI) / 180;
  const length = rng.range(size.length[0], size.length[1]);
  const run = Math.cos(angle) * length;
  const rise = Math.sin(angle) * length;
  // Sometimes something to land on past the top, a short gap on: you fly further off a taller one.
  const after = rng.pick(POLE_AFTER);
  const gap = after ? rng.range(1.2, 2.4) + rise * 0.6 : 0;
  const afterLength = after ? rng.range(4, 8) : 0;
  const afterHeight = after === 'pad' ? 0.18 : after ? rng.range(GRIND_HEIGHTS.low[0], GRIND_HEIGHTS.mid[1]) : 0;
  const afterWidth = after === 'pad' ? rng.range(1.5, 2.2) : after === 'ledge' ? rng.range(0.5, 0.8) : 0;
  // Room to line up behind the foot, the pole, the gap and the landing, and a little run-out past it.
  const runUp = 5;
  const span = runUp + run + gap + afterLength + 3;
  const halfZ = Math.max(1.2, afterWidth / 2 + 1.5);
  return {
    name: after ? `${size.name} to ${POLE_AFTER_NAMES[after]}` : size.name,
    footprint: { minX: -span / 2, maxX: span / 2, minZ: -halfZ, maxZ: halfZ },
    build(b, f) {
      const color = rng.pick([PALETTE.metal, PALETTE.paintYellow, PALETTE.red]);
      // Laid out along world +X from the frame's middle, whichever way round the frame's turned.
      const at = (x: number, y: number) => new THREE.Vector3(f.x - span / 2 + x, f.y + y, f.z);
      const foot = at(runUp, 0.03);
      const top = at(runUp + run, 0.03 + rise);
      b.rail([foot, top], color, false);
      b.ball(top, color);
      // Set in a little round of concrete.
      b.cylinder(foot.x, f.y, foot.z, 0.16, 0.04, PALETTE.concreteDark, 10);
      if (!after) return;
      const start = runUp + run + gap;
      if (after === 'rail') {
        b.rail([at(start, afterHeight), at(start + afterLength, afterHeight)], rng.pick([PALETTE.metal, PALETTE.red, PALETTE.paintYellow]), true, f.y);
        return;
      }
      const mid = at(start + afterLength / 2, 0);
      b.solid(new Frame(mid.x, mid.z, 0, f.y), {
        lx: 0,
        lz: 0,
        hx: afterLength / 2,
        hz: afterWidth / 2,
        profile: { kind: 'flat', height: afterHeight },
        color: concrete(rng),
        grind: after === 'pad' ? 'all' : 'long',
        edgeColor: PALETTE.metal,
      });
    },
  };
}

/** A freestanding wallride wall: how tall, how thick, and the ramp up into it along one side (how wide across, how high at the wall). */
const WALLRIDE_WALL = { height: [3, 4] as const, thick: 0.4, ramp: { width: 3, height: 1.2 } };
/**
 * Its rail carrying straight on from the end of the wall, on the line you ride the wall on: how far
 * out from the face (where the board is, riding it), how high, how long, and the gap from the wall's end.
 */
const WALLRIDE_RAIL = { out: 0.3, high: [0.95, 1.2] as const, length: [5, 8] as const, gap: 0.15 };

/**
 * A freestanding wall to wallride, taller than you can get up onto, along world +X, with a ramp
 * all along one side rising into it: carve up the ramp at an angle and you roll on up onto the wall
 * (see Skater.startWall). Half the time a rail carries straight on from its far end (the end you
 * come to second, skating down the map), right on the line you ride the wall on: wallride off the
 * end of the wall and onto the rail. Built the same way round whichever way the frame's turned:
 * the footprint's the same either way.
 */
export function wallrideWall(rng: Rng): Spot {
  const { thick, ramp } = WALLRIDE_WALL;
  const length = rng.range(10, 16);
  const height = rng.range(WALLRIDE_WALL.height[0], WALLRIDE_WALL.height[1]);
  const side = rng.chance(0.5) ? 1 : -1;
  const railed = rng.chance(0.5);
  const railLength = railed ? rng.range(WALLRIDE_RAIL.length[0], WALLRIDE_RAIL.length[1]) : 0;
  const railHeight = rng.range(WALLRIDE_RAIL.high[0], WALLRIDE_RAIL.high[1]);
  const reach = thick / 2 + ramp.width + 1;
  const long = length / 2 + (railed ? WALLRIDE_RAIL.gap + railLength : 0) + 3;
  return {
    name: railed ? 'wallride wall to rail' : 'wallride wall',
    footprint: { minX: -long, maxX: long, minZ: -reach, maxZ: reach },
    build(b, f) {
      const color = concrete(rng);
      b.solid(new Frame(f.x, f.z, 0, f.y), { lx: 0, lz: 0, hx: length / 2, hz: thick / 2, profile: { kind: 'flat', height }, color, pattern: 'concrete' });
      // The ramp: its local X runs across, up toward the wall.
      const rampZ = f.z + side * (thick / 2 + ramp.width / 2);
      b.solid(new Frame(f.x, rampZ, (-side * Math.PI) / 2, f.y), { lx: 0, lz: 0, hx: ramp.width / 2, hz: length / 2, profile: { kind: 'wedge', from: 0, to: ramp.height }, color: concrete(rng) });
      if (!railed) return;
      const start = f.x + length / 2 + WALLRIDE_RAIL.gap;
      const z = f.z + side * (thick / 2 + WALLRIDE_RAIL.out);
      b.rail([new THREE.Vector3(start, f.y + railHeight, z), new THREE.Vector3(start + railLength, f.y + railHeight, z)], rng.pick([PALETTE.metal, PALETTE.red, PALETTE.paintYellow]), true, f.y);
    },
  };
}

export function kicker(rng: Rng): Spot {
  const height = rng.range(0.45, 0.8);
  const length = height * rng.range(2.0, 2.6);
  const width = rng.range(1.8, 2.8);
  const withLanding = rng.chance(0.5);
  const gap = rng.range(2.2, 3.6);
  const landingLength = 4.5;
  const landingHeight = height * 0.9;
  return {
    name: withLanding ? 'kicker to landing' : 'kicker',
    footprint: { minX: -length - 4, maxX: withLanding ? gap + 1.2 + landingLength + 4 : 7, minZ: -width / 2 - 1, maxZ: width / 2 + 1 },
    build(b, f) {
      const color = rng.pick([PALETTE.wood, PALETTE.concreteDark, 0x7f8c8d]);
      b.solid(f, { lx: -length / 2, lz: 0, hx: length / 2, hz: width / 2, profile: { kind: 'wedge', from: 0, to: height }, color });
      if (withLanding) {
        // A short flat deck at the top, then the ramp down, so coming up a little short still lands.
        b.solid(f, { lx: gap + 0.6, lz: 0, hx: 0.6, hz: width / 2 + 0.4, profile: { kind: 'flat', height: landingHeight }, color });
        b.solid(f, { lx: gap + 1.2 + landingLength / 2, lz: 0, hx: landingLength / 2, hz: width / 2 + 0.4, profile: { kind: 'wedge', from: landingHeight, to: 0 }, color });
      }
    },
  };
}

/** Two raised platforms with a gap between them. */
export function gap(rng: Rng): Spot {
  const height = rng.range(0.6, 1.2);
  const distance = rng.range(2, 4.2);
  const width = rng.range(3, 5);
  const bank = height * 3.8;
  const top = rng.range(3.5, 5.5);
  const withLedge = rng.chance(0.5);
  return {
    name: `${distance.toFixed(1)}m gap`,
    footprint: { minX: -top - bank - 2, maxX: distance + top + bank + 3, minZ: -width / 2 - 0.5, maxZ: width / 2 + 0.5 },
    build(b, f) {
      const color = concrete(rng);
      b.solid(f, { lx: -top - bank / 2, lz: 0, hx: bank / 2, hz: width / 2, profile: { kind: 'wedge', from: 0, to: height }, color });
      b.solid(f, { lx: -top / 2, lz: 0, hx: top / 2, hz: width / 2, profile: { kind: 'flat', height }, color });
      b.solid(f, { lx: distance + top / 2, lz: 0, hx: top / 2, hz: width / 2, profile: { kind: 'flat', height }, color });
      b.solid(f, { lx: distance + top + bank / 2, lz: 0, hx: bank / 2, hz: width / 2, profile: { kind: 'wedge', from: height, to: 0 }, color });
      if (withLedge) {
        b.solid(f, { lx: distance + top / 2, lz: width / 2 - 0.3, hx: top / 2 - 0.2, hz: 0.25, base: height, profile: { kind: 'flat', height: 0.4 }, color, grind: 'long', edgeColor: PALETTE.metal });
      }
      // Yellow safety paint on the gap edges.
      b.strip(f.v3(0, height + 0.01, -width / 2), f.v3(0, height + 0.01, width / 2), PALETTE.paintYellow, 0.08);
      b.strip(f.v3(distance, height + 0.01, -width / 2), f.v3(distance, height + 0.01, width / 2), PALETTE.paintYellow, 0.08);
    },
  };
}

/** A rail along the top of a funbox stands this high off it. */
const RAIL_ON_BOX = 0.65;

export function funbox(rng: Rng): Spot {
  // A long flat top, as long as the ledges and rails, to grind or manual all the way across.
  const length = rng.range(14, 22);
  const width = rng.range(2.5, 4);
  const height = rng.range(0.45, 0.7);
  const ramp = height * 3.2;
  const withRail = rng.chance(0.5);
  return {
    name: 'funbox',
    footprint: { minX: -length / 2 - ramp - 3, maxX: length / 2 + ramp + 3, minZ: -width / 2 - 1, maxZ: width / 2 + 1 },
    build(b, f) {
      const color = concrete(rng);
      b.solid(f, { lx: 0, lz: 0, hx: length / 2, hz: width / 2, profile: { kind: 'flat', height }, color, grind: 'long', edgeColor: PALETTE.metal });
      b.solid(f, { lx: -length / 2 - ramp / 2, lz: 0, hx: ramp / 2, hz: width / 2, profile: { kind: 'wedge', from: 0, to: height }, color });
      b.solid(f, { lx: length / 2 + ramp / 2, lz: 0, hx: ramp / 2, hz: width / 2, profile: { kind: 'wedge', from: height, to: 0 }, color });
      if (withRail) b.rail([f.v3(-length / 2 + 0.3, height + RAIL_ON_BOX, 0), f.v3(length / 2 - 0.3, height + RAIL_ON_BOX, 0)], PALETTE.metal, true, f.y + height);
    },
  };
}

export function hubba(rng: Rng): Spot {
  const length = rng.range(9, 14);
  // Low enough along its whole length to hop onto from flat ground.
  const high = rng.range(0.7, 1.0);
  const low = rng.range(0.3, 0.4);
  return {
    name: 'hubba',
    footprint: { minX: -length / 2 - 4, maxX: length / 2 + 4, minZ: -1.5, maxZ: 1.5 },
    build(b, f) {
      b.solid(f, { lx: 0, lz: 0, hx: length / 2, hz: 0.3, profile: { kind: 'wedge', from: high, to: low }, color: concrete(rng), grind: 'long', edgeColor: PALETTE.metal });
    },
  };
}

/**
 * A drop-down: roll up a gentle bank onto a platform, then drop down the far side, sliding a
 * rail or grinding a hubba down it. Everything flows one way, down: the rail runs flat along
 * the platform, bends down (14°, the bank's own slope) with the bank and on past its foot, and
 * you drop off its end; the hubba is a concrete ledge along the platform's edge that runs on
 * down beside the bank to its foot.
 */
export function dropDown(rng: Rng): Spot {
  const height = rng.range(1.0, 1.3);
  const platform = rng.range(3.2, 4.2);
  // Up about 12°, down 14°: easy on, quicker off.
  const up = height * 4.5;
  const down = height * 4;
  const width = rng.range(3.6, 4.4);
  const hubba = rng.chance(0.45);
  // A rail stands 0.75 over the platform and the bank, and carries on past the bank's foot
  // down its slope until it's 0.4 over the ground.
  const railHigh = 0.75;
  const past = (railHigh - 0.4) * 4;
  const hubbaHigh = 0.45;
  const side = rng.pick([-1, 1]);
  const x0 = -platform / 2;
  const x1 = platform / 2;
  return {
    name: hubba ? 'drop-down hubba' : 'drop-down rail',
    footprint: {
      minX: x0 - up - 2,
      maxX: x1 + down + (hubba ? 0 : past) + 3,
      minZ: -width / 2 - (hubba && side < 0 ? 0.7 : 0.2),
      maxZ: width / 2 + (hubba && side > 0 ? 0.7 : 0.2),
    },
    build(b, f) {
      const color = concrete(rng);
      b.solid(f, { lx: x0 - up / 2, lz: 0, hx: up / 2, hz: width / 2, profile: { kind: 'wedge', from: 0, to: height }, color });
      b.solid(f, { lx: 0, lz: 0, hx: platform / 2, hz: width / 2, profile: { kind: 'flat', height }, color, grind: 'none' });
      b.solid(f, { lx: x1 + down / 2, lz: 0, hx: down / 2, hz: width / 2, profile: { kind: 'wedge', from: height, to: 0 }, color });
      if (hubba) {
        // Just outside the bank's edge: along the platform, then down beside the bank.
        const z = side * (width / 2 + 0.3);
        const ledge = concrete(rng);
        b.solid(f, { lx: 0, lz: z, hx: platform / 2, hz: 0.3, profile: { kind: 'flat', height: height + hubbaHigh }, color: ledge, grind: 'long', edgeColor: PALETTE.metal });
        b.solid(f, { lx: x1 + down / 2, lz: z, hx: down / 2, hz: 0.3, profile: { kind: 'wedge', from: height + hubbaHigh, to: hubbaHigh }, color: ledge, grind: 'long', edgeColor: PALETTE.metal });
      } else {
        const z = side * (width / 2 - 0.45);
        b.rail([f.v3(x0 + 0.3, height + railHigh, z), f.v3(x1, height + railHigh, z), f.v3(x1 + down + past, 0.4, z)], PALETTE.metal, true, f.y);
      }
    },
  };
}

/**
 * A bank up to a low wall, over it onto a deck and down a bank the other side: ollie the wall
 * off the bank, or grind its top.
 */
export function bankToWall(rng: Rng): Spot {
  const height = rng.range(0.8, 1.3);
  const length = height * 3.2;
  const width = rng.range(4, 7);
  const wall = rng.range(0.35, 0.5);
  const deck = 1.6;
  // Where the far bank starts: the run-up deck, the wall, then the landing deck.
  const far = 1 + 0.3 + deck;
  return {
    name: 'bank to wall',
    footprint: { minX: -length - 4, maxX: far + length + 4, minZ: -width / 2, maxZ: width / 2 },
    build(b, f) {
      const color = concrete(rng);
      b.solid(f, { lx: -length / 2, lz: 0, hx: length / 2, hz: width / 2, profile: { kind: 'wedge', from: 0, to: height }, color });
      b.solid(f, { lx: 0.5, lz: 0, hx: 0.5, hz: width / 2, profile: { kind: 'flat', height }, color, grind: 'none' });
      b.solid(f, { lx: 1.15, lz: 0, hx: 0.15, hz: width / 2, base: height, profile: { kind: 'flat', height: wall }, color: PALETTE.concreteDark, grind: 'long', edgeColor: PALETTE.metal });
      b.solid(f, { lx: 1.3 + deck / 2, lz: 0, hx: deck / 2, hz: width / 2, profile: { kind: 'flat', height }, color, grind: 'none' });
      b.solid(f, { lx: far + length / 2, lz: 0, hx: length / 2, hz: width / 2, profile: { kind: 'wedge', from: height, to: 0 }, color });
    },
  };
}

/** Two planters with palms and a gap to ollie between them. */
export function planterGap(rng: Rng): Spot {
  const size = rng.range(1.2, 1.8);
  const distance = rng.range(2, 3.5);
  const height = rng.range(0.4, 0.6);
  return {
    name: 'planter gap',
    footprint: { minX: -size - 3, maxX: distance + size * 2 + 3, minZ: -size, maxZ: size },
    build(b, f) {
      const color = rng.pick([0xd8b89a, PALETTE.concrete, 0xc9a58b]);
      for (const lx of [-size / 2, distance + size / 2]) {
        b.solid(f, { lx, lz: 0, hx: size / 2, hz: size / 2, profile: { kind: 'flat', height }, color, grind: 'all', edgeColor: PALETTE.concreteDark });
        const p = f.point(lx, 0);
        b.palm(p.x, p.z, rng.range(5, 8), rng.range(0.5, 1.5), () => rng.next(), f.y + height);
      }
    },
  };
}

/** A bank up to a flat top, with a handrail running down the bank. */
export function bankRail(rng: Rng): Spot {
  const height = rng.range(0.7, 1.1);
  const bank = height * rng.range(4.5, 6);
  const top = rng.range(3, 4.5);
  const width = rng.range(4, 6);
  const railZ = rng.pick([-1, 1]) * (width / 2 - 0.5);
  return {
    name: 'bank rail',
    footprint: { minX: -top - 1, maxX: bank + 6, minZ: -width / 2, maxZ: width / 2 },
    build(b, f) {
      const color = concrete(rng);
      b.solid(f, { lx: -top / 2, lz: 0, hx: top / 2, hz: width / 2, profile: { kind: 'flat', height }, color });
      b.solid(f, { lx: bank / 2, lz: 0, hx: bank / 2, hz: width / 2, profile: { kind: 'wedge', from: height, to: 0 }, color });
      const h = 0.8;
      // Flat along the top, down the bank (a shallow kink, 9–13°) and a long flat run-out.
      b.rail([f.v3(-top + 0.3, height + h, railZ), f.v3(0, height + h, railZ), f.v3(bank, h, railZ), f.v3(bank + 4.5, h, railZ)], PALETTE.metal, true, f.y);
    },
  };
}

/** A long, low painted curb to grind and slappy from end to end. */
export function curbRun(rng: Rng): Spot {
  const length = rng.range(20, 30);
  const height = rng.range(0.18, 0.28);
  return {
    name: 'curb',
    footprint: { minX: -length / 2 - 3, maxX: length / 2 + 3, minZ: -1.4, maxZ: 1.4 },
    build(b, f) {
      b.solid(f, { lx: 0, lz: 0, hx: length / 2, hz: 0.2, profile: { kind: 'flat', height }, color: rng.pick([0xe0dbd0, PALETTE.concrete]), grind: 'long', edgeColor: rng.pick([PALETTE.paintYellow, PALETTE.red]) });
    },
  };
}

/**
 * A skatepark pyramid: a flat-topped deck with a bank down each of its four sides and a hip
 * at each corner where two banks meet. Roll up any side,
 * carve the hips, air across the top. Banks about 30°, a metre or so tall.
 */
export interface PyramidSize {
  /** Half the deck's length along x and its width across z, its height, and each bank's run. */
  tx: number;
  tz: number;
  height: number;
  bank: number;
}

/**
 * What stands on a pyramid's deck: nothing, a ledge (a hubba along the top), or a flat rail.
 * With either, the deck is long, so the ledge or rail runs 8 m or more.
 */
export type PyramidTop = '' | 'ledge' | 'rail';

export interface PyramidPlan extends PyramidSize {
  top: PyramidTop;
  /** How far the ledge's top or the rail stands over the deck. */
  topHeight: number;
}

export function pyramidSize(rng: Rng, long = false): PyramidSize {
  const height = rng.range(0.9, 1.25);
  return { tx: long ? rng.range(4.4, 4.9) : rng.range(1.5, 2.4), tz: rng.range(1.4, 2), height, bank: height * PYRAMID_RUN };
}

export function pyramidPlan(rng: Rng): PyramidPlan {
  const top = rng.pick(['', '', '', 'ledge', 'ledge', 'rail', 'rail'] as const);
  const size = pyramidSize(rng, top !== '');
  return { ...size, top, topHeight: top === 'rail' ? rng.range(0.6, 0.72) : rng.range(0.5, 0.65) };
}

export function pyramidName(top: PyramidTop): string {
  return top ? `pyramid ${top}` : 'pyramid';
}

/** Bank run per metre of height: about 30°. */
const PYRAMID_RUN = 1.73;
/**
 * How wide the strips a hip (or a stepped bank) is built from are. Wider than the rider's
 * reach (0.3 m), so riding across them they only ever meet the next one, which rises about
 * 0.2 m at 30°, under a step up; any narrower and they'd reach two strips on, a step too high,
 * and stop against it like a wall.
 */
const PYRAMID_STRIP = 0.34;

/**
 * A slab of a pyramid in its own frame (+x along it): from x0 to x1, centred at z with half
 * width hz, its top `from` above the ground at x0 and `to` at x1.
 */
export interface Slab {
  x0: number;
  x1: number;
  z: number;
  hz: number;
  from: number;
  to: number;
}

/**
 * The four hips as strips along x stepped out across z, for a pyramid on a sloping street (see
 * sanfrancisco.ts; on flat ground each hip is one solid, a hip profile): each strip level with the side bank
 * beside it as far as its own distance out, then falling away with the end bank. Built from
 * only flat and wedge pieces, it's the pyramid's surface, height × (1 − the further of its
 * two distances past the top ÷ the bank's run), to within a strip.
 */
export function pyramidHips(p: PyramidSize): Slab[] {
  return pyramidSteps(p, [-1, 1], (dz, h) => [
    { lo: p.tx, hi: p.tx + dz, from: h, to: h },
    { lo: p.tx + dz, hi: p.tx + p.bank, from: h, to: 0 },
  ]);
}

/** The side banks (across z) stepped the same way, for a street that slopes along x (see sanfrancisco.ts). */
export function pyramidSideSteps(p: PyramidSize): Slab[] {
  return pyramidSteps(p, [0], (_dz, h) => [{ lo: -p.tx, hi: p.tx, from: h, to: h }]);
}

function pyramidSteps(p: PyramidSize, ends: number[], pieces: (dz: number, h: number) => { lo: number; hi: number; from: number; to: number }[]): Slab[] {
  const slabs: Slab[] = [];
  const strips = Math.max(3, Math.round(p.bank / PYRAMID_STRIP));
  const step = p.bank / strips;
  for (const sz of [-1, 1]) {
    for (let k = 0; k < strips; k++) {
      const dz = (k + 0.5) * step;
      const h = p.height * (1 - dz / p.bank);
      // A hair wider than the step so neighbouring strips overlap and leave no seam.
      const z = sz * (p.tz + dz);
      for (const sx of ends) {
        for (const piece of pieces(dz, h)) {
          if (piece.hi - piece.lo < 1e-3) continue;
          // Mirrored for the -x end: the far end of each piece is nearer the middle.
          const [x0, x1, from, to] = sx < 0 ? [-piece.hi, -piece.lo, piece.to, piece.from] : [piece.lo, piece.hi, piece.from, piece.to];
          slabs.push({ x0, x1, z, hz: step / 2 + 0.01, from, to });
        }
      }
    }
  }
  return slabs;
}

/** A pyramid on flat ground; now and then with a tall ledge or a rail the length of its deck. */
export function pyramid(rng: Rng): Spot {
  const p = pyramidPlan(rng);
  const hx = p.tx + p.bank;
  const hz = p.tz + p.bank;
  return {
    name: pyramidName(p.top),
    footprint: { minX: -hx - 2, maxX: hx + 2, minZ: -hz - 0.5, maxZ: hz + 0.5 },
    build(b, f) {
      const color = concrete(rng);
      const { tx, tz, height, bank } = p;
      // The deck's edges are plain concrete: the top is for airing and carving over (a grindable
      // edge right across every line over it would catch you into a slide). The ledge is for grinding.
      b.solid(f, { lx: 0, lz: 0, hx: tx, hz: tz, profile: { kind: 'flat', height }, color, grind: 'none' });
      // The end banks, as wide as the deck.
      b.solid(f, { lx: -tx - bank / 2, lz: 0, hx: bank / 2, hz: tz, profile: { kind: 'wedge', from: 0, to: height }, color });
      b.solid(f, { lx: tx + bank / 2, lz: 0, hx: bank / 2, hz: tz, profile: { kind: 'wedge', from: height, to: 0 }, color });
      for (const side of [-1, 1]) {
        // A frame whose +X points out from this side of the deck, so the wedge falls away outward.
        const q = f.point(0, side * (tz + bank / 2));
        const g = new Frame(q.x, q.z, f.yaw + (side * Math.PI) / 2, f.y);
        b.solid(g, { lx: 0, lz: 0, hx: bank / 2, hz: tx, profile: { kind: 'wedge', from: height, to: 0 }, color });
      }
      // A hip at each corner, turned so its high corner meets the deck's and it falls away
      // outward both ways (local +X and +Z pointing out along the two banks it joins).
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const q = f.point(sx * (tx + bank / 2), sz * (tz + bank / 2));
          const turn = sx === sz ? (sx > 0 ? 0 : Math.PI) : (sz * Math.PI) / 2;
          b.solid(new Frame(q.x, q.z, f.yaw + turn, f.y), { lx: 0, lz: 0, hx: bank / 2, hz: bank / 2, profile: { kind: 'hip', height }, color });
        }
      }
      if (p.top === 'ledge') {
        // A tall ledge the length of the deck, to grind or manual across the top.
        b.solid(f, { lx: 0, lz: 0, hx: tx - 0.4, hz: 0.3, profile: { kind: 'flat', height: height + p.topHeight }, color: concrete(rng), grind: 'long', edgeColor: PALETTE.metal });
      }
      if (p.top === 'rail') {
        // A flat rail the length of the deck.
        b.rail([f.v3(-tx + 0.3, height + p.topHeight, 0), f.v3(tx - 0.3, height + p.topHeight, 0)], PALETTE.metal, true, f.y + height);
      }
    },
  };
}

/** Picnic tables: grind the table top or either bench. */
export function picnicTables(rng: Rng): Spot {
  const count = rng.int(2, 3);
  // Long enough to hold a grind, close enough to ollie from one onto the next.
  const length = 3.4;
  const spacing = length + rng.range(1, 1.6);
  return {
    name: 'picnic tables',
    footprint: { minX: -length / 2 - 2, maxX: (count - 1) * spacing + length / 2 + 2, minZ: -1.4, maxZ: 1.4 },
    build(b, f) {
      const wood = rng.pick([PALETTE.wood, PALETTE.woodDark]);
      for (let i = 0; i < count; i++) {
        const lx = i * spacing;
        b.solid(f, { lx, lz: 0, hx: length / 2, hz: 0.4, profile: { kind: 'flat', height: 0.78 }, color: wood, grind: 'long', edgeColor: PALETTE.metal });
        for (const side of [-1, 1]) {
          b.solid(f, { lx, lz: side * 0.78, hx: length / 2, hz: 0.14, profile: { kind: 'flat', height: 0.45 }, color: wood, grind: 'long', edgeColor: PALETTE.metal });
        }
      }
    },
  };
}

export const STREET_SPOTS = [stairset, ledge, doubleLedge, manualPad, flatbar, kicker, gap, funbox, hubba, planterGap, bankRail, curbRun, pyramid, picnicTables] as const;

/** Rotates a local footprint into an axis-aligned world rectangle (yaw in 90° steps). */
export function worldRect(fp: Footprint, f: Frame): Footprint {
  const corners = [
    f.point(fp.minX, fp.minZ),
    f.point(fp.maxX, fp.minZ),
    f.point(fp.minX, fp.maxZ),
    f.point(fp.maxX, fp.maxZ),
  ];
  return {
    minX: Math.min(...corners.map((c) => c.x)),
    maxX: Math.max(...corners.map((c) => c.x)),
    minZ: Math.min(...corners.map((c) => c.z)),
    maxZ: Math.max(...corners.map((c) => c.z)),
  };
}

export function overlaps(a: Footprint, b: Footprint, margin: number): boolean {
  return a.minX - margin < b.maxX && a.maxX + margin > b.minX && a.minZ - margin < b.maxZ && a.maxZ + margin > b.minZ;
}

export function inside(inner: Footprint, outer: Footprint): boolean {
  return inner.minX >= outer.minX && inner.maxX <= outer.maxX && inner.minZ >= outer.minZ && inner.maxZ <= outer.maxZ;
}

/** Tries to scatter spots inside an area without overlaps. Returns the names placed. */
export function scatter(b: Builder, rng: Rng, area: Footprint, makers: ((rng: Rng) => Spot)[], attempts = 40, taken: Footprint[] = []): string[] {
  const placed: string[] = [];
  for (const make of makers) {
    const spot = make(rng);
    for (let i = 0; i < attempts; i++) {
      const yaw = rng.int(0, 3) * (Math.PI / 2);
      const f = new Frame(rng.range(area.minX, area.maxX), rng.range(area.minZ, area.maxZ), yaw);
      const rect = worldRect(spot.footprint, f);
      if (!inside(rect, area) || taken.some((t) => overlaps(rect, t, 1.5))) continue;
      spot.build(b, f);
      taken.push(rect);
      placed.push(spot.name);
      break;
    }
  }
  return placed;
}

