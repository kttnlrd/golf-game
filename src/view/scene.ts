// The renderer, the scene with its sky and light, the camera and the window's size. The pixel
// ratio and the sun's shadow are the quality tiers' (render/quality.ts, installed by
// app/robust.ts). Draws what the other views put in the scene; knows nothing of the game.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { CONFIG } from '../config';
import type { SkyLook } from '../game/style';

const R = CONFIG.render;
const CAM = CONFIG.camera;

export interface Stage {
  canvas: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** The sun's direction (the bake's light, the ball's shading). */
  sunDir: THREE.Vector3;
  /** The sun (its shadow follows the quality tier). */
  sun: THREE.DirectionalLight;
  /** Moves the sun's shadow box with what the camera looks at. */
  followSun(p: { x: number; y: number; z: number }): void;
  /** The sky, fog and the land's bounce light for a hole's style (game/style.ts skyFor). */
  setSky(look: SkyLook): void;
  /** Called with the window's height on every resize (the dots' size follows it). */
  onResize(fn: (height: number) => void): void;
  render(): void;
}

export function createStage(): Stage {
  const canvas = document.getElementById(`game`) as HTMLCanvasElement,
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true }),
    maxPixelRatio = Math.min(window.devicePixelRatio, R.maxPixelRatio);
  renderer.setPixelRatio(maxPixelRatio);
  renderer.shadowMap.enabled = true;
  // PCF: three 0.187 dropped PCFSoftShadowMap and drew PCF in its place with a warning
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = 4; // ACESFilmicToneMapping
  renderer.toneMappingExposure = R.exposure;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(R.fogColor, R.fogNear, R.fogFar);
  const camera = new THREE.PerspectiveCamera(CAM.fov, 1, CAM.near, CAM.far),
    sky = new Sky();
  sky.scale.setScalar(R.skyScale);
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(R.sunElevationDeg), THREE.MathUtils.degToRad(R.sunAzimuthDeg));
  sky.material.uniforms.sunPosition.value.copy(sunDir);
  sky.material.uniforms.turbidity.value = R.turbidity;
  sky.material.uniforms.rayleigh.value = R.rayleigh;
  scene.add(sky);
  const hemi = new THREE.HemisphereLight(`#dff2ff`, `#4b6b3a`, R.hemiIntensity);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(`#fff4e0`, R.sunIntensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(R.shadowMapSize, R.shadowMapSize);
  Object.assign(sun.shadow.camera, { left: -R.shadowBox, right: R.shadowBox, top: R.shadowBox, bottom: -R.shadowBox, near: 1, far: R.shadowFar });
  sun.shadow.bias = R.shadowBias;
  scene.add(sun, sun.target);

  const resizers: ((h: number) => void)[] = [];
  function resize(): void {
    const w = window.innerWidth,
      h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    for (const fn of resizers) fn(h);
    const portraitPhone = h > w && matchMedia(`(pointer: coarse)`).matches;
    document.getElementById(`rotate`)!.classList.toggle(`hidden`, !portraitPhone);
  }
  window.addEventListener(`resize`, resize);
  resize();

  return {
    canvas,
    renderer,
    scene,
    camera,
    sunDir,
    sun,
    followSun(p) {
      sun.position.set(p.x + sunDir.x * R.sunDistance, p.y + sunDir.y * R.sunDistance, p.z + sunDir.z * R.sunDistance);
      sun.target.position.set(p.x, p.y, p.z);
    },
    setSky(look) {
      const fog = scene.fog as THREE.Fog;
      fog.color.set(look.fogColor);
      fog.near = look.fogNear;
      fog.far = look.fogFar;
      sky.material.uniforms.turbidity.value = look.turbidity;
      sky.material.uniforms.rayleigh.value = look.rayleigh;
      hemi.groundColor.set(look.hemiGround);
    },
    onResize(fn) {
      resizers.push(fn);
      fn(window.innerHeight);
    },
    render() {
      renderer.render(scene, camera);
    },
  };
}
