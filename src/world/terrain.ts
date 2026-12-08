// The terrain mesh from the height function, coloured in the shader from the surface bake,
// and the out-of-bounds stakes.
import * as THREE from 'three';
import type { Course } from '../game/types';
import { BAKE_GLSL, bakeUniforms, gridHeight, type Bake } from '../render/bake';
import { CLOUD_LIGHT_GLSL, GROUND_COLOR_GLSL, NOISE_GLSL } from '../render/glsl';
import { currentQuality } from '../render/quality';
import { groundFor } from '../game/style';
import { waterBox } from '../game/course';

export function createTerrain(course: Course, bake: Bake, { step = 1 }: { step?: number } = {}): THREE.Group {
  const group = new THREE.Group(),
    { min, size } = bake,
    segX = Math.ceil(size.x / step),
    segZ = Math.ceil(size.y / step),
    geo = new THREE.PlaneGeometry(size.x, size.y, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate(min.x + size.x / 2, 0, min.y + size.y / 2);
  const pos = geo.attributes.position,
    nor = geo.attributes.normal,
    e = 0.5;
  // heights from the bake's samples where the vertex (or its normal's neighbour) is one; the
  // same numbers the height function gives there, without computing them twice
  const g = bake.grid,
    h = (x: number, z: number) => gridHeight(g, course, x, z),
    n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i);
    pos.setY(i, h(x, z));
    const dx = h(x + e, z) - h(x - e, z),
      dz = h(x, z + e) - h(x, z - e);
    n.set(-dx, 2 * e, -dz).normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  geo.computeBoundingSphere();
  const pal = groundFor(course.hole.style),
    v3 = (c: number[]) => ({ value: new THREE.Vector3(c[0], c[1], c[2]) }),
    // the ground's palette by the hole's style (GROUND_COLOR_GLSL)
    palette = { uRough0: v3(pal.rough0), uRough1: v3(pal.rough1), uDry: v3(pal.dry), uFair0: v3(pal.fairway0), uFair1: v3(pal.fairway1), uFringe: v3(pal.fringe), uSand0: v3(pal.sand0), uSand1: v3(pal.sand1) },
    uniforms = { ...bakeUniforms(bake), ...palette, uWaterY: { value: course.waterY }, uWaterBox: { value: new THREE.Vector4(...waterBox(course.hole)) }, uTime: { value: 0 } },
    mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  // the quality tier's shader detail (GROUND_COLOR_GLSL); render/quality.ts changes it live
  mat.defines = { TERRAIN_DETAIL: currentQuality().terrainDetail };
  mat.userData.detail = `terrain`;
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        `#include <common>`,
        `#include <common>
varying vec3 vWorldPos;`,
      )
      .replace(
        `#include <worldpos_vertex>`,
        `#include <worldpos_vertex>
vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        `#include <common>`,
        `#include <common>\nvarying vec3 vWorldPos;\nuniform float uWaterY, uTime;
uniform vec4 uWaterBox;\n${BAKE_GLSL}\n${NOISE_GLSL}\n${CLOUD_LIGHT_GLSL}\n${GROUND_COLOR_GLSL}`,
      )
      .replace(
        `#include <color_fragment>`,
        `#include <color_fragment>
diffuseColor.rgb = groundColor(vWorldPos) * bakeLight(vWorldPos.xz) * cloudLight(vWorldPos.xz);`,
      );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  group.add(mesh);
  group.add(createStakes(course));
  group.userData.update = (t: number) => {
    uniforms.uTime.value = t;
  };
  return group;
}

/** White out-of-bounds stakes every 8 m round the bounds. */
function createStakes(course: Course): THREE.InstancedMesh {
  const b = course.hole.bounds,
    at: [number, number][] = [];
  for (let x = b.minX; x <= b.maxX; x += 8) at.push([x, b.minZ], [x, b.maxZ]);
  for (let z = b.minZ; z <= b.maxZ; z += 8) at.push([b.minX, z], [b.maxX, z]);
  const mesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.05, 0.05, 1, 8),
      new THREE.MeshStandardMaterial({ color: `#f5f5f5`, roughness: 0.6 }),
      at.length,
    ),
    m = new THREE.Matrix4();
  at.forEach(([x, z], i) => {
    m.makeTranslation(x, course.heightAt(x, z) + 0.5, z);
    mesh.setMatrixAt(i, m);
  });
  mesh.castShadow = true;
  return mesh;
}
