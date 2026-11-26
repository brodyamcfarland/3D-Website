/**
 * Keeping what's laid on a surface from flickering against it ("z-fighting": two faces in the
 * same place, the depth buffer unable to tell which is in front, so they swap pixel by pixel as
 * the camera moves). The depth buffer's steps grow with the square of the distance: about 1 mm
 * 60 m off, 1 cm at 200 m. So a few millimetres apart, which looks exact up close, flickers
 * across a street. Every map builds through Builder, which keeps each kind apart its own way:
 *
 * - Paint on the ground (Builder.decal, groundDecal, surface(…, true)) is drawn after the ground
 *   with no depth of its own: one mark over another goes in the order they were built.
 * - Something flat on, or a hair proud of, another solid's face (ledge trim, a stripe, a sign,
 *   a panel on a wall) is built inside Builder.over: drawn nudged toward the camera by
 *   OVERLAY_OFFSET, a few of the depth buffer's own steps, so it wins at any distance.
 * - Pieces stacked on each other (sprayed pieces on a wall over one another), or separate solids
 *   whose faces happen to line up, stand at least PROUD apart: Stack hands out the layers.
 */

/** The overlays' polygon offset: a step of slope and a few of the depth buffer's steps toward the camera. */
export const OVERLAY_OFFSET = { factor: -1, units: -4 };

/**
 * The least two faces one over the other may be apart and never flicker, out to where the fog's
 * swallowed them (about 180 m).
 */
export const PROUD = 0.01;

/**
 * Layers for rectangles laid one over another on the same face (u along it, v up it): each
 * goes one layer up from the highest it overlaps, so only those actually stacked stand out,
 * PROUD per layer. The same rectangles in the same order give the same layers.
 */
export class Stack {
  private rects: number[] = [];

  /** The layer (1 up) for a rectangle from (u0, v0) to (u1, v1), and notes it. */
  layer(u0: number, u1: number, v0: number, v1: number): number {
    let layer = 1;
    const r = this.rects;
    for (let i = 0; i < r.length; i += 5) {
      if (u0 < r[i + 1] && r[i] < u1 && v0 < r[i + 3] && r[i + 2] < v1) layer = Math.max(layer, r[i + 4] + 1);
    }
    r.push(u0, u1, v0, v1, layer);
    return layer;
  }

  /** How far out the rectangle's to stand from the face: its layer's worth of PROUD. */
  out(u0: number, u1: number, v0: number, v1: number): number {
    return this.layer(u0, u1, v0, v1) * PROUD;
  }
}
