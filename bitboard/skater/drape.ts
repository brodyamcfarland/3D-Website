import * as THREE from 'three';

/**
 * A band of the hoodie that drapes over the legs: the hoodie's octagon (squashed front to back),
 * but each corner of its bottom and top edges can be drawn out on its own, and each corner of
 * its bottom edge can ride up, so where a leg comes up under it the band goes out over the leg,
 * and where that'd take it out too far (a thigh coming forward) rides up on top of the leg
 * instead, with the pants showing under it. Everywhere else it hangs as it was.
 */
export interface DrapeSpec {
  /** Heights of its bottom edge and its top, in its own frame (m). */
  bottom: number;
  top: number;
  /** The radius of its corners hanging loose, at the bottom edge and at the top. */
  rest: { bottom: number; top: number };
  /** How far out a corner of the bottom edge drapes before it rides up the leg instead (m). */
  drape: number;
  /** How far up a corner of the bottom edge can ride (m). */
  liftMost: number;
  /** Its depth front to back, as a share of its width. */
  depth: number;
}

const SIDES = 8;
/** The least room a band leaves round the legs (m), and the furthest out it ever goes (radius, m). */
const CLEARANCE = 0.012;
const MOST = 0.45;
/** How quickly a band hangs back in when a leg's gone from under it (per second). */
const SETTLE = 6;

/** The angle round the band of its k-th corner (where LatheGeometry puts it: x = r sin, z = r cos). */
function corner(k: number): number {
  return Math.PI / SIDES + (((k % SIDES) + SIDES) % SIDES) * ((2 * Math.PI) / SIDES);
}

/** Each corner's sine and cosine, worked out once. */
const SIN = Array.from({ length: SIDES }, (_, k) => Math.sin(corner(k)));
const COS = Array.from({ length: SIDES }, (_, k) => Math.cos(corner(k)));
/** A side is this much nearer the middle halfway along than at its corners. */
const SIDE_MID = Math.cos(Math.PI / SIDES);

const toBand = new THREE.Matrix4();

export class Drape {
  readonly mesh: THREE.Mesh;
  /** The radius of each corner of the bottom and top edges, and how far up each bottom corner's ridden. */
  private bottomR: number[];
  private topR: number[];
  private lift: number[];
  // Scratch, reused every frame so fitting makes no garbage: the points in the band's frame (only
  // the first `count` are this frame's), each one's side, how far along it and what it needs, and
  // what each corner wants this frame.
  private points: THREE.Vector3[] = [];
  private count = 0;
  private legK: number[] = [];
  private legAlong: number[] = [];
  private legNeed: number[] = [];
  private legCovering: boolean[] = [];
  private wantLift = new Array<number>(SIDES).fill(0);
  private wantBottom = new Array<number>(SIDES).fill(0);
  private wantTop = new Array<number>(SIDES).fill(0);
  /** Set by side(): the side's first corner, and how far along it (0..1). */
  private sideK = 0;
  private sideAlong = 0;

  constructor(
    private spec: DrapeSpec,
    material: THREE.Material,
  ) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SIDES * 6 * 3), 3));
    this.mesh = new THREE.Mesh(g, material);
    this.bottomR = new Array(SIDES).fill(spec.rest.bottom);
    this.topR = new Array(SIDES).fill(spec.rest.top);
    this.lift = new Array(SIDES).fill(0);
    this.shape();
  }

  /** Hangs loose again. */
  reset(): void {
    this.bottomR.fill(this.spec.rest.bottom);
    this.topR.fill(this.spec.rest.top);
    this.lift.fill(0);
    this.shape();
  }

  /**
   * How far out past the band any of these points (world space) are, where they're up inside
   * its height, as a share of how far the band reaches that way: 1 or less, all covered. Needs
   * the band's parent's world matrix.
   */
  overhang(points: THREE.Vector3[]): number {
    let most = 0;
    this.inside(points);
    for (let i = 0; i < this.count; i++) most = Math.max(most, this.out(this.points[i]));
    return most;
  }

  /**
   * Drapes the band over these points (world space): straight away wherever they'd poke
   * through, hanging back in over a moment after. Needs the band's parent's world matrix.
   */
  fit(points: THREE.Vector3[], dt: number): void {
    const s = this.spec;
    this.inside(points);
    const n = this.count;
    const { legK, legAlong, legNeed, legCovering } = this;
    const pts = this.points;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      this.side(p.x, p.z);
      legK[i] = this.sideK;
      legAlong[i] = this.sideAlong;
      // A side out at this radius at both its corners clears the point all along it.
      legNeed[i] = (Math.hypot(p.x, p.z / s.depth) + CLEARANCE) / SIDE_MID;
    }
    // How far each corner rides up: as little as lets it drape over the legs beside it.
    const lift = this.wantLift.fill(0);
    for (let c = 0; c < SIDES; c++) {
      while (lift[c] < s.liftMost && this.outAt(c, lift[c]) > s.drape) lift[c] = Math.min(s.liftMost, lift[c] + 0.01);
    }
    this.hang(this.lift, lift, dt);
    // Then how far out each corner goes, ridden up as far as it is.
    const up = this.lift;
    const bottom = this.wantBottom.fill(s.rest.bottom);
    const top = this.wantTop.fill(s.rest.top);
    for (let i = 0; i < n; i++) {
      const k = legK[i];
      legCovering[i] = pts[i].y >= s.bottom + THREE.MathUtils.lerp(up[k], up[(k + 1) % SIDES], legAlong[i]);
    }
    // Up near the top, both edges go out; lower down, the bottom edge goes out far enough that
    // the band slanting out to it from the top passes outside the point.
    for (let i = 0; i < n; i++) {
      if (!legCovering[i]) continue;
      for (let j = 0; j < 2; j++) {
        const c = (legK[i] + j) % SIDES;
        if (this.down(pts[i].y, up[c]) >= 0.5) continue;
        top[c] = Math.max(top[c], legNeed[i]);
        bottom[c] = Math.max(bottom[c], legNeed[i]);
      }
    }
    for (let i = 0; i < n; i++) {
      if (!legCovering[i]) continue;
      for (let j = 0; j < 2; j++) {
        const c = (legK[i] + j) % SIDES;
        bottom[c] = Math.max(bottom[c], this.reach(pts[i].y, legNeed[i], up[c], top[c]));
      }
    }
    this.hang(this.bottomR, bottom, dt);
    this.hang(this.topR, top, dt);
    this.shape();
  }

  /** How far out a corner's bottom edge must go, ridden up `lift`, for a point at y needing `need` there. */
  private reach(y: number, need: number, lift: number, top: number): number {
    const down = this.down(y, lift);
    return down < 0.5 ? need : top + (need - top) / down;
  }

  /** How far out corner `c` must go, ridden up `up`, to drape over the legs beside it this frame. */
  private outAt(c: number, up: number): number {
    const s = this.spec;
    let most = s.rest.bottom;
    for (let i = 0; i < this.count; i++) {
      const k = this.legK[i];
      if (k !== c && (k + 1) % SIDES !== c) continue;
      const y = this.points[i].y;
      if (y >= s.bottom + up) most = Math.max(most, this.reach(y, this.legNeed[i], up, s.rest.top));
    }
    return most;
  }

  /** Moves each corner toward what it wants: straight out, easing back in. All capped at MOST. */
  private hang(now: number[], want: number[], dt: number): void {
    const ease = Math.min(1, dt * SETTLE);
    for (let k = 0; k < SIDES; k++) {
      const w = Math.min(want[k], MOST);
      now[k] = w > now[k] ? w : now[k] + (w - now[k]) * ease;
    }
  }

  /**
   * The points up inside the band's height, in its frame, into this band's own scratch (the
   * caller's points are left as they are): the first `count` of `points`.
   */
  private inside(points: THREE.Vector3[]): void {
    this.mesh.updateMatrixWorld(true);
    toBand.copy(this.mesh.matrixWorld).invert();
    let n = 0;
    for (const p of points) {
      const q = (this.points[n] ??= new THREE.Vector3()).copy(p).applyMatrix4(toBand);
      if (q.y >= this.spec.bottom && q.y <= this.spec.top) n++;
    }
    this.count = n;
  }

  /** Which side a point at x, z is under (into sideK, between corners k and k + 1) and how far along (sideAlong, 0..1). */
  private side(x: number, z: number): void {
    const turn = (Math.atan2(x, z / this.spec.depth) - Math.PI / SIDES) / ((2 * Math.PI) / SIDES);
    const k = Math.floor(turn);
    this.sideK = ((k % SIDES) + SIDES) % SIDES;
    this.sideAlong = turn - k;
  }

  /** Share of the way down at height y from the top to the bottom edge at a corner ridden up `lift`. */
  private down(y: number, lift: number): number {
    const s = this.spec;
    return THREE.MathUtils.clamp((s.top - y) / Math.max(1e-3, s.top - s.bottom - lift), 0, 1);
  }

  /** How far out a point (in the band's frame) is, as a share of how far the band reaches that way. */
  private out(p: THREE.Vector3): number {
    const s = this.spec;
    this.side(p.x, p.z);
    const k = this.sideK;
    const along = this.sideAlong;
    const n = (k + 1) % SIDES;
    // Below the bottom edge (showing, as it should).
    if (p.y < s.bottom + THREE.MathUtils.lerp(this.lift[k], this.lift[n], along)) return 0;
    const ra = THREE.MathUtils.lerp(this.topR[k], this.bottomR[k], this.down(p.y, this.lift[k]));
    const rb = THREE.MathUtils.lerp(this.topR[n], this.bottomR[n], this.down(p.y, this.lift[n]));
    const ax = ra * SIN[k];
    const az = ra * COS[k];
    const ex = rb * SIN[n] - ax;
    const ez = rb * COS[n] - az;
    const back = p.z / s.depth;
    const out = Math.hypot(p.x, back);
    if (out < 1e-6) return 0;
    // Where a ray out from the middle through the point crosses that side.
    const reach = (ax * ez - az * ex) / ((p.x / out) * ez - (back / out) * ex);
    return (out + CLEARANCE) / reach;
  }

  /** Draws the band in its shape now. */
  private shape(): void {
    const s = this.spec;
    const position = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    let i = 0;
    const put = (k: number, r: number, y: number) => position.setXYZ(i++, r * SIN[k], y, r * COS[k] * s.depth);
    for (let k = 0; k < SIDES; k++) {
      const n = (k + 1) % SIDES;
      put(k, this.bottomR[k], s.bottom + this.lift[k]);
      put(n, this.bottomR[n], s.bottom + this.lift[n]);
      put(n, this.topR[n], s.top);
      put(k, this.bottomR[k], s.bottom + this.lift[k]);
      put(n, this.topR[n], s.top);
      put(k, this.topR[k], s.top);
    }
    position.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
    this.mesh.geometry.computeBoundingSphere();
  }
}
