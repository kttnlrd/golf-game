# Blender (headless) script: reads CMU BVH files and prints, per file, the hands' and feet's
# paths (in metres, Z up), so the cleanest swing / putt and its key frames can be picked.
#   blender -b --factory-startup --python tools/golfer/analyse_bvh.py -- <bvh>...
import sys, bpy
from mathutils import Vector

SCALE = 0.056444  # CMU BVH units to metres (1/0.45 inches... the usual factor)
files = sys.argv[sys.argv.index('--') + 1:]

def analyse(path):
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    bpy.ops.import_anim.bvh(filepath=path, global_scale=SCALE, rotate_mode='NATIVE', axis_forward='-Z', axis_up='Y', update_scene_fps=False, update_scene_duration=True)
    arm = bpy.context.object
    act = arm.animation_data.action
    f0, f1 = map(int, act.frame_range)
    sc = bpy.context.scene
    rows = []
    for f in range(f0, f1 + 1):
        sc.frame_set(f)
        m = arm.matrix_world
        pb = arm.pose.bones
        g = lambda n: m @ pb[n].head
        rows.append((f, g('LeftHand'), g('RightHand'), g('LeftFoot'), g('RightFoot'), g('Hips'), g('Head')))
    return rows

for path in files:
    rows = analyse(path)
    name = __import__('os').path.basename(path)
    # skip the T-pose frame 1
    rows = rows[1:]
    hz = [((r[1] + r[2]) / 2).z for r in rows]
    # foot drift over the clip (sliding), and the hands' biggest frame-to-frame jump (glitches)
    lf = max((r[3] - rows[0][3]).length for r in rows)
    rf = max((r[4] - rows[0][4]).length for r in rows)
    jump = max(((rows[i][1] - rows[i - 1][1]).length for i in range(1, len(rows))))
    gap = sum((r[1] - r[2]).length for r in rows) / len(rows)
    top = max(range(len(rows)), key=lambda i: hz[i])
    low_after = min(range(top, len(rows)), key=lambda i: hz[i])
    print(f"{name}: frames {len(rows)} handsZ min {min(hz):.2f} max {max(hz):.2f} top@{top+2} lowAfterTop@{low_after+2} footDrift L {lf:.3f} R {rf:.3f} maxHandJump {jump:.3f} handGap {gap:.3f}")
    # coarse trace every 10 frames
    print('   ', ' '.join(f"{hz[i]:.2f}" for i in range(0, len(rows), 10)))
