// The realistic golfer: a MakeHuman character (CC0) in golf clothes, animated with CMU golf
// motion capture (assets/golfer/golfer.glb; how it is built: docs/golfer-art.md). The view
// drives it each game step from the session (play.ts builds a GolferFrame); it never changes
// the game. Its mixer moves only on the game's fixed step, and the clip times are worked out
// from the session's own clocks: the backswing is scrubbed by the meter's power, the
// downswing reaches the clip's impact on the step the ball is struck (flow.downswingTime is
// the clip's top-to-impact time), the follow-through, walks, placing the tee and picking the
// ball out of the cup play on the step's dt.
// Frame (as the simple golfer's): the golfer faces +x, the target is -z. At the ball the root
// is at the ball; standing and walking it is between the feet.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import glbUrl from '../../assets/golfer/golfer.glb?url';
import META from '../../assets/golfer/golfer.json';
import { CONFIG } from '../config';
import type { FlowState } from '../game/flow';

const POSE = CONFIG.swingPose;
const FLOW = CONFIG.flow;

export type ClipName = keyof typeof META.clips;
interface ClipMeta {
  fps: number;
  frames: number;
  duration: number;
  loop: boolean;
  markers?: Record<string, number>;
  speed?: number;
  feet: number[];
  handLow?: number[];
}
const CLIPS = META.clips as Record<ClipName, ClipMeta>;
const marker = (clip: ClipName, name: string): number => CLIPS[clip].markers![name];

/** The clips played at the ball with the club in the trail hand (ClubR); the rest carry it
 * in the lead hand (ClubL). */
const AT_BALL = new Set<ClipName>([`swing`, `address`, `putt`, `putt_address`]);
/** A walk shorter than this (m) is the slow walk. */
const SLOW_WALK_UNDER = 3;
/** The hold at the finish before the golfer stands up and watches (s). */
const FINISH_HOLD = 1.4;
/** Picking the ball out of the cup: walks no further than this to it (m). */
const PICKUP_REACH = 3.5;
/** Arcade's roam: under this speed (m/s) he stands (the idle clip); under SLOW_UNDER the slow
 * walk; the walk clip plays no faster than MAX_RATE (running: a longer, leaning stride). */
const ROAM_STAND = 0.15,
  ROAM_SLOW_UNDER = 1.1,
  ROAM_MAX_RATE = 1.9;
/** Arcade's attack: how much of the swing's follow-through it plays after impact (clip s). */
const ATTACK_FOLLOW = 0.5;
/** A pickup's stoop: from this long before the pick-up clip's low point to this long after,
 * played at this rate, over the walk at this weight. */
const STOOP = { before: 0.7, after: 0.45, rate: 1.7, weight: 0.85 };

/** The swing clip's time in a fight (Arcade): the wind-up along the backswing (wind 0.3 to 1:
 * a little to the top), then, the attack coming through (k from the wind-up down to -1), the
 * downswing from that point to impact and a part of the follow-through. */
export function attackTime(wind: number, k: number, striking: boolean): number {
  const from = backswingTime(false, wind);
  if (!striking) return from;
  if (k >= 0) return downswingTime(false, from, 1 - k / Math.max(1e-6, wind));
  return marker(`swing`, `impact`) + Math.min(1, -k) * ATTACK_FOLLOW;
}

// ---- The clip times (pure, so the tests check them) -----------------------------------------
/** The swing (or putt) clip's time for a backswing at this fraction of full power (0..1). */
export function backswingTime(putting: boolean, power: number): number {
  const c = putting ? `putt` : `swing`,
    a = marker(c, `takeaway`),
    top = marker(c, `top`);
  return a + (top - a) * Math.min(1, Math.max(0, power));
}

/** The downswing's clip time, k (0..1) of the way down from a backswing stopped at `from` (its
 * clip time): a full backswing comes down top to impact; a shorter one starts as far before
 * impact as it went past the takeaway, so the club never goes up again. k = 1 is impact. */
export function downswingTime(putting: boolean, from: number, k: number): number {
  const c = putting ? `putt` : `swing`,
    a = marker(c, `takeaway`),
    top = marker(c, `top`),
    impact = marker(c, `impact`),
    p = Math.min(1, Math.max(0, (from - a) / (top - a))),
    start = impact - p * (impact - top);
  return start + (impact - start) * Math.min(1, Math.max(0, k));
}

/** The swing clip's top-to-impact time (s): what flow.downswingTime is set to. */
export const CLIP_DOWNSWING = marker(`swing`, `impact`) - marker(`swing`, `top`);

/** The walk clip for a walk of this length, and how fast it plays to move at this speed (the
 * clip's own speed is its stride: played at speed / clipSpeed, the feet do not slide). */
export function walkClip(dist: number, speed: number): { clip: ClipName; rate: number } {
  const clip: ClipName = dist < SLOW_WALK_UNDER ? `walk_slow` : `walk`;
  return { clip, rate: speed / CLIPS[clip].speed! };
}

// ---- What the view tells the golfer each step ------------------------------------------------
export interface GolferFrame {
  state: FlowState;
  putting: boolean;
  club: string;
  /** Where he stands at the ball and which way he aims (0 = -z). */
  stance: { x: number; z: number; yaw: number };
  groundY: number;
  /** The meter's power while the backswing runs, else null. */
  power: number | null;
  /** The downswing's progress (0..1), in the downswing. */
  downK: number;
  walk: { at: { x: number; y: number; z: number }; yaw: number; dist: number; dur: number } | null;
  /** The ball as drawn (the head follows it in flight). */
  ball: { x: number; y: number; z: number };
  cup: { x: number; y: number; z: number };
  pickedUp: boolean;
  stroke: number;
  /** The replay's speed, in the replay. */
  replayRate: number;
  /** Arcade: the golfer's body in the free roam and in a fight (between the feet, his heading
   * in the game's yaw, his speed over the ground), else null. */
  roam?: { x: number; y: number; z: number; heading: number; speed: number } | null;
  /** Arcade: a fight: the wind-up (0.3 ready to 1 full), the attack's phase (attackPose.ts:
   * 1 wound back, 0 through, -1 the finish) and whether an attack is coming through. */
  combat?: { wind: number; k: number; striking: boolean } | null;
  /** Arcade: a knock's stagger left, 0 none to 1 just knocked. */
  stagger?: number;
}

export interface GolferModel {
  root: THREE.Group;
  /** The flow changed (the view's flow listener). */
  flowChanged(to: FlowState, from: FlowState, f: GolferFrame): void;
  /** One game step of dt seconds. */
  update(dt: number, f: GolferFrame): void;
  setOpacity(o: number): void;
  /** Low quality: the lighter mesh. */
  setLod(level: number): void;
  chest(out: THREE.Vector3): THREE.Vector3;
  /** The ball is in his hand (placing the tee, before it is down): the view hides the ball. */
  readonly holdsBall: boolean;
  /** The clip with the most weight and its time (checks and screenshots). */
  readonly clip: { name: ClipName; time: number };
  /** Arcade: a pickup collected on the roam: a quick stoop (the pick-up clip over the walk). */
  pickup(): void;
}

type Mode = 'address' | 'back' | 'down' | 'through' | 'idle' | 'walk' | 'place' | 'toCup' | 'pickUp' | 'roam' | 'attack';

interface Track {
  clip: ClipName;
  time: number;
  pos: THREE.Vector3;
  yaw: number;
}

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Loads the GLB (inlined in the single-file build) and builds the golfer. */
export async function loadGolferModel(): Promise<GolferModel> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(glbUrl);
  return buildGolferModel(gltf.scene, gltf.animations);
}

function buildGolferModel(scene: THREE.Group, animations: THREE.AnimationClip[]): GolferModel {
  const root = new THREE.Group();
  root.name = `golferModel`;
  // yaw last: the lean and the stagger's wobble are about his own axes
  root.rotation.order = `YXZ`;
  root.add(scene);
  const bone = (name: string) => {
    const b = scene.getObjectByName(name);
    if (!b) throw new Error(`golfer.glb: no ${name}`);
    return b;
  };
  // ---- materials: plain standard ones (no specular extension), hair cut out, not blended ----
  const materials: THREE.MeshStandardMaterial[] = [];

  scene.traverse(o => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    m.castShadow = true;
    m.receiveShadow = false;
    m.frustumCulled = false; // one figure; its bounds move with the pose
    const list = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
    const out = list.map(src => {
      const s = new THREE.MeshStandardMaterial({ name: src.name, color: src.color, map: src.map, roughness: src.roughness, metalness: 0, side: THREE.DoubleSide });
      if (src.transparent || src.alphaTest > 0) {
        s.alphaTest = 0.5;
        s.transparent = false;
      }
      materials.push(s);
      return s;
    });
    m.material = Array.isArray(m.material) ? out : out[0];
  });
  // the two meshes (each a group of one skinned mesh per material)
  const lods = [bone(`LOD0`), bone(`LOD1`)];
  // ---- the mixer: every clip an action, weights and times set each step ----------------------
  const mixer = new THREE.AnimationMixer(scene);
  const actions = new Map<ClipName, THREE.AnimationAction>();
  for (const clip of animations) {
    if (!(clip.name in CLIPS)) continue;
    const a = mixer.clipAction(clip);
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    actions.set(clip.name as ClipName, a);
  }
  for (const n of Object.keys(CLIPS) as ClipName[]) if (!actions.has(n)) throw new Error(`golfer.glb: no clip ${n}`);
  const posed = new Set<THREE.AnimationAction>();
  function pose(weights: [ClipName, number, number][]): void {
    const now = new Set<THREE.AnimationAction>();
    for (const [name, time, w] of weights) {
      if (w <= 0) continue;
      const a = actions.get(name)!;
      if (!posed.has(a)) a.play();
      a.paused = true;
      a.time = time;
      a.setEffectiveWeight(w);
      now.add(a);
    }
    for (const a of posed) if (!now.has(a)) a.stop();
    posed.clear();
    for (const a of now) posed.add(a);
    mixer.update(0);
  }

  // ---- the club: grip, shaft and a head, on the trail hand's club bone at the ball ----------
  const clubR = bone(`ClubR`),
    clubL = bone(`ClubL`),
    head = bone(`Head`),
    chestBone = bone(`Spine1`);
  const steel = new THREE.MeshStandardMaterial({ color: `#cfd6de`, metalness: 0.9, roughness: 0.3 }),
    black = new THREE.MeshStandardMaterial({ color: `#1d1d1d`, roughness: 0.8 }),
    headMat = new THREE.MeshStandardMaterial({ color: `#8a9097`, metalness: 0.85, roughness: 0.35 }),
    woodMat = new THREE.MeshStandardMaterial({ color: `#2a2d33`, metalness: 0.6, roughness: 0.35 }),
    ballMat = new THREE.MeshStandardMaterial({ color: `#ffffff`, roughness: 0.4 });
  materials.push(steel, black, headMat, woodMat, ballMat);
  /** Finds, in the club bone's frame, the shaft's axis and the head's directions from an
   * at-ball clip's first frame (the club rigid on the bone: they hold for the whole clip). */
  function clubFrame(clip: ClipName) {
    pose([[clip, 0, 1]]);
    root.updateMatrixWorld(true);
    const q = clubR.getWorldQuaternion(new THREE.Quaternion()).invert(),
      origin = clubR.getWorldPosition(new THREE.Vector3()),
      toBall = new THREE.Vector3(0, 0.02, 0).sub(origin).normalize();
    const axes = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ].map(a => new THREE.Vector3(...(a as [number, number, number])));
    const wq = clubR.getWorldQuaternion(new THREE.Quaternion());
    const shaft = axes.reduce((best, a) => (a.clone().applyQuaternion(wq).dot(toBall) > best.clone().applyQuaternion(wq).dot(toBall) ? a : best));
    const local = (v: THREE.Vector3) => v.applyQuaternion(q);
    const up = local(new THREE.Vector3(0, 1, 0)),
      face = local(new THREE.Vector3(0, 0, -1)),
      toe = local(new THREE.Vector3(1, 0, 0));
    return { shaft, up, face, toe };
  }
  const L = META.club.club.length,
    LP = META.club.putter.length;
  function buildClub(clip: ClipName, len: number, kind: 'iron' | 'wood' | 'putter'): THREE.Group {
    const { shaft, up, face, toe } = clubFrame(clip);
    const g = new THREE.Group();
    const along = (mesh: THREE.Mesh, from: number, to: number) => {
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), shaft);
      mesh.position.copy(shaft).multiplyScalar((from + to) / 2);
      mesh.scale.set(1, to - from, 1);
      g.add(mesh);
    };
    along(new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0105, 1, 8), black), 0, 0.27);
    along(new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0045, 1, 6), steel), 0.27, len - 0.02);
    // the head: its sole on the ground at the shaft's end, the toe out, the face to the target
    const toeH = toe.clone().sub(up.clone().multiplyScalar(toe.dot(up))).normalize(),
      faceH = face.clone().sub(up.clone().multiplyScalar(face.dot(up))).normalize(),
      basis = new THREE.Matrix4().makeBasis(toeH, up, faceH.clone().negate()),
      size = kind === `putter` ? [0.105, 0.028, 0.032] : kind === `wood` ? [0.11, 0.045, 0.09] : [0.078, 0.048, 0.02],
      m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), kind === `wood` ? woodMat : headMat);
    m.quaternion.setFromRotationMatrix(basis);
    m.position.copy(shaft).multiplyScalar(len).addScaledVector(toeH, size[0] * 0.42).addScaledVector(up, size[1] * 0.3);
    m.castShadow = true;
    g.add(m);
    for (const c of g.children) c.castShadow = true;
    return g;
  }
  const clubs = { iron: buildClub(`address`, L, `iron`), wood: buildClub(`address`, L, `wood`), putter: buildClub(`putt_address`, LP, `putter`) };
  for (const c of Object.values(clubs)) c.visible = false;
  // the club bone's frame is the same on both hands: the carried club is the same mesh
  const carried = { iron: clubs.iron.clone(), wood: clubs.wood.clone(), putter: clubs.putter.clone() };
  for (const c of Object.values(clubs)) clubR.add(c);
  for (const c of Object.values(carried)) clubL.add(c);
  // the ball in his hand: at the trail fist (the free club bone's grip end, a grip's end along)
  const shaftR = clubFrame(`address`).shaft;
  const handBall = new THREE.Mesh(new THREE.SphereGeometry(0.0214, 12, 8), ballMat);
  handBall.position.copy(shaftR).multiplyScalar(META.club.club.gripEnd);
  handBall.visible = false;
  clubR.add(handBall);

  // ---- the head's look: its forward in its own frame, from the rest pose -------------------
  pose([[`idle`, 0, 1]]);
  root.updateMatrixWorld(true);
  const headFwd = new THREE.Vector3(1, 0, 0).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()).invert());

  // ---- state -------------------------------------------------------------------------------
  let mode: Mode = `address`;
  let cur: Track = { clip: `address`, time: 0, pos: new THREE.Vector3(), yaw: 0 };
  let prev: Track | null = null;
  let fade = 1,
    fadeDur = 0.25,
    modeTime = 0,
    backFrom = 0,
    shownYaw = NaN,
    lookW = 0,
    glance = 0,
    clubKind: 'iron' | 'wood' | 'putter' = `iron`,
    holdsBall = false;
  const placeAfter = { clip: `address` as ClipName };
  let lean = 0,
    shownLean = 0,
    stoop: { t: number; start: number; end: number } | null = null;
  const cupWalk = { from: new THREE.Vector3(), to: new THREE.Vector3(), t: 0, dur: 0, yaw: 0 };

  function go(clip: ClipName, time: number, dur = 0.25): void {
    if (dur > 0) {
      prev = { clip: cur.clip, time: cur.time, pos: cur.pos.clone(), yaw: cur.yaw };
      fade = 0;
      fadeDur = dur;
    } else {
      prev = null;
      fade = 1;
    }
    cur = { clip, time, pos: cur.pos.clone(), yaw: cur.yaw };
  }
  function setMode(m: Mode): void {
    mode = m;
    modeTime = 0;
  }
  const yawToRoot = (aimYaw: number) => -aimYaw;
  /** The root at the ball, facing across the aim line. */
  function atBall(f: GolferFrame, t: Track): void {
    t.pos.set(f.stance.x, f.groundY, f.stance.z);
    t.yaw = yawToRoot(f.stance.yaw);
  }
  /** The root where a standing clip's hand reaches the ball (the root between the feet). */
  function reachBall(f: GolferFrame, t: Track, clip: ClipName): void {
    const h = CLIPS[clip].handLow!,
      ry = yawToRoot(f.stance.yaw),
      c = Math.cos(ry),
      s = Math.sin(ry);
    // local (x forward, z = -blender y) turned by the root's yaw about +y
    const lx = -h[0],
      lz = h[1];
    t.pos.set(f.stance.x + c * lx + s * lz, f.groundY, f.stance.z - s * lx + c * lz);
    t.yaw = ry;
  }
  /** Where the feet are (world), for a walk from here. */
  function feetNow(out: THREE.Vector3): THREE.Vector3 {
    const ft = CLIPS[cur.clip].feet,
      c = Math.cos(cur.yaw),
      s = Math.sin(cur.yaw),
      lx = ft[0],
      lz = -ft[1];
    return out.set(cur.pos.x + c * lx + s * lz, cur.pos.y, cur.pos.z - s * lx + c * lz);
  }

  const atBallClip = (f: GolferFrame): ClipName => (f.putting ? `putt_address` : `address`);
  const swingClip = (f: GolferFrame): ClipName => (f.putting ? `putt` : `swing`);

  function flowChanged(to: FlowState, from: FlowState, f: GolferFrame): void {
    switch (to) {
      case `address`:
        if (from === `flyover` || from === `loading`) {
          // the hole's first shot: he tees the ball up
          setMode(`place`);
          placeAfter.clip = atBallClip(f);
          go(`place_tee`, Math.max(0, marker(`place_tee`, `low`) - 1.3), 0);
          reachBall(f, cur, `place_tee`);
          shownYaw = cur.yaw;
        } else if ((from === `walk` || from === `roam` || from === `settle`) && f.stroke - shotStroke >= 2) {
          // a penalty drop: he places the ball
          setMode(`place`);
          placeAfter.clip = atBallClip(f);
          go(`place_ball`, Math.max(0, marker(`place_ball`, `low`) - 1.1), 0.3);
          reachBall(f, cur, `place_ball`);
        } else if (mode !== `place` && mode !== `back`) {
          setMode(`address`);
          go(atBallClip(f), 0, 0.4);
          atBall(f, cur);
        }
        break;
      case `downswing`:
        shotStroke = f.stroke;
        backFrom = cur.clip === swingClip(f) ? cur.time : marker(swingClip(f), `takeaway`);
        setMode(`down`);
        {
          // a short backswing starts down from the matching point of the downswing: a quick blend
          const start = downswingTime(f.putting, backFrom, 0);
          go(swingClip(f), start, cur.clip === swingClip(f) && Math.abs(start - backFrom) < 0.02 ? 0 : 0.12);
        }
        break;
      case `walk`:
        setMode(`walk`);
        if (f.walk) {
          const w = walkClip(f.walk.dist, f.walk.dist / f.walk.dur);
          go(w.clip, 0, 0.35);
        }
        break;
      case `roam`:
        // Arcade's free walk (from the shot, or back from a fight)
        setMode(`roam`);
        break;
      case `combat`:
        setMode(`attack`);
        go(`swing`, attackTime(f.combat?.wind ?? 0.3, 1, false), 0.25);
        break;
      case `holed`:
        if (!f.pickedUp) startPickUp(f);
        break;
      case `replay`:
        // he strikes again, from impact, at the replay's speed
        setMode(`through`);
        go(swingClip(f), marker(swingClip(f), `impact`), 0);
        atBall(f, cur);
        shownYaw = cur.yaw;
        holdsBall = false;
        break;
      case `card`:
      case `finished`:
      case `title`:
        if (mode !== `idle`) {
          setMode(`idle`);
          go(`idle`, 0, 0.4);
          feetNow(cur.pos);
        }
        break;
    }
  }
  /** The stroke being played when the downswing started (a penalty adds two). */
  let shotStroke = Infinity;

  function startPickUp(f: GolferFrame): void {
    const feet = feetNow(new THREE.Vector3()),
      cup = new THREE.Vector3(f.cup.x, f.cup.y, f.cup.z),
      u = cup.clone().sub(feet).setY(0);
    const d = u.length();
    if (d > PICKUP_REACH + 0.7 || d < 1e-3) return;
    u.normalize();
    const reach = CLIPS.pick_up.handLow![0];
    const dest = cup.clone().addScaledVector(u, -reach);
    dest.y = f.cup.y;
    const yaw = Math.atan2(-u.z, u.x); // root yaw facing u (local +x along u)
    const dist = Math.hypot(dest.x - feet.x, dest.z - feet.z);
    cupWalk.from.copy(feet);
    cupWalk.to.copy(dest);
    cupWalk.t = 0;
    cupWalk.dur = dist / Math.max(1.4, dist / 1.3);
    cupWalk.yaw = yaw;
    if (dist > 0.15) {
      setMode(`toCup`);
      go(`walk_slow`, 0, 0.35);
      cur.pos.copy(feet);
      cur.yaw = yaw;
    } else {
      setMode(`pickUp`);
      go(`pick_up`, Math.max(0, marker(`pick_up`, `low`) - 1.0), 0.35);
      cur.pos.copy(dest);
      cur.yaw = yaw;
    }
  }

  // ---- each step ------------------------------------------------------------------------------
  const tmp = new THREE.Vector3(),
    headPos = new THREE.Vector3(),
    qa = new THREE.Quaternion(),
    qb = new THREE.Quaternion();

  function update(dt: number, f: GolferFrame): void {
    modeTime += dt;
    const kind = f.putting ? `putter` : f.club === `driver` || f.club === `3w` ? `wood` : `iron`;
    clubKind = kind;
    switch (mode) {
      case `address`:
      case `back`: {
        if (f.state === `downswing`) break;
        atBall(f, cur);
        if (f.power !== null && f.power > 0) {
          if (mode !== `back` || cur.clip !== swingClip(f)) {
            setMode(`back`);
            go(swingClip(f), backswingTime(f.putting, f.power), 0.15);
            atBall(f, cur);
          }
          cur.time = backswingTime(f.putting, f.power);
        } else {
          if (mode !== `address` || cur.clip !== atBallClip(f)) {
            setMode(`address`);
            go(atBallClip(f), 0, 0.3);
            atBall(f, cur);
          }
          cur.time = (cur.time + dt) % CLIPS[cur.clip].duration;
        }
        break;
      }
      case `place`: {
        cur.time += dt;
        if (f.power !== null && f.power > 0) {
          setMode(`back`);
          go(swingClip(f), backswingTime(f.putting, f.power), 0.2);
          atBall(f, cur);
          break;
        }
        reachBall(f, cur, cur.clip);
        if (cur.time >= CLIPS[cur.clip].duration - 0.05) {
          setMode(`address`);
          go(placeAfter.clip, 0, 0.5);
          atBall(f, cur);
        }
        break;
      }
      case `down`:
        atBall(f, cur);
        cur.time = downswingTime(f.putting, backFrom, f.state === `downswing` ? f.downK : 1);
        if (f.state !== `downswing`) setMode(`through`);
        break;
      case `through`: {
        const rate = f.state === `replay` ? f.replayRate : 1;
        cur.time = Math.min(CLIPS[cur.clip].duration, cur.time + dt * rate);
        if (f.state !== `replay` && modeTime > CLIPS[cur.clip].duration - marker(cur.clip, `impact`) + FINISH_HOLD && f.state !== `walk`) {
          setMode(`idle`);
          const feet = feetNow(new THREE.Vector3());
          go(`idle`, 0, 0.8);
          cur.pos.copy(feet);
        }
        break;
      }
      case `idle`:
        cur.time = (cur.time + dt) % CLIPS.idle.duration;
        break;
      case `walk`: {
        const w = f.walk;
        if (!w) break;
        const speed = w.dist / Math.max(1e-6, w.dur),
          wc = walkClip(w.dist, speed);
        if (cur.clip !== wc.clip) go(wc.clip, 0, 0.3);
        cur.time = (cur.time + dt * wc.rate) % CLIPS[cur.clip].duration;
        cur.pos.set(w.at.x, w.at.y, w.at.z);
        cur.yaw = Math.PI / 2 - w.yaw;
        break;
      }
      case `toCup`: {
        cupWalk.t = Math.min(cupWalk.dur, cupWalk.t + dt);
        const k = cupWalk.dur > 0 ? cupWalk.t / cupWalk.dur : 1,
          speed = cupWalk.from.distanceTo(cupWalk.to) / Math.max(1e-6, cupWalk.dur);
        cur.time = (cur.time + (dt * speed) / CLIPS.walk_slow.speed!) % CLIPS.walk_slow.duration;
        cur.pos.lerpVectors(cupWalk.from, cupWalk.to, k);
        cur.yaw = cupWalk.yaw;
        if (k >= 1) {
          setMode(`pickUp`);
          go(`pick_up`, Math.max(0, marker(`pick_up`, `low`) - 1.0), 0.3);
          cur.pos.copy(cupWalk.to);
          cur.yaw = cupWalk.yaw;
        }
        break;
      }
      case `pickUp`:
        cur.time = Math.min(CLIPS.pick_up.duration, cur.time + dt);
        break;
      case `roam`: {
        const r = f.roam;
        if (!r) break;
        const want: ClipName = r.speed < ROAM_STAND ? `idle` : r.speed < ROAM_SLOW_UNDER ? `walk_slow` : `walk`;
        if (cur.clip !== want) go(want, want === `idle` ? 0 : cur.clip === `walk` || cur.clip === `walk_slow` ? cur.time : 0, 0.3);
        const rate = want === `idle` ? 1 : Math.min(ROAM_MAX_RATE, r.speed / CLIPS[want].speed!);
        cur.time = (cur.time + dt * rate) % CLIPS[want].duration;
        cur.pos.set(r.x, r.y, r.z);
        cur.yaw = Math.PI / 2 - r.heading;
        // running past the clip's top rate: he leans into it
        lean = r.speed > CLIPS.walk.speed! * ROAM_MAX_RATE * 0.8 ? 0.12 : 0;
        break;
      }
      case `attack`: {
        const r = f.roam,
          c = f.combat;
        if (!r || !c) break;
        cur.clip = `swing`;
        cur.time = attackTime(c.wind, c.k, c.striking);
        // the "ball" is in front of him toward the enemy: the root there, his feet where he is
        cur.yaw = Math.PI / 2 - r.heading;
        const ft = CLIPS.address.feet,
          cy = Math.cos(cur.yaw),
          sy = Math.sin(cur.yaw),
          lx = ft[0],
          lz = -ft[1];
        cur.pos.set(r.x - (cy * lx + sy * lz), r.y, r.z - (-sy * lx + cy * lz));
        break;
      }
    }
    if (mode !== `roam`) lean = 0;
    // a pickup's stoop over the roam
    if (stoop) {
      stoop.t += dt * STOOP.rate;
      if (stoop.t >= stoop.end || mode !== `roam`) stoop = null;
    }
    if (f.state === `replay` && mode !== `through`) {
      setMode(`through`);
      go(swingClip(f), marker(swingClip(f), `impact`), 0);
      atBall(f, cur);
    }
    // ---- blend, root, club, ball in hand ------------------------------------------------------
    if (prev) {
      fade = Math.min(1, fade + dt / fadeDur);
      if (fade >= 1) prev = null;
    }
    const w = prev ? fade * fade * (3 - 2 * fade) : 1;
    const layers: [ClipName, number, number][] = prev && prev.clip !== cur.clip ? [[prev.clip, prev.time, 1 - w], [cur.clip, cur.time, w]] : [[cur.clip, cur.time, 1]];
    if (stoop) {
      // in and out over the stoop's first and last fifth
      const u = (stoop.t - stoop.start) / (stoop.end - stoop.start),
        sw = STOOP.weight * Math.min(1, u * 5, (1 - u) * 5);
      for (const l of layers) l[2] *= 1 - sw;
      layers.push([`pick_up`, stoop.t, sw]);
    }
    pose(layers);
    const pos = prev ? tmp.lerpVectors(prev.pos, cur.pos, w) : tmp.copy(cur.pos);
    const targetYaw = prev ? prev.yaw + wrapAngle(cur.yaw - prev.yaw) * w : cur.yaw;
    if (Number.isNaN(shownYaw) || dt === 0) shownYaw = targetYaw;
    // the turn to a new aim or heading is smoothed (the root at the ball turns him round it)
    shownYaw += wrapAngle(targetYaw - shownYaw) * (1 - Math.exp(-dt * 9));
    root.position.copy(pos);
    root.rotation.y = shownYaw;
    // a run's lean forward (about his own side-to-side axis) and a knock's wobble sideways
    shownLean += (lean - shownLean) * (1 - Math.exp(-dt * 6));
    const st = f.stagger ?? 0;
    root.rotation.z = -shownLean;
    root.rotation.x = st > 0 ? 0.4 * st * Math.sin((1 - st) * 18) : 0;
    const main = prev && w < 0.5 ? prev.clip : cur.clip,
      inTrail = AT_BALL.has(main);
    for (const k of [`iron`, `wood`, `putter`] as const) {
      clubs[k].visible = inTrail && k === clubKind;
      carried[k].visible = !inTrail && k === clubKind;
    }
    holdsBall =
      (cur.clip === `place_tee` || cur.clip === `place_ball`) && mode === `place` ? cur.time < marker(cur.clip, `low`) : mode === `pickUp` && cur.time > marker(`pick_up`, `low`);
    handBall.visible = holdsBall && !inTrail;

    // ---- the head: glances at the target at address, follows the ball in flight ------------
    root.updateMatrixWorld(true);
    let want = 0;
    const look = new THREE.Vector3();
    if (mode === `address` && !f.putting) {
      glance += dt;
      const ph = glance % 5.5;
      if (ph > 3.5 && ph < 4.8) {
        want = 0.85;
        const d = 30;
        look.set(f.stance.x + Math.sin(f.stance.yaw) * d, f.groundY + 1.2, f.stance.z - Math.cos(f.stance.yaw) * d);
      }
    } else if ((mode === `through` && f.state !== `replay`) || (mode === `idle` && (f.state === `flight` || f.state === `rolling` || f.state === `settle`))) {
      const since = mode === `through` ? cur.time - marker(cur.clip, `impact`) : 1;
      if (since > 0.35) {
        want = 1;
        look.set(f.ball.x, f.ball.y, f.ball.z);
      }
    }
    if (want > 0) lastLook.copy(look);
    lookW += (want - lookW) * (1 - Math.exp(-dt * 6));
    if (lookW > 0.01) aimHead(lastLook, lookW);
  }
  const lastLook = new THREE.Vector3();

  function aimHead(target: THREE.Vector3, weight: number): void {
    head.getWorldPosition(headPos);
    head.getWorldQuaternion(qa);
    const fwd = tmp.copy(headFwd).applyQuaternion(qa);
    const want = target.clone().sub(headPos).normalize();
    // no more than 70 degrees from where the clip has him looking
    const ang = fwd.angleTo(want);
    if (ang < 1e-4) return;
    const t = Math.min(1, (70 * Math.PI) / 180 / ang);
    const full = qb.setFromUnitVectors(fwd, want);
    const delta = new THREE.Quaternion().slerp(full, t * weight);
    const parent = head.parent!;
    const pq = parent.getWorldQuaternion(new THREE.Quaternion());
    const newWorld = delta.multiply(qa);
    head.quaternion.copy(pq.invert().multiply(newWorld));
    head.updateMatrixWorld(true);
  }

  let opacity = 1;
  return {
    root,
    flowChanged,
    update,
    setOpacity(o) {
      if (Math.abs(o - opacity) < 0.005) return;
      opacity = o;
      const fade = o < 0.999;
      for (const m of materials) {
        m.opacity = o;
        if (m.transparent !== fade || (fade && m.alphaTest > 0)) {
          m.transparent = fade;
          m.needsUpdate = true;
        }
      }
    },
    setLod(level) {
      lods.forEach((m, i) => (m.visible = i === Math.min(level, lods.length - 1)));
    },
    chest(out) {
      root.updateMatrixWorld(true);
      return chestBone.getWorldPosition(out);
    },
    get holdsBall() {
      return holdsBall;
    },
    pickup() {
      const low = marker(`pick_up`, `low`),
        start = Math.max(0, low - STOOP.before);
      stoop = { t: start, start, end: Math.min(CLIPS.pick_up.duration, low + STOOP.after) };
    },
    get clip() {
      return { name: prev && fade < 0.5 ? prev.clip : cur.clip, time: prev && fade < 0.5 ? prev.time : cur.time };
    },
  };
}
