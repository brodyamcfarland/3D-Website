import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Solid, type SolidOptions } from './solids';
import { PATTERN, pixelMaterial, type PatternName } from '../render/materials';
import type { EdgeKind } from './grind';
import { World, WOOD, type Surface } from './world';
import { OVERLAY_OFFSET } from './overlay';

/** Golden-hour colours shared by every map. */
export const PALETTE = {
  sand: 0xf0d49a,
  sandDark: 0xd9b980,
  concrete: 0xcdc3d3,
  concreteDark: 0xa89cb4,
  boardwalk: 0xdcc7b4,
  bikePath: 0x6d6865,
  paint: 0xf4ead0,
  paintYellow: 0xf2c94c,
  ocean: 0x2c7db0,
  oceanLight: 0x5aaed6,
  foam: 0xf3f7f7,
  wood: WOOD,
  woodDark: 0x6e4a2e,
  metal: 0x9aa3ad,
  metalDark: 0x5b636b,
  coping: 0xe0e0dc,
  bowl: 0xb9aec8,
  bowlDeep: 0x9d90b3,
  palmTrunk: 0x8b6b47,
  palmLeaf: 0x3e8e3c,
  palmLeafLight: 0x5bab45,
  court: 0x3f7f63,
  courtLine: 0xf4f1e6,
  red: 0xd9534f,
  lifeguard: 0x6ec3e8,
  buildings: [0xf4a6a6, 0xf7d08a, 0x9ad0c2, 0xa3b8f0, 0xf2c1e0, 0xe8e2d0, 0x8fd694, 0xffb07c, 0xc9a7e8, 0xf0e68c],
  murals: [0xe63946, 0xf4a261, 0x2a9d8f, 0x264653, 0xe9c46a, 0x8338ec, 0xff006e, 0x3a86ff, 0x06d6a0, 0xffbe0b],
} as const;

const tmpColor = new THREE.Color();
/** Colours already turned from hex to linear (THREE.Color does it the slow way, every time): there are only so many. */
const linearOf = new Map<number, [number, number, number]>();

/** tmpColor set to `hex`, as setHex would. */
function toColor(hex: number): THREE.Color {
  let c = linearOf.get(hex);
  if (!c) {
    tmpColor.setHex(hex);
    c = [tmpColor.r, tmpColor.g, tmpColor.b];
    if (linearOf.size >= 4096) linearOf.clear();
    linearOf.set(hex, c);
  }
  tmpColor.r = c[0];
  tmpColor.g = c[1];
  tmpColor.b = c[2];
  return tmpColor;
}

/** Adds a per-vertex colour and pixel pattern, non-indexed so everything merges and shades flat. */
export function paint(geometry: THREE.BufferGeometry, color: number, pattern: PatternName | number = 'plain'): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  toColor(color);
  const count = g.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('pattern', new THREE.BufferAttribute(new Float32Array(count).fill(typeof pattern === 'number' ? pattern : PATTERN[pattern]), 1));
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'color' && name !== 'normal' && name !== 'pattern') g.deleteAttribute(name);
  }
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  return g;
}

let unitBoxCache: { position: Float32Array; normal: Float32Array } | null = null;

/** A 1 m box's corners and normals, unindexed, as BoxGeometry lays them out (see Builder.box). */
function unitBox(): NonNullable<typeof unitBoxCache> {
  if (!unitBoxCache) {
    const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    unitBoxCache = { position: g.getAttribute('position').array as Float32Array, normal: g.getAttribute('normal').array as Float32Array };
  }
  return unitBoxCache;
}

/** A shape's corners and normals, unindexed, as paint lays them out: written into the batch moved into place (see DecorBatch.put). */
interface Shape {
  position: Float32Array;
  normal: Float32Array;
}

/**
 * Unit shapes already made (a 1 m cylinder of a given taper and sides, a unit ball), scaled and
 * turned into place as they're written (see DecorBatch.put): the same few come up over and over
 * (palm trunks, poles, rails), at every length, and making a geometry apiece was a good part of a chunk.
 */
const shapeCache = new Map<string, Shape>();
const SHAPE_CACHE_MOST = 256;

function cachedShape(key: string, make: () => THREE.BufferGeometry): Shape {
  let shape = shapeCache.get(key);
  if (!shape) {
    // translate() runs the normals through the same normalising a placed geometry's do.
    const g = make().translate(0, 0, 0).toNonIndexed();
    shape = { position: g.getAttribute('position').array as Float32Array, normal: g.getAttribute('normal').array as Float32Array };
    g.dispose();
    if (shapeCache.size >= SHAPE_CACHE_MOST) shapeCache.clear();
    shapeCache.set(key, shape);
  }
  return shape;
}

/** A 1 m tall cylinder `sides` round, `bottom` in radius at the bottom and `top` at the top (one of them 1), centred on the origin. */
function unitCylinder(top: number, sides: number, bottom = 1): Shape {
  return cachedShape(`cylinder ${sides} ${top} ${bottom}`, () => new THREE.CylinderGeometry(top, bottom, 1, sides));
}

/** A 1 m ball, as a rail's joins have it (see Builder.ball). */
function unitBall(): Shape {
  return cachedShape('ball', () => new THREE.SphereGeometry(1, TUBE_SIDES, 4));
}

/** Scratch for placing shapes (see DecorBatch.put). */
const placeM = new THREE.Matrix4();
const placeS = new THREE.Matrix4();
const placeQ = new THREE.Quaternion();
const placeA = new THREE.Vector3();
const placeB = new THREE.Vector3();
const placeC = new THREE.Vector3();
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);

/** Batch buffers given back by builders done with them (see DecorBatch.giveBack): at most a few. */
const spareBuffers: { position: Float32Array; normal: Float32Array; color: Float32Array; pattern: Float32Array }[] = [];
const SPARE_MOST = 3;

/**
 * Decoration written straight into arrays that grow as it's built, piece after piece (boxes,
 * cylinders, panels), rather than a geometry for each: a chunk of city is many thousands of
 * them, and making a geometry apiece was most of the time a chunk took. Each piece's bounds are
 * kept, so what a billboard hides can still be left out (see Builder.clear).
 */
class DecorBatch {
  position = new Float32Array(0);
  normal = new Float32Array(0);
  color = new Float32Array(0);
  pattern = new Float32Array(0);
  count = 0;
  /** The first vertex of each piece, and its bounds (min x, y, z, max x, y, z). */
  private starts: number[] = [];
  private bounds: number[] = [];

  /** Room for `n` more vertices, as a new piece: where its first goes. */
  open(n: number): number {
    const need = this.count + n;
    if (need > this.pattern.length) {
      // A bigger set of buffers: one a builder before had, if it's big enough, else new ones.
      const spare = spareBuffers.findIndex((s) => s.pattern.length >= need);
      const size = Math.max(need, this.pattern.length * 2, 4096);
      const into = spare >= 0 ? spareBuffers.splice(spare, 1)[0] : { position: new Float32Array(size * 3), normal: new Float32Array(size * 3), color: new Float32Array(size * 3), pattern: new Float32Array(size) };
      into.position.set(this.position.subarray(0, this.count * 3));
      into.normal.set(this.normal.subarray(0, this.count * 3));
      into.color.set(this.color.subarray(0, this.count * 3));
      into.pattern.set(this.pattern.subarray(0, this.count));
      this.giveBack();
      Object.assign(this, into);
    }
    const at = this.count;
    this.count = need;
    this.starts.push(at);
    return at;
  }

  /**
   * `shape` as a piece, moved by `m` (scaled, turned and placed: its normals go through the
   * inverse transpose, as applyMatrix4 would put them), painted `color`.
   */
  put(shape: Shape, m: THREE.Matrix4, color: number, pattern: number): void {
    const n = shape.position.length / 3;
    const at = this.open(n);
    const e = m.elements;
    // The normals' matrix: the inverse transpose of m's upper 3×3 (its cofactors; the scale's left to normalising).
    const a00 = e[0], a01 = e[4], a02 = e[8];
    const a10 = e[1], a11 = e[5], a12 = e[9];
    const a20 = e[2], a21 = e[6], a22 = e[10];
    const c00 = a11 * a22 - a12 * a21, c01 = a12 * a20 - a10 * a22, c02 = a10 * a21 - a11 * a20;
    const c10 = a02 * a21 - a01 * a22, c11 = a00 * a22 - a02 * a20, c12 = a01 * a20 - a00 * a21;
    const c20 = a01 * a12 - a02 * a11, c21 = a02 * a10 - a00 * a12, c22 = a00 * a11 - a01 * a10;
    const sp = shape.position;
    const sn = shape.normal;
    const position = this.position;
    const normal = this.normal;
    for (let i = 0; i < n * 3; i += 3) {
      const o = at * 3 + i;
      const x = sp[i], y = sp[i + 1], z = sp[i + 2];
      position[o] = a00 * x + a01 * y + a02 * z + e[12];
      position[o + 1] = a10 * x + a11 * y + a12 * z + e[13];
      position[o + 2] = a20 * x + a21 * y + a22 * z + e[14];
      const nx = sn[i], ny = sn[i + 1], nz = sn[i + 2];
      const tx = c00 * nx + c01 * ny + c02 * nz;
      const ty = c10 * nx + c11 * ny + c12 * nz;
      const tz = c20 * nx + c21 * ny + c22 * nz;
      const len = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
      normal[o] = tx / len;
      normal[o + 1] = ty / len;
      normal[o + 2] = tz / len;
    }
    this.close(at, color, pattern);
  }

  /**
   * A geometry as a piece, as paint would make it (unindexed; flat normals if it has none), painted
   * `color`. False, and nothing written, for one it can't simply copy (interleaved, morphing).
   */
  add(g: THREE.BufferGeometry, color: number, pattern: number): boolean {
    const pos = g.getAttribute('position') as THREE.BufferAttribute | undefined;
    const nor = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (!pos || pos.itemSize !== 3 || (pos as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute || pos.normalized || g.morphAttributes.position) return false;
    if (nor && (nor.itemSize !== 3 || (nor as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute || nor.normalized)) return false;
    const index = g.index ? g.index.array : null;
    const n = index ? index.length : pos.count;
    if (n === 0) return true;
    const at = this.open(n);
    const sp = pos.array;
    const position = this.position;
    const normal = this.normal;
    for (let k = 0; k < n; k++) {
      const v = (index ? index[k] : k) * 3;
      const o = (at + k) * 3;
      position[o] = sp[v];
      position[o + 1] = sp[v + 1];
      position[o + 2] = sp[v + 2];
      if (nor) {
        normal[o] = nor.array[v];
        normal[o + 1] = nor.array[v + 1];
        normal[o + 2] = nor.array[v + 2];
      }
    }
    if (!nor) {
      // Each triangle's own facing, as computeVertexNormals gives an unindexed geometry.
      for (let k = 0; k + 2 < n; k += 3) {
        const a = (at + k) * 3, b = a + 3, c = a + 6;
        const cbx = position[c] - position[b], cby = position[c + 1] - position[b + 1], cbz = position[c + 2] - position[b + 2];
        const abx = position[a] - position[b], aby = position[a + 1] - position[b + 1], abz = position[a + 2] - position[b + 2];
        let nx = cby * abz - cbz * aby, ny = cbz * abx - cbx * abz, nz = cbx * aby - cby * abx;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;
        for (const o of [a, b, c]) {
          normal[o] = nx;
          normal[o + 1] = ny;
          normal[o + 2] = nz;
        }
      }
    }
    this.close(at, color, pattern);
    return true;
  }

  /**
   * A flat rectangle facing up at height `y`, as a piece: what paint(new PlaneGeometry(...)
   * .rotateX(-PI / 2).translate(...)) makes, vertex for vertex.
   */
  flat(minX: number, maxX: number, minZ: number, maxZ: number, y: number, color: number, pattern: number): void {
    const at = this.open(6);
    const position = this.position;
    const normal = this.normal;
    // The plane's corners (min x, min z) (max x, min z) (min x, max z) (max x, max z) once it's laid flat, as its two triangles 0 2 1, 2 3 1.
    const xs = [minX, minX, maxX, minX, maxX, maxX];
    const zs = [minZ, maxZ, minZ, maxZ, maxZ, minZ];
    for (let k = 0; k < 6; k++) {
      const o = (at + k) * 3;
      position[o] = xs[k];
      position[o + 1] = y;
      position[o + 2] = zs[k];
      normal[o] = 0;
      normal[o + 1] = 1;
      normal[o + 2] = 0;
    }
    this.close(at, color, pattern);
  }

  /** Paints the piece from vertex `at` on (one colour, or `top` on the vertices flagged in `upper`), and notes its bounds. */
  close(at: number, color: number, pattern: number, top = color, upper?: readonly number[]): void {
    toColor(color);
    const { r, g, b } = tmpColor;
    for (let i = at; i < this.count; i++) {
      this.color[i * 3] = r;
      this.color[i * 3 + 1] = g;
      this.color[i * 3 + 2] = b;
      this.pattern[i] = pattern;
    }
    if (upper && top !== color) {
      toColor(top);
      for (const k of upper) {
        const i = at + k;
        this.color[i * 3] = tmpColor.r;
        this.color[i * 3 + 1] = tmpColor.g;
        this.color[i * 3 + 2] = tmpColor.b;
      }
    }
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const p = this.position;
    for (let i = at * 3; i < this.count * 3; i += 3) {
      if (p[i] < x0) x0 = p[i];
      if (p[i] > x1) x1 = p[i];
      if (p[i + 1] < y0) y0 = p[i + 1];
      if (p[i + 1] > y1) y1 = p[i + 1];
      if (p[i + 2] < z0) z0 = p[i + 2];
      if (p[i + 2] > z1) z1 = p[i + 2];
    }
    this.bounds.push(x0, y0, z0, x1, y1, z1);
  }

  /** Everything built, as one geometry, less the pieces wholly inside any of `cleared`; null if there's nothing. */
  take(cleared: THREE.Box3[]): THREE.BufferGeometry | null {
    let keep: number[] | null = null;
    if (cleared.length > 0) {
      keep = [];
      const box = new THREE.Box3();
      for (let k = 0; k < this.starts.length; k++) {
        const o = k * 6;
        box.min.set(this.bounds[o], this.bounds[o + 1], this.bounds[o + 2]);
        box.max.set(this.bounds[o + 3], this.bounds[o + 4], this.bounds[o + 5]);
        if (!cleared.some((c) => c.containsBox(box))) keep.push(k);
      }
    }
    const pieces = keep ?? null;
    const end = (k: number) => (k + 1 < this.starts.length ? this.starts[k + 1] : this.count);
    let count = this.count;
    if (pieces) {
      count = 0;
      for (const k of pieces) count += end(k) - this.starts[k];
    }
    if (count === 0) {
      this.reset();
      return null;
    }
    const out = { position: new Float32Array(count * 3), normal: new Float32Array(count * 3), color: new Float32Array(count * 3), pattern: new Float32Array(count) };
    if (!pieces) {
      out.position.set(this.position.subarray(0, count * 3));
      out.normal.set(this.normal.subarray(0, count * 3));
      out.color.set(this.color.subarray(0, count * 3));
      out.pattern.set(this.pattern.subarray(0, count));
    } else {
      let at = 0;
      for (const k of pieces) {
        const a = this.starts[k];
        const b = end(k);
        out.position.set(this.position.subarray(a * 3, b * 3), at * 3);
        out.normal.set(this.normal.subarray(a * 3, b * 3), at * 3);
        out.color.set(this.color.subarray(a * 3, b * 3), at * 3);
        out.pattern.set(this.pattern.subarray(a, b), at);
        at += b - a;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(out.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(out.normal, 3));
    g.setAttribute('color', new THREE.BufferAttribute(out.color, 3));
    g.setAttribute('pattern', new THREE.BufferAttribute(out.pattern, 1));
    this.reset();
    return g;
  }

  /** Its buffers kept for the next builder (a chunk's batch grows to much the same size every time). */
  private giveBack(): void {
    if (this.pattern.length < 4096) return;
    spareBuffers.push({ position: this.position, normal: this.normal, color: this.color, pattern: this.pattern });
    // Only the biggest few.
    spareBuffers.sort((a, b) => b.pattern.length - a.pattern.length);
    spareBuffers.length = Math.min(spareBuffers.length, SPARE_MOST);
  }

  reset(): void {
    this.giveBack();
    this.position = new Float32Array(0);
    this.normal = new Float32Array(0);
    this.color = new Float32Array(0);
    this.pattern = new Float32Array(0);
    this.count = 0;
    this.starts = [];
    this.bounds = [];
  }
}

/** A ground strip's made in about this long (ms), so a chunk built a piece at a time has small pieces (see stream.ts). */
const PIECE_MS = 0.5;

/** How many columns the next strip should have, the last's `n` having taken `took` ms: about PIECE_MS' worth. */
function nextStrip(n: number, took: number): number {
  return Math.max(1, Math.min(n * 2, Math.round((n * PIECE_MS) / Math.max(took, 0.01))));
}

/** A terrain quad's six corners, as grid steps (i, j) from its first: (0 0) (0 1) (1 1), (0 0) (1 1) (1 0). */
const TERRAIN_CORNERS = [0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0];

/** A quad's two triangles, from its corners a b c d (round counter-clockwise from the front): a b c, a c d. */
const QUAD_ORDER = [0, 1, 2, 0, 2, 3];
/** Which of a panel's six vertices are on its top edge (c and d), for its top colour. */
const QUAD_UPPER = [2, 4, 5];

/**
 * The builder's own pieces one after another in one geometry, as mergeGeometries would put them:
 * they're all unindexed with the same attributes, so it's just copying the arrays end to end.
 * Null for anything else (left to mergeGeometries).
 */
function joined(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  const names = Object.keys(list[0].attributes);
  const sizes = names.map((n) => list[0].getAttribute(n).itemSize);
  let count = 0;
  for (const g of list) {
    if (g.index || Object.keys(g.attributes).length !== names.length || g.morphAttributes.position) return null;
    for (let k = 0; k < names.length; k++) {
      const a = g.getAttribute(names[k]);
      if (!a || a.itemSize !== sizes[k] || !(a.array instanceof Float32Array) || (a as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute || a.normalized) return null;
    }
    count += g.getAttribute(names[0]).count;
  }
  const out = new THREE.BufferGeometry();
  names.forEach((name, k) => {
    const array = new Float32Array(count * sizes[k]);
    let at = 0;
    for (const g of list) {
      const src = g.getAttribute(name).array as Float32Array;
      array.set(src, at);
      at += src.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(array, sizes[k]));
  });
  return out;
}

let materials: { solidMaterial: THREE.Material; overlayMaterial: THREE.Material; groundMaterial: THREE.Material; decalMaterial: THREE.Material } | null = null;

/** One set of materials for every builder, so streamed chunks don't each compile their own. */
function sharedMaterials(): NonNullable<typeof materials> {
  materials ??= {
    solidMaterial: pixelMaterial({ side: THREE.DoubleSide }),
    // What lies on another solid's face (see Builder.over): nudged toward the camera, so it wins out however far off.
    overlayMaterial: pixelMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: OVERLAY_OFFSET.factor, polygonOffsetUnits: OVERLAY_OFFSET.units }),
    groundMaterial: pixelMaterial({ polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }),
    // Paint doesn't write depth: drawn after the ground (see finishPieces), one mark over another
    // goes in the order they were built, rather than flickering wherever they overlap.
    decalMaterial: pixelMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false }),
  };
  return materials;
}

/** Rails are round pipes this thick; the grind line runs down their middle. */
export const RAIL_RADIUS = 0.04;
/** A rail bent less than this (radians, about 12 degrees) at a joint needs no ball to close it (see Builder.pipe). */
const PIPE_BALL_BEND = 0.2;
const pipeA = new THREE.Vector3();
const pipeB = new THREE.Vector3();
const POST_RADIUS = 0.03;
const TUBE_SIDES = 8;
/** Posts stand this far in from a rail's ends, never right at the tip. */
const POST_INSET = 0.3;
/** Ledge trim: its size into the ledge, and how far it sits proud of the faces. */
const TRIM_SIZE = 0.05;
const TRIM_PROUD = 0.004;

/**
 * Where posts stand under a rail: in from each end, at every bend (if `bends`), and between
 * them so no span is longer than `spacing`. A rail too short for two gets one in the middle.
 */
export function postSpots(points: THREE.Vector3[], spacing = 3, bends = true, inset = POST_INSET): THREE.Vector3[] {
  const along: number[] = [0];
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + points[i].distanceTo(points[i - 1]));
  const total = along[along.length - 1];
  const at = (s: number): THREE.Vector3 => {
    let i = 1;
    while (i < points.length - 1 && along[i] < s) i++;
    const seg = along[i] - along[i - 1];
    return points[i - 1].clone().lerp(points[i], seg > 0 ? (s - along[i - 1]) / seg : 0);
  };
  if (total < 1e-3) return [];
  if (total < inset * 2 + 0.4) return [at(total / 2)];
  const anchors = [inset, total - inset];
  if (bends) for (let i = 1; i < points.length - 1; i++) if (along[i] > inset + 0.3 && along[i] < total - inset - 0.3) anchors.push(along[i]);
  anchors.sort((a, b) => a - b);
  const spots: number[] = [anchors[0]];
  for (let i = 1; i < anchors.length; i++) {
    const gap = anchors[i] - anchors[i - 1];
    const n = Math.ceil(gap / spacing - 1e-6);
    for (let k = 1; k <= n; k++) spots.push(anchors[i - 1] + (gap * k) / n);
  }
  return spots.map(at);
}

/** A local frame for placing a spot: +X is the spot's main direction, heights are above `y`. */
export class Frame {
  constructor(
    public x: number,
    public z: number,
    public yaw = 0,
    public y = 0,
  ) {}

  point(lx: number, lz: number): { x: number; z: number } {
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    return { x: this.x + lx * c - lz * s, z: this.z + lx * s + lz * c };
  }

  v3(lx: number, y: number, lz: number): THREE.Vector3 {
    const p = this.point(lx, lz);
    return new THREE.Vector3(p.x, this.y + y, p.z);
  }
}

/** A strip (see Builder.strip) thinner than this (m) casts no shadow: under two of the sun's shadow texels on high quality. */
export const THIN_STRIP = 0.04;

export class Builder {
  private solidGeometry: THREE.BufferGeometry[] = [];
  private decorGeometry: THREE.BufferGeometry[] = [];
  private groundGeometry: THREE.BufferGeometry[] = [];
  private decalGeometry: THREE.BufferGeometry[] = [];
  /** Boxes, cylinders and panels, written straight in (see DecorBatch). */
  private batch = new DecorBatch();
  /** Flat ground patches and painted markings, written straight in the same way (see flat). */
  private groundBatch = new DecorBatch();
  /** Rail pipes and posts: too thin to take the sun's shadow (its offset goes right through them, striping them), so they only cast it. */
  private railBatch = new DecorBatch();
  private railGeometry: THREE.BufferGeometry[] = [];
  private decalBatch = new DecorBatch();
  /** What lies on another solid's face (see over), drawn a nudge nearer so it never flickers against it. */
  private overlayBatch = new DecorBatch();
  private overlayGeometry: THREE.BufferGeometry[] = [];
  /**
   * Wires, strings and thin bars (see strip), thinner than THIN_STRIP: they cast no shadow. Their
   * shadow is narrower than the shadow map's texels, so it came out on the ground as a broken
   * line of dashes and steps, crawling as you rode under them.
   */
  private thinBatch = new DecorBatch();
  private thinGeometry: THREE.BufferGeometry[] = [];
  /** Where decoration's left out (see clear). */
  private cleared: THREE.Box3[] = [];

  /** Everything built goes into `group`: the world's own, or a streamed chunk's. */
  constructor(
    public world: World,
    public group: THREE.Group = world.group,
  ) {}

  // ----------------------------------------------------------- physical

  /** Places a solid in a frame: lx/lz and yaw are relative to the frame. */
  /** A solid; `draw` false leaves it undrawn (something smooth is drawn over it instead). */
  solid(frame: Frame, o: Omit<SolidOptions, 'x' | 'z'> & { lx: number; lz: number }, draw = true): Solid {
    const p = frame.point(o.lx, o.lz);
    const solid = new Solid({ ...o, x: p.x, z: p.z, yaw: frame.yaw + (o.yaw ?? 0), base: frame.y + (o.base ?? 0) });
    this.world.addSolid(solid);
    if (draw) this.solidGeometry.push(solid.buildGeometry());
    for (const [a, b] of solid.grindSegments()) {
      this.world.grinds.add(a, b, 'ledge');
      this.edgeTrim(a, b, p.x, p.z, solid.edgeColor);
    }
    return solid;
  }

  /** A grindable rail through the given points, with posts down to `postBase`. */
  rail(points: THREE.Vector3[], color: number = PALETTE.metal, posts = true, postBase = 0, kind: EdgeKind = 'rail'): void {
    this.world.grinds.addPolyline(points, kind);
    this.pipe(points, color);
    if (!posts) return;
    for (const p of postSpots(points)) this.post(p, postBase);
  }

  /** A round pipe through the points, with a ball at each bend so the joins stay closed. */
  pipe(points: THREE.Vector3[], color: number, radius = RAIL_RADIUS): void {
    for (let i = 1; i < points.length; i++) this.tube(points[i - 1], points[i], color, radius);
    // A ball only where the bend's sharp enough to open a gap you'd see (a pipe this thin bent a
    // few degrees opens a few millimetres): a smooth curve's many gentle joints go without.
    for (let i = 1; i < points.length - 1; i++) {
      const bend = pipeA.subVectors(points[i], points[i - 1]).angleTo(pipeB.subVectors(points[i + 1], points[i]));
      if (bend > PIPE_BALL_BEND) this.ball(points[i], color, radius);
    }
  }

  /** A ball closing the join where two pipes meet. */
  ball(p: THREE.Vector3, color: number, radius = RAIL_RADIUS): void {
    placeM.makeScale(radius, radius, radius).setPosition(p.x, p.y, p.z);
    this.batch.put(unitBall(), placeM, color, PATTERN.plain);
  }

  /** A round post from `base` up into the middle of the rail at `p`, so its top is hidden. */
  post(p: THREE.Vector3, base: number, color: number = PALETTE.metalDark): void {
    const h = p.y - base;
    if (h <= 0.05) return;
    const batch = this.batch;
    this.batch = this.railBatch;
    this.cylinder(p.x, base, p.z, POST_RADIUS, h, color, TUBE_SIDES);
    this.batch = batch;
  }

  /** Round bar along a segment: rail pipes, legs. */
  tube(a: THREE.Vector3, b: THREE.Vector3, color: number, radius = RAIL_RADIUS): void {
    const len = a.distanceTo(b);
    if (len < 1e-3) return;
    // (What a CylinderGeometry(radius, radius, len) turned onto a b and moved to its middle makes.)
    const dir = placeA.subVectors(b, a).normalize();
    placeQ.setFromUnitVectors(Y_AXIS, dir);
    placeM.compose(placeB.addVectors(a, b).multiplyScalar(0.5), placeQ, placeC.set(radius, len, radius));
    this.railBatch.put(unitCylinder(1, TUBE_SIDES), placeM, color, PATTERN.plain);
  }

  /**
   * Angle iron set flush into a ledge's edge: its top lies level with the ledge top and its face
   * with the side (a hair proud of both so it draws over them), so the surface stays flat.
   */
  edgeTrim(a: THREE.Vector3, b: THREE.Vector3, centerX: number, centerZ: number, color: number): void {
    const len = a.distanceTo(b);
    if (len < 1e-3) return;
    const along = b.clone().sub(a).normalize();
    // Out of the ledge, level and square to the edge.
    const out = new THREE.Vector3(-along.z, 0, along.x);
    if (out.lengthSq() < 1e-6) return;
    out.normalize();
    const mid = a.clone().add(b).multiplyScalar(0.5);
    if (out.x * (mid.x - centerX) + out.z * (mid.z - centerZ) < 0) out.negate();
    // Square to the edge (it may slope), and a right-handed side axis; `s` turns that one outward.
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(along, -along.y).normalize();
    const side = new THREE.Vector3().crossVectors(along, up);
    const s = side.dot(out) > 0 ? 1 : -1;
    // A box len × TRIM_SIZE × TRIM_SIZE, set in by the trim's offset, turned onto the edge and moved to its middle.
    placeM.makeBasis(along, up, side).setPosition(mid);
    placeS.makeScale(len, TRIM_SIZE, TRIM_SIZE).setPosition(0, TRIM_PROUD - TRIM_SIZE / 2, s * (TRIM_PROUD - TRIM_SIZE / 2));
    // Over the ledge's own faces, a hair proud of them: drawn over them however far off.
    this.overlayBatch.put(unitBox(), placeM.multiply(placeS), color, PATTERN.plain);
  }

  /** Thin box along a segment: bars, wires, painted lines. */
  strip(a: THREE.Vector3, b: THREE.Vector3, color: number, thickness: number): void {
    const len = a.distanceTo(b);
    if (len < 1e-3) return;
    // (What a BoxGeometry(len, thickness, thickness) turned onto a b and moved to its middle makes.)
    const dir = placeA.subVectors(b, a).normalize();
    placeQ.setFromUnitVectors(X_AXIS, dir);
    placeM.compose(placeB.addVectors(a, b).multiplyScalar(0.5), placeQ, placeC.set(len, thickness, thickness));
    (thickness < THIN_STRIP ? this.thinBatch : this.batch).put(unitBox(), placeM, color, PATTERN.plain);
  }

  /** Flat ground patch with a surface type for physics. */
  zone(minX: number, maxX: number, minZ: number, maxZ: number, surface: Surface, color: number, y = 0, pattern?: PatternName): void {
    this.world.zones.push({ minX, maxX, minZ, maxZ, surface });
    const fallback: Record<Surface, PatternName> = { sand: 'sand', concrete: 'concrete', wood: 'planks', water: 'plain', fall: 'asphalt', snow: 'sand' };
    this.groundPlane(minX, maxX, minZ, maxZ, color, y, pattern ?? fallback[surface]);
  }

  groundPlane(minX: number, maxX: number, minZ: number, maxZ: number, color: number, y = 0, pattern: PatternName = 'concrete'): void {
    this.groundBatch.flat(minX, maxX, minZ, maxZ, y, color, PATTERN[pattern]);
  }

  /** Painted marking lying just above the ground. */
  decal(minX: number, maxX: number, minZ: number, maxZ: number, color: number, y = 0): void {
    this.decalBatch.flat(minX, maxX, minZ, maxZ, y + 0.01, color, PATTERN.plain);
  }

  /**
   * Ground following the terrain over a grid `step` apart, coloured by `colorAt`. Where a block of
   * `coarse` × `coarse` cells is all level ground it's drawn as one quad, so a fine grid (sharp
   * bowl lips) costs little over the flat deck round them.
   */
  terrainMesh(minX: number, maxX: number, minZ: number, maxZ: number, step: number, colorAt: (x: number, z: number, y: number) => number, coarse = 1): void {
    const pieces = this.terrainMeshPieces(minX, maxX, minZ, maxZ, step, colorAt, coarse);
    while (!pieces.next().done);
  }

  /**
   * terrainMesh a strip of blocks at a time (a fine grid's many thousand heights are a good few
   * milliseconds), yielding after each: for a chunk built a piece at a time (see stream.ts).
   */
  *terrainMeshPieces(minX: number, maxX: number, minZ: number, maxZ: number, step: number, colorAt: (x: number, z: number, y: number) => number, coarse = 1): Generator<void> {
    const nx = Math.ceil((maxX - minX) / step / coarse) * coarse;
    const nz = Math.ceil((maxZ - minZ) / step / coarse) * coarse;
    // Every grid point's height, worked out a column at a time as the strips come to it.
    const heights = new Float64Array((nx + 1) * (nz + 1));
    const known = new Uint8Array(nx + 1);
    const vx = (i: number) => minX + (i * (maxX - minX)) / nx;
    const vz = (j: number) => minZ + (j * (maxZ - minZ)) / nz;
    const column = (i: number) => {
      if (known[i]) return;
      known[i] = 1;
      const x = vx(i);
      for (let j = 0; j <= nz; j++) heights[j * (nx + 1) + i] = this.world.terrain.height(x, vz(j));
    };
    const at = (i: number, j: number) => heights[j * (nx + 1) + i];
    // Strips of blocks, as many as are made in about PIECE_MS.
    let blocks = 2;
    for (let si = 0, end = 0; si < nx; si = end) {
      const began = performance.now();
      end = Math.min(nx, si + blocks * coarse);
      for (let i = si; i <= end; i++) column(i);
      const positions: number[] = [];
      const colors: number[] = [];
      /** One quad from grid corner (i, j) to (i + n, j + n). */
      const quad = (i: number, j: number, n: number) => {
        const cy = (at(i, j) + at(i + n, j + n)) / 2;
        const { r, g, b } = toColor(colorAt((vx(i) + vx(i + n)) / 2, (vz(j) + vz(j + n)) / 2, cy));
        for (let k = 0; k < 12; k += 2) {
          const a = i + TERRAIN_CORNERS[k] * n;
          const c = j + TERRAIN_CORNERS[k + 1] * n;
          positions.push(vx(a), at(a, c), vz(c));
          colors.push(r, g, b);
        }
      };
      for (let bj = 0; bj < nz; bj += coarse) {
        for (let bi = si; bi < end; bi += coarse) {
          // Level all over (every point of the fine grid in it, so its edges meet the cells beside it exactly)?
          const h = at(bi, bj);
          let level = coarse > 1;
          for (let j = bj; level && j <= bj + coarse; j++) for (let i = bi; level && i <= bi + coarse; i++) level = Math.abs(at(i, j) - h) < 1e-5;
          if (level) quad(bi, bj, coarse);
          else for (let j = bj; j < bj + coarse; j++) for (let i = bi; i < bi + coarse; i++) quad(i, j, 1);
        }
      }
      if (positions.length > 0) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        g.setAttribute('pattern', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3).fill(PATTERN.concrete), 1));
        g.computeVertexNormals();
        this.solidGeometry.push(g);
      }
      blocks = nextStrip(blocks, performance.now() - began);
      yield;
    }
  }

  /**
   * Ground following the terrain over a grid of x and z lines (put lines on every crease:
   * curbs, the tops and bottoms of slopes). `style` gives each cell its colour and texture.
   */
  heightGrid(xs: number[], zs: number[], style: (x: number, z: number) => { color: number; pattern: PatternName }): void {
    const pieces = this.heightGridPieces(xs, zs, style);
    while (!pieces.next().done);
  }

  /**
   * heightGrid a strip of columns at a time (a long stretch of ground is many thousand cells),
   * yielding after each: for a chunk built a piece at a time (see stream.ts). The same geometry,
   * cell for cell in the same order.
   */
  *heightGridPieces(xs: number[], zs: number[], style: (x: number, z: number) => { color: number; pattern: PatternName }): Generator<void> {
    const nz = zs.length;
    if (xs.length < 2 || nz < 2) return;
    // A strip as many columns as are made in about PIECE_MS (a column's a fair few heights where the ground's hilly).
    let cols = 4;
    for (let from = 1, to = 1; from < xs.length; from = to) {
      const began = performance.now();
      to = Math.min(xs.length, from + cols);
      // Each corner's height once (every corner's shared by up to six triangles).
      const heights = new Float64Array((to - from + 1) * nz);
      for (let i = from - 1; i < to; i++) for (let j = 0; j < nz; j++) heights[(i - from + 1) * nz + j] = this.world.terrain.height(xs[i], zs[j]);
      const n = (to - from) * (nz - 1) * 6;
      const positions = new Float32Array(n * 3);
      const colors = new Float32Array(n * 3);
      const patterns = new Float32Array(n);
      let v = 0;
      for (let i = from; i < to; i++) {
        for (let j = 1; j < nz; j++) {
          const { color, pattern } = style((xs[i - 1] + xs[i]) / 2, (zs[j - 1] + zs[j]) / 2);
          const { r, g, b } = toColor(color);
          const p = PATTERN[pattern];
          for (let k = 0; k < 12; k += 2) {
            const ci = i - 1 + TERRAIN_CORNERS[k];
            const cj = j - 1 + TERRAIN_CORNERS[k + 1];
            positions[v * 3] = xs[ci];
            positions[v * 3 + 1] = heights[(ci - from + 1) * nz + cj];
            positions[v * 3 + 2] = zs[cj];
            colors[v * 3] = r;
            colors[v * 3 + 1] = g;
            colors[v * 3 + 2] = b;
            patterns[v] = p;
            v++;
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      g.setAttribute('pattern', new THREE.BufferAttribute(patterns, 1));
      g.computeVertexNormals();
      this.groundGeometry.push(g);
      cols = nextStrip(cols, performance.now() - began);
      yield;
    }
  }

  /** Ground already shaped to lie on the terrain (Dreamland's winding path): drawn with the ground, or over it as a decal. */
  surface(g: THREE.BufferGeometry, color: number, pattern: PatternName = 'concrete', decal = false): void {
    (decal ? this.decalGeometry : this.groundGeometry).push(paint(g, color, pattern));
  }

  /**
   * Something already coloured vertex by vertex, so it shades smoothly from one colour into the next
   * (Skatelab's bowl and humps), with its own normals if it has them: drawn with the solids.
   */
  coloured(g: THREE.BufferGeometry, pattern: PatternName = 'concrete'): void {
    const flat = g.index ? g.toNonIndexed() : g;
    if (!flat.getAttribute('normal')) flat.computeVertexNormals();
    flat.setAttribute('pattern', new THREE.BufferAttribute(new Float32Array(flat.getAttribute('position').count).fill(PATTERN[pattern]), 1));
    this.solidGeometry.push(flat);
  }

  /** A painted marking lying on the terrain, split into short pieces so it follows slopes. */
  groundDecal(minX: number, maxX: number, minZ: number, maxZ: number, color: number, piece = 2, lift = 0.012): void {
    const h = (x: number, z: number) => this.world.terrain.height(x, z) + lift;
    const positions: number[] = [];
    const count = Math.max(1, Math.ceil((maxX - minX) / piece));
    for (let i = 0; i < count; i++) {
      const x0 = minX + ((maxX - minX) * i) / count;
      const x1 = minX + ((maxX - minX) * (i + 1)) / count;
      for (const [x, z] of [[x0, minZ], [x0, maxZ], [x1, maxZ], [x0, minZ], [x1, maxZ], [x1, minZ]]) positions.push(x, h(x, z), z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.computeVertexNormals();
    this.decalGeometry.push(paint(g, color));
  }

  // ----------------------------------------------------------- decoration

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, yaw = 0, pattern: PatternName = 'plain'): void {
    // What paint(new BoxGeometry(w, h, d).rotateY(-yaw).translate(...)) makes, written straight
    // from a unit box into the batch: the city's thousands of windows build several times faster this way.
    const unit = unitBox();
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const cy = y + h / 2;
    const n = unit.position.length / 3;
    const at = this.batch.open(n);
    const position = this.batch.position;
    const normal = this.batch.normal;
    for (let i = 0; i < n * 3; i += 3) {
      const lx = unit.position[i] * w;
      const lz = unit.position[i + 2] * d;
      const o = at * 3 + i;
      position[o] = lx * cos - lz * sin + x;
      position[o + 1] = unit.position[i + 1] * h + cy;
      position[o + 2] = lx * sin + lz * cos + z;
      const nx = unit.normal[i];
      const nz = unit.normal[i + 2];
      normal[o] = nx * cos - nz * sin;
      normal[o + 1] = unit.normal[i + 1];
      normal[o + 2] = nx * sin + nz * cos;
    }
    this.batch.close(at, color, PATTERN[pattern]);
  }

  cylinder(x: number, y: number, z: number, radius: number, h: number, color: number, sides = 6, topRadius = radius, pattern: PatternName = 'plain'): void {
    // What paint(new CylinderGeometry(...).translate(x, y + h / 2, z)) makes: a unit one of the
    // same taper, scaled to size and moved into place.
    const r = Math.max(radius, topRadius);
    if (r <= 0 || h <= 0) return;
    placeM.makeScale(r, h, r).setPosition(x, y + h / 2, z);
    // The taper to the nearest 1/256th (no telling), so a forest of slightly different trunks shares a few shapes.
    const taper = (k: number) => Math.round((k / r) * 256) / 256;
    this.batch.put(unitCylinder(taper(topRadius), sides, taper(radius)), placeM, color, PATTERN[pattern]);
  }

  /**
   * A flat four-cornered face, a b c d round counter-clockwise as seen from the front (12
   * numbers: x y z of each), facing the way that makes: six vertices where a box is 36, for what's
   * only ever seen from the front (glass, a panel on a wall, an awning's slope). `top` shades it
   * from `color` along a b up to `top` along c d. `pattern` may be a raw pattern value (see facade.ts windowGlass).
   */
  quad(c: readonly number[], color: number, pattern: PatternName | number = 'plain', top = color): void {
    const ux = c[3] - c[0], uy = c[4] - c[1], uz = c[5] - c[2];
    const vx = c[9] - c[0], vy = c[10] - c[1], vz = c[11] - c[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    const at = this.batch.open(6);
    const position = this.batch.position;
    const normal = this.batch.normal;
    for (let k = 0; k < 6; k++) {
      const src = QUAD_ORDER[k] * 3;
      const o = (at + k) * 3;
      position[o] = c[src];
      position[o + 1] = c[src + 1];
      position[o + 2] = c[src + 2];
      normal[o] = nx;
      normal[o + 1] = ny;
      normal[o + 2] = nz;
    }
    this.batch.close(at, color, typeof pattern === 'number' ? pattern : PATTERN[pattern], top, QUAD_UPPER);
  }

  /**
   * An upright rectangle `w` wide and `h` tall, its bottom edge's middle at (x, y, z), facing out
   * the way `yaw` turns +Z (as box turns things): window glass, a panel flat on a wall.
   */
  panel(x: number, y: number, z: number, w: number, h: number, yaw: number, color: number, pattern: PatternName | number = 'plain', top = color): void {
    const cx = (Math.cos(yaw) * w) / 2;
    const cz = (Math.sin(yaw) * w) / 2;
    this.quad([x - cx, y, z - cz, x + cx, y, z + cz, x + cx, y + h, z + cz, x - cx, y + h, z - cz], color, pattern, top);
  }

  /**
   * Builds what `build` does as an overlay: decoration lying flat on (or a few millimetres proud
   * of) another solid's face, as paint, trim, a sign or a stripe on a wall or a ledge does. It's
   * drawn nudged toward the camera (see overlay.ts), so it shows over that face from any distance
   * rather than flickering through it. Overlays stacked on one another still need to be apart
   * (see overlay.ts Stack).
   */
  over(build: () => void): void {
    const batch = this.batch;
    const list = this.decorGeometry;
    this.batch = this.overlayBatch;
    this.decorGeometry = this.overlayGeometry;
    try {
      build();
    } finally {
      this.batch = batch;
      this.decorGeometry = list;
    }
  }

  geometry(g: THREE.BufferGeometry, color: number, pattern: PatternName | number = 'plain'): void {
    const p = typeof pattern === 'number' ? pattern : PATTERN[pattern];
    // (Freed as paint's copy would be: one with an index was copied, so it's left as it is.)
    if (this.batch.add(g, color, p)) {
      if (!g.index) g.dispose();
    } else this.decorGeometry.push(paint(g, color, pattern));
  }

  palm(x: number, z: number, height: number, lean: number, rng: () => number, base = 0): void {
    const segments = 6;
    const dir = rng() * Math.PI * 2;
    let px = x;
    let pz = z;
    let py = base;
    for (let i = 0; i < segments; i++) {
      const h = height / segments;
      const t = (i + 1) / segments;
      const r = 0.2 - 0.07 * t;
      this.cylinder(px, py, pz, r + 0.02, h + 0.02, PALETTE.palmTrunk, 5, r, 'planks');
      px += Math.cos(dir) * lean * t * t * 0.4;
      pz += Math.sin(dir) * lean * t * t * 0.4;
      py += h;
    }
    const fronds = 7;
    for (let i = 0; i < fronds; i++) {
      const a = (i / fronds) * Math.PI * 2 + rng();
      const len = 2.2 + rng() * 0.8;
      // A len × 0.06 × 0.55 box out from the top, drooping, turned round it.
      placeM.makeRotationY(-a).multiply(placeS.makeRotationZ(-0.35 - rng() * 0.3)).setPosition(px, py, pz);
      placeM.multiply(placeS.makeScale(len, 0.06, 0.55).setPosition(len / 2, 0, 0));
      this.batch.put(unitBox(), placeM, i % 2 ? PALETTE.palmLeaf : PALETTE.palmLeafLight, PATTERN.leaves);
    }
    // Physical trunk so you can't ride through it.
    const trunk = new Solid({ x, z, hx: 0.22, hz: 0.22, base, profile: { kind: 'flat', height: height }, color: PALETTE.palmTrunk, ground: false });
    this.world.addSolid(trunk);
  }

  /** Invisible or decorative blocker with a square footprint. */
  blocker(x: number, z: number, hx: number, hz: number, height: number, base = 0, yaw = 0, jib = false): Solid {
    return this.world.addSolid(new Solid({ x, z, hx, hz, yaw, base, profile: { kind: 'flat', height }, color: 0, ground: false, jib }));
  }

  /**
   * Leaves out the decoration built wholly inside `box`, before or after this: the windows and
   * sills on a wall a billboard covers (see ads/adBoard.ts), never seen, so never drawn.
   */
  clear(box: THREE.Box3): void {
    this.cleared.push(box);
  }

  finish(): void {
    const pieces = this.finishPieces();
    while (!pieces.next().done);
  }

  /** finish a mesh at a time, yielding after each: for a chunk built a piece at a time (see stream.ts). */
  *finishPieces(): Generator<void> {
    if (this.cleared.length > 0) {
      this.decorGeometry = this.decorGeometry.filter((g) => {
        g.computeBoundingBox();
        const hidden = this.cleared.some((c) => c.containsBox(g.boundingBox!));
        if (hidden) g.dispose();
        return !hidden;
      });
    }
    // (The batch leaves out what's cleared away piece by piece itself.)
    const batched = this.batch.take(this.cleared);
    const overlaid = this.overlayBatch.take(this.cleared);
    const thin = this.thinBatch.take(this.cleared);
    this.cleared = [];
    if (thin) this.thinGeometry.push(thin);
    if (batched) this.decorGeometry.push(batched);
    if (overlaid) this.overlayGeometry.push(overlaid);
    yield;
    const { solidMaterial, overlayMaterial, groundMaterial, decalMaterial } = sharedMaterials();
    const add = (list: THREE.BufferGeometry[], material: THREE.Material, name: string, castShadow: boolean, receiveShadow = true, renderOrder = 0) => {
      if (list.length === 0) return;
      // (Just the one: it's used as it is.)
      const merged = list.length === 1 ? list[0] : (joined(list) ?? mergeGeometries(list, false));
      if (!merged) throw new Error(`Could not merge ${name} geometry`);
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = name;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      mesh.renderOrder = renderOrder;
      this.group.add(mesh);
      if (merged !== list[0]) for (const g of list) g.dispose();
    };
    const ground = this.groundBatch.take([]);
    if (ground) this.groundGeometry.push(ground);
    const decals = this.decalBatch.take([]);
    if (decals) this.decalGeometry.push(decals);
    add(this.groundGeometry, groundMaterial, 'ground', false);
    this.groundGeometry = [];
    yield;
    // After everything else that's opaque: over the ground it lies on, which it doesn't hide by depth.
    add(this.decalGeometry, decalMaterial, 'decals', false, true, 1);
    this.decalGeometry = [];
    yield;
    add(this.solidGeometry, solidMaterial, 'solids', true);
    this.solidGeometry = [];
    yield;
    add(this.decorGeometry, solidMaterial, 'decor', true);
    this.decorGeometry = [];
    yield;
    add(this.overlayGeometry, overlayMaterial, 'overlay', true);
    this.overlayGeometry = [];
    yield;
    add(this.thinGeometry, solidMaterial, 'thin', false);
    this.thinGeometry = [];
    yield;
    const rails = this.railBatch.take([]);
    if (rails) this.railGeometry.push(rails);
    add(this.railGeometry, solidMaterial, 'rails', true, false);
    this.railGeometry = [];
  }
}
