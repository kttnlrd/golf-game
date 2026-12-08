// Things drawn over the course: the preview dots, the landing ring and the ball (a lit
// sprite with a halo, so it reads at any distance).
import * as THREE from 'three';
import type { XYZ } from '../game/types';

export interface Dots {
  object: THREE.Points;
  material: THREE.ShaderMaterial;
  /** The dots at points, raised by lift; fadeTo < 1 fades them from full to that opacity. */
  set(points: XYZ[], lift?: number, fadeTo?: number): void;
  setViewport(height: number): void;
}

/** Round screen-sized dots with a dark rim (carry line, dispersion markers, putt line). */
export function createDots(
  max: number,
  { color = `#ffffff`, size = 0.45, opacity = 0.95 }: { color?: string; size?: number; opacity?: number } = {},
): Dots {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(`position`, new THREE.BufferAttribute(new Float32Array(max * 3), 3));
  geo.setAttribute(`alpha`, new THREE.BufferAttribute(new Float32Array(max).fill(1), 1));
  geo.setDrawRange(0, 0);
  const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uSize: { value: size },
        uOpacity: { value: opacity },
        uScale: { value: 800 },
      },
      vertexShader: `
      uniform float uSize, uScale;
      attribute float alpha;
      varying float vAlpha;
      void main() {
        vAlpha = alpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uSize * uScale / -mv.z, 3.0, 28.0);
      }`,
      fragmentShader: `
      uniform vec3 uColor; uniform float uOpacity;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = 1.0 - smoothstep(0.75, 1.0, d);
        float rim = smoothstep(0.55, 0.8, d) * (1.0 - smoothstep(0.8, 1.0, d));
        if (a <= 0.0) discard;
        gl_FragColor = vec4(mix(uColor, vec3(0.1, 0.2, 0.12), rim * 0.6), a * uOpacity * vAlpha);
      }`,
    }),
    object = new THREE.Points(geo, material);
  object.frustumCulled = false;
  object.renderOrder = 2;
  return {
    object,
    material,
    set(points, lift = 0.07, fadeTo = 1) {
      const arr = geo.attributes.position.array as Float32Array,
        alpha = geo.attributes.alpha.array as Float32Array,
        n = Math.min(points.length, max);
      for (let i = 0; i < n; i++) {
        arr[i * 3] = points[i].x;
        arr[i * 3 + 1] = points[i].y + lift;
        arr[i * 3 + 2] = points[i].z;
        alpha[i] = n > 1 ? 1 - (1 - fadeTo) * (i / (n - 1)) : 1;
      }
      geo.setDrawRange(0, n);
      geo.attributes.position.needsUpdate = true;
      geo.attributes.alpha.needsUpdate = true;
    },
    setViewport(height) {
      material.uniforms.uScale.value = height * 1.1;
    },
  };
}

/** The pulsing landing ring. */
export function createLandingRing(): { mesh: THREE.Mesh; update(t: number): void } {
  const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(`#ffffff`) } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
      varying vec2 vUv; uniform float uTime; uniform vec3 uColor;
      void main() {
        float r = length(vUv);
        float w = fwidth(r) * 1.5;
        float ring = smoothstep(0.78 - w, 0.78, r) * (1.0 - smoothstep(0.92, 0.92 + w, r));
        float inner = (1.0 - smoothstep(0.0, 0.78, r)) * 0.12;
        float pulse = 0.75 + 0.25 * sin(uTime * 4.0);
        float a = max(ring * pulse, inner);
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
    }),
    mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), material);
  mesh.renderOrder = 2;
  return {
    mesh,
    update(t) {
      material.uniforms.uTime.value = t;
    },
  };
}

/** The ball: a camera-facing quad shaded as a sphere lit by the sun, with a soft halo. */
export function createBallSprite(sunDir: THREE.Vector3): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uSun: { value: sunDir.clone().normalize() }, uHalo: { value: 1 } },
      vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float s = length(vec3(modelMatrix[0].x, modelMatrix[0].y, modelMatrix[0].z));
        mv.xy += position.xy * s;
        gl_Position = projectionMatrix * mv;
      }`,
      fragmentShader: `
      varying vec2 vUv; uniform vec3 uSun; uniform float uHalo;
      void main() {
        // inner 40% of the quad is the ball, the rest is halo
        vec2 p = vUv / 0.4;
        float r2 = dot(p, p);
        if (r2 <= 1.0) {
          vec3 n = vec3(p.x, p.y, sqrt(1.0 - r2));
          vec3 l = normalize(vec3(uSun.x, uSun.y, 0.6));
          float diff = 0.55 + 0.45 * max(dot(n, l), 0.0);
          float rim = smoothstep(0.85, 1.0, r2);
          gl_FragColor = vec4(vec3(diff) * (1.0 - rim * 0.25), 1.0);
        } else {
          float r = sqrt(r2) * 0.4;
          float a = (1.0 - smoothstep(0.4, 1.0, r)) * 0.55 * uHalo;
          if (a < 0.01) discard;
          gl_FragColor = vec4(1.0, 1.0, 1.0, a);
        }
      }`,
    }),
    mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}
