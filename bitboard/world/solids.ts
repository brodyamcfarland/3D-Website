import type { Surface } from './world';
import * as THREE from 'three';
import { PATTERN, type PatternName } from '../render/materials';

/** How a solid's top rises along its local X axis, in metres above its base. */
export type Profile =
  | { kind: 'flat'; height: number }
  | { kind: 'wedge'; from: number; to: number }
  /** Curved transition rising to `height` at +X, with a vertical back. */
  | { kind: 'quarter'; height: number; radius: number }
  /**
   * A hip: where two banks meet at a corner, `height` at the local (-X, -Z) corner falling to
   * nothing at the +X and +Z edges, the two banks meeting along the diagonal between.
   */
  | { kind: 'hip'; height: number };

/**
 * Which top edges a skater can grind: 'near' and 'far' are just the one long edge, on the -Z or
 * +Z side (for a box set against something taller, whose other edge runs into its wall).
 */
export type GrindSpec = 'none' | 'long' | 'near' | 'far' | 'all' | 'lip';

export interface SolidOptions {
  x: number;
  z: number;
  /** Half extents of the footprint along local X and Z. */
  hx: number;
  hz: number;
  yaw?: number;
  base?: number;
  profile: Profile;
  color: number;
  grind?: GrindSpec;
  /** Colour of the metal/concrete strip drawn on grind edges. */
  edgeColor?: number;
  /** Set false for decoration-only solids that should still block (e.g. a trunk). */
  ground?: boolean;
  /** Pixel texture; defaults to planks for wood colours and concrete otherwise. */
  pattern?: PatternName;
  /** What riding on it is like; left out, it's worked out from the colour (see World.groundAt). */
  surface?: Surface;
  /**
   * A kicker that throws you: how much of your upward speed off its lip you keep, the most it can
   * be (m/s), and how much of an ollie's pop goes on top (1 if left out). Left out, the usual
   * kicker launch (TUNING.rampLift, TUNING.maxLaunch): a Skatelab mega kicker keeps more of it,
   * for a mega air (see Skater.move and Skater.pop).
   */
  launch?: { lift: number; max: number; pop?: number };
  /** A wall a snowboard can wallride (a billboard's face: see Skater.startWall); snowboards ride no other walls. */
  jib?: boolean;
  /**
   * A ramp that lines you up (a run-in up to a rail: see Everest.topRail): on it a snowboard is
   * steered along its length (local +X, or back down it) and drawn onto its middle, so you come off
   * its end on its line, whatever the face is doing under it.
   */
  guide?: boolean;
  /** What a run-in ramp's aimed at: the height (world) an ollie off it comes over and drops onto. */
  clear?: number;
}

/** Wood colours, so solids default to a plank texture. */
const WOOD_COLORS = new Set([0x9a6b43, 0x6e4a2e]);

export class Solid {
  x: number;
  z: number;
  hx: number;
  hz: number;
  yaw: number;
  base: number;
  profile: Profile;
  color: number;
  grind: GrindSpec;
  edgeColor: number;
  ground: boolean;
  pattern: PatternName;
  surface?: Surface;
  launch: { lift: number; max: number; pop?: number } | null;
  jib: boolean;
  guide: boolean;
  clear: number | undefined;
  /** Bounding radius of the footprint, for cheap rejection. */
  reach: number;
  private cos: number;
  private sin: number;

  constructor(o: SolidOptions) {
    this.x = o.x;
    this.z = o.z;
    this.hx = o.hx;
    this.hz = o.hz;
    this.yaw = o.yaw ?? 0;
    this.base = o.base ?? 0;
    this.profile = o.profile;
    this.color = o.color;
    this.grind = o.grind ?? 'none';
    this.edgeColor = o.edgeColor ?? 0x9aa3ad;
    this.ground = o.ground ?? true;
    this.surface = o.surface;
    this.launch = o.launch ?? null;
    this.jib = o.jib ?? false;
    this.guide = o.guide ?? false;
    this.clear = o.clear;
    this.pattern = o.pattern ?? (WOOD_COLORS.has(o.color) ? 'planks' : 'concrete');
    this.reach = Math.hypot(this.hx, this.hz);
    this.cos = Math.cos(this.yaw);
    this.sin = Math.sin(this.yaw);
  }

  toLocal(x: number, z: number): { lx: number; lz: number } {
    const dx = x - this.x;
    const dz = z - this.z;
    return { lx: dx * this.cos + dz * this.sin, lz: -dx * this.sin + dz * this.cos };
  }

  toWorld(lx: number, lz: number): { x: number; z: number } {
    return { x: this.x + lx * this.cos - lz * this.sin, z: this.z + lx * this.sin + lz * this.cos };
  }

  /** Local X axis in world space. */
  axisX(): THREE.Vector3 {
    return new THREE.Vector3(this.cos, 0, this.sin);
  }

  axisZ(): THREE.Vector3 {
    return new THREE.Vector3(-this.sin, 0, this.cos);
  }

  contains(x: number, z: number, margin = 0): boolean {
    const { lx, lz } = this.toLocal(x, z);
    return Math.abs(lx) <= this.hx + margin && Math.abs(lz) <= this.hz + margin;
  }

  /** Height of the top above base at local X (and Z, which only a hip rises along). */
  profileAt(lx: number, lz = 0): number {
    const p = this.profile;
    const t = Math.max(-this.hx, Math.min(this.hx, lx));
    switch (p.kind) {
      case 'flat':
        return p.height;
      case 'wedge':
        return p.from + ((t + this.hx) / (2 * this.hx)) * (p.to - p.from);
      case 'quarter':
        return quarterHeight(p, this.hx - t);
      case 'hip': {
        // Whichever bank is lower here: the one falling along X or the one falling along Z.
        const u = (t + this.hx) / (2 * this.hx);
        const v = (Math.max(-this.hz, Math.min(this.hz, lz)) + this.hz) / (2 * this.hz);
        return p.height * (1 - Math.max(u, v));
      }
    }
  }

  topAt(x: number, z: number): number {
    const { lx, lz } = this.toLocal(x, z);
    return this.base + this.profileAt(lx, lz);
  }

  maxTop(): number {
    const p = this.profile;
    switch (p.kind) {
      case 'flat':
        return this.base + p.height;
      case 'wedge':
        return this.base + Math.max(p.from, p.to);
      case 'quarter':
      case 'hip':
        return this.base + p.height;
    }
  }

  normalAt(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    const { lx: px, lz: pz } = this.toLocal(x, z);
    const e = 0.02;
    // Measured a hair in from the ends, so right at the end of a short piece (a ramp built from
    // many: see skatelabPark.ts) the slope's its own, not halved by the top stopping there.
    const lx = Math.max(-this.hx + e, Math.min(this.hx - e, px));
    const lz = Math.max(-this.hz + e, Math.min(this.hz - e, pz));
    const slope = (this.profileAt(lx + e, lz) - this.profileAt(lx - e, lz)) / (2 * e);
    const slopeZ = (this.profileAt(lx, lz + e) - this.profileAt(lx, lz - e)) / (2 * e);
    // Normal in local space is (-slope, 1, -slopeZ); rotate into world.
    out.set(-slope * this.cos + slopeZ * this.sin, 1, -slope * this.sin - slopeZ * this.cos);
    return out.normalize();
  }

  /**
   * Outward push that moves a point just outside the footprint (grown by margin),
   * choosing the shallowest side.
   */
  pushOut(x: number, z: number, margin: number): { x: number; z: number; nx: number; nz: number } {
    const { lx, lz } = this.toLocal(x, z);
    const penX = this.hx + margin - Math.abs(lx);
    const penZ = this.hz + margin - Math.abs(lz);
    let nlx = 0;
    let nlz = 0;
    let olx = lx;
    let olz = lz;
    if (penX < penZ) {
      nlx = Math.sign(lx) || 1;
      olx = nlx * (this.hx + margin + 0.001);
    } else {
      nlz = Math.sign(lz) || 1;
      olz = nlz * (this.hz + margin + 0.001);
    }
    const w = this.toWorld(olx, olz);
    return { x: w.x, z: w.z, nx: nlx * this.cos - nlz * this.sin, nz: nlx * this.sin + nlz * this.cos };
  }

  /** Top edges a skater can grind, as world-space segments. */
  grindSegments(): [THREE.Vector3, THREE.Vector3][] {
    const out: [THREE.Vector3, THREE.Vector3][] = [];
    const corner = (lx: number, lz: number) => {
      const w = this.toWorld(lx, lz);
      return new THREE.Vector3(w.x, this.base + this.profileAt(lx), w.z);
    };
    const linear = this.profile.kind !== 'quarter';
    const both = this.grind === 'long' || this.grind === 'all';
    if ((both || this.grind === 'near') && linear) out.push([corner(-this.hx, -this.hz), corner(this.hx, -this.hz)]);
    if ((both || this.grind === 'far') && linear) out.push([corner(-this.hx, this.hz), corner(this.hx, this.hz)]);
    if (this.grind === 'all' && this.profile.kind === 'flat') {
      out.push([corner(-this.hx, -this.hz), corner(-this.hx, this.hz)]);
      out.push([corner(this.hx, -this.hz), corner(this.hx, this.hz)]);
    }
    if (this.grind === 'lip') {
      out.push([corner(this.hx, -this.hz), corner(this.hx, this.hz)]);
    }
    return out;
  }

  /** Local X positions to sample when meshing the top. */
  private samples(): number[] {
    if (this.profile.kind !== 'quarter') return [-this.hx, this.hx];
    const n = 12;
    const xs: number[] = [];
    for (let i = 0; i <= n; i++) xs.push(-this.hx + (2 * this.hx * i) / n);
    return xs;
  }

  buildGeometry(): THREE.BufferGeometry {
    const positions: number[] = [];
    const colors: number[] = [];
    // Tops a touch lighter and sides darker, so obstacles read against the ground.
    const top = new THREE.Color(this.color).offsetHSL(0, 0, 0.08);
    const side = new THREE.Color(this.color).offsetHSL(0.02, 0, -0.12);
    const dark = new THREE.Color(this.color).offsetHSL(0.03, 0, -0.2);
    const quad = (a: number[], b: number[], c: number[], d: number[], color: THREE.Color) => {
      for (const p of [a, b, c, a, c, d]) {
        const w = this.toWorld(p[0], p[2]);
        positions.push(w.x, p[1], w.z);
        colors.push(color.r, color.g, color.b);
      }
    };
    const xs = this.samples();
    const b = this.base;
    const h = (lx: number) => this.base + this.profileAt(lx);
    const z0 = -this.hz;
    const z1 = this.hz;
    if (this.profile.kind === 'hip') {
      // Two flat faces meeting along the diagonal from the high corner, and the two sides
      // under the high edges (the low ones are at the ground).
      const peak = b + this.profile.height;
      const [x0, x1] = [-this.hx, this.hx];
      quad([x0, peak, z0], [x1, b, z1], [x1, b, z0], [x1, b, z0], top);
      quad([x0, peak, z0], [x0, b, z1], [x1, b, z1], [x1, b, z1], top);
      quad([x1, b, z0], [x0, b, z0], [x0, peak, z0], [x1, b, z0], side);
      quad([x0, b, z0], [x0, b, z1], [x0, b, z1], [x0, peak, z0], dark);
      return this.geometryOf(positions, colors);
    }
    for (let i = 1; i < xs.length; i++) {
      const xa = xs[i - 1];
      const xb = xs[i];
      quad([xa, h(xa), z1], [xb, h(xb), z1], [xb, h(xb), z0], [xa, h(xa), z0], top);
      quad([xa, b, z1], [xb, b, z1], [xb, h(xb), z1], [xa, h(xa), z1], side);
      quad([xb, b, z0], [xa, b, z0], [xa, h(xa), z0], [xb, h(xb), z0], side);
    }
    const x0 = xs[0];
    const x1 = xs[xs.length - 1];
    if (h(x0) > b + 1e-3) quad([x0, b, z0], [x0, b, z1], [x0, h(x0), z1], [x0, h(x0), z0], dark);
    if (h(x1) > b + 1e-3) quad([x1, b, z1], [x1, b, z0], [x1, h(x1), z0], [x1, h(x1), z1], dark);
    return this.geometryOf(positions, colors);
  }

  private geometryOf(positions: number[], colors: number[]): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('pattern', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3).fill(PATTERN[this.pattern]), 1));
    geometry.computeVertexNormals();
    return geometry;
  }
}

function quarterHeight(p: { height: number; radius: number }, fromLip: number): number {
  // Circle of radius r whose bottom is tangent to the ground; the lip sits where the circle reaches p.height.
  const r = p.radius;
  const lipOffset = Math.sqrt(Math.max(0, r * r - (r - p.height) ** 2));
  const u = lipOffset - fromLip;
  if (u <= 0) return 0;
  return r - Math.sqrt(Math.max(0, r * r - u * u));
}
