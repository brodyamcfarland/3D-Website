import * as THREE from 'three';
import { toonColor } from '../render/materials';
import type { World } from '../world/world';

/**
 * Bails: the rider bursts into a cloud of little cubes in their own colours. The cubes fly
 * out with the rider's momentum, bounce and skid along the ground, then pop away to nothing.
 * Anything tagged `userData.dropsWhole` (the cigarette) doesn't break: it falls off in one
 * piece, tumbles, and ends up lying on the ground, still lit.
 *
 * PVE's monsters die the same way (see pve/enemies.ts): their bursts add to what's flying (`add`),
 * each kept to a few cubes, the oldest going first when it's full.
 *
 * Back from the bail, it plays in reverse (`assemble`): cubes hop up off the ground and fly in,
 * landing on the rider where the parts are, and the rider shows again once they're all home.
 */

/** Spacing of the cubes sampled through each body part, and the most there can be. */
const SPACING = 0.075;
const MAX_CUBES = 420;
const GRAVITY = 14;
/** How long a dropped piece lies on the ground before it's cleared, and the most kept at once. */
const DROP_LIFE = 12;
const MAX_DROPS = 4;
/** How long the rider takes to come back together, and the points kept along each cube's way in. */
const ASSEMBLE_TIME = 0.7;
const PATH_STEPS = 24;

interface Cube {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  rot: THREE.Euler;
  size: number;
  age: number;
  life: number;
  color: THREE.Color;
}

/** A cube on its way back: a burst played backwards, ending on its spot on the part it came from. */
interface Incoming {
  part: THREE.Object3D;
  /** Where it lands, in the part's own space (so it follows the rider moving and posing). */
  local: THREE.Vector3;
  /** Its burst away from that spot, as offsets every `life / PATH_STEPS` seconds. */
  path: Float32Array;
  spin: THREE.Vector3;
  size: number;
  life: number;
  color: THREE.Color;
}

interface Sample {
  part: THREE.Object3D;
  local: THREE.Vector3;
  pos: THREE.Vector3;
  color: THREE.Color;
}

interface Drop {
  object: THREE.Object3D;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
}

/** All the cubes need of the world: the ground under them. */
type Ground = Pick<World, 'heightAt'>;

const tmpMatrix = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const tmpPos = new THREE.Vector3();
const tmpEuler = new THREE.Euler();

/**
 * Points through everything showing under `body` (but `skip`), in the colour of the part they're in.
 * Only what's showing: not gear hidden under a hidden part (unworn hats, the snow gear on a skateboard).
 */
function sampleParts(body: THREE.Object3D, skip: ReadonlySet<THREE.Object3D>): Sample[] {
  const samples: Sample[] = [];
  body.traverseVisible((o) => {
    if (skip.has(o) || !(o instanceof THREE.Mesh)) return;
    const material = o.material as THREE.Material & { color?: THREE.Color };
    if (Array.isArray(o.material) || !material.color) return;
    const color = material.color;
    // A mesh merged from several parts (see mergeRig) breaks up part by part, not through
    // the gaps between them.
    let boxes = o.userData.parts as THREE.Box3[] | undefined;
    if (!boxes) {
      o.geometry.computeBoundingBox();
      boxes = [o.geometry.boundingBox!];
    }
    const add = (local: THREE.Vector3) => samples.push({ part: o, local, pos: local.clone().applyMatrix4(o.matrixWorld), color });
    for (const box of boxes) {
      // A grid of points through the part's own box, carried to where the part is now.
      for (let x = box.min.x + SPACING / 2; x < box.max.x; x += SPACING) {
        for (let y = box.min.y + SPACING / 2; y < box.max.y; y += SPACING) {
          for (let z = box.min.z + SPACING / 2; z < box.max.z; z += SPACING) add(new THREE.Vector3(x, y, z));
        }
      }
      // Tiny parts (eyes, strings) still get a cube.
      if (box.max.x - box.min.x < SPACING || box.max.y - box.min.y < SPACING || box.max.z - box.min.z < SPACING) {
        add(box.getCenter(new THREE.Vector3()));
      }
    }
  });
  return samples;
}

/** Thinned out evenly to `cap`. */
function thin<T>(samples: T[], cap: number): T[] {
  const keep = Math.min(1, cap / samples.length);
  return samples.filter(() => Math.random() < keep).slice(0, cap);
}

export class Shatter {
  /** Add this to the scene: the cubes and anything dropped whole. */
  readonly group = new THREE.Group();
  readonly mesh: THREE.InstancedMesh;
  private cubes: Cube[] = [];
  private incoming: Incoming[] = [];
  /** Seconds into the rider coming back together. */
  private assembleAge = 0;
  readonly drops: Drop[] = [];

  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), toonColor(0xffffff), MAX_CUBES);
    this.mesh.count = 0;
    // Out of the scene's passes altogether till there's something to draw.
    this.mesh.visible = false;
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, new THREE.Color());
    this.group.add(this.mesh);
  }

  get active(): boolean {
    return this.cubes.length > 0 || this.incoming.length > 0;
  }

  /** The rider is still coming back together: keep them hidden till the cubes are home. */
  get assembling(): boolean {
    return this.incoming.length > 0;
  }

  /**
   * A bail in reverse: cubes in `body`'s colours hop up off the ground round it and fly in,
   * landing where its parts are. `body` may be hidden (it is, after a bail); it's sampled as if shown.
   */
  assemble(body: THREE.Object3D, world: Ground): void {
    const shown = body.visible;
    body.visible = true;
    body.updateWorldMatrix(true, true);
    const whole = new Set<THREE.Object3D>();
    body.traverseVisible((o) => {
      if (o.userData.dropsWhole) o.traverse((c) => whole.add(c));
    });
    const samples = sampleParts(body, whole);
    body.visible = shown;
    this.cubes = [];
    this.incoming = [];
    this.mesh.count = 0;
    this.mesh.visible = false;
    if (samples.length === 0) return;
    const chosen = thin(samples, MAX_CUBES);
    const centre = new THREE.Vector3();
    for (const s of chosen) centre.add(s.pos);
    centre.divideScalar(chosen.length);
    const floor = world.heightAt(centre.x, centre.z, centre.y + 1);
    this.incoming = chosen.map((s) => {
      // The burst it would have had (as `burst`, with no momentum), worked out ahead to play backwards.
      const out = s.pos.clone().sub(centre);
      out.y = Math.max(0, out.y);
      const vel = (out.lengthSq() > 1e-6 ? out.normalize() : new THREE.Vector3(0, 1, 0))
        .multiplyScalar(1 + Math.random() * 2.5)
        .add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 1 + Math.random() * 2.5, (Math.random() - 0.5) * 1.5));
      const size = SPACING * (0.8 + Math.random() * 0.45);
      const life = ASSEMBLE_TIME * (0.5 + Math.random() * 0.5);
      // The ground, measured from the cube's spot.
      const ground = Math.min(0, floor - s.pos.y + size / 2);
      const path = new Float32Array((PATH_STEPS + 1) * 3);
      const off = new THREE.Vector3();
      const h = life / PATH_STEPS;
      for (let i = 1; i <= PATH_STEPS; i++) {
        vel.y -= GRAVITY * h;
        off.addScaledVector(vel, h);
        if (off.y < ground) {
          off.y = ground;
          if (vel.y < 0) vel.y *= -0.35;
          vel.x *= 0.8;
          vel.z *= 0.8;
        }
        off.toArray(path, i * 3);
      }
      return {
        part: s.part,
        local: s.local,
        path,
        spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(18),
        size,
        life,
        color: s.color,
      };
    });
    this.assembleAge = 0;
    this.incoming.forEach((c, i) => this.mesh.setColorAt(i, c.color));
    this.mesh.instanceColor!.needsUpdate = true;
    this.mesh.count = this.incoming.length;
    this.mesh.visible = true;
    this.updateIncoming(0);
  }

  /** The cubes on their way in, each `ASSEMBLE_TIME - age` seconds of its burst from home: they all land together. */
  private updateIncoming(dt: number): void {
    this.assembleAge += dt;
    const left = ASSEMBLE_TIME - this.assembleAge;
    if (left <= 0) {
      this.incoming = [];
      this.mesh.count = 0;
      this.mesh.visible = false;
      return;
    }
    this.incoming.forEach((c, i) => {
      // Nothing till it's within its life of home, then growing in (as a burst's cubes shrink
      // away) and flying its path back.
      const t = left / c.life;
      const size = t >= 1 ? 0 : c.size * Math.min(1, (1 - t) * 3);
      const at = Math.min(t, 1) * PATH_STEPS;
      const k = Math.min(PATH_STEPS - 1, Math.floor(at));
      const f = at - k;
      const p = c.path;
      tmpPos.copy(c.local).applyMatrix4(c.part.matrixWorld);
      tmpPos.x += p[k * 3] + (p[k * 3 + 3] - p[k * 3]) * f;
      tmpPos.y += p[k * 3 + 1] + (p[k * 3 + 4] - p[k * 3 + 1]) * f;
      tmpPos.z += p[k * 3 + 2] + (p[k * 3 + 5] - p[k * 3 + 2]) * f;
      // Spinning down to square as it lands.
      const spun = Math.min(left, c.life);
      tmpEuler.set(c.spin.x * spun, c.spin.y * spun, c.spin.z * spun);
      tmpMatrix.compose(tmpPos, tmpQuat.setFromEuler(tmpEuler), tmpScale.setScalar(Math.max(1e-4, size)));
      this.mesh.setMatrixAt(i, tmpMatrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Breaks everything under `body` into cubes, flying off with `velocity`. `add` keeps what's
   * already flying (several bursting at once); `max` caps this burst's cubes. `tint` turns the
   * cubes' colours that much of the way to its colour (FROZEN's ice); `keepWhole` leaves what
   * falls off whole (the cig) on the rider, for a burst off a rider who's still there.
   */
  burst(body: THREE.Object3D, velocity: THREE.Vector3, opts: { add?: boolean; max?: number; tint?: { color: number; amount: number }; keepWhole?: boolean } = {}): void {
    // A bail cuts short a rider still coming back together.
    this.incoming = [];
    body.updateWorldMatrix(true, true);
    const centre = new THREE.Vector3();
    // Pieces that fall off whole, and everything inside them, aren't broken up.
    const whole = new Set<THREE.Object3D>();
    body.traverseVisible((o) => {
      if (o.userData.dropsWhole) {
        if (!opts.keepWhole) this.dropWhole(o, velocity);
        o.traverse((c) => whole.add(c));
      }
    });
    const samples = sampleParts(body, whole);
    if (samples.length === 0) {
      this.cubes.forEach((c, i) => this.mesh.setColorAt(i, c.color));
      this.mesh.instanceColor!.needsUpdate = true;
      this.mesh.count = this.cubes.length;
      this.mesh.visible = this.cubes.length > 0;
      return;
    }
    const chosen = thin(samples, Math.min(MAX_CUBES, opts.max ?? MAX_CUBES));
    for (const s of chosen) centre.add(s.pos);
    centre.divideScalar(chosen.length);
    const tint = opts.tint && new THREE.Color(opts.tint.color);

    const fresh = chosen.map((s) => {
      const out = s.pos.clone().sub(centre);
      out.y = Math.max(0, out.y);
      const burst = out.lengthSq() > 1e-6 ? out.normalize() : new THREE.Vector3(0, 1, 0);
      const vel = velocity
        .clone()
        .multiplyScalar(0.65 + Math.random() * 0.3)
        .addScaledVector(burst, 1 + Math.random() * 2.5)
        .add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 1 + Math.random() * 2.5, (Math.random() - 0.5) * 1.5));
      return {
        color: tint ? s.color.clone().lerp(tint, opts.tint!.amount) : s.color,
        pos: s.pos,
        vel,
        spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(18),
        rot: new THREE.Euler(Math.random() * 3, Math.random() * 3, Math.random() * 3),
        size: SPACING * (0.8 + Math.random() * 0.45),
        age: 0,
        life: 0.9 + Math.random() * 0.7,
      };
    });
    // Added to what's flying (the oldest go when it's full), or instead of it.
    this.cubes = opts.add ? [...this.cubes.filter((c) => c.age < c.life), ...fresh].slice(-MAX_CUBES) : fresh;
    // Their colours go out now (the list may have shifted along: all of them).
    this.cubes.forEach((c, i) => this.mesh.setColorAt(i, c.color));
    this.mesh.instanceColor!.needsUpdate = true;
    this.mesh.count = this.cubes.length;
    this.mesh.visible = this.cubes.length > 0;
  }

  /** A copy of the piece takes its place in the world and falls, sharing its materials so an ember keeps glowing. */
  private dropWhole(o: THREE.Object3D, velocity: THREE.Vector3): void {
    const copy = o.clone();
    o.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
    copy.scale.set(Math.abs(copy.scale.x), Math.abs(copy.scale.y), Math.abs(copy.scale.z));
    this.group.add(copy);
    this.drops.push({
      object: copy,
      vel: velocity.clone().multiplyScalar(0.6).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 1.5 + Math.random(), (Math.random() - 0.5) * 1.2)),
      spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(22),
      age: 0,
    });
    while (this.drops.length > MAX_DROPS) this.group.remove(this.drops.shift()!.object);
  }

  /** Falls, bounces and settles the dropped pieces, lying flat, until they're cleared. */
  private updateDrops(dt: number, world: Ground): void {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      if (d.age > DROP_LIFE) {
        this.group.remove(d.object);
        this.drops.splice(i, 1);
        continue;
      }
      const o = d.object;
      d.vel.y -= GRAVITY * dt;
      o.position.addScaledVector(d.vel, dt);
      const angle = d.spin.length() * dt;
      if (angle > 1e-5) o.quaternion.premultiply(tmpQuat.setFromAxisAngle(d.spin.clone().normalize(), angle));
      const ground = world.heightAt(o.position.x, o.position.z, o.position.y + 0.3) + 0.01;
      if (o.position.y <= ground) {
        o.position.y = ground;
        if (d.vel.y < 0) d.vel.y *= -0.3;
        d.vel.x *= 0.75;
        d.vel.z *= 0.75;
        d.spin.multiplyScalar(0.55);
        // Roll over onto its side: its length (local Z) settles flat along the ground.
        const length = new THREE.Vector3(0, 0, 1).applyQuaternion(o.quaternion).setY(0);
        if (length.lengthSq() < 1e-6) length.set(1, 0, 0);
        const flat = tmpQuat.setFromUnitVectors(new THREE.Vector3(0, 0, 1), length.normalize());
        o.quaternion.slerp(flat, Math.min(1, dt * 8));
      }
    }
  }

  /** Flies, bounces and shrinks the cubes; they're gone within a second and a half. */
  update(dt: number, world: Ground): void {
    this.updateDrops(dt, world);
    if (this.incoming.length > 0) this.updateIncoming(dt);
    if (this.cubes.length === 0) return;
    let alive = 0;
    for (const c of this.cubes) {
      c.age += dt;
      if (c.age >= c.life) continue;
      alive++;
      c.vel.y -= GRAVITY * dt;
      c.pos.addScaledVector(c.vel, dt);
      const ground = world.heightAt(c.pos.x, c.pos.z, c.pos.y + 0.3) + c.size / 2;
      if (c.pos.y < ground) {
        // Bounce, losing most of it, and skid.
        c.pos.y = ground;
        if (c.vel.y < 0) c.vel.y *= -0.35;
        c.vel.x *= 0.8;
        c.vel.z *= 0.8;
        c.spin.multiplyScalar(0.7);
      }
      c.rot.x += c.spin.x * dt;
      c.rot.y += c.spin.y * dt;
      c.rot.z += c.spin.z * dt;
    }
    this.cubes.forEach((c, i) => {
      // Full size for most of the flight, then shrink away to nothing: pixels pop, they don't fade.
      const t = c.age / c.life;
      const size = t >= 1 ? 0 : c.size * Math.min(1, (1 - t) * 3);
      tmpMatrix.compose(c.pos, tmpQuat.setFromEuler(c.rot), tmpScale.setScalar(Math.max(1e-4, size)));
      this.mesh.setMatrixAt(i, tmpMatrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (alive === 0) {
      this.cubes = [];
      this.mesh.count = 0;
      this.mesh.visible = false;
    }
  }

  /** Clears any cubes still flying (a new map, a reset). */
  clear(): void {
    this.cubes = [];
    this.incoming = [];
    this.mesh.count = 0;
    this.mesh.visible = false;
    for (const d of this.drops) this.group.remove(d.object);
    this.drops.length = 0;
  }
}
