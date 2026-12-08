# The realistic golfer

A MakeHuman character (CC0) in golf clothes, animated with CMU golf motion capture, shipped
as one compressed GLB (`assets/golfer/golfer.glb`, about 672 KB) plus its clip markers
(`assets/golfer/golfer.json`). `src/player/golferModel.ts` plays it; `src/view/play.ts`
drives it from the session each game step. `render.golferModel: 'simple'` (or `?golfer=simple`)
keeps the golfer built in code (`src/player/golfer.ts`), which also stands in while the GLB
loads and if it fails to load.

Sources, licences and hashes: `assets/provenance.yaml`; credits: `CREDITS.md`.

## Pipeline

`tools/golfer/build.sh <tools dir> [first stage]` runs it all. The tools directory is outside
the repo (here `C:\Users\HarrisonDell\code\_tools\golfer\`) and holds:

| What | Where it came from |
|---|---|
| Blender 5.2.5 portable (`blender-5.2.5-windows-x64.zip`, SHA-256 checked against download.blender.org's list) | download.blender.org |
| MPFB 2.0.18 (`add-on-mpfb-v2.0.18.zip`, GPL-3.0, a build tool only) | extensions.blender.org |
| MakeHuman CC0 packs: system assets, shirts01, pants01, gloves01 | files.makehumancommunity.org |
| CMU BVH (Hahne's conversion) | raw.githubusercontent.com/una-dinosauria/cmu-mocap |
| @gltf-transform/cli 4.5.1 | npm |

No baseball cap exists in the CC0 packs (the hat packs with one are CC-BY), so the cap is
modelled in `finalize_character.py`.

| Stage | Script | Output |
|---|---|---|
| 1 | `build_character.py`: MPFB `HumanService.deserialize_from_dict`; male, age 0.62, muscle 0.6, weight 0.55, proportions 0.75, height 0.55, caucasian 0.9; rig `cmu_mb` (31 bones named as the CMU BVH's); skin `middleage_caucasian_male`, hair `short02`, `eyebrow001`, low-poly eyes; clothes polo, wool trousers, `shoes05`, short gloves; game-engine materials, no subdivision | `work/char_raw.blend` |
| 2 | `finalize_character.py`: shape keys and masks applied; the right glove deleted (one glove, on the lead hand); body faces under the clothes deleted (every vertex weighted to a covered bone and a ray along its normal meets the clothes within 6 cm: 2,738 faces); the right hand's skin spared from the glove mask; the trousers' waist under the polo pulled 2.5 cm inside it along level rays from the body's axis (it poked through); textures resized and tinted (polo navy, trousers khaki, glove white; skin 1024, clothes 512, glove/eyebrow 256, eyes 128); plain PBR materials (base colour + roughness, metalness 0); cap (dome and bill, red, weighted to Head) with the hair under it deleted; each part decimated to a budget, the face and hands kept denser (a `keep` vertex group); LOD0 14,164 tris, 9 materials; LOD1 2,971 tris | `work/char_final.blend`, `work/tex/` |
| 3 | `retarget_export.py`: the clips below retargeted onto the rig, the club synthesized, glTF exported (NLA tracks, one animation per clip, WebP textures at quality 80, Y up) | `work/golfer_raw.glb` (2.1 MB), `golfer.json` |
| 4 | gltf-transform `resample` (tolerance 0.0005), `prune`, `dedup`, `quantize`, `meshopt --level high` | `assets/golfer/golfer.glb` (672 KB) |

Checking aids: `analyse_bvh.py` and `analyse_events.py` (find swing events, walk cycles and
reach low points in a BVH), `render_check.py` (character stills), `render_clip.py` (a clip's
frames with ground, ball and a box club).

## Clips

CMU BVH frames at 120 fps; frame 1 of each file is a T-pose. Times in `golfer.json` are
seconds from the clip's start and are the glTF animation's times.

| Clip | Source | BVH frames | Rate | Markers (BVH frame → clip s) | Notes |
|---|---|---|---|---|---|
| `swing` | 64_04 | 112–400 | 60 fps | takeaway 124 (0.10), top 213 (0.84), impact 266 (1.28), finish 323 (1.76) | the cleanest of 64_01–10 (steady feet, clear top and finish, no restart) |
| `address` | 64_04 | 20–116 | 30 fps, loop | | the waggle-free stand before the swing |
| `putt` | 64_13 | 104–420 | 30 fps | takeaway 120, top 184, impact 250 (1.22), finish 392 | the smoothest stroke of 64_11–15 |
| `putt_address` | 64_13 | 20–110 | 30 fps, loop | | |
| `idle` | 77_02 | 100–700 | 30 fps, loop | | standing, weight shifts |
| `walk` | 07_01 | 102–232 (one cycle) | 30 fps, loop | | 1.53 m/s, in place |
| `walk_slow` | 07_04 | 244–413 (one cycle) | 30 fps, loop | | 1.06 m/s, in place |
| `place_tee` | 64_16 | 60–600 | 30 fps | low 384 (2.70) | hand reaches 0.84 m ahead of the feet |
| `place_ball` | 64_22 | 45–515 | 30 fps | low 275 (1.92) | |
| `pick_up` | 64_30 | 150–605 | 30 fps | low 326 (1.47) | |

Walk cycles were found by matching the pose at the start and end (`search` in `CLIPS`);
root motion is removed (in place) and the speed recorded, so the game sets the walk's rate.

## Retarget

World-space rotation deltas from the T-pose: each frame a bone gets `S_f · S_T⁻¹ · T_ref`,
where `S_T` is the source bone's T-pose world rotation and `T_ref` the rig posed into the same
T-pose: the whole rig turned about Z to face as the source does, then only the limb bones
(upper and lower legs and arms) swung onto the source bone's direction (the rig stands in an A
pose). The trunk, hip-joint, neck, head, clavicle, foot and hand bones keep the rig's own rest
shape. (Turning them onto CMU's offsets, which are joint-centre estimates, bent the rest shape
itself, 55° at each hip joint, 31° at the chest, 37° at the head: the trousers' seat pulled up
the back in every pose and a sway back. See "Fixes" below.) Then, per frame:

- Hips: placed by the middle of the source's upper legs, scaled by the ratio of leg lengths
  (from the UpLeg heads; CMU's Hips root sits about 10 cm above the hip joints).
- Posture: the CMU subject stands very upright at address, so the swing and putt get an extra
  forward bend (16° swing, 22° putt), 70% of it a forward tilt of the pelvis about the hip
  joints' line (the legs stay; the hip joints flex) and 30% at the lower back, hips back 5 cm
  and down 3–3.5 cm, faded out from impact to just after the finish in the swing.
- Legs: hinge IK (below) onto the source's ankles (scaled), so the feet do not slide; the knee
  toward the toes.
- Arms: hinge IK; an arm with no target keeps its hand where FK puts it.
- Joints: knees and elbows are hinges. The rig bends them about the lower bone's own X axis
  (flexion is +X on all four), so the IK turns the upper bone until that axis is square to the
  limb's plane and the lower bone only turns about it. Wrists (twist 30°, swing 55°) and
  ankles (20°, 45°) are held within limits from the parent's rest frame: the rig has no
  forearm twist bones, and CMU's hands turn up to 100° from the forearm (wrung wrists).
  `golfer.json` `check` records, per clip, the largest wrist and ankle turn before the limit,
  the FK limbs' largest hinge error before the IK, the trail fist's largest miss of the grip
  and the trunk's lean against the source's.
- Hands: CMU's hand orientations are unusable, so a club fitted to them came out 3–4.6 m
  long. Instead the club is synthesized: the lead fist goes where the source's is relative to
  the shoulders; the shaft direction is keyed in the lead arm's frame (address, top
  parallel, impact toward the ball, finish) and slerped with the swing's phase (a late
  release); the trail fist is IK'd 9 cm down the grip (fist placing and the wrist limit run
  three times, as the limit moves the fist). The ball sits where the address shaft meets the
  ground at the lie angle (58° club, 72° putter): 0.741 m from the feet for the swing, 0.538 m
  for the putt (the game's `golfer.full.ballDistance` 0.72 and `putt.ballDistance` 0.5 are
  close enough that the walks end where he stands). Fit: club 0.91 m, 6.7 cm off at impact;
  putter 0.80 m, 0.6 cm off.
- Grip: each hand's frame comes from its rest mesh (PCA of the LOD0 hand: the fingers'
  direction, the knuckle line, the palm normal toward the thighs). On the club the hand is
  turned so its grip line (the knuckle line slanted toward the fingers, `GRIP_SLANT`) lies
  on the shaft, then turned about the shaft half way (`GRIP_FACE`) toward the side the club
  face sets (lead hand's back to the target, trail palm with the face). The elbow's swivel
  about the shoulder-fist line is searched (±120°) for the least wrist turn, then the wrist
  is held to `GRIP_LIMITS` and the arm IK'd again. `check` keeps each hand's wrist turn and
  angle off the shaft (swing: lead 42°, trail 17°; putt and address: 0°).
- Fingers: a fixed grip curl in the at-ball clips (85° at FingerBase, 95° at HandFinger1; the
  rest fingers are fanned and need that much to wrap the grip), relaxed otherwise, about the
  knuckles' line. The rig has one chain for all four fingers (FingerBase from mid-palm, a
  short HandFinger1) and a thumb.
- Club bones `ClubR` (child of RightHand: the club at the ball) and `ClubL` (child of LeftHand:
  carried, hanging down the leg in the hand's frame with the arm hanging straight) are keyed
  in every clip; the game hangs its club meshes on them.

Problems left: the trail hand is sometimes up to 15 cm off the grip in the swing's fastest
frames (IK out of reach); the club's toe/face direction is fixed from the address frame; no
finger contact on the ball (the ball is parented to the fist); the hands are low-poly and the
grip a single curl of all four fingers.

## Fixes (art/golfer-fix)

"Legs mangled and arms too", from the live build. Root causes, all in the pipeline:

1. The T-pose match turned the rig's trunk, hip-joint, neck, head and foot bones onto CMU's
   joint-centre offsets (see Retarget): a bent rest shape under every frame.
2. The trousers' waistband and back seam poked out through the back of the polo as a spike
   (the tuck moved vertices along their normals, which point up or sideways there); now each
   vertex under the polo goes 2.5 cm inside it along a level ray from the body's axis.
3. MPFB's glove mask deleted both hands' skin and only the left glove is kept: the right arm
   ended in a stump at the wrist. The mask now spares the right hand.
4. Shortest-arc two-bone IK twisted shins and forearms off their hinges; CMU's wrists and
   ankles turned far past a human's range (see Joints).
5. The address bend all at the lower back folded the back at the waist.
6. Finger curl about each finger bone's X axis (32° off the knuckle line) bent the fingers
   sideways into spikes.
7. The hands were not on the club: the trail hand's fingers stayed open (the curl too weak,
   and once with the palm's sign reversed, bent backward) and the hands were not turned to
   the shaft (the lead hand up to 75° off it). See Grip.

Not a cause: gltf-transform's quantize (an unquantized GLB draws the same).

Checking: `node tools/golfer/viewer-shots.mjs <out dir> <glb> [label] [clip:t1,t2]` draws
contact sheets of each clip (rows: times; columns: front, side, back, three-quarter; `VIEWS`,
`TILE`, `LOD=1`, `SKEL=1`, `FOCUS=<bone> RAD=<m>` for close-ups, `GOLFER_JSON` for a build's
own markers) through `tools/golfer/viewer/` on a Vite server. `GOLFER_ONLY=<clips>` runs
stage 3 for some clips only (a quick look), `GOLFER_DIAG=1` prints the trunk's lean.

## In the game (`golferModel.ts`)

- The mixer is stepped only from `play.update(dt)` (the fixed game step); each step sets the
  clip times and weights itself (two clips blended at most) and calls `mixer.update(0)`. The
  hook's `state()` does not include the golfer, so a seeded run's states are unchanged.
- Backswing: the swing (or putt) clip is scrubbed from takeaway to top by the meter's power.
- Downswing: `flow.downswingTime` is 0.44 s, the swing clip's top-to-impact time (a unit
  test keeps them equal), and the clip time runs linearly to impact, so the impact frame is
  drawn on the step the ball is launched (an e2e check asserts it). A short backswing starts
  down from the matching point of the downswing with a 0.12 s blend. The putt clip's
  top-to-impact is 0.55 s, so putts play it 1.25× fast. Physics is unchanged (the golden
  tests pass).
- Follow-through plays in real time, holds the finish 1.4 s, then he stands (idle) and
  watches the ball; in the replay he strikes again from impact at the replay's speed.
- Walks: `walk` (or `walk_slow` under 3 m) at `speed / clipSpeed`, so the feet keep pace with
  the session's walk; the turn to a new heading or aim is smoothed (exponential, 9/s).
- First shot of a hole: `place_tee` (the ball hidden until the hand reaches the ground),
  then address. After a penalty drop: `place_ball`.
- Holed (not picked up): he walks to the cup (at most 3.5 m; further he stays put) and plays
  `pick_up`, the ball in his hand after the low point, before the replay starts.
- Head: glances at the target every 5.5 s at a full-swing address; follows the ball after
  impact; at most 70° from the clip's own head direction.
- The club: grip, shaft and a head (iron, wood for driver/3w, putter) built in code on the
  club bones, oriented from the address frames. Low quality (`quality.tiers.low.golferLod`)
  shows LOD1; both cast shadows. The putting view's fade sets the opacity of every material.

## Size

`npm run build:single`: 1.16 MB before (arcade/base), 2.21 MB after (+1.05 MB: the GLB as
base64 about 0.92 MB, GLTFLoader and the meshopt decoder about 0.13 MB). Budget 3 MB.

## Screenshots

`node tests/shots/golfer-shots.mjs production/qa/evidence/golfer-art [swing|putt|lod|all]`
(build first; `IMPACT_VIEW=dtl` for impact from behind). The camera is put on the golfer
through `<body data-golfercam="face|dtl|side|close|far">`, a check-only hook in play.ts.
