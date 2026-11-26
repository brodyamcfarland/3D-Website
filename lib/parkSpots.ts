import * as THREE from "three";
import { Builder, Frame, PALETTE } from "../bitboard/world/builder";
import type { Rng } from "../bitboard/rng";
import { hubba, stairset, type Spot } from "../bitboard/world/spots";

/**
 * The square's own spots, sized for its lighter gravity (lib/sidewalk.ts): a full ollie here gets
 * about 1.6 m of air (Bitboard's street spots are built round 1.2 m), so the grind heights run a
 * tier taller, and the ramps and gaps are bigger. Some are Bitboard's (its stair sets and hubbas);
 * some are its others reworked to turn with their line (the wallride wall); some are taken from its Venice and skatelab maps and stretched
 * (the rainbow rail, the bank spine, the launch gap); some are new (the snake rail, the table top
 * with its flat-down rail, the pyramid hub in the middle).
 *
 * Each maker is given the room left in its line (metres along it) and makes something that fits,
 * or nothing: so a line packs tight, one thing straight after the next. A spot's +X is the way
 * its line runs, out from the middle of the square.
 */

/** Makes a spot that fits in `room` metres along its line, or null. */
export type Maker = (rng: Rng, room: number) => Spot | null;

/** Grind heights in three tiers, a tapped, a half-loaded and a fully loaded ollie here. */
const TIERS = { low: [0.6, 0.8], mid: [0.85, 1.15], high: [1.2, 1.45] } as const;
type Tier = keyof typeof TIERS;
const tier = (rng: Rng, from: readonly Tier[] = ["low", "mid", "mid", "high"]) => {
  const [a, c] = TIERS[rng.pick(from)];
  return rng.range(a, c);
};

/** Room left before and after each one along its line, to set up and roll away. */
const LEAD = 1.5;
/** Points along a curved rail, this far apart (m): close enough that every joint is gentle. */
const CURVE_STEP = 0.35;

const RAIL_COLORS = [PALETTE.metal, PALETTE.paintYellow, PALETTE.red, 0x3a86ff];
const concrete = (rng: Rng) => rng.pick([PALETTE.concrete, PALETTE.concreteDark, 0xc4b8a8, 0xd4c9b6]);

/** A length between `min` and `max` that fits in `room` with its lead-ins, or null. */
const fit = (rng: Rng, room: number, min: number, max: number, extra = 0) => {
  const most = Math.min(max, room - LEAD * 2 - extra);
  return most < min ? null : rng.range(min, most);
};
const footprint = (length: number, half: number, extra = 0) => ({ minX: -length / 2 - LEAD, maxX: length / 2 + LEAD + extra, minZ: -half, maxZ: half });

/**
 * A grindable rail through points close together (a curve): one polyline, so a grind carries on
 * round every joint, with posts about every 2.4 m (from Bitboard's Venice rails).
 */
const curvedRail = (b: Builder, points: THREE.Vector3[], color: number, postBase: number, every = 2.4) => {
  b.rail(points, color, false, postBase);
  const lengths = [0];
  for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
  const total = lengths[lengths.length - 1];
  const count = Math.max(1, Math.round(total / every));
  for (let k = 0; k <= count; k++) {
    const s = (total * k) / count;
    let i = 1;
    while (i < points.length - 1 && lengths[i] < s) i++;
    const t = (s - lengths[i - 1]) / Math.max(1e-6, lengths[i] - lengths[i - 1]);
    const p = points[i - 1].clone().lerp(points[i], Math.min(1, Math.max(0, t)));
    const h = p.y - postBase - 0.04;
    if (h > 0.05) b.box(p.x, postBase, p.z, 0.07, h, 0.07, PALETTE.metalDark);
  }
};

/** A ledge, taller than Bitboard's street ones. */
export const ledge: Maker = (rng, room) => {
  const length = fit(rng, room, 4, 11);
  if (length === null) return null;
  const height = tier(rng, ["mid", "mid", "high"]);
  const depth = rng.range(0.6, 0.95);
  return {
    name: "ledge",
    footprint: footprint(length, depth / 2 + 0.8),
    build(b, f) {
      b.solid(f, {
        lx: 0,
        lz: 0,
        hx: length / 2,
        hz: depth / 2,
        profile: { kind: "flat", height },
        color: concrete(rng),
        grind: "long",
        edgeColor: PALETTE.metal,
      });
    },
  };
};

/** A low and a high ledge side by side: grind the low one, or pop up onto the high one. */
export const doubleLedge: Maker = (rng, room) => {
  const length = fit(rng, room, 6, 12);
  if (length === null) return null;
  const low = rng.range(...TIERS.low);
  const high = Math.min(1.45, low + rng.range(0.35, 0.55));
  return {
    name: "double ledge",
    footprint: footprint(length, 1.6),
    build(b, f) {
      const color = concrete(rng);
      b.solid(f, { lx: 0, lz: -0.35, hx: length / 2, hz: 0.35, profile: { kind: "flat", height: low }, color, grind: "near", edgeColor: PALETTE.metal });
      b.solid(f, { lx: 0, lz: 0.35, hx: length / 2, hz: 0.35, profile: { kind: "flat", height: high }, color, grind: "long", edgeColor: PALETTE.metal });
    },
  };
};

/** A long low block to manual (or grind its edges). */
export const manualPad: Maker = (rng, room) => {
  const length = fit(rng, room, 4, 10);
  if (length === null) return null;
  const height = rng.range(0.4, 0.55);
  const width = rng.range(1.6, 2.4);
  return {
    name: "manual pad",
    footprint: footprint(length, width / 2 + 0.6),
    build(b, f) {
      b.solid(f, {
        lx: 0,
        lz: 0,
        hx: length / 2,
        hz: width / 2,
        profile: { kind: "flat", height },
        color: concrete(rng),
        grind: "long",
        edgeColor: PALETTE.metal,
      });
    },
  };
};

/** A flat bar. */
export const flatRail: Maker = (rng, room) => {
  const length = fit(rng, room, 4, 11);
  if (length === null) return null;
  const height = tier(rng);
  return {
    name: "flat bar",
    footprint: footprint(length, 0.9),
    build(b, f) {
      b.rail([f.v3(-length / 2, height, 0), f.v3(length / 2, height, 0)], rng.pick(RAIL_COLORS), true, f.y);
    },
  };
};

/** A rainbow rail (Bitboard's Venice): a bar arching up over a hump and back down, taller here. */
export const rainbowRail: Maker = (rng, room) => {
  const length = fit(rng, room, 7, 11);
  if (length === null) return null;
  const low = rng.range(0.55, 0.7);
  const rise = rng.range(0.9, 1.3);
  const color = rng.pick(RAIL_COLORS);
  return {
    name: "rainbow rail",
    footprint: footprint(length, 0.9),
    build(b, f) {
      // a circle through both feet and the crown
      const r = (length * length) / 4 / (2 * rise) + rise / 2;
      const n = Math.ceil(length / CURVE_STEP);
      const points: THREE.Vector3[] = [];
      for (let i = 0; i <= n; i++) {
        const x = -length / 2 + (length * i) / n;
        points.push(f.v3(x, low + Math.sqrt(r * r - x * x) - (r - rise), 0));
      }
      curvedRail(b, points, color, f.y, 2.2);
      for (const end of [points[0], points[n]]) b.box(end.x, f.y, end.z, 0.34, 0.03, 0.34, PALETTE.metalDark);
    },
  };
};

/** A snake rail: level, but swinging side to side in an S, to grind round both bends. */
export const snakeRail: Maker = (rng, room) => {
  const length = fit(rng, room, 10, 15);
  if (length === null) return null;
  const height = tier(rng, ["low", "mid", "mid"]);
  // gentle enough that each joint turns only a few degrees
  const swing = rng.range(0.8, 1.15);
  const color = rng.pick(RAIL_COLORS);
  return {
    name: "snake rail",
    footprint: footprint(length, swing + 0.9),
    build(b, f) {
      const n = Math.ceil(length / CURVE_STEP);
      const points: THREE.Vector3[] = [];
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        points.push(f.v3(-length / 2 + length * u, height, Math.sin(u * Math.PI * 2) * swing));
      }
      curvedRail(b, points, color, f.y);
    },
  };
};

/**
 * A table top: a big funbox, a ramp up, a long flat deck (grind either edge) and a ramp down, with a
 * flat-down rail along one side, over the deck and on down the far ramp.
 */
export const tableTop: Maker = (rng, room) => {
  const height = rng.range(1.2, 1.6);
  const ramp = height * 3.2;
  const deck = fit(rng, room, 3.5, 7, ramp * 2);
  if (deck === null) return null;
  const width = rng.range(4, 5);
  const railed = rng.chance(0.7);
  const side = rng.chance(0.5) ? 1 : -1;
  return {
    name: railed ? "table top with a flat-down rail" : "table top",
    footprint: { minX: -deck / 2 - ramp - LEAD, maxX: deck / 2 + ramp + LEAD, minZ: -width / 2 - 1, maxZ: width / 2 + 1 },
    build(b, f) {
      const color = concrete(rng);
      b.solid(f, { lx: 0, lz: 0, hx: deck / 2, hz: width / 2, profile: { kind: "flat", height }, color, grind: "long", edgeColor: PALETTE.metal });
      b.solid(f, { lx: -deck / 2 - ramp / 2, lz: 0, hx: ramp / 2, hz: width / 2, profile: { kind: "wedge", from: 0, to: height }, color });
      b.solid(f, { lx: deck / 2 + ramp / 2, lz: 0, hx: ramp / 2, hz: width / 2, profile: { kind: "wedge", from: height, to: 0 }, color });
      if (!railed) return;
      // over the deck, then down the far ramp, half a metre off the surface
      const z = side * (width / 2 - 0.7);
      const up = 0.5;
      const pts = [f.v3(-deck / 2 + 0.4, height + up, z), f.v3(deck / 2, height + up, z), f.v3(deck / 2 + ramp - 0.3, up + 0.1, z)];
      b.rail(pts, rng.pick(RAIL_COLORS), true, f.y);
    },
  };
};

/** A launch: a steep kicker, a gap to clear, and a landing deck with a long ramp down. */
export const launchGap: Maker = (rng, room) => {
  const height = rng.range(1.3, 1.7);
  const kick = height * 2.3;
  const landingHeight = height * 0.85;
  const landing = landingHeight * 4;
  const deck = 1.6;
  const span = fit(rng, room, 3.2, 5.5, kick + deck + landing - 2 * LEAD + LEAD * 2);
  if (span === null) return null;
  const width = rng.range(2.8, 3.6);
  const total = kick + span + deck + landing;
  return {
    name: `${span.toFixed(1)}m launch gap`,
    footprint: { minX: -total / 2 - LEAD, maxX: total / 2 + LEAD, minZ: -width / 2 - 1, maxZ: width / 2 + 1 },
    build(b, f) {
      const color = rng.pick([PALETTE.wood, PALETTE.concreteDark, 0x7f8c8d]);
      const x0 = -total / 2;
      b.solid(f, { lx: x0 + kick / 2, lz: 0, hx: kick / 2, hz: width / 2, profile: { kind: "wedge", from: 0, to: height }, color });
      const d0 = x0 + kick + span;
      b.solid(f, {
        lx: d0 + deck / 2,
        lz: 0,
        hx: deck / 2,
        hz: width / 2 + 0.4,
        profile: { kind: "flat", height: landingHeight },
        color,
        grind: "long",
        edgeColor: PALETTE.metal,
      });
      b.solid(f, { lx: d0 + deck + landing / 2, lz: 0, hx: landing / 2, hz: width / 2 + 0.4, profile: { kind: "wedge", from: landingHeight, to: 0 }, color });
      b.strip(f.v3(d0, landingHeight + 0.01, -width / 2 - 0.4), f.v3(d0, landingHeight + 0.01, width / 2 + 0.4), PALETTE.paintYellow, 0.08);
    },
  };
};

/** The angle the spine's banks reach at the coping. */
const SPINE_LIP = (36 * Math.PI) / 180;

/**
 * A bank spine (Bitboard's Venice, taller): two curved banks back to back meeting at one coping.
 * Roll up it and back, pump over the top to transfer down the other side, or grind the coping.
 */
export const spine: Maker = (rng, room) => {
  const height = rng.range(1.8, 2.3);
  const radius = height / (1 - Math.cos(SPINE_LIP));
  const run = radius * Math.sin(SPINE_LIP);
  if (run * 2 + LEAD * 2 > room) return null;
  const width = rng.range(5, 6.5);
  return {
    name: "bank spine",
    footprint: { minX: -run - LEAD, maxX: run + LEAD, minZ: -width / 2 - 0.5, maxZ: width / 2 + 0.5 },
    build(b, f) {
      const color = concrete(rng);
      for (const s of [-1, 1])
        b.solid(f, { lx: (s * run) / 2, lz: 0, hx: run / 2, hz: width / 2, yaw: s > 0 ? Math.PI : 0, profile: { kind: "quarter", height, radius }, color });
      // one coping along the top, shared by both sides
      const a = f.v3(0, height, -width / 2),
        c = f.v3(0, height, width / 2);
      b.world.grinds.add(a, c, "ledge");
      b.strip(a, c, PALETTE.coping, 0.05);
    },
  };
};

/** Bitboard's own, if it fits. */
const theirs =
  (make: (rng: Rng) => Spot, tries = 4): Maker =>
  (rng, room) => {
    for (let i = 0; i < tries; i++) {
      const s = make(rng);
      if (s.footprint.maxX - s.footprint.minX <= room) return s;
    }
    return null;
  };

export const stairs: Maker = theirs((rng) => stairset(rng, rng.int(7, 10)));
export const bigHubba: Maker = theirs(hubba);

/**
 * A wallride wall (Bitboard's, turned to run along its line, and taller): a freestanding wall too
 * tall to get up onto, with a bank all along one side rising into it. Carve up the bank at an angle
 * and roll on up onto the wall. Sometimes a rail carries straight on from its end.
 */
export const wallride: Maker = (rng, room) => {
  const length = fit(rng, room, 8, 13);
  if (length === null) return null;
  const height = rng.range(4, 5);
  const thick = 0.4;
  const ramp = { width: 3.4, height: 1.8 };
  const side = rng.chance(0.5) ? 1 : -1;
  return {
    name: "wallride wall",
    // the wall and its bank together centred on the line
    footprint: footprint(length, (thick + ramp.width) / 2 + 0.8),
    build(b, f) {
      const color = concrete(rng);
      b.solid(f, { lx: 0, lz: (-side * ramp.width) / 2, hx: length / 2, hz: thick / 2, profile: { kind: "flat", height }, color, pattern: "concrete" });
      // the bank: its own X runs across, up toward the wall
      b.solid(f, {
        lx: 0,
        lz: (side * thick) / 2,
        hx: ramp.width / 2,
        hz: length / 2,
        yaw: (-side * Math.PI) / 2,
        profile: { kind: "wedge", from: 0, to: ramp.height },
        color: concrete(rng),
      });
    },
  };
};

/**
 * The hub in the middle of the square: a pyramid, a raised deck with a bank up each side and a hip
 * filling each corner between them, so you can ride at it from any way round, and a flat bar across
 * the top along the way you come in.
 */
export const hub = (b: Builder, x: number, z: number) => {
  const height = 1.5;
  const deck = 2.6; // half the deck
  const bank = 4.2;
  const color = PALETTE.concreteDark;
  const f = new Frame(x, z, 0);
  b.solid(f, { lx: 0, lz: 0, hx: deck, hz: deck, profile: { kind: "flat", height }, color });
  // a bank up each side (rising toward the deck)
  for (const [lx, lz, yaw] of [
    [-deck - bank / 2, 0, 0],
    [deck + bank / 2, 0, Math.PI],
    [0, -deck - bank / 2, Math.PI / 2],
    [0, deck + bank / 2, -Math.PI / 2],
  ] as const)
    b.solid(f, { lx, lz, hx: bank / 2, hz: deck, yaw, profile: { kind: "wedge", from: 0, to: height }, color });
  // and a hip in each corner: high at the deck's corner, down to nothing at its two far edges
  const yaws = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const cx = sx * (deck + bank / 2),
        cz = sz * (deck + bank / 2);
      // the turn that puts the hip's high corner (its local -X, -Z) on the deck's corner
      const yaw = yaws.reduce((best, y) => {
        const err = (yy: number) => {
          const c = Math.cos(yy),
            s = Math.sin(yy);
          const px = cx + (-bank / 2) * c - (-bank / 2) * s,
            pz = cz + (-bank / 2) * s + (-bank / 2) * c;
          return Math.hypot(px - sx * deck, pz - sz * deck);
        };
        return err(y) < err(best) ? y : best;
      }, 0);
      b.solid(f, { lx: cx, lz: cz, hx: bank / 2, hz: bank / 2, yaw, profile: { kind: "hip", height }, color });
    }
  // a bar across the top, the way you come in
  b.rail([f.v3(-deck + 0.3, height + 0.5, 0), f.v3(deck - 0.3, height + 0.5, 0)], PALETTE.paintYellow, true, f.y + height);
  const reach = deck + bank;
  return { minX: x - reach - 1.5, maxX: x + reach + 1.5, minZ: z - reach - 1.5, maxZ: z + reach + 1.5 };
};
