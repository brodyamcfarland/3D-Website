/**
 * Controller tricks with a stick per foot, Skater XL style: `back` is the popping foot,
 * `front` the flicking foot. Riding regular that's the right and left stick; goofy swaps
 * them, each stick staying its own foot (see Skater.ownFeet).
 *
 * - Hold the back stick down to crouch, let it go to ollie. Nollies: hold the front stick
 *   up and let it go, then the back foot does the flicking.
 * - Swing the back stick out to the side instead of letting go: pop into a shove-it
 *   that way; keep sweeping round the rim for a 360. The shove only comes from the pop:
 *   moving the stick sideways once you're in the air shifts the board, never shoves it.
 * - After the pop, flick the front stick left for a kickflip, right for a heelflip.
 * - Hold the popping stick down and sweep it right round the rim in one fast full circle: an
 *   impossible, the board wrapped round the back foot swept the backside way (it turns like a
 *   BS shove-it on a slant), round the front foot (a front impossible) the frontside way. The
 *   front stick from up, a nollie impossible.
 * - How far down you pull to load sets how high you pop; how sharply you flick sets how
 *   fast the board flips.
 */

export interface Stick {
  x: number;
  y: number;
}

/**
 * The controller's sticks (`front` the left, `back` the right) as the rider's feet on the board
 * (`front` the nose foot, `back` the tail foot), each stick down toward the tail.
 *
 * Goofy swaps them: right foot forward. Rolling backward (fakie or switch) they go by the way
 * you're rolling, not the board's ends: the back stick (right, regular) is always the trailing
 * foot, so pulling it down pops the trailing end, the nose (a switch ollie), and the other stick
 * flicks, as riding forward. So the sticks swap ends (goofy rolling backward, back as they were)
 * and up and down turn round with them. Left and right stay as they are on screen.
 *
 * Swapping and turning round each undo themselves, so this also takes feet back to sticks.
 */
export function sticksAsFeet(sticks: { front: Stick; back: Stick }, goofy: boolean, rollingBack: boolean): { front: Stick; back: Stick } {
  const swapped = goofy !== rollingBack;
  const feet = swapped ? { front: sticks.back, back: sticks.front } : sticks;
  if (!rollingBack) return feet;
  return { front: { x: feet.front.x, y: -feet.front.y }, back: { x: feet.back.x, y: -feet.back.y } };
}

export type FeetEvent =
  | { type: 'pop'; family: 'ollie' | 'nollie'; preload: number }
  /** `speed` 1 for a sharp snap, down to 0 for the slowest flick that still counts. */
  | { type: 'flip'; dir: -1 | 1; speed: number }
  | { type: 'shove'; dir: -1 | 1; speed: number }
  /** The popping stick swept a full circle: an impossible, `dir` the way round it went (as a shove-it's scoop). */
  | { type: 'wrap'; dir: -1 | 1; speed: number };

const LOAD = 0.6;
/** The loaded stick counts as let go once it comes back this close to centre. */
const RELEASE = 0.35;
const FLICK = 0.75;
const CENTRE = 0.35;
/** How long after the pop a scoop still counts, and how far past the first side a 360 must sweep. */
const SCOOP_WINDOW = 0.45;
/**
 * A flick or scoop has to snap from centre to the side this quickly; slower pushes
 * are the feet steering the board in the air instead.
 */
const FLICK_SPEED = 0.13;
/**
 * A flick this quick or quicker (a few frames: a quick flick, not a rip) is a full-speed snap; slower
 * floats, out to FLICK_SPEED, in step with the stick: a slow flick flips slow.
 */
const FLICK_SNAP = 0.05;
/**
 * A scoop swung up out of the crouch this slowly (s, from leaving the load point) is the laziest
 * shove; quicker, quicker, in step with the stick (see scoopSpeed), so a slow scoop spins slow.
 */
const SCOOP_SLOW = 0.4;

/** 1 for a snap, down to 0 at `slow`. */
function snapSpeed(time: number, slow: number): number {
  const lazy = Math.min(1, Math.max(0, (time - FLICK_SNAP) / (slow - FLICK_SNAP)));
  return 1 - lazy;
}
/**
 * Swinging from the crouch, the sweep is counted from straight down: carrying on a little
 * past the side (about 15° up) makes it a 360.
 */
const SCOOP_360_FROM_CROUCH = (105 * Math.PI) / 180;
/** The stick can drift this close to centre mid-sweep and still count as sweeping round the rim. */
const SCOOP_RIM = 0.4;
/**
 * The impossible: from the crouch, the popping stick swept round the rim in one fast full circle
 * (the foot scooping the board round itself, not just out to the side). It's told from a 360
 * shove-it (which only sweeps out to the side and a little up) as soon as it's swept on past the
 * top: this much sweep (counted from straight down, or up for nollies) within WRAP_CIRCLE of the
 * pop, so it goes the moment you're clearly circling, not once the circle's done. Got there in
 * WRAP_FAST or quicker it wraps as fast as it goes.
 */
const WRAP_SWEEP = (180 * Math.PI) / 180;
const WRAP_CIRCLE = 0.45;
const WRAP_FAST = 0.12;

interface Scoop {
  stick: 'front' | 'back';
  time: number;
  dir: -1 | 1;
  lastAngle: number | null;
  sweep: number;
  /** Sweep needed for the second half turn. */
  need: number;
  /** Swept on round into the 360 already (it can still go on round to the impossible). */
  turned: boolean;
  done: boolean;
}

export class FeetReader {
  /** A pop being loaded: off the tail or nose, and on which stick (a nollie's the front stick up). */
  private loaded: { family: 'ollie' | 'nollie'; stick: 'front' | 'back'; time: number; depth: number; rise: number } | null = null;
  /** How sharply the scoop was swung out of the crouch, for its 360 too. */
  private scoopSpeed = 1;
  private flickCentred = { front: true, back: true };
  /** Which foot flicks: the front foot after an ollie, the back foot after a nollie. */
  private flicker: 'front' | 'back' = 'front';
  /** Seconds each stick has been out of the centre, to tell a snap from a slow push. */
  private outTime = { front: 0, back: 0 };
  private scoop: Scoop | null = null;
  /** The stick that just swept an impossible: it loads nothing more until it's been back to the middle (finishing the circle goes past the bottom). */
  private spent: 'front' | 'back' | null = null;

  /** True while a stick is held down ready to pop (the skater crouches). */
  get crouching(): boolean {
    return this.loaded !== null;
  }

  /**
   * How far the popping stick has been pulled while loading, 0 just past the load point
   * to 1 all the way: the deeper the crouch, the higher the pop.
   */
  get loadDepth(): number {
    return this.loaded?.depth ?? 0;
  }

  /** Which end a held stick is set up to pop: tail (ollie) or nose (nollie). */
  get loadedFamily(): 'ollie' | 'nollie' | null {
    return this.loaded?.family ?? null;
  }

  reset(): void {
    this.loaded = null;
    this.heldThroughLanding = false;
    this.scoop = null;
    this.spent = null;
    this.flicker = 'front';
  }

  /**
   * Back to the front foot flicking once you've landed. A stick held down coming in (a grab
   * picked on it, leaning back for a manual) isn't loading a pop: let go after touching down,
   * it would go straight off again. It has to come back up past the load point first.
   */
  landed(): void {
    this.flicker = 'front';
    this.loaded = null;
    this.heldThroughLanding = true;
  }

  /** A stick was held down through the landing: no pop loads till both are back up (see landed). */
  private heldThroughLanding = false;

  update(front: Stick, back: Stick, dt: number): FeetEvent[] {
    const events: FeetEvent[] = [];
    for (const which of ['front', 'back'] as const) {
      const s = which === 'front' ? front : back;
      const centred = Math.hypot(s.x, s.y) < CENTRE;
      this.outTime[which] = centred ? 0 : this.outTime[which] + dt;
    }

    // Pop: hold a stick down, let it go.
    if (this.heldThroughLanding && Math.abs(back.y) <= LOAD && front.y <= LOAD) this.heldThroughLanding = false;
    // (A scoop still sweeping round the rim, on round past the top or bottom, isn't loading another
    // pop; nor is the stick that swept an impossible, till it's let go.)
    if (this.spent && Math.hypot((this.spent === 'back' ? back : front).x, (this.spent === 'back' ? back : front).y) < CENTRE) this.spent = null;
    if (!this.loaded && !this.heldThroughLanding && !this.spent && !(this.scoop && !this.scoop.done)) {
      if (back.y < -LOAD) this.loaded = { family: 'ollie', stick: 'back', time: 0, depth: 0, rise: 0 };
      else if (front.y > LOAD) this.loaded = { family: 'nollie', stick: 'front', time: 0, depth: 0, rise: 0 };
    }
    if (this.loaded) {
      this.loaded.time += dt;
      const nollie = this.loaded.family === 'nollie';
      const popper = this.loaded.stick === 'front' ? front : back;
      const pull = nollie ? popper.y : -popper.y;
      this.loaded.depth = Math.max(this.loaded.depth, Math.min(1, Math.max(0, (pull - LOAD) / (0.95 - LOAD))));
      this.loaded.rise = pull >= LOAD ? 0 : this.loaded.rise + dt;
      // Ollies load down on the back stick, nollies up on the front stick.
      if (nollie ? popper.y < RELEASE : popper.y > -RELEASE) {
        const stick = this.loaded.stick;
        // The other foot flicks.
        this.flicker = stick === 'back' ? 'front' : 'back';
        events.push({ type: 'pop', family: this.loaded.family, preload: this.loaded.time });
        this.scoop = null;
        // Came up out to the side: that's the scoop, popping straight into a shove-it.
        if (Math.abs(popper.x) > 0.55 && Math.hypot(popper.x, popper.y) > 0.6) {
          const angle = Math.atan2(popper.y, popper.x);
          const dir = popper.x < 0 ? -1 : 1;
          // Sweep so far, counted from where the stick was loaded (straight down, or straight up for nollies).
          const loadedAt = nollie ? -Math.PI / 2 : Math.PI / 2;
          const sweep = Math.abs(Math.atan2(Math.sin(angle + loadedAt), Math.cos(angle + loadedAt)));
          this.scoop = { stick, time: 0, dir, lastAngle: angle, sweep, need: SCOOP_360_FROM_CROUCH, turned: false, done: false };
          this.scoopSpeed = 1 - Math.min(1, Math.max(0, (this.loaded.rise - FLICK_SNAP) / (SCOOP_SLOW - FLICK_SNAP)));
          events.push({ type: 'shove', dir, speed: this.scoopSpeed });
        }
        this.loaded = null;
      }
    }

    // A scoop that started in the pop can carry on round the rim into a 360.
    const scoop = this.scoop;
    if (scoop && !scoop.done) {
      scoop.time += dt;
      const s = scoop.stick === 'back' ? back : front;
      const magnitude = Math.hypot(s.x, s.y);
      if (magnitude > SCOOP_RIM) {
        const angle = Math.atan2(s.y, s.x);
        if (scoop.lastAngle !== null) {
          let d = angle - scoop.lastAngle;
          if (d > Math.PI) d -= Math.PI * 2;
          if (d < -Math.PI) d += Math.PI * 2;
          scoop.sweep += Math.abs(d);
        }
        scoop.lastAngle = angle;
      } else {
        scoop.lastAngle = null;
        // Let go of the stick: the scoop is over.
        if (magnitude < 0.25) scoop.done = true;
      }
      if (!scoop.done && !scoop.turned && scoop.sweep >= scoop.need && scoop.time <= SCOOP_WINDOW) {
        // Kept sweeping round: another half turn makes it a 360.
        events.push({ type: 'shove', dir: scoop.dir, speed: this.scoopSpeed });
        scoop.turned = true;
      }
      if (!scoop.done && scoop.sweep >= WRAP_SWEEP && scoop.time <= WRAP_CIRCLE) {
        // Right round the rim in one fast circle: the foot's scooped it round itself, an impossible
        // (it takes over from the shove-it the sweep started).
        const speed = 1 - Math.min(1, Math.max(0, (scoop.time - WRAP_FAST) / (WRAP_CIRCLE - WRAP_FAST)));
        events.push({ type: 'wrap', dir: scoop.dir, speed });
        scoop.done = true;
        this.spent = scoop.stick;
      }
      if (scoop.time > Math.max(SCOOP_WINDOW, WRAP_CIRCLE)) scoop.done = true;
    }

    // Flicks: a stick that isn't popping or scooping, pushed out to the side from centre.
    for (const which of ['front', 'back'] as const) {
      const s = which === 'front' ? front : back;
      const busy = (this.loaded && this.loaded.stick === which) || (scoop && !scoop.done && scoop.stick === which);
      const magnitude = Math.hypot(s.x, s.y);
      if (magnitude < CENTRE) {
        this.flickCentred[which] = true;
        continue;
      }
      if (busy || !this.flickCentred[which]) continue;
      if (which === this.flicker && Math.abs(s.x) > FLICK && Math.abs(s.x) > Math.abs(s.y)) {
        // Both sticks pushed apart or together is the powerslide (held to land into one, like
        // Skater XL), not a flip. A scoop still turning on the other stick is a hardflip or
        // inward heelflip, though.
        const other = which === 'front' ? back : front;
        const scooping = scoop && !scoop.done && scoop.stick !== which;
        const sliding = !scooping && Math.abs(other.x) > 0.5 && Math.sign(other.x) !== Math.sign(s.x);
        // Only a snap counts as a flick; easing the stick over is steering.
        if (this.outTime[which] <= FLICK_SPEED && !sliding) {
          events.push({ type: 'flip', dir: s.x < 0 ? -1 : 1, speed: snapSpeed(this.outTime[which], FLICK_SPEED) });
        }
        this.flickCentred[which] = false;
      }
    }
    return events;
  }
}
