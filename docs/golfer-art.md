# The realistic golfer

A MakeHuman character (CC0) in golf clothes, animated with CMU golf motion capture, shipped
as one compressed GLB (`assets/golfer/golfer.glb`, about 690 KB) plus its clip markers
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
| 2 | `finalize_character.py`: shape keys and masks applied; the right glove deleted (one glove, on the lead hand); body faces under the clothes deleted (every vertex weighted to a covered bone and a ray along its normal meets the clothes within 6 cm: 2,738 faces); the trousers' waist under the polo pulled in 2.5 cm (it poked through the hem at impact); textures resized and tinted (polo navy, trousers khaki, glove white; skin 1024, clothes 512, glove/eyebrow 256, eyes 128); plain PBR materials (base colour + roughness, metalness 0); cap (dome and bill, red, weighted to Head) with the hair under it deleted; each part decimated to a budget, the face and hands kept denser (a `keep` vertex group); LOD0 14,166 tris, 9 materials; LOD1 2,969 tris | `work/char_final.blend`, `work/tex/` |
| 3 | `retarget_export.py`: the clips below retargeted onto the rig, the club synthesized, glTF exported (NLA tracks, one animation per clip, WebP textures at quality 80, Y up) | `work/golfer_raw.glb` (2.1 MB), `golfer.json` |
| 4 | gltf-transform `resample` (tolerance 0.0005), `prune`, `dedup`, `quantize`, `meshopt --level high` | `assets/golfer/golfer.glb` (688 KB) |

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
T-pose (each rig bone swung onto the source bone's direction; hips and hands by two
directions so their twist matches; the clavicles left alone, which otherwise shrugged the
shoulders). Then, per frame:

- Hips: placed by the middle of the source's upper legs, scaled by the ratio of leg lengths
  (from the UpLeg heads; CMU's Hips root sits about 10 cm above the hip joints).
- Trunk: turned at LowerBack toward the source's shoulder line (the CMU trunk is shorter).
- Posture: the CMU subject stands very upright at address, so the swing and putt get an extra
  forward bend about the pelvis (26° swing, 30° putt), hips back 6–7 cm and down 3.5–4 cm,
  faded out from impact to just after the finish in the swing.
- Feet: two-bone IK onto the source's ankles (scaled), so they do not slide.
- Hands: CMU's hand orientations are unusable (the relative hand rotation drifts up to 79°;
  wrists clamp), so a club fitted to them came out 3–4.6 m long. Instead the club is
  synthesized: the lead fist goes where the source's is relative to the shoulders; the
  shaft direction is keyed in the lead arm's frame (address, top parallel, impact toward the
  ball, finish) and slerped with the swing's phase (a late release); the trail fist is
  IK'd 9 cm down the grip. The ball sits where the address shaft meets the ground at the
  lie angle (58° club, 72° putter): 0.754 m from the feet for the swing, 0.522 m for the putt
  (the game's `golfer.full.ballDistance` 0.72 and `putt.ballDistance` 0.5 are close enough
  that the walks end where he stands). Fit: swing club 1.03 m, 7.4 cm off at impact; putter
  0.92 m, 0.6 cm off. Fingers get a fixed grip curl in the at-ball clips, relaxed otherwise.
- Club bones `ClubR` (child of RightHand: the club at the ball) and `ClubL` (child of LeftHand:
  carried) are keyed in every clip; the game hangs its club meshes on them.

Problems left: the right hand is sometimes up to 15 cm short of the grip in the swing's
fastest frames (IK out of reach); the club's toe/face direction is fixed from the address
frame; no finger contact on the ball (the ball is parented to the fist).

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
