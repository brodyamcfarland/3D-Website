import * as THREE from 'three';
import type { GearItem } from '../gear';
import type { BailKind, SkaterModel } from './model';
import { JOINT, type RagdollWorld } from './ragdoll';
import { Shatter } from './shatter';

/**
 * The locker's BAIL animations (the ANIMATIONS tab): how the rider goes down in a bail, and how
 * they come back at the respawn.
 *
 * - RAGDOLL (stock): limp, thrown off the board, tumbling and lying where they land, then up again.
 * - GHOST: a ragdoll, and the rider's spirit floats up out of them, halo and all.
 * - PIXELATE: burst into a cloud of cubes in their own colours, which fly back together (see Shatter).
 * - FROZEN: frozen solid in a block of ice that slides, tips over and smashes; thawed out of a
 *   fresh block at the respawn.
 * - TELEPORT: stood still, thinned to a line of light and beamed up out of a column of it; beamed
 *   back in the same way at the respawn.
 *
 * Your own rider and friends' alike (each RemoteRider has its own): start when the bail does, end
 * at the respawn, `apply` after the model's posed each frame (who shows, and the beaming), `update`
 * every frame. The locker plays them over and over on the rider while one's picked (see main.ts).
 */

/** Each animation: how the rider goes down (see SkaterModel.startBail). */
const KINDS: Record<string, BailKind> = { stock: 'limp', ghost: 'limp', pixel: 'tumble', frozen: 'rigid', teleport: 'stand' };

/** FROZEN: how long the ice takes to form (s), when it smashes, how much bigger than the body it is (m), how long the thaw holds; its colours. */
const FREEZE = { form: 0.12, smash: 0.95, margin: 0.12, thaw: 0.25, ice: 0x8fdcff, edge: 0xeaffff, tint: 0.65 };
/** TELEPORT: beaming away and back (s), how thin and tall the rider goes, how high they rise (m); the beam: how long it shows, how tall, how wide. */
const BEAM = { out: 0.45, in: 0.45, thin: 0.04, tall: 1.8, rise: 0.5, life: 0.9, height: 3.2, radius: 0.42, color: 0x6ff6ff, core: 0xeaffff };
/** The sparks rising up each beam. */
const SPARKS = 24;
/** GHOST: when the spirit leaves the body (s: once it's down), how long it floats, how high (m), how far it sways, how big it is. */
const SPIRIT = { delay: 0.55, life: 1.6, rise: 1.6, sway: 0.15, size: 1.3 };

const tmp = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();
const ZERO = new THREE.Vector3();

/** Round what of `o` shows (world), even with `o` itself hidden for now (after a bail). */
function shownBox(o: THREE.Object3D): THREE.Box3 {
  const was = o.visible;
  o.visible = true;
  o.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  const part = new THREE.Box3();
  o.traverseVisible((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    box.union(part.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld));
  });
  o.visible = was;
  return box;
}

const glow = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });

/** A column of light up from the ground, sparks rising in it, a ring on the ground round its foot. */
class Beam {
  readonly group = new THREE.Group();
  private outer: THREE.Mesh;
  private core: THREE.Mesh;
  private ring: THREE.Mesh;
  private sparks: THREE.InstancedMesh;
  private seeds = Array.from({ length: SPARKS }, () => ({ angle: Math.random() * Math.PI * 2, radius: 0.08 + Math.random() * 0.3, speed: 1.2 + Math.random() * 2.2, start: Math.random() }));
  private age = Infinity;

  constructor() {
    this.outer = new THREE.Mesh(new THREE.CylinderGeometry(BEAM.radius, BEAM.radius, BEAM.height, 12, 1, true).translate(0, BEAM.height / 2, 0), glow(BEAM.color, 0.45));
    this.core = new THREE.Mesh(new THREE.CylinderGeometry(BEAM.radius * 0.35, BEAM.radius * 0.35, BEAM.height, 8, 1, true).translate(0, BEAM.height / 2, 0), glow(BEAM.core, 0.8));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(BEAM.radius * 0.9, BEAM.radius * 1.35, 16).rotateX(-Math.PI / 2), glow(BEAM.color, 0.8));
    this.ring.position.y = 0.03;
    this.sparks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), glow(BEAM.core), SPARKS);
    this.sparks.frustumCulled = false;
    this.group.add(this.outer, this.core, this.ring, this.sparks);
    this.group.visible = false;
  }

  get meshes(): THREE.Object3D[] {
    return [this.outer, this.core, this.ring, this.sparks];
  }

  fire(at: THREE.Vector3): void {
    this.group.position.copy(at);
    this.age = 0;
    this.group.visible = true;
    this.update(0);
  }

  update(dt: number): void {
    if (!this.group.visible) return;
    this.age += dt;
    const t = this.age / BEAM.life;
    if (t >= 1) {
      this.group.visible = false;
      return;
    }
    // Snaps on, holds, then narrows away to nothing.
    const on = Math.min(1, this.age / 0.08) * (t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1);
    const wide = t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1;
    (this.outer.material as THREE.MeshBasicMaterial).opacity = 0.45 * on;
    (this.core.material as THREE.MeshBasicMaterial).opacity = 0.8 * on;
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.8 * on;
    this.outer.scale.set(wide, 1, wide);
    this.core.scale.set(Math.max(0.2, wide), 1, Math.max(0.2, wide));
    this.ring.scale.setScalar(1 + t * 0.6);
    this.seeds.forEach((s, i) => {
      const h = ((s.start + this.age * s.speed) % 1) * BEAM.height * 0.85;
      const a = s.angle + this.age * 3;
      tmpM.compose(tmp.set(Math.cos(a) * s.radius * wide, h, Math.sin(a) * s.radius * wide), tmpQ.identity(), tmpB.setScalar(on > 0.05 ? 1 : 1e-4));
      this.sparks.setMatrixAt(i, tmpM);
    });
    this.sparks.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.age = Infinity;
    this.group.visible = false;
  }
}

/** A little sheet ghost, two dark eyes, a gold halo over it: the rider's spirit, floating up and away. */
class Spirit {
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  private halo: THREE.Mesh;
  private sheet = new THREE.MeshBasicMaterial({ color: 0xe6f4ff, transparent: true, opacity: 0.9, depthWrite: false });
  private eyes = new THREE.MeshBasicMaterial({ color: 0x1b1b1b, transparent: true, opacity: 0.9 });
  private gold = new THREE.MeshBasicMaterial({ color: 0xffd84a, transparent: true });
  private from = new THREE.Vector3();
  private age = Infinity;

  constructor() {
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      this.body.add(mesh);
    };
    // A rounded top, the sheet, and a ragged hem of four tabs.
    box(0.26, 0.08, 0.26, 0, 0.5, 0, this.sheet);
    box(0.4, 0.34, 0.36, 0, 0.29, 0, this.sheet);
    for (const [i, x] of [-0.15, -0.05, 0.05, 0.15].entries()) box(0.1, i % 2 ? 0.08 : 0.12, 0.36, x, i % 2 ? 0.08 : 0.06, 0, this.sheet);
    // Its eyes, on the side it shows the camera (see update).
    for (const x of [-0.08, 0.08]) box(0.06, 0.09, 0.02, x, 0.36, 0.19, this.eyes);
    this.halo = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.025, 4, 12).rotateX(Math.PI / 2), this.gold);
    this.halo.position.y = 0.66;
    this.body.add(this.halo);
    this.group.add(this.body);
    this.group.visible = false;
  }

  get meshes(): THREE.Object3D[] {
    return [this.body];
  }

  /** Leaves the body at `at` (its chest). */
  rise(at: THREE.Vector3): void {
    this.from.copy(at);
    this.age = 0;
    this.group.visible = true;
  }

  update(dt: number, camera?: THREE.Camera): void {
    if (!this.group.visible) return;
    this.age += dt;
    const t = this.age / SPIRIT.life;
    if (t >= 1) {
      this.group.visible = false;
      return;
    }
    // Out of the body, slowing as it goes up, swaying side to side; fading and shrinking away at the end.
    const up = 1 - (1 - t) * (1 - t);
    const sway = Math.sin(this.age * 5) * SPIRIT.sway;
    this.group.position.set(this.from.x + sway, this.from.y + up * SPIRIT.rise - 0.25, this.from.z + Math.cos(this.age * 4) * SPIRIT.sway * 0.5);
    const fade = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
    this.group.scale.setScalar(SPIRIT.size * Math.min(1, this.age / 0.2) * (0.6 + 0.4 * fade));
    this.sheet.opacity = 0.9 * fade;
    this.eyes.opacity = 0.9 * fade;
    this.gold.opacity = fade;
    this.halo.position.y = 0.66 + Math.sin(this.age * 6) * 0.02;
    // Facing the camera (turning only round upright), a little lean with the sway.
    if (camera) this.body.rotation.set(0, Math.atan2(camera.position.x - this.group.position.x, camera.position.z - this.group.position.z), -sway * 0.8);
  }

  clear(): void {
    this.age = Infinity;
    this.group.visible = false;
  }
}

/** A block of ice round the rider, see-through with bright edges, carried with them (see form). */
class Ice {
  readonly group = new THREE.Group();
  readonly block: THREE.Mesh;
  private edges: THREE.LineSegments;
  private fill = new THREE.MeshBasicMaterial({ color: FREEZE.ice, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide });
  private line = new THREE.LineBasicMaterial({ color: FREEZE.edge, transparent: true, opacity: 0.9 });
  /** What it's carried on (the hips, frozen stiff in the ragdoll), and where it sits there: or null, standing still in the world. */
  private on: THREE.Object3D | null = null;
  private local = new THREE.Matrix4();
  private age = Infinity;

  constructor() {
    const unit = new THREE.BoxGeometry(1, 1, 1);
    this.block = new THREE.Mesh(unit, this.fill);
    this.edges = new THREE.LineSegments(new THREE.EdgesGeometry(unit), this.line);
    this.block.add(this.edges);
    this.block.matrixAutoUpdate = false;
    this.group.add(this.block);
    this.group.visible = false;
  }

  get meshes(): THREE.Object3D[] {
    return [this.block];
  }

  get showing(): boolean {
    return this.group.visible;
  }

  /** Forms round the box `box` (world), carried on `on` from now on (or stood where it is, with none). */
  form(box: THREE.Box3, on: THREE.Object3D | null): void {
    this.on = on;
    const size = box.getSize(tmp).addScalar(FREEZE.margin * 2);
    const centre = box.getCenter(tmpB);
    // Where the box sits on what it's carried on, so it moves (and turns, and mirrors) with it.
    tmpM.compose(centre, tmpQ.identity(), size);
    if (on) {
      on.updateWorldMatrix(true, false);
      this.local.copy(on.matrixWorld).invert().multiply(tmpM);
    } else this.local.copy(tmpM);
    this.age = 0;
    this.group.visible = true;
    this.update(0);
  }

  update(dt: number): void {
    if (!this.group.visible) return;
    this.age += dt;
    const grow = Math.min(1, this.age / FREEZE.form);
    if (this.on) {
      this.on.updateWorldMatrix(true, false);
      this.block.matrix.multiplyMatrices(this.on.matrixWorld, this.local);
    }
    else this.block.matrix.copy(this.local);
    // Freezing over from the middle out.
    if (grow < 1) this.block.matrix.multiply(tmpM.makeScale(grow, grow, grow));
    this.block.matrixWorldNeedsUpdate = true;
  }

  clear(): void {
    this.age = Infinity;
    this.on = null;
    this.group.visible = false;
  }
}

export class BailFx {
  /** Add this to the scene: everything the animations throw into the world. */
  readonly group = new THREE.Group();
  private shatter = new Shatter();
  private beams = [new Beam(), new Beam()];
  private spirit = new Spirit();
  private ice = new Ice();
  /** The animation worn (a GEAR.bail id), and the one this bail's playing (kept to the end, if it's changed meanwhile). */
  style = 'stock';
  private playing = 'stock';
  /** The rider's down (from the bail to the respawn); seconds since the bail, and since the respawn. */
  private down = false;
  private age = Infinity;
  private back = Infinity;
  /** Where the rider was beamed away from (TELEPORT: they're held there while they go). */
  private beamFrom = new THREE.Vector3();
  /** Things still to come: the spirit leaving, the ice smashing, the thaw cracking off (s, Infinity: none). */
  private spiritIn = Infinity;
  private smashIn = Infinity;
  private thawIn = Infinity;
  private model: SkaterModel | null = null;

  constructor() {
    this.group.add(this.shatter.group, ...this.beams.map((b) => b.group), this.spirit.group, this.ice.group);
  }

  /** Everything it draws, for the renderer to compile ahead (see Renderer.warmUp). */
  get meshes(): THREE.Object3D[] {
    return [this.shatter.mesh, ...this.beams.flatMap((b) => b.meshes), ...this.spirit.meshes, ...this.ice.meshes];
  }

  wear(item: GearItem): void {
    this.style = KINDS[item.id] ? item.id : 'stock';
  }

  /** A bail: `model`'s rider goes down, moving at `vel`, onto `world`'s ground. */
  start(model: SkaterModel, vel: THREE.Vector3, world: RagdollWorld): void {
    this.reset();
    this.model = model;
    this.playing = this.style;
    this.down = true;
    this.age = 0;
    this.back = Infinity;
    model.startBail(KINDS[this.playing], vel, world);
    this.effects(model, vel, this.playing, true);
  }

  /** Back up at the respawn. */
  end(model: SkaterModel, world: RagdollWorld): void {
    this.model = model;
    this.down = false;
    this.back = 0;
    model.endBail();
    this.spiritIn = Infinity;
    this.smashIn = Infinity;
    switch (this.playing) {
      case 'pixel':
        this.shatter.assemble(model.rider, world);
        break;
      case 'teleport':
        this.idleBeam().fire(model.root.position);
        break;
      case 'frozen':
        // Stood in a fresh block of ice a moment, then it cracks off.
        this.ice.form(shownBox(model.rider), null);
        this.thawIn = FREEZE.thaw;
        break;
    }
  }

  /** A bail played again in the replay (the rider's posed by the replay; only what's out in the world is thrown again). */
  replay(model: SkaterModel, vel: THREE.Vector3): void {
    this.reset();
    this.model = model;
    this.effects(model, vel, this.style, false);
  }

  /** PVE knocked you out flying in no clip (no bail, nothing to go down): just what goes off round you. */
  poof(model: SkaterModel, vel: THREE.Vector3): void {
    this.model = model;
    if (this.style === 'pixel') this.shatter.burst(model.rider, vel, { add: true });
    else if (this.style === 'teleport') this.idleBeam().fire(model.root.position);
    else if (this.style === 'ghost') this.spirit.rise(this.chest(model));
    else if (this.style === 'frozen') this.shatter.burst(model.rider, vel, { add: true, max: 160, tint: { color: FREEZE.ice, amount: 1 }, keepWhole: true });
  }

  /** What `style` throws out into the world as the rider goes down (`live`: a bail now, not the replay's). */
  private effects(model: SkaterModel, vel: THREE.Vector3, style: string, live: boolean): void {
    switch (style) {
      case 'pixel':
        this.shatter.burst(model.rider, vel);
        break;
      case 'teleport':
        this.beamFrom.copy(model.root.position);
        this.idleBeam().fire(this.beamFrom);
        break;
      case 'ghost':
        this.spiritIn = SPIRIT.delay;
        break;
      case 'frozen': {
        // Round the body as it's frozen, carried on its hips (stiff: they carry the whole statue).
        model.rider.updateWorldMatrix(true, true);
        const box = new THREE.Box3();
        if (live && model.ragdoll.active) {
          for (const p of model.ragdoll.pos) box.expandByPoint(p);
          // The joints are its middles: out to the outside of the body round them.
          box.expandByScalar(0.12);
        } else box.copy(shownBox(model.rider));
        this.ice.form(box, model.pelvis);
        this.smashIn = FREEZE.smash;
        break;
      }
    }
  }

  /**
   * After the model's posed each frame: whether the rider and their board show, and TELEPORT's
   * beaming (thinned to a line of light, stretched up and lifted, held where they went from).
   */
  apply(model: SkaterModel): void {
    const style = this.playing;
    let shown = true;
    let board = true;
    if (style === 'pixel') shown = !this.down && !this.shatter.assembling;
    else if (style === 'frozen') shown = !(this.down && this.age >= FREEZE.smash);
    else if (style === 'teleport') {
      const gone = this.down && this.age >= BEAM.out;
      shown = board = !gone;
      let e = 0;
      if (this.down && !gone) {
        e = this.age / BEAM.out;
        e *= e;
        model.root.position.copy(this.beamFrom);
      } else if (this.back < BEAM.in) {
        const u = 1 - this.back / BEAM.in;
        e = u * u;
      }
      if (e > 0) {
        const thin = THREE.MathUtils.lerp(1, BEAM.thin, e);
        model.root.scale.x *= thin;
        model.root.scale.z *= thin;
        model.root.scale.y *= THREE.MathUtils.lerp(1, BEAM.tall, e);
        model.root.position.y += BEAM.rise * e;
      }
    }
    model.rider.visible = shown;
    if (!board) model.boardGroup.visible = false;
  }

  update(dt: number, world: RagdollWorld, camera?: THREE.Camera): void {
    this.age += dt;
    this.back += dt;
    const model = this.model;
    this.spiritIn -= dt;
    if (this.spiritIn <= 0 && model) {
      this.spiritIn = Infinity;
      this.spirit.rise(this.chest(model));
    }
    this.smashIn -= dt;
    if (this.smashIn <= 0 && model) {
      this.smashIn = Infinity;
      this.smash(model);
    }
    this.thawIn -= dt;
    if (this.thawIn <= 0) {
      this.thawIn = Infinity;
      if (this.ice.showing) this.shatter.burst(this.ice.block, ZERO, { add: true, max: 140 });
      this.ice.clear();
    }
    this.shatter.update(dt, world);
    for (const b of this.beams) b.update(dt);
    this.spirit.update(dt, camera);
    this.ice.update(dt);
  }

  /** FROZEN: the block smashes, and the rider in it, into ice-blue cubes. */
  private smash(model: SkaterModel): void {
    const vel = model.ragdoll.active ? model.ragdoll.velocity(tmp) : tmp.set(0, 1, 0);
    if (model.rider.visible) this.shatter.burst(model.rider, vel, { max: 280, tint: { color: FREEZE.ice, amount: FREEZE.tint } });
    if (this.ice.showing) this.shatter.burst(this.ice.block, vel, { add: true, max: 140 });
    this.ice.clear();
  }

  /** Where the ghost leaves from: the ragdoll's chest, or (the replay, no ragdoll) the head. */
  private chest(model: SkaterModel): THREE.Vector3 {
    if (model.ragdoll.active) return tmp.lerpVectors(model.ragdoll.pos[JOINT.neck], model.ragdoll.pos[JOINT.pelvis], 0.3).clone();
    model.breathFrom(tmp, tmpB);
    return tmp.clone();
  }

  private idleBeam(): Beam {
    return this.beams.find((b) => !b.group.visible) ?? this.beams[0];
  }

  /** Everything coming or going stopped (not what's already flying). */
  private reset(): void {
    this.spiritIn = Infinity;
    this.smashIn = Infinity;
    this.thawIn = Infinity;
    this.ice.clear();
  }

  /**
   * Clears away what's out in the world (the replay opening, rewinding or closing: a bail going on
   * stays down). With `model` (a new map, the locker's preview stopping), the bail's over too and
   * its rider's back up.
   */
  clear(model?: SkaterModel): void {
    this.reset();
    this.shatter.clear();
    for (const b of this.beams) b.clear();
    this.spirit.clear();
    if (!model) return;
    this.down = false;
    this.age = Infinity;
    this.back = Infinity;
    model.clearBail();
    model.rider.visible = true;
  }
}
