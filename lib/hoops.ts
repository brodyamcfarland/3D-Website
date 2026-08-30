/**
 * Every rim currently standing, wherever it is.
 *
 * There used to be exactly one hoop, so Player imported its centre from components/Hoop and tested
 * the ball against that constant. There are two now — the bedroom's, and the one over the arcade
 * door — and a shared chunk cannot import a room's geometry to find out where they are: that is how
 * the bedroom ends up in the arcade's bundle.
 *
 * So rims register themselves while they are mounted and Player asks this list. A room that unmounts
 * takes its rim with it, which is also what stops a ball thrown in one room scoring through a hoop
 * that is not there any more.
 */

export interface Rim {
  /** rim centre */
  x: number;
  y: number;
  z: number;
  /** rim radius */
  r: number;
}

const rims = new Set<Rim>();

/** Mount-time registration. Returns the unregister, so it can be the whole body of an effect. */
export const registerRim = (rim: Rim) => {
  rims.add(rim);
  return () => {
    rims.delete(rim);
  };
};

/**
 * Which rim, if any, the ball just fell through. Read once per frame with the ball's position this
 * frame and last, so a shot cannot tunnel past a rim between steps — the test is the crossing of the
 * rim plane, not proximity to it.
 */
export const rimScored = (x: number, y: number, z: number, lastY: number, vy: number): Rim | null => {
  if (vy >= 0) return null;
  for (const rim of rims) {
    if (lastY <= rim.y || y > rim.y) continue;
    if (Math.hypot(x - rim.x, z - rim.z) < rim.r - 1) return rim;
  }
  return null;
};
