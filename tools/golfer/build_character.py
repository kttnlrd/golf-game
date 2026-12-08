# Blender (headless) script, stage 1 of the golfer pipeline: builds the MakeHuman character with
# MPFB2 (body, skin, eyes, brows, short hair, polo, trousers, shoes, cmu_mb rig) and saves it.
#   blender -b --python tools/golfer/build_character.py -- <out.blend>
# Needs the MPFB2 extension and the CC0 asset packs installed in the Blender profile (see
# docs/golfer-art.md). Everything the character is made of is in HUMAN below.
import sys, bpy

out = sys.argv[sys.argv.index('--') + 1]

HUMAN = {
    'name': 'golfer',
    'phenotype': {
        'gender': 1.0, 'age': 0.62, 'muscle': 0.6, 'weight': 0.55, 'proportions': 0.75,
        'height': 0.55, 'cupsize': 0.5, 'firmness': 0.5,
        'race': {'asian': 0.05, 'caucasian': 0.9, 'african': 0.05},
    },
    'rig': 'cmu_mb',
    'eyes': 'low-poly/low-poly.mhclo',
    'eyebrows': 'eyebrow001/eyebrow001.mhclo',
    'eyelashes': '',
    'tongue': '', 'teeth': '',
    'hair': 'short02/short02.mhclo',
    'proxy': '',
    'targets': [],
    'clothes': [
        'namuhekam_male_polo_shirt/namuhekam_male_polo_shirt.mhclo',
        'toigo_wool_pants/toigo_wool_pants.mhclo',
        'shoes05/shoes05.mhclo',
        'toigo_gloves_short/toigo_gloves_short.mhclo',
    ],
    'skin_mhmat': 'middleage_caucasian_male/middleage_caucasian_male.mhmat',
    'skin_material_type': 'GAMEENGINE',
    'eyes_material_type': 'GAMEENGINE',
    'clothes_material_type': 'GAMEENGINE',
    'skin_material_settings': {}, 'eyes_material_settings': {},
    'expressions': [],
    'eyes_material_mhmat': 'brown',
}

from bl_ext.user_default.mpfb.services.humanservice import HumanService

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
settings = HumanService.get_default_deserialization_settings()
settings['subdiv_levels'] = 0
settings['material_instances'] = 'NEVER'
basemesh = HumanService.deserialize_from_dict(HUMAN, settings)
print('BASEMESH', basemesh.name)
for o in bpy.data.objects:
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons) if o.type == 'MESH' else 0
    print('OBJ', o.name, o.type, 'parent', o.parent.name if o.parent else None, 'tris', tris,
          'mods', [m.type for m in getattr(o, 'modifiers', [])], 'mats', [m.name for m in getattr(o.data, 'materials', [])] if o.type == 'MESH' else '')
bpy.ops.wm.save_as_mainfile(filepath=out)
