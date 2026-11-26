import { Object3D, Quaternion, Vector3 } from "three";

/**
 * The sky's dome: a sphere round the camera that the portrait, the name and the skills hang on,
 * as the stars do (components/world/Sky.tsx). It goes wherever the camera goes, so things on it
 * are always the same size and in the same part of the sky: you can't ride up to them or past
 * them, only look up at them.
 *
 * Directions are given as a compass bearing and a height above the horizon, in degrees. Bearing 0
 * is the way you face when you arrive (scene -Z), and it goes round to the right.
 */

/** How far out the dome is (scene units): past everything on the square, inside the sky's sphere. */
export const DOME_RADIUS = 620;

/** A point on the dome, relative to the camera (scene units). */
export const domePoint = (bearing: number, elevation: number, out = new Vector3()) => {
  const b = (bearing * Math.PI) / 180,
    e = (elevation * Math.PI) / 180;
  return out.set(Math.sin(b) * Math.cos(e), Math.sin(e), -Math.cos(b) * Math.cos(e)).multiplyScalar(DOME_RADIUS);
};

/** How big something `degrees` across looks from the middle of the dome (scene units). */
export const domeSpan = (degrees: number) => 2 * DOME_RADIUS * Math.tan((degrees * Math.PI) / 360);

/** Turned to face the middle of the dome, upright (for a flat thing standing at `at`). */
export const facingIn = (at: Vector3) => {
  const o = new Object3D();
  o.position.copy(at);
  o.lookAt(0, 0, 0);
  return new Quaternion().copy(o.quaternion);
};
