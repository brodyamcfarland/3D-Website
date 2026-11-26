import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Draw calls for the rider. The rig is built from dozens of little boxes (pockets, laces,
 * seams), each its own mesh and its own draw call, drawn again for the shadow and the outline
 * pass. Boxes that never move against each other and look the same (one material) are merged
 * into one mesh under their shared parent, so the rider costs a fraction of the draw calls.
 *
 * Only plain leaf meshes are merged, and never one the model keeps hold of (`keep`: anything
 * it moves, hides, recolours or swaps later), one with a name, or one that falls off whole on
 * a bail. Materials are matched by what they draw with, and the first of each group is kept, so
 * the locker (which finds materials by their colour) recolours the merged mesh just the same.
 * Each merged mesh remembers the boxes of the parts it was made from (`userData.parts`), so a
 * bail still breaks it into cubes where the parts were, not through the gaps between them.
 */
export function mergeRig(root: THREE.Object3D, keep: ReadonlySet<THREE.Object3D>): void {
  const parents: THREE.Object3D[] = [];
  root.traverse((o) => parents.push(o));
  for (const parent of parents) {
    const groups = new Map<string, THREE.Mesh[]>();
    for (const child of parent.children) {
      const mesh = child as THREE.Mesh;
      if (!mergeable(mesh, keep)) continue;
      const key = materialKey(mesh.material as THREE.Material, mesh);
      let group = groups.get(key);
      if (!group) groups.set(key, (group = []));
      group.push(mesh);
    }
    for (const meshes of groups.values()) if (meshes.length > 1) mergeInto(parent, meshes);
  }
}

function mergeable(mesh: THREE.Mesh, keep: ReadonlySet<THREE.Object3D>): boolean {
  return (
    mesh.isMesh === true &&
    !(mesh as unknown as THREE.InstancedMesh).isInstancedMesh &&
    !(mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh &&
    mesh.children.length === 0 &&
    mesh.visible &&
    !mesh.name &&
    !keep.has(mesh) &&
    !mesh.userData.dropsWhole &&
    !Array.isArray(mesh.material)
  );
}

/** Meshes that draw the same way: one material can stand in for all of them. */
function materialKey(m: THREE.Material, mesh: THREE.Mesh): string {
  const c = m as THREE.Material & { color?: THREE.Color; map?: THREE.Texture | null; gradientMap?: THREE.Texture | null; emissive?: THREE.Color; flatShading?: boolean };
  return [
    m.type,
    c.color?.getHexString() ?? '',
    c.emissive?.getHexString() ?? '',
    c.map?.uuid ?? '',
    c.gradientMap?.uuid ?? '',
    m.side,
    m.transparent,
    m.opacity,
    m.alphaTest,
    m.depthWrite,
    c.flatShading ?? false,
    mesh.castShadow,
    mesh.receiveShadow,
    mesh.renderOrder,
  ].join('|');
}

function mergeInto(parent: THREE.Object3D, meshes: THREE.Mesh[]): void {
  const textured = !!(meshes[0].material as THREE.MeshToonMaterial).map;
  const parts: THREE.Box3[] = [];
  const pieces = meshes.map((mesh) => {
    mesh.updateMatrix();
    let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    g.applyMatrix4(mesh.matrix);
    // Everything merged has to carry the same attributes: positions and normals, and uvs
    // only where there's a texture to need them.
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && !(textured && name === 'uv')) g.deleteAttribute(name);
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    g.clearGroups();
    g.computeBoundingBox();
    parts.push(g.boundingBox!.clone());
    return g;
  });
  const merged = mergeGeometries(pieces, false);
  if (!merged) return;
  const first = meshes[0];
  const mesh = new THREE.Mesh(merged, first.material);
  mesh.castShadow = first.castShadow;
  mesh.receiveShadow = first.receiveShadow;
  mesh.renderOrder = first.renderOrder;
  mesh.userData.parts = parts;
  for (const m of meshes) {
    parent.remove(m);
    m.geometry.dispose();
  }
  parent.add(mesh);
}

/**
 * Every Object3D the model holds on to, however deep in its fields (arrays, maps, plain
 * objects, helper objects like cloth swings): the parts it moves or changes after building.
 */
export function heldObjects(owner: object): Set<THREE.Object3D> {
  const held = new Set<THREE.Object3D>();
  const seen = new Set<unknown>();
  const visit = (value: unknown, depth: number) => {
    if (!value || typeof value !== 'object' || seen.has(value) || depth > 5) return;
    seen.add(value);
    if (value instanceof THREE.Object3D) {
      held.add(value);
      return;
    }
    if (value instanceof THREE.Material || value instanceof THREE.BufferGeometry || value instanceof THREE.Texture) return;
    if (value instanceof Map) {
      for (const v of value.values()) visit(v, depth + 1);
      return;
    }
    if (value instanceof Set || Array.isArray(value)) {
      for (const v of value) visit(v, depth + 1);
      return;
    }
    for (const v of Object.values(value)) visit(v, depth + 1);
  };
  visit(owner, 0);
  return held;
}
