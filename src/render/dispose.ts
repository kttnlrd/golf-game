// Freeing a part of the world's GPU side when a hole is left: every mesh's geometry, its
// materials and the textures they hold (maps and shader uniforms). Shared textures (the
// bake's) are freed by the caller once.
import * as THREE from 'three';

/** Disposes the geometries, materials and material textures under `root`. */
export function disposeObject(root: THREE.Object3D): void {
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of mats) {
      for (const v of Object.values(m as unknown as Record<string, unknown>)) if (v instanceof THREE.Texture) v.dispose();
      m.dispose();
    }
    if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
  });
}
