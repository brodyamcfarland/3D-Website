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

/**
 * Contact material shared by a room's surfaces and the player body. Cannon only honours a body's own
 * friction / restitution when *both* bodies in a contact carry a material, so tagging these two — and
 * nothing else — leaves every other pair (the ball on the floor, above all) on the world's bouncy default.
 * Zero restitution is what keeps standing still perfectly still: the small downward pull the player's
 * ground check leans on the floor came back as a rebound every step, i.e. as a pixel of shimmer.
 *
 * Every room's floor and walls want this. It lived in Room.tsx, which meant Player — mounted in the
 * shell, above the room split — imported the whole bedroom to read it, and the arcade, which could not
 * import it without pulling the bedroom in behind it, went without and shimmered.
 */
export const GROUND_MAT = { friction: 0, restitution: 0 };

/** Player physics sphere radius. The eye sits EYE above the floor, not above this. */
export const PLAYER_R = 10;
export const BALL_R = 3.5;
