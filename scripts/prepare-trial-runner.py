"""Run with Blender in background mode: --python this_file.py -- source.glb output.glb."""
import sys

import bpy


source, output = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
mesh = next(obj for obj in bpy.context.scene.objects if obj.type == 'MESH')
bpy.context.view_layer.objects.active = mesh
mesh.select_set(True)
# Weld glTF's duplicated UV vertices before decimation so seams do not split open.
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=0.00001)
bpy.ops.object.mode_set(mode='OBJECT')
mesh.data.calc_loop_triangles()
decimate = mesh.modifiers.new('游戏试穿减面', 'DECIMATE')
decimate.ratio = min(1, 38000 / len(mesh.data.loop_triangles))
bpy.ops.object.modifier_apply(modifier=decimate.name)

for image in bpy.data.images:
    if max(image.size) > 1024:
        image.scale(1024, 1024)
        image.pack()

bpy.ops.export_scene.gltf(
    filepath=output,
    export_format='GLB',
    export_image_format='WEBP',
    export_image_quality=92,
)
