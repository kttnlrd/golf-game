// What the game holds on the GPU and in memory, for checking that changing holes frees what the
// last hole made. renderer.info.memory counts geometries and textures the renderer has uploaded
// and not yet released, info.programs the shader programs in use; three has no count of render
// targets or of the scene's parts, so those are counted here (trackRenderTarget, by the code that
// makes and frees one) or walked from the scene.
//
// Per hole, the world builds (and disposeWorld in main.ts frees): the bake's three data textures;
// the terrain mesh and its stake InstancedMesh; two tree InstancedMeshes, two billboard
// InstancedMeshes and their two render targets; the grass layers' geometries and materials;
// the pond's mesh and shader material; the flag's five meshes; the slope arrows. The minimap
// draws into 2D canvases (no GPU); the sounds' buffers are decoded once for the whole visit.
import type * as THREE from 'three';

let renderTargets = 0;

/** A render target made (+1) or disposed (-1). */
export function trackRenderTarget(delta: 1 | -1): void {
  renderTargets += delta;
}

/** The counts. Equal numbers each time a hole is shown again mean nothing leaked. */
export interface ResourceCounts {
  /** renderer.info.memory: geometries and textures uploaded and not released. */
  geometries: number;
  textures: number;
  /** Shader programs the renderer holds. */
  programs: number;
  /** Render targets made and not disposed (trackRenderTarget). */
  renderTargets: number;
  /** The scene's objects, meshes (instanced among them) and distinct materials and geometries. */
  sceneObjects: number;
  meshes: number;
  instancedMeshes: number;
  materials: number;
  sceneGeometries: number;
  /** Decoded audio buffers (0 before the first gesture starts the sound). */
  audioBuffers: number;
}

/** The counts now, for a renderer and the scene it draws. */
export function resourceCounts(renderer: THREE.WebGLRenderer, scene: THREE.Object3D, audioBuffers = 0): ResourceCounts {
  const materials = new Set<THREE.Material>(),
    geometries = new Set<THREE.BufferGeometry>();
  let sceneObjects = 0,
    meshes = 0,
    instancedMeshes = 0;
  scene.traverse(o => {
    sceneObjects++;
    const m = o as THREE.Mesh;
    if (m.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) {
      if (m.isMesh) meshes++;
      if ((o as THREE.InstancedMesh).isInstancedMesh) instancedMeshes++;
      if (m.geometry) geometries.add(m.geometry);
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) if (mat) materials.add(mat);
    }
  });
  return {
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    programs: renderer.info.programs?.length ?? 0,
    renderTargets,
    sceneObjects,
    meshes,
    instancedMeshes,
    materials: materials.size,
    sceneGeometries: geometries.size,
    audioBuffers,
  };
}
