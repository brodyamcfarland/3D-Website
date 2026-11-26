import * as THREE from 'three';
import { toonColor } from '../render/materials';

/**
 * Smoke puffing out of chimney pots: every so often a stack lets out a little puff of pixel
 * cubes that rise, lean off downwind, swell as they spread and then pop away, like the rider's
 * cigarette smoke. Every cube in the world is one instance of one mesh (one draw), from a fixed
 * pool, and only the stacks near the rider puff at all.
 */

/** A chimney pot letting off smoke: where its mouth is, which way the wind takes it, and when it next puffs. */
export interface SmokeStack {
  pos: THREE.Vector3;
  /** The drift the wind gives it (m/s, across the ground). */
  windX: number;
  windZ: number;
  /** Seconds to its next puff. */
  clock: number;
}

/** How many cubes can be out at once, across every stack. */
const POOL = 256;
/** Only stacks this close to the rider puff (m). */
const NEAR = 55;
/** Seconds between a stack's puffs, and the cubes in one puff. */
const PUFF_EVERY = [0.45, 0.9] as const;
const CUBES = [2, 3] as const;
/** How long a cube lasts (s), how big it starts (m), how fast it rises (m/s). */
const LIFE = [2.4, 3.4] as const;
const SIZE = [0.14, 0.2] as const;
const RISE = [0.45, 0.7] as const;
/** The two greys, a touch blue, that the old chimney smoke was. */
const COLORS = [0x8c8799, 0x77738a];

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const at = new THREE.Vector3();
const scale = new THREE.Vector3();
const tint = new THREE.Color();

const between = ([lo, hi]: readonly [number, number]) => lo + Math.random() * (hi - lo);

export class StackSmoke {
  readonly mesh: THREE.InstancedMesh;
  stacks: SmokeStack[] = [];
  /** Each cube: where it is, how it's drifting, its age and life, and how big it started. */
  private pos = new Float32Array(POOL * 3);
  private vel = new Float32Array(POOL * 3);
  private age = new Float32Array(POOL);
  private life = new Float32Array(POOL);
  private size = new Float32Array(POOL);
  private shade = new Uint8Array(POOL);
  /** How many cubes are out: always the first `live` of the pool. */
  private live = 0;

  constructor() {
    // Plain toon shading in each cube's own grey: not the world's material, which would settle
    // snow on top of the puffs.
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), toonColor(0xffffff), POOL);
    this.mesh.name = 'chimney smoke';
    this.mesh.count = 0;
    // Smoke casts no shadow, and moves about: one mesh for the whole world, never culled.
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < POOL; i++) this.mesh.setColorAt(i, tint.setHex(COLORS[0]));
  }

  /** A chimney pot's mouth at (x, y, z), its smoke blown by `wind` (-1..1: which way, and how hard). */
  add(x: number, y: number, z: number, wind: number): SmokeStack {
    const stack: SmokeStack = { pos: new THREE.Vector3(x, y, z), windX: 0.12 + Math.abs(wind) * 0.1, windZ: wind * 0.2, clock: Math.random() * PUFF_EVERY[1] };
    this.stacks.push(stack);
    return stack;
  }

  /** Takes streamed-out stacks away (their smoke already out finishes drifting). */
  remove(gone: SmokeStack[]): void {
    if (!gone.length) return;
    const set = new Set(gone);
    this.stacks = this.stacks.filter((s) => !set.has(s));
  }

  update(dt: number, riderPos: THREE.Vector3): void {
    for (const s of this.stacks) {
      const dx = s.pos.x - riderPos.x;
      const dz = s.pos.z - riderPos.z;
      if (dx * dx + dz * dz > NEAR * NEAR) continue;
      s.clock -= dt;
      if (s.clock > 0) continue;
      s.clock += between(PUFF_EVERY);
      for (let n = Math.round(between(CUBES)); n > 0 && this.live < POOL; n--) this.release(s);
    }
    this.step(dt);
  }

  /** Lets one cube out of a stack's mouth. */
  private release(s: SmokeStack): void {
    const i = this.live++;
    const j = i * 3;
    this.pos[j] = s.pos.x + (Math.random() - 0.5) * 0.08;
    this.pos[j + 1] = s.pos.y;
    this.pos[j + 2] = s.pos.z + (Math.random() - 0.5) * 0.08;
    this.vel[j] = s.windX + (Math.random() - 0.5) * 0.08;
    this.vel[j + 1] = between(RISE);
    this.vel[j + 2] = s.windZ + (Math.random() - 0.5) * 0.08;
    this.age[i] = 0;
    this.life[i] = between(LIFE);
    this.size[i] = between(SIZE);
    this.shade[i] = Math.random() < 0.5 ? 0 : 1;
  }

  /** The cubes rise and drift, swell, and pop away; the ones gone are swapped out of the live run. */
  private step(dt: number): void {
    const slow = Math.exp(-0.35 * dt);
    let i = 0;
    while (i < this.live) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        this.swap(i, --this.live);
        continue;
      }
      const j = i * 3;
      // Slowing as it rises, the wind keeps it leaning off the way it's blowing.
      this.vel[j + 1] *= slow;
      for (let k = 0; k < 3; k++) this.pos[j + k] += this.vel[j + k] * dt;
      const t = this.age[i] / this.life[i];
      // Swells as it spreads, then shrinks to nothing: pixel smoke doesn't fade, it pops away.
      const size = this.size[i] * (1 + t * 1.6) * Math.min(1, (1 - t) * 4);
      m4.compose(at.set(this.pos[j], this.pos[j + 1], this.pos[j + 2]), q, scale.setScalar(Math.max(0.001, size)));
      this.mesh.setMatrixAt(i, m4);
      this.mesh.setColorAt(i, tint.setHex(COLORS[this.shade[i]]));
      i++;
    }
    this.mesh.count = this.live;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Moves cube `from` into slot `to`. */
  private swap(to: number, from: number): void {
    if (to === from) return;
    for (let k = 0; k < 3; k++) {
      this.pos[to * 3 + k] = this.pos[from * 3 + k];
      this.vel[to * 3 + k] = this.vel[from * 3 + k];
    }
    this.age[to] = this.age[from];
    this.life[to] = this.life[from];
    this.size[to] = this.size[from];
    this.shade[to] = this.shade[from];
  }
}
