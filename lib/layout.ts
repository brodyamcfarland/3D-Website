import { Vector3 } from "three";

/**
 * Where everything sits. The rideable world is Bitboard's own (bitboard/, copied from ~/Projects/Skate):
 * its physics run in metres. The world is a square plaza with a pyramid in the middle and a place
 * for each project, the skills, contact and the way out round the outside: one in each corner and
 * one in the middle of each side but the near one, where you start, facing in (Bitboard's +X, which
 * the scene shows running away down -Z). The portrait hangs in the sky ahead (lib/dome.ts).
 *
 *   scene = ORIGIN + SCALE * turn(metres)        turn: +X → -Z, +Z → +X
 */
export const SCALE = 2.2;
/** The middle of the square (scene units). */
export const ORIGIN = new Vector3(0, -34, 0);

/** Bitboard metres → scene units. */
export const toScene = (x: number, y: number, z: number, out = new Vector3()) => out.set(ORIGIN.x + SCALE * z, ORIGIN.y + SCALE * y, ORIGIN.z - SCALE * x);
/** Scene units → Bitboard metres. */
export const toMetres = (p: Vector3, out = new Vector3()) => out.set((ORIGIN.z - p.z) / SCALE, (p.y - ORIGIN.y) / SCALE, (p.x - ORIGIN.x) / SCALE);
/** A heading in metres (a direction in Bitboard's xz) as a scene yaw (0 looks down -Z). */
export const sceneYaw = (dx: number, dz: number) => Math.atan2(-dz, dx);

/** The square: this far from the middle to each side (metres). */
export const SQUARE = { half: 58 };
/** Each place round the square is a pad this far across from its middle to each side (metres). */
export const PAD = { half: 15 };
/** How far out from the middle the places sit (metres, along x and z). */
const RING = 39;
/**
 * The eight spots round the square (metres, x and z), in the order the places fill them: down the
 * left side to the far corner, across the far side, back down the right, and round to the near
 * side. The last, the middle of the near side, is left for where you start.
 */
export const SLOTS: { x: number; z: number }[] = [
  { x: 0, z: -RING },
  { x: RING, z: -RING },
  { x: RING, z: 0 },
  { x: RING, z: RING },
  { x: 0, z: RING },
  { x: -RING, z: RING },
  { x: -RING, z: -RING },
  { x: -RING, z: 0 },
];
/** Where you start: the middle of the near side, facing in (metres). */
export const SPAWN = { x: -47, z: 0 };

/** The quarter pipes round the edge: how tall, the curve, and the deck behind the coping (metres). Taller for the lighter gravity. */
export const QUARTER = { height: 2.8, radius: 3.6, deck: 2.5 };

/**
 * Each project's archway, built into the quarter pipe behind its pad (metres). The quarter's cut
 * away for `open` either side of the middle, so you can roll straight through into a little alcove
 * behind; over the gap a concrete arch rises out of the coping, `rise` over it at the top, flaring
 * back down into the coping `half` either side of the middle (a smooth bell, so you can grind
 * the coping up and over it). The arch is `thick` from its top to its underside and `depth` deep,
 * from the coping back over the deck. The project's card hangs just behind it, its middle
 * `card` above the ground.
 */
export const ARCH = { open: 3.6, half: 8.5, rise: 3.2, thick: 0.9, depth: 1.2, card: 11.6 };
/** How high the arch's top is (metres above the ground) `s` metres along from its middle. */
export const archTop = (s: number) => {
  const u = Math.abs(s) / ARCH.half;
  return QUARTER.height + (u < 1 ? ARCH.rise * 0.5 * (1 + Math.cos(Math.PI * u)) : 0);
};
export interface Arch {
  /** its middle, on the coping (metres) */
  x: number;
  z: number;
  /** out of the square, through it */
  nx: number;
  nz: number;
}
/**
 * The archway for the place in a slot: in the quarter straight out behind its pad. A corner pad's
 * goes in one of the two sides beside it, alternate corners alternate sides.
 */
export const archAt = (slot: number): Arch => {
  const { x, z } = SLOTS[slot];
  const corner = x !== 0 && z !== 0;
  const alongX = corner ? Math.sign(x) === Math.sign(z) : z === 0;
  return alongX ? { x: Math.sign(x) * SQUARE.half, z, nx: Math.sign(x), nz: 0 } : { x, z: Math.sign(z) * SQUARE.half, nx: 0, nz: Math.sign(z) };
};
/** Along the coping, the way that turns `n` a quarter turn (metres). */
export const tangentOf = (a: Arch) => ({ x: -a.nz, z: a.nx });
/** The alcove behind an arch, and the stretch round it painted in its project's colours (metres). */
export const archArea = (a: Arch, along: number, back: number, front = 0) => {
  const t = tangentOf(a);
  const xs = [a.x + t.x * along - a.nx * front, a.x - t.x * along + a.nx * back];
  const zs = [a.z + t.z * along - a.nz * front, a.z - t.z * along + a.nz * back];
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
};

/**
 * Each project's pad is painted in its own website's colours (from the live sites' CSS):
 * the ground in its surface colour, ledges and the edges you grind in its accent, rails and
 * metal in its brightest accent.
 */
export interface Theme {
  ground: string;
  solid: string;
  edge: string;
  metal: string;
}
export const THEMES: Record<string, Theme> = {
  // starscript.com: space greys, blue and orange
  starscript: { ground: "#7e86b8", solid: "#3d82ff", edge: "#fb724c", metal: "#3df1ff" },
  // breatheops.com: slate, mint and amber
  breatheops: { ground: "#8fa0a8", solid: "#93e2cf", edge: "#e8a855", metal: "#93e2cf" },
  // bitboard.world: purple-black, warm peach and butter
  bitboard: { ground: "#a08cb8", solid: "#e9b77c", edge: "#d9735a", metal: "#f6e2a8" },
  // bigger-sol: deep navy, green, indigo and gold
  bigger: { ground: "#7c83f5", solid: "#34d399", edge: "#f5c451", metal: "#f5c451" },
  // the main site: ink, silver and its blue (the skills, contact and the way out)
  site: { ground: "#8c93a8", solid: "#b4d2ff", edge: "#5b9cff", metal: "#e5e7eb" },
};
/** The square itself, between the places: the main site's silver and blue. */
export const WALK_THEME: Theme = { ground: "#7d8496", solid: "#b3b5bd", edge: "#5b9cff", metal: "#e5e7eb" };
