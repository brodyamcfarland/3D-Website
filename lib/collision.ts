/**
 * Collision groups and body radii, shared by everything that puts a body in the world.
 *
 * You and the ball never collide (you carry it), and you never collide with other players either —
 * walking through someone is deliberate, so a spawn can't wedge two bodies together. Remote players
 * exist in the physics world *only* to bounce the ball off, hence a mask of GROUP_BALL alone.
 *
 * These used to live in Player.tsx, which meant RemotePlayers imported the whole 900-line player
 * module to read three numbers. Harmless when there was one room; not harmless once a room is a
 * lazy chunk, because an import like that decides which chunk everything downstream ends up in.
 */
export const GROUP_WORLD = 1;
export const GROUP_PLAYER = 2;
export const GROUP_BALL = 4;
export const GROUP_REMOTE = 8;

/** Player physics sphere radius. The eye sits EYE above the floor, not above this. */
export const PLAYER_R = 10;
export const BALL_R = 3.5;
