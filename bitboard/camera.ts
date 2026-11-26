import * as THREE from 'three';
import type { Skater } from './skater/skater';
import { getStance } from './stance';

/**
 * Camera settings, set in the tuning panel: `zoom` scales how far back it sits (lower is
 * closer), `fov` is the field of view in degrees before it widens with speed, and `side` is
 * how far it sits off to the rider's chest side: the right riding regular, the left goofy.
 * Riding fakie your chest is on the other side, so it swaps over too, once you've been rolling
 * that way for SIDE_SWAP_DELAY (a landed 180, not a wobble). Negative puts it on the back side.
 */
export const CAMERA = { zoom: 0.62, fov: 62, side: 1.5 };

/**
 * Small screens see more: a phone on its side sits the camera a little further back, and held
 * upright (a tall, narrow view) further still, with the field of view opened up so about as much
 * of the street shows side to side as on a wide screen (capped before it goes fisheye), and
 * less of the over-the-shoulder offset, which would push the rider off a narrow screen.
 * `short` is the screen's shorter side in CSS pixels.
 */
export function screenFit(aspect: number, short: number, fov: number, phone = true): { distance: number; fov: number; side: number } {
  // Computers keep the camera as tuned, however the window is sized.
  if (!phone) return { distance: 1, fov, side: 1 };
  if (aspect < 1) {
    // Upright: the vertical view that gives the horizontal view a square screen would have.
    const wide = (2 * Math.atan(Math.tan((fov * Math.PI) / 360) / aspect) * 180) / Math.PI;
    return { distance: 1.6, fov: Math.min(PORTRAIT_FOV_MAX, Math.max(fov, wide)), side: 0.4 };
  }
  return { distance: short < 520 ? 1.35 : 1, fov, side: 1 };
}

/** How quickly (1/s) the view follows the rider up and down (across, it's quicker). */
const FOCUS_RISE = 6;
/** Held upright, the view opens up to no more than this (degrees). */
const PORTRAIT_FOV_MAX = 88;
/** Whether this is a touch-first phone, asked once (it doesn't change while playing) rather than every frame. */
let phoneQuery: MediaQueryList | null | undefined;
function isPhone(): boolean {
  if (phoneQuery === undefined) phoneQuery = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)') : null;
  return !!phoneQuery?.matches;
}

/** How far the camera sinks with the rider on the deepest landing (m). */
const LAND_DIP = 0.12;
/**
 * Touching down, the view takes a quick knock that rings out, on top of the dip: how hard on the
 * deepest landing (m/s), and its spring's frequency (Hz) and damping (under 1 bounces once or twice).
 */
const LAND_JOLT = 2;
const JOLT_HZ = 5;
const JOLT_DAMP = 0.32;

/** How far over the camera (or the rider) the ground it keeps clear of can reach (m): any higher is a roof or a deck overhead, passed under. */
const OVERHEAD = 1;
/** How far above the ground under it the camera keeps, at least (m). */
const GROUND_CLEARANCE = 1.2;
/** Seconds rolling the new way round before the camera swaps sides. */
const SIDE_SWAP_DELAY = 0.8;
/** Slower than this, which way you're rolling is too unsure to swap on. */
const SIDE_SWAP_SPEED = 1;
/**
 * The swap is a critically damped spring: it gets going fast and settles without overshoot,
 * in about half a second. It lifts a little as it passes behind the rider, like a camera move.
 */
const SIDE_SPRING = 9;
const SIDE_SWAP_LIFT = 0.3;

/**
 * Long, high airs, where the map asks for it (see ChaseCamera.bigAir): at full stretch how much
 * further back it sits (a share of its distance), how much higher, and how far down past the rider
 * it looks (m); how high over the ground under you it starts, and how much higher it's at full
 * stretch (m); how long into an air before it starts (s), and how quickly it eases out and back in.
 */
const BIG_AIR = { further: 0.6, up: 1.6, down: 2.2, from: 2.2, over: 4, after: 0.2, out: 1.6, in: 2.8 };

/** Whatever the camera follows: the skater, or the rider on foot. */
type Followed = Pick<Skater, 'pos' | 'vel' | 'forward'> & { mode: string; /** The landing squat, 0..1 (see Skater.landing); a walker has none. */ landing?: number };

/**
 * Low chase camera that trails the direction of travel and eases through tricks.
 * It sits a little to the rider's chest side so the board shows beside the legs.
 */
export class ChaseCamera {
  private heading = new THREE.Vector3(1, 0, 0);
  private focus = new THREE.Vector3();
  /** Where the camera sits before its sideways offset, which is sprung separately. */
  private base = new THREE.Vector3();
  private initialised = false;
  /** +1 rolling nose first, -1 fakie, as the camera sits for it; and how long you've been rolling the other way. */
  private riding = 1;
  private otherWay = 0;
  /** The sideways offset shown (right of the heading), and its spring's speed. */
  private side = 0;
  private sideVel = 0;
  /** 1 pulls back and up to look over the level (the menu preview), 0 is the normal chase view. */
  overview = 0;
  /** Whether long, high airs ease the view back and up, looking down onto the landing (the map's say: see World.bigAirCamera). */
  bigAir = false;
  /** How far into that it is (0..1, eased), and how long you've been in the air. */
  private airPull = 0;
  private airTime = 0;
  /** The landing knock shown (m, down negative), its spring's speed, and the landing squat last frame, to catch it starting. */
  private jolt = 0;
  private joltVel = 0;
  private lastLanding = 0;

  constructor(public camera: THREE.PerspectiveCamera) {}

  snap(s: Followed): void {
    this.initialised = false;
    this.steered = 0;
    this.airPull = 0;
    this.airTime = 0;
    this.riding = 1;
    this.otherWay = 0;
    this.update(s, 1);
  }

  /** Swaps sides once you've rolled fakie (or back to forward) for SIDE_SWAP_DELAY. */
  private trackRiding(s: Followed, speed: number, dt: number, onFoot: boolean): void {
    if (onFoot || s.mode !== 'ground' || speed < SIDE_SWAP_SPEED) return;
    const way = Math.sign(s.vel.x * s.forward.x + s.vel.z * s.forward.z);
    this.otherWay = way !== 0 && way !== this.riding ? this.otherWay + dt : 0;
    if (this.otherWay >= SIDE_SWAP_DELAY) {
      this.riding = way;
      this.otherWay = 0;
    }
  }

  /** Springs the sideways offset toward `target`; returns how far through a swap it is (0..1, 0 when settled). */
  private springSide(target: number, dt: number): number {
    if (!this.initialised) {
      this.side = target;
      this.sideVel = 0;
      return 0;
    }
    // Small substeps keep the spring steady through a long frame.
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.sideVel += (-2 * SIDE_SPRING * this.sideVel - SIDE_SPRING * SIDE_SPRING * (this.side - target)) * h;
      this.side += this.sideVel * h;
    }
    const span = Math.abs(2 * CAMERA.side);
    return span > 1e-3 ? THREE.MathUtils.clamp(1 - Math.abs(this.side - target) / span, 0, 1) : 0;
  }

  /**
   * The height of the ground (and anything built on it) at a point, so the camera stays out of
   * hills: the highest surface at or under height `y`, so a deck or bridge overhead (the Atrium's
   * upper floor) is passed under, not climbed onto.
   */
  ground: ((x: number, z: number, y: number) => number) | null = null;
  /** How far the camera's been lifted to clear the ground, eased. */
  private lift = 0;

  /** Seconds left that the camera holds where it was turned to, rather than following travel. */
  private steered = 0;

  /**
   * Swings the camera round the rider by `angle` (radians, positive to the right), as the
   * right stick does flying in no clip mode. For a moment after, it stays where it was turned
   * to instead of easing back round to the way you're going.
   */
  turn(angle: number): void {
    if (angle === 0) return;
    const up = new THREE.Vector3(0, 1, 0);
    this.heading.applyAxisAngle(up, -angle);
    this.base.sub(this.focus).applyAxisAngle(up, -angle).add(this.focus);
    this.steered = 0.6;
  }

  /** On foot the camera sits closer and doesn't swing round when you walk back toward it. */
  update(s: Followed, dt: number, onFoot = false): void {
    const travel = new THREE.Vector3(s.vel.x, 0, s.vel.z);
    const speed = travel.length();
    this.trackRiding(s, speed, dt, onFoot);
    const steered = this.steered > 0;
    this.steered = Math.max(0, this.steered - dt);
    // Follow travel when moving, the board when slow; hold steady in the air, or just turned.
    let want: THREE.Vector3;
    if (s.mode === 'air' || s.mode === 'bail' || steered) want = this.heading.clone();
    else if (onFoot) want = speed > 0.6 && travel.clone().normalize().dot(this.heading) > -0.3 ? travel.normalize() : this.heading.clone();
    else if (speed > 1.2) want = travel.normalize();
    else want = new THREE.Vector3(s.forward.x, 0, s.forward.z).normalize();
    if (want.lengthSq() < 0.5) want = this.heading.clone();

    const k = this.initialised ? 1 - Math.exp(-dt * (s.mode === 'grind' ? 3 : 2.2)) : 1;
    this.heading.lerp(want, k).normalize();

    const target = s.pos.clone().add(new THREE.Vector3(0, 0.85, 0));
    // Up and down it follows more gently than across, so the board knocking over bumps in the snow
    // (or the seams of what's built on it) doesn't shake the view.
    const fy = this.focus.y;
    this.focus.lerp(target, this.initialised ? 1 - Math.exp(-dt * 10) : 1);
    if (this.initialised) {
      // Carried along at the rider's own climb or drop (no lag down a steep face), only the jolts eased out.
      const carried = fy + s.vel.y * dt;
      this.focus.y = carried + (target.y - carried) * (1 - Math.exp(-dt * FOCUS_RISE));
    }

    // High off a mega kicker, the view eases back and up and looks down onto the landing.
    this.airTime = s.mode === 'air' ? this.airTime + dt : 0;
    const above = this.bigAir && this.ground && s.mode === 'air' && this.airTime > BIG_AIR.after ? s.pos.y - this.ground(s.pos.x, s.pos.z, s.pos.y) : 0;
    const pull = THREE.MathUtils.clamp((above - BIG_AIR.from) / BIG_AIR.over, 0, 1);
    this.airPull = this.initialised ? this.airPull + (pull - this.airPull) * Math.min(1, dt * (pull > this.airPull ? BIG_AIR.out : BIG_AIR.in)) : pull;

    const short = typeof window === 'undefined' ? Infinity : Math.min(window.innerWidth, window.innerHeight);
    const phone = isPhone();
    const fit = screenFit(this.camera.aspect, short, CAMERA.fov, phone);
    const distance = (onFoot ? 3.4 + speed * 0.1 : 4.1 + Math.min(speed, 12) * 0.1) * CAMERA.zoom * fit.distance * (1 + this.overview * 1.8) * (1 + this.airPull * BIG_AIR.further);
    const desired = this.focus
      .clone()
      .addScaledVector(this.heading, -distance)
      .add(new THREE.Vector3(0, 1.15 + this.overview * 3 + this.airPull * BIG_AIR.up, 0));
    this.base.lerp(desired, this.initialised ? 1 - Math.exp(-dt * 6) : 1);
    const swap = this.springSide(CAMERA.side * fit.side * (getStance() === 'goofy' ? -1 : 1) * (onFoot ? 1 : this.riding), dt);
    const right = new THREE.Vector3(-this.heading.z, 0, this.heading.x);
    this.camera.position
      .copy(this.base)
      .addScaledVector(right, this.side)
      .setY(this.base.y + Math.sin(swap * Math.PI) * SIDE_SWAP_LIFT);
    // Soaking up a landing, the camera sinks a touch with the rider, so a big drop lands heavy.
    const landing = s.landing ?? 0;
    const dip = landing * LAND_DIP + this.knock(landing, dt);
    this.camera.position.y -= dip;
    // Never dip below the skater's feet level by much (bowls, drops).
    this.camera.position.y = Math.max(this.camera.position.y, s.pos.y + 0.6);
    this.clearGround(dt);
    this.camera.lookAt(this.focus.clone().addScaledVector(this.heading, 2).setY(this.focus.y - dip - this.airPull * BIG_AIR.down));
    // Widen a little with speed so going fast feels fast.
    const fov = fit.fov + Math.min(speed, 12) * 0.7;
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * (this.initialised ? 1 - Math.exp(-dt * 3) : 1);
      this.camera.updateProjectionMatrix();
    }
    this.initialised = true;
  }

  /** Rings the landing knock (see LAND_JOLT): kicked as a landing squat starts, sprung back out. Returns how far it pushes the view down (m). */
  private knock(landing: number, dt: number): number {
    if (!this.initialised) {
      this.jolt = this.joltVel = 0;
    } else if (landing > this.lastLanding) {
      // Kicked as the squat sinks, so over the sink it adds up to the landing's depth.
      this.joltVel -= (landing - this.lastLanding) * LAND_JOLT;
    }
    this.lastLanding = landing;
    const w0 = 2 * Math.PI * JOLT_HZ;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.joltVel += (-w0 * w0 * this.jolt - 2 * JOLT_DAMP * w0 * this.joltVel) * h;
      this.jolt += this.joltVel * h;
    }
    return -this.jolt;
  }

  /**
   * Keeps the camera out of the ground on steep slopes and rollers: clear of the snow under it
   * and halfway back to the rider, so the hill never cuts across the view. It rises quickly and
   * settles back gently, and can never end up inside the ground.
   */
  private clearGround(dt: number): void {
    if (!this.ground) return;
    const c = this.camera.position;
    c.y -= this.lift;
    const mid = c.clone().lerp(this.focus, 0.5);
    // What's under the camera and the rider, and a little over them (a hill rising into the view), never a roof well over their heads.
    const reach = Math.max(c.y, this.focus.y) + OVERHEAD;
    const below = this.ground(c.x, c.z, reach);
    const want = Math.max(0, below + GROUND_CLEARANCE - c.y, this.ground(mid.x, mid.z, reach) + GROUND_CLEARANCE * 0.6 - c.y);
    this.lift = this.initialised ? this.lift + (want - this.lift) * Math.min(1, dt * (want > this.lift ? 7 : 3)) : want;
    c.y = Math.max(c.y + this.lift, below + 0.5);
  }
}
