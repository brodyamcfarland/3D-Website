/**
 * One stick, two jobs: in the air sideways spins (or tweaks) and up and down flips. A push is read
 * as one or the other, never both: once the stick's out far enough it locks onto the axis it's
 * nearest (up and down only within `cone` of straight, so a spin pushed a little off level stays a
 * spin), and stays on it until the stick comes back near the middle. Before it locks only the
 * sideways part counts, so a stick on its way out never starts a flip by accident. Like skate.'s
 * grab-and-flip and Shredders' stick: a flip has to be meant.
 */

/** Out this far it locks onto an axis. */
const ENGAGE = 0.45;
/** Back this close to the middle it lets go. */
const RELEASE = 0.25;

export class StickLock {
  axis: 'x' | 'y' | null = null;

  /** `cone`: how far off straight up or down (radians) a push still counts as up or down. */
  constructor(private readonly cone = (32 * Math.PI) / 180) {}

  read(x: number, y: number): { x: number; y: number } {
    const m = Math.hypot(x, y);
    if (m < RELEASE) this.axis = null;
    else if (this.axis === null && m >= ENGAGE) this.axis = Math.atan2(Math.abs(x), Math.abs(y)) <= this.cone ? 'y' : 'x';
    if (this.axis === 'y') return { x: 0, y };
    return { x, y: 0 };
  }

  reset(): void {
    this.axis = null;
  }
}
