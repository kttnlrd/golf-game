// Trees: code-built pine and round trees (noise-wobbled cones and blobs, vertex colours),
// instanced near the camera and drawn as baked billboards further away; both sway in the wind.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createNoise3D, type NoiseFunction3D } from 'simplex-noise';
import { CONFIG } from '../config';
import { mulberry32, type Rng } from '../game/rng';
import { trackRenderTarget } from '../render/resources';
import type { Course, Tree, XZ } from '../game/types';
import { currentQuality } from '../render/quality';
import { foliageFor } from '../game/style';

const F = CONFIG.forest;

/** Strips the index and uvs so differently built parts can be merged. */
const flatten = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
  const out = g.index ? g.toNonIndexed() : g;
  if (out.attributes.uv) out.deleteAttribute(`uv`);
  return out;
};

/** Vertex colours: the base colour, darker at the bottom (gradient), jittered per vertex. */
function paint(g: THREE.BufferGeometry, color: string, rng: Rng, jitter = 0.08, gradient = true): THREE.BufferGeometry {
  const pos = g.attributes.position,
    c = new THREE.Color(),
    out: number[] = [];
  let lo = Infinity,
    hi = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    lo = Math.min(lo, pos.getY(i));
    hi = Math.max(hi, pos.getY(i));
  }
  for (let i = 0; i < pos.count; i++) {
    c.set(color);
    const shade = gradient ? 0.6 + (0.4 * (pos.getY(i) - lo)) / (hi - lo || 1) : 1;
    c.multiplyScalar(shade * (1 - jitter / 2 + rng() * jitter));
    out.push(c.r, c.g, c.b);
  }
  g.setAttribute(`color`, new THREE.Float32BufferAttribute(out, 3));
  return g;
}

/** Pushes vertices in or out by 3D noise, so shapes are lumpy, not perfect. */
function wobble(g: THREE.BufferGeometry, noise: NoiseFunction3D, amount: number, freq: number): THREE.BufferGeometry {
  const pos = g.attributes.position,
    v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = noise(v.x * freq, v.y * freq, v.z * freq);
    v.multiplyScalar(1 + n * amount);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function pineGeometry(rng: Rng, noise: NoiseFunction3D, leaf = `#2e5a2f`): THREE.BufferGeometry {
  const parts = [paint(new THREE.CylinderGeometry(0.14, 0.24, 2.4, 8).translate(0, 1.2, 0), `#5a3d26`, rng, 0.1, false)];
  for (const [radius, height, y] of [
    [2, 2.6, 2.4],
    [1.6, 2.2, 3.6],
    [1.15, 1.9, 4.7],
    [0.7, 1.5, 5.7],
  ]) {
    const cone = new THREE.ConeGeometry(radius, height, 14, 3, true).translate(0, y, 0);
    wobble(cone, noise, 0.08, 1.6);
    parts.push(paint(cone, leaf, rng, 0.15));
  }
  return mergeGeometries(parts.map(flatten));
}

function roundGeometry(rng: Rng, noise: NoiseFunction3D, leaves = [`#4c7d33`, `#3f6f2c`]): THREE.BufferGeometry {
  const parts = [paint(new THREE.CylinderGeometry(0.16, 0.28, 2.8, 8).translate(0, 1.4, 0), `#5f4129`, rng, 0.1, false)];
  for (const [x, y, z, radius] of [
    [0, 4.1, 0, 1.9],
    [1.1, 3.6, 0.4, 1.3],
    [-1, 3.7, -0.3, 1.35],
    [0.3, 3.5, -1, 1.2],
    [-0.2, 4.9, 0.3, 1.25],
  ]) {
    let blob: THREE.BufferGeometry = new THREE.IcosahedronGeometry(radius, 2);
    blob.deleteAttribute(`normal`);
    blob.deleteAttribute(`uv`);
    blob = mergeVertices(blob);
    wobble(blob, noise, 0.18, 1.3);
    blob.translate(x, y, z);
    parts.push(paint(blob, rng() < 0.5 ? leaves[0] : leaves[1], rng, 0.12));
  }
  return mergeGeometries(parts.map(flatten));
}

/** A dead tree (the Badlands): a bare trunk with a few crooked limbs, each forking into twigs. */
function deadGeometry(rng: Rng): THREE.BufferGeometry {
  const bark = `#6e5d4b`,
    parts = [paint(new THREE.CylinderGeometry(0.12, 0.26, 3.8, 7).translate(0, 1.9, 0), bark, rng, 0.12, false)],
    Z = new THREE.Vector3(0, 0, 1),
    Y = new THREE.Vector3(0, 1, 0);
  /** A limb from `from`: its length, lean out from upright and turn round the trunk; returns its tip. */
  const limb = (from: THREE.Vector3, len: number, lean: number, yaw: number, r: number): THREE.Vector3 => {
    parts.push(paint(new THREE.CylinderGeometry(r * 0.45, r, len, 5).translate(0, len / 2, 0).rotateZ(lean).rotateY(yaw).translate(from.x, from.y, from.z), bark, rng, 0.12, false));
    return new THREE.Vector3(0, len, 0).applyAxisAngle(Z, lean).applyAxisAngle(Y, yaw).add(from);
  };
  limb(new THREE.Vector3(0, 3.7, 0), 1.1, 0.15, rng() * 6.3, 0.08);
  for (let k = 0; k < 5; k++) {
    const yaw = (k / 5) * Math.PI * 2 + rng() * 0.8,
      tip = limb(new THREE.Vector3(0, 1.9 + rng() * 1.7, 0), 1.3 + rng() * 1.2, 0.55 + rng() * 0.55, yaw, 0.09);
    for (let j = 0; j < 2; j++) limb(tip, 0.5 + rng() * 0.6, 0.2 + rng() * 0.8, yaw + (rng() - 0.5) * 1.8, 0.04);
  }
  return mergeGeometries(parts.map(flatten));
}

export interface SwayUniforms {
  uTime: { value: number };
  uWindDir: { value: THREE.Vector2 };
  uWindStr: { value: number };
}

export interface Trees {
  group: THREE.Group;
  update(t: number, wind: XZ, camera?: THREE.Camera): void;
  /** Frees the GPU side: geometries, materials and the billboards' render targets. */
  dispose(): void;
  /** Draws the billboards' textures again (after a lost WebGL context is restored, a render
   * target's pixels are gone; everything else three.js uploads again from the CPU copy). */
  rebake(): void;
}

export function createTrees(course: Course, renderer: THREE.WebGLRenderer): Trees {
  const rng = mulberry32(course.seed + F.meshSeedOffset),
    noise = createNoise3D(rng),
    sway: SwayUniforms = {
      uTime: { value: 0 },
      uWindDir: { value: new THREE.Vector2(0, -1) },
      uWindStr: { value: 0.3 },
    },
    material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, sway);
    shader.vertexShader = shader.vertexShader
      .replace(
        `#include <common>`,
        `#include <common>
uniform float uTime, uWindStr;
uniform vec2 uWindDir;`,
      )
      .replace(
        `#include <project_vertex>`,
        `
        vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
          float hgt = max(mvPosition.y - instanceMatrix[3].y, 0.0);
          float ph = dot(instanceMatrix[3].xz, vec2(0.13, 0.07));
          float s = (0.6 + sin(uTime * 1.2 + ph) * 0.55 + sin(uTime * 2.9 + ph * 1.7) * 0.2) * uWindStr * 0.006 * hgt * hgt;
          mvPosition.xz += uWindDir * s;
        #endif
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      );
  };
  // the hand-made trees' leaves, or the hole's style's; dead trees (built last, so the others'
  // random numbers stay as they were) only on a hole that has them
  const leaf = foliageFor(course.hole.style),
    geometries: Partial<Record<Tree['kind'], THREE.BufferGeometry>> = {
      pine: pineGeometry(rng, noise, leaf?.[0]),
      round: roundGeometry(rng, noise, leaf ? [leaf[1], leaf[2] ?? leaf[1]] : undefined),
    };
  if (course.trees.some(t => t.kind === `dead`)) geometries.dead = deadGeometry(rng);
  const
    group = new THREE.Group(),
    q = new THREE.Quaternion(),
    scale = new THREE.Vector3(),
    at = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0),
    kinds = (Object.entries(geometries) as [Tree['kind'], THREE.BufferGeometry][]).map(([kind, geo]) => {
      const list = course.trees.filter((t: Tree) => t.kind === kind),
        matrices = list.map(
          (t, i) => (
            at.set(t.x, t.y - 0.1, t.z),
            q.setFromAxisAngle(up, t.rot),
            scale.set(t.s, t.s * (0.9 + (i % 5) * 0.05), t.s),
            new THREE.Matrix4().compose(at, q, scale)
          ),
        ),
        mesh = new THREE.InstancedMesh(geo, material, list.length);
      mesh.castShadow = mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      const bill = createBillboards(renderer, geo, material, sway, list.length);
      group.add(mesh, bill.mesh);
      // which trees are near (1) or far (0) at the last upload; 2 before the first
      return { list, matrices, mesh, bill, near: new Uint8Array(list.length).fill(2) };
    }),
    cam = new THREE.Vector2();
  return {
    group,
    rebake() {
      for (const k of kinds) k.bill.bake();
    },
    dispose() {
      for (const k of kinds) {
        k.mesh.geometry.dispose();
        k.mesh.dispose();
        k.bill.mesh.geometry.dispose();
        (k.bill.mesh.material as THREE.Material).dispose();
        k.bill.mesh.dispose();
        k.bill.target.dispose();
        trackRenderTarget(-1);
      }
      material.dispose();
    },
    update(t, wind, camera) {
      sway.uTime.value = t;
      const speed = Math.hypot(wind.x, wind.z);
      if ((speed > 0.01 && sway.uWindDir.value.set(wind.x / speed, wind.z / speed), (sway.uWindStr.value = 0.15 + speed / 6), camera)) {
        cam.set(camera.position.x, camera.position.z);
        // the quality tier's distance (forest.nearDistance on High), read live
        const nearDistance = currentQuality().treeNearDistance;
        // near trees as meshes, far ones as billboards; the matrices go to the GPU again only
        // when a tree crosses between the two
        for (const k of kinds) {
          let changed = false;
          for (let i = 0; i < k.list.length; i++) {
            const tree = k.list[i],
              n = Math.hypot(tree.x - cam.x, tree.z - cam.y) < nearDistance ? 1 : 0;
            if (n !== k.near[i]) {
              k.near[i] = n;
              changed = true;
            }
          }
          if (!changed) continue;
          let near = 0,
            far = 0;
          for (let i = 0; i < k.list.length; i++) {
            if (k.near[i]) k.mesh.setMatrixAt(near++, k.matrices[i]);
            else k.bill.mesh.setMatrixAt(far++, k.matrices[i]);
          }
          k.mesh.count = near;
          k.bill.mesh.count = far;
          k.mesh.instanceMatrix.needsUpdate = true;
          k.bill.mesh.instanceMatrix.needsUpdate = true;
        }
      }
    },
  };
}

/** Renders the tree once from the side into a texture, drawn on camera-facing quads. */
function createBillboards(
  renderer: THREE.WebGLRenderer,
  geo: THREE.BufferGeometry,
  _material: THREE.Material,
  sway: SwayUniforms,
  count: number,
): { mesh: THREE.InstancedMesh; target: THREE.WebGLRenderTarget; bake(): void } {
  geo.computeBoundingBox();
  const box = geo.boundingBox!,
    w = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 1.05,
    h = box.max.y * 1.03,
    target = new THREE.WebGLRenderTarget(256, Math.round((256 * h) / w), { type: THREE.HalfFloatType }),
    scene = new THREE.Scene();
  trackRenderTarget(1);
  scene.add(new THREE.HemisphereLight(`#dff2ff`, `#4b6b3a`, 1.6));
  const sun = new THREE.DirectionalLight(`#fff4e0`, 2.6);
  sun.position.set(0.4, 0.8, 1);
  scene.add(sun);
  const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h, 0, 0.1, 100);
  cam.position.set(0, 0, 50);
  /** The tree drawn once from the side into the target. */
  const bake = () => {
    const shotMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
      shot = new THREE.Mesh(geo, shotMaterial);
    scene.add(shot);
    const prevTarget = renderer.getRenderTarget(),
      prevAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target);
    renderer.setClearColor(0, 0);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevTarget);
    renderer.setClearAlpha(prevAlpha);
    scene.remove(shot);
    shotMaterial.dispose();
  };
  bake();
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uMap: { value: null }, uSize: { value: new THREE.Vector2(w, h) } }]),
    fog: true,
    vertexShader: `
      uniform vec2 uSize; uniform float uTime, uWindStr; uniform vec2 uWindDir;
      varying vec2 vUv;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vec3 origin = instanceMatrix[3].xyz;
        float sc = length(instanceMatrix[0].xyz);
        vec3 toCam = cameraPosition - origin; toCam.y = 0.0;
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
        float hgt = position.y * uSize.y * sc;
        vec3 wp = origin + right * position.x * uSize.x * sc + vec3(0.0, hgt, 0.0);
        float ph = dot(origin.xz, vec2(0.13, 0.07));
        wp.xz += uWindDir * (0.6 + sin(uTime * 1.2 + ph) * 0.55) * uWindStr * 0.006 * hgt * hgt;
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D uMap; varying vec2 vUv;
      #include <fog_pars_fragment>
      void main() {
        vec4 c = texture2D(uMap, vUv);
        if (c.a < 0.5) discard;
        gl_FragColor = vec4(c.rgb / max(c.a, 0.001), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  material.uniforms.uMap.value = target.texture;
  Object.assign(material.uniforms, { uTime: sway.uTime, uWindStr: sway.uWindStr, uWindDir: sway.uWindDir });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), material, count);
  mesh.frustumCulled = false;
  return { mesh, target, bake };
}
