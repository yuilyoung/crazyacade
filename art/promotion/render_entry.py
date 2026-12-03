"""Bake the title's harbor playset from the four editable character models.

blender -b art/characters/arena-cast.blend -P art/promotion/render_entry.py
"""
import math
from pathlib import Path

import bpy
from mathutils import Vector

scene = bpy.context.scene
scene.frame_set(scene.timeline_markers["Portrait"].frame)


def material(name, hex_rgb):
    channels = [int(hex_rgb[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = [v / 12.92 if v < .04045 else ((v + .055) / 1.055) ** 2.4 for v in channels] + [1]
    return mat


navy = material("Ocean blue", "295474")
mint = material("Seafoam edge", "6addd5")
water = material("Lagoon", "40b8c4")
foam = material("Pearl", "fff5df")
coral = material("Vermilion", "fc785c")
gold = material("Marigold", "ffc253")
stone = material("Shell limestone", "f4d8a0")
pier = material("Honey cedar", "e5aa6a")
blue = material("Balloon blue", "468fd5")
wave = material("Wave glint", "b5f4eb")


def block(name, xyz, dims, bevel, mat):
    bpy.ops.mesh.primitive_cube_add(size=1, location=xyz)
    obj = bpy.context.object
    obj.name, obj.dimensions = name, dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    edge = obj.modifiers.new("Rounded corners", "BEVEL")
    edge.width, edge.segments = bevel, 5
    obj.modifiers.new("Face normals", "WEIGHTED_NORMAL")
    obj.data.materials.append(mat)
    return obj


def sphere(name, xyz, radii, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=16, location=xyz)
    obj = bpy.context.object
    obj.name, obj.scale = name, radii
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj


def tube(name, pts, radius, mat):
    line = bpy.data.curves.new(name, "CURVE")
    line.dimensions, line.resolution_u, line.bevel_depth, line.bevel_resolution = "3D", 8, radius, 3
    spline = line.splines.new("BEZIER")
    spline.bezier_points.add(len(pts) - 1)
    for point, xyz in zip(spline.bezier_points, pts):
        point.co = xyz
        point.handle_left_type = point.handle_right_type = "AUTO"
    obj = bpy.data.objects.new(name, line)
    scene.collection.objects.link(obj)
    obj.data.materials.append(mat)


def cone(name, xy, z, r1, r2, height, mat):
    bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=r1, radius2=r2,
                                    depth=height, location=(*xy, z))
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(mat)
    edge = obj.modifiers.new("Soft enamel edges", "BEVEL")
    edge.width, edge.segments = .024, 3
    obj.modifiers.new("Face normals", "WEIGHTED_NORMAL")
    return obj


def pennant(x, y, z, mat):
    mesh = bpy.data.meshes.new("Folded signal flag")
    mesh.from_pydata([(x-.25, y, z), (x, y-.04, z), (x+.25, y, z+.015),
                      (x+.10, y-.10, z-.37)], [], [(0, 1, 3), (1, 2, 3)])
    flag = bpy.data.objects.new("Signal pennant", mesh)
    scene.collection.objects.link(flag)
    flag.data.materials.append(mat)


# The cutaway edge and wood quay keep the water legible on a transparent page.
block("Harbor basin", (0, 0, -.28), (8.4, 4.7, .76), .30, navy)
block("Seafoam lip", (0, 0, -.04), (8.43, 4.73, .23), .15, mint)
block("Water", (0, 0, .09), (8.26, 4.55, .20), .13, water)
for x in (-2.65, 2.65):
    block("Stone quay", (x, 0, .19), (2.94, 4.40, .38), .14, stone)
    for y in (-1.65, -.55, .55, 1.65):
        for dx in (-.69, .69):
            block("Quay tile", (x + dx, y, .39), (1.35, 1.05, .17), .08, foam)
for y in (-1.10, 1.30):
    block("Dock beam", (0, y, .24), (2.50, .89, .19), .08, navy)
    for i in range(6):
        block("Pier board", ((i-2.5)*.415, y, .38), (.40, .96, .16), .06, pier)
for x, y in ((-.72, -.27), (.46, .38), (-.40, -1.89), (.54, -2.00)):
    tube("Ripple", [(x-.19,y,.202), (x-.04,y-.06,.202), (x+.16,y-.04,.202)], .020, wave)

# A harbor light and a mast carry a gently sagging string of maritime pennants.
lx, ly = -3.75, 1.79
cone("Tower footing", (lx, ly), .58, .41, .41, .33, navy)
for i in range(5):
    cone("Light tower band", (lx, ly), .91 + i*.37, .35-i*.019, .331-i*.019,
         .38, foam if i % 2 == 0 else coral)
cone("Lamp platform", (lx, ly), 2.60, .38, .38, .12, navy)
cone("Beacon", (lx, ly), 2.85, .22, .22, .43, gold)
cone("Beacon roof", (lx, ly), 3.14, .39, .07, .23, coral)
sphere("Finial", (lx, ly, 3.32), (.09, .09, .13), gold)
rx, ry = 3.52, 1.84
tube("Mast", [(rx,ry,.46), (rx,ry,2.91)], .058, pier)
sphere("Mast cap", (rx,ry,2.95), (.105,)*3, gold)
tube("Flag halyard", [(lx,ly,2.56), (-1.6,1.85,2.19), (.75,1.9,2.22), (rx,ry,2.83)], .025, navy)
for x, z, mat in [(-2.95,2.39,gold), (-2.10,2.25,coral), (-1.24,2.17,blue),
                  (-.38,2.16,foam), (.48,2.20,gold), (1.35,2.32,coral), (2.21,2.49,blue), (3.00,2.69,foam)]:
    pennant(x, 1.85, z, mat)

for name, xyz, size, angle in (
    ("momo", (-1.45,-1.05,.48), .79, 17),
    ("bibi", (1.41,-1.13,.48), .81, -3),
    ("nori", (-2.97,1.13,.48), .63, 22),
    ("toto", (2.65,1.19,.48), .66, 9),
):
    actor = bpy.data.objects[name + " / turntable"]
    actor.location, actor.scale = xyz, (size,) * 3
    actor.rotation_euler.z = math.radians(angle)


def balloon(x, y, z, size):
    sphere("Water balloon", (x,y,z), (size,size,size*1.06), blue)
    cone("Balloon knot", (x,y), z+size*1.08, .11*size, .23*size, .21*size, blue)
    sphere("Glint", (x-.22*size,y-.84*size,z+.51*size), (.23*size,.09*size,.15*size), foam)
    sphere("Small glint", (x+.10*size,y-.93*size,z+.43*size), (.075*size,.035*size,.05*size), wave)

balloon(.13,-1.38,.85,.39)
balloon(-3.20,-1.68,.73,.26)
for x,y,z,s in [(-.56,-1.14,1.20,.11),(-.42,-1.20,1.50,.068),(.79,-1.04,1.29,.09)]:
    sphere("Spray", (x,y,z), (s,s,s*1.3), wave)

# The relay objective floats over the far bridge, framed by the two crews.
def relay_star(x, y, z, radius):
    front, back = [], []
    for i in range(10):
        a = math.pi / 2 + math.tau * i / 10
        r = radius if i % 2 == 0 else radius * .53
        front.append((x + math.cos(a) * r, y - .09, z + math.sin(a) * r))
        back.append((x + math.cos(a) * r, y + .09, z + math.sin(a) * r))
    faces = [tuple(range(10)), tuple(reversed(range(10, 20)))]
    faces.extend((i, (i + 1) % 10, 10 + (i + 1) % 10, 10 + i) for i in range(10))
    mesh = bpy.data.meshes.new("Relay star")
    mesh.from_pydata(front + back, [], faces)
    obj = bpy.data.objects.new("Relay star", mesh)
    scene.collection.objects.link(obj)
    obj.data.materials.append(gold)
    bevel = obj.modifiers.new("Soft star points", "BEVEL")
    bevel.width, bevel.segments = .052, 4
    obj.modifiers.new("Face normals", "WEIGHTED_NORMAL")


relay_star(-.05, .88, 1.63, .48)
for x,y,z,s in ((-.52,.80,1.87,.083), (.44,.91,1.60,.064), (.60,.98,1.88,.109)):
    sphere("Foam pearl", (x,y,z), (s,s,s), mint)

# A striped life buoy hangs on the near wall of the board.
for x in [-3.33,-1.74,1.74,3.33]:
    block("Dock fender", (x,-2.33,-.26), (.16,.17,.40), .07, pier)
for x in (-.65,.65):
    sphere("Brass bolt", (x,-2.36,-.29), (.053,.028,.056), gold)
bpy.ops.mesh.primitive_torus_add(location=(0,-2.37,-.27), rotation=(math.pi/2,0,0),
                                 major_radius=.26, minor_radius=.084)
buoy=bpy.context.object
buoy.name="Striped life buoy"
buoy.data.materials.append(foam)
buoy.data.materials.append(coral)
for face in buoy.data.polygons:
    a=math.atan2(face.center.y,face.center.x)
    face.material_index=int(math.cos(4*a)>.25)
    face.use_smooth=True

cam=scene.camera
cam.location=(3.0,-14,8.7)
cam.rotation_euler=(Vector((0,0,1.14))-cam.location).to_track_quat('-Z','Y').to_euler()
cam.data.ortho_scale=9.50
scene.render.resolution_x,scene.render.resolution_y=1120,800
scene.render.resolution_percentage=100
scene.render.engine='BLENDER_WORKBENCH'
shading=scene.display.shading
shading.show_shadows=True
shading.shadow_intensity=.19
shading.cavity_valley_factor=.50
scene.render.film_transparent=True
scene.render.image_settings.file_format='WEBP'
scene.render.image_settings.color_mode='RGBA'
scene.render.image_settings.quality=92
scene.render.filepath=str(Path(__file__).resolve().parents[2]/'Server/public/assets/promotion/arena-entry.webp')
bpy.ops.render.render(write_still=True)
