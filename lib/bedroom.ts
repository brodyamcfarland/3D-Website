/**
 * Bedroom world constants.
 *
 * These were exported from Room.tsx, which made that file both the room's shell *and* the module
 * every other bedroom prop imported its dimensions from. Once the bedroom is a lazy chunk that
 * stops being harmless: importing a number would drag in a 1000-line component, and the code split
 * would silently do nothing.
 *
 * Orientation (standing in the doorway looking into the room, i.e. facing -z):
 *   left wall = -x, far wall = -z, right wall = +x (closet), near wall = +z (entry door at DOOR_X).
 */
export const ROOM = 200;
export const WALL_H = 60;
export const HALF = ROOM / 2;
export const DOOR_X = 70; // entry door centre along the +z wall
export const DOOR_W = 25; // door slab width
export const TRAP: [number, number] = [30, 30]; // ceiling trapdoor size (the Fan drops the skill balls through it)
export const TRAP_POS: [number, number] = [0, -38]; // x, z of the trapdoor centre
