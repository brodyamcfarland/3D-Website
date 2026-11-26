import * as THREE from 'three';

export type EdgeKind = 'ledge' | 'rail' | 'coping';

export interface GrindEdge {
  id: number;
  a: THREE.Vector3;
  b: THREE.Vector3;
  kind: EdgeKind;
  /** Unit direction a → b. */
  dir: THREE.Vector3;
  length: number;
  /** Connected edge continuing past b / before a, for rails that bend and bowl coping. */
  next: GrindEdge | null;
  prev: GrindEdge | null;
  /**
   * How far to the side of it the grind magnet will still pull you onto it (m); left out, the usual
   * reach. Kept tight where two edges sit close together (a park bench's seat and backrest), so a
   * rider over one is never pulled onto the other, or off the seat between them onto either.
   */
  reach?: number;
}

export interface EdgeHit {
  edge: GrindEdge;
  /** Distance along the edge from a. */
  s: number;
  point: THREE.Vector3;
  /** Horizontal distance from the query point to the edge. */
  horizontal: number;
  /** Query height minus edge height at the closest point. */
  above: number;
}

const CELL = 4;

/** A grid cell's key: a number, not a string, so the many lookups a physics step makes don't allocate. */
export function cellKey(cx: number, cz: number): number {
  return (cx + 0x8000) * 0x10000 + (cz + 0x8000);
}

export class GrindNetwork {
  edges: GrindEdge[] = [];
  private cells = new Map<number, GrindEdge[]>();
  private nextId = 0;

  add(a: THREE.Vector3, b: THREE.Vector3, kind: EdgeKind, reach?: number): GrindEdge | null {
    const length = a.distanceTo(b);
    if (length < 0.05) return null;
    const edge: GrindEdge = {
      id: this.nextId++,
      a: a.clone(),
      b: b.clone(),
      kind,
      dir: b.clone().sub(a).divideScalar(length),
      length,
      next: null,
      prev: null,
      ...(reach === undefined ? {} : { reach }),
    };
    this.edges.push(edge);
    const steps = Math.ceil(length / (CELL * 0.5)) + 1;
    const seen = new Set<number>();
    for (let i = 0; i <= steps; i++) {
      const p = a.clone().lerp(b, i / steps);
      for (const key of this.keysAround(p.x, p.z)) {
        if (seen.has(key)) continue;
        seen.add(key);
        let list = this.cells.get(key);
        if (!list) this.cells.set(key, (list = []));
        list.push(edge);
      }
    }
    return edge;
  }

  /** Takes edges out of the network (a streamed-out part of the map), unlinking them from their neighbours. */
  remove(edges: Set<GrindEdge>): void {
    if (edges.size === 0) return;
    this.edges = this.edges.filter((e) => !edges.has(e));
    for (const [key, list] of this.cells) {
      const kept = list.filter((e) => !edges.has(e));
      if (kept.length) this.cells.set(key, kept);
      else this.cells.delete(key);
    }
    for (const e of edges) {
      if (e.next && !edges.has(e.next)) e.next.prev = null;
      if (e.prev && !edges.has(e.prev)) e.prev.next = null;
    }
  }

  /** Adds a polyline and links consecutive segments. `closed` joins the last point back to the first. */
  addPolyline(points: THREE.Vector3[], kind: EdgeKind, closed = false, reach?: number): GrindEdge[] {
    const made: GrindEdge[] = [];
    const count = closed ? points.length : points.length - 1;
    for (let i = 0; i < count; i++) {
      const e = this.add(points[i], points[(i + 1) % points.length], kind, reach);
      if (e) made.push(e);
    }
    for (let i = 1; i < made.length; i++) link(made[i - 1], made[i]);
    if (closed && made.length > 2) link(made[made.length - 1], made[0]);
    return made;
  }

  /**
   * Links a chain of edges (an addPolyline's) to chains already there that end exactly where it
   * starts and start exactly where it ends: one rail built in pieces, a chunk of the map at a time
   * (the chairlift's cable), grinds straight on through the joins.
   */
  joinEnds(chain: GrindEdge[]): void {
    const first = chain[0];
    const last = chain[chain.length - 1];
    if (!first || !last) return;
    const near = (p: THREE.Vector3) => this.cells.get(cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL))) ?? [];
    const start = near(first.a).find((e) => e !== last && !e.next && e.kind === first.kind && e.b.distanceToSquared(first.a) < 1e-6);
    if (start && !first.prev) link(start, first);
    const end = near(last.b).find((e) => e !== first && !e.prev && e.kind === last.kind && e.a.distanceToSquared(last.b) < 1e-6);
    if (end && !last.next) link(last, end);
  }

  private keysAround(x: number, z: number): number[] {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    const keys: number[] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) keys.push(cellKey(cx + dx, cz + dz));
    return keys;
  }

  /** Every edge within `maxHorizontal` of the point, closest first. */
  within(p: THREE.Vector3, maxHorizontal: number): EdgeHit[] {
    const list = this.cells.get(cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL)));
    if (!list) return [];
    // Measured first, and a hit made only for the edges near enough (most in a cell aren't).
    const hits: EdgeHit[] = [];
    for (const edge of list) if (horizontalTo(edge, p) <= maxHorizontal) hits.push(closestOnEdge(edge, p));
    return hits.sort((a, b) => a.horizontal - b.horizontal);
  }

  /** Closest edge within `maxHorizontal` of the point. */
  nearest(p: THREE.Vector3, maxHorizontal: number, filter?: (e: GrindEdge) => boolean): EdgeHit | null {
    const list = this.cells.get(cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL)));
    if (!list) return null;
    let best: EdgeHit | null = null;
    for (const edge of list) {
      if (filter && !filter(edge)) continue;
      if (horizontalTo(edge, p) > maxHorizontal) continue;
      const hit = closestOnEdge(edge, p);
      if (hit.horizontal > maxHorizontal) continue;
      if (!best || hit.horizontal + Math.abs(hit.above) * 0.5 < best.horizontal + Math.abs(best.above) * 0.5) best = hit;
    }
    return best;
  }
}

function link(a: GrindEdge, b: GrindEdge): void {
  a.next = b;
  b.prev = a;
}

/** Where along the edge (0..1) is closest to p, in the horizontal plane. */
function closestT(edge: GrindEdge, p: THREE.Vector3): number {
  const abx = edge.b.x - edge.a.x;
  const abz = edge.b.z - edge.a.z;
  const len2 = abx * abx + abz * abz;
  if (len2 < 1e-6) return 0;
  const t = ((p.x - edge.a.x) * abx + (p.z - edge.a.z) * abz) / len2;
  return Math.max(0, Math.min(1, t));
}

/** closestOnEdge's `horizontal`, worked out the same way, without making a hit. */
function horizontalTo(edge: GrindEdge, p: THREE.Vector3): number {
  const t = closestT(edge, p);
  // As Vector3.lerp does it.
  const x = edge.a.x + (edge.b.x - edge.a.x) * t;
  const z = edge.a.z + (edge.b.z - edge.a.z) * t;
  return Math.hypot(p.x - x, p.z - z);
}

/** Closest point measured in the horizontal plane, so height is judged separately. */
export function closestOnEdge(edge: GrindEdge, p: THREE.Vector3): EdgeHit {
  const t = closestT(edge, p);
  const point = edge.a.clone().lerp(edge.b, t);
  return {
    edge,
    s: t * edge.length,
    point,
    horizontal: Math.hypot(p.x - point.x, p.z - point.z),
    above: p.y - point.y,
  };
}

export function pointOnEdge(edge: GrindEdge, s: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.copy(edge.a).addScaledVector(edge.dir, Math.max(0, Math.min(edge.length, s)));
}
