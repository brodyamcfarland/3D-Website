import * as THREE from 'three';
import { TUNING } from './skater';

/**
 * Loose clothing that moves on its own: the drawstrings, the bunched-up hood, the hoodie's
 * hem and the pant hems swing on a pivot, and the baggy sleeves and legs billow.
 *
 * Every piece feels the same three things, all measured where it hangs:
 * - gravity, so strings hang straight down whichever way the rider leans or flips;
 * - the rider's own moves (inertia), so landings slam things down, pops leave them behind,
 *   spins fling them out, and in free fall they float;
 * - the air going by, pushing them back at speed, with a flutter that grows with it.
 */

/** The game's own gravity (into `out`), so in free fall the clothes float as they would. */
const worldGravity = (out: THREE.Vector3) => out.set(0, -TUNING.gravity, 0);
/** Anything moved further than this in a frame was teleported (a respawn): start over. */
const TELEPORT = 1.5;
/** Biggest acceleration felt (m/s²), so a hard slam swings things without flinging them off. */
const MAX_ACCEL = 45;
const STEP = 1 / 120;
const X_AXIS = new THREE.Vector3(1, 0, 0);

// Scratch space, reused every step so the clothes make no garbage (stepping is never re-entered).
const vA = new THREE.Vector3();
const vB = new THREE.Vector3();
const at = new THREE.Vector3();
const gravity = new THREE.Vector3();
const air = new THREE.Vector3();
const accel = new THREE.Vector3();
const gust = new THREE.Vector3();
const axis = new THREE.Vector3();
const lever = new THREE.Vector3();
const torque = new THREE.Vector3();
const out = new THREE.Vector3();
const end = new THREE.Vector3();
const q = new THREE.Quaternion();

/** `rot` (a rotation vector) as a turn into `q`. */
function rotationOf(rot: THREE.Vector3, into: THREE.Quaternion): THREE.Quaternion {
  const angle = rot.length();
  return into.setFromAxisAngle(angle > 1e-6 ? axis.copy(rot).divideScalar(angle) : X_AXIS, angle);
}

/** Follows a point in the world: its velocity, and its acceleration smoothed over a few frames. */
class Motion {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  accel = new THREE.Vector3();
  private fresh = true;

  reset(): void {
    this.fresh = true;
  }

  /** Returns false on the first frame or after a teleport, when there's nothing to go on yet. */
  track(at: THREE.Vector3, dt: number): boolean {
    if (this.fresh || dt <= 0 || at.distanceTo(this.pos) > TELEPORT) {
      this.pos.copy(at);
      this.vel.set(0, 0, 0);
      this.accel.set(0, 0, 0);
      this.fresh = false;
      return false;
    }
    const vel = vA.copy(at).sub(this.pos).divideScalar(dt);
    const accel = vB.copy(vel).sub(this.vel).divideScalar(dt);
    if (accel.length() > MAX_ACCEL) accel.setLength(MAX_ACCEL);
    // Smoothed over about a tenth of a second: an uneven frame or a snap of the pose would
    // otherwise jerk everything hanging off it.
    this.accel.lerp(accel, 1 - Math.exp(-dt * 12));
    this.vel.copy(vel);
    this.pos.copy(at);
    return true;
  }
}

export interface SwingSpec {
  /** From the pivot to the loose end at rest, in the pivot's parent space (m). */
  lever: THREE.Vector3;
  /** How stiffly it holds its shape (rad/s) and how quickly a swing dies away (damping ratio). */
  stiffness: number;
  damping: number;
  /** Share of gravity it hangs by: 1 for a string, 0 for fabric that holds its shape. */
  weight: number;
  /** How much the forces move it, against its stiffness: 1 swings freely. */
  give: number;
  /** Push from the air going by, per (m/s)². */
  drag: number;
  /** Flutter in the wind, as a share of the air's push. */
  flutter: number;
  /** Furthest it swings from rest (rad). */
  limit: number;
  /**
   * Which way it may swing front to back (about the parent's X), if only one way: +1 only
   * backward (-Z: a cape, off the back), -1 only forward (+Z: a scarf's ends, off the chest), so
   * it flows off the body and never into it. Either way when left out.
   */
  side?: 1 | -1;
}

/** One swinging piece: its pivot turns by a small rotation (a rotation vector) off its rest pose. */
export class Swing {
  private rest: THREE.Quaternion;
  private rot = new THREE.Vector3();
  private spin = new THREE.Vector3();
  private motion = new Motion();
  private phase: number;
  private inverse = new THREE.Matrix3();

  constructor(
    public pivot: THREE.Object3D,
    private spec: SwingSpec,
    phase: number,
  ) {
    this.rest = pivot.quaternion.clone();
    this.phase = phase;
  }

  /** How fast it's swinging (rad/s). */
  get speed(): number {
    return this.spin.length();
  }

  reset(): void {
    this.rot.set(0, 0, 0);
    this.spin.set(0, 0, 0);
    this.motion.reset();
    this.pivot.quaternion.copy(this.rest);
  }

  /** The parent's world matrix must be current (update the rig's world matrices first). */
  step(dt: number, time: number): void {
    const parent = this.pivot.parent;
    if (!parent) return;
    this.pivot.getWorldPosition(at);
    if (!this.motion.track(at, dt)) return;
    const s = this.spec;
    const m = this.motion;
    // Into the parent's frame (which carries any mirroring for a goofy rider).
    this.inverse.setFromMatrix4(parent.matrixWorld).invert();
    worldGravity(gravity).applyMatrix3(this.inverse);
    air.copy(m.vel).applyMatrix3(this.inverse).negate();
    const airSpeed = air.length();
    // The gravity it hangs by, less the rider's own acceleration (so in free fall it floats).
    const force = gravity.multiplyScalar(s.weight).sub(accel.copy(m.accel).applyMatrix3(this.inverse));
    force.addScaledVector(air, s.drag * airSpeed);
    if (s.flutter > 0 && airSpeed > 0.5) {
      const p = this.phase;
      // Slow gusts: anything faster flickers the big pixels rather than reading as cloth.
      gust.set(Math.sin(time * 5 + p), Math.sin(time * 7 + p * 2), Math.sin(time * 6 + p * 3));
      force.addScaledVector(gust, s.flutter * s.drag * airSpeed * airSpeed);
    }
    // Stepped in small pieces so a long frame stays steady.
    const steps = Math.max(1, Math.ceil(dt / STEP));
    const h = dt / steps;
    const length2 = s.lever.lengthSq();
    for (let i = 0; i < steps; i++) {
      lever.copy(s.lever).applyQuaternion(rotationOf(this.rot, q));
      // The pull on the loose end turns it about the pivot, like a pendulum.
      torque.crossVectors(lever, force).divideScalar(length2).multiplyScalar(s.give);
      const k = s.stiffness;
      // Damped by how fast it actually swings: its own stiffness plus the pull it hangs by.
      const swingRate = Math.sqrt(k * k + (s.give * force.length()) / Math.sqrt(length2));
      torque.addScaledVector(this.rot, -k * k).addScaledVector(this.spin, -2 * s.damping * swingRate);
      this.spin.addScaledVector(torque, h);
      this.rot.addScaledVector(this.spin, h);
      const over = this.rot.length();
      if (over > s.limit) {
        // Held at the limit: take out the part of the swing still going further.
        out.copy(this.rot).divideScalar(over);
        this.rot.copy(out).multiplyScalar(s.limit);
        const going = this.spin.dot(out);
        if (going > 0) this.spin.addScaledVector(out, -going);
      }
      // Held off the body: no twisting round (a twist swept sideways sweeps the end in), and
      // the loose end can't swing past hanging straight toward it.
      if (s.side) {
        this.rot.y = 0;
        this.spin.y = 0;
        const turned = this.rot.length();
        end.copy(s.lever).applyAxisAngle(turned > 1e-6 ? axis.copy(this.rot).divideScalar(turned) : X_AXIS, turned);
        if (end.z * s.side > 0) {
          // Swung in: back out to hanging straight (a turn about X moves the end -length per radian in Z).
          this.rot.x += end.z / s.lever.length();
          if (this.spin.x * s.side < 0) this.spin.x = 0;
        }
      }
    }
    this.pivot.quaternion.copy(rotationOf(this.rot, q)).multiply(this.rest);
  }
}

/**
 * How much the baggy sleeves and legs puff out, as a springy amount (about 0..0.2): more
 * with speed and in the air, kicked by a landing so the fabric balloons and settles.
 */
export class Billow {
  amount = 0;
  private vel = 0;
  private motion = new Motion();

  reset(): void {
    this.amount = 0;
    this.vel = 0;
    this.motion.reset();
  }

  /** `at` is where the body is in the world; `airborne` 0..1. Returns the flutter to add on top. */
  step(at: THREE.Vector3, airborne: number, dt: number, time: number): number {
    const falling = this.motion.vel.y;
    if (!this.motion.track(at, dt)) return 0;
    const speed = this.motion.vel.length();
    const target = Math.min(1, speed / 14) * 0.08 + airborne * 0.05;
    // A landing, the fall stopped dead, balloons it out.
    const stopped = this.motion.vel.y - falling;
    if (stopped > 1.5) this.vel += Math.min(stopped, 10) * 0.35;
    const k = 14;
    this.vel += (k * k * (target - this.amount) - 2 * 0.35 * k * this.vel) * dt;
    this.amount = THREE.MathUtils.clamp(this.amount + this.vel * dt, -0.05, 0.22);
    // Fabric shivering in the wind at speed.
    const wind = Math.min(1, speed / 12);
    return wind * wind * 0.015 * Math.sin(time * 9) * Math.sin(time * 2.3);
  }
}
