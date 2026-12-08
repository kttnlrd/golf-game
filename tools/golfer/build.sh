#!/usr/bin/env bash
# The realistic golfer's whole build, from the downloaded sources to the two committed files
# (assets/golfer/golfer.glb and assets/golfer/golfer.json). See docs/golfer-art.md.
#   tools/golfer/build.sh <tools dir> [first stage, 1-4]
# <tools dir> holds (none of it is in the repo):
#   blender/blender-5.2.5-windows-x64/   Blender 5.2.5 portable, with MPFB 2.0.18 and the CC0
#                                        MakeHuman asset packs installed in its portable folder
#   cmu-dl/                              the CMU BVH files (Hahne's conversion)
#   gltf-transform/                      npm install @gltf-transform/cli@4
#   work/                                intermediates
set -euo pipefail
T=$(cd "$1" && pwd)
FROM=${2:-1}
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
B="$T/blender/blender-5.2.5-windows-x64/blender.exe"
DATA="$T/blender/blender-5.2.5-windows-x64/portable/extensions/.user/user_default/mpfb/data"
W="$T/work"
G="npx --prefix $T/gltf-transform gltf-transform"
mkdir -p "$W/c" "$REPO/assets/golfer"
# 1. the MakeHuman character through MPFB (rig cmu_mb, clothes, skin)
[ "$FROM" -le 1 ] && "$B" -b --python "$HERE/build_character.py" -- "$W/char_raw.blend"
# 2. masks and shape keys applied, PBR materials, cap, left glove, hidden skin, LOD0/LOD1
[ "$FROM" -le 2 ] && "$B" -b "$W/char_raw.blend" --python "$HERE/finalize_character.py" -- "$W/char_final.blend" "$DATA"
# 3. retarget the CMU clips, synthesize the club, export GLB (WebP textures) + markers JSON
[ "$FROM" -le 3 ] && "$B" -b "$W/char_final.blend" --python "$HERE/retarget_export.py" -- "$T/cmu-dl" "$W/golfer_raw.glb" "$W/golfer_raw.json"
# 4. compress: drop redundant keys, prune, dedup, quantize, meshopt
$G resample "$W/golfer_raw.glb" "$W/c/a.glb" --tolerance 0.0005
$G prune "$W/c/a.glb" "$W/c/b.glb" --keep-attributes false
$G dedup "$W/c/b.glb" "$W/c/c.glb"
$G quantize "$W/c/c.glb" "$W/c/d.glb"
$G meshopt "$W/c/d.glb" "$REPO/assets/golfer/golfer.glb" --level high
cp "$W/golfer_raw.json" "$REPO/assets/golfer/golfer.json"
ls -l "$REPO/assets/golfer"
