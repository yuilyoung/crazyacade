"""Export one static glTF portrait per mascot in its authored fitting-room pose.

Run in Blender against arena-cast.blend (see README). Identical local meshes
share glTF geometry while keeping their individual positions and materials.
"""
import argparse
import hashlib
import sys
from array import array
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from outfit_tools import dress_cast

parser = argparse.ArgumentParser()
parser.add_argument('out', type=Path)
parser.add_argument('--skin', default='classic')
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
cast = [bpy.data.objects[key+' / turntable'] for key in ('momo','nori','bibi','toto')]
dress_cast(cast, args.skin)
scene = bpy.context.scene
scene.frame_set(scene.timeline_markers['Portrait'].frame)
depsgraph = bpy.context.evaluated_depsgraph_get()
directory = args.out.resolve() / args.skin
directory.mkdir(parents=True, exist_ok=True)

for root in cast:
    geometry = {}
    meshes = []
    # Copy evaluated, visible geometry only. The source rig and its other
    # expressions stay in the .blend and animated sprite sheets.
    for original in root.children_recursive:
        if original.type not in ('MESH','CURVE') or original.hide_viewport:
            continue
        if original.hide_render and not original.get('fitting_glass'):
            continue
        evaluated = original.evaluated_get(depsgraph)
        transform = evaluated.matrix_world.copy()
        if abs(transform.to_3x3().determinant()) < 1e-10:
            continue
        with_mesh = evaluated.to_mesh()
        try:
            if not with_mesh.polygons:
                continue
            coords = array('f', [0]) * (3*len(with_mesh.vertices))
            with_mesh.vertices.foreach_get('co', coords)
            loops = array('i', [0]) * len(with_mesh.loops)
            with_mesh.loops.foreach_get('vertex_index', loops)
            key = (hashlib.sha256(coords.tobytes()+loops.tobytes()).digest(),
                   tuple(slot.material.name if slot.material else '' for slot in original.material_slots))
            data = geometry.get(key)
            if data is None:
                data = with_mesh.copy()
                while data.uv_layers:
                    data.uv_layers.remove(data.uv_layers[0])
                geometry[key] = data
        finally:
            evaluated.to_mesh_clear()
        mesh = bpy.data.objects.new(original.name + ' fitted', data)
        scene.collection.objects.link(mesh)
        # Keep the camera-independent proportions, with a shared origin below the feet.
        mesh.matrix_world = Matrix.Translation(Vector((-root.location.x, -root.location.y, 0))) @ transform
        meshes.append(mesh)
    bpy.ops.object.select_all(action='DESELECT')
    for mesh in meshes:
        mesh.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    output = directory / (root.name.split(' /')[0] + '.glb')
    bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', use_selection=True,
                              export_animations=False, export_texcoords=False, export_cameras=False,
                              export_yup=True)
    print('Fitting model:', output.name, output.stat().st_size, len(meshes), 'pieces',len(geometry),'unique meshes')
    for obj in meshes:
        bpy.data.objects.remove(obj, do_unlink=True)
    for data in geometry.values():
        bpy.data.meshes.remove(data)
