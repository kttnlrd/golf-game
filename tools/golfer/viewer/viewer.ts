// The golfer GLB in a neutral scene: window.sheet(opts) draws a grid, one row per clip time and
// one column per view, each tile lit and framed the same, the skeleton optionally on top.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const canvas = document.getElementById(`c`) as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color(`#9aa3ad`);
scene.add(new THREE.HemisphereLight(`#ffffff`, `#556070`, 1.6));
const sun = new THREE.DirectionalLight(`#ffffff`, 2.2);
sun.position.set(3, 6, 4);
scene.add(sun);
const grid = new THREE.GridHelper(4, 16, `#555`, `#777`);
scene.add(grid);

interface SheetOpts {
  glb: string;
  clip: string;
  times: number[];
  views: string[];
  tile?: [number, number];
  skeleton?: boolean;
  lod?: number;
  label?: string;
  focus?: string;
  radius?: number;
}
const cache = new Map<string, { scene: THREE.Group; clips: THREE.AnimationClip[] }>();
let current: THREE.Group | null = null;

async function load(url: string) {
  if (!cache.has(url)) {
    const l = new GLTFLoader();
    l.setMeshoptDecoder(MeshoptDecoder);
    const g = await l.loadAsync(url);
    // as the game draws it (golferModel.ts): both sides, alpha cut out
    g.scene.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[]) {
        mat.side = THREE.DoubleSide;
        if (mat.transparent || mat.alphaTest > 0) {
          mat.alphaTest = 0.5;
          mat.transparent = false;
        }
      }
    });
    // a stand-in club on each club bone: the shaft along the bone's +y from the grip's end
    for (const [name, len] of [[`ClubR`, 0.85], [`ClubL`, 0.85]] as const) {
      const b = g.scene.getObjectByName(name);
      if (!b) continue;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.006, len, 6), new THREE.MeshStandardMaterial({ color: name === `ClubR` ? `#222` : `#844` }));
      shaft.position.y = len / 2;
      shaft.name = `stand-in ${name}`;
      b.add(shaft);
    }
    cache.set(url, { scene: g.scene, clips: g.animations });
  }
  return cache.get(url)!;
}

// views: the golfer faces +x in the game frame (the GLB is Y up; Blender +X forward = three +X)
const VIEWS: Record<string, [number, number, number]> = {
  front: [1, 0, 0],
  back: [-1, 0, 0],
  side: [0, 0, 1], // his right? glTF z = -blender y: +z is his right side (trail side)
  left: [0, 0, -1],
  q: [0.75, 0, 0.66],
  qb: [-0.7, 0, -0.7],
  top: [0.2, 1, 0.1],
};

(window as any).sheet = async (o: SheetOpts) => {
  const g = await load(o.glb);
  if (current) scene.remove(current);
  current = g.scene;
  scene.add(current);
  const lods = [current.getObjectByName(`LOD0`), current.getObjectByName(`LOD1`)];
  const atBall = [`swing`, `address`, `putt`, `putt_address`].includes(o.clip);
  current.getObjectByName(`stand-in ClubR`)!.visible = atBall;
  current.getObjectByName(`stand-in ClubL`)!.visible = !atBall && o.clip !== `rest`;
  lods.forEach((m, i) => m && (m.visible = i === (o.lod ?? 0)));
  const mixer = new THREE.AnimationMixer(current);
  const rest = o.clip === `rest`;
  const clip = rest ? new THREE.AnimationClip(`rest`, 1, []) : g.clips.find(c => c.name === o.clip);
  mixer.stopAllAction();
  current.traverse(ob => (ob as THREE.SkinnedMesh).isSkinnedMesh && (ob as THREE.SkinnedMesh).skeleton.pose());
  if (!clip) throw new Error(`no clip ${o.clip}: ${g.clips.map(c => c.name).join(',')}`);
  const act = mixer.clipAction(clip);
  act.play();
  act.paused = true;
  const [tw, th] = o.tile ?? [260, 340];
  const W = tw * o.views.length,
    H = th * o.times.length;
  renderer.setSize(W, H, false);
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  renderer.setScissorTest(true);
  const cam = new THREE.PerspectiveCamera(30, tw / th, 0.05, 50);
  let helper: THREE.SkeletonHelper | null = null;
  const lab = document.getElementById(`lab`)!;
  lab.innerHTML = ``;
  for (let r = 0; r < o.times.length; r++) {
    act.time = o.times[r];
    mixer.update(0);
    current.updateMatrixWorld(true);
    if (helper) scene.remove(helper);
    helper = null;
    if (o.skeleton) {
      helper = new THREE.SkeletonHelper(current);
      (helper.material as THREE.LineBasicMaterial).depthTest = false;
      scene.add(helper);
    }
    // frame on the body's bounds
    const box = new THREE.Box3();
    current.traverse(ob => {
      const m = ob as THREE.SkinnedMesh;
      if (m.isSkinnedMesh && m.parent?.visible !== false && m.visible) {
        const b = new THREE.Box3();
        m.computeBoundingBox();
        // skinned bounds: sample vertices
        const pos = m.geometry.attributes.position, v = new THREE.Vector3();
        for (let i = 0; i < pos.count; i += 7) {
          m.getVertexPosition(i, v);
          v.applyMatrix4(m.matrixWorld);
          b.expandByPoint(v);
        }
        box.union(b);
      }
    });
    let c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    let rad = Math.max(1.05, size.y * 0.62);
    if (o.focus) {
      c = current.getObjectByName(o.focus)!.getWorldPosition(new THREE.Vector3());
      rad = o.radius ?? 0.3;
    }
    for (let col = 0; col < o.views.length; col++) {
      const d = new THREE.Vector3(...VIEWS[o.views[col]]).normalize();
      cam.position.copy(c).addScaledVector(d, rad / Math.tan(THREE.MathUtils.degToRad(15)));
      cam.position.y += 0.15;
      if (o.views[col] === `top`) cam.up.set(1, 0, 0);
      else cam.up.set(0, 1, 0);
      cam.lookAt(c);
      const x = col * tw,
        y = H - (r + 1) * th;
      renderer.setViewport(x, y, tw, th);
      renderer.setScissor(x, y, tw, th);
      renderer.render(scene, cam);
      const d2 = document.createElement(`div`);
      d2.style.cssText = `position:absolute;left:${x + 4}px;top:${r * th + 2}px;color:#111`;
      d2.textContent = `${o.label ?? ``} ${o.clip} t=${o.times[r].toFixed(2)} ${o.views[col]}`;
      lab.appendChild(d2);
    }
  }
  if (helper) scene.remove(helper);
  return { W, H, duration: clip.duration };
};
(window as any).ready = true;
