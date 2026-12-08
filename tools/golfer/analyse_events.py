# Blender (headless): key events in CMU BVH clips, to pick frame ranges for the golfer's clips.
#   blender -b --factory-startup --python analyse_events.py -- <kind> <bvh>...
# kind: swing | putt | reach (tee, ball, pick up) | walk | idle. Frames are the BVH's (120 fps,
# frame 1 the added T-pose).
import sys, os, bpy
args = sys.argv[sys.argv.index('--') + 1:]
kind, files = args[0], args[1:]
SCALE = 0.056444

def load(path):
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    bpy.ops.import_anim.bvh(filepath=path, global_scale=SCALE, rotate_mode='NATIVE', axis_forward='-Z', axis_up='Y', update_scene_fps=False, update_scene_duration=True)
    a = bpy.context.object
    f0, f1 = map(int, a.animation_data.action.frame_range)
    rows = []
    for f in range(f0 + 1, f1 + 1):
        bpy.context.scene.frame_set(f)
        m, pb = a.matrix_world, a.pose.bones
        rows.append({n: (m @ pb[n].head).copy() for n in ('LeftHand', 'RightHand', 'LeftFoot', 'RightFoot', 'Hips', 'Head', 'LeftToeBase', 'RightToeBase')} | {'f': f})
    return rows

for path in files:
    R = load(path)
    name = os.path.basename(path)
    hand = [(r['LeftHand'] + r['RightHand']) / 2 for r in R]
    sp = [0] + [(hand[i] - hand[i - 1]).length * 120 for i in range(1, len(R))]
    if kind == 'swing':
        still = hand[0]
        take = next(i for i in range(len(R)) if (hand[i] - still).length > 0.03)
        # the hands' lowest point after their highest: impact (lead wrist at the ball)
        imp = None
        lo = min(range(take, len(R)), key=lambda i: hand[i].z if i > take + 30 and hand[i].z < still.z + 0.15 and sp[i] > 2 else 9)
        top = max(range(take, lo), key=lambda i: hand[i].z)
        # the downswing at its fastest near the bottom: impact is where the hands pass the address spot
        imp = min(range(top, min(len(R), lo + 30)), key=lambda i: (hand[i] - still).length)
        fin = next((i for i in range(imp + 20, len(R)) if sp[i] < 0.3), len(R) - 1)
        print(f"{name}: takeaway {R[take]['f']} top {R[top]['f']} impact {R[imp]['f']} (hands {((hand[imp]-still).length*100):.1f} cm from address, speed {sp[imp]:.1f} m/s) finish {R[fin]['f']} end {R[-1]['f']} | back {(top-take)/120:.2f}s down {(imp-top)/120:.2f}s")
    elif kind == 'putt':
        still = hand[0]
        u = (R[0]['LeftFoot'] - R[0]['RightFoot']); u.z = 0; u.normalize()
        along = [(h - still).dot(u) for h in hand]
        take = next(i for i in range(len(R)) if abs(along[i]) > 0.01)
        back = min(range(take, len(R)), key=lambda i: along[i])
        imp = next((i for i in range(back, len(R)) if along[i] >= 0), None)
        thru = max(range(back, len(R)), key=lambda i: along[i])
        settle = next((i for i in range(thru, len(R)) if sp[i] < 0.02), len(R) - 1)
        print(f"{name}: takeaway {R[take]['f']} back {R[back]['f']} ({along[back]*100:.0f} cm) impact {R[imp]['f'] if imp is not None else None} thru {R[thru]['f']} ({along[thru]*100:.0f} cm) settle {R[settle]['f']} end {R[-1]['f']} footdrift {max((r['LeftFoot']-R[0]['LeftFoot']).length for r in R)*100:.1f}cm")
    elif kind == 'reach':
        low = min(range(len(R)), key=lambda i: min(R[i]['LeftHand'].z, R[i]['RightHand'].z))
        which = 'L' if R[low]['LeftHand'].z < R[low]['RightHand'].z else 'R'
        move = next(i for i in range(len(R)) if (R[i]['Hips'] - R[0]['Hips']).length > 0.03 or (hand[i] - hand[0]).length > 0.05)
        endm = max(i for i in range(len(R)) if (hand[i] - hand[-1]).length > 0.05 or (R[i]['Hips'] - R[-1]['Hips']).length > 0.03)
        travel = (R[-1]['Hips'] - R[0]['Hips']); travel.z = 0
        print(f"{name}: start move {R[move]['f']} lowest {R[low]['f']} ({which} hand {min(R[low]['LeftHand'].z, R[low]['RightHand'].z)*100:.0f} cm) settled {R[endm]['f']} end {R[-1]['f']} hips travel {travel.length*100:.0f} cm")
    elif kind == 'walk':
        lz = [r['LeftFoot'].z for r in R]
        strikes = [R[i]['f'] for i in range(2, len(R) - 2) if lz[i] <= min(lz[i - 2:i + 3]) and lz[i] < min(lz) + 0.02]
        v = (R[-1]['Hips'] - R[0]['Hips']); v.z = 0
        print(f"{name}: frames {R[0]['f']}-{R[-1]['f']} speed {v.length/(len(R)/120):.2f} m/s, left foot low at {strikes}")
    else:
        print(f"{name}: frames {R[0]['f']}-{R[-1]['f']} hips moved {max((r['Hips']-R[0]['Hips']).length for r in R)*100:.0f} cm, hands {max((h-hand[0]).length for h in hand)*100:.0f} cm")
