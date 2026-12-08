# Blender (headless): renders frames of one exported clip (by name) from the stage-3 .blend.
#   blender -b <golfer_raw.blend> --python render_clip.py -- <action> <out_prefix> <view> <frame>...
import sys, math, bpy
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]
action, prefix, view, frames = a[0], a[1], a[2], [int(x) for x in a[3:]]
arm = bpy.data.objects['golfer']
for t in arm.animation_data.nla_tracks: t.mute = True
arm.animation_data.action = bpy.data.actions[action]
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x, sc.render.resolution_y = 560, 560
sc.world = sc.world or bpy.data.worlds.new('w')
sc.world.use_nodes = True
bg = sc.world.node_tree.nodes.get('Background'); bg.inputs[0].default_value = (0.6, 0.7, 0.8, 1)
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3
sun.rotation_euler = (math.radians(40), 0, math.radians(200)); sc.collection.objects.link(sun)
# the ground and the ball
bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, 0))
g = bpy.context.object; m = bpy.data.materials.new('g'); m.diffuse_color = (0.2, 0.45, 0.15, 1); g.data.materials.append(m)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.021, location=(0, 0, 0.021))
# the club: a thin box along the club bone's +Y (length from the clips' JSON, else 1 m)
import json, os
meta = json.load(open(os.environ['GOLFER_JSON'])) if os.environ.get('GOLFER_JSON') else {}
bone = 'ClubR' if action in ('swing', 'address', 'putt', 'putt_address') else 'ClubL'
L = meta.get('club', {}).get('putter' if 'putt' in action else 'club', {}).get('length', 1.0)
bpy.ops.mesh.primitive_cube_add(size=1)
club = bpy.context.object
club.data.transform(__import__('mathutils').Matrix.Diagonal((0.012, 1, 0.012, 1)) @ __import__('mathutils').Matrix.Translation((0, 0.5, 0)))
club.scale = (1, L, 1)
bpy.ops.mesh.primitive_cube_add(size=1)
headm = bpy.context.object
headm.data.transform(__import__('mathutils').Matrix.Diagonal((0.08, 0.04, 0.03, 1)))
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
views = {'face': ((3.4, 0.1, 1.1), (-0.5, 0.1, 0.9)), 'dtl': ((-0.6, -3.6, 1.3), (-0.5, 0.3, 0.9)),
         'side': ((0.2, 3.6, 1.2), (0.0, 0.0, 0.9)), 'front': ((3.6, 0, 1.2), (0, 0, 0.9)), 'top': ((0.01, 0, 5), (0, 0, 0))}
loc, tgt = views[view]
cam.location = Vector(loc); cam.rotation_euler = (Vector(tgt) - cam.location).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = 35
for f in frames:
    sc.frame_set(f)
    M = arm.matrix_world @ arm.pose.bones[bone].matrix
    club.matrix_world = M @ __import__('mathutils').Matrix.Diagonal((1, L, 1, 1))
    headm.matrix_world = M @ __import__('mathutils').Matrix.Translation((0.03, L, 0))
    sc.render.filepath = f'{prefix}_{action}_{view}_{f:03d}.png'
    bpy.ops.render.render(write_still=True)
