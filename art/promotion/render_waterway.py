"""Render the public waterway diorama using the shipped Blender character models.

blender -b art/characters/arena-cast.blend -P art/promotion/render_waterway.py
"""
import math
from pathlib import Path

import bpy
from mathutils import Vector

scene = bpy.context.scene
scene.frame_set(5)
for name in ("nori", "toto"):
    actor = bpy.data.objects[name + " / turntable"]
    for obj in [actor, *actor.children_recursive]:
        obj.hide_render = True

for name, xyz, size, angle in (
    ("momo", (-.64, -.44, .48), .83, 22),
    ("bibi", (.87, 1.14, .57), .69, 8),
):
    actor = bpy.data.objects[name + " / turntable"]
    actor.location = xyz
    actor.scale = (size,) * 3
    actor.rotation_euler.z = math.radians(angle)


def ink(name, raw):
    mat = bpy.data.materials.new(name)
    channels = [int(raw[i:i+2], 16) / 255 for i in (0, 2, 4)]
    mat.diffuse_color = [v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in channels] + [1]
    return mat


water = ink("Canal enamel", "52c4cf")
mint = ink("Water highlights", "b3f9e8")
navy = ink("Blue breakwater", "285879")
tile = ink("Sea glass tile", "99e0d3")
cream = ink("Butter tile", "ffdfa6")
white = ink("Buoy ivory", "fff2d4")
orange = ink("Marker orange", "ff8759")
yellow = ink("Pennant yellow", "ffca4b")
blue = ink("Water balloon", "429fdc")


def block(name, xyz, dimensions, color, radius):
    bpy.ops.mesh.primitive_cube_add(size=1, location=xyz)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(color)
    bevel = obj.modifiers.new("Rounded edges", 'BEVEL')
    bevel.width, bevel.segments = radius, 5
    obj.modifiers.new("Flat faces", 'WEIGHTED_NORMAL')
    return obj


def oval(name, xyz, axes, color):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, location=xyz)
    obj = bpy.context.object
    obj.name = name
    obj.scale = axes
    obj.data.materials.append(color)
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj


def ring(name, xyz, major, minor, color):
    bpy.ops.mesh.primitive_torus_add(location=xyz, major_radius=major, minor_radius=minor)
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(color)
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj


block("Deep water", (0, 0, -.21), (5.8, 4.5, .69), navy, .26)
block("Enamel rim", (0, 0, .024), (5.86, 4.56, .30), water, .19)
for row in range(3):
    for col in range(4):
        x, y = (col - 1.5) * 1.35, (row - 1) * 1.35
        path = (col, row) in [(0, 0), (1, 0), (1, 1), (2, 1), (2, 2), (3, 2)]
        block("Quay" if path else "Canal tile", (x, y, .24 if path else .15),
              (1.31, 1.31, .38 if path else .22), cream if path else tile, .13)
        if not path:
            oval("Ripple", (x + .12, y - .16, .26), (.23, .035, .014), mint)
            oval("Ripple", (x - .17, y + .04, .26), (.11, .026, .012), mint)

# Navigation buoy and two smaller floats give the board a readable course.
for x, y, size in ((-2.14, .36, .81), (2.04, -1.15, 1)):
    ring("Float", (x, y, .35), .30 * size, .12 * size, orange)
    oval("Buoy", (x, y, .65 * size + .12), (.20 * size, .20 * size, .50 * size), white)
    ring("Orange stripe", (x, y, .70 * size + .11), .181 * size, .034 * size, orange)
    oval("Signal", (x, y, 1.18 * size + .07), (.14 * size,) * 3, yellow)

# A glossy tied balloon, matching the arena's blue base orb.
oval("Blue water balloon", (.7, -1.40, .75), (.42, .41, .43), blue)
oval("Balloon tie", (.63, -1.38, 1.17), (.10, .10, .10), blue)
oval("Reflection", (.60, -1.75, .93), (.12, .029, .071), white)

for x, y, z, scale in ((-2.48, -.30, 1.61, .105), (-2.27, -.38, 1.92, .058),
                         (2.31, .64, 1.91, .14), (2.42, .69, 2.32, .08)):
    oval("Spray", (x, y, z), (scale, scale, scale * 1.25), mint)

for mat in bpy.data.materials:
    color = mat.diffuse_color[:]
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    if shader:
        shader.inputs['Base Color'].default_value = color
        shader.inputs['Roughness'].default_value = .26 if mat in (water, blue, mint) else .47

scene.render.engine = 'CYCLES'
scene.cycles.samples = 96
scene.cycles.use_denoising = False
scene.world = bpy.data.worlds.new("Soft studio")
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (.84, .93, 1, 1)
scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value = .48


def light(name, xyz, energy, size, color):
    bpy.ops.object.light_add(type='AREA', location=xyz)
    obj = bpy.context.object
    obj.name = name
    obj.data.energy, obj.data.shape, obj.data.size, obj.data.color = energy, 'DISK', size, color
    obj.rotation_euler = (Vector((0, 0, .6)) - obj.location).to_track_quat('-Z', 'Y').to_euler()


light("Window", (-4, -6, 9), 680, 5, (1, .93, .81))
light("Bounce", (5, -3, 5), 250, 5, (.73, .92, 1))
light("Softbox", (-2, 4, 7), 710, 4, (.91, 1, 1))
cam = scene.camera
cam.location = (6.5, -13, 8.9)
cam.rotation_euler = (Vector((0, 0, .73)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.ortho_scale = 7.65
scene.render.resolution_x, scene.render.resolution_y = 1120, 860
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.image_settings.quality = 93
scene.render.filepath = str(Path(__file__).resolve().parents[2] / 'Server/public/assets/promotion/waterway.webp')
bpy.ops.render.render(write_still=True)
