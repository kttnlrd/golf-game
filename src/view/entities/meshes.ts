// The hazards' meshes, built in code in the game's low-poly look (flat-shaded standard
// materials, few sides): a red barrel, a trampoline, a sprinkler head, vans and their road,
// a gust zone's ring. Each returns a group and how to show its entity's state.
import * as THREE from 'three';
import { CONFIG } from '../../config';
import { barrelSpec } from '../../game/entities/barrel';
import { carPose, carSpec, roadPoints, type CarRoadState } from '../../game/entities/carRoad';
import { gustSpec } from '../../game/entities/gustZone';
import { sprinklerSpec } from '../../game/entities/sprinkler';
import { trampolineSpec } from '../../game/entities/trampoline';
import type { HoleEntity } from '../../game/entities/types';

const C = CONFIG.arcade.hazards.car_road;

const mat = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0, flatShading: true, ...extra });

/** A hazard's look: its group and, each frame, its state shown. */
export interface EntityMesh {
  group: THREE.Group;
  update(state: Record<string, unknown>, time: number): void;
}

type Ground = (x: number, z: number) => number;

export function barrelMesh(e: HoleEntity, ground: Ground): EntityMesh {
  const spec = barrelSpec(e),
    group = new THREE.Group(),
    body = new THREE.Mesh(new THREE.CylinderGeometry(spec.radius, spec.radius, spec.height, 10), mat('#c8321f')),
    rimGeo = new THREE.CylinderGeometry(spec.radius * 1.04, spec.radius * 1.04, 0.07, 10),
    rimMat = mat('#3b3b3b'),
    lid = new THREE.Mesh(new THREE.CylinderGeometry(spec.radius * 0.96, spec.radius * 0.96, 0.02, 10), mat('#f2c21b'));
  body.position.y = spec.height / 2;
  for (const y of [0.18, 0.5, 0.82]) {
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.y = spec.height * y;
    group.add(rim);
  }
  lid.position.y = spec.height + 0.01;
  group.add(body, lid);
  group.position.set(e.x, ground(e.x, e.z), e.z);
  group.rotation.y = -(e.rot ?? 0);
  group.traverse(o => ((o as THREE.Mesh).castShadow = true));
  return {
    group,
    update(s) {
      group.visible = !s.gone;
      // a lit fuse shakes it
      const fuse = s.fuse as number;
      group.rotation.z = fuse > 0 ? Math.sin(fuse * 90) * 0.06 : 0;
    },
  };
}

export function trampolineMesh(e: HoleEntity, ground: Ground): EntityMesh {
  const spec = trampolineSpec(e),
    group = new THREE.Group(),
    pad = new THREE.Mesh(new THREE.CylinderGeometry(spec.radius * 0.92, spec.radius * 0.92, 0.05, 16), mat('#1d4fa8')),
    ring = new THREE.Mesh(new THREE.TorusGeometry(spec.radius, 0.07, 5, 16), mat('#ff8a1f')),
    legGeo = new THREE.CylinderGeometry(0.04, 0.04, spec.height, 5),
    legMat = mat('#444444');
  pad.position.y = spec.height;
  ring.rotation.x = Math.PI / 2;
  ring.position.y = spec.height;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2,
      leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(Math.cos(a) * spec.radius, spec.height / 2, Math.sin(a) * spec.radius);
    group.add(leg);
  }
  group.add(pad, ring);
  group.position.set(e.x, ground(e.x, e.z), e.z);
  group.traverse(o => ((o as THREE.Mesh).castShadow = true));
  return {
    group,
    update(s) {
      // the mat dips and wobbles after a launch
      const since = s.since as number,
        wob = since < 0.8 ? Math.sin(since * 30) * Math.exp(-since * 6) : 0;
      pad.position.y = spec.height - 0.12 * wob;
      pad.scale.set(1 + 0.04 * wob, 1, 1 + 0.04 * wob);
    },
  };
}

export function sprinklerMesh(e: HoleEntity, ground: Ground): EntityMesh & { nozzle: THREE.Object3D } {
  const spec = sprinklerSpec(e),
    group = new THREE.Group(),
    base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.12, 8), mat('#5a5a5a')),
    head = new THREE.Group(),
    neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.25, 6), mat('#9aa3a8', { metalness: 0.4 })),
    nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.22, 6), mat('#e0b020'));
  base.position.y = 0.06;
  neck.position.y = 0.24;
  nozzle.rotation.z = -Math.PI / 2.6;
  nozzle.position.set(0.08, 0.38, 0);
  head.add(neck, nozzle);
  group.add(base, head);
  group.position.set(e.x, ground(e.x, e.z), e.z);
  group.traverse(o => ((o as THREE.Mesh).castShadow = true));
  void spec;
  return {
    group,
    nozzle,
    update(s) {
      // three's y turn is the other way round from the game's angle (from +x toward +z)
      head.rotation.y = -(s.angle as number);
    },
  };
}

const VAN_COLOURS = ['#e8c547', '#d94f3d', '#4d8fd6', '#f2f2f2', '#59b36b'];

export function carRoadMesh(e: HoleEntity, ground: Ground, cars: number): EntityMesh {
  const spec = carSpec(e),
    group = new THREE.Group(),
    pts = roadPoints(e);
  // the road: a strip over the ground, sampled every 2 m
  const width = spec.halfWidth * 2 + 1.2,
    verts: number[] = [],
    idx: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i],
      len = Math.hypot(b.x - a.x, b.z - a.z),
      n = Math.max(1, Math.ceil(len / 2)),
      ux = (b.x - a.x) / len,
      uz = (b.z - a.z) / len;
    for (let k = 0; k <= n; k++) {
      const x = a.x + (b.x - a.x) * (k / n),
        z = a.z + (b.z - a.z) * (k / n),
        base = verts.length / 3;
      for (const side of [-1, 1]) {
        const px = x - uz * side * (width / 2),
          pz = z + ux * side * (width / 2);
        verts.push(px, ground(px, pz) + 0.09, pz);
      }
      if (k > 0) idx.push(base - 2, base, base - 1, base - 1, base, base + 1);
    }
  }
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  roadGeo.setIndex(idx);
  roadGeo.computeVertexNormals();
  const road = new THREE.Mesh(roadGeo, mat('#4a4a4f', { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  road.receiveShadow = true;
  group.add(road);
  // the vans: a box body over the whole footprint (its roof is the ball's), windows, wheels
  const L = spec.halfLength * 2,
    W = spec.halfWidth * 2,
    lift = 0.25,
    bodyGeo = new THREE.BoxGeometry(L, spec.height - lift, W),
    glassGeo = new THREE.BoxGeometry(0.06, 0.45, W * 0.86),
    sideGlassGeo = new THREE.BoxGeometry(L * 0.5, 0.4, W + 0.04),
    wheelGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.22, 8),
    glass = mat('#20303a', { roughness: 0.3 }),
    tyre = mat('#1e1e1e'),
    vans: THREE.Group[] = [];
  for (let i = 0; i < cars; i++) {
    const van = new THREE.Group(),
      body = new THREE.Mesh(bodyGeo, mat(VAN_COLOURS[i % VAN_COLOURS.length])),
      front = new THREE.Mesh(glassGeo, glass),
      side = new THREE.Mesh(sideGlassGeo, glass);
    body.position.y = lift + (spec.height - lift) / 2;
    front.position.set(L / 2 + 0.01, spec.height - 0.42, 0);
    side.position.set(L * 0.12, spec.height - 0.45, 0);
    van.add(body, front, side);
    for (const [wx, wz] of [
      [L * 0.32, W / 2],
      [L * 0.32, -W / 2],
      [-L * 0.32, W / 2],
      [-L * 0.32, -W / 2],
    ]) {
      const w = new THREE.Mesh(wheelGeo, tyre);
      w.rotation.x = Math.PI / 2;
      w.position.set(wx, 0.3, wz);
      van.add(w);
    }
    van.traverse(o => ((o as THREE.Mesh).castShadow = true));
    vans.push(van);
    group.add(van);
  }
  const ctx = { heightAt: ground };
  return {
    group,
    update(s) {
      const st = s as unknown as CarRoadState;
      st.cars.forEach((car, i) => {
        const van = vans[i];
        if (!van) return;
        const pose = carPose(e, car, ctx),
          // grows in at the road's start and shrinks away at its end
          k = Math.max(0.001, Math.min(1, car.s / C.edgeFade, (st.length - car.s) / C.edgeFade));
        van.position.set(pose.x, pose.y, pose.z);
        van.rotation.y = -Math.atan2(pose.uz, pose.ux);
        van.scale.setScalar(k);
      });
    },
  };
}

export function gustMesh(e: HoleEntity, ground: Ground): EntityMesh {
  const spec = gustSpec(e),
    group = new THREE.Group(),
    pts: number[] = [];
  // a faint ring of dashes on the ground: the zone
  for (let i = 0; i < 48; i += 2)
    for (const k of [i, i + 1]) {
      const a = (k / 48) * Math.PI * 2,
        x = e.x + Math.cos(a) * spec.radius,
        z = e.z + Math.sin(a) * spec.radius;
      pts.push(x, ground(x, z) + 0.15, z);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const ring = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#e8f4d0', transparent: true, opacity: 0.35 }));
  group.add(ring);
  return {
    group,
    update(s) {
      // the ring brightens while the gust blows (and as it is about to)
      (ring.material as THREE.LineBasicMaterial).opacity = 0.3 + 0.5 * Math.max(s.level as number, (s.warn as number) * 0.6);
    },
  };
}
