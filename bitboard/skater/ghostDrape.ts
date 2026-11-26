import * as THREE from 'three';

/**
 * The GHOST SHEET (see SkaterModel.setGear): one big white bedsheet thrown over the rider, a
 * single piece of cloth from the crown of the head to the shoes. It's laid fresh every frame:
 * rounded over the head (turning with it), down over the shoulders, then hanging to just over
 * where the feet are, so it follows the rider crouching, popping and stretching out in the air.
 * It billows out round the middle and flares toward the hem, folds running down it deeper toward
 * the bottom, and the hem waves gently over the shoes. The arms are under it too: at every
 * height the sheet reaches out over whatever of the arms is above it, so it tents out over them
 * and falls from them down to the hem, the cloth between arm and hip all one piece, like a real
 * sheet over someone with their arms out. Everything it covers is hidden under it, so nothing
 * pokes through; the eye holes ride on the head (see ghostSheet in model.ts).
 *
 * One mesh, its points rewritten in place each frame; nothing at all while it's off.
 */

/** Over the head: [y, radius] in the head's space, crown first. */
const DOME: [number, number][] = [
  [0.44, 0.001],
  [0.425, 0.08],
  [0.39, 0.135],
  [0.33, 0.163],
  [0.25, 0.172],
  [0.17, 0.172],
  [0.09, 0.17],
  // Off the chin, easing out toward the shoulders.
  [0.02, 0.205],
];
/** Rings from the shoulders down to the hem. */
const BODY = 9;
const RINGS = DOME.length + 1 + BODY;
const SIDES = 32;
/**
 * Folds round it, and how deep they get at the hem (a share of the radius): soft, wide ones, so
 * it shades smooth like cloth rather than drawing outline creases.
 */
const FOLDS = 5;
const FOLD = 0.025;
/** How quickly each ring of the body catches up with where it's laid (1/s): the top at once, the hem lagging so it swings. */
const CATCH_TOP = 40;
const CATCH_HEM = 9;
/** How far the sheet stands off an arm under it (m): the arm's thickness, and some slack. */
const ARM_PAD = 0.13;
/** Points along each arm the sheet's laid over: the shoulder, the upper arm, the elbow, the forearm, past the hand. */
const ARM_POINTS = 5;
/** How far up the shoes the hem stops (m over the soles), and how much it waves. */
const HEM_UP = 0.11;
const WAVE = 0.025;

/**
 * A ring closes on itself, its first and last points the same place twice: their normals are
 * averaged, so the seam shades smooth (otherwise the outlines draw it as a line).
 */
export function smoothSeam(geometry: THREE.BufferGeometry, columns: number): void {
  const n = geometry.attributes.normal as THREE.BufferAttribute;
  const rows = n.count / columns;
  for (let i = 0; i < rows; i++) {
    const a = i * columns;
    const b = a + columns - 1;
    const x = (n.getX(a) + n.getX(b)) / 2;
    const y = (n.getY(a) + n.getY(b)) / 2;
    const z = (n.getZ(a) + n.getZ(b)) / 2;
    n.setXYZ(a, x, y, z);
    n.setXYZ(b, x, y, z);
  }
}

interface Ring {
  centre: THREE.Vector3;
  ax: THREE.Vector3;
  az: THREE.Vector3;
  rx: number;
  rz: number;
  /** How far down the sheet (0 crown, 1 hem): how deep its folds. */
  down: number;
}

const toSpace = new THREE.Matrix4();
const turn = new THREE.Matrix3();
const local = new THREE.Matrix3();
const world = new THREE.Matrix3();
const headX = new THREE.Vector3();
const headZ = new THREE.Vector3();
const across = new THREE.Vector3();
const front = new THREE.Vector3();
const shoulders = new THREE.Vector3();
const feet = new THREE.Vector3();
const feetAcross = new THREE.Vector3();
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const up = new THREE.Vector3();
const off = new THREE.Vector3();

/** An arm under the sheet: its upper arm (y down it from the shoulder) and forearm (y down it from the elbow), the hand `length` down that. */
export interface SheetArm {
  upper: THREE.Object3D;
  forearm: THREE.Object3D;
  length: number;
}

export class GhostDrape {
  readonly mesh: THREE.Mesh;
  private positions: Float32Array;
  private rings: Ring[] = Array.from({ length: RINGS }, () => ({ centre: new THREE.Vector3(), ax: new THREE.Vector3(), az: new THREE.Vector3(), rx: 0, rz: 0, down: 0 }));
  /** Where each body ring's centre was laid last frame (it eases toward where it should be), and when. */
  private lagged: THREE.Vector3[] = Array.from({ length: BODY }, () => new THREE.Vector3());
  private lastTime = -1;
  /** Where the arms are this frame (in the sheet's space), and each ring's radius all round. */
  private armAt: THREE.Vector3[] = Array.from({ length: ARM_POINTS * 2 }, () => new THREE.Vector3());
  private radius = new Float32Array(SIDES);
  private smooth = new Float32Array(SIDES);

  constructor(material: THREE.Material) {
    this.positions = new Float32Array(RINGS * (SIDES + 1) * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    const row = SIDES + 1;
    for (let i = 0; i < RINGS - 1; i++)
      for (let j = 0; j < SIDES; j++) {
        const k = i * row + j;
        index.push(k, k + row, k + 1, k + 1, k + row, k + row + 1);
      }
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = 'ghost sheet';
    // Its shape changes every frame, so its bounds go stale: never culled.
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /**
   * Lays the sheet (in `space`, the mesh's parent; matrices up to date) over `head`, across the
   * shoulders of `chest` and over the `arms`, down to the two `shoes`. `time` waves the hem.
   */
  drape(space: THREE.Object3D, head: THREE.Object3D, chest: THREE.Object3D, shoes: [THREE.Object3D, THREE.Object3D], arms: SheetArm[], time: number): void {
    if (!this.mesh.visible) return;
    toSpace.copy(space.matrixWorld).invert();
    // (Plain loops, no closures: this runs every frame.)
    for (let k = 0; k < arms.length; k++) {
      const arm = arms[k];
      const at = this.armAt;
      const o = k * ARM_POINTS;
      at[o].set(0, 0, 0).applyMatrix4(arm.upper.matrixWorld);
      at[o + 1].set(0, -0.14, 0).applyMatrix4(arm.upper.matrixWorld);
      at[o + 2].set(0, 0, 0).applyMatrix4(arm.forearm.matrixWorld);
      at[o + 3].set(0, -arm.length / 2, 0).applyMatrix4(arm.forearm.matrixWorld);
      at[o + 4].set(0, -arm.length - 0.06, 0).applyMatrix4(arm.forearm.matrixWorld);
      for (let n = 0; n < ARM_POINTS; n++) at[o + n].applyMatrix4(toSpace);
    }
    turn.setFromMatrix4(toSpace);
    // The head's axes, and the chest's, in the sheet's space.
    local.copy(turn).multiply(world.setFromMatrix4(head.matrixWorld));
    headX.set(1, 0, 0).applyMatrix3(local).normalize();
    headZ.set(0, 0, 1).applyMatrix3(local).normalize();
    local.copy(turn).multiply(world.setFromMatrix4(chest.matrixWorld));
    across.set(1, 0, 0).applyMatrix3(local).normalize();
    front.set(0, 0, 1).applyMatrix3(local).normalize();
    // Over the head: rings in its own space, turning with it.
    for (let i = 0; i < DOME.length; i++) {
      const [y, r] = DOME[i];
      const ring = this.rings[i];
      ring.centre.set(0, y, 0).applyMatrix4(head.matrixWorld).applyMatrix4(toSpace);
      ring.ax.copy(headX);
      ring.az.copy(headZ);
      ring.rx = r;
      ring.rz = r;
      ring.down = 0;
    }
    // Over the shoulders, as wide as the sleeves hang.
    shoulders.set(0, 0.2, 0).applyMatrix4(chest.matrixWorld).applyMatrix4(toSpace);
    const top = this.rings[DOME.length];
    top.centre.copy(shoulders);
    top.ax.copy(across);
    top.az.copy(front);
    top.rx = 0.31;
    top.rz = 0.19;
    top.down = 0.1;
    // The hem: just over the shoes, as long as they're far apart.
    a.set(0, HEM_UP, 0.05).applyMatrix4(shoes[0].matrixWorld).applyMatrix4(toSpace);
    b.set(0, HEM_UP, 0.05).applyMatrix4(shoes[1].matrixWorld).applyMatrix4(toSpace);
    feet.addVectors(a, b).multiplyScalar(0.5);
    feetAcross.subVectors(a, b);
    const spread = feetAcross.length();
    if (spread > 1e-4) feetAcross.divideScalar(spread);
    else feetAcross.copy(across);
    if (feetAcross.dot(across) < 0) feetAcross.negate();
    up.subVectors(shoulders, feet).normalize();
    const hemX = Math.max(0.4, spread / 2 + 0.2);
    // (Time going back, a replay rewound or left: laid afresh, with nothing to trail.)
    const dt = this.lastTime < 0 || time < this.lastTime ? 0 : Math.min(0.1, time - this.lastTime);
    this.lastTime = time;
    for (let i = 1; i <= BODY; i++) {
      const t = i / BODY;
      const ring = this.rings[DOME.length + i];
      ring.centre.lerpVectors(shoulders, feet, t);
      // The lower it is, the more it trails behind the body moving under it, so it swings.
      const lag = this.lagged[i - 1];
      if (dt === 0 || lag.distanceToSquared(ring.centre) > 0.25) lag.copy(ring.centre);
      else lag.lerp(ring.centre, 1 - Math.exp(-dt * THREE.MathUtils.lerp(CATCH_TOP, CATCH_HEM, t)));
      ring.centre.copy(lag);
      // Billowing round the middle and flaring to the hem, like a sheet hanging off the shoulders.
      const flare = t ** 0.8;
      const sag = Math.sin(t * Math.PI) * 0.04;
      ring.rx = THREE.MathUtils.lerp(0.31, hemX, flare) + sag;
      ring.rz = THREE.MathUtils.lerp(0.19, 0.3, flare) + sag;
      ring.ax.copy(across).lerp(feetAcross, t);
      ring.ax.addScaledVector(up, -ring.ax.dot(up)).normalize();
      ring.az.crossVectors(ring.ax, up).normalize();
      if (ring.az.dot(front) < 0) ring.az.negate();
      ring.down = 0.1 + 0.9 * t;
    }
    // The points, ring by ring.
    const R = this.radius;
    for (let i = 0; i < RINGS; i++) {
      const ring = this.rings[i];
      const hem = i === RINGS - 1;
      const body = i >= DOME.length;
      // Round the ring, how far out it is: the body's own shape, or, from the shoulders down,
      // out over any of the arms above it (the cloth falls from them), smoothed so it drapes.
      for (let j = 0; j < SIDES; j++) {
        const angle = (j / SIDES) * Math.PI * 2;
        const ex = Math.sin(angle) * ring.rx;
        const ez = Math.cos(angle) * ring.rz;
        let r = Math.hypot(ex, ez);
        if (body) {
          const ux = ex / r;
          const uz = ez / r;
          for (let n = 0; n < this.armAt.length; n++) {
            off.subVectors(this.armAt[n], ring.centre);
            if (off.dot(up) < -0.04) continue;
            r = Math.max(r, off.dot(ring.ax) * ux + off.dot(ring.az) * uz + ARM_PAD);
          }
        }
        R[j] = r;
      }
      if (body) for (let pass = 0; pass < 3; pass++) {
        for (let j = 0; j < SIDES; j++) this.smooth[j] = 0.25 * R[(j + SIDES - 1) % SIDES] + 0.5 * R[j] + 0.25 * R[(j + 1) % SIDES];
        R.set(this.smooth);
      }
      for (let j = 0; j <= SIDES; j++) {
        const angle = (j / SIDES) * Math.PI * 2;
        const ex = Math.sin(angle) * ring.rx;
        const ez = Math.cos(angle) * ring.rz;
        const k = (R[j % SIDES] / Math.hypot(ex, ez)) * (1 + FOLD * ring.down * ring.down * Math.sin(angle * FOLDS));
        const c = ex * k;
        const s = ez * k;
        const wave = hem ? WAVE * Math.sin(angle * FOLDS + time * 2.2) : 0;
        const o = (i * (SIDES + 1) + j) * 3;
        this.positions[o] = ring.centre.x + ring.ax.x * c + ring.az.x * s + up.x * wave;
        this.positions[o + 1] = ring.centre.y + ring.ax.y * c + ring.az.y * s + up.y * wave;
        this.positions[o + 2] = ring.centre.z + ring.ax.z * c + ring.az.z * s + up.z * wave;
      }
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.computeVertexNormals();
    smoothSeam(g, SIDES + 1);
  }
}
