// Arcade's enemies on screen: each enemy's mesh (meshes.ts) showing its state, the mower's
// stripes where the groundskeeper has cut and his route ahead (the telegraph), feathers and
// dirt on a hit, the golfer staggering when knocked, and the sounds through the mixer's sfx
// bus (sounds.ts). Meshes are made as enemies appear (a pressure spawn too) and all freed when
// the hole changes (the hole change's resource counts stay clean). Reads the session; never
// changes the game.
import * as THREE from 'three';
import type { Sound } from '../../audio/sound';
import { CONFIG } from '../../config';
import type { HazardField } from '../../game/entities/field';
import type { SpawnState } from '../../game/enemies';
import type { EnemyBody, EnemyEvent } from '../../game/enemies';
import type { Session } from '../../game/session';
import type { Golfer } from '../../player/golfer';
import { disposeObject } from '../../render/dispose';
import { createParticles } from '../entities/particles';
import type { Stage } from '../scene';
import { gooseMesh, gopherMesh, keeperMesh, ploverMesh, type EnemyMesh } from './meshes';
import { mowerTick, playEnemy } from './sounds';

const K = CONFIG[`arcade.enemies`];
/** The most stripe cells drawn on a hole. */
const MAX_CUTS = 6000;
/** Route points drawn ahead of the mower. */
const AHEAD = 8;
/** A far enemy's marker: shown beyond `near` metres from the camera, `size` of the screen's height. */
const MARK = { near: 35, size: 0.045, lift: 2.2 };

/** The far marker's face: a red disc with a white "!" (drawn once). */
function markTexture(): THREE.Texture {
  const c = document.createElement(`canvas`);
  c.width = c.height = 64;
  const g = c.getContext(`2d`)!;
  g.fillStyle = `#e0322b`;
  g.strokeStyle = `#ffffff`;
  g.lineWidth = 5;
  g.beginPath();
  g.arc(32, 32, 26, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = `#ffffff`;
  g.font = `bold 40px sans-serif`;
  g.textAlign = `center`;
  g.textBaseline = `middle`;
  g.fillText(`!`, 32, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface EnemyView {
  update(dt: number): void;
}

export function createEnemyView(stage: Stage, session: Session, sound: Sound, golfer: Golfer): EnemyView {
  const { scene, camera } = stage,
    bits = createParticles(300, 0.12);
  scene.add(bits.object);
  let field: HazardField | null = null,
    group: THREE.Group | null = null,
    meshes = new Map<string, { mesh: EnemyMesh; body: EnemyBody; mark: THREE.Sprite }>(),
    markMaterial: THREE.SpriteMaterial | null = null,
    stripes: THREE.InstancedMesh | null = null,
    drawnCuts = 0,
    route: THREE.Line | null = null,
    engine = 0,
    time = 0;
  const col = new THREE.Color(),
    m4 = new THREE.Matrix4(),
    v = new THREE.Vector3(),
    LIGHT = new THREE.Color(`#9ad46a`),
    DARK = new THREE.Color(`#5f9c3d`);
  const ground = (x: number, z: number) => session.groundAt(x, z);

  function teardown(): void {
    if (group) {
      scene.remove(group);
      disposeObject(group);
      group = null;
    }
    meshes = new Map();
    markMaterial?.map?.dispose();
    markMaterial?.dispose();
    markMaterial = null;
    stripes = null;
    route = null;
    drawnCuts = 0;
    field = null;
    bits.clear();
  }

  function build(f: HazardField): void {
    field = f;
    group = new THREE.Group();
    group.name = `enemies`;
    scene.add(group);
    if (!f.entities.live.some(l => l.def.type === `enemy_spawn` && (l.def.params?.kind === `groundskeeper`))) return;
    // the mower's stripes: one flat quad per cut cell, light or dark, just over the turf
    const cell = K.groundskeeper.cell,
      quad = new THREE.PlaneGeometry(cell, cell).rotateX(-Math.PI / 2),
      m = new THREE.MeshLambertMaterial({ color: `#ffffff`, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    stripes = new THREE.InstancedMesh(quad, m, MAX_CUTS);
    stripes.count = 0;
    stripes.receiveShadow = true;
    stripes.frustumCulled = false;
    stripes.name = `mower-stripes`;
    group.add(stripes);
    // the route ahead: a dashed orange line on the ground
    const g = new THREE.BufferGeometry();
    g.setAttribute(`position`, new THREE.BufferAttribute(new Float32Array((AHEAD + 1) * 3), 3));
    route = new THREE.Line(g, new THREE.LineDashedMaterial({ color: `#ff8a1f`, dashSize: 1.2, gapSize: 0.8, transparent: true, opacity: 0.9 }));
    route.frustumCulled = false;
    route.name = `mower-route`;
    group.add(route);
  }

  /** A body's mesh, made the first time it is seen. */
  function meshFor(id: string, b: EnemyBody): { mesh: EnemyMesh; mark: THREE.Sprite } {
    let e = meshes.get(id);
    if (!e) {
      const mesh = b.kind === `plover` ? ploverMesh() : b.kind === `gopher` ? gopherMesh() : b.kind === `goose` ? gooseMesh() : keeperMesh();
      // a far enemy's marker, a fixed size on screen (so one 200 m off is seen from the tee)
      markMaterial ??= new THREE.SpriteMaterial({ map: markTexture(), sizeAttenuation: false, depthTest: false, transparent: true });
      const mark = new THREE.Sprite(markMaterial);
      mark.scale.setScalar(MARK.size);
      mark.renderOrder = 5;
      mark.name = `enemy-mark`;
      group!.add(mesh.group, mark);
      e = { mesh, body: b, mark };
      meshes.set(id, e);
    }
    return e;
  }

  function burst(x: number, z: number, kind: string, n: number, speed: number): void {
    const y = ground(x, z) + 0.6;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2,
        s = speed * (0.4 + Math.random() * 0.6);
      const c =
        kind === `gopher` ? col.setHSL(0.08, 0.45, 0.25 + Math.random() * 0.15) : kind === `plover` ? col.setHSL(0.09, 0.3, 0.55 + Math.random() * 0.3) : kind === `groundskeeper` ? col.setHSL(0.12, 0.9, 0.6) : col.setHSL(0, 0, 0.92 + Math.random() * 0.08);
      bits.spawn(x, y, z, Math.cos(a) * s, 1.5 + Math.random() * 2.5, Math.sin(a) * s, 0.6 + Math.random() * 0.6, c, 1.5, kind === `goose` || kind === `plover` ? 0.25 : 1);
    }
  }

  function bodyById(id: string): EnemyBody | undefined {
    return meshes.get(id)?.body;
  }

  function onEvent(e: EnemyEvent): void {
    const x = `x` in e ? e.x : 0,
      z = `z` in e ? e.z : 0;
    playEnemy(sound, e, camera.position.distanceTo(v.set(x, ground(x, z), z)));
    if (e.type === `hit`) burst(x, z, bodyById(e.id)?.kind ?? `goose`, e.grade === `perfect` ? 26 : 14, e.grade === `perfect` ? 4 : 2.5);
    else if (e.type === `pop` || e.type === `moveBall`) burst(x, z, `gopher`, 12, 1.5);
    else if (e.type === `defeat`) burst(x, z, e.kind, 20, 3);
  }

  session.on(e => {
    if (e.type === `course`) teardown();
    else if (e.type === `enemy`) onEvent(e.event);
  });

  function update(dt: number): void {
    time += dt;
    if (session.hazards !== field) {
      teardown();
      if (session.hazards && session.state !== `loading`) build(session.hazards);
    }
    bits.update(dt);
    if (!field || !group) return;
    let mower: { b: EnemyBody; s: SpawnState } | null = null;
    for (const l of field.entities.live) {
      if (l.def.type !== `enemy_spawn`) continue;
      const s = l.state as unknown as SpawnState;
      s.bodies.forEach((b, i) => {
        const id = s.bodies.length > 1 ? `${l.def.id}#${i}` : l.def.id;
        const e = meshFor(id, b),
          gy = ground(b.x, b.z);
        e.mesh.update(b, time, ground);
        // the marker: over a live enemy that is far off and in sight (a gopher only while up; a
        // gaggle's first goose, or the first still standing)
        e.mark.position.set(b.x, gy + b.y + MARK.lift, b.z);
        e.mark.visible = s.bodies.findIndex(o => !o.defeated && !o.gone) === i && !b.defeated && !b.gone && (b.kind !== `gopher` || b.mode === `up` || b.mode === `dive`) && camera.position.distanceTo(e.mark.position) > MARK.near;
        if (b.kind === `groundskeeper` && !b.defeated && !b.gone) mower = { b, s };
      });
    }
    // the stripes: each new cut cell
    const mow = session.mow;
    if (stripes && mow) {
      for (; drawnCuts < mow.cuts.length && drawnCuts < MAX_CUTS; drawnCuts++) {
        const c = mow.cuts[drawnCuts],
          p = mow.centre(c);
        m4.makeTranslation(p.x, ground(p.x, p.z) + 0.04, p.z);
        stripes.setMatrixAt(drawnCuts, m4);
        stripes.setColorAt(drawnCuts, c.stripe ? DARK : LIGHT);
      }
      if (stripes.count !== drawnCuts) {
        stripes.count = drawnCuts;
        stripes.instanceMatrix.needsUpdate = true;
        if (stripes.instanceColor) stripes.instanceColor.needsUpdate = true;
      }
    }
    // the telegraph: the mower's next legs, from where it is
    if (route) {
      const m = mower as { b: EnemyBody; s: SpawnState } | null;
      route.visible = !!m?.s.route;
      if (m?.s.route) {
        const r = m.s.route,
          pts = r.length / 2,
          pos = route.geometry.getAttribute(`position`) as THREE.BufferAttribute;
        pos.setXYZ(0, m.b.x, ground(m.b.x, m.b.z) + 0.25, m.b.z);
        for (let k = 1, i = m.b.aux; k <= AHEAD; k++) {
          const x = r[i * 2],
            z = r[i * 2 + 1];
          pos.setXYZ(k, x, ground(x, z) + 0.25, z);
          i = i + 1 >= pts ? 1 : i + 1;
        }
        pos.needsUpdate = true;
        route.computeLineDistances();
        // the engine's putter, quieter further off
        if (m.b.mode === `mow` && session.flow.is(`walk`, `roam`, `combat`, `flight`, `rolling`, `settle`) && (engine += dt) > 0.11) {
          engine = 0;
          mowerTick(sound, camera.position.distanceTo(v.set(m.b.x, ground(m.b.x, m.b.z), m.b.z)));
        }
      }
    }
  }

  return { update };
}
