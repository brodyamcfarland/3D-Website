import { BufferAttribute, BufferGeometry, Color } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** One piece of a baked part: a geometry already moved into place, and its colour. */
export interface Piece {
  geo: BufferGeometry;
  color: number | Color;
}

/** Merge pieces into one vertex-coloured geometry (linear colours, as three stores them). */
export const bake = (pieces: Piece[]) => {
  const list = pieces.map(({ geo, color }) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    const c = color instanceof Color ? color : new Color(color);
    const n = g.getAttribute("position").count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new BufferAttribute(col, 3));
    return g;
  });
  const m = mergeGeometries(list)!;
  m.computeBoundingSphere();
  return m;
};

/** Total surface area of a non-indexed triangle geometry. */
export const areaOf = (g: BufferGeometry) => {
  const p = g.getAttribute("position");
  let a = 0;
  for (let i = 0; i < p.count; i += 3) {
    const ax = p.getX(i),
      ay = p.getY(i),
      az = p.getZ(i);
    const ux = p.getX(i + 1) - ax,
      uy = p.getY(i + 1) - ay,
      uz = p.getZ(i + 1) - az;
    const vx = p.getX(i + 2) - ax,
      vy = p.getY(i + 2) - ay,
      vz = p.getZ(i + 2) - az;
    a += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  return a;
};
