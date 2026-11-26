import * as THREE from 'three';
import { Terrain } from './terrain';
import { Solid } from './solids';
import { cellKey, GrindNetwork } from './grind';
import type { PropField } from './props';

/** 'fall' is the street far below a rooftop: landing there bails and respawns. */
export type Surface = 'concrete' | 'wood' | 'sand' | 'water' | 'fall' | 'snow';

export interface Zone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  surface: Surface;
}

export interface GroundHit {
  height: number;
  normal: THREE.Vector3;
  solid: Solid | null;
  surface: Surface;
}

export interface WallHit {
  x: number;
  z: number;
  normal: THREE.Vector3;
  solid: Solid;
}

/** Height a skater rolls straight up without it counting as a wall (curbs, lips). */
export const STEP_UP = 0.22;
/** Height of the skater's body, used so overhead solids like awnings don't block. */
export const BODY_HEIGHT = 1.8;

const CELL = 8;
/** What solidsNear returns where there are none: shared, so an empty cell allocates nothing. */
const NO_SOLIDS: readonly Solid[] = [];

/**
 * Somewhere locals hang out (see npc/bots.ts): stood or sat at `pos`, facing `facing` (level). Gone
 * with its `anchor` (what it's at: a stall's table, a café table) when that's taken away.
 */
export interface Hangout {
  pos: THREE.Vector3;
  facing: THREE.Vector3;
  pose: 'stand' | 'sit';
  anchor: Solid;
}

export class World {
  terrain = new Terrain();
  solids: Solid[] = [];
  grinds = new GrindNetwork();
  zones: Zone[] = [];
  spawn = new THREE.Vector3();
  spawnHeading = new THREE.Vector3(1, 0, 0);
  group = new THREE.Group();
  /** Scenery that's only there when it snows (snowbanks, drifts): shown and hidden with the weather. */
  snowOnly: THREE.Group | null = null;
  /** Where locals hang out: behind a stall and in front of it, at a café table (see Hangout). */
  hangouts: Hangout[] = [];
  /** Lamp bulb positions, lit by the renderer. */
  lamps: THREE.Vector3[] = [];
  /** Bumped whenever lamps are added or removed after the world is first shown (streamed maps). */
  lampsVersion = 0;
  /** Live props (cones, bins, signs, pigeons), when the map has any. Its group lives in `group`. */
  props: PropField | null = null;
  /** Shallow water you ride through (the LA River's low-flow): its surface height at x, z, or null where it's dry. Splashes off the wheels (see render/splash.ts). */
  water: ((x: number, z: number) => number | null) | null = null;
  /** Whether something at (x, y, z) is clearing a gap you jump (Skatelab's mega ramp), for the missions: see MissionFrame.overGap. */
  gap: ((x: number, z: number, y: number) => boolean) | null = null;
  /** What a bail is called when you go down a 'fall' surface: off a roof, or (Everest) into a crevasse. */
  fallName = 'Fell off the roof';
  /**
   * A soft top speed on the ground (m/s), where a map has drops so big they'd otherwise run away
   * (Skatelab, stepping down forever): over it, speed bleeds off quickly, the further over the
   * quicker. Never in the air. None (the usual drag only) when null.
   */
  speedLimit: number | null = null;
  /**
   * Whether rain and snow are kept off a point (x, y, z): under a roof (Skatelab's hall, all but
   * its open skylights). Called for every drop and flake each frame, so it's kept cheap. Open sky
   * everywhere when null.
   */
  shelter: ((x: number, y: number, z: number) => boolean) | null = null;
  /** Whether the chase camera eases back and up onto the landing on long, high airs (Skatelab's mega ramp): see ChaseCamera.bigAir. */
  bigAirCamera = false;
  bounds = { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
  private cells = new Map<number, Solid[]>();

  addSolid(solid: Solid): Solid {
    this.solids.push(solid);
    const r = solid.reach;
    for (let cx = Math.floor((solid.x - r) / CELL); cx <= Math.floor((solid.x + r) / CELL); cx++) {
      for (let cz = Math.floor((solid.z - r) / CELL); cz <= Math.floor((solid.z + r) / CELL); cz++) {
        const key = cellKey(cx, cz);
        let list = this.cells.get(key);
        if (!list) this.cells.set(key, (list = []));
        list.push(solid);
      }
    }
    return solid;
  }

  /** Takes solids out of the world (a streamed-out part of the map). */
  removeSolids(solids: Set<Solid>): void {
    if (solids.size === 0) return;
    this.solids = this.solids.filter((s) => !solids.has(s));
    if (this.hangouts.length) this.hangouts = this.hangouts.filter((h) => !solids.has(h.anchor));
    for (const [key, list] of this.cells) {
      const kept = list.filter((s) => !solids.has(s));
      if (kept.length) this.cells.set(key, kept);
      else this.cells.delete(key);
    }
  }

  solidsNear(x: number, z: number): readonly Solid[] {
    return this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? NO_SOLIDS;
  }

  surfaceAt(x: number, z: number): Surface {
    // Later zones win, so the generator paints broad areas first and details after.
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const zone = this.zones[i];
      if (x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ) return zone.surface;
    }
    return 'sand';
  }

  /**
   * Just the height groundAt would give (the same surface, chosen the same way), without
   * working out its slope or what it's made of: for things that only need to sit on it.
   */
  heightAt(x: number, z: number, y: number): number {
    let height = this.terrain.height(x, z);
    for (const solid of this.solidsNear(x, z)) {
      if (!solid.ground || !solid.contains(x, z)) continue;
      const top = solid.topAt(x, z);
      if (top > y + STEP_UP || top <= height) continue;
      height = top;
    }
    return height;
  }

  /**
   * Highest surface under the point that a skater at height `y` could be standing on:
   * terrain, or any solid top no more than STEP_UP above them.
   */
  groundAt(x: number, z: number, y: number, out?: GroundHit): GroundHit {
    const hit = out ?? { height: 0, normal: new THREE.Vector3(), solid: null, surface: 'concrete' as Surface };
    hit.height = this.terrain.height(x, z);
    hit.solid = null;
    for (const solid of this.solidsNear(x, z)) {
      if (!solid.ground || !solid.contains(x, z)) continue;
      const top = solid.topAt(x, z);
      if (top > y + STEP_UP || top <= hit.height) continue;
      hit.height = top;
      hit.solid = solid;
    }
    if (hit.solid) {
      hit.solid.normalAt(x, z, hit.normal);
      hit.surface = hit.solid.surface ?? (hit.solid.base > 0.3 || hit.solid.profile.kind !== 'flat' ? 'concrete' : this.surfaceAtSolid(hit.solid));
    } else {
      this.terrain.normal(x, z, hit.normal);
      hit.surface = this.surfaceAt(x, z);
    }
    return hit;
  }

  private surfaceAtSolid(solid: Solid): Surface {
    return solid.color === WOOD ? 'wood' : 'concrete';
  }

  /**
   * Stops a skater (feet at y, radius r) moving from `from` to `to` walking into
   * the side of a solid. Entering a footprint is only a wall when its top there is
   * more than STEP_UP above the feet; moving within one never is, so curved tops ride smoothly.
   */
  collide(from: THREE.Vector3, to: THREE.Vector3, radius: number): WallHit | null {
    let result: WallHit | null = null;
    for (let pass = 0; pass < 3; pass++) {
      let hit: WallHit | null = null;
      for (const solid of this.solidsNear(to.x, to.z)) {
        if (solid.base > to.y + BODY_HEIGHT || solid.maxTop() <= to.y + STEP_UP) continue;
        if (!solid.contains(to.x, to.z, radius)) continue;
        if (solid.contains(from.x, from.z, radius) && solid.topAt(from.x, from.z) <= from.y + STEP_UP) continue;
        // Height of the top at the point of entry decides whether it's a wall.
        const probe = solid.pushOut(to.x, to.z, 0);
        const entryTop = solid.topAt(probe.x - probe.nx * 0.01, probe.z - probe.nz * 0.01);
        if (entryTop <= to.y + STEP_UP && solid.base <= to.y + STEP_UP) continue;
        const out = solid.pushOut(to.x, to.z, radius);
        hit = { x: out.x, z: out.z, normal: new THREE.Vector3(out.nx, 0, out.nz), solid };
        break;
      }
      if (!hit) break;
      to.x = hit.x;
      to.z = hit.z;
      result = hit;
    }
    return result;
  }
}

/** Colour used for wooden surfaces (boardwalk, pier), so ground queries can report them. */
export const WOOD = 0x9a6b43;
