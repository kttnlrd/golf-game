// A small CPU particle pool drawn as round points: the barrels' fire and smoke, the
// sprinklers' spray, the gusts' leaves. Made once for the game (not per hole); dead particles
// are parked out of sight. Looks only: nothing here touches the game.
import * as THREE from 'three';
import { CONFIG } from '../../config';

export interface Particles {
  object: THREE.Points;
  /** A particle at a point with a velocity (m/s), living `life` seconds, of a colour; drag
   * (per second) slows it, gravity scales the fall (negative rises: smoke). */
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, color: THREE.Color, drag?: number, gravity?: number): void;
  update(dt: number): void;
  /** Every particle gone (a new hole). */
  clear(): void;
}

const PARK = -1e5;

/** A small round dot (white, its edge fading), shared by every pool. */
let DOT: THREE.DataTexture | null = null;
function dot(): THREE.DataTexture {
  if (DOT) return DOT;
  const n = 16,
    data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(i + 0.5 - n / 2, j + 0.5 - n / 2) / (n / 2),
        k = (j * n + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(255 * Math.max(0, Math.min(1, (1 - d) * 3)));
    }
  DOT = new THREE.DataTexture(data, n, n);
  DOT.needsUpdate = true;
  return DOT;
}

/** The most of the screen's height a particle may cover, and how near the camera one is
 * still drawn (m): a leaf blown past the putting view's camera must not fill it. */
const P = CONFIG.arcade.hazards.particles;

/** A pool of `max` particles of a world size (m); additive for fire, normal for the rest. */
export function createParticles(max: number, size: number, additive = false): Particles {
  const pos = new Float32Array(max * 3).fill(PARK),
    col = new Float32Array(max * 3),
    vel = new Float32Array(max * 3),
    life = new Float32Array(max),
    age = new Float32Array(max),
    base = new Float32Array(max * 3),
    drag = new Float32Array(max),
    grav = new Float32Array(max),
    geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
      size,
      // round, soft-edged points
      map: dot(),
      alphaTest: 0.05,
      vertexColors: true,
      transparent: true,
      opacity: additive ? 1 : 0.95,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      sizeAttenuation: true,
    }),
    object = new THREE.Points(geo, mat);
  // the size on screen capped (a share of the view's height) and none drawn right by the camera
  mat.onBeforeCompile = shader => {
    shader.uniforms.uMaxShare = { value: P.maxScreenShare };
    shader.uniforms.uNear = { value: P.nearCull };
    shader.vertexShader = shader.vertexShader
      .replace('uniform float scale;', 'uniform float scale;\nuniform float uMaxShare;\nuniform float uNear;')
      .replace('#include <logdepthbuf_vertex>', 'gl_PointSize = min(gl_PointSize, uMaxShare * 2.0 * scale);\n\tif (-mvPosition.z < uNear) gl_PointSize = 0.0;\n\t#include <logdepthbuf_vertex>');
  };
  object.frustumCulled = false;
  object.renderOrder = 3;
  let next = 0,
    alive = 0;
  return {
    object,
    spawn(x, y, z, vx, vy, vz, l, c, d = 0, g = 1) {
      const i = next;
      next = (next + 1) % max;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      vel[i * 3] = vx;
      vel[i * 3 + 1] = vy;
      vel[i * 3 + 2] = vz;
      base[i * 3] = c.r;
      base[i * 3 + 1] = c.g;
      base[i * 3 + 2] = c.b;
      life[i] = l;
      age[i] = 0;
      drag[i] = d;
      grav[i] = g;
      alive = Math.min(max, alive + 1);
    },
    update(dt) {
      if (!alive || dt <= 0) return;
      let any = 0;
      for (let i = 0; i < max; i++) {
        if (life[i] <= 0) continue;
        age[i] += dt;
        if (age[i] >= life[i]) {
          life[i] = 0;
          pos[i * 3 + 1] = PARK;
          continue;
        }
        any++;
        const k = Math.exp(-drag[i] * dt);
        vel[i * 3] *= k;
        vel[i * 3 + 2] *= k;
        vel[i * 3 + 1] = vel[i * 3 + 1] * k - 9.81 * grav[i] * dt;
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        // fire fades to nothing (additive: darker is fainter); the rest keep their colour
        const f = 1 - age[i] / life[i],
          a = additive ? f * f : 1;
        col[i * 3] = base[i * 3] * a;
        col[i * 3 + 1] = base[i * 3 + 1] * a;
        col[i * 3 + 2] = base[i * 3 + 2] * a;
      }
      alive = any;
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    },
    clear() {
      life.fill(0);
      for (let i = 0; i < max; i++) pos[i * 3 + 1] = PARK;
      geo.attributes.position.needsUpdate = true;
      alive = 0;
    },
  };
}
