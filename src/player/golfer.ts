// The placeholder golfer: primitives (capsule legs and body, sphere head, cap, arms and a
// club) with a swing angle the meter drives.
import * as THREE from 'three';
import type { XZ } from '../game/types';

const SHIRT = `#2b6cb0`,
  TROUSERS = `#2d3748`,
  SKIN = `#e0b48a`,
  STEEL = `#cfd6de`;

export interface Golfer {
  root: THREE.Group;
  shaft: THREE.Mesh;
  head: THREE.Mesh;
  /** Swing angle about the shoulders: positive back, negative through. */
  setSwing(angle: number): void;
  readonly swing: number;
  placeAt(ball: XZ, yaw: number, groundY: number): void;
  setPutting(on: boolean): void;
}

export function createGolfer(): Golfer {
  const root = new THREE.Group(),
    mat = (color: string) => new THREE.MeshLambertMaterial({ color, flatShading: true }),
    body = new THREE.Group();
  body.position.x = -0.72;
  root.add(body);
  const part = (parent: THREE.Object3D, geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat(color));
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  part(body, new THREE.CapsuleGeometry(0.08, 0.7, 3, 6), TROUSERS, 0, 0.45, -0.17);
  part(body, new THREE.CapsuleGeometry(0.08, 0.7, 3, 6), TROUSERS, 0, 0.45, 0.17);
  const torso = new THREE.Group();
  torso.position.set(0, 0.92, 0);
  torso.rotation.z = -0.45;
  body.add(torso);
  part(torso, new THREE.CapsuleGeometry(0.17, 0.42, 3, 8), SHIRT, 0, 0.3, 0);
  part(torso, new THREE.SphereGeometry(0.12, 8, 6), SKIN, 0.02, 0.72, 0);
  const cap = part(torso, new THREE.CylinderGeometry(0.125, 0.125, 0.06, 8), `#e53e3e`, 0.02, 0.8, 0);
  cap.rotation.z = 0.1;
  const shoulder = new THREE.Vector3(-0.42, 1.38, 0),
    pivot = new THREE.Group();
  pivot.position.copy(shoulder);
  root.add(pivot);
  const reach = new THREE.Vector3(0.02, 0.02, 0).sub(shoulder),
    length = reach.length(),
    down = reach.clone().normalize(),
    arm = new THREE.Group();
  arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), down);
  pivot.add(arm);
  const armLength = 0.6;
  part(arm, new THREE.CapsuleGeometry(0.055, 0.5, 3, 6), SHIRT, 0, -0.3, 0);
  part(arm, new THREE.SphereGeometry(0.06, 6, 5), SKIN, 0, -0.6, 0);
  const shaft = part(arm, new THREE.CylinderGeometry(0.009, 0.012, length - armLength, 5), STEEL, 0, -(armLength + (length - armLength) / 2), 0),
    head = part(arm, new THREE.BoxGeometry(0.1, 0.05, 0.05), `#555`, 0, -length + 0.02, -0.02),
    axis = new THREE.Vector3().crossVectors(down, new THREE.Vector3(0, 0, 1)).normalize(),
    q = new THREE.Quaternion();
  let swing = 0;
  return {
    root,
    shaft,
    head,
    setSwing(angle) {
      swing = angle;
      pivot.quaternion.copy(q.setFromAxisAngle(axis, angle));
      torso.rotation.y = angle * 0.25;
    },
    get swing() {
      return swing;
    },
    placeAt(ball, yaw, groundY) {
      root.position.set(ball.x, groundY, ball.z);
      root.rotation.y = -yaw;
    },
    setPutting(on) {
      root.scale.set(on ? 0.92 : 1, 1, 1);
    },
  };
}
