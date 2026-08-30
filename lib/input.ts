import { Vector3 } from "three";

/** Shared, mutable input state written by keyboard / pointer / touch UI and read by the Player each frame. */
export const input = {
  forward: 0, // -1..1 (W/S or joystick)
  right: 0, // -1..1 (A/D or joystick)
  yawDelta: 0, // accumulated look deltas since last frame (pixels)
  pitchDelta: 0,
  jump: false, // a jump press waiting to be consumed (the Player buffers it)
  jumpHeld: false, // jump key / button still down: holds the full arc, and hops again on landing
  /** throw released; `throwPower` holds the charge (0..1) */
  throwQueued: false,
  throwPower: 0,
  /** mouse / throw button currently held down (charging a shot) */
  charging: false,
  chargeStart: 0,
  recall: false,
  interact: false, // E / touch button: use the nearest interactive prop
  sprint: false, // Shift held
  crouch: false, // Ctrl (or C) held
};

/** Player's world position, updated every frame so props can do proximity checks. */
export const playerPos = new Vector3();

/** Player's camera yaw in radians, updated every frame (world forward = [-sin yaw, 0, -cos yaw]). */
export const playerView = { yaw: 0 };

export const CHARGE_TIME = 1.1; // seconds to reach full power

export const beginCharge = () => {
  if (input.charging) return;
  input.charging = true;
  input.chargeStart = performance.now();
};

/** current charge 0..1 */
export const chargeLevel = () => (input.charging ? Math.min(1, (performance.now() - input.chargeStart) / 1000 / CHARGE_TIME) : 0);

export const releaseThrow = () => {
  if (!input.charging) return;
  input.throwPower = chargeLevel();
  input.charging = false;
  input.throwQueued = true;
};

export const queueRecall = () => {
  input.recall = true;
};
export const queueInteract = () => {
  input.interact = true;
};
