// The Arcade hole's hazards and silly green on screen: each entity's mesh (meshes.ts) showing
// its state, the moving green (greenMesh.ts), particles for blasts, spray and leaves, the
// hazards' sounds (sounds.ts), the golfer knocked by a blast, and the modifier's banner on the
// tee. Built for the session's HazardField when it changes (each Arcade hole), and freed when
// the hole changes, so the hole change still frees everything. Reads the session; never
// changes the game.
import * as THREE from 'three';
import type { Sound } from '../../audio/sound';
import { CONFIG } from '../../config';
import type { HazardField } from '../../game/entities/field';
import type { CarRoadState } from '../../game/entities/carRoad';
import { gustSpec, type GustState } from '../../game/entities/gustZone';
import { sprinklerSpec, type SprinklerState } from '../../game/entities/sprinkler';
import type { EntityEvent } from '../../game/entities/types';
import type { Session } from '../../game/session';
import type { Golfer } from '../../player/golfer';
import { disposeObject } from '../../render/dispose';
import type { Stage } from '../scene';
import type { World } from '../world';
import { createGreenMesh, type GreenMesh } from './greenMesh';
import { barrelMesh, carRoadMesh, gustMesh, sprinklerMesh, trampolineMesh, type EntityMesh } from './meshes';
import { createParticles } from './particles';
import { playHazard, sprinklerTick } from './sounds';

const H = CONFIG.arcade.hazards;

export interface EntityView {
  update(dt: number): void;
}

export function createEntityView(stage: Stage, session: Session, world: World, sound: Sound, golfer: Golfer): EntityView {
  const { scene, camera } = stage,
    fire = createParticles(400, 0.45, true),
    smoke = createParticles(500, 0.5),
    spray = createParticles(700, 0.09),
    leaves = createParticles(400, 0.16),
    flash = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.8, depthWrite: false }));
  flash.visible = false;
  scene.add(fire.object, smoke.object, spray.object, leaves.object, flash);
  const chip = document.createElement('div');
  chip.id = 'green-mod';
  chip.setAttribute('role', 'status');
  Object.assign(chip.style, {
    position: 'fixed',
    // under the run strip (Arcade's act, hole, bank), not over it
    top: 'calc(max(12px, env(safe-area-inset-top)) + 80px)',
    left: '50%',
    transform: 'translateX(-50%)',
    padding: '4px 12px',
    borderRadius: '999px',
    background: 'rgba(20, 60, 30, 0.78)',
    color: '#f4ffe6',
    font: '600 13px/1.4 system-ui, sans-serif',
    letterSpacing: '0.03em',
    pointerEvents: 'none',
    zIndex: '20',
    display: 'none',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(chip);

  let field: HazardField | null = null,
    group: THREE.Group | null = null,
    green: GreenMesh | null = null,
    meshes: { id: string; mesh: EntityMesh; nozzle?: THREE.Object3D }[] = [],
    flashT = -1,
    knock: { t: number; seconds: number; dir: number } | null = null,
    ticks = new Map<string, number>();
  const col = new THREE.Color(),
    v = new THREE.Vector3();

  function teardown(): void {
    if (group) {
      scene.remove(group);
      disposeObject(group);
      group = null;
    }
    if (green) {
      scene.remove(green.mesh);
      green.dispose();
      green = null;
    }
    meshes = [];
    field = null;
    ticks = new Map();
    for (const p of [fire, smoke, spray, leaves]) p.clear();
    flash.visible = false;
    knock = null;
    golfer.root.rotation.z = 0;
  }

  function build(f: HazardField): void {
    field = f;
    group = new THREE.Group();
    group.name = 'hazards';
    const ground = (x: number, z: number) => f.course.heightAt(x, z);
    for (const l of f.entities.live) {
      const e = l.def;
      let m: (EntityMesh & { nozzle?: THREE.Object3D }) | null = null;
      if (e.type === 'barrel') m = barrelMesh(e, ground);
      else if (e.type === 'trampoline') m = trampolineMesh(e, ground);
      else if (e.type === 'sprinkler') m = sprinklerMesh(e, ground);
      else if (e.type === 'car_road') m = carRoadMesh(e, ground, (l.state as unknown as CarRoadState).cars.length);
      else if (e.type === 'gust_zone') m = gustMesh(e, ground);
      if (!m) continue;
      group.add(m.group);
      meshes.push({ id: e.id, mesh: m, nozzle: m.nozzle });
    }
    scene.add(group);
    const terrain = world.terrain.children.find(o => (o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh) as THREE.Mesh | undefined;
    if (f.green?.timed && terrain) {
      green = createGreenMesh(f.course, f.green, terrain);
      scene.add(green.mesh);
    }
    chip.textContent = f.green ? `Silly green: ${f.green.label}` : '';
  }

  const at = (x: number, y: number, z: number) => camera.position.distanceTo(v.set(x, y, z));

  function onEvent(e: EntityEvent): void {
    const live = field?.entities.live.find(l => l.def.id === e.id),
      x = 'x' in e ? e.x : (live?.def.x ?? 0),
      z = 'z' in e ? e.z : (live?.def.z ?? 0),
      y = 'y' in e ? e.y : (field?.course.heightAt(x, z) ?? 0);
    playHazard(sound, e, at(x, y, z));
    if (e.type === 'explosion') {
      for (let i = 0; i < 90; i++) {
        const a = Math.random() * Math.PI * 2,
          up = Math.random(),
          s = 3 + Math.random() * 7;
        fire.spawn(x, y, z, Math.cos(a) * s * (1 - up * 0.5), up * s + 1, Math.sin(a) * s * (1 - up * 0.5), 0.35 + Math.random() * 0.4, col.setHSL(0.06 + Math.random() * 0.06, 1, 0.55), 2.5, 0.2);
      }
      for (let i = 0; i < 50; i++) {
        const a = Math.random() * Math.PI * 2,
          s = 0.5 + Math.random() * 2;
        smoke.spawn(x, y + Math.random(), z, Math.cos(a) * s, 0.8 + Math.random() * 1.5, Math.sin(a) * s, 1.2 + Math.random() * 1.2, col.setHSL(0, 0, 0.25 + Math.random() * 0.2), 1.2, -0.04);
      }
      for (let i = 0; i < 24; i++) {
        const a = Math.random() * Math.PI * 2,
          s = 4 + Math.random() * 6;
        smoke.spawn(x, y, z, Math.cos(a) * s, 3 + Math.random() * 5, Math.sin(a) * s, 1.4, col.set('#8f2a1a'), 0.3, 1);
      }
      flash.position.set(x, y, z);
      flashT = 0;
    } else if (e.type === 'car' || e.type === 'trampoline') {
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        smoke.spawn(x, y + 0.1, z, Math.cos(a), 0.6 + Math.random(), Math.sin(a), 0.6, col.set(e.type === 'car' ? '#d8d2c0' : '#9fc6ff'), 2, 0.05);
      }
    } else if (e.type === 'knock') {
      knock = { t: 0, seconds: e.seconds, dir: Math.random() < 0.5 ? -1 : 1 };
    }
  }

  session.on(e => {
    if (e.type === 'course') teardown();
    else if (e.type === 'hazard') onEvent(e.event);
  });

  /** The spray of a running sprinkler: drops from the nozzle along the jet. */
  function sprayFrom(id: string, s: SprinklerState, dt: number): void {
    const live = field!.entities.live.find(l => l.def.id === id)!,
      e = live.def,
      spec = sprinklerSpec(e),
      y = field!.course.heightAt(e.x, e.z) + 0.45,
      speed = Math.sqrt((spec.radius * 9.81) / Math.sin(Math.PI / 3));
    for (let i = 0; i < 6; i++) {
      const a = s.angle + (Math.random() * 2 - 1) * spec.spread * 0.6,
        k = speed * (0.45 + Math.random() * 0.55);
      spray.spawn(e.x, y, e.z, Math.cos(a) * k * 0.5, Math.sin(Math.PI / 3) * k, Math.sin(a) * k * 0.5, 1.4, col.setHSL(0.55, 0.6, 0.85 + Math.random() * 0.1), 0.2, 1);
    }
    const t = (ticks.get(id) ?? 0) + dt;
    if (t >= H.sounds.tickSeconds) {
      ticks.set(id, 0);
      sprinklerTick(sound, at(e.x, y, e.z));
    } else ticks.set(id, t);
  }

  /** A gust zone's leaves: a few drifting always, lifting as a gust comes, streaming in it. */
  function leavesIn(id: string, s: GustState): void {
    const e = field!.entities.live.find(l => l.def.id === id)!.def,
      spec = gustSpec(e),
      n = s.level > 0 ? (Math.random() < s.level ? 3 : 1) : s.warn > 0 ? (Math.random() < 0.5 + s.warn / 2 ? 1 : 0) : Math.random() < 0.08 ? 1 : 0;
    for (let i = 0; i < n; i++) {
      const r = spec.radius * Math.sqrt(Math.random()),
        a = Math.random() * Math.PI * 2,
        x = e.x + Math.cos(a) * r,
        z = e.z + Math.sin(a) * r,
        y = field!.course.heightAt(x, z) + 0.15,
        blow = spec.strength * s.level * 0.8,
        swirl = 0.6 + s.warn * 2;
      leaves.spawn(x, y, z, Math.cos(s.dir) * blow + Math.cos(a + 1.6) * swirl, 0.4 + s.warn * 2 + s.level * 2.5 * Math.random(), Math.sin(s.dir) * blow + Math.sin(a + 1.6) * swirl, 1.2 + Math.random(), col.setHSL(0.08 + Math.random() * 0.17, 0.7, 0.35 + Math.random() * 0.15), 0.8, 0.06);
    }
  }

  function update(dt: number): void {
    if (session.hazards !== field) {
      teardown();
      if (session.hazards && session.state !== 'loading') build(session.hazards);
    }
    for (const p of [fire, smoke, spray, leaves]) p.update(dt);
    if (flashT >= 0) {
      flashT += dt;
      const k = flashT / 0.25;
      flash.visible = k < 1;
      flash.scale.setScalar(0.5 + k * H.barrel.blastRadius * 0.6);
      (flash.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k);
      if (k >= 1) flashT = -1;
    }
    if (!field) {
      chip.style.display = 'none';
      return;
    }
    for (const { id, mesh } of meshes) {
      const live = field.entities.live.find(l => l.def.id === id)!;
      // cleared by a boom ball's blast (the walk branch): gone
      mesh.group.visible = !live.cleared;
      if (live.cleared) continue;
      mesh.update(live.state, field.t);
      if (live.def.type === 'sprinkler' && (live.state as unknown as SprinklerState).on) sprayFrom(id, live.state as unknown as SprinklerState, dt);
      if (live.def.type === 'gust_zone') leavesIn(id, live.state as unknown as GustState);
    }
    if (green) {
      green.update(field.t);
      // the slope arrows are the static green's; they would lie on a moving one
      world.slopeMesh.visible = false;
    }
    // knocked by a blast: a stagger that dies away
    if (knock) {
      knock.t += dt;
      const f = knock.t / knock.seconds;
      golfer.root.rotation.z = f < 1 ? knock.dir * 0.45 * (1 - f) * Math.sin(knock.t * 16) : 0;
      if (f >= 1) knock = null;
    }
    // the modifier's banner on the tee: the flyover and the first shot
    chip.style.display = field.green && (session.state === 'flyover' || (session.stroke === 1 && session.flow.is('address', 'swing'))) ? 'block' : 'none';
  }

  return { update };
}
