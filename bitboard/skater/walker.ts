import * as THREE from 'three';
import { STEP_UP, type World } from '../world/world';
import { TUNING } from './skater';

/**
 * On foot, board in hand. Walks and runs anywhere the ground allows, climbs steps and
 * curbs up to knee height, drops off anything, and brings you back to the last solid
 * ground after walking off a roof or into the sea.
 */

/** Top walking and sprinting speeds (m/s). Sprinting is the default on foot. */
export const WALK_SPEED = 1.7;
export const RUN_SPEED = 6.5;
/** Running at least this fast when you get back on keeps the speed: a running start. */
export const RUN_ON_SPEED = 2.4;
/** Tallest step you walk straight up (stairs, curbs, low ledges). */
const STEP = 0.45;
/** Furthest drop you walk down without leaving the ground (stairs down, a curb). */
const STEP_DOWN = 0.5;
const RADIUS = 0.3;
/** How quickly you get up to speed, and slow down when you let go (m/s²). */
const ACCEL = 9;
const DECEL = 7;
/** How quickly the body turns to face the way you're going (rad/s-ish). */
const TURN = 9;
/** Stride length per full cycle (both feet) walking and running, for the animation. */
const STRIDE_WALK = 1.25;
const STRIDE_RUN = 2.3;

const tmp = new THREE.Vector3();

export class Walker {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  /** The way the body faces. */
  forward = new THREE.Vector3(1, 0, 0);
  mode: 'ground' | 'air' = 'ground';
  /** Walk cycle, radians: one full turn is a step with each foot. */
  phase = 0;
  private safe = new THREE.Vector3();
  private safeTimer = 0;

  constructor(private world: World) {}

  get speed(): number {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  /** 0 walking pace or slower, 1 flat-out run. */
  get running(): number {
    return THREE.MathUtils.clamp((this.speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED), 0, 1);
  }

  /** Steps off the board here, carrying on at up to a running pace in the same direction. */
  place(pos: THREE.Vector3, vel: THREE.Vector3, facing: THREE.Vector3): void {
    this.pos.copy(pos);
    this.vel.set(vel.x, 0, vel.z);
    if (this.speed > RUN_SPEED) this.vel.multiplyScalar(RUN_SPEED / this.speed);
    this.forward.set(facing.x, 0, facing.z).normalize();
    if (this.speed > 0.5) this.forward.copy(this.vel).normalize();
    this.mode = 'ground';
    this.safe.copy(pos);
    this.safeTimer = 0;
  }

  /**
   * `move` is the wanted direction on the ground (x, z), length 0..1 for how hard the
   * stick is pushed; `run` picks running pace.
   */
  step(move: THREE.Vector2, run: boolean, dt: number): void {
    const amount = Math.min(1, move.length());
    const top = amount * (run ? RUN_SPEED : WALK_SPEED);
    const want = tmp.set(move.x, 0, move.y);
    if (amount > 0.01) want.normalize().multiplyScalar(top);
    const control = this.mode === 'ground' ? 1 : 0.15;
    // Speed up toward the stick, slow down when it's let go.
    const dvx = want.x - this.vel.x;
    const dvz = want.z - this.vel.z;
    const dv = Math.hypot(dvx, dvz);
    const rate = (amount > 0.01 ? ACCEL : DECEL) * control * dt;
    if (dv > 0) {
      const k = Math.min(1, rate / dv);
      this.vel.x += dvx * k;
      this.vel.z += dvz * k;
    }
    // Face the way you're heading.
    if (amount > 0.05) {
      const target = new THREE.Vector3(move.x, 0, move.y).normalize();
      this.forward.lerp(target, 1 - Math.exp(-TURN * dt)).normalize();
    }
    this.phase += (this.speed / THREE.MathUtils.lerp(STRIDE_WALK, STRIDE_RUN, this.running)) * Math.PI * 2 * dt;

    this.move(dt);
  }

  private move(dt: number): void {
    // Walls: raised by the difference between a walker's step and a board's, so stairs and curbs aren't walls.
    const lift = STEP - STEP_UP;
    const from = this.pos.clone().setY(this.pos.y + lift);
    const to = from.clone().addScaledVector(this.vel, dt);
    to.y = from.y;
    if (this.world.collide(from, to, RADIUS)) {
      // Slide along the wall: keep only the movement we actually made.
      this.vel.x = (to.x - this.pos.x) / dt;
      this.vel.z = (to.z - this.pos.z) / dt;
    }
    this.pos.x = to.x;
    this.pos.z = to.z;
    const g = this.world.groundAt(this.pos.x, this.pos.z, this.pos.y + STEP - STEP_UP);
    if (this.mode === 'ground') {
      if (g.height >= this.pos.y - STEP_DOWN) {
        this.pos.y = g.height;
        this.vel.y = 0;
        this.onGround(g.surface, dt);
        return;
      }
      // Walked off an edge.
      this.mode = 'air';
      this.vel.y = 0;
    }
    this.vel.y -= TUNING.gravity * dt;
    this.pos.y += this.vel.y * dt;
    if (this.pos.y <= g.height) {
      this.pos.y = g.height;
      this.vel.y = 0;
      this.mode = 'ground';
      this.onGround(g.surface, dt);
    }
  }

  /** Remembers solid footing, and puts you back on it after stepping into the sea or off a roof. */
  private onGround(surface: string, dt: number): void {
    if (surface === 'water' || surface === 'fall') {
      this.pos.copy(this.safe);
      this.vel.set(0, 0, 0);
      return;
    }
    this.safeTimer += dt;
    if (this.safeTimer > 0.4) {
      this.safeTimer = 0;
      this.safe.copy(this.pos);
    }
  }
}
