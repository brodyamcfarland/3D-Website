/**
 * Arcade world constants. Same job as lib/bedroom.ts: numbers other modules need, in a module that
 * imports nothing, so reading a dimension never drags a room's geometry into someone else's chunk.
 *
 * THE SHAPE. The arcade is a T. You come in the door at the middle of the crossbar and three wings
 * lead off it — left, straight ahead down the stem, and right — one game in each. That beats a
 * single hall for two reasons: all three are visible from the doorway, and each game gets the
 * footprint it actually wants instead of a third of one square.
 *
 *   x-                                                              x+
 *    +------------------------+          +------------------------+   ^
 *    |        PARKOUR         |          |         RANGE          |   |  crossbar
 *    |         (left)         |          |         (right)        |   |
 *    +------------------+     +----------+     +------------------+   v
 *                       |        [DOOR]        |
 *                       |         SURF         |        z+ is the door end
 *                       |        (stem)        |
 *                       +----------------------+
 *
 * SCALE is set by the movement, not by the bedroom. A sprint jump covers ~144 units and rises 17
 * (WALK 80 x 1.8 against JUMP 64 / GRAVITY 120 with FALL_G 1.3 — a shade over a second of airtime),
 * so a hall that looked generous on paper was barely two jumps across.
 */

// ---------- the crossbar: the entrance hall, running left-right across the door ----------
/** Half its length along x. */
export const CROSS_HALF_X = 330;
/** Its far edge — and the mouth of the stem. */
export const CROSS_Z0 = 40;
/** Its near edge: the wall the door sits in. */
export const CROSS_Z1 = 260;

// ---------- the stem: the long wing straight ahead of the door ----------
/** Half its width along x. */
export const STEM_HALF_X = 130;
/** Its far end. */
export const STEM_Z0 = -380;

export const ARCADE_WALL_H = 190;

/** The left wing is a shaft, not a room: the lava tower spirals up to 228, so its ceiling has to
 *  clear that with headroom to spare. Only that wing is this tall — the rest of the hall stays at
 *  ARCADE_WALL_H, which is why the ceiling is built from boxes per region rather than one plane. */
export const TOWER_H = 300;

/** How high the overhead lights hang. Fixed rather than tied to the ceiling: the hall is tall so the
 *  space above you reads as cavernous, but light thrown from 190 units up (10 m) would reach the
 *  floor as a rumour. These hang on pendants at roughly warehouse height instead. */
export const ARCADE_LIGHT_Y = 74;

/** The door back to the bedroom, centred on the crossbar's near wall. */
export const ARCADE_DOOR_X = 0;
/** How far inside the door you arrive, matching the bedroom's own spawn offset from its door. */
export const ARCADE_SPAWN_INSET = 22;

// ---------- wing footprints, so each game sizes itself to its own space ----------
/** Left wing — the parkour tower. */
export const LEFT_WING = { x0: -CROSS_HALF_X, x1: -STEM_HALF_X, z0: CROSS_Z0, z1: CROSS_Z1 };
/** Right wing — the bow range. */
export const RIGHT_WING = { x0: STEM_HALF_X, x1: CROSS_HALF_X, z0: CROSS_Z0, z1: CROSS_Z1 };
/** The stem — surf, straight ahead as you walk in. */
export const STEM_WING = { x0: -STEM_HALF_X, x1: STEM_HALF_X, z0: STEM_Z0, z1: CROSS_Z0 };
