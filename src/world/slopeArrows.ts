// The slope arrows drawn on the green in the top-down putting view: flat arrows lying on the
// ground, pointing downhill, longer and warmer in colour where it is steeper.
import * as THREE from 'three';
import { slopeArrows } from '../game/slope';
import type { Course } from '../game/types';

const SHAFT = 0.035; // half width (m)
const HEAD = 0.12; // half width of the head
const HEAD_LEN = 0.22;
const LIFT = 0.025;
const FLAT = new THREE.Color(`#ffffff`);
const STEEP = new THREE.Color(`#ffb347`);

export function createSlopeArrows(course: Course): THREE.Mesh {
  const arrows = slopeArrows(course),
    pos: number[] = [],
    col: number[] = [],
    c = new THREE.Color(),
    h = course.heightAt;
  const vert = (x: number, z: number) => {
    pos.push(x, h(x, z) + LIFT, z);
    col.push(c.r, c.g, c.b);
  };
  for (const a of arrows) {
    c.copy(FLAT).lerp(STEEP, Math.min(1, a.slope / 0.04));
    // along (dx, dz), across (-dz, dx); the arrow centred on its grid point
    const ax = a.dx,
      az = a.dz,
      sx = -az,
      sz = ax,
      tailX = a.x - (ax * a.length) / 2,
      tailZ = a.z - (az * a.length) / 2,
      neckX = tailX + ax * Math.max(0, a.length - HEAD_LEN),
      neckZ = tailZ + az * Math.max(0, a.length - HEAD_LEN),
      tipX = tailX + ax * a.length,
      tipZ = tailZ + az * a.length;
    // shaft: two triangles
    vert(tailX + sx * SHAFT, tailZ + sz * SHAFT);
    vert(tailX - sx * SHAFT, tailZ - sz * SHAFT);
    vert(neckX + sx * SHAFT, neckZ + sz * SHAFT);
    vert(neckX + sx * SHAFT, neckZ + sz * SHAFT);
    vert(tailX - sx * SHAFT, tailZ - sz * SHAFT);
    vert(neckX - sx * SHAFT, neckZ - sz * SHAFT);
    // head
    vert(neckX + sx * HEAD, neckZ + sz * HEAD);
    vert(neckX - sx * HEAD, neckZ - sz * HEAD);
    vert(tipX, tipZ);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(`position`, new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute(`color`, new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
  );
  mesh.renderOrder = 2;
  mesh.visible = false;
  return mesh;
}
