# Blender (headless) script, stage 2: turns the MPFB build (stage 1) into a game character.
#   blender -b <char_raw.blend> --python tools/golfer/finalize_character.py -- <out.blend> <mpfb data dir>
# - applies MPFB's masks (helpers, skin under the clothes) and bakes the shape keys
# - keeps the left (lead) glove only; adds a modelled cap on the Head bone
# - replaces every material with a plain Principled BSDF (one base colour texture, tinted and
#   resized here), so the glTF export is the colours you see (MPFB's skin node trees export white)
# - decimates each part to a triangle budget and joins them into one skinned mesh, LOD0, plus a
#   coarser copy, LOD1
import sys, os, math, bpy, bmesh
import numpy as np
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
OUT, DATA = args[0], args[1]
TEX_OUT = os.path.join(os.path.dirname(OUT), 'tex')
os.makedirs(TEX_OUT, exist_ok=True)

# part -> (texture, size, tint (linear rgb multiplier) or None, roughness, alpha, LOD0 tris, LOD1 tris)
PARTS = {
    'body': ('skins/middleage_caucasian_male/middleage_lightskinned_male_diffuse.png', 1024, None, 0.55, False, 7200, 1300),
    'namuhekam_male_polo_shirt': ('clothes/namuhekam_male_polo_shirt/Polo_Base_Color.png', 512, ('tint', (0.035, 0.09, 0.30)), 0.85, False, 2300, 500),
    'toigo_wool_pants': ('clothes/toigo_wool_pants/Pants_wool.png', 512, ('tint', (0.30, 0.255, 0.17)), 0.9, False, 1500, 350),
    'shoes05': ('clothes/shoes05/shoes05_diffuse.png', 512, ('lift', 0.25), 0.5, False, 1000, 220),
    'toigo_gloves_short': ('clothes/toigo_gloves_short/Gloves03UV.png', 256, ('white', 0.93), 0.6, False, 700, 140),
    'short02': ('hair/short02/short02_diffuse.png', 512, None, 0.8, True, 900, 200),
    'eyebrow001': ('eyebrows/eyebrow001/eyebrow001.png', 256, None, 0.8, True, 192, 0),
    'low-poly': ('eyes/materials/brown_eye.png', 128, None, 0.2, False, 172, 60),
}
CAP_COLOR = (0.66, 0.05, 0.04)  # linear, the game's old cap red #d3413b

arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
meshes = [o for o in bpy.data.objects if o.type == 'MESH']

def part_of(o):
    return o.name.split('.', 1)[1] if '.' in o.name else o.name

def select_only(o):
    bpy.ops.object.mode_set(mode='OBJECT') if bpy.context.object and bpy.context.object.mode != 'OBJECT' else None
    for x in bpy.context.view_layer.objects: x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o

def apply_non_armature(o):
    select_only(o)
    if o.data.shape_keys:
        o.shape_key_add(name='mix', from_mix=True)
        keys = o.data.shape_keys.key_blocks
        mix = keys[-1].data
        co = [v.co.copy() for v in mix]
        for k in list(keys): o.shape_key_remove(k)
        for v, c in zip(o.data.vertices, co): v.co = c
    for m in list(o.modifiers):
        if m.type == 'ARMATURE':
            o.modifiers.remove(m)
        else:
            bpy.ops.object.modifier_apply(modifier=m.name)

# the gloves' mask on the body deletes the skin of both hands; only the left glove is kept (below),
# so the right hand's skin must stay out of the mask (else the right arm ends in a stump at the
# wrist: the golfer had no right hand)
body0 = next(o for o in meshes if part_of(o) == 'body')
gm = body0.vertex_groups.get('Delete.toigo_gloves_short')
if gm:
    gm.remove([v.index for v in body0.data.vertices if v.co.x < 0])

for o in meshes:
    apply_non_armature(o)

# the glove: the left hand only (MakeHuman faces -Y, its left is +X)
glove = next(o for o in meshes if part_of(o) == 'toigo_gloves_short')
bm = bmesh.new(); bm.from_mesh(glove.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.x < 0], context='VERTS')
bm.to_mesh(glove.data); bm.free()

# ---- materials: plain PBR with a resized, tinted base colour ---------------------------------
def load_pixels(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    bpy.data.images.remove(img)
    return px

def resize(px, size):
    h, w, _ = px.shape
    if w == size: return px
    f = w // size
    return px.reshape(size, f, size, f, 4).mean(axis=(1, 3))

def make_image(name, px, alpha):
    size = px.shape[0]
    img = bpy.data.images.new(name, size, size, alpha=alpha)
    img.pixels[:] = px.ravel()
    img.file_format = 'PNG'
    img.filepath_raw = os.path.join(TEX_OUT, name + '.png')
    img.save()
    return img

def srgb_to_lin(c): return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def lin_to_srgb(c): return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 0), 1 / 2.4) - 0.055)

def tinted(px, how):
    if not how: return px
    rgb = srgb_to_lin(px[..., :3])
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    kind, val = how
    if kind == 'tint':   # keep the weave's light and shade, recolour it
        rel = lum / max(1e-4, float(np.median(lum)))
        rgb = rel[..., None] * np.array(val, dtype=np.float32)
    elif kind == 'lift':  # brighter, a touch less grey
        rgb = rgb + (1 - rgb) * val
    elif kind == 'white':  # a black glove to a white leather one
        rel = lum / max(1e-4, float(lum.max()))
        rgb = np.repeat((val * (0.82 + 0.18 * rel))[..., None], 3, axis=2)
    out = px.copy()
    out[..., :3] = np.clip(lin_to_srgb(rgb), 0, 1)
    return out

def pbr(name, img=None, color=(0.8, 0.8, 0.8), rough=0.7, alpha=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    if 'Specular IOR Level' in bsdf.inputs: bsdf.inputs['Specular IOR Level'].default_value = 0.35
    if img:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = img
        nt.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
        if alpha:
            nt.links.new(t.outputs['Alpha'], bsdf.inputs['Alpha'])
            m.blend_method = 'CLIP' if hasattr(m, 'blend_method') else None
            m.alpha_threshold = 0.5 if hasattr(m, 'alpha_threshold') else None
            if hasattr(m, 'surface_render_method'): m.surface_render_method = 'DITHERED'
    return m

for o in meshes:
    p = part_of(o)
    tex, size, how, rough, alpha, _, _ = PARTS[p]
    px = tinted(resize(load_pixels(os.path.join(DATA, tex)), size), how)
    img = make_image('golfer_' + p.replace('-', '_'), px, alpha)
    o.data.materials.clear()
    o.data.materials.append(pbr('golfer_' + p, img, rough=rough, alpha=alpha))

# ---- the cap ---------------------------------------------------------------------------------
hair = next(o for o in meshes if part_of(o) == 'short02')
body = next(o for o in meshes if part_of(o) == 'body')
hv = [hair.matrix_world @ v.co for v in hair.data.vertices]
top = max(v.z for v in hv)
cx = (min(v.x for v in hv) + max(v.x for v in hv)) / 2
cy = (min(v.y for v in hv) + max(v.y for v in hv)) / 2
rx = (max(v.x for v in hv) - min(v.x for v in hv)) / 2
ry = (max(v.y for v in hv) - min(v.y for v in hv)) / 2
# the crown sits round the head about 6 cm above the brow line
bm = bmesh.new()
R = 1.0
bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=10, radius=R)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.02], context='VERTS')
sx, sy, sz = rx * 1.06, ry * 1.02, 0.10
base_z = top - sz * 0.80 - 0.012
for v in bm.verts:
    v.co = Vector((cx + v.co.x * sx, cy + v.co.y * sy + 0.004, base_z + max(v.co.z, 0) * sz))
# the bill: a curved half disc forward (-Y), tilted down a little
ring = [v for v in bm.verts if v.co.z < base_z + 1e-4]
bill = []
seg = 14
for i in range(seg + 1):
    a = math.pi * (0.2 + 0.6 * i / seg)
    x = math.cos(a) * sx * 0.98
    y0 = -math.sin(a) * sy * 0.92
    y1 = y0 - 0.072 * math.sin(a) ** 0.7
    for y, dz in ((y0, 0.0), (y1, -0.018 * math.sin(a))):
        bill.append(bm.verts.new((cx + x, cy + y, base_z + 0.004 + dz)))
for i in range(seg):
    a0, b0, a1, b1 = bill[2 * i], bill[2 * i + 1], bill[2 * i + 2], bill[2 * i + 3]
    bm.faces.new((a0, a1, b1, b0))
cap_mesh = bpy.data.meshes.new('cap')
bm.to_mesh(cap_mesh); bm.free()
cap = bpy.data.objects.new('golfer.cap', cap_mesh)
bpy.context.scene.collection.objects.link(cap)
cap.parent = arm
for p in cap.data.polygons: p.use_smooth = True
vg = cap.vertex_groups.new(name='Head')
vg.add(list(range(len(cap.data.vertices))), 1.0, 'REPLACE')
cap.data.materials.append(pbr('golfer_cap', None, CAP_COLOR, 0.8))
meshes.append(cap)
PARTS['cap'] = (None, 0, None, 0.8, False, 10 ** 6, 10 ** 6)

# hair under the crown is never seen: its cards are deleted (the sides and back show below it)
bm = bmesh.new(); bm.from_mesh(hair.data)
def under_cap(co):
    dx, dy = (co.x - cx) / sx, (co.y - cy) / sy
    return co.z > base_z + 0.004 and dx * dx + dy * dy < 1.0
bmesh.ops.delete(bm, geom=[f for f in bm.faces if under_cap(f.calc_center_median())], context='FACES')
bm.to_mesh(hair.data); bm.free()

# skin under the clothes is never seen, but in a full swing it pokes through the polo and the
# trousers: a body face goes when every vertex is weighted to a covered bone and a ray along its
# normal meets the clothes within 6 cm
from mathutils.bvhtree import BVHTree
COVERED = {'Hips', 'LowerBack', 'Spine', 'Spine1', 'LHipJoint', 'RHipJoint', 'LeftUpLeg', 'RightUpLeg',
           'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase',
           'LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm'}
cloth_parts = ('namuhekam_male_polo_shirt', 'toigo_wool_pants', 'shoes05')
cbm = bmesh.new()
for o in meshes:
    if part_of(o) in cloth_parts:
        t = bmesh.new(); t.from_mesh(o.data); t.transform(o.matrix_world)
        tm = bpy.data.meshes.new('tmp'); t.to_mesh(tm); t.free(); cbm.from_mesh(tm); bpy.data.meshes.remove(tm)
cloth_tree = BVHTree.FromBMesh(cbm); cbm.free()
bone_names = {b.name for b in arm.data.bones}
gnames = {g.index: g.name for g in body.vertex_groups if g.name in bone_names}
def covered(v):
    ws = [(g.weight, gnames[g.group]) for g in v.groups if g.group in gnames]
    if not ws: return False
    w, name = max(ws)
    if name not in COVERED: return False
    co = body.matrix_world @ v.co
    nrm = (body.matrix_world.to_3x3() @ v.normal).normalized()
    hit = cloth_tree.ray_cast(co - nrm * 0.005, nrm, 0.06)
    return hit[0] is not None
flag = [covered(v) for v in body.data.vertices]
bm = bmesh.new(); bm.from_mesh(body.data)
gone = [f for f in bm.faces if all(flag[v.index] for v in f.verts)]
bmesh.ops.delete(bm, geom=gone, context='FACES_ONLY')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
bm.to_mesh(body.data); bm.free()
print('hidden body faces', len(gone))

# the trousers' waist under the polo: pulled in 2.5 cm, so it stays under the shirt when he bends
polo = next(o for o in meshes if part_of(o) == 'namuhekam_male_polo_shirt')
pants = next(o for o in meshes if part_of(o) == 'toigo_wool_pants')
pbm = bmesh.new(); pbm.from_mesh(polo.data); pbm.transform(polo.matrix_world)
polo_tree = BVHTree.FromBMesh(pbm); pbm.free()
# Each vertex under the polo (a ray out from the body's axis, level, meets the polo) goes at least
# 2.5 cm inside it along that ray. (Along the vertex normal, as before, missed the waistband's
# back seam and belt loops, whose normals point up or sideways: they poked out through the back
# of the polo as a spike in every pose.)
inv = pants.matrix_world.inverted()
tucked = 0
axis_y = sum((pants.matrix_world @ v.co).y for v in pants.data.vertices) / len(pants.data.vertices)
for v in pants.data.vertices:
    co = pants.matrix_world @ v.co
    if co.z < 0.85: continue
    out = Vector((co.x, co.y - axis_y, 0))
    if out.length < 1e-4: continue
    out.normalize()
    start = Vector((0, axis_y, co.z)) + out * 0.02
    hit = polo_tree.ray_cast(start, out, 0.4)[0]
    if hit is None: continue
    want = (hit - start).dot(out) - 0.025
    have = (co - start).dot(out)
    if have > want:
        co = co - out * (have - want)
        v.co = inv @ co
        tucked += 1
print('trouser vertices tucked under the polo', tucked)

# the face and the bare hand keep more of their triangles when decimating
pose = {b.name: arm.matrix_world @ b.head_local for b in arm.data.bones}
neck_z = (pose['Neck'].z + pose['Head'].z) / 2
keep = body.vertex_groups.new(name='keep')
for v in body.data.vertices:
    co = v.co
    t = min(1.0, max(0.0, (co.z - (neck_z - 0.04)) / 0.08))
    w = t * t * (3 - 2 * t)
    for hb in ('RightHand', 'LeftHand'):
        d = (co - pose[hb]).length
        if d < 0.14: w = max(w, 0.6 * (1 - d / 0.14) + 0.2)
    keep.add([v.index], w, 'REPLACE')

# ---- decimate, join, LODs ---------------------------------------------------------------------
def tris(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)

def decimated_copy(o, target):
    c = o.copy(); c.data = o.data.copy()
    bpy.context.scene.collection.objects.link(c)
    n = tris(c)
    if target and n > target:
        select_only(c)
        m = c.modifiers.new('dec', 'DECIMATE')
        m.ratio = target / n
        m.use_symmetry = c.name.split('.')[-1] not in ('toigo_gloves_short',)
        m.symmetry_axis = 'X'
        if 'keep' in c.vertex_groups and target >= 2000:
            # the group's weight is how freely a vertex may go: inverted, the kept parts stay
            m.vertex_group = 'keep'
            m.invert_vertex_group = True
            m.vertex_group_factor = 1.0
        m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier='dec')
    return c

def join(objs, name):
    select_only(objs[0])
    for o in objs[1:]: o.select_set(True)
    bpy.ops.object.join()
    j = bpy.context.object
    j.name = name
    select_only(j)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode='OBJECT')
    mod = j.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
    j.parent = arm
    return j

lods = {}
for li, name in ((5, 'LOD0'), (6, 'LOD1')):
    parts = []
    for o in meshes:
        target = PARTS[part_of(o)][li]
        if target == 0: continue
        parts.append(decimated_copy(o, target))
    lods[name] = join(parts, name)
    print('LOD', name, 'tris', tris(lods[name]), 'verts', len(lods[name].data.vertices), 'mats', len(lods[name].data.materials))
for o in meshes:
    bpy.data.objects.remove(o)
# vertex groups no bone uses (MPFB helpers) are dropped
bones = {b.name for b in arm.data.bones}
for j in lods.values():
    for g in list(j.vertex_groups):
        if g.name not in bones: j.vertex_groups.remove(g)
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=OUT)
