# Blender (headless): renders a quick look at a .blend's character (front, side, face) to PNGs,
# for checking the build by eye.  blender -b <file.blend> --python render_check.py -- <out_prefix>
import sys, math, bpy
from mathutils import Vector
prefix = sys.argv[sys.argv.index('--') + 1]
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE_NEXT'
sc.render.resolution_x, sc.render.resolution_y = 640, 800
sc.world = sc.world or bpy.data.worlds.new('w')
sc.world.use_nodes = True
bg = sc.world.node_tree.nodes.get('Background')
if bg: bg.inputs[0].default_value = (0.6, 0.7, 0.8, 1); bg.inputs[1].default_value = 1.0
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 3
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
sc.collection.objects.link(sun)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
sc.collection.objects.link(cam)
sc.camera = cam
frame = int(sys.argv[sys.argv.index('--') + 2]) if len(sys.argv) > sys.argv.index('--') + 2 else sc.frame_current
sc.frame_set(frame)
def shot(name, loc, target, lens=50):
    cam.location = Vector(loc)
    d = Vector(target) - cam.location
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lens
    sc.render.filepath = f"{prefix}_{name}.png"
    bpy.ops.render.render(write_still=True)
views = sys.argv[sys.argv.index('--') + 3].split(',') if len(sys.argv) > sys.argv.index('--') + 3 else ['front', 'side', 'face']
for v in views:
    if v == 'front': shot('front', (0, -4.2, 1.0), (0, 0, 0.9))
    if v == 'side': shot('side', (4.2, 0, 1.0), (0, 0, 0.9))
    if v == 'face': shot('face', (0.25, -0.9, 1.65), (0, 0, 1.6), 85)
    if v == 'back': shot('back', (0, 4.2, 1.0), (0, 0, 0.9))
    if v == 'xpos': shot('xpos', (4.2, 0.0, 1.2), (0, 0, 0.8))
    if v == 'golf': shot('golf', (3.5, -1.8, 1.4), (-0.3, 0.2, 0.8), 40)
    if v == 'dtl': shot('dtl', (-0.6, -4.0, 1.3), (-0.3, 0.6, 0.8), 40)
