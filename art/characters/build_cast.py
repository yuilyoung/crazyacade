"""Rebuild the four original, keyframed arena dolls in Blender 4.3+."""
import math
from pathlib import Path

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
CAST = ("momo", "nori", "bibi", "toto")
SPACING = 4.35
RAD = math.radians

# The studio uses display-referred sRGB swatches. Blender stores linear RGB.
def channel(value):
    x = int(value, 16) / 255
    return x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4


def material(name, hex_color):
    mat = bpy.data.materials.new(name)
    color = [channel(hex_color[i:i + 2]) for i in (0, 2, 4)] + [1]
    mat.diffuse_color = color
    mat.roughness = .57
    return mat


def pivot(name, parent, xyz):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.empty_display_type = "PLAIN_AXES"
    obj.empty_display_size = .16
    obj.parent = parent
    obj.location = xyz
    return obj


def finish(obj, name, parent, xyz, mat):
    obj.name = name
    obj.parent = parent
    obj.location = xyz
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj


def oval(name, parent, xyz, radii, mat, tilt=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=18)
    obj = finish(bpy.context.object, name, parent, xyz, mat)
    obj.scale = radii
    obj.rotation_euler.y = RAD(tilt)
    return obj


def block(name, parent, xyz, size, bevel, mat):
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj = bpy.context.object
    obj.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    finish(obj, name, parent, xyz, mat)
    edge = obj.modifiers.new("Soft cast edges", "BEVEL")
    edge.width = bevel
    edge.segments = 5
    obj.modifiers.new("Panel normals", "WEIGHTED_NORMAL")
    return obj


def tube(name, parent, points, radius, mat):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 12
    curve.bevel_depth = radius
    curve.bevel_resolution = 3
    curve.use_fill_caps = True
    spline = curve.splines.new("BEZIER")
    spline.bezier_points.add(len(points) - 1)
    for point, pos in zip(spline.bezier_points, points):
        point.co = pos
        point.handle_left_type = point.handle_right_type = "AUTO"
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    curve.materials.append(mat)
    return obj


def star(name, parent, xyz, radius, mat):
    # Slightly raised metal badge with bevelled tips.
    points = []
    for depth in (.012, -.026):
        for i in range(10):
            angle = i * math.pi / 5 + math.pi / 2
            r = radius * (.48 if i % 2 else 1)
            points.append((math.cos(angle) * r, depth, math.sin(angle) * r))
    faces = [tuple(reversed(range(10))), tuple(range(10, 20))]
    faces += [(i, (i + 1) % 10, (i + 1) % 10 + 10, i + 10) for i in range(10)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    finish(obj, name, parent, xyz, mat)
    return obj


def make_character(index, name, colors):
    collection = bpy.data.collections.new(name.capitalize())
    bpy.context.scene.collection.children.link(collection)
    bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection.children[collection.name]
    main, light, dark = [material(name + " " + slot, color) for slot, color in zip(("glaze", "trim", "shoes"), colors)]
    root = pivot(name + " / turntable", None, ((index - 1.5) * SPACING, 0, 0))
    # The tallest ears need a transparent gutter even at full stride in profile.
    root.scale = (1.12, 1.12, .94 if name == "bibi" else 1)
    body = pivot("Chest", root, (0, 0, .59))
    crown = pivot("Head", body, (0, 0, 1.55))
    normal = pivot("Bright expression", crown, (0, 0, 0))
    squeeze = pivot("Flinch expression", crown, (0, 0, 0))
    worry = pivot("Bubble expression", crown, (0, 0, 0))
    oval("Jacket", body, (0, .03, .52), (.64, .44, .66), main)
    oval("Belt", body, (0, 0, .33), (.63, .43, .16), dark)
    block("Belt buckle", body, (0, -.437, .34), (.23, .09, .18), .045, brass)
    oval("Scarf fold", body, (0, -.015, .99), (.69, .51, .19), scarf)
    oval("Scarf knot", body, (-.2, -.45, .93), (.18, .14, .15), honey)
    oval("Scarf end", body, (-.28, -.445, .76), (.12, .08, .24), scarf, 18)
    star("Club badge", body, (.29, -.404, .64), .12, honey)
    block("Canvas pack", body, (0, .405, .65), (.74, .45, .85), .15, dark)
    block("Pack flap", body, (0, .655, .8), (.69, .12, .31), .07, light)
    block("Pack clasp", body, (0, .72, .65), (.14, .06, .2), .025, brass)
    for sign in (-1, 1):
        tube("Jacket piping", body, [(sign * .4, -.34, .73), (sign * .46, -.32, .51), (sign * .46, -.28, .42)], .018, light)

    feet, arms = [], []
    for sign in (-1, 1):
        leg = pivot("Foot " + str(sign), root, (sign * .36, .005, .65))
        feet.append(leg)
        oval("Boot cuff", leg, (0, 0, -.24), (.255, .245, .24), light)
        block("Boot", leg, (0, -.13, -.38), (.53, .76, .39), .145, dark)
        block("Rubber sole", leg, (0, -.13, -.54), (.54, .77, .13), .055, sole)
        block("Toe patch", leg, (0, -.467, -.355), (.24, .09, .075), .032, light)
        arm = pivot("Shoulder " + str(sign), body, (sign * .58, 0, .88))
        arms.append(arm)
        oval("Sleeve", arm, (sign * .09, 0, -.19), (.2, .24, .27), dark, sign * 12)
        oval("Cuff", arm, (sign * .15, -.05, -.32), (.205, .24, .12), light, sign * 12)
        oval("Mitten", arm, (sign * .18, -.085, -.47), (.23, .245, .24), main, sign * 15)

    w = 1.03 if name == "nori" else .94
    if name == "toto":
        block("Rounded pilot helmet", crown, (0, 0, .17), (1.93, 1.47, 1.54), .35, main)
        block("Helmet ridge", crown, (0, 0, .82), (1.91, 1.46, .32), .14, light)
        block("Center plate", crown, (0, -.723, .82), (.48, .12, .22), .06, dark)
        for s in (-1, 1):
            oval("Ear cup", crown, (s * .915, -.005, .17), (.19, .37, .41), dark)
            oval("Ear cup inset", crown, (s * 1.045, -.005, .17), (.095, .24, .26), brass)
            oval("Helmet stud", crown, (s * .67, -.712, .81), (.07, .05, .07), brass)
    else:
        oval("Hood", crown, (0, 0, .18), (w, .74, .86 if name != "nori" else .74), main)
        if name == "momo":
            # Two overlapping lobes grow from a single bright water crest.
            oval("Crest base", crown, (0, .045, 1.03), (.34, .34, .39), main, -18)
            oval("Crest tip", crown, (.11, .07, 1.24), (.19, .22, .3), light, 25)
            tube("Crown seam", crown, [(0, .71, .25), (0, .62, .65), (0, .37, .95)], .022, dark)
        elif name == "nori":
            oval("Scout cap crown", crown, (0, .03, .83), (.77, .62, .45), light)
            oval("Hat band", crown, (0, .015, .73), (.83, .68, .15), dark)
            oval("Leaf brim", crown, (0, -.06, .69), (1.22, .96, .145), main, -4)
            oval("Sprout", crown, (.32, .03, 1.24), (.125, .09, .275), main, 48)
            oval("Sprout", crown, (.05, .06, 1.22), (.095, .08, .17), light, -36)
        else:
            for s in (-1, 1):
                oval("Rabbit ear", crown, (s * .42, .05, 1.09), (.228, .22, .63), main, s * 12)
                oval("Ear lining", crown, (s * .43, -.13, 1.14), (.115, .09, .44), blush, s * 12)
            oval("Pom tail", body, (0, .71, .47), (.27, .21, .24), milk)
    y = -.679 if name == "toto" else -.647
    oval("Face rim", crown, (0, y + .045, .12), (.844, .227, .61), dark)
    oval("Enamel face", crown, (0, y, .12), (.791, .219, .563), milk)
    for s in (-1, 1):
        oval("Cheek", crown, (s * .494, y - .168, .053), (.116, .052, .063), blush, s * 6)
        oval("Eye", normal, (s * .308, y - .204, .226), (.082, .068, .123), ink)
        oval("Catchlight", normal, (s * .308 - .018, y - .263, .266), (.026, .018, .032), white)
        tube("Closed eye", squeeze, [(s * .411, y - .18, .248), (s * .314, y - .23, .19), (s * .218, y - .235, .244)], .039, ink)
        oval("Wide eye", worry, (s * .308, y - .204, .191), (.074, .057, .106), ink)
        tube("Brow", worry, [(s * .231, y - .19, .392), (s * .36, y - .166, .343)], .031, ink)
    tube("Smile", normal, [(-.13, y - .205, .026), (0, y - .217, -.041), (.13, y - .205, .026)], .03, ink)
    for expr in (worry, squeeze):
        oval("Surprised mouth", expr, (0, y - .216, -.043), (.085, .034, .087), ink)

    root.rotation_euler.z = RAD(8)
    animate(body, crown, feet, arms, (normal, worry, squeeze))
    return root


def animate(body, head, feet, arms, expressions):
    # Keyed, editable local pivots. Feet never change the world-space actor root.
    for idx, (label, phase) in enumerate(POSES):
        walking = label == "Walk"
        wave = math.sin(phase) if walking else 0
        trapped = label.startswith("Bubble")
        wobble = 1 if label == "Bubble A" else -1
        flinch = label == "Impact"
        cheering = label == "Rescue"
        body.location.z = .59 + (.065 * abs(wave) if walking else .06 if cheering else -.04 if trapped else 0)
        body.rotation_euler = (RAD(-7 if flinch else 0), RAD(wave * 3 + (wobble * 4 if trapped else 0)), RAD(wave * 3))
        head.rotation_euler = (RAD(-9 if flinch else 0), RAD(-wave * 2 + (4 if cheering else 0)), RAD(-wave * 2))
        for i, sign in enumerate((-1, 1)):
            swing = sign * wave
            leg, arm = feet[i], arms[i]
            leg.location.z = .65 + max(0, swing) * .16 + (.12 + sign * wobble * .07 if trapped else 0)
            leg.rotation_euler = (RAD(swing * 29 + (14 if trapped else 0)), RAD(sign * (14 if trapped else 0)), 0)
            arm.rotation_euler = (RAD(-swing * 38 - (23 if trapped or flinch else 0)), RAD(-sign * (114 + sign * wobble * 12 if trapped else 138 if cheering else 58 if flinch else 9)), 0)
            for obj in (leg, arm):
                obj.keyframe_insert(data_path="rotation_euler", frame=idx + 1, group="Pose")
            leg.keyframe_insert(data_path="location", frame=idx + 1, group="Pose")
        body.keyframe_insert(data_path="location", frame=idx + 1, group="Pose")
        for obj in (body, head):
            obj.keyframe_insert(data_path="rotation_euler", frame=idx + 1, group="Pose")
        for n, expr in enumerate(expressions):
            expr.scale = (1, 1, 1) if n == (2 if flinch else 1 if trapped else 0) else (0, 0, 0)
            expr.keyframe_insert(data_path="scale", frame=idx + 1, group="Pose")
    for expr in expressions:
        for curve in expr.animation_data.action.fcurves:
            for key in curve.keyframe_points:
                key.interpolation = "CONSTANT"


def render_setup(scene):
    scene.render.engine = "BLENDER_WORKBENCH"
    shading = scene.display.shading
    shading.light = "STUDIO"
    shading.studio_light = "paint.sl"
    shading.color_type = "MATERIAL"
    shading.show_cavity = True
    shading.cavity_type = "WORLD"
    shading.cavity_valley_factor = .65
    shading.cavity_ridge_factor = .36
    shading.show_shadows = False
    scene.display.render_aa = "16"
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    bpy.ops.object.camera_add(location=(0, -14, 5.45))
    cam = bpy.context.object
    target = Vector((0, 0, 1.83))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = SPACING * 4
    scene.camera = cam
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = 384 * 4
    scene.render.resolution_y = 384


POSES = [("Idle", 0)] + [("Walk", i * math.pi / 4) for i in range(8)] + [
    ("Bubble A", 0), ("Bubble B", 0), ("Impact", 0), ("Rescue", 0)]
bpy.ops.wm.read_factory_settings(use_empty=True)
ink = material("Ink", "183444")
milk = material("Porcelain", "fff0ce")
white = material("Catchlight", "fffef4")
blush = material("Cheeks", "ef937e")
brass = material("Brass", "ecad43")
honey = material("Honey", "ffdb72")
scarf = material("Marigold scarf", "f6ac3d")
sole = material("Tread", "253e4c")
swatches = [("64c6cd", "b1f0e3", "316c84"), ("82b86e", "c8e998", "416b57"),
            ("d287ac", "f9c5d6", "7c5883"), ("e89555", "ffd290", "7f5146")]
characters = [make_character(i, name, colors) for i, (name, colors) in enumerate(zip(CAST, swatches))]
scene = bpy.context.scene
bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection
render_setup(scene)
scene.frame_start, scene.frame_end = 1, len(POSES)
scene.render.fps = 10
for index, (label, _) in enumerate(POSES):
    if index < 2 or label != "Walk":
        scene.timeline_markers.new(label, frame=index + 1)
scene.frame_set(1)
for area in bpy.context.screen.areas:
    if area.type == "VIEW_3D":
        area.spaces.active.region_3d.view_perspective = "CAMERA"
        area.spaces.active.shading.color_type = "MATERIAL"
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(HERE / "arena-cast.blend"), compress=True)
