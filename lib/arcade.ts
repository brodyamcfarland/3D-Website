/**
 * Arcade world constants. Same job as lib/bedroom.ts: numbers other modules need, in a module that
 * imports nothing, so reading a dimension never drags a room's geometry into someone else's chunk.
 *
 * Orientation matches the bedroom's, so the two rooms think about space the same way:
 *   near wall = +z (the door back to the bedroom, at ARCADE_DOOR_X)
 *   far wall  = -z, left = -x, right = +x
 *
 * Deliberately bigger and taller than the bedroom — this room has to hold a parkour course, a
 * shooting range and a surf ramp without them crowding each other.
 */
export const ARCADE = 260;
export const ARCADE_HALF = ARCADE / 2;
export const ARCADE_WALL_H = 90;

/** The door back to the bedroom, centred on the near (+z) wall. */
export const ARCADE_DOOR_X = 0;

/** How far inside the door you arrive, matching the bedroom's own spawn offset. */
export const ARCADE_SPAWN_INSET = 22;
