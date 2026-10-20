import { Mesh, MeshBasicMaterial, PlaneGeometry, type Material, type Object3D } from "three";

/**
 * Draw a held item (the pistol, the bow) over the world, the way first-person games do, so it never
 * sinks into the counter or a wall when you stand close.
 *
 * It rides at the very END of the transparent pass: a 1-pixel marker clears the depth buffer, then
 * the item draws with its own depth intact. The end of the transparent pass and not the opaque one,
 * because clearing depth there would let every later transparent object (glass, disco shafts) draw
 * straight through walls. Its materials are flagged transparent at full opacity purely to land in
 * that pass; renderOrder puts them after everything else in it.
 *
 * The marker is a child of the item, so a hidden item clears nothing. Returns the undo.
 */
const CLEAR_ORDER = 9998;
const DRAW_ORDER = 9999;

export const drawOnTop = (root: Object3D) => {
  const touched: Material[] = [];
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.renderOrder = DRAW_ORDER;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      if (mat.transparent) continue;
      mat.transparent = true;
      mat.needsUpdate = true;
      touched.push(mat);
    }
  });
  const clear = new Mesh(new PlaneGeometry(0.001, 0.001), new MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false, transparent: true }));
  clear.renderOrder = CLEAR_ORDER;
  clear.frustumCulled = false;
  clear.onBeforeRender = (renderer) => renderer.clearDepth();
  root.add(clear);
  return () => {
    root.remove(clear);
    clear.geometry.dispose();
    (clear.material as Material).dispose();
    for (const mat of touched) {
      mat.transparent = false;
      mat.needsUpdate = true;
    }
  };
};
