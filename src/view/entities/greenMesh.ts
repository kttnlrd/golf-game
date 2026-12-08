// A silly green's moving surface: a fine mesh (arcade.greens.meshStep) over every cell the
// modifier reaches, its vertices set each frame from GreenGrid (the same arithmetic as the
// height the ball rolls on, so the two agree at every vertex and within about 2 mm between),
// drawn with the terrain's own material so it looks like the green. The coarse terrain under
// it is lowered a little where the modifier reaches, so it never shows through a trough.
import * as THREE from 'three';
import type { GreenField } from '../../game/sillyGreens';
import { GreenGrid } from '../../game/sillyGreens';
import { smoothstep } from '../../game/math';
import type { Course } from '../../game/types';

export interface GreenMesh {
  mesh: THREE.Mesh;
  /** The surface at the field's time t. */
  update(t: number): void;
  dispose(): void;
}

/** The moving green over `terrain` (whose mesh is lowered under it, and whose material it uses). */
export function createGreenMesh(course: Course, field: GreenField, terrain: THREE.Mesh): GreenMesh {
  const grid = new GreenGrid(course, field),
    { cols, rows, mask } = grid,
    used = new Int32Array(cols * rows).fill(-1),
    order: number[] = [],
    index: number[] = [];
  const use = (k: number) => {
    if (used[k] < 0) {
      used[k] = order.length;
      order.push(k);
    }
    return used[k];
  };
  // every cell with a corner the modifier reaches (PlaneGeometry's split: a-d-b, b-d-c)
  for (let j = 1; j < rows - 2; j++)
    for (let i = 1; i < cols - 2; i++) {
      const a = j * cols + i,
        b = a + 1,
        d = a + cols,
        c = d + 1;
      if (mask[a] <= 0 && mask[b] <= 0 && mask[c] <= 0 && mask[d] <= 0) continue;
      const ia = use(a),
        ib = use(b),
        ic = use(c),
        id = use(d);
      index.push(ia, id, ib, ib, id, ic);
    }
  const n = order.length,
    pos = new Float32Array(n * 3),
    nor = new Float32Array(n * 3),
    heights = new Float64Array(cols * rows),
    geo = new THREE.BufferGeometry();
  for (let v = 0; v < n; v++) {
    pos[v * 3] = grid.xs[order[v]];
    pos[v * 3 + 2] = grid.zs[order[v]];
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, terrain.material);
  mesh.receiveShadow = true;
  mesh.name = 'silly-green';

  // the coarse terrain under it: down by the modifier's reach (and a little), easing to
  // nothing where the modifier ends, so no trough shows it
  const tp = terrain.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) {
    const m = field.mask(tp.getX(i), tp.getZ(i));
    if (m > 0) tp.setY(i, tp.getY(i) - (field.maxAmp + 0.03) * smoothstep(0, 0.3, m));
  }
  tp.needsUpdate = true;

  const s2 = 2 * grid.step;
  function update(t: number): void {
    grid.heights(t, heights);
    for (let v = 0; v < n; v++) {
      const k = order[v];
      pos[v * 3 + 1] = heights[k];
      // the normal from the neighbouring heights
      const gx = (heights[k + 1] - heights[k - 1]) / s2,
        gz = (heights[k + cols] - heights[k - cols]) / s2,
        l = Math.hypot(gx, 1, gz);
      nor[v * 3] = -gx / l;
      nor[v * 3 + 1] = 1 / l;
      nor[v * 3 + 2] = -gz / l;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.normal.needsUpdate = true;
  }
  update(0);
  geo.computeBoundingSphere();
  return {
    mesh,
    update,
    // the material is the terrain's (freed with it)
    dispose: () => geo.dispose(),
  };
}
