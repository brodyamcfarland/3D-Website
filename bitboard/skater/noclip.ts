import * as THREE from 'three';
import type { World } from '../world/world';

/**
 * No clip mode: off the board, floating, to get round a level fast, look at things and get
 * back to a spot. You fly through anything (walls, buildings, a jump), steering relative to
 * the camera like walking, rising and sinking on their own buttons, quicker holding boost.
 * You never go under the ground, so there's always somewhere to drop back onto a board.
 */

/** Cruising and boosted speed (m/s), and how quickly you get to it or slow down when you let go. */
export const FLY_SPEED = 20;
export const BOOST_SPEED = 45;
const ACCEL = 5;
const DECEL = 4;
/** Share of the flying speed you rise or sink at. */
const RISE = 0.7;
/** How high over the ground you float up to when you get off, and the least you stay above it. */
export const FLOAT_UP = 1.2;
const CLEARANCE = 0.25;
/** How quickly the body turns to face the way you're flying (rad/s-ish). */
const TURN = 6;
/** How fast the right stick, pushed all the way, turns you and the camera round (rad/s). */
export const LOOK_SPEED = 2.6;

export class NoClip {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  /** The way the body faces. */
  forward = new THREE.Vector3(1, 0, 0);
  /** For the chase camera, which follows travel as it does on foot. */
  readonly mode = 'ground';
  /** Seconds since you got off, for the float-up and the bob. */
  time = 0;
  /** The ground under you when you got off, for the float-up. */
  private start = 0;

  constructor(private world: World) {}

  get speed(): number {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  /** Gets off here: carries on a little of the way you were going, and floats up off the ground. */
  place(pos: THREE.Vector3, vel: THREE.Vector3, facing: THREE.Vector3): void {
    this.pos.copy(pos);
    this.vel.set(vel.x * 0.4, 0, vel.z * 0.4);
    this.forward.set(facing.x, 0, facing.z).normalize();
    this.time = 0;
    this.start = pos.y;
  }

  /**
   * `move` is where to fly across the ground (x, z), its length how hard the stick's pushed;
   * `rise` -1 sinks .. 1 rises; `boost` flies faster.
   */
  step(move: THREE.Vector2, rise: number, boost: boolean, dt: number): void {
    this.time += dt;
    const top = boost ? BOOST_SPEED : FLY_SPEED;
    const amount = Math.min(1, move.length());
    const want = new THREE.Vector3(move.x, 0, move.y);
    if (amount > 0.01) want.normalize().multiplyScalar(top * amount);
    want.y = THREE.MathUtils.clamp(rise, -1, 1) * top * RISE;
    // Getting off: up off the ground first, easing to a stop at the float height.
    const floating = this.time < 0.8 && Math.abs(rise) < 0.05;
    if (floating) want.y = Math.max(want.y, (this.start + FLOAT_UP - this.pos.y) * 4);
    const pushing = amount > 0.01 || Math.abs(rise) > 0.05 || floating;
    this.vel.lerp(want, 1 - Math.exp(-(pushing ? ACCEL : DECEL) * dt));
    this.pos.addScaledVector(this.vel, dt);
    // Through anything, but never under the ground.
    const floor = this.world.terrain.height(this.pos.x, this.pos.z) + CLEARANCE;
    if (this.pos.y < floor) {
      this.pos.y = floor;
      if (this.vel.y < 0) this.vel.y = 0;
    }
    // Face the way you're flying.
    if (this.speed > 0.8) {
      const target = new THREE.Vector3(this.vel.x, 0, this.vel.z).normalize();
      this.forward.lerp(target, 1 - Math.exp(-TURN * dt)).normalize();
    }
  }

  /** Turns the body by `angle` (radians, positive to the right), as the right stick does hovering. */
  turn(angle: number): void {
    this.forward.applyAxisAngle(new THREE.Vector3(0, 1, 0), -angle);
  }

  /** Where you'd land getting back on: the top of whatever's under you (a roof, a ledge, the ground). */
  groundBelow(): THREE.Vector3 {
    const g = this.world.groundAt(this.pos.x, this.pos.z, this.pos.y);
    return new THREE.Vector3(this.pos.x, g.height, this.pos.z);
  }
}
