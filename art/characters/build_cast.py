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
    mat.roughness = .91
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


def plush_head(name, head, center, radii, mat):
    # Widen the lower half and crown separately. The pear-shaped cross-section
    # reads as soft cheeks in side view without a seam between two spheres.
    obj = oval(name, head, center, radii, mat)
    for vertex in obj.data.vertices:
        z = vertex.co.z
        vertex.co.x *= 1.0 - .14 * z + .075 * (1 - z*z)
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
    patch = oval(name, head, (x, y, z), (size, .056, size * .48), blush)
    patch.rotation_euler.z = RAD(30 if x > 0 else -30)
    for dx in (-.16, .16):
        stitch = oval("Blush stroke", patch, (dx, -.94, .05), (.072, .14, .31), coral)
        stitch.rotation_euler.y = RAD(15)


def make_face(head, name, eye_x, eye_y, eye_z, eye_size, muzzle_y, mouth_z, iris):
    bright = pivot("Bright expression", head, (0, 0, 0))
    worried = pivot("Bubble expression", head, (0, 0, 0))
    flinch = pivot("Pressed expression", head, (0, 0, 0))
    blink = pivot("Blink", head, (0, 0, 0))
    delight = pivot("Rescue expression", head, (0, 0, 0))
    for side in (-1, 1):
        x = eye_x * side
        for holder in (bright, worried):
            height = eye_size * (1.08 if holder == worried else 1)
            width = eye_size * (.72 if holder == worried else .92)
            eye = pivot("Glass eye", holder, (x, eye_y, eye_z))
            eye.rotation_euler.z = RAD(side * 16)
            oval("Dark upper iris", eye, (0, 0, 0), (width, .084, height), ink)
            oval("Colored lower iris", eye, (0, -.057, -height * .19),
                 (width * .84, .042, height * .72), iris)
            oval("Pupil", eye, (0, -.088, height * .11), (width * .75, .032, height * .71), ink)
            oval("Window glint", eye, (-width * .31, -.119, height * .34),
                 (width * .31, .015, height * .28), white, 12)
            oval("Reflected light", eye, (width * .32, -.095, -height * .40),
                 (width * .17, .016, height * .13), milk)
        for holder, arc in ((blink, .048), (delight, .125)):
            tube("Closed eyelid", holder, [(x - .145, eye_y - .06, eye_z - .025),
                                            (x, eye_y - .092, eye_z + arc),
                                            (x + .145, eye_y - .06, eye_z - .025)], .036, ink)
        tube("Pinched eyelid", flinch, [(x + side * .118, eye_y - .082, eye_z + .104),
                                       (x - side * .101, eye_y - .094, eye_z),
                                       (x + side * .118, eye_y - .082, eye_z - .069)], .041, ink)
        tube("Worried brow", worried, [(x - side * .10, eye_y, eye_z + eye_size + .08),
                                       (x + side * .07, eye_y + .015, eye_z + eye_size + .025)], .027, ink)
    for holder in (bright, blink):
        if name == "toto":
            for side in (-1, 1):
                tube("Double smile", holder, [(0, muzzle_y, mouth_z + .045),
                                              (.072 * side, muzzle_y - .01, mouth_z - .021),
                                              (.145 * side, muzzle_y + .005, mouth_z + .040)], .027, ink)
        elif name == "nori":
            tube("Pond smile", holder, [(-.34, muzzle_y + .043, mouth_z + .073),
                                        (-.17, muzzle_y + .002, mouth_z + .014),
                                        (0, muzzle_y - .009, mouth_z),
                                        (.20, muzzle_y + .007, mouth_z + .025),
                                        (.34, muzzle_y + .043, mouth_z + .105)], .031, ink)
            oval("Smile dimple", holder, (.34, muzzle_y + .043, mouth_z + .105), (.043, .03, .035), ink)
        elif name == "bibi":
            oval("Baker smile", holder, (0, muzzle_y, mouth_z), (.108, .04, .086), jam)
            block("Little milk tooth", holder, (-.014, muzzle_y - .042, mouth_z + .042),
                  (.091, .026, .056), .014, white)
        else:
            tube("Waterway smile", holder, [(-.175, muzzle_y + .016, mouth_z + .062),
                                            (-.02, muzzle_y - .006, mouth_z - .007),
                                            (.102, muzzle_y, mouth_z + .019),
                                            (.172, muzzle_y + .015, mouth_z + .086)], .033, ink)
    oval("Happy laugh", delight, (0, muzzle_y, mouth_z), (.17, .043, .114), jam)
    oval("Laugh tongue", delight, (0, muzzle_y - .038, mouth_z - .039), (.097, .013, .044), rose)
    for holder in (worried, flinch):
        oval("Gasp", holder, (0, muzzle_y - .006, mouth_z), (.068, .031, .09), jam)
    return (bright, worried, flinch, blink, delight)


def scout_gear(body, name, coat, trim, accents):
    # Shape and fastenings change with each character's work.
    if name == "momo":
        for side in (-1, 1):
            flap = block("Sailor collar", body, (side * .24, -.39, .77), (.60, .18, .34), .11, milk)
            flap.rotation_euler.y = side * RAD(-17)
        oval("Kerchief knot", body, (0, -.50, .65), (.12, .10, .12), coral)
        oval("Long scarf end", body, (.095, -.47, .47), (.10, .075, .197), coral, -29)
        oval("Short scarf end", body, (-.105, -.46, .53), (.092, .074, .145), blush, 47)
        for side in (-1, 1):
            tube("Sailor piping", body, [(side * .45, -.488, .76), (side * .28, -.497, .72),
                                         (side * .155, -.515, .66)], .017, trim)
        oval("Dorsal fin", body, (0, .38, .65), (.12, .25, .35), trim)
    elif name == "nori":
        oval("Apron", body, (0, -.3, .51), (.44, .18, .43), milk)
        block("Pouch", body, (0, -.46, .41), (.46, .1, .26), .1, trim)
        flower("Daisy clasp", body, (.29, -.43, .68), .135, white, honey)
        oval("Field basket", body, (0, .39, .54), (.42, .31, .43), caramel)
        tube("Basket hoop", body, [(-.34, .44, .63), (0, .44, 1.02), (.34, .44, .63)], .06, caramel)
    elif name == "bibi":
        oval("Flared berry skirt", body, (0, 0, .37), (.67, .45, .28), coat)
        oval("Baker apron", body, (0, -.39, .50), (.395, .145, .36), milk)
        for side in (-1, 1):
            tube("Apron ribbon", body, [(side * .35, -.30, .86), (side * .28, -.438, .75),
                                        (side * .23, -.49, .64)], .056, milk)
        oval("Jam pocket", body, (0, -.505, .435), (.205, .064, .125), coral)
        tube("Pocket hem", body, [(-.18, -.535, .50), (0, -.558, .495), (.18, -.535, .50)], .021, rose)
        for x, z in ((-.28, .41), (.26, .44), (.06, .34)):
            oval("Apron seed", body, (x, -.424, z), (.022, .024, .047), milk, 15)
        oval("Cotton tail", body, (0, .46, .48), (.26, .24, .24), white)
    else:
        tube("Mail strap", body, [(-.41, -.19, .92), (-.24, -.42, .74),
                                   (.19, -.45, .45), (.48, -.21, .29)], .066, caramel)
        satchel = pivot("Swinging satchel", body, (.69, -.32, .63))
        accents.append((satchel, 1, 1.8))
        block("Mailbag", satchel, (0, 0, -.26), (.54, .44, .49), .11, caramel)
        block("Front envelope", satchel, (0, -.225, -.21), (.44, .06, .30), .04, milk)
        tube("Envelope fold", satchel, [(-.196, -.263, -.13), (0, -.268, -.22), (.196, -.263, -.13)], .02, trim)
        oval("Wax seal", satchel, (0, -.282, -.22), (.053, .02, .052), coral)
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
    body = pivot("Chest", root, (0, 0, .40))
    body.scale.z = .81
    head = pivot("Head", body, (0, -.015, 1.19))
    # A short plush torso under a full-size head, including its tilted poses.
    head.scale = (1.13, 1.03, 1.08 / body.scale.z)
    feet, arms, accents = [], [], []
    oval("Stuffed body", body, (0, .01, .55), (.63, .46, .55), coat)
    scout_gear(body, name, coat, trim, accents)
    for side in (-1, 1):
        ankle = pivot("Ankle " + str(side), root, (side * .31, 0, .53))
        ankle.scale.z = .80
        feet.append(ankle)
        oval("Plush heel", ankle, (0, .025, -.13), (.25, .27, .23), light)
        oval("Round-toed shoe", ankle, (0, -.115, -.284), (.29, .36, .22), trim)
        tube("Shoe seam", ankle, [(-.095, -.394, -.200), (0, -.421, -.218),
                                  (.090, -.400, -.213)], .018, light)
        arm = pivot("Shoulder " + str(side), body, (side * .56, -.035, .71))
        arms.append(arm)
        oval("Puffed sleeve", arm, (side * .051, 0, -.116), (.201, .228, .232), coat, side * 12)
        oval("Paw", arm, (side * .121, -.045, -.337), (.208, .221, .227), skin, side * 8)
        oval("Paw pad", arm, (side * .145, -.218, -.362), (.101, .04, .086), light)

    if name == "momo":
        plush_head("Axolotl head", head, (0, 0, .41), (1.04, .75, .81), skin)
        oval("Soft aqua muzzle", head, (0, -.50, .25), (.84, .31, .41), light)
        for side in (-1, 1):
            fan = pivot("Feathery gills " + str(side), head, (side * .78, .03, .40))
            fan.scale.x = .81
            accents.append((fan, side, 1.0))
            for dx, dz, angle, length in ((.30, .42, 39, .45), (.47, .12, 76, .46), (.36, -.17, 111, .35)):
                oval("Rose gill", fan, (side * dx, 0, dz), (.146, .16, length), coral, side * angle)
                oval("Gill feather", fan, (side * dx, -.137, dz), (.059, .051, length * .72), blush, side * angle)
        oval("Crown droplet", head, (.18, .035, 1.21), (.17, .19, .265), skin, 29)
        oval("Water tuft", head, (-.065, .045, 1.17), (.12, .155, .191), light, -30)
        for side in (-1, 1):
            soft_cheek("Cheek", head, side * .662, -.701, .268, .192)
        expr = make_face(head, name, .416, -.70, .455, .218, -.821, .193, iris)
    elif name == "nori":
        plush_head("Frog head", head, (0, 0, .34), (1.06, .72, .68), skin)
        oval("Soft lower jaw", head, (0, -.425, .19), (.89, .29, .43), light)
        for side in (-1, 1):
            oval("Raised eye", head, (side * .52, -.17, .82), (.427, .43, .43), skin)
            oval("Ivory eye socket", head, (side * .51, -.45, .81), (.303, .20, .265), light)
            soft_cheek("Cheek", head, side * .665, -.593, .323, .201)
            for d in (.0, .11):
                oval("Freckle", head, (side * (.68+d), -.551, .56+d * .24), (.039, .026, .027), trim)
        leaf = pivot("Lily leaf", head, (-.045, .04, 1.108))
        leaf.rotation_euler.y = RAD(-18)
        oval("Folded leaf", leaf, (0, 0, .11), (.50, .40, .12), trim)
        oval("Leaf crown", leaf, (-.08, 0, .18), (.35, .30, .14), coat)
        flower("Pond daisy", leaf, (-.306, -.371, .32), .229, white, honey)
        expr = make_face(head, name, .51, -.644, .793, .213, -.735, .224, iris)
        for side in (-1, 1):
            x = side * .51
            tube("Relaxed pond eyelid", expr[0], [(x - .17, -.682, .90), (x -.055, -.711, .946),
                                                  (x + .074, -.708, .949), (x + .169, -.674, .916)],
                 .037, skin)
    elif name == "bibi":
        plush_head("Rabbit head", head, (0, 0, .32), (.97, .73, .75), skin)
        # A tall ear and a broad folded ear make the lop identifiable in silhouette.
        for side, z, angle, length in ((-1, 1.25, -9, .54), (1, .94, 59, .56)):
            ear = pivot("Lop ear " + str(side), head, (side * .48, .027, z-.30))
            accents.append((ear, side, 1.3))
            part = oval("Velvet ear", ear, (side * (.22 if side > 0 else 0), 0, .29), (.234, .194, length), skin, angle)
            oval("Lining", ear, (part.location.x, -.152, .29), (.121, .068, length * .72), blush, angle)
            if side > 0:
                oval("Folded ear tip", ear, (.59, -.07, .33), (.199, .177, .322), skin, -16)
                oval("Fold seam", ear, (.56, -.211, .33), (.106, .045, .201), light, -16)
        for side in (-1, 1):
            soft_cheek("Cheek", head, side * .625, -.566, .223, .204)
        berry = pivot("Strawberry barrette", head, (.57, -.53, .86))
        oval("Strawberry", berry, (0, 0, 0), (.222, .132, .26), coral, -12)
        for x, z in ((-.071, .032), (.058, .042), (0, -.073)):
            oval("Golden pip", berry, (x, -.122, z), (.015, .012, .03), honey, 9)
        for side in (-1, 1):
            oval("Berry leaves", berry, (side * .073, -.016, .19), (.057, .063, .098), leaf_green, side * 49)
        oval("Rose nose", head, (0, -.73, .342), (.067, .053, .047), rose)
        expr = make_face(head, name, .387, -.688, .391, .239, -.752, .179, iris)
    else:
        plush_head("Teddy head", head, (0, 0, .37), (1.01, .75, .78), skin)
        for side in (-1, 1):
            oval("Round bear ear", head, (side * .754, .035, .96), (.335, .236, .347), skin)
            oval("Ear lining", head, (side * .754, -.149, .975), (.212, .09, .219), light)
            soft_cheek("Cheek", head, side * .656, -.578, .263, .202)
            oval("Velvet muzzle", head, (side * .119, -.673, .25), (.215, .153, .163), light)
        oval("Cocoa nose", head, (0, -.811, .359), (.123, .078, .087), ink)
        oval("Nose glint", head, (-.03, -.871, .381), (.031, .013, .018), milk)
        cap = pivot("Post cap", head, (-.19, .0, 1.08))
        cap.rotation_euler.y = RAD(-15)
        oval("Cap brim", cap, (0, -.18, .015), (.61, .51, .10), trim)
        oval("Velvet cap", cap, (0, .018, .109), (.50, .42, .205), coat)
        star("Messenger badge", cap, (0, -.369, .17), .129, honey)
        expr = make_face(head, name, .412, -.691, .457, .206, -.835, .223, iris)
    root.rotation_euler.z = RAD(8)
    animate(name, body, head, feet, arms, accents, expr)
    return root


def animate(name, body, head, feet, arms, accents, expressions):
    rest_pitch, rest_roll = {
        "momo": ((38, 8), (-21, 9)), "nori": ((14, 19), (-4, -11)),
        "bibi": ((28, 42), (-17, -13)), "toto": ((20, 51), (2, -16)),
    }[name]
    # Selection portraits: Momo waves, Nori leans over the apron, Bibi
    # balances on one toe and Toto presents the letter with the free paw.
    tilt_head, turn_head, portrait_pitch, portrait_roll, raised_foot = {
        "momo": (-9, -6, (27, 119), (-15, 112), 1),
        "nori": (7, -15, (52, 65), (-26, -27), 0),
        "bibi": (-12, 9, (88, 52), (-23, -22), -1),
        "toto": (7, -16, (77, 40), (82, -22), 0),
    }[name]
    for idx, (label, phase) in enumerate(POSES):
        frame = idx + 1
        portrait = label == "Portrait"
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
            lift, arm_lift, ear_tilt, head_pitch, face = -.11, 42, -12, -13, 2
        elif celebrating:
            lift, arm_lift, ear_tilt, head_pitch, face = .31 if name == "bibi" else .24, 105, -12, -4, 4
        elif label == "Blink":
            face = 3
        body.location.z = .40 + lift
        body.rotation_euler = (RAD(-7 if flinch else 2), RAD(wave * 4 + (tilt * 4 if captured else 0)), RAD(wave * 5))
        if flinch:
            body.rotation_euler.y = RAD(-9)
        head.rotation_euler = (RAD(head_pitch),
                               RAD(-wave * 2.6 + (7 if celebrating else 0)), RAD(-wave * 2.7))
        if portrait:
            head.rotation_euler = (RAD(-4), RAD(tilt_head), RAD(turn_head))
        for i, side in enumerate((-1, 1)):
            swing = side * wave
            foot, arm = feet[i], arms[i]
            foot.location.z = .43 + max(0, swing) * .15 + (.12 + side * tilt * .055 if captured else lift if celebrating else 0)
            foot.rotation_euler = (RAD(swing * 31 + (14 if captured else 0)), RAD(side * (15 if captured else 0)), 0)
            if portrait and raised_foot == side:
                foot.location.z += .15
                foot.rotation_euler.y = RAD(side * 24)
            # Rest the paws at different heights and carry them forward to meet
            # the kerchief, apron or bag. Action poses take over both shoulders.
            presenting = not (captured or flinch or celebrating)
            pitch = -rest_pitch[i] if presenting else (-29 if captured or flinch else 0)
            roll = rest_roll[i] if presenting else arm_lift
            if portrait:
                pitch, roll = -portrait_pitch[i], portrait_roll[i]
            arm.rotation_euler = (RAD(pitch - swing * 31), RAD(-side * (roll + (side * tilt * 17 if captured else 0))), 0)
            # Open the rescue pose beyond the cheeks. The other states keep
            # the elbows tucked in, including both alternating bubble poses.
            arm.scale.z = 1.8 if celebrating else 1
            arm.keyframe_insert(data_path="scale", frame=frame, group="Gait")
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
    shading.show_specular_highlight = False
    shading.show_cavity = True
    shading.cavity_type = "WORLD"
    shading.cavity_valley_factor = .32
    shading.cavity_ridge_factor = .10
    shading.show_object_outline = True
    shading.object_outline_color = (.20, .12, .17)
    shading.show_shadows = False
    scene.display.render_aa = "16"
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    bpy.ops.object.camera_add(location=(0, -14, 5.45))
    cam = bpy.context.object
    target = Vector((0, 0, 1.69))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = SPACING * 4
    scene.camera = cam
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = 384 * 4
    scene.render.resolution_y = 384


POSES = [("Idle", 0)] + [("Walk", i * math.pi / 8) for i in range(16)] + [
    ("Bubble A", 0), ("Bubble B", 0), ("Impact", 0), ("Rescue", 0), ("Blink", 0), ("Portrait", 0)]
if __name__ == "__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ink = material("Black cherry", "37273d")
    milk = material("Vanilla", "fff0d1")
    white = material("Pearl glint", "fffff6")
    blush = material("Peach velvet", "ff9298")
    rose = material("Rose", "ee798e")
    coral = material("Guava", "ff7085")
    jam = material("Berry jam", "873c54")
    honey = material("Golden pollen", "ffce54")
    caramel = material("Saddle leather", "bd7950")
    leaf_green = material("Berry leaf", "689e66")
    swatches = [("70dfd0", "d7ffdf", "35879c", "4ab2b6", "47a996"),
                ("addb78", "fff3bd", "7fa35d", "40826c", "bb854d"),
                ("fff1d9", "ffe5ce", "f1778f", "ae4b70", "c07696"),
                ("f3b775", "ffe1a9", "538da5", "326a7a", "be8552")]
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
