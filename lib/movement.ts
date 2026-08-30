/**
 * How the player integrates, and the one place that decides it.
 *
 * "locked" is the model the site shipped with: velocity is written outright every frame. In a
 * bedroom that is exactly right — walking is crisp, stopping is instant, and every throw, jump and
 * gravity constant in the game is tuned against it. THE BEDROOM NEVER LEAVES IT, and neither does
 * the arcade except while you are actually on the surf ramps.
 *
 * "surf" hands the body back to the physics engine. Cannon owns gravity and the ramp contacts, and
 * the player only steers — by ADDING speed along the wish direction and never overwriting what is
 * already there. That is the whole trick of Quake/Source air movement: because your existing
 * velocity survives, a ramp's push survives with it, and turning into a strafe accelerates you
 * along the slope instead of being thrown away sixty times a second.
 *
 * Steering is applied as an impulse rather than a velocity write, which matters more than it looks.
 * The body's velocity arrives here one frame late through a worker subscription; writing a stale y
 * back every frame would quietly cancel the gravity applied during the step, and the player would
 * hang on the ramp instead of sliding down it.
 */
export type MoveMode = "locked" | "surf";

export const movement = {
  mode: "locked" as MoveMode,
};

export const setMoveMode = (m: MoveMode) => {
  movement.mode = m;
};

/**
 * Source's air-accelerate, scaled to this world.
 *
 * Source caps the air wish speed at 30 units/s where a unit is ~1.9 cm. Here a unit is ~5.5 cm
 * (lib/compass.ts UNITS_TO_M), and WALK is 80 — so the equivalent cap lands around 16. Low on
 * purpose: the cap is what stops you simply flying, and the speed you actually carry comes from the
 * ramp, not from the key.
 */
export const AIR_WISH = 16;
/** sv_airaccelerate. Surf servers run 100-150; at a 60 Hz step this is effectively "add all of it". */
export const AIR_ACCEL = 120;
