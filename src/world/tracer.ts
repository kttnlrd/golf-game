// The tracer: a line behind the ball in flight that fades with age, so it is brightest at
// the ball and gone a few seconds behind it (render.tracerFadeSeconds). Each point keeps the
// time it was laid down; the shader turns age into opacity. Only the new point is uploaded.
import * as THREE from 'three';
import { CONFIG } from '../config';

const R = CONFIG.render;

export interface Tracer {
  object: THREE.Line;
  /** Starts a new trace. */
  clear(): void;
  /** Adds the ball's position at a time (s); ignored once the buffer is full. */
  add(x: number, y: number, z: number, time: number): void;
  /** Each frame: the time now, which ages every point. */
  update(time: number): void;
}

export function createTracer(): Tracer {
  const n = R.tracerPoints,
    geo = new THREE.BufferGeometry(),
    pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3),
    born = new THREE.BufferAttribute(new Float32Array(n), 1);
  pos.setUsage(THREE.DynamicDrawUsage);
  born.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute(`position`, pos);
  geo.setAttribute(`born`, born);
  geo.setDrawRange(0, 0);
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uNow: { value: 0 }, uFade: { value: R.tracerFadeSeconds }, uOpacity: { value: R.tracerOpacity } },
    ]),
    fog: true,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float born;
      uniform float uNow, uFade;
      varying float vAge;
      #include <fog_pars_vertex>
      void main() {
        vAge = (uNow - born) / uFade;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float uOpacity;
      varying float vAge;
      #include <fog_pars_fragment>
      void main() {
        float a = uOpacity * clamp(1.0 - vAge, 0.0, 1.0);
        if (a <= 0.0) discard;
        gl_FragColor = vec4(1.0, 1.0, 1.0, a);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const object = new THREE.Line(geo, material);
  object.frustumCulled = false;
  let count = 0;
  return {
    object,
    clear() {
      count = 0;
      geo.setDrawRange(0, 0);
    },
    add(x, y, z, time) {
      if (count >= n) return;
      pos.setXYZ(count, x, y, z);
      born.setX(count, time);
      pos.clearUpdateRanges();
      born.clearUpdateRanges();
      // only the new point goes to the GPU (and the first upload covers the whole buffer)
      pos.addUpdateRange(count * 3, 3);
      born.addUpdateRange(count, 1);
      pos.needsUpdate = born.needsUpdate = true;
      count++;
      geo.setDrawRange(0, count);
    },
    update(time) {
      material.uniforms.uNow.value = time;
    },
  };
}
