"""Blender offline preparation, after running export-normalized.mjs.
blender --background --factory-startup --python-exit-code 1 --python prepare-lods.py -- input.json assets/
"""
import bpy
import json
import math
import sys
from pathlib import Path

source, destination = sys.argv[sys.argv.index('--') + 1:]
parts = json.loads(Path(source).read_text())
out = Path(destination)
out.mkdir(exist_ok=True, parents=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()

templates = {}
for name in ('skin', 'eyes'):
    data = parts[name]
    p, n, ix = data['positions'], data['normals'], data['indices']
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(p[i], -p[i+2], p[i+1]) for i in range(0, len(p), 3)], [],
                     [ix[i:i+3] for i in range(0, len(ix), 3)])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    for face in mesh.polygons:
        face.use_smooth = True
    mesh.normals_split_custom_set_from_vertices([(n[i], -n[i+2], n[i+1]) for i in range(0, len(n), 3)])
    if name == 'skin':
        # The source leaves some neck triangles without UV area. Unwrap once before decimation.
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0.009)
        bpy.ops.object.mode_set(mode='OBJECT')
        obj['leftEyeCenter'], obj['rightEyeCenter'] = parts['eyeCenters']
        obj['eyeRadius'] = parts['eyeRadius']
    obj.select_set(False)
    templates[name] = obj

for level, skin_ratio, eye_ratio in [('near', 1, 1), ('medium', .28, .3), ('far', .075, .12)]:
    for name, obj in templates.items():
        bpy.context.view_layer.objects.active = obj
        if level != 'near':
            mod = obj.modifiers.new('Distance reduction', 'DECIMATE')
            mod.ratio = skin_ratio if name == 'skin' else eye_ratio
        obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(out / f'head-{level}.glb'), export_format='GLB',
                              use_selection=True, export_apply=True, export_normals=True,
                              export_texcoords=True, export_extras=True, export_materials='NONE')
    for obj in templates.values():
        obj.modifiers.clear()
        obj.select_set(False)
