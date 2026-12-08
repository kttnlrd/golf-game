// Rocks (the Badlands' look): code-built lumps scattered off the play corridor, from the hole's
// seed. Scenery only: they are kept well away from the fairway, the green, the pond and the
// tee, so the ball (which does not know them) never has a reason to meet one. A hole whose
// style has none (every hand-made hole) gets none.
import * as THREE from 'three';
import { createNoise3D } from 'simplex-noise';
import { CONFIG } from '../config';
import { ellipseDist } from '../game/math';
import { mulberry32 } from '../game/rng';
import { rocksFor } from '../game/style';
import type { Course } from '../game/types';

/** Where the rocks go: [x, z, size, turn] each, seeded, off the corridor and the hazards. */
export function rockSpots(course: Course): [number, number, number, number][] {
  const n = rocksFor(course.hole.style),
    hole = course.hole,
    b = hole.bounds,
    F = CONFIG.forest,
    rand = mulberry32(hole.seed + 313),
    out: [number, number, number, number][] = [];
  for (let tries = 0; out.length < n && tries < n * 30; tries++) {
    const x = b.minX - F.spreadX + rand() * (b.maxX - b.minX + F.extraX),
      z = b.minZ - F.spreadZ + rand() * (b.maxZ - b.minZ + F.extraZ),
      size = 0.4 + rand() * rand() * 1.8,
      turn = rand() * Math.PI * 2;
    if (
      course.corridorDist(x, z) < hole.fairway.halfWidth + 12 ||
      ellipseDist(hole.green, x, z) < 2.5 ||
      (hole.water && ellipseDist(hole.water, x, z) < 1.8) ||
      hole.bunkers.some(e => ellipseDist(e, x, z) < 1.6) ||
      course.trees.some(t => Math.hypot(t.x - x, t.z - z) < 2)
    )
      continue;
    out.push([x, z, size, turn]);
  }
  return out;
}

/** The rocks as one instanced mesh, or null for a hole with none. */
export function createRocks(course: Course): THREE.InstancedMesh | null {
  const spots = rockSpots(course);
  if (!spots.length) return null;
  const rng = mulberry32(course.seed + 314),
    noise = createNoise3D(rng);
  let geo: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position,
    v = new THREE.Vector3(),
    colors: number[] = [],
    c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // lumpy and squat, flattened toward the ground
    v.multiplyScalar(1 + noise(v.x * 1.3, v.y * 1.3, v.z * 1.3) * 0.28);
    v.y *= 0.62;
    pos.setXYZ(i, v.x, v.y, v.z);
    c.set(`#8a6f55`).multiplyScalar(0.75 + 0.35 * rng());
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute(`color`, new THREE.Float32BufferAttribute(colors, 3));
  geo = geo.toNonIndexed();
  geo.computeVertexNormals();
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }), spots.length),
    m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0),
    at = new THREE.Vector3(),
    scale = new THREE.Vector3();
  spots.forEach(([x, z, s, turn], i) => {
    at.set(x, course.heightAt(x, z) - s * 0.15, z);
    scale.set(s * (0.9 + 0.4 * rng()), s, s * (0.9 + 0.4 * rng()));
    mesh.setMatrixAt(i, m.compose(at, q.setFromAxisAngle(up, turn), scale));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = `rocks`;
  return mesh;
}
