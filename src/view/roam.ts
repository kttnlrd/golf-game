// Arcade's walk on screen (the walk branch's view): the pickups lying in the rough (small, with
// a glint every few seconds that draws the eye from afar: gold, or white for a lost ball), the
// pop and sound when one is taken, the boom ball's shock ring, and the split ball's side balls
// in flight and fading where they stopped. Reads the session; never changes the game.
import * as THREE from 'three';
import type { Sound } from '../audio/sound';
import { CONFIG } from '../config';
import type { HazardField } from '../game/entities/field';
import type { PickupState } from '../game/entities/pickup';
import type { Session } from '../game/session';
import { disposeObject } from '../render/dispose';
import { BALL_COLOURS } from '../ui/roam';
import type { Stage } from './scene';

const P = CONFIG[`arcade.walk`].pickups;
const SB = CONFIG[`arcade.walk`].balls;

export interface RoamView {
  update(dt: number): void;
}

/** A soft four-pointed star, drawn once, for the glints. */
function glintTexture(): THREE.Texture {
  const c = document.createElement(`canvas`);
  c.width = c.height = 64;
  const g = c.getContext(`2d`)!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, `rgba(255,255,255,1)`);
  r.addColorStop(0.18, `rgba(255,255,255,0.65)`);
  r.addColorStop(0.5, `rgba(255,255,255,0.08)`);
  r.addColorStop(1, `rgba(255,255,255,0)`);
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = `rgba(255,255,255,0.9)`;
  g.beginPath();
  g.moveTo(32, 0);
  g.lineTo(35, 29);
  g.lineTo(64, 32);
  g.lineTo(35, 35);
  g.lineTo(32, 64);
  g.lineTo(29, 35);
  g.lineTo(0, 32);
  g.lineTo(29, 29);
  g.closePath();
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A pickup's look by kind: small, so it is found by its glint more than its shape. */
function pickupMesh(kind: string, itemId: string | undefined): THREE.Object3D {
  const g = new THREE.Group();
  const std = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.2, ...o });
  if (kind === `coins`) {
    const m = std(`#f2c230`, { metalness: 0.8, roughness: 0.3, emissive: `#4a3500` });
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.035, 18), m);
      c.position.set((i - 1) * 0.05, 0.03 + i * 0.04, (i % 2) * 0.04);
      c.rotation.z = (i - 1) * 0.25;
      g.add(c);
    }
  } else if (kind === `ball`) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), std(BALL_COLOURS[itemId ?? ``] ?? `#ffd84a`, { emissive: BALL_COLOURS[itemId ?? ``] ?? `#ffd84a`, emissiveIntensity: 0.35 }));
    b.position.y = 0.09;
    g.add(b);
  } else if (kind === `repair`) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.22), std(`#d33b2c`));
    box.position.y = 0.1;
    const bar = std(`#ffffff`, { metalness: 0 });
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.226), bar),
      v = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.226), bar);
    h.position.y = v.position.y = 0.1;
    g.add(box, h, v);
  } else if (kind === `club_part`) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.08), std(`#c9d1da`, { metalness: 0.9, roughness: 0.25 }));
    head.position.y = 0.04;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 8), std(`#9aa3ab`, { metalness: 0.9 }));
    shaft.rotation.z = Math.PI / 2.4;
    shaft.position.set(0.2, 0.06, 0);
    g.add(head, shaft);
  } else {
    // a lost ball: a golf ball half hidden in the grass
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), std(`#f6f6f2`, { metalness: 0 }));
    b.position.y = 0.025;
    g.add(b);
  }
  return g;
}

export function createRoamView(stage: Stage, session: Session, sound: Sound): RoamView {
  const { scene, camera } = stage,
    tex = glintTexture(),
    v = new THREE.Vector3();
  let field: HazardField | null = null,
    group: THREE.Group | null = null,
    items: { id: string; obj: THREE.Object3D; glint: THREE.Sprite; next: number; t: number; pop: number; white: boolean; spin: number }[] = [];

  // the split ball's side balls and the ones left fading
  const splitMat = [0, 1, 2, 3].map(() => new THREE.MeshStandardMaterial({ color: `#fffbe8`, emissive: `#ffd84a`, emissiveIntensity: 0.25, transparent: true }));
  const splitBalls = splitMat.map(m => new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), m));
  for (const b of splitBalls) {
    b.visible = false;
    scene.add(b);
  }
  // the boom ball's shock ring
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ color: `#ffcf6b`, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  scene.add(ring);
  let ringT = -1;

  function teardown(): void {
    if (group) {
      scene.remove(group);
      disposeObject(group);
      group = null;
    }
    items = [];
    field = null;
  }

  function build(f: HazardField): void {
    field = f;
    group = new THREE.Group();
    group.name = `pickups`;
    for (const l of f.entities.live) {
      if (l.def.type !== `pickup`) continue;
      const e = l.def,
        kind = typeof e.params?.kind === `string` ? e.params.kind : `coins`,
        obj = pickupMesh(kind, typeof e.params?.item === `string` ? e.params.item : undefined),
        y = f.course.heightAt(e.x, e.z),
        white = kind === `lost_ball`,
        glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: white ? `#ffffff` : `#ffe28a`, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
      obj.position.set(e.x, y, e.z);
      glint.position.set(e.x, y + (white ? 0.08 : 0.2), e.z);
      group.add(obj, glint);
      // the first glint soon, then every glintEvery seconds (staggered by the entity's place)
      const phase = Math.abs(Math.sin(e.x * 12.9898 + e.z * 78.233)) % 1;
      items.push({ id: e.id, obj, glint, next: 0.5 + phase * 2, t: -1, pop: -1, white, spin: phase * 6 });
    }
    scene.add(group);
  }

  session.on(e => {
    if (e.type === `course`) teardown();
    if (e.type === `pickup`) {
      // a bright two-note chime
      sound.sfx.tone(`sine`, 1046, 0.22, 0.12);
      sound.sfx.tone(`sine`, 1568, 0.2, 0.2, 0.09);
      if (e.kind === `coins` || e.kind === `lost_ball`) sound.sfx.tone(`triangle`, 2093, 0.08, 0.08, 0.16);
    }
    if (e.type === `boom`) {
      ring.position.set(e.x, session.groundAt(e.x, e.z) + 0.15, e.z);
      ringT = 0;
    }
  });

  function update(dt: number): void {
    if (session.hazards !== field) {
      teardown();
      if (session.hazards && session.state !== `loading`) build(session.hazards);
    }
    if (field) {
      for (const it of items) {
        const live = field.entities.live.find(l => l.def.id === it.id),
          taken = (live?.state as unknown as PickupState | undefined)?.taken ?? true;
        if (taken) {
          // a quick pop up and away, then gone
          if (it.pop < 0 && it.obj.visible) it.pop = 0;
          if (it.pop >= 0) {
            it.pop += dt;
            const k = it.pop / 0.35;
            it.obj.scale.setScalar(1 + k * 1.5);
            it.obj.position.y += dt * 2;
            it.glint.material.opacity = Math.max(0, 1 - k);
            it.glint.scale.setScalar(1.2 + k * 2);
            if (k >= 1) {
              it.obj.visible = it.glint.visible = false;
              it.pop = -2;
            }
          }
          continue;
        }
        // a slow turn (coins and parts), and the glint now and then
        it.spin += dt * 0.8;
        it.obj.rotation.y = it.spin;
        if (it.t < 0) {
          it.next -= dt;
          if (it.next <= 0) {
            it.t = 0;
            it.next = P.glintEvery[0] + Math.random() * (P.glintEvery[1] - P.glintEvery[0]);
          }
        }
        let o = 0;
        if (it.t >= 0) {
          it.t += dt;
          const k = it.t / P.glintSeconds;
          o = Math.sin(Math.min(1, k) * Math.PI);
          if (k >= 1) it.t = -1;
        }
        // the glint grows with distance, so it catches the eye across the rough
        const d = camera.position.distanceTo(v.copy(it.glint.position)),
          size = (it.white ? 0.35 : 0.45) * Math.max(1, d / 12);
        it.glint.scale.setScalar(size * (0.6 + 0.4 * o));
        it.glint.material.opacity = o * 0.95;
        it.glint.material.rotation = it.t >= 0 ? it.t * 2 : 0;
      }
    }
    // the split's balls: the side balls flying, then those not kept fading where they stopped
    const shown: { x: number; y: number; z: number; a: number }[] = [
      ...session.splits.map(b => ({ x: b.position.x, y: b.position.y, z: b.position.z, a: b.phase === `holed` || b.phase === `water` ? 0 : 1 })),
      ...session.splitFade.map(q => ({ x: q.x, y: q.y, z: q.z, a: 1 - q.t / SB.split.fadeSeconds })),
    ];
    splitBalls.forEach((b, i) => {
      const q = shown[i];
      b.visible = !!q && q.a > 0.01;
      if (!q) return;
      const d = camera.position.distanceTo(v.set(q.x, q.y, q.z)),
        r = CONFIG.ball.radius * CONFIG.render.ballVisualScale * Math.max(CONFIG.render.ballMinScale, d / CONFIG.render.ballScaleDistance);
      b.scale.setScalar(r);
      b.position.set(q.x, q.y + Math.max(0, r - CONFIG.ball.radius), q.z);
      splitMat[i].opacity = q.a;
    });
    // the boom's ring spreading to its radius
    if (ringT >= 0) {
      ringT += dt;
      const k = ringT / 0.6;
      ring.visible = k < 1;
      ring.scale.setScalar(0.5 + k * SB.boom.radius);
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
      if (k >= 1) ringT = -1;
    }
  }

  return { update };
}
