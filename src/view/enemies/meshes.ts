// The enemies' meshes, built in code in the game's low-poly look (flat-shaded standard
// materials, few sides) and animated procedurally from their state: an angry plover (flapping,
// swooping, pecking), a gopher and its mound (a dirt bump runs along as it tunnels), a goose
// (waddling, neck out to strike) and the groundskeeper on his ride-on mower. Each shows its
// body: the hit flash, the stun's stars, beaten. Reads only; never changes the game.
import * as THREE from 'three';
import type { EnemyBody } from '../../game/enemies';

type Ground = (x: number, z: number) => number;

const mat = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, flatShading: true, ...extra });

/** An enemy's look: its group and, each frame, its body shown (time: seconds, for the flaps
 * and waddles). */
export interface EnemyMesh {
  group: THREE.Group;
  update(b: EnemyBody, time: number, ground: Ground): void;
}

/** Every standard material under an object (the hit flash lights them). */
function materialsOf(o: THREE.Object3D): THREE.MeshStandardMaterial[] {
  const out = new Set<THREE.MeshStandardMaterial>();
  o.traverse(c => {
    const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial && m.name !== 'glow') out.add(m);
  });
  return [...out];
}

/** The hit flash: white light that fades with b.flash. */
function flashOf(mats: THREE.MeshStandardMaterial[], b: EnemyBody): void {
  const k = Math.min(1, b.flash / 0.25);
  for (const m of mats) {
    m.emissive.setRGB(k, k, k * 0.9);
    m.emissiveIntensity = k * 1.4;
  }
}

/** A ring of little stars that spins over a stunned enemy's head. */
function stunStars(radius: number): THREE.Group {
  const g = new THREE.Group(),
    geo = new THREE.OctahedronGeometry(0.07, 0),
    m = mat('#ffe14d', { emissive: '#ffcc00', emissiveIntensity: 0.6, name: 'glow' });
  for (let i = 0; i < 4; i++) {
    const s = new THREE.Mesh(geo, m),
      a = (i / 4) * Math.PI * 2;
    s.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    g.add(s);
  }
  g.visible = false;
  return g;
}

/** Turns a heading (0 toward -z) into the group's y rotation (the model's front is +x). */
const faceY = (heading: number) => Math.PI / 2 - heading;

export function ploverMesh(): EnemyMesh {
  const group = new THREE.Group(),
    bird = new THREE.Group(),
    body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), mat('#b89b72')),
    belly = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), mat('#f4f1e8')),
    head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), mat('#f4f1e8')),
    cap = new THREE.Mesh(new THREE.SphereGeometry(0.115, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), mat('#1d1d1d')),
    // the masked lapwing's yellow wattle and beak
    mask = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.12, 5), mat('#f2d41b')),
    beak = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.12, 4), mat('#e8c21a')),
    wingGeo = new THREE.BoxGeometry(0.22, 0.02, 0.42),
    wingMat = mat('#9c8160'),
    wingL = new THREE.Group(),
    wingR = new THREE.Group(),
    legGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.22, 4),
    legMat = mat('#c0392b'),
    legs = new THREE.Group(),
    stars = stunStars(0.22);
  body.scale.set(1.45, 0.9, 0.95);
  belly.scale.set(1.2, 0.8, 0.85);
  belly.position.set(0.02, -0.05, 0);
  head.position.set(0.3, 0.12, 0);
  cap.position.set(0.3, 0.14, 0);
  mask.position.set(0.37, 0.1, 0);
  mask.rotation.z = -Math.PI / 2;
  beak.position.set(0.45, 0.11, 0);
  beak.rotation.z = -Math.PI / 2;
  for (const [w, side] of [
    [wingL, -1],
    [wingR, 1],
  ] as const) {
    const m = new THREE.Mesh(wingGeo, wingMat);
    m.position.set(-0.02, 0, side * 0.21);
    w.add(m);
    w.position.set(0, 0.06, side * 0.08);
  }
  for (const z of [-0.06, 0.06]) {
    const l = new THREE.Mesh(legGeo, legMat);
    l.position.set(0, -0.24, z);
    legs.add(l);
  }
  stars.position.set(0.3, 0.35, 0);
  bird.add(body, belly, head, cap, mask, beak, wingL, wingR, legs, stars);
  // a little bigger than life, so it reads from the walking camera
  bird.scale.setScalar(1.2);
  group.add(bird);
  group.traverse(o => ((o as THREE.Mesh).castShadow = true));
  const mats = materialsOf(group);
  return {
    group,
    update(b, time, ground) {
      group.visible = !b.gone;
      if (b.gone) return;
      const onGround = b.y < 0.05 && (b.mode === 'peck' || b.mode === 'land');
      group.position.set(b.x, ground(b.x, b.z) + Math.max(0.36, b.y + 0.36), b.z);
      group.rotation.y = faceY(b.heading);
      // wings: fast flaps flying, folded on the ground; a swoop tucks them back
      const flap = onGround ? 0 : b.mode === 'swoop' ? 0.35 + 0.15 * Math.sin(time * 30) : Math.sin(time * (b.defeated ? 26 : 16)) * 0.9;
      wingL.rotation.x = -flap;
      wingR.rotation.x = flap;
      wingL.rotation.y = wingR.rotation.y = b.mode === 'swoop' ? 0.5 : 0;
      legs.visible = onGround;
      // pecking: the body bobs down to the ball
      bird.rotation.z = b.mode === 'peck' ? -0.5 * Math.max(0, Math.sin(time * 14)) : b.mode === 'swoop' ? -0.35 : 0;
      stars.visible = b.stun > 0;
      stars.rotation.y = time * 6;
      flashOf(mats, b);
    },
  };
}

export function gopherMesh(): EnemyMesh {
  const group = new THREE.Group(),
    critter = new THREE.Group(),
    fur = mat('#8a5a32'),
    body = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.22, 3, 8), fur),
    head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), fur),
    snout = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), mat('#c79c72')),
    teeth = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.015), mat('#fbfaf2')),
    earGeo = new THREE.SphereGeometry(0.045, 5, 4),
    eyeGeo = new THREE.SphereGeometry(0.022, 5, 4),
    eyeMat = mat('#111111'),
    mound = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.5, 0.2, 9), mat('#6b4a2b')),
    hole = new THREE.Mesh(new THREE.CircleGeometry(0.15, 9), mat('#1c140c')),
    bump = new THREE.Mesh(new THREE.SphereGeometry(0.35, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), mat('#7a5634')),
    stars = stunStars(0.2);
  body.position.y = 0.3;
  head.position.set(0.04, 0.62, 0);
  snout.position.set(0.15, 0.58, 0);
  teeth.position.set(0.2, 0.52, 0);
  for (const z of [-0.08, 0.08]) {
    const ear = new THREE.Mesh(earGeo, fur),
      eye = new THREE.Mesh(eyeGeo, eyeMat);
    ear.position.set(0, 0.74, z);
    eye.position.set(0.15, 0.66, z * 0.7);
    critter.add(ear, eye);
  }
  stars.position.set(0.04, 0.9, 0);
  critter.add(body, head, snout, teeth, stars);
  critter.scale.setScalar(1.3);
  hole.rotation.x = -Math.PI / 2;
  hole.position.y = 0.205;
  mound.position.y = 0.1;
  const den = new THREE.Group();
  den.add(mound, hole);
  group.add(critter, bump);
  group.traverse(o => ((o as THREE.Mesh).castShadow = true));
  // the den stays where it was dug (its own group: placed in world space)
  const root = new THREE.Group();
  root.add(group, den);
  const mats = materialsOf(critter);
  return {
    group: root,
    update(b, time, ground) {
      root.visible = !b.gone;
      if (b.gone) return;
      const gy = ground(b.x, b.z);
      group.position.set(b.x, gy, b.z);
      group.rotation.y = faceY(b.heading);
      den.position.set(b.homeX, ground(b.homeX, b.homeZ), b.homeZ);
      const underground = b.mode === 'hidden' || b.mode === 'tunnel' || b.mode === 'lurk' || b.mode === 'idle';
      // up: out of the ground with a hop; diving: back down; bonked: dizzy, sinking
      const rise = b.mode === 'up' ? Math.min(1, b.t / 0.2) : b.mode === 'dive' ? 1 - Math.min(1, b.t / 0.6) : b.mode === 'bonked' ? 1 - Math.min(1, b.t / 1.2) : 0;
      critter.visible = !underground && rise > 0.01;
      critter.position.y = (rise - 1) * 0.9 + (b.mode === 'up' ? Math.abs(Math.sin(time * 9)) * 0.04 : 0);
      critter.rotation.z = b.mode === 'bonked' ? Math.sin(time * 12) * 0.3 : 0;
      // the dirt bump that runs along as it tunnels, and sits on the ball while it lurks
      bump.visible = b.mode === 'tunnel' || b.mode === 'lurk';
      bump.scale.set(1, 0.6 + 0.15 * Math.sin(time * 20), 1);
      den.visible = true;
      stars.visible = b.stun > 0 || b.mode === 'bonked';
      stars.rotation.y = time * 6;
      flashOf(mats, b);
    },
  };
}

export function gooseMesh(): EnemyMesh {
  const group = new THREE.Group(),
    bird = new THREE.Group(),
    white = mat('#f6f6f2'),
    orange = mat('#f08a1c'),
    body = new THREE.Mesh(new THREE.SphereGeometry(0.28, 9, 7), white),
    tail = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.22, 5), white),
    neck = new THREE.Group(),
    neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.5, 6), white),
    head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), white),
    beak = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 5), orange),
    eyeGeo = new THREE.SphereGeometry(0.02, 5, 4),
    eyeMat = mat('#111111'),
    legGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.3, 4),
    legL = new THREE.Mesh(legGeo, orange),
    legR = new THREE.Mesh(legGeo, orange),
    stars = stunStars(0.22);
  body.scale.set(1.45, 0.95, 1);
  body.position.y = 0.48;
  tail.position.set(-0.42, 0.55, 0);
  tail.rotation.z = Math.PI / 2 + 0.4;
  neckMesh.position.y = 0.25;
  head.position.set(0.05, 0.52, 0);
  beak.position.set(0.18, 0.5, 0);
  beak.rotation.z = -Math.PI / 2;
  for (const z of [-0.06, 0.06]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(0.12, 0.56, z);
    neck.add(eye);
  }
  neck.add(neckMesh, head, beak);
  neck.position.set(0.3, 0.6, 0);
  legL.position.set(0, 0.15, -0.09);
  legR.position.set(0, 0.15, 0.09);
  stars.position.set(0.35, 1.3, 0);
  bird.add(body, tail, neck, legL, legR, stars);
  bird.scale.setScalar(1.25);
  group.add(bird);
  group.traverse(o => ((o as THREE.Mesh).castShadow = true));
  const mats = materialsOf(group);
  return {
    group,
    update(b, time, ground) {
      group.visible = !b.gone;
      if (b.gone) return;
      group.position.set(b.x, ground(b.x, b.z), b.z);
      group.rotation.y = faceY(b.heading);
      const moving = b.mode === 'chase' || b.mode === 'return' || b.mode === 'flee',
        w = time * (b.mode === 'flee' ? 22 : 14);
      // a waddle: legs and a roll; grazing, the neck goes down to the grass
      legL.rotation.z = moving ? Math.sin(w) * 0.5 : 0;
      legR.rotation.z = moving ? -Math.sin(w) * 0.5 : 0;
      bird.rotation.x = moving ? Math.sin(w) * 0.08 : 0;
      // the strike's telegraph: neck low and out, then a jab; grazing: head to the grass
      const wind = b.mode === 'windup' ? Math.min(1, b.t / 0.45) : 0;
      neck.rotation.z = b.mode === 'graze' ? -1.6 + 0.2 * Math.sin(time * 3 + b.homeX) : b.mode === 'chase' ? -0.5 : -0.9 * wind - (b.mode === 'stun' ? 0.4 : 0);
      neck.position.x = 0.3 + 0.15 * wind;
      bird.rotation.z = b.mode === 'stun' ? Math.sin(time * 10) * 0.15 : 0;
      stars.visible = b.stun > 0;
      stars.rotation.y = time * 6;
      flashOf(mats, b);
    },
  };
}

export function keeperMesh(): EnemyMesh {
  const group = new THREE.Group(),
    mower = new THREE.Group(),
    paint = mat('#2f8f3a'),
    dark = mat('#222222'),
    deck = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.16, 1.5), mat('#3a3a3a')),
    hood = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.35, 0.8), paint),
    seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 0.85), paint),
    seat = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.45), mat('#f2c21b')),
    back = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.4, 0.45), mat('#f2c21b')),
    column = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 5), dark),
    wheelBig = new THREE.CylinderGeometry(0.26, 0.26, 0.18, 10),
    wheelSmall = new THREE.CylinderGeometry(0.16, 0.16, 0.12, 8),
    steer = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 4, 10), dark),
    light = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 4), mat('#fff6b0', { emissive: '#ffd84a', emissiveIntensity: 1, name: 'glow' })),
    // the groundskeeper: khaki shirt, a wide hat, arms on the wheel
    man = new THREE.Group(),
    torso = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.5, 0.4), mat('#a38f5d')),
    head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), mat('#e0b48a')),
    brim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 12), mat('#d9c48a')),
    crown = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.14, 10), mat('#d9c48a')),
    armGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.45, 5),
    armMat = mat('#a38f5d'),
    stars = stunStars(0.3),
    smoke = new THREE.Mesh(new THREE.SphereGeometry(0.25, 6, 4), mat('#555555', { transparent: true, opacity: 0.6 }));
  deck.position.set(0.25, 0.18, 0);
  hood.position.set(0.55, 0.48, 0);
  seatBase.position.set(-0.2, 0.45, 0);
  seat.position.set(-0.25, 0.64, 0);
  back.position.set(-0.45, 0.86, 0);
  column.position.set(0.25, 0.8, 0);
  column.rotation.z = 0.5;
  steer.position.set(0.12, 1.02, 0);
  steer.rotation.z = Math.PI / 2 - 0.5;
  steer.rotation.y = Math.PI / 2;
  light.position.set(0.96, 0.55, 0);
  for (const [x, z, geo] of [
    [-0.35, -0.48, wheelBig],
    [-0.35, 0.48, wheelBig],
    [0.75, -0.4, wheelSmall],
    [0.75, 0.4, wheelSmall],
  ] as const) {
    const w = new THREE.Mesh(geo, dark);
    w.rotation.x = Math.PI / 2;
    w.position.set(x, geo === wheelBig ? 0.26 : 0.16, z);
    mower.add(w);
  }
  mower.add(deck, hood, seatBase, seat, back, column, steer, light);
  torso.position.set(-0.22, 0.95, 0);
  head.position.set(-0.2, 1.33, 0);
  brim.position.set(-0.2, 1.42, 0);
  crown.position.set(-0.2, 1.5, 0);
  for (const z of [-0.17, 0.17]) {
    const arm = new THREE.Mesh(armGeo, armMat);
    arm.position.set(-0.02, 1.0, z);
    arm.rotation.z = -1.1;
    man.add(arm);
  }
  man.add(torso, head, brim, crown);
  stars.position.set(-0.2, 1.75, 0);
  smoke.position.set(0.55, 1.0, 0);
  group.add(mower, man, stars, smoke);
  group.scale.setScalar(1.15);
  group.traverse(o => ((o as THREE.Mesh).castShadow = true));
  const mats = materialsOf(group).filter(m => !m.transparent);
  return {
    group,
    update(b, time, ground) {
      group.visible = !b.gone;
      if (b.gone) return;
      group.position.set(b.x, ground(b.x, b.z), b.z);
      group.rotation.y = faceY(b.heading);
      const running = b.mode === 'mow';
      // the engine's shake; stopped: slumped, smoking
      mower.position.y = running ? Math.abs(Math.sin(time * 40)) * 0.02 : 0;
      man.rotation.z = b.mode === 'stopped' ? 0.35 : b.mode === 'stun' ? Math.sin(time * 9) * 0.2 : 0;
      stars.visible = b.stun > 0;
      stars.rotation.y = time * 5;
      smoke.visible = b.mode === 'stopped';
      smoke.position.y = 1.0 + ((time * 0.8) % 1) * 0.8;
      smoke.scale.setScalar(0.6 + ((time * 0.8) % 1));
      (light.material as THREE.MeshStandardMaterial).emissiveIntensity = running ? 0.6 + 0.4 * Math.sin(time * 8) : 0;
      flashOf(mats, b);
    },
  };
}
