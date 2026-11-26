import * as THREE from 'three';

/**
 * Terrain is a continuous height function: flat ground at y=0 with bowls and a
 * snake run dug into it and pyramids raised from it. Being continuous, it never
 * acts as a wall; walls come from solids.
 */

/** Steepest angle a transition reaches at its lip. Kept below vert so the height field stays single-valued. */
const LIP_ANGLE = (72 * Math.PI) / 180;
const LIP_RISE = 1 - Math.cos(LIP_ANGLE);

/** Height of a transition of the given depth, `inward` metres in from its lip. 0 at the lip, -depth on the floor. */
export function transitionHeight(depth: number, inward: number): number {
  if (inward <= 0) return 0;
  const radius = depth / LIP_RISE;
  const width = radius * Math.sin(LIP_ANGLE);
  if (inward >= width) return -depth;
  const u = width - inward;
  return -depth + radius - Math.sqrt(radius * radius - u * u);
}

export function transitionWidth(depth: number): number {
  return (depth / LIP_RISE) * Math.sin(LIP_ANGLE);
}

export interface TerrainFeature {
  /** Axis-aligned bounds used to skip features cheaply. */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Height offset at a point; 0 where the feature doesn't reach. */
  height(x: number, z: number): number;
  /** Negative features are dug in (combined with min), positive ones raised (combined with max). */
  sunk: boolean;
}

export class Bowl implements TerrainFeature {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  sunk = true;

  constructor(
    public cx: number,
    public cz: number,
    public radius: number,
    public depth: number,
  ) {
    this.minX = cx - radius;
    this.maxX = cx + radius;
    this.minZ = cz - radius;
    this.maxZ = cz + radius;
  }

  height(x: number, z: number): number {
    const r = Math.hypot(x - this.cx, z - this.cz);
    return transitionHeight(this.depth, this.radius - r);
  }
}

/** A winding channel that deepens along its path, like Venice's snake run. */
export class SnakeRun implements TerrainFeature {
  minX = Infinity;
  maxX = -Infinity;
  minZ = Infinity;
  maxZ = -Infinity;
  sunk = true;
  private lengths: number[] = [0];

  constructor(
    public path: THREE.Vector2[],
    public halfWidth: number,
    public startDepth: number,
    public endDepth: number,
  ) {
    for (let i = 1; i < path.length; i++) {
      this.lengths.push(this.lengths[i - 1] + path[i].distanceTo(path[i - 1]));
    }
    for (const p of path) {
      this.minX = Math.min(this.minX, p.x - halfWidth);
      this.maxX = Math.max(this.maxX, p.x + halfWidth);
      this.minZ = Math.min(this.minZ, p.y - halfWidth);
      this.maxZ = Math.max(this.maxZ, p.y + halfWidth);
    }
  }

  get length(): number {
    return this.lengths[this.lengths.length - 1];
  }

  /** Distance from the path centreline and normalised position along it. */
  closest(x: number, z: number): { distance: number; t: number } {
    let best = Infinity;
    let bestT = 0;
    for (let i = 1; i < this.path.length; i++) {
      const a = this.path[i - 1];
      const b = this.path[i];
      const abx = b.x - a.x;
      const abz = b.y - a.y;
      const len2 = abx * abx + abz * abz;
      const s = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.y) * abz) / len2)) : 0;
      const px = a.x + abx * s;
      const pz = a.y + abz * s;
      const d = Math.hypot(x - px, z - pz);
      if (d < best) {
        best = d;
        bestT = (this.lengths[i - 1] + s * Math.sqrt(len2)) / this.length;
      }
    }
    return { distance: best, t: bestT };
  }

  depthAt(t: number): number {
    return this.startDepth + (this.endDepth - this.startDepth) * t;
  }

  height(x: number, z: number): number {
    const { distance, t } = this.closest(x, z);
    return transitionHeight(this.depthAt(t), this.halfWidth - distance);
  }
}

/** Flat-topped pyramid with sloped sides. */
export class Pyramid implements TerrainFeature {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  sunk = false;

  constructor(
    public cx: number,
    public cz: number,
    public halfSize: number,
    public topHalfSize: number,
    public tall: number,
  ) {
    this.minX = cx - halfSize;
    this.maxX = cx + halfSize;
    this.minZ = cz - halfSize;
    this.maxZ = cz + halfSize;
  }

  height(x: number, z: number): number {
    const m = Math.max(Math.abs(x - this.cx), Math.abs(z - this.cz));
    if (m >= this.halfSize) return 0;
    if (m <= this.topHalfSize) return this.tall;
    return (this.tall * (this.halfSize - m)) / (this.halfSize - this.topHalfSize);
  }
}

export class Terrain {
  features: TerrainFeature[] = [];
  /**
   * The ground's own level, where it isn't flat at 0: Skatelab's floor stepping down the hall
   * tier by tier (see world/skatelab.ts). Features are dug into and raised from it.
   */
  base: ((x: number, z: number) => number) | null = null;

  add<T extends TerrainFeature>(feature: T): T {
    this.features.push(feature);
    return feature;
  }

  height(x: number, z: number): number {
    let sunk = 0;
    let raised = 0;
    for (const f of this.features) {
      if (x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ) continue;
      const h = f.height(x, z);
      if (f.sunk) sunk = Math.min(sunk, h);
      else raised = Math.max(raised, h);
    }
    return (this.base ? this.base(x, z) : 0) + sunk + raised;
  }

  normal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    const e = 0.03;
    const dx = this.height(x + e, z) - this.height(x - e, z);
    const dz = this.height(x, z + e) - this.height(x, z - e);
    return out.set(-dx, 2 * e, -dz).normalize();
  }
}
