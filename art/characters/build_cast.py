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


def flower(name, parent, xyz, size, petals, heart):
    rosette = pivot(name, parent, xyz)
    for i in range(5):
        angle = i * math.tau / 5
        oval("Petal", rosette, (size * .57 * math.sin(angle), 0, size * .57 * math.cos(angle)),
             (size * .43, size * .25, size * .58), petals, math.degrees(angle))
    oval("Pollen", rosette, (0, -size * .22, 0), (size * .35, size * .2, size * .35), heart)
    return rosette


def soft_cheek(name, head, x, y, z, size):
    oval(name, head, (x, y, z), (size, .042, size * .43), blush, -8 if x < 0 else 8)
    for delta in (-.037, .039):
        oval("Rosy stitch", head, (x + delta, y - .037, z), (.011, .012, .035), rose, 22)


def make_face(head, name, eye_x, eye_y, eye_z, eye_size, muzzle_y, mouth_z, iris):
    bright = pivot("Bright expression", head, (0, 0, 0))
    worried = pivot("Bubble expression", head, (0, 0, 0))
    flinch = pivot("Pressed expression", head, (0, 0, 0))
    blink = pivot("Blink", head, (0, 0, 0))
    for side in (-1, 1):
        x = eye_x * side
        for holder in (bright, worried):
            startled = holder == worried
            height = eye_size * (1.15 if startled else 1)
            oval("Eye rim", holder, (x, eye_y, eye_z), (eye_size * .76, .095, height), ink, side * -5)
            oval("Iris", holder, (x, eye_y - .066, eye_z - .011), (eye_size * .59, .051, height * .82), iris)
            oval("Pupil", holder, (x + .008, eye_y - .102, eye_z + eye_size * .16),
                 (eye_size * .44, .038, height * .61), ink)
            oval("Round glint", holder, (x - eye_size * .22, eye_y - .136, eye_z + height * .47),
                 (eye_size * .24, .018, eye_size * .24), white)
            oval("Pin glint", holder, (x + eye_size * .28, eye_y - .107, eye_z - height * .36),
                 (eye_size * .10, .014, eye_size * .10), milk)
        for holder, arc in ((blink, .033), (flinch, .080)):
            tube("Closed eyelid", holder, [(x - .13, eye_y - .018, eye_z - .02),
                                            (x, eye_y - .068, eye_z + arc),
                                            (x + .13, eye_y - .018, eye_z - .02)], .032, ink)
        tube("Worried brow", worried, [(x - side * .085, eye_y + .018, eye_z + eye_size + .08),
                                       (x + side * .073, eye_y + .035, eye_z + eye_size + .032)], .024, ink)
    # The bear's little double muzzle and the frog's spanning smile have
    # different contours even in the small in-game cell.
    for holder in (bright, blink):
        if name == "toto":
            for side in (-1, 1):
                tube("Bear smile", holder, [(0, muzzle_y, mouth_z + .05),
                                             (.065 * side, muzzle_y - .012, mouth_z - .005),
                                             (.13 * side, muzzle_y + .006, mouth_z + .036)], .019, ink)
        elif name == "nori":
            tube("Pond smile", holder, [(-.29, muzzle_y + .05, mouth_z + .055),
                                        (-.12, muzzle_y + .006, mouth_z + .007),
                                        (0, muzzle_y, mouth_z),
                                        (.19, muzzle_y + .018, mouth_z + .023),
                                        (.31, muzzle_y + .056, mouth_z + .074)], .024, ink)
        else:
            oval("Laugh", holder, (0, muzzle_y, mouth_z), (.113, .035, .093), jam)
            oval("Tongue", holder, (.014, muzzle_y - .032, mouth_z - .032), (.065, .009, .035), rose)
    for holder in (worried, flinch):
        oval("Gasp", holder, (0, muzzle_y - .006, mouth_z), (.068, .031, .09), jam)
    return (bright, worried, flinch, blink)


def scout_gear(body, name, coat, trim):
    # Shape and fastenings change with each character's work.
    if name == "momo":
        for side in (-1, 1):
            flap = block("Sailor collar", body, (side * .24, -.39, .77), (.51, .12, .31), .10, milk)
            flap.rotation_euler.y = side * RAD(-17)
        oval("Kerchief knot", body, (0, -.50, .65), (.12, .10, .12), coral)
        oval("Kerchief tip", body, (.06, -.44, .51), (.084, .06, .18), coral, -20)
        oval("Dorsal fin", body, (0, .38, .65), (.12, .25, .35), trim)
    elif name == "nori":
        oval("Apron", body, (0, -.3, .51), (.44, .18, .43), milk)
        block("Pouch", body, (0, -.46, .41), (.46, .1, .26), .1, trim)
        flower("Daisy clasp", body, (.29, -.43, .68), .135, white, honey)
        oval("Field basket", body, (0, .39, .54), (.42, .31, .43), caramel)
        tube("Basket hoop", body, [(-.34, .44, .63), (0, .44, 1.02), (.34, .44, .63)], .06, caramel)
    elif name == "bibi":
        oval("Flared berry skirt", body, (0, 0, .37), (.67, .45, .28), coat)
        oval("Cream scallop bib", body, (0, -.35, .74), (.39, .17, .22), white)
        for x, z in ((-.28, .41), (.26, .44), (.06, .34)):
            oval("Apron seed", body, (x, -.424, z), (.022, .024, .047), milk, 15)
        oval("Cotton tail", body, (0, .46, .48), (.26, .24, .24), white)
    else:
        tube("Mail strap", body, [(-.41, -.19, .92), (-.24, -.42, .74),
                                   (.19, -.45, .45), (.48, -.21, .29)], .066, caramel)
        block("Mailbag", body, (.44, .08, .35), (.39, .46, .43), .095, trim)
        block("Front envelope", body, (.44, -.16, .37), (.33, .052, .23), .029, milk)
        tube("Envelope fold", body, [(.297, -.201, .439), (.44, -.204, .365), (.58, -.201, .439)], .014, caramel)
        block("Postal knapsack", body, (0, .39, .54), (.70, .39, .57), .12, trim)
        block("Flap", body, (0, .597, .64), (.66, .09, .24), .05, milk)


def make_character(index, name, colors):
    collection = bpy.data.collections.new(name.capitalize())
    bpy.context.scene.collection.children.link(collection)
    bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection.children[collection.name]
    skin, light, coat, trim, iris = [material(name + " " + slot, color) for slot, color in
        zip(("velvet", "cream", "uniform", "trim", "iris"), colors)]
    root = pivot(name + " / turntable", None, ((index - 1.5) * SPACING, 0, 0))
    root.scale = (1.05, 1.05, 1.03)
    body = pivot("Chest", root, (0, 0, .51))
    head = pivot("Head", body, (0, 0, 1.29))
    feet, arms, accents = [], [], []
    oval("Stuffed body", body, (0, .01, .55), (.59, .43, .59), coat)
    scout_gear(body, name, coat, trim)
    for side in (-1, 1):
        ankle = pivot("Ankle " + str(side), root, (side * .31, 0, .53))
        feet.append(ankle)
        oval("Plush heel", ankle, (0, .025, -.13), (.25, .27, .23), light)
        oval("Round-toed shoe", ankle, (0, -.115, -.284), (.29, .36, .22), trim)
        oval("Toe cap", ankle, (0, -.365, -.262), (.179, .102, .098), light)
        arm = pivot("Shoulder " + str(side), body, (side * .54, 0, .79))
        arms.append(arm)
        oval("Puffed sleeve", arm, (side * .051, 0, -.116), (.201, .228, .232), coat, side * 12)
        oval("Paw", arm, (side * .121, -.045, -.337), (.208, .221, .227), skin, side * 8)
        oval("Paw pad", arm, (side * .145, -.218, -.362), (.101, .04, .086), light)

    if name == "momo":
        oval("Axolotl head", head, (0, 0, .41), (1.04, .75, .81), skin)
        oval("Soft aqua muzzle", head, (0, -.50, .25), (.77, .29, .44), light)
        for side in (-1, 1):
            fan = pivot("Feathery gills " + str(side), head, (side * .78, .03, .40))
            accents.append((fan, side, 1.0))
            for dx, dz, angle, length in ((.30, .42, 39, .45), (.47, .12, 76, .46), (.36, -.17, 111, .35)):
                oval("Rose gill", fan, (side * dx, 0, dz), (.146, .16, length), coral, side * angle)
                oval("Gill feather", fan, (side * dx, -.137, dz), (.059, .051, length * .72), blush, side * angle)
        oval("Crown droplet", head, (.18, .035, 1.21), (.17, .19, .265), skin, 29)
        oval("Water tuft", head, (-.065, .045, 1.17), (.12, .155, .191), light, -30)
        for side in (-1, 1):
            soft_cheek("Cheek", head, side * .64, -.601, .287, .166)
        expr = make_face(head, name, .398, -.692, .51, .201, -.795, .215, iris)
    elif name == "nori":
        oval("Frog head", head, (0, 0, .34), (1.06, .72, .68), skin)
        oval("Soft lower jaw", head, (0, -.425, .19), (.89, .29, .43), light)
        for side in (-1, 1):
            oval("Raised eye", head, (side * .52, -.17, .82), (.427, .43, .43), skin)
            oval("Ivory eye socket", head, (side * .51, -.45, .81), (.31, .22, .31), milk)
            soft_cheek("Cheek", head, side * .66, -.576, .36, .165)
            for d in (.0, .11):
                oval("Freckle", head, (side * (.68+d), -.551, .56+d * .24), (.039, .026, .027), trim)
        leaf = pivot("Lily leaf", head, (.03, .12, .98))
        leaf.rotation_euler.y = RAD(-18)
        oval("Folded leaf", leaf, (0, 0, .11), (.50, .40, .12), trim)
        oval("Leaf crown", leaf, (-.08, 0, .18), (.35, .30, .14), coat)
        flower("Pond daisy", leaf, (-.22, -.22, .22), .20, white, honey)
        expr = make_face(head, name, .516, -.653, .816, .188, -.716, .251, iris)
    elif name == "bibi":
        oval("Rabbit head", head, (0, 0, .32), (.97, .73, .75), skin)
        # A tall ear and a broad folded ear make the lop identifiable in silhouette.
        for side, z, angle, length in ((-1, 1.25, -9, .54), (1, .94, 59, .56)):
            ear = pivot("Lop ear " + str(side), head, (side * .48, .027, z-.30))
            accents.append((ear, side, 1.3))
            part = oval("Velvet ear", ear, (side * (.22 if side > 0 else 0), 0, .29), (.234, .194, length), skin, angle)
            oval("Lining", ear, (part.location.x, -.152, .29), (.121, .068, length * .72), blush, angle)
        for side in (-1, 1):
            soft_cheek("Cheek", head, side * .59, -.585, .226, .159)
        berry = pivot("Strawberry barrette", head, (.55, -.52, .88))
        oval("Strawberry", berry, (0, 0, 0), (.192, .128, .231), coral, -12)
        for x, z in ((-.071, .032), (.058, .042), (0, -.073)):
            oval("Golden pip", berry, (x, -.122, z), (.015, .012, .03), honey, 9)
        for side in (-1, 1):
            oval("Berry leaves", berry, (side * .073, -.016, .19), (.057, .063, .098), leaf_green, side * 49)
        oval("Rose nose", head, (0, -.73, .342), (.067, .053, .047), rose)
        expr = make_face(head, name, .37, -.696, .422, .218, -.731, .207, iris)
    else:
        oval("Teddy head", head, (0, 0, .37), (1.01, .75, .78), skin)
        for side in (-1, 1):
            oval("Round bear ear", head, (side * .754, .035, .96), (.335, .236, .347), skin)
            oval("Ear lining", head, (side * .754, -.149, .975), (.212, .09, .219), light)
            soft_cheek("Cheek", head, side * .636, -.569, .274, .161)
            oval("Velvet muzzle", head, (side * .119, -.673, .25), (.215, .153, .163), light)
        oval("Cocoa nose", head, (0, -.811, .359), (.123, .078, .087), ink)
        oval("Nose glint", head, (-.03, -.871, .381), (.031, .013, .018), milk)
        cap = pivot("Post cap", head, (-.19, .0, 1.08))
        cap.rotation_euler.y = RAD(-15)
        oval("Cap brim", cap, (0, -.18, .015), (.61, .51, .10), trim)
        oval("Velvet cap", cap, (0, .018, .109), (.50, .42, .205), coat)
        star("Messenger badge", cap, (0, -.369, .15), .085, honey)
        expr = make_face(head, name, .385, -.687, .483, .177, -.819, .259, iris)
    root.rotation_euler.z = RAD(8)
    animate(body, head, feet, arms, accents, expr)
    return root


def animate(body, head, feet, arms, accents, expressions):
    for idx, (label, phase) in enumerate(POSES):
        frame = idx + 1
        walking = label == "Walk"
        wave = math.sin(phase) if walking else 0
        captured = label.startswith("Bubble")
        tilt = 1 if label == "Bubble A" else -1
        flinch = label == "Impact"
        celebrating = label == "Rescue"
        lift = .064 * wave**2
        arm_lift, ear_tilt, head_pitch, face = 7, 0, 0, 0
        if captured:
            lift, arm_lift, ear_tilt, face = -.036, 105, tilt * 5, 1
        elif flinch:
            arm_lift, ear_tilt, head_pitch, face = 52, 11, -11, 2
        elif celebrating:
            lift, arm_lift, ear_tilt, head_pitch = .075, 126, -9, -4
        elif label == "Blink":
            face = 3
        body.location.z = .51 + lift
        body.rotation_euler = (RAD(-7 if flinch else 2), RAD(wave * 4 + (tilt * 4 if captured else 0)), RAD(wave * 5))
        head.rotation_euler = (RAD(head_pitch),
                               RAD(-wave * 2.6 + (7 if celebrating else 0)), RAD(-wave * 2.7))
        for i, side in enumerate((-1, 1)):
            swing = side * wave
            foot, arm = feet[i], arms[i]
            foot.location.z = .53 + max(0, swing) * .15 + (.12 + side * tilt * .055 if captured else 0)
            foot.rotation_euler = (RAD(swing * 31 + (14 if captured else 0)), RAD(side * (15 if captured else 0)), 0)
            arm.rotation_euler = (RAD(-swing * 35 - (29 if captured or flinch else 0)),
                                  RAD(-side * (arm_lift + (side * tilt * 17 if captured else 0))), 0)
            for obj in (foot, arm):
                obj.keyframe_insert(data_path="rotation_euler", frame=frame, group="Gait")
            foot.keyframe_insert(data_path="location", frame=frame, group="Gait")
        delayed = math.sin(phase - .55) if walking else 0
        for obj, side, amplitude in accents:
            obj.rotation_euler.y = RAD(amplitude * (delayed * 5 + side * ear_tilt))
            obj.keyframe_insert(data_path="rotation_euler", frame=frame, group="Secondary motion")
        body.keyframe_insert(data_path="location", frame=frame, group="Gait")
        for obj in (body, head):
            obj.keyframe_insert(data_path="rotation_euler", frame=frame, group="Gait")
        for n, expr in enumerate(expressions):
            expr.scale = (1, 1, 1) if n == face else (0, 0, 0)
            expr.keyframe_insert(data_path="scale", frame=frame, group="Face")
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


POSES = [("Idle", 0)] + [("Walk", i * math.pi / 8) for i in range(16)] + [
    ("Bubble A", 0), ("Bubble B", 0), ("Impact", 0), ("Rescue", 0), ("Blink", 0)]
bpy.ops.wm.read_factory_settings(use_empty=True)
ink = material("Black cherry", "382634")
milk = material("Vanilla", "fff0d1")
white = material("Pearl glint", "fffff6")
blush = material("Peach velvet", "ffacaa")
rose = material("Rose", "ee798e")
coral = material("Guava", "ff8894")
jam = material("Berry jam", "873c54")
honey = material("Golden pollen", "ffce54")
caramel = material("Saddle leather", "bd7950")
leaf_green = material("Berry leaf", "689e66")
swatches = [("72dccf", "c5f5de", "40789b", "67b6c1", "4eada3"),
            ("a7d574", "f2efbe", "9ab886", "659562", "b18b4c"),
            ("fff1e0", "ffe4d5", "e97785", "a94f70", "ba7692"),
            ("efb56e", "ffdf9d", "738fa7", "46787e", "b17c55")]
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
