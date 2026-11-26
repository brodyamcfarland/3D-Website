/**
 * The controller's SKATE. scheme (Settings → RIDE → CONTROLLER): EA skate.'s flick-it, every trick
 * a gesture on the right stick, read here into the same pop the keyboard makes (a PopGesture),
 * so the skater does the rest exactly as it always does. The SKATER XL scheme (each stick a foot,
 * see feet.ts), the keyboard, a phone's thumbs and the snowboard never come through here.
 *
 * Shown for a regular rider; goofy mirrors every left and right (skate.'s Skatepedia lists each
 * stance's own), and off the nose (a nollie) every up and down:
 * - Ollie: pull down, flick up. Nollie: push up, flick down. Rolling backwards they're fakie and
 *   switch, as always. The longer you hold it down first, the higher you pop.
 * - Kickflip: down, flick up-left. Heelflip: down, flick up-right.
 * - Shove-its: down, flick out to the side: left backside, right frontside.
 * - Varials: from down-right flick across to up-left (varial kickflip); down-left across to
 *   up-right (varial heelflip).
 * - Hardflip: down, round to down-left, flick straight up. Inward heelflip: down, down-right, up.
 * - 360s: roll round the bottom from one side. From the right, through down, to up-left is a 360
 *   flip, to straight up a 360 inward heelflip, on round to the left (and let go) a 360 shove-it.
 *   From the left: up-right a laser flip, up a 360 hardflip, round to the right a FS 360 shove-it.
 */

import type { Stick } from './feet';
import type { Family, PopGesture, Side } from './gesture';
import { flickPace } from './skater/skater';
import { pickGrab, type GrabName } from './tricks';

/** The stick's out at the rim, past any manual (which tops out just past halfway: see MANUAL_MAX). */
const RIM = 0.7;
/** Back near the middle. */
const CENTRE = 0.3;
/** A flick straight through the middle (down to up) crosses it this fast; slower is letting go. */
const CROSS = 0.12;
/** Held this long at the side, a shove-it goes without waiting for the stick to be let go. */
const SIDE_HOLD = 0.12;
/** Held out this long first is a full-height pop (a quick flick is a small one). */
const FULL_WIND = 0.3;
/**
 * A flip flicked up from the bottom this quickly (s, from last down there to up top) is as sharp
 * as they come; this slowly, as lazy and floaty as they come (see flickPace).
 */
const SNAP_FAST = 0.03;
const SNAP_SLOW = 0.16;
/** Degrees either side of straight up (or down) that still count as straight. */
const STRAIGHT = 22;
/** Started this far round from straight down, and rolled on to within ROLL_TO of it: a 360. */
const ROLL_FROM = 35;
const ROLL_TO = 20;
/** Swept round the rim this far (from down, on past the side toward the top): a 360 shove-it. */
const SWEEP_360 = 160;
/** From one frame to the next, a move this small (degrees) slides round the rim; more is a flick across. */
const ALONG = 100;
/** Moving less than this a frame (degrees), the stick's held still. */
const STILL = 4;

/** -180..180. */
const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;
/** How far round from straight down: 0 down, +90 right, -90 left. */
const offDown = (a: number) => wrap(a + 90);
const isUpper = (a: number) => a > STRAIGHT && a < 180 - STRAIGHT;
const isLower = (a: number) => a < -STRAIGHT && a > -180 + STRAIGHT;

type Trick = Pick<PopGesture, 'flip' | 'shoveSide' | 'shoveCount'>;

export class FlickIt {
  /** Where the stick's been round the rim since it went out: degrees (0 right, 90 up), mirrored for goofy. */
  private path: number[] = [];
  private family: Family | null = null;
  /** Seconds since the stick first went out to the rim. */
  private wound = 0;
  /** Seconds since the stick was last out at the bottom (for its end), so how fast it's flicked up from there. */
  private sinceLow = 0;
  /** Seconds back in the middle (a flick crossing it, or let go). */
  private centred = 0;
  /** Seconds held still out at the side (a shove-it, held). */
  private atSide = 0;
  /** A trick just went: nothing more until the stick's back in the middle. */
  private spent = false;
  /** The stick's dipped in off the rim since the last place it was at it (a flick across the middle). */
  private dipped = false;
  /**
   * Degrees the stick's swept round the rim since it went out (as an ollie reads it: + anticlockwise),
   * only counting where it slid round the rim, not flicks across the middle.
   */
  private sweep = 0;
  /** Scooped out to the side and carried on round the rim into the top half: a shove-it still, not a flip. */
  private scooping = false;

  /** The stick's held out ready to pop (the rider crouches): an ollie, a nollie, or null. */
  get winding(): Family | null {
    return !this.spent && this.centred === 0 && this.path.length > 0 ? this.family : null;
  }

  reset(): void {
    this.path = [];
    this.family = null;
    this.wound = 0;
    this.sinceLow = 0;
    this.centred = 0;
    this.atSide = 0;
    this.spent = false;
    this.dipped = false;
    this.sweep = 0;
    this.scooping = false;
  }

  /** One frame of the right stick (y up). Returns the trick on the frame it's flicked. */
  update(stick: Stick, dt: number, goofy: boolean): PopGesture | null {
    const x = goofy ? -stick.x : stick.x;
    const m = Math.hypot(x, stick.y);
    if (this.spent) {
      if (m < CENTRE) this.reset();
      return null;
    }
    if (this.path.length > 0) {
      this.wound += dt;
      this.sinceLow += dt;
    }
    if (m < RIM) {
      if (this.path.length === 0) return null;
      this.dipped = true;
      if (m >= CENTRE) return null;
      // Flicked (or scooped on round) out to the side and let go: a shove-it.
      const last = this.read(this.path[this.path.length - 1]);
      if (this.centred === 0 && this.wasWound() && (this.scooping || (!isUpper(last) && !isLower(last)))) return this.fire(this.shove(last));
      this.centred += dt;
      // Let go without flicking: nothing.
      if (this.centred > CROSS) this.reset();
      return null;
    }
    this.centred = 0;
    const raw = (Math.atan2(stick.y, x) * 180) / Math.PI;
    // Which end: the first way it goes past the side, down for the tail, up for the nose.
    if (this.family === null) {
      if (isLower(raw)) this.family = 'ollie';
      else if (isUpper(raw)) this.family = 'nollie';
    }
    const before = this.path.length > 0 ? this.read(this.path[this.path.length - 1]) : null;
    this.path.push(raw);
    const a = this.read(raw);
    if (isLower(a)) this.sinceLow = 0;
    // Slid round the rim from where it just was (not flicked across the middle).
    const step = before === null ? 0 : wrap(a - before);
    const along = before !== null && !this.dipped && Math.abs(step) <= ALONG;
    this.dipped = false;
    if (along) this.sweep += step;
    // Held still out there (a shove-it held at the side), or moving.
    this.atSide = Math.abs(step) < STILL ? this.atSide + dt : 0;
    if (!this.wasWound()) return null;
    if (this.scooping) return this.atSide >= SIDE_HOLD ? this.fire(this.shove(a)) : null;
    if (isUpper(a)) {
      // Scooped out to the side and carried on round the rim into the top, the same side: the
      // thumb running on past the side of a shove-it, not a flip (they're flicked across the middle).
      const side = Math.sign(Math.cos((a * Math.PI) / 180));
      const from = before === null ? 0 : Math.cos((before * Math.PI) / 180);
      if (along && !isUpper(before!) && Math.abs(from) > 0.5 && Math.sign(from) === side) {
        this.scooping = true;
        return null;
      }
      return this.fire(this.flip(a));
    }
    if (isLower(a)) return null;
    return this.atSide >= SIDE_HOLD ? this.fire(this.shove(a)) : null;
  }

  /** An angle as an ollie sees it: off the nose, everything's upside down. */
  private read(raw: number): number {
    return this.family === 'nollie' ? wrap(-raw) : raw;
  }

  /** Wound up: been down (for its end) at some point. */
  private wasWound(): boolean {
    return this.family !== null && this.path.some((p) => isLower(this.read(p)));
  }

  /** Started round at the side and rolled on round the bottom to (near) straight down: which side it came from. */
  private roll(): -1 | 0 | 1 {
    const start = offDown(this.read(this.path[0]));
    if (Math.abs(start) < ROLL_FROM) return 0;
    const side = Math.sign(start) as -1 | 1;
    return this.path.some((p) => isLower(this.read(p)) && offDown(this.read(p)) * side <= ROLL_TO) ? side : 0;
  }

  /** Flicked up into the top half at `end`: which flip and shove. */
  private flip(end: number): Trick {
    // Up-left a kickflip, up-right a heelflip, straight up neither.
    const flick: Side = end > 90 + STRAIGHT ? -1 : end < 90 - STRAIGHT ? 1 : 0;
    const roll = this.roll();
    if (roll !== 0) {
      // Round from the right is a backside 360 (a 360 flip; straight up, the 360 inward heelflip),
      // from the left frontside (a laser flip; straight up, the 360 hardflip).
      return { flip: flick !== 0 ? flick : roll, shoveSide: roll > 0 ? -1 : 1, shoveCount: 2 };
    }
    // Where it was wound to last, just before the flick.
    let last = 0;
    for (const p of this.path) if (!isUpper(this.read(p))) last = this.read(p);
    const off = offDown(last);
    if (Math.abs(off) <= STRAIGHT) return { flip: flick, shoveSide: 0, shoveCount: 0 };
    // From down-right a backside half turn: up-left the varial kickflip, up the inward heelflip.
    // From down-left frontside: up-right the varial heelflip, up the hardflip.
    if (off > 0) return { flip: flick !== 0 ? flick : 1, shoveSide: -1, shoveCount: 1 };
    return { flip: flick !== 0 ? flick : -1, shoveSide: 1, shoveCount: 1 };
  }

  /**
   * Out to the side (or on round) at `end`: round to the left backside, to the right frontside (by
   * the way it swept round the rim, so running on past the side never turns it round). A 360 rolls
   * round from the other side first, or sweeps on round nearly to the top.
   */
  private shove(end: number): Trick {
    const shoveSide: Side = Math.abs(this.sweep) >= 45 ? (this.sweep < 0 ? -1 : 1) : Math.abs(end) > 90 ? -1 : 1;
    const full = this.roll() === -shoveSide || Math.abs(this.sweep) >= SWEEP_360;
    return { flip: 0, shoveSide, shoveCount: full ? 2 : 1 };
  }

  private fire(t: Trick): PopGesture {
    this.spent = true;
    const gesture: PopGesture = { type: 'pop', family: this.family!, ...t, preload: 0.4 * Math.min(1, this.wound / FULL_WIND) };
    // A flip goes as fast as it was flicked up from the bottom.
    if (t.flip !== 0) gesture.pace = flickPace(1 - Math.max(0, Math.min(1, (this.sinceLow - SNAP_FAST) / (SNAP_SLOW - SNAP_FAST))));
    return gesture;
  }
}

/**
 * Grabs in the SKATE. scheme: the left trigger is the left hand, the right trigger the right (so
 * riding regular the left is the front hand, goofy the back), and the right stick, held as you
 * grab, picks where the hand goes (see pickGrab). Toward the toes and heels mirror for goofy, like the flicks.
 */
export function flickItGrab(lt: number, rt: number, stick: Stick, goofy: boolean): GrabName | null {
  if (Math.max(lt, rt) <= 0.5) return null;
  const front = lt >= rt !== goofy;
  // Riding regular the toes point right on screen; goofy, left.
  const across = goofy ? -stick.x : stick.x;
  return pickGrab(front ? 'front' : 'back', across, stick.y);
}
