"""Three sewn kitten outfits fitted onto the cast's animated heads and limbs."""
import math

import bpy

from outfit_tools import cloth as fabric_material, find, hide_matching, oval, pivot, recolor, tube

CREAM = "fff2d9"
INK = "413343"
BLUSH = "f7a7a7"
COATS = {
    "cat": ("fff4db", "ed9457", "4a424f", "8fbfa6", "547f74"),
    "tabby": ("ffc277", "e8934d", "a85d41", "ffe8c2", "c98973"),
    "tuxedo": ("514e66", "716880", "383649", "82cec3", "4c858b"),
}


def hood_patch(hood, label, outline, color):
    """Fit a cloth marking to the round hood, including the sides/back.

    Coordinates are longitude from the nose and latitude from the cheek line.
    Interior rings follow the curvature rather than cutting through the head.
    """
    cx, cy = (sum(p[i] for p in outline) / len(outline) for i in (0, 1))
    boundary = []
    for i, (x, y) in enumerate(outline):
        previous = outline[i-1]
        following = outline[(i+1) % len(outline)]
        start = ((x + previous[0])/2, (y + previous[1])/2)
        end = ((x + following[0])/2, (y + following[1])/2)
        for j in range(5):
            t = j/5
            boundary.append(tuple((1-t)**2*a + 2*(1-t)*t*b + t*t*c
                                  for a, b, c in zip(start, (x, y), end)))
    def sphere(lon, lat):
        a, b = math.radians(lon), math.radians(lat)
        return (1.009*math.sin(a)*math.cos(b), -1.009*math.cos(a)*math.cos(b), 1.009*math.sin(b))
    vertices = [sphere(cx, cy)]
    faces = []
    count = len(boundary)
    for ring in range(1, 9):
        for i, (x, y) in enumerate(boundary):
            vertices.append(sphere(cx + (x-cx)*ring/8, cy + (y-cy)*ring/8))
            curr = 1 + (ring-1)*count + i
            nxt = 1 + (ring-1)*count + (i+1) % count
            faces.append((0, curr, nxt) if ring == 1 else (curr-count, curr, nxt, nxt-count))
    mesh = bpy.data.meshes.new(label)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(label, mesh)
    hood.users_collection[0].objects.link(obj)
    obj.parent = hood
    mesh.materials.append(hood.data.materials[0])
    recolor(obj, color)
    for poly in mesh.polygons:
        poly.use_smooth = True


def ear(head, side, color):
    for inset in (False, True):
        shape = oval("Padded ear lining" if inset else "Pointed kitten ear", head,
                     (side*.69, -.127 if inset else .005, 1.07),
                     (.19, .098, .31) if inset else (.30, .238, .47),
                     BLUSH if inset else color, side*21)
        for vertex in shape.data.vertices:
            vertex.co.x *= 1 - .76 * vertex.co.z
            vertex.co.y *= 1 - .46 * vertex.co.z


def headwear(head, skin):
    if skin == "cat":
        bloom = pivot("Florist brooch", head, (-.65, -.45, 1.12))
        for side in (-1, 1):
            oval("Enamel leaf", bloom, (side*.13, .025, -.07), (.079, .045, .144), "77ac88", side*48)
        for i in range(5):
            a = math.tau*i/5
            oval("Camellia petal", bloom, (.115*math.sin(a), -.04, .115*math.cos(a)),
                 (.092, .068, .124), "ffb2a6", math.degrees(a))
        oval("Golden pollen", bloom, (0, -.105, 0), (.084, .051, .082), "f4bf60")
    elif skin == "tabby":
        toque = pivot("Pastry toque", head, (-.33, -.015, 1.23))
        toque.rotation_euler.y = -.19
        oval("Baker band", toque, (0, -.025, .012), (.329, .275, .096), "f7d8ad")
        for x, y, z in [(-.19, 0, .136), (.16, -.013, .148), (0, .14, .16), (-.018, -.06, .193)]:
            oval("Puffed linen", toque, (x, y, z), (.216, .213, .183), "fff5df")
    else:
        cap = pivot("Night mail uniform cap", head, (.29, 0, 1.21))
        cap.rotation_euler.y = .18
        oval("Velvet crown", cap, (0, .03, .10), (.427, .342, .199), "79748e")
        oval("Mint hatband", cap, (0, -.02, -.005), (.415, .34, .078), "a6d8c7")
        oval("Postman's visor", cap, (0, -.19, -.039), (.38, .30, .059), "444455")
        tube("Moon badge", cap, [(-.05,-.294,.198),(-.094,-.307,.117),
             (-.037,-.322,.077),(.048,-.309,.101)], .027, "ffdd94")


def sew_face(head, skin):
    ink = "342d3d"
    bright, startled, blink, flinch, happy = [find(head, name) for name in (
        "Bright expression", "Bubble expression", "Blink", "Pressed expression", "Rescue expression")]
    for expr in (bright, startled, blink, flinch, happy):
        for old in expr.children_recursive:
            old.hide_render = True
            old.hide_viewport = True
    for side in (-1, 1):
        x = side*.417
        for expr in (bright, startled):
            eye = pivot("Kitten eye", expr, (x, -.652, .49))
            eye.rotation_euler.z = side*.23
            oval("Iris rim", eye, (0, 0, 0), (.176, .082, .204 if expr == bright else .222), ink)
            oval("Colored iris", eye, (0,-.049,-.047), (.138,.044,.131), "69a99c" if skin == "tuxedo" else "b68053")
            oval("Pupil", eye, (0,-.088,.027), (.111,.029,.113), ink)
            oval("Catchlight", eye, (-.04,-.113,.088), (.055,.013,.052), "fffef4")
            oval("Lower glint", eye, (.051,-.091,-.087), (.027,.015,.023), CREAM)
        for expr, top in ((blink,.505), (happy,.579), (flinch,.495)):
            tube("Kitten eyelid", expr, [(x-.142,-.66,.455),(x,-.715,top),(x+.142,-.656,.452)], .035, ink)
        cheek = oval("Rouged cheek", head, (side*.715, -.474, .28), (.153,.048,.076), BLUSH)
        cheek.rotation_euler.z = side*.55
        oval("Whisker muzzle", head, (side*.085,-.66,.29), (.153,.081,.107), CREAM)
        for dz, end in ((.04, .10),(-.033,-.08)):
            tube("Dark whisker", head, [(side*.73,-.485,.275+dz),(side*.9,-.402,.275+end*.55),
                                       (side*1.025,-.29,.275+end)], .019, INK)
        for expr in (bright, blink):
            tube("Smile stitch", expr, [(0,-.751,.274),(side*.061,-.751,.227),
                                       (side*.127,-.737,.258)], .018, ink)
    oval("Button nose", head, (0,-.741,.352), (.088,.055,.061), "af777d")
    for expr in (startled, flinch, happy):
        oval("Kitten voice", expr, (0, -.746,.227), (.108 if expr == happy else .061,.039,.062), "98576b")


def dress_cat(root, skin):
    fur, patch, dark, cloth, trim = COATS[skin]
    character = root.name.split(" /")[0]
    chest, head = find(root, "Chest"), find(root, "Head")
    # The rig drives the new hood and expression groups; small species features
    # remain outside the hood like appliques on the original wardrobe drawing.
    hide_matching(root, ("Axolotl head","Soft aqua muzzle","Crown droplet","Water tuft","Frog head",
        "Soft lower jaw","Raised eye","Ivory eye socket","Freckle","Rabbit head","Strawberry barrette",
        "Rose nose","Teddy head","Velvet muzzle","Cocoa nose","Nose glint","Post cap","Cheek",
        "Sailor collar","Kerchief","Long scarf","Short scarf","Sailor piping","Dorsal fin","Apron",
        "Pouch","Daisy clasp","Field basket","Basket hoop","Flared berry skirt","Baker apron",
        "Jam pocket","Pocket hem","Cotton tail","Postal knapsack","Flap"))
    if character == "bibi":
        hide_matching(head, ("Lop ear",))
        for side in (-1,1):
            oval("Rabbit hood flap",head,(side*.992,.047,.23),(.167,.209,.417),"ffe4d6",side*-14)
            oval("Flap lining",head,(side*1.025,-.095,.214),(.085,.067,.265),BLUSH,side*-14)
    elif character == "nori":
        hide_matching(head, ("Lily leaf",))
        for side in (-1,1):
            oval("Lily ear tab",head,(side*.96,.02,.63),(.153,.14,.313),"a2c97e",side*42)
    elif character == "toto":
        for obj in head.children:
            if obj.name.startswith(("Round bear ear", "Ear lining")):
                obj.location.x *= 1.31
                obj.location.z -= .30
    for obj in root.children_recursive:
        base = obj.name.split(".")[0]
        if base in ("Round-toed shoe","Plush heel","Paw","Shoe seam"):
            recolor(obj, CREAM)
        elif base == "Paw pad":
            recolor(obj, BLUSH)
        elif base in ("Puffed sleeve","Stuffed body"):
            recolor(obj, trim)
    hood = oval("Stuffed kitten hood",head,(0,0,.425),(1.022,.693,.723),fur)
    for side in (-1,1):
        ear(head,side,patch if skin == "cat" and side < 0 else dark if skin == "cat" else fur)
    if skin == "cat":
        hood_patch(hood,"Apricot cloth",[(-121,53),(-55,77),(-14,56),(-20,37),(-42,20),(-76,9),(-110,22)],patch)
        hood_patch(hood,"Sable cloth",[(10,66),(48,76),(104,47),(116,2),(67,-6),(45,9),(42,29),(21,35)],dark)
        hood_patch(hood,"Back calico spot",[(130,3),(148,14),(168,9),(174,-14),(141,-19)],patch)
    elif skin == "tabby":
        for side in (-1, 1):
            for points in [[(3,68),(14,65),(30,49),(17,24),(12,26)],
                           [(47,72),(60,65),(40,50),(19,27),(25,49)],
                           [(59,17),(109,33),(115,18),(64,7)],[(62,-3),(110,8),(112,-3),(74,-12)]]:
                hood_patch(hood,"Tiger stripe",[(side*x,y) for x,y in points],dark)
    else:
        hood_patch(hood,"Ivory tuxedo blaze",[(0,42),(9,14),(24,-7),(34,-28),(14,-56),
                                              (-15,-57),(-34,-28),(-24,-7),(-9,14)],CREAM)
    headwear(head,skin)
    sew_face(head,skin)
    # One continuous pelt avoids seams between the two tail colors.
    tail_points = [(0,.34,.27),(.49,.52,.22),(.82,.45,.50),(.89,.38,.84),(.79,.31,.99),(.65,.29,.94)]
    tip_color = CREAM if skin == "tuxedo" else dark
    curve = tube("Curled kitten tail",chest,tail_points,.145,patch if skin != "tuxedo" else dark)
    mesh = bpy.data.meshes.new_from_object(curve.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    mesh.materials.append(fabric_material(tip_color))
    for poly in mesh.polygons:
        poly.use_smooth = True
        if poly.center.z > .745:
            poly.material_index = 1
    tail = bpy.data.objects.new("Banded kitten tail", mesh)
    chest.users_collection[0].objects.link(tail)
    tail.parent = chest
    bpy.data.objects.remove(curve, do_unlink=True)
    oval("Soft tail tip",chest,(.654,.29,.943),(.144,.144,.144),tip_color)
    if skin == "cat":
        oval("Sage capelet",chest,(0,0,.60),(.666,.479,.345),cloth)
        for x in (-.31,0,.31):
            tube("Cape check",chest,[(x*.75,-.39,.82),(x,-.475,.60),(x*.94,-.42,.44)],.021,"c9dec0")
        tube("Woven cross stripe",chest,[(-.43,-.35,.54),(0,-.48,.54),(.43,-.35,.54)],.022,"c9dec0")
        oval("Gold bell",chest,(0,-.481,.42),(.128,.098,.131),"edbc63")
    elif skin == "tabby":
        oval("Pastry apron",chest,(0,-.32,.51),(.485,.201,.41),cloth)
        oval("Brioche pocket",chest,(0,-.51,.48),(.209,.07,.119),"dea46d",-9)
        for x in (-.063,.05):
            tube("Scored crust",chest,[(x-.02,-.566,.52),(x+.024,-.574,.46)],.016,CREAM)
    else:
        oval("Shirt front",chest,(0,-.31,.58),(.334,.183,.39),CREAM)
        for side in (-1,1):
            oval("Mint bow wing",chest,(side*.124,-.523,.668),(.155,.073,.102),cloth,-side*29)
        oval("Jade tie knot",chest,(0,-.56,.662),(.085,.06,.083),"b2e9d9")
