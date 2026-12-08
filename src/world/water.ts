// The pond: a flat translucent plane at the water level; depth from the height bake gives
// shallow-to-deep colour, a foam edge and the shoreline cut.
import * as THREE from 'three';
import type { Course, XZ } from '../game/types';
import { BAKE_GLSL, bakeUniforms, type Bake } from '../render/bake';
import { NOISE_GLSL } from '../render/glsl';
import { currentQuality } from '../render/quality';

export interface Water {
  mesh: THREE.Mesh;
  update(t: number, wind: XZ): void;
}

/** The pond's water, or null for a hole with no pond. */
export function createWater(course: Course, bake: Bake, sunDir: THREE.Vector3): Water | null {
  const pond = course.hole.water;
  if (!pond) return null;
  const
    // (the square nearWater's: course.ts's waterBox)
    half = Math.max(pond.rx, pond.rz) * 1.6,
    geo = new THREE.PlaneGeometry(half * 2, half * 2, 1, 1).rotateX(-Math.PI / 2),
    uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uWaterY: { value: course.waterY },
        uSunDir: { value: sunDir.clone().normalize() },
        uWind: { value: new THREE.Vector2() },
      },
    ]);
  Object.assign(uniforms, bakeUniforms(bake));
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      fog: true,
      // the quality tier's detail: 0 drops the wave normals and the foam noise
      defines: { WATER_DETAIL: currentQuality().waterDetail },
      vertexShader: `
      varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
      fragmentShader: `
      uniform float uTime, uWaterY;
      uniform vec3 uSunDir;
      uniform vec2 uWind;
      varying vec3 vWorld;
      ${BAKE_GLSL}
      ${NOISE_GLSL}
      #include <fog_pars_fragment>
      float waves(vec2 p) {
        vec2 drift = uWind * uTime * 0.15;
        return vnoise(p * 0.9 + drift + vec2(uTime * 0.07, 0.0)) * 0.6 + vnoise(p * 2.3 - drift * 1.6 + vec2(0.0, uTime * 0.11)) * 0.4;
      }
      void main() {
        float ground = bakeHeight(vWorld.xz);
        float depth = uWaterY - ground;
        if (depth < 0.0) discard;
        #if WATER_DETAIL > 0
        float e = 0.15;
        float h = waves(vWorld.xz);
        vec3 n = normalize(vec3(h - waves(vWorld.xz + vec2(e, 0.0)), e * 2.5, h - waves(vWorld.xz + vec2(0.0, e))));
        #else
        vec3 n = vec3(0.0, 1.0, 0.0);
        #endif
        vec3 v = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
        vec3 shallow = vec3(0.20, 0.42, 0.38), deep = vec3(0.05, 0.20, 0.30);
        vec3 col = mix(shallow, deep, smoothstep(0.0, 1.4, depth));
        vec3 sky = vec3(0.62, 0.78, 0.92);
        col = mix(col, sky, 0.15 + 0.7 * fres);
        float spec = pow(max(dot(reflect(-uSunDir, n), v), 0.0), 180.0);
        col += vec3(1.0, 0.95, 0.85) * spec * 1.8;
        #if WATER_DETAIL > 0
        float foam = (1.0 - smoothstep(0.0, 0.07, depth)) * (0.6 + 0.4 * vnoise(vWorld.xz * 6.0 + uTime));
        #else
        float foam = (1.0 - smoothstep(0.0, 0.07, depth)) * 0.8;
        #endif
        col = mix(col, vec3(0.92, 0.95, 0.95), foam * 0.7);
        float alpha = mix(0.55, 0.92, smoothstep(0.0, 0.8, depth));
        gl_FragColor = vec4(col * 1.6, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    }),
  );
  mesh.material.userData.detail = `water`;
  mesh.position.set(pond.x, course.waterY, pond.z);
  return {
    mesh,
    update(t, wind) {
      uniforms.uTime.value = t;
      uniforms.uWind.value.set(wind.x, wind.z);
    },
  };
}
