/**
 * Arcade world constants. Same job as lib/bedroom.ts: numbers other modules need, in a module that
 * imports nothing, so reading a dimension never drags a room's geometry into someone else's chunk.
 *
 * THE SHAPE. The arcade is a T. You come in the door at the middle of the hub and three arms lead
 * off it — left, straight ahead down the stem, and right — one game in each. All three are visible
 * from the doorway, and each arm is sized and shaped for its own game rather than sharing one box:
 *
 *   x-                                                                          x+
 *    +----------------+  +--------+  +--------------------------------------+    ^
 *    |  LAVA RUN      |  |  HUB   |  |            BOW RANGE                 |    |  z 40..260
 *    |  (a tall shaft) |  | [DOOR] |  |     (a long, high shooting lane)     |    v
 *    +----------------+  +---++---+  +--------------------------------------+
 *                             ||
 *                             ||  SURF — a deep shaft, floor far below the hub's
 *                             ||  (you drop into it; the ramps descend to the bottom)
 *                             ++
 *
 * Every arm has its OWN floor and ceiling height, which is why the room is built from boxes per
 * region rather than the infinite planes it started with. An infinite plane cannot be high over the
 * lava tower and low over the hub, and it certainly cannot be at y=0 for the hub and y=-300 for the
 * surf pit. The cost is a handful more bodies; the alternative is a flat box with three games in it.
 *
 * SCALE is set by the movement. A sprint jump covers ~144 units and rises 17 (WALK 80 x 1.8 against
 * JUMP 64 / GRAVITY 120 with FALL_G 1.3 — a shade over a second of airtime).
 */

// ---------- the hub: the entrance, where the door is ----------
export const HUB_X0 = -130;
export const HUB_X1 = 130;
/** The arms all share this z band, so no junction has a mismatched depth to close. */
export const ARM_Z0 = 40;
export const ARM_Z1 = 260;
export const HUB_H = 190;

/** The door back to the bedroom, centred on the hub's near wall. */
export const ARCADE_DOOR_X = 0;
/** How far inside the door you arrive, matching the bedroom's own spawn offset from its door. */
export const ARCADE_SPAWN_INSET = 22;

// ---------- left arm: the lava run, a tall shaft ----------
export const LEFT_X0 = -330;
export const LEFT_H = 300;
export const LEFT_WING = { x0: LEFT_X0, x1: HUB_X0, z0: ARM_Z0, z1: ARM_Z1 };

// ---------- right arm: the bow range, a long high lane ----------
/** Pushed a long way out: a shooting range wants distance, and the far targets are meant to need a
 *  lofted arrow rather than a flat one. */
export const RIGHT_X1 = 640;
export const RIGHT_H = 250;
export const RIGHT_WING = { x0: HUB_X1, x1: RIGHT_X1, z0: ARM_Z0, z1: ARM_Z1 };

// ---------- the stem: surf, a deep shaft you drop into ----------
export const STEM_X0 = -190;
export const STEM_X1 = 190;
// The surf run is 1700 units of travel and 550 of descent, so the stem is a canyon rather than a
// shaft. It is also wider than the hub: the 45-degree faces need 150 of reach each side.
export const STEM_Z0 = -1820;
/** The stem's floor is far below the rest of the building — the ramps descend the whole way. */
export const STEM_FLOOR = -730;
export const STEM_CEIL = 280;
/** How far the hub's floor reaches into the stem before the drop begins: the balcony you stand on
 *  to look down the shaft, and where the surf start pad lives. */
export const STEM_LEDGE_Z = 0;
export const STEM_WING = { x0: STEM_X0, x1: STEM_X1, z0: STEM_Z0, z1: ARM_Z0 };

/** How high the overhead lights hang. Fixed rather than tied to a ceiling: the arms are tall so the
 *  space above reads as cavernous, but light thrown from the roof would arrive as a rumour. */
export const ARCADE_LIGHT_Y = 74;

export const WALL_T = 4;
