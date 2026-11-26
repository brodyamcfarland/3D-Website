import * as THREE from "three";
import { TUNING } from "../bitboard/skater/skater";
import { Builder, Frame, PALETTE } from "../bitboard/world/builder";
import { Rng, seedFromString } from "../bitboard/rng";
import type { Footprint } from "../bitboard/world/spots";
import { World } from "../bitboard/world/world";
import { PATTERN } from "../bitboard/render/materials";
import { ARCH, archArea, archAt, archTop, PAD, QUARTER, SLOTS, SPAWN, SQUARE, tangentOf, THEMES, WALK_THEME, type Arch, type Theme } from "./layout";
import {
  bigHubba,
  doubleLedge,
  flatRail,
  hub,
  launchGap,
  ledge,
  manualPad,
  rainbowRail,
  snakeRail,
  spine,
  stairs,
  tableTop,
  wallride,
  type Maker,
} from "./parkSpots";
import { projects } from "./portfolio";

/**
 * The world you skate: a square plaza floating in the stars, built with Bitboard's own builder. In
 * the middle is a pyramid (the hub); round the outside, one in each corner and one in the middle of
 * each side, is a pad for each project (painted in that project's website colours), the skills,
 * contact and the way out, and the middle of the near side is where you start.
 *
 * Everything is laid out in lines, so one thing runs straight into the next: spokes out from the
 * hub toward every place, a ring of short runs round it to carve, two lines across every pad out
 * into the quarter pipes, and lanes between the places. The spots (lib/parkSpots.ts) are sized for
 * the lighter gravity here, a tier taller than Bitboard's street ones, and each is fitted to the
 * room left in its line. Quarter pipes run all the way round the edge, with a deck behind.
 *
 * Behind the quarters' decks runs an invisible wall (Bitboard's blockers, like the side of a
 * building), so you can't roll or air off. Past it there's nothing: should you ever get over, the
 * ground drops away into the void and falling into it is a bail (Bitboard's 'fall' surface), back
 * to the last place you were rolling safely.
 *
 * All in Bitboard's metres (see lib/layout.ts for how the scene shows it).
 */

export interface Area extends Footprint {
  theme: Theme;
  id: string;
  /** its middle (metres) */
  x: number;
  z: number;
}

/** The ids of the eight places, in the order of SLOTS. */
export const PLACE_IDS = [...projects.map((p) => p.id), "skills", "contact", "exit"];

/** The pads round the square, one per place. */
export const AREAS: Area[] = PLACE_IDS.map((id, i) => {
  const { x, z } = SLOTS[i];
  return {
    minX: x - PAD.half,
    maxX: x + PAD.half,
    minZ: z - PAD.half,
    maxZ: z + PAD.half,
    theme: THEMES[id] ?? THEMES.site,
    id,
    x,
    z,
  };
});
/** The square itself. */
const GROUND: Footprint = { minX: -SQUARE.half, maxX: SQUARE.half, minZ: -SQUARE.half, maxZ: SQUARE.half };

/** A place's archway (the projects have one; see lib/layout.ts), or null. */
export const archOf = (id: string) => {
  const i = PLACE_IDS.indexOf(id);
  return i >= 0 && i < projects.length ? archAt(i) : null;
};
/** How far the quarter's curve runs out from its lip (metres). */
const QUARTER_RUN = Math.sqrt(QUARTER.radius ** 2 - (QUARTER.radius - QUARTER.height) ** 2);
/** The projects' archways. */
const ARCHES = projects.map((_, i) => ({ arch: archAt(i) }));
/** The alcoves behind the archways, where the deck's cut away: ground, back to the wall. */
const ALCOVES = ARCHES.map(({ arch }) => archArea(arch, ARCH.open, QUARTER.deck + 0.5));

const inArea = (a: Footprint, x: number, z: number) => x >= a.minX && x <= a.maxX && z >= a.minZ && z <= a.maxZ;
/** Where there's ground (metres): the square, and the alcoves behind the archways. */
export const onGround = (x: number, z: number) => inArea(GROUND, x, z) || ALCOVES.some((a) => inArea(a, x, z));
/** The theme painting a point: the pad it's on, otherwise the square's (the archways and quarters are all the square's). */
export const themeAt = (x: number, z: number) => AREAS.find((a) => inArea(a, x, z))?.theme ?? WALK_THEME;
/** The place whose pad a point is on. */
export const plazaIdAt = (x: number, z: number) => AREAS.find((a) => inArea(a, x, z))?.id ?? null;

/** One straight piece of the edge of the ground, and which way is out. */
export interface Border {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  nx: number;
  nz: number;
}
/** The edge of the ground: the square's four sides. */
export const BORDER: Border[] = [
  { ax: GROUND.minX, az: GROUND.minZ, bx: GROUND.maxX, bz: GROUND.minZ, nx: 0, nz: -1 },
  { ax: GROUND.minX, az: GROUND.maxZ, bx: GROUND.maxX, bz: GROUND.maxZ, nx: 0, nz: 1 },
  { ax: GROUND.minX, az: GROUND.minZ, bx: GROUND.minX, bz: GROUND.maxZ, nx: -1, nz: 0 },
  { ax: GROUND.maxX, az: GROUND.minZ, bx: GROUND.maxX, bz: GROUND.maxZ, nx: 1, nz: 0 },
];

/**
 * Where a panel's previous / next puts you down for a place: on the open square just in from its
 * pad, a step to the side of the line running in to it, facing it (metres). Kept clear of spots.
 */
export const arrivalFor = (x: number, z: number) => {
  const d = Math.hypot(x, z);
  if (d < 1) return { x: SPAWN.x, z: SPAWN.z, dx: 1, dz: 0 };
  const dx = x / d,
    dz = z / d;
  const corner = Math.abs(dx) > 0.1 && Math.abs(dz) > 0.1;
  const back = PAD.half * (corner ? Math.SQRT2 : 1) + 5;
  // beside the spoke, not on it
  return { x: x - dx * back - dz * 4.5, z: z - dz * back + dx * 4.5, dx, dz };
};

/** The quarters turn the corners on a curve: the coping round each is an arc this far across (metres). */
const CORNER = { radius: 6 };
/** Where the straight quarters end and the corners' curves begin, out from the middle (metres). */
const BEND = SQUARE.half - CORNER.radius;
/**
 * The ground in a corner (metres up), or null outside one: the quarter's own curve swept round the
 * corner like a bowl's, the deck flat behind it.
 */
const cornerHeight = (x: number, z: number) => {
  const ax = Math.abs(x),
    az = Math.abs(z);
  const far = SQUARE.half + QUARTER.deck;
  if (ax <= BEND || az <= BEND || ax > far || az > far) return null;
  const r = Math.hypot(ax - BEND, az - BEND);
  if (r >= CORNER.radius) return QUARTER.height;
  const u = QUARTER_RUN - (CORNER.radius - r);
  if (u <= 0) return 0;
  return QUARTER.radius - Math.sqrt(Math.max(0, QUARTER.radius ** 2 - u * u));
};

/** The wall behind the decks: how tall (well over anything you can air), and how thick (metres). */
const WALL = { height: 11, half: 0.25 };
/** How far the void drops under the edge (metres). */
const VOID = -80;
/** Bitboard's pull is 12.5 m/s²; floatier here. */
const GRAVITY = 8.9;

/** Room something takes up on the square: a rectangle, turned (metres). */
interface Box {
  x: number;
  z: number;
  hx: number;
  hz: number;
  yaw: number;
}
/** An unturned rectangle as a Box. */
const boxOf = (r: Footprint): Box => ({ x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2, hx: (r.maxX - r.minX) / 2, hz: (r.maxZ - r.minZ) / 2, yaw: 0 });
/** A spot's footprint where its frame puts it. */
const placedBox = (fp: Footprint, f: Frame): Box => {
  const c = f.point((fp.minX + fp.maxX) / 2, (fp.minZ + fp.maxZ) / 2);
  return { x: c.x, z: c.z, hx: (fp.maxX - fp.minX) / 2, hz: (fp.maxZ - fp.minZ) / 2, yaw: f.yaw };
};
const cornersOf = (b: Box) => {
  const c = Math.cos(b.yaw),
    s = Math.sin(b.yaw);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => ({ x: b.x + i * b.hx * c - j * b.hz * s, z: b.z + i * b.hx * s + j * b.hz * c }));
};
/** Whether two turned rectangles come within `margin` of each other (separating axes). */
const hits = (a: Box, b: Box, margin: number) => {
  const ca = cornersOf(a),
    cb = cornersOf(b);
  for (const yaw of [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2]) {
    const ax = Math.cos(yaw),
      az = Math.sin(yaw);
    const span = (cs: { x: number; z: number }[]) => {
      let lo = Infinity,
        hi = -Infinity;
      for (const p of cs) {
        const d = p.x * ax + p.z * az;
        lo = Math.min(lo, d);
        hi = Math.max(hi, d);
      }
      return [lo, hi];
    };
    const [a0, a1] = span(ca),
      [b0, b1] = span(cb);
    if (a1 + margin < b0 || b1 + margin < a0) return false;
  }
  return true;
};
/** Whether a turned rectangle lies wholly within an area. */
const within = (b: Box, area: Footprint) => cornersOf(b).every((p) => p.x >= area.minX && p.x <= area.maxX && p.z >= area.minZ && p.z <= area.maxZ);

/** What got put where (metres), for checking the layout. */
export const PLACED: { name: string; x: number; z: number; length: number }[] = [];

/**
 * Which layout: today's (the date, UTC), so everyone riding today gets the same square and it's a
 * new one tomorrow; `?seed=anything` in the address picks another.
 */
export const layoutSeed = () => {
  const s = typeof location !== "undefined" ? new URLSearchParams(location.search).get("seed") : null;
  if (s) return s.slice(0, 64);
  return new Date().toISOString().slice(0, 10);
};

/** How many times each spot has gone down so far, so every line reaches for the ones used least. */
const used = new Map<Maker, number>();

/**
 * Spots one straight after another down a line from `a` to `c` (metres), at most `max` of them,
 * starting `start` metres in. Each is the least-used spot so far that fits (ties in a fresh order
 * every line), turned to run along the line and sized to the room left (lib/parkSpots.ts), so the
 * whole square gets a bit of everything. One that won't fit (off the area, or on something already
 * there) is passed over and the next tried a little further on.
 */
const line = (
  b: Builder,
  rng: Rng,
  a: { x: number; z: number },
  c: { x: number; z: number },
  makers: Maker[],
  area: Footprint,
  taken: Box[],
  max = Infinity,
  start = 0,
) => {
  const L = Math.hypot(c.x - a.x, c.z - a.z);
  const ux = (c.x - a.x) / L,
    uz = (c.z - a.z) / L;
  const yaw = Math.atan2(uz, ux);
  let t = start;
  const bag = rng.shuffle([...makers]);
  let skip = 0;
  let placed = 0;
  for (let tries = 0; t < L - 4 && tries < 24 && placed < max; tries++) {
    // least used first; sort is stable, so equals keep this line's shuffled order
    const ranked = [...bag].sort((p, q) => (used.get(p) ?? 0) - (used.get(q) ?? 0));
    const make = ranked[skip++ % ranked.length];
    const spot = make(rng, L - t);
    if (!spot) continue;
    const fp = spot.footprint;
    const len = fp.maxX - fp.minX;
    const at = t - fp.minX;
    const f = new Frame(a.x + ux * at, a.z + uz * at, yaw);
    const rect = placedBox(fp, f);
    if (!within(rect, area) || taken.some((k) => hits(rect, k, 0.3))) {
      t += 1.5;
      continue;
    }
    spot.build(b, f);
    taken.push(rect);
    PLACED.push({ name: spot.name, x: f.x, z: f.z, length: len });
    used.set(make, (used.get(make) ?? 0) + 1);
    placed++;
    skip = 0;
    t += len;
  }
};

/** In from the middle, toward each place: rails and ledges to hit on the way out. */
const SPOKE: Maker[] = [rainbowRail, ledge, flatRail, snakeRail, doubleLedge, manualPad];
/** The long spokes out to the corners have room for the bigger things. */
const DIAGONAL: Maker[] = [launchGap, tableTop, spine, rainbowRail, snakeRail, ledge, flatRail, bigHubba];
/** Across each pad, out into the quarters: the big stuff. */
const PAD_LINE: Maker[] = [stairs, tableTop, spine, launchGap, rainbowRail, snakeRail, bigHubba, doubleLedge, ledge, flatRail, manualPad];
/** Between the places, out to the quarters. */
const LANE: Maker[] = [wallride, snakeRail, rainbowRail, ledge, flatRail, tableTop, doubleLedge, manualPad, spine, launchGap];

/** How finely the quarters' curve is drawn: steps up the curve, and round each corner. */
const RING_STEPS = { up: 22, round: 28 };

/**
 * The quarters all the way round, the curves round the corners, and the deck behind, as one smooth
 * mesh of our own: the curve finely stepped and lit by its true curve (not Bitboard's dozen flat
 * facets), the straights running seamlessly into the corners, and the gaps under the archways
 * capped. The solids and terrain it's drawn over are what you actually ride.
 */
const quarterRing = (b: Builder) => {
  const H = SQUARE.half;
  const far = H + QUARTER.deck;
  const Q = QUARTER.height;
  const R = QUARTER.radius;
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const concrete = new THREE.Color(PALETTE.concrete);
  const dark = new THREE.Color(PALETTE.concreteDark);
  type V = [number, number, number];
  const e1 = new THREE.Vector3(),
    e2 = new THREE.Vector3();
  /** a triangle, wound to face `out`, each corner with its own normal (or the face's) */
  const tri = (a: V, c: V, d: V, out: V, color: THREE.Color, na?: V, nc?: V, nd?: V) => {
    e1.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    e2.set(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const n = e1.cross(e2);
    const flip = n.x * out[0] + n.y * out[1] + n.z * out[2] < 0;
    const pts: [V, V | undefined][] = flip
      ? [
          [a, na],
          [d, nd],
          [c, nc],
        ]
      : [
          [a, na],
          [c, nc],
          [d, nd],
        ];
    for (const [p, pn] of pts) {
      pos.push(...p);
      nor.push(...(pn ?? out));
      col.push(color.r, color.g, color.b);
    }
  };
  const quad = (a: V, c: V, d: V, e: V, out: V, color: THREE.Color, n?: [V, V, V, V]) => {
    tri(a, c, d, out, color, n?.[0], n?.[1], n?.[2]);
    tri(a, d, e, out, color, n?.[0], n?.[2], n?.[3]);
  };
  // up the curve: how far in from the lip, how high, and how steep (rise per metre in), evenly by angle
  const top = Math.asin(QUARTER_RUN / R);
  // (from just off the ground: down at the foot the curve lies all but flat on it, and the two
  // flicker through each other)
  const foot = Math.acos(1 - 0.03 / R);
  const profile = Array.from({ length: RING_STEPS.up + 1 }, (_, i) => {
    const u = R * Math.sin(foot + ((top - foot) * i) / RING_STEPS.up);
    return { p: QUARTER_RUN - u, h: R - Math.sqrt(R * R - u * u), g: u / Math.sqrt(R * R - u * u) };
  });
  /** the curve's normal at a profile step, facing in toward `inX, inZ` */
  const curveNormal = (g: number, inX: number, inZ: number): V => {
    const l = Math.hypot(g, 1);
    return [(inX * g) / l, 1 / l, (inZ * g) / l];
  };

  // the four straights, broken at the archways' gaps
  for (const [ox, oz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const tx = -oz,
      tz = ox;
    const at = (a: number, inward: number, y: number): V => [ox * (H - inward) + tx * a, y, oz * (H - inward) + tz * a];
    const gaps = ARCHES.filter(({ arch }) => arch.nx === ox && arch.nz === oz)
      .map(({ arch }) => arch.x * tx + arch.z * tz)
      .sort((p, q) => p - q);
    const pieces: [number, number][] = [];
    let from = -BEND;
    for (const g of gaps) {
      pieces.push([from, g - ARCH.open]);
      from = g + ARCH.open;
    }
    pieces.push([from, BEND]);
    for (const [a0, a1] of pieces) {
      for (let i = 1; i < profile.length; i++) {
        const lo = profile[i - 1],
          hi = profile[i];
        const nl = curveNormal(lo.g, -ox, -oz),
          nh = curveNormal(hi.g, -ox, -oz);
        quad(at(a0, lo.p, lo.h), at(a1, lo.p, lo.h), at(a1, hi.p, hi.h), at(a0, hi.p, hi.h), nh, concrete, [nl, nl, nh, nh]);
      }
      // the deck, and its back
      quad(at(a0, 0, Q), at(a1, 0, Q), at(a1, -QUARTER.deck, Q), at(a0, -QUARTER.deck, Q), [0, 1, 0], dark);
      quad(at(a0, -QUARTER.deck, 0), at(a1, -QUARTER.deck, 0), at(a1, -QUARTER.deck, Q), at(a0, -QUARTER.deck, Q), [ox, 0, oz], dark);
      // capped where it stops at an archway's gap (the corners carry on round)
      for (const [a, side] of [
        [a0, -1],
        [a1, 1],
      ] as const) {
        if (Math.abs(Math.abs(a) - BEND) < 1e-6) continue;
        const out: V = [tx * side, 0, tz * side];
        const foot = at(a, 0, 0);
        for (let i = 1; i < profile.length; i++) tri(foot, at(a, profile[i - 1].p, profile[i - 1].h), at(a, profile[i].p, profile[i].h), out, concrete);
        quad(at(a, 0, 0), at(a, 0, Q), at(a, -QUARTER.deck, Q), at(a, -QUARTER.deck, 0), out, dark);
      }
    }
  }

  // the corners: the same curve swept round, and the deck behind filled out to the square corner
  for (const [sx, sz, a0] of [
    [1, 1, 0],
    [-1, 1, Math.PI / 2],
    [-1, -1, Math.PI],
    [1, -1, (3 * Math.PI) / 2],
  ]) {
    const cx = sx * BEND,
      cz = sz * BEND;
    const round = (j: number) => {
      const a = a0 + ((Math.PI / 2) * j) / RING_STEPS.round;
      return [Math.cos(a), Math.sin(a)];
    };
    const at = (dx: number, dz: number, r: number, y: number): V => [cx + dx * r, y, cz + dz * r];
    for (let j = 1; j <= RING_STEPS.round; j++) {
      const [ax, az] = round(j - 1),
        [bx, bz] = round(j);
      for (let i = 1; i < profile.length; i++) {
        const lo = profile[i - 1],
          hi = profile[i];
        const r0 = CORNER.radius - lo.p,
          r1 = CORNER.radius - hi.p;
        const n = [curveNormal(lo.g, -ax, -az), curveNormal(lo.g, -bx, -bz), curveNormal(hi.g, -bx, -bz), curveNormal(hi.g, -ax, -az)] as [V, V, V, V];
        quad(at(ax, az, r0, lo.h), at(bx, bz, r0, lo.h), at(bx, bz, r1, hi.h), at(ax, az, r1, hi.h), n[2], concrete, n);
      }
      // the deck: a fan from the square's corner to the lip
      tri([sx * far, Q, sz * far], at(ax, az, CORNER.radius, Q), at(bx, bz, CORNER.radius, Q), [0, 1, 0], dark);
    }
    // the deck's two straight bits either side of the fan, out to the square corner
    tri([sx * far, Q, sz * far], [sx * H, Q, sz * BEND], [sx * far, Q, sz * BEND], [0, 1, 0], dark);
    tri([sx * far, Q, sz * far], [sx * BEND, Q, sz * H], [sx * BEND, Q, sz * far], [0, 1, 0], dark);
    // and its backs
    quad([sx * far, 0, sz * BEND], [sx * far, 0, sz * far], [sx * far, Q, sz * far], [sx * far, Q, sz * BEND], [sx, 0, 0], dark);
    quad([sx * BEND, 0, sz * far], [sx * far, 0, sz * far], [sx * far, Q, sz * far], [sx * BEND, Q, sz * far], [0, 0, sz], dark);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("pattern", new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3).fill(PATTERN.concrete), 1));
  // (into the builder's solids, so it's merged, lit and turned to dust with the rest)
  (b as unknown as { solidGeometry: THREE.BufferGeometry[] }).solidGeometry.push(g);
};

/** A quarter for the back of an alcove, low and tight, to ride back out on (metres). */
const BACK = { height: 1.6, radius: 2.4 };

/**
 * An archway's concrete (see ARCH in lib/layout.ts): the arch over the gap in the quarter, rising
 * out of the coping and back down, and in the alcove behind, a little quarter to turn round on.
 * The arch is solids the skater rides and lands on (its underside floats over the gap, high
 * enough to roll under), and a closed mesh of our own to look at, since Bitboard's solids don't
 * draw their undersides.
 */
const archway = (b: Builder, arch: Arch) => {
  const t = tangentOf(arch);
  const { open, half, thick, depth } = ARCH;
  const steps = (step: number) =>
    [...new Set([-half, -open, open, half, ...Array.from({ length: Math.round((2 * half) / step) + 1 }, (_, i) => -half + i * step)])].sort((a, c) => a - c);
  const inGap = (s0: number, s1: number) => (s0 + s1) / 2 > -open && (s0 + s1) / 2 < open;

  // what you ride: slices along it, each a wedge from its top at one side to the other
  const f = new Frame(arch.x + arch.nx * (depth / 2), arch.z + arch.nz * (depth / 2), Math.atan2(t.z, t.x));
  const xs = steps(0.5);
  for (let i = 1; i < xs.length; i++) {
    const s0 = xs[i - 1],
      s1 = xs[i];
    const t0 = archTop(s0),
      t1 = archTop(s1);
    if (Math.max(t0, t1) - QUARTER.height < 0.02) continue;
    const base = inGap(s0, s1) ? Math.min(t0, t1) - thick : QUARTER.height;
    b.solid(
      f,
      { lx: (s0 + s1) / 2, lz: 0, hx: (s1 - s0) / 2, hz: depth / 2, base, profile: { kind: "wedge", from: t0 - base, to: t1 - base }, color: PALETTE.concrete },
      false,
    );
  }

  // what you see: the arch as one closed shape (every face wound to face out)
  const pos: number[] = [];
  const at = (s: number, h: number, d: number) => new THREE.Vector3(arch.x + t.x * s + arch.nx * d, h, arch.z + t.z * s + arch.nz * d);
  const e1 = new THREE.Vector3(),
    e2 = new THREE.Vector3();
  const quad = (a: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3, out: THREE.Vector3) => {
    e1.subVectors(c, a);
    e2.subVectors(d, a);
    const flip = e1.cross(e2).dot(out) < 0;
    for (const p of flip ? [a, d, c, a, e, d] : [a, c, d, a, d, e]) pos.push(p.x, p.y, p.z);
  };
  const up = new THREE.Vector3(0, 1, 0),
    down = new THREE.Vector3(0, -1, 0);
  const front = new THREE.Vector3(-arch.nx, 0, -arch.nz),
    back = new THREE.Vector3(arch.nx, 0, arch.nz);
  const fine = steps(0.25);
  for (let i = 1; i < fine.length; i++) {
    const s0 = fine[i - 1],
      s1 = fine[i];
    const h0 = archTop(s0),
      h1 = archTop(s1);
    // the bottom: the arch's underside over the gap, the deck either side
    const gap = inGap(s0, s1);
    const u0 = gap ? h0 - thick : QUARTER.height,
      u1 = gap ? h1 - thick : QUARTER.height;
    quad(at(s0, h0, 0), at(s1, h1, 0), at(s1, h1, depth), at(s0, h0, depth), up);
    quad(at(s0, u0, 0), at(s1, u1, 0), at(s1, h1, 0), at(s0, h0, 0), front);
    quad(at(s0, u0, depth), at(s1, u1, depth), at(s1, h1, depth), at(s0, h0, depth), back);
    if (gap) quad(at(s0, u0, 0), at(s1, u1, 0), at(s1, u1, depth), at(s0, u0, depth), down);
  }
  // the gap's two sides, from the deck up to the arch's underside
  for (const side of [-1, 1]) {
    const s = side * open;
    const toward = new THREE.Vector3(-t.x * side, 0, -t.z * side);
    quad(at(s, QUARTER.height, 0), at(s, archTop(s) - thick, 0), at(s, archTop(s) - thick, depth), at(s, QUARTER.height, depth), toward);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  const col = new THREE.Color(PALETTE.concrete);
  const n = pos.length / 3;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) cols.set([col.r, col.g, col.b], i * 3);
  g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  g.setAttribute("pattern", new THREE.Float32BufferAttribute(new Float32Array(n).fill(PATTERN.concrete), 1));
  g.computeVertexNormals();
  // (into the builder's solids, so it's merged, lit and turned to dust with the rest)
  (b as unknown as { solidGeometry: THREE.BufferGeometry[] }).solidGeometry.push(g);

  // the alcove behind: ground back to the wall, and a little quarter at the back to ride out on
  const alcove = archArea(arch, open, QUARTER.deck + 0.5);
  b.groundPlane(alcove.minX, alcove.maxX, alcove.minZ, alcove.maxZ, PALETTE.concrete, 0, "concrete");
  const backRun = Math.sqrt(BACK.radius ** 2 - (BACK.radius - BACK.height) ** 2);
  const d = QUARTER.deck - backRun / 2;
  b.solid(new Frame(arch.x + arch.nx * d, arch.z + arch.nz * d, Math.atan2(arch.nz, arch.nx)), {
    lx: 0,
    lz: 0,
    hx: backRun / 2,
    hz: open,
    profile: { kind: "quarter", height: BACK.height, radius: BACK.radius },
    color: PALETTE.concrete,
  });
};

const build = () => {
  const world = new World();
  const b = new Builder(world);
  world.bounds = { minX: GROUND.minX - 30, maxX: GROUND.maxX + 30, minZ: GROUND.minZ - 30, maxZ: GROUND.maxZ + 30 };
  world.fallName = "Fell off the square";
  // the ground is only the square; everywhere else falls away
  world.terrain.base = (x, z) => cornerHeight(x, z) ?? (onGround(x, z) ? 0 : VOID);
  world.zones.push({ minX: -1e4, maxX: 1e4, minZ: -1e4, maxZ: 1e4, surface: "fall" });
  world.zones.push({ ...GROUND, surface: "concrete" });
  for (const a of ALCOVES) world.zones.push({ ...a, surface: "concrete" });
  const far = SQUARE.half + QUARTER.deck;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      world.zones.push({ minX: sx > 0 ? BEND : -far, maxX: sx > 0 ? far : -BEND, minZ: sz > 0 ? BEND : -far, maxZ: sz > 0 ? far : -BEND, surface: "concrete" });

  // the ground, in cells cut along every pad's sides, so each cell is all pad or all square
  // (never two planes in one place, and the colours don't bleed across)
  const xs = [...new Set([GROUND.minX, GROUND.maxX, ...AREAS.flatMap((a) => [a.minX, a.maxX])])].sort((a, c) => a - c);
  const zs = [...new Set([GROUND.minZ, GROUND.maxZ, ...AREAS.flatMap((a) => [a.minZ, a.maxZ])])].sort((a, c) => a - c);
  for (let i = 0; i < xs.length - 1; i++)
    for (let j = 0; j < zs.length - 1; j++) b.groundPlane(xs[i], xs[i + 1], zs[j], zs[j + 1], PALETTE.concrete, 0, "concrete");

  TUNING.gravity = GRAVITY;

  // quarter pipes all the way round, coping at the edge, a deck behind, curving round the corners
  const H = SQUARE.half;
  const run = QUARTER_RUN / 2;
  const sides = [
    { yaw: 0, cx: H - run, cz: 0 },
    { yaw: Math.PI, cx: -H + run, cz: 0 },
    { yaw: Math.PI / 2, cx: 0, cz: H - run },
    { yaw: -Math.PI / 2, cx: 0, cz: -H + run },
  ];
  for (const q of sides) {
    const f = new Frame(q.cx, q.cz, q.yaw);
    // the archways in this side, as where along it (the frame's local z) they are
    const ox = Math.cos(q.yaw),
      oz = Math.sin(q.yaw);
    const cuts = ARCHES.filter(({ arch }) => Math.abs(arch.nx - ox) < 1e-6 && Math.abs(arch.nz - oz) < 1e-6)
      .map(({ arch }) => ({ arch, at: (arch.x - f.x) * -oz + (arch.z - f.z) * ox }))
      .sort((a, c) => a.at - c.at);
    // the quarter and its deck, in pieces either side of each archway's gap
    let from = -BEND;
    for (const [to, next] of [...cuts.map((c) => [c.at - ARCH.open, c.at + ARCH.open]), [BEND, BEND]]) {
      if (to - from > 0.05) {
        const lz = (from + to) / 2,
          hz = (to - from) / 2;
        // (not drawn: quarterRing draws the whole ring smooth)
        b.solid(f, { lx: 0, lz, hx: run, hz, profile: { kind: "quarter", height: QUARTER.height, radius: QUARTER.radius }, color: PALETTE.concrete }, false);
        b.solid(
          f,
          {
            lx: run + QUARTER.deck / 2,
            lz,
            hx: QUARTER.deck / 2,
            hz,
            profile: { kind: "flat", height: QUARTER.height },
            color: PALETTE.concreteDark,
          },
          false,
        );
      }
      from = next;
    }
    for (const c of cuts) archway(b, c.arch);
  }
  // the whole ring of quarters, corners and decks, drawn smooth (the corners ride on the terrain,
  // see cornerHeight; the straights on the solids above)
  quarterRing(b);

  // the coping: a metal pipe along the lip all the way round, up and over every archway and round
  // every corner, and a 'coping' edge (not a ledge), which is what Bitboard's skater looks for to
  // stall, grind and carve-grind off the top of a wall (as its own maps' quarters do). One closed
  // loop, so a grind carries on over the arches and round the corners.
  const lipAt = (x: number, z: number) => {
    let top = QUARTER.height;
    for (const { arch } of ARCHES) {
      if (Math.abs((x - arch.x) * arch.nx + (z - arch.z) * arch.nz) > 0.01) continue;
      const t = tangentOf(arch);
      top = Math.max(top, archTop((x - arch.x) * t.x + (z - arch.z) * t.z));
    }
    return new THREE.Vector3(x, top, z);
  };
  const loop: THREE.Vector3[] = [];
  // each side in turn (anticlockwise from above), then the corner it runs into
  const legs = [
    { ax: H, az: -BEND, bx: H, bz: BEND, cx: BEND, cz: BEND, a0: 0 },
    { ax: BEND, az: H, bx: -BEND, bz: H, cx: -BEND, cz: BEND, a0: Math.PI / 2 },
    { ax: -H, az: BEND, bx: -H, bz: -BEND, cx: -BEND, cz: -BEND, a0: Math.PI },
    { ax: -BEND, az: -H, bx: BEND, bz: -H, cx: BEND, cz: -BEND, a0: (3 * Math.PI) / 2 },
  ];
  for (const l of legs) {
    const len = Math.hypot(l.bx - l.ax, l.bz - l.az);
    const n = Math.ceil(len / 0.35);
    const side = Array.from({ length: n }, (_, i) => lipAt(l.ax + ((l.bx - l.ax) * i) / n, l.az + ((l.bz - l.az) * i) / n));
    // only where it bends (over an arch): the flat stretches between are one straight piece each
    loop.push(
      ...side.filter(
        (p, i) => i === 0 || p.y > QUARTER.height + 1e-4 || (side[i - 1]?.y ?? 0) > QUARTER.height + 1e-4 || (side[i + 1]?.y ?? 0) > QUARTER.height + 1e-4,
      ),
    );
    const arc = Math.ceil((CORNER.radius * Math.PI) / 2 / 0.3);
    for (let i = 0; i < arc; i++) {
      const ang = l.a0 + ((Math.PI / 2) * i) / arc;
      loop.push(new THREE.Vector3(l.cx + Math.cos(ang) * CORNER.radius, QUARTER.height, l.cz + Math.sin(ang) * CORNER.radius));
    }
  }
  b.pipe([...loop, loop[0]], PALETTE.metal, 0.05);
  world.grinds.addPolyline(loop, "coping", true);

  // and behind the decks, a wall too tall to air over
  const out = H + QUARTER.deck + WALL.half;
  b.blocker(out, 0, WALL.half, out + WALL.half, WALL.height);
  b.blocker(-out, 0, WALL.half, out + WALL.half, WALL.height);
  b.blocker(0, out, out + WALL.half, WALL.half, WALL.height);
  b.blocker(0, -out, out + WALL.half, WALL.half, WALL.height);

  world.spawn.set(SPAWN.x, 0, SPAWN.z);
  world.spawnHeading.set(1, 0, 0);

  // the pyramid in the middle, the hub everything runs out from
  const taken: Box[] = [boxOf(hub(b, 0, 0))];
  // kept clear: where you start, where a panel puts you down, and the middle of each pad (under its card)
  const clear = (x: number, z: number, h: number): Footprint => ({ minX: x - h, maxX: x + h, minZ: z - h, maxZ: z + h });
  taken.push(
    ...[
      clear(SPAWN.x, SPAWN.z, 3),
      ...AREAS.map((a) => {
        const p = arrivalFor(a.x, a.z);
        return clear(p.x, p.z, 2.5);
      }),
      // the middle of the pads with something hung over them (the projects' cards are up in
      // their archways, over the quarters, so theirs is a line straight at it)
      ...AREAS.filter((a) => !archOf(a.id)).map((a) => clear(a.x, a.z, 2.5)),
    ].map(boxOf),
  );
  // everything stays off the quarters' run-up
  const edge = H - QUARTER_RUN - 1;
  const flat: Footprint = { minX: -edge, maxX: edge, minZ: -edge, maxZ: edge };
  const seed = layoutSeed();
  const rng = new Rng(seedFromString(`square-${seed}`));
  used.clear();

  // the spokes, out from the hub toward each of the eight spots round the square, one spot on each
  // somewhere along it. The one back toward where you start runs all the way and gets two, a line
  // to warm up on as you ride in.
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const dx = Math.cos(a),
      dz = Math.sin(a);
    const diagonal = k % 2 === 1;
    const start = SPAWN.x < 0 && k === 4;
    const r0 = diagonal ? 11 : 10;
    const r1 = start ? -SPAWN.x - 4 : diagonal ? 33 : 23.5;
    // laid outward, but the start's runs in toward the hub, the way you ride it
    const from = { x: dx * r0, z: dz * r0 },
      to = { x: dx * r1, z: dz * r1 };
    const L = r1 - r0;
    line(b, rng, start ? to : from, start ? from : to, diagonal ? DIAGONAL : SPOKE, flat, taken, start ? 2 : 1, start ? 2 : rng.range(0, L * 0.35));
  }

  // each pad: one line across it, out from the middle of the square into the quarters. A
  // project's runs down the middle, straight at its archway; the others' off to one side of
  // what hangs over them.
  for (const a of AREAS) {
    const prng = new Rng(seedFromString(`${a.id}-${seed}`));
    const inner: Footprint = { minX: a.minX + 0.4, maxX: a.maxX - 0.4, minZ: a.minZ + 0.4, maxZ: a.maxZ - 0.4 };
    const cornerPad = Math.abs(a.x) > 1 && Math.abs(a.z) > 1;
    const arch = archOf(a.id);
    if (arch) {
      // straight through the pad at the gap under its archway
      const r = PAD.half;
      line(
        b,
        prng,
        { x: a.x - arch.nx * r, z: a.z - arch.nz * r },
        { x: a.x + arch.nx * r, z: a.z + arch.nz * r },
        PAD_LINE,
        inner,
        taken,
        2,
        prng.range(0, 3),
      );
      continue;
    }
    // a corner's line runs toward the nearer quarter in turn: alternate corners face alternate sides
    const alongX = cornerPad ? Math.sign(a.x) === Math.sign(a.z) : Math.abs(a.x) >= Math.abs(a.z);
    const dir = alongX ? Math.sign(a.x) : Math.sign(a.z);
    const off = prng.chance(0.5) ? -7.5 : 7.5;
    const from = alongX ? { x: a.x - dir * PAD.half, z: a.z + off } : { x: a.x + off, z: a.z - dir * PAD.half };
    const to = alongX ? { x: a.x + dir * PAD.half, z: a.z + off } : { x: a.x + off, z: a.z + dir * PAD.half };
    line(b, prng, from, to, PAD_LINE, inner, taken, 2, prng.range(0, 3));
  }
  taken.push(...AREAS.map((a) => boxOf({ minX: a.minX - 0.5, maxX: a.maxX + 0.5, minZ: a.minZ - 0.5, maxZ: a.maxZ + 0.5 })));

  // the lanes between the places, out to the quarters: one spot each
  const inner = Math.abs(SLOTS[1].x) - PAD.half;
  const gapMid = (PAD.half + inner) / 2;
  for (const s1 of [-1, 1])
    for (const s2 of [-1, 1]) {
      line(b, rng, { x: s1 * gapMid, z: s2 * inner }, { x: s1 * gapMid, z: s2 * edge }, LANE, flat, taken, 1, rng.range(0, 6));
      line(b, rng, { x: s2 * inner, z: s1 * gapMid }, { x: s2 * edge, z: s1 * gapMid }, LANE, flat, taken, 1, rng.range(0, 6));
    }

  // where you start (no place of its own): a line to one side of the run in, like a pad's
  if (SPAWN.x < 0) {
    const startArea: Footprint = { minX: -edge, maxX: -inner, minZ: -PAD.half, maxZ: PAD.half };
    const off = rng.chance(0.5) ? -7.5 : 7.5;
    line(b, rng, { x: -inner, z: off }, { x: -edge, z: off }, PAD_LINE, startArea, taken, 2);
  }

  b.finish();
  return world;
};
let built: World | null = null;
/** The world, built the first time it's asked for (in the browser: the builder makes textures). */
export const getWorld = () => (built ??= build());
