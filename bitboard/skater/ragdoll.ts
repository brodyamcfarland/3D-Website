import * as THREE from 'three';
import type { Solid } from '../world/solids';

/**
 * The rider gone limp in a bail (the locker's RAGDOLL, the stock BAIL): fifteen joints, each a
 * point with a little round size, held together by bones of fixed length and pulled down by
 * gravity, so the body is thrown off the board, hits the ground, tumbles and lies there in a heap.
 * Position-based: each step moves the points, then pulls them back to their bones a few times over
 * (see step). The torso is one stiff piece (pelvis, neck, shoulders and hip joints all braced to
 * each other), the head hangs off it a little loosely, and the arms and legs swing at the elbows,
 * knees, shoulders and hips, the knees only ever bending forward. FROZEN is the same with every
 * point braced to every other (`rigid`): one stiff statue that slides and tips over.
 *
 * It's all in the world: the model reads the points back into its own pose (see SkaterModel).
 */

/** Which point is which. */
export const JOINT = {
  pelvis: 0,
  neck: 1,
  head: 2,
  frontShoulder: 3,
  backShoulder: 4,
  frontHip: 5,
  backHip: 6,
  frontElbow: 7,
  frontHand: 8,
  backElbow: 9,
  backHand: 10,
  frontKnee: 11,
  frontFoot: 12,
  backKnee: 13,
  backFoot: 14,
} as const;
export const JOINTS = 15;

/** How round each point is (m): it rests on the ground this far up. */
const RADIUS = [0.14, 0.1, 0.13, 0.1, 0.1, 0.1, 0.1, 0.06, 0.05, 0.06, 0.05, 0.07, 0.06, 0.07, 0.06];
/** The points of the stiff torso. */
const TORSO = [JOINT.pelvis, JOINT.neck, JOINT.frontShoulder, JOINT.backShoulder, JOINT.frontHip, JOINT.backHip];

const GRAVITY = 14;
/** Steps a second (more on a slow frame), and times over each step the bones are pulled straight. */
const RATE = 120;
const ITERATIONS = 6;
/** On the ground: how much of a fall bounces back, and how fast sliding dies away (a second). Ice slides on. */
const BOUNCE = 0.15;
const FRICTION = 9;
const ICE_FRICTION = 1.2;
/** In the air, how fast the motion dies away (a second): a touch, so it settles. */
const AIR_DRAG = 0.3;
/** How quickly the body is drawn back over where the bail's sliding (horizontally, a second), so the respawn's where it lies. */
const ANCHOR = 3;
/** A wall's top this far over a point and it's pushed out of the side; under it, the point just rests on top. */
const STEP_UP = 0.3;

/** What the ragdoll needs of the world: the ground, and the sides of things to keep out of. */
export interface RagdollWorld {
  heightAt(x: number, z: number, y: number): number;
  solidsNear?(x: number, z: number): readonly Solid[];
}

interface Link {
  a: number;
  b: number;
  rest: number;
  /** How much of the error each pull takes out: 1 a bone, less a loose one. */
  stiff: number;
  /** Only ever pushed apart to this, never pulled together (joints that mustn't fold through). */
  min?: boolean;
}

const tmp = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const across = new THREE.Vector3();
const upward = new THREE.Vector3();
const forward = new THREE.Vector3();

export class Ragdoll {
  readonly pos: THREE.Vector3[] = Array.from({ length: JOINTS }, () => new THREE.Vector3());
  private prev: THREE.Vector3[] = Array.from({ length: JOINTS }, () => new THREE.Vector3());
  private vel: THREE.Vector3[] = Array.from({ length: JOINTS }, () => new THREE.Vector3());
  private floor = new Float32Array(JOINTS);
  private grounded = new Uint8Array(JOINTS);
  private links: Link[] = [];
  private world: RagdollWorld | null = null;
  private rigid = false;
  /** The rig is drawn mirrored (goofy): the chest faces the other way round from the joints' cross product. */
  private mirrored = false;
  private left = 0;
  active = false;
  /** Seconds since it went limp. */
  time = 0;

  /**
   * Goes limp from `joints` (world, in JOINT order: the pose the rider was in), every point moving
   * at `vel` plus spinning at `spin` (rad/s about each world axis) round the middle. Bones keep the
   * lengths they start at.
   */
  start(joints: readonly THREE.Vector3[], vel: THREE.Vector3, spin: THREE.Vector3, world: RagdollWorld, opts: { rigid?: boolean; mirrored?: boolean } = {}): void {
    this.world = world;
    this.rigid = !!opts.rigid;
    this.mirrored = !!opts.mirrored;
    this.active = true;
    this.time = 0;
    this.left = 0;
    const middle = tmpB.set(0, 0, 0);
    joints.forEach((p, i) => {
      this.pos[i].copy(p);
      this.prev[i].copy(p);
      middle.add(p);
    });
    middle.divideScalar(JOINTS);
    // Thrown: everything at the bail's speed, turning round the middle; the feet held back by the
    // board, the head carried on, so it pitches over the way it was going (limp, not frozen).
    const p = this.pos;
    for (let i = 0; i < JOINTS; i++) {
      const v = this.vel[i].copy(vel);
      if (!this.rigid) {
        const lead = i === JOINT.head || i === JOINT.neck || i === JOINT.frontShoulder || i === JOINT.backShoulder ? 1.12 : i >= JOINT.frontKnee ? 0.75 : 1;
        v.x *= lead;
        v.z *= lead;
      }
      v.add(tmp.subVectors(p[i], middle).cross(spin).negate());
    }
    this.links = [];
    const link = (a: number, b: number, stiff = 1, min = false, scale = 1) => this.links.push({ a, b, rest: p[a].distanceTo(p[b]) * scale, stiff, min });
    if (this.rigid) {
      for (let a = 0; a < JOINTS; a++) for (let b = a + 1; b < JOINTS; b++) link(a, b);
      return;
    }
    for (let i = 0; i < TORSO.length; i++) for (let k = i + 1; k < TORSO.length; k++) link(TORSO[i], TORSO[k]);
    // The head on its neck, nodding a little.
    link(JOINT.neck, JOINT.head);
    link(JOINT.head, JOINT.frontShoulder, 0.35);
    link(JOINT.head, JOINT.backShoulder, 0.35);
    link(JOINT.head, JOINT.pelvis, 0.35);
    // Arms and legs: bones.
    link(JOINT.frontShoulder, JOINT.frontElbow);
    link(JOINT.frontElbow, JOINT.frontHand);
    link(JOINT.backShoulder, JOINT.backElbow);
    link(JOINT.backElbow, JOINT.backHand);
    link(JOINT.frontHip, JOINT.frontKnee);
    link(JOINT.frontKnee, JOINT.frontFoot);
    link(JOINT.backHip, JOINT.backKnee);
    link(JOINT.backKnee, JOINT.backFoot);
    // Joints that don't fold right through: a hand never back in its shoulder, a foot never up at
    // its hip, nor a leg swung up over the head.
    const arm = (s: number, e: number, h: number) => this.links.push({ a: s, b: h, rest: (p[s].distanceTo(p[e]) + p[e].distanceTo(p[h])) * 0.3, stiff: 1, min: true });
    arm(JOINT.frontShoulder, JOINT.frontElbow, JOINT.frontHand);
    arm(JOINT.backShoulder, JOINT.backElbow, JOINT.backHand);
    for (const [hip, knee, foot] of [
      [JOINT.frontHip, JOINT.frontKnee, JOINT.frontFoot],
      [JOINT.backHip, JOINT.backKnee, JOINT.backFoot],
    ]) {
      const leg = p[hip].distanceTo(p[knee]) + p[knee].distanceTo(p[foot]);
      this.links.push({ a: hip, b: foot, rest: leg * 0.4, stiff: 1, min: true });
      this.links.push({ a: JOINT.neck, b: foot, rest: leg * 1.2, stiff: 0.5, min: true });
      this.links.push({ a: JOINT.neck, b: knee, rest: leg * 0.85, stiff: 0.5, min: true });
    }
  }

  stop(): void {
    this.active = false;
    this.world = null;
  }

  /** The middle of the body (the average of its points). */
  middle(into: THREE.Vector3): THREE.Vector3 {
    into.set(0, 0, 0);
    for (const p of this.pos) into.add(p);
    return into.divideScalar(JOINTS);
  }

  /** How fast the body's going (the average of its points). */
  velocity(into: THREE.Vector3): THREE.Vector3 {
    into.set(0, 0, 0);
    for (const v of this.vel) into.add(v);
    return into.divideScalar(JOINTS);
  }

  /** `dt` seconds on, drawn over `anchor` (where the bail's sliding) when given. */
  step(dt: number, anchor?: THREE.Vector3): void {
    if (!this.active || !this.world || dt <= 0) return;
    this.time += dt;
    // In even steps no longer than 1/RATE (the leftover carried on), so a slow frame doesn't fling it.
    this.left += Math.min(dt, 0.1);
    const steps = Math.floor(this.left * RATE);
    if (steps === 0) return;
    const h = 1 / RATE;
    this.left -= steps * h;
    for (let s = 0; s < steps; s++) this.substep(h);
    if (anchor) {
      const m = this.middle(tmp);
      const pull = 1 - Math.exp(-ANCHOR * steps * h);
      const dx = (anchor.x - m.x) * pull;
      const dz = (anchor.z - m.z) * pull;
      for (const p of this.pos) {
        p.x += dx;
        p.z += dz;
      }
    }
  }

  private substep(h: number): void {
    const world = this.world!;
    const drag = Math.exp(-AIR_DRAG * h);
    for (let i = 0; i < JOINTS; i++) {
      const p = this.pos[i];
      const v = this.vel[i];
      v.y -= GRAVITY * h;
      v.multiplyScalar(drag);
      this.prev[i].copy(p);
      p.addScaledVector(v, h);
      // The ground under it, looked up once a step (the pulls only move it a little).
      this.floor[i] = world.heightAt(p.x, p.z, this.prev[i].y + 0.3) + RADIUS[i] * (this.rigid ? 1.4 : 1);
      this.grounded[i] = 0;
    }
    for (let k = 0; k < ITERATIONS; k++) {
      for (const l of this.links) this.pull(l);
      if (!this.rigid) this.kneesForward();
      for (let i = 0; i < JOINTS; i++) {
        const p = this.pos[i];
        if (p.y < this.floor[i]) {
          p.y = this.floor[i];
          this.grounded[i] = 1;
        }
      }
    }
    if (world.solidsNear) for (let i = 0; i < JOINTS; i++) this.keepOut(i, world.solidsNear(this.pos[i].x, this.pos[i].z));
    // What moving it took is its speed now; on the ground it bounces a little and drags.
    const friction = Math.exp(-(this.rigid ? ICE_FRICTION : FRICTION) * h);
    for (let i = 0; i < JOINTS; i++) {
      const v = this.vel[i].subVectors(this.pos[i], this.prev[i]).divideScalar(h);
      if (this.grounded[i]) {
        if (v.y < 0) v.y *= -BOUNCE;
        v.x *= friction;
        v.z *= friction;
      }
    }
  }

  /** Pulls a link's two ends toward its length (each half, `stiff` of the way). */
  private pull(l: Link): void {
    const a = this.pos[l.a];
    const b = this.pos[l.b];
    const d = tmp.subVectors(b, a);
    const len = d.length();
    if (len < 1e-6) return;
    if (l.min && len >= l.rest) return;
    d.multiplyScalar(((len - l.rest) / len) * 0.5 * l.stiff);
    a.add(d);
    b.sub(d);
  }

  /** Knees bend toward the chest (the way the rider faces), never back the wrong way. */
  private kneesForward(): void {
    const p = this.pos;
    across.subVectors(p[JOINT.frontShoulder], p[JOINT.backShoulder]).add(tmp.subVectors(p[JOINT.frontHip], p[JOINT.backHip]));
    upward.subVectors(p[JOINT.neck], p[JOINT.pelvis]);
    forward.crossVectors(across, upward).normalize();
    if (this.mirrored) forward.negate();
    for (const [hip, knee, foot] of [
      [JOINT.frontHip, JOINT.frontKnee, JOINT.frontFoot],
      [JOINT.backHip, JOINT.backKnee, JOINT.backFoot],
    ]) {
      const ahead = tmp.addVectors(p[hip], p[foot]).multiplyScalar(0.5).subVectors(p[knee], tmp).dot(forward);
      if (ahead >= 0.03) continue;
      const push = (0.03 - ahead) * 0.5;
      p[knee].addScaledVector(forward, push);
      p[hip].addScaledVector(forward, -push * 0.25);
      p[foot].addScaledVector(forward, -push * 0.25);
    }
  }

  /** Out of the side of anything tall it's gone into (a wall, a ledge's face), sideways. */
  private keepOut(i: number, solids: readonly Solid[]): void {
    const p = this.pos[i];
    const r = RADIUS[i];
    for (const solid of solids) {
      if (solid.base > p.y + r || !solid.contains(p.x, p.z, r)) continue;
      if (solid.topAt(p.x, p.z) <= p.y + STEP_UP) continue;
      const out = solid.pushOut(p.x, p.z, r);
      p.x = out.x;
      p.z = out.z;
    }
  }
}
