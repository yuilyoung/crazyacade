"""Sculpt and rig the original waterway field friends. Run inside Blender 4.3+."""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent
SLOTS = ("mist-otter", "sprout-snail", "star-ray")
SPACING = 3.15
TAU = math.tau
RAD = math.radians
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, rgb, roughness=.44, glass=False):
    def linear(value):
        x = int(value, 16) / 255
        return x / 12.92 if x < .04045 else ((x + .055) / 1.055) ** 2.4

    rgba = [linear(rgb[i:i + 2]) for i in (0, 2, 4)] + [1]
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = rgba
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    if glass:
        bsdf.inputs["Transmission Weight"].default_value = .55
        bsdf.inputs["IOR"].default_value = 1.33
        bsdf.inputs["Coat Weight"].default_value = .32
    return mat


ink = material("Roasted plum · glass eye", "392B3B", .2)
white = material("Porcelain eye glint", "FFFBF4", .24)
blush = material("Rose dab", "F49092")
cloud = material("Clotted cream", "F9DCAF")
vanilla = material("Milk froth", "FFF1D5")
aqua = material("Sea glass", "50B9AE")
ice = material("Cloud mint", "97E0CD")
dew = material("Glass dew", "53D7F2", .12, glass=True)
cream = material("Peach custard", "FFA96F")
lemon = material("Apricot cream", "FFE0A6")
clay = material("Cinnamon earthenware", "BC624D")
rose = material("Strawberry terracotta", "E78E6A")
green = material("Water mint", "54BB90")
lime = material("Spring leaf", "A1DE9E")
vein = material("Leaf vein", "E2F3AF")
lilac = material("Lilac velvet", "B49CE5")
violet = material("Blueberry fin", "9483CC")
lily = material("Lilac milk", "E7D7F1")
yellow = material("Buttermilk stars", "FFE392")


def empty(name, parent, pos=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent, obj.location = parent, pos
    obj.empty_display_size = .12
    return obj


def skin(obj, name, parent, pos, mat):
    obj.name, obj.parent, obj.location = name, parent, pos
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj


def oval(name, parent, pos, size, mat, tilt=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=18)
    obj = skin(bpy.context.object, name, parent, pos, mat)
    obj.scale, obj.rotation_euler.y = size, RAD(tilt)
    return obj


def tube(name, parent, coords, radius, mat, taper=None):
    data = bpy.data.curves.new(name, "CURVE")
    data.dimensions, data.resolution_u = "3D", 12
    data.bevel_depth, data.bevel_resolution, data.use_fill_caps = radius, 3, True
    spline = data.splines.new("BEZIER")
    spline.bezier_points.add(len(coords) - 1)
    for i, (point, co) in enumerate(zip(spline.bezier_points, coords)):
        point.co = co
        point.handle_left_type = point.handle_right_type = "AUTO"
        if taper:
            point.radius = taper[i]
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    data.materials.append(mat)
    return obj


def loft(name, parent, rings, mat, axis="x"):
    # Rings travel along X for wings and leaves or Z for the water drop.
    verts, faces = [], []
    for x, y, z, radius, height in rings:
        for j in range(16):
            a = TAU * j / 16
            if axis == "x":
                verts.append((x, y + radius * math.cos(a), z + height * math.sin(a)))
            else:
                verts.append((x + radius * math.cos(a), y + height * math.sin(a), z))
    for i in range(len(rings) - 1):
        for j in range(16):
            a = 16 * i + j
            b = 16 * i + (j + 1) % 16
            faces.append((a, b, b + 16, a + 16))
    faces += [tuple(reversed(range(16))), tuple(range(len(verts) - 16, len(verts)))]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    skin(obj, name, parent, (0, 0, 0), mat)
    mod = obj.modifiers.new("Round the silhouette", "SUBSURF")
    mod.levels = mod.render_levels = 2
    return obj


def eye(parent, x, y, z, r):
    oval("Enamel eye", parent, (x, y, z), (r * .87, r * .52, r), ink)
    oval("Window glint", parent, (x - .027, y - .46 * r, z + r * .36),
         (r * .28, r * .16, r * .28), white)
    oval("Pin glint", parent, (x + r * .31, y - .42 * r, z - r * .19),
         (r * .10, r * .09, r * .10), white)


def smile(parent, xyz, w=.14):
    x, y, z = xyz
    tube("Embroidered smile", parent, [(x-w, y, z), (x, y-.015, z-.48*w), (x+w, y, z)],
         .019, ink, [.55, 1, .55])


def star(parent, pos, radius, mat, twist=0):
    vertices = []
    for y in [-.018, .018]:
        for i in range(10):
            a = math.pi * .5 + TAU * i / 10 + twist
            r = radius * (1 if i % 2 == 0 else .51)
            vertices.append((r * math.cos(a), y, r * math.sin(a)))
    faces = [tuple(range(10)), tuple(range(19, 9, -1))]
    faces += [(i, (i+1)%10, 10+(i+1)%10, 10+i) for i in range(10)]
    mesh = bpy.data.meshes.new("Star freckles")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Five-point sugar star", mesh)
    bpy.context.collection.objects.link(obj)
    skin(obj, obj.name, parent, pos, mat)
    bevel = obj.modifiers.new("Soft sugar edges", "BEVEL")
    bevel.width, bevel.segments = .012, 3


def otter(root):
    oval("Velvet bean", root, (0, .02, .72), (.55, .46, .60), aqua)
    oval("Pearl belly", root, (0, -.32, .67), (.43, .21, .46), vanilla)
    tube("Little swimmer tail", root, [(.28,.21,.42), (.60,.34,.23), (.79,.28,.37)],
         .16, aqua, [1, .82, .2])
    feet, arms = [], []
    for s in (-1, 1):
        feet.append(oval("Flipper boot", root, (s*.31,-.17,.23), (.23,.28,.14), aqua, s*9))
        oval("Cream toe", feet[-1], (0,-.75,.26), (.70,.22,.53), ice)
    head = empty("Cloud hood", root, (0, 0, 1.39))
    oval("Otter head", head, (0,0,.04), (.78,.57,.63), cloud)
    for s in (-1,1):
        oval("Otter ear",head,(s*.64,.015,.41),(.247,.155,.244),aqua,s*18)
        oval("Inner ear",head,(s*.664,-.108,.43),(.139,.057,.14),ice,s*18)
    for x, z, w in [(-.27,.59,.22),(-.075,.665,.25),(.13,.62,.20)]:
        oval("Scalloped cloud crest",head,(x,-.02,z),(w,.19,w*.8),vanilla)
    for s in (-1,1):
        eye(head,s*.31,-.505,.14,.135)
        oval("Biscuit cheek",head,(s*.457,-.45,-.035),(.138,.050,.065),blush,s*8)
        oval("Soft muzzle",head,(s*.111,-.53,-.08),(.19,.120,.14),vanilla)
        for n in range(2):
            x=s*(.60+.014*n)
            tube("Fine whisker",head,[(x,-.33,-.07-n*.069),(s*(.82+.015*n),-.31,-.036-n*.105)],
                 .011,ink,[.8,.2])
    oval("Velvet nose",head,(0,-.648,.002),(.090,.065,.065),ink)
    smile(head,(0,-.594,-.173),.079)
    drop = empty("Hugged dew",root,(0,-.51,.68))
    loft("Translucent drop",drop,[(0,0,-.29,.03,.03),(0,0,-.23,.23,.14),
         (0,0,-.06,.31,.21),(.015,0,.10,.26,.18),(.07,0,.25,.15,.12),
         (.10,0,.38,.025,.025)],dew,"z")
    oval("Reflected sky",drop,(-.104,-.156,.047),(.043,.021,.084),white,24)
    for s in (-1,1):
        arm = empty("Dew hugging paw",root,(s*.395,-.25,.80))
        oval("Sleeve",arm,(s*.014,-.10,-.055),(.165,.17,.215),aqua,s*20)
        oval("Cream mitten",arm,(-s*.069,-.245,-.061),(.147,.135,.125),cloud,s*24)
        arms.append(arm)
    return head, arms, feet, drop


def snail(root):
    oval("Custard foot",root,(.10,-.03,.41),(.87,.43,.29),lemon)
    oval("Tipped tail",root,(.71,.01,.43),(.34,.30,.17),cream,-9)
    head = empty("Custard neck", root, (-.30,-.16,.87))
    oval("Rounded baby face",head,(0,0,0),(.57,.42,.49),cream)
    oval("Butter chin",head,(0,-.28,-.10),(.405,.18,.242),lemon)
    stalks = []
    for s in (-1,1):
        stalk = empty("Eye feeler",head,(s*.267,-.04,.30))
        tube("Velvet antenna",stalk,[(0,0,0),(s*.042,0,.22),(s*.115,-.014,.44)],.088,cream,
             [1.20,.93,.79])
        oval("Eye cushion",stalk,(s*.115,-.01,.47),(.184,.153,.176),lemon)
        eye(stalk,s*.115,-.132,.484,.099)
        stalks.append(stalk)
        oval("Freckled cheek",head,(s*.332,-.344,-.004),(.113,.039,.06),blush,s*10)
        for n in (0,1):
            oval("Butter freckle",head,(s*(.345-.045*n),-.377,.028-.036*n),(.015,.009,.014),lemon)
    smile(head,(0,-.459,-.048),.117)
    pot = empty("Leaf-planter shell",root,(.38,.12,.97))
    oval("Terracotta shell",pot,(0,0,0),(.565,.48,.558),rose)
    oval("Scroll medallion",pot,(.15,-.347,.0),(.39,.135,.386),clay)
    points=[]
    for n in range(22):
        t=n/21
        a=t*TAU*1.35-.4
        r=.31*(1-.89*t)
        points.append((.16+r*math.cos(a),-.463-.023*(1-t),.016+r*math.sin(a)))
    tube("Hand coiled spiral",pot,points,.04,lemon)
    oval("Rolled planter rim",pot,(.03,0,.365),(.542,.415,.136),clay)
    oval("Glazed rim edge",pot,(.03,-.034,.407),(.517,.406,.089),rose)
    leaves = []
    for s, dz, widen, col in [(-1,.52,.51,lime),(1,.62,.60,green)]:
        leaf = empty("Unfurling mint leaf",pot,(.03,-.018,.405))
        # Broad leaves face the camera. Lay the main axis along local X before bending it skyward.
        coords = [(s*widen*t*1.35, 0, .12*math.sin(math.pi*t), thick, wide)
                  for t,thick,wide in [(0,.02,.018),(.23,.075,.16),(.52,.11,.225),
                                        (.78,.072,.18),(1,.012,.012)]]
        blade = loft("Plump mint leaf",leaf,coords,col)
        blade.rotation_euler.y = RAD(-s*43)
        tube("Leaf midrib",blade,[(s*widen*t*1.35,-.102,.115*math.sin(math.pi*t))
                                for t in (.12,.40,.67,.90)],.018,vein,[.5,1,.8,.14])
        for t in (.38,.62):
            tube("Short side vein",blade,[(s*widen*t*1.35,-.111,.1),
                 (s*widen*(t+.12)*1.35,-.088,.20)],.011,vein,[.8,.15])
        leaves.append(leaf)
    return head, stalks, leaves, pot


def ray(root):
    body = empty("Stargazer glider",root,(0,-.07,1.03))
    tail = empty("Curling comet tail",body,(.17,.21,.06))
    tube("Velvet tail",tail,[(0,0,0),(.17,.21,.16),(.55,.25,.50),(.64,.22,.77),
         (.50,.17,.92),(.33,.10,.84),(.33,.045,.69)],.108,violet,[1.34,1.20,.88,.72,.68,.56,.45])
    star(tail,(.33,.037,.678),.117,yellow)
    wings=[]
    for s in (-1,1):
        wing = empty("Manta sail",body,(s*.39,.025,.02))
        loft("Swimming velvet wing",wing,[(0,0,.0,.36,.22),(s*.23,0,.025,.40,.22),
             (s*.46,.05,.08,.32,.145),(s*.70,.16,.185,.20,.095),
             (s*.88,.22,.32,.085,.05),(s*.94,.21,.40,.018,.023)],lilac)
        # The trailing scallop is a second wing lobe, as on a plush flying ray.
        oval("Rear wing lobe",wing,(s*.20,.23,-.04),(.32,.20,.15),violet,-s*9)
        oval("Wing pearl",wing,(s*.52,-.145,.132),(.070,.032,.048),lily,-s*15)
        wings.append(wing)
    oval("Manta mantle",body,(0,.005,.044),(.69,.59,.48),lilac)
    oval("Moon milk belly",body,(0,-.32,-.054),(.594,.326,.326),lily)
    for s in (-1,1):
        eye(body,s*.266,-.581,.037,.115)
        oval("Dusty rose cheek",body,(s*.402,-.541,-.076),(.10,.04,.047),blush,s*9)
        oval("Rolled cephalic fin",body,(s*.33,-.31,-.23),(.175,.19,.105),lilac,-s*26)
    smile(body,(0,-.640,-.072),.085)
    star(body,(-.116,-.537,.285),.099,yellow,.15)
    star(body,(.112,-.503,.323),.049,yellow,-.15)
    oval("Last star freckle",body,(.219,-.451,.297),(.021,.013,.022),white)
    return body, wings, tail


def light(name, pos, energy, size, color):
    data = bpy.data.lights.new(name, "AREA")
    data.energy, data.shape, data.size, data.color = energy, "DISK", size, color
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = pos
    obj.rotation_euler = (Vector((0,0,1))-obj.location).to_track_quat("-Z","Y").to_euler()


roots = [empty(name, None, ((i-1)*SPACING,0,0)) for i,name in enumerate(SLOTS)]
oh, arms, feet, drop = otter(roots[0])
sh, stalks, leaves, pot = snail(roots[1])
rb, wings, tail = ray(roots[2])
# Each frame is a canonical pose. The game interpolates playback over each triplet.
states = [("idle",0),("idle",.55),("idle",1),("walk",-1),("walk",0),("walk",1),
          ("joy",0),("joy",.63),("joy",1)]
for frame,(pose,t) in enumerate(states,1):
    idle = t if pose == "idle" else 0
    step = t if pose == "walk" else 0
    happy = t if pose == "joy" else 0
    for i,root in enumerate(roots):
        root.location.z = idle*.032 + abs(step)*.058 + happy*(.19 if i==2 else .12)
        root.rotation_euler.y = RAD(step*(3 if i==0 else 4) + happy*(-7,5,-5)[i])
    oh.rotation_euler.y = RAD(idle*2 + happy*9)
    drop.location.z = .68+happy*.12
    for i,s in enumerate((-1,1)):
        arms[i].rotation_euler.y = RAD(s*(happy*-35+idle*3))
        feet[i].rotation_euler.y = RAD(s*step*25)
        feet[i].location.z = .23+max(0,s*step)*.08
        stalks[i].rotation_euler.y = RAD(s*(happy*23+idle*4)+step*8)
        leaves[i].rotation_euler.y = RAD(s*(happy*24+idle*7)+step*12)
        wings[i].rotation_euler.y = RAD(s*(-happy*35 + step*19 + idle*6))
    tail.rotation_euler.y = RAD(happy*-22 + step*14)
    sh.rotation_euler.y = RAD(happy*-9+step*3)
    pot.rotation_euler.y = RAD(step*5+happy*8)
    for obj in [*roots,oh,drop,*arms,*feet,sh,pot,*stalks,*leaves,*wings,tail]:
        obj.keyframe_insert(data_path="rotation_euler",frame=frame)
        obj.keyframe_insert(data_path="location",frame=frame)
    scene.timeline_markers.new(f"{pose} {t:g}",frame=frame)

scene.frame_end=len(states)
scene.frame_set(1)
scene.render.engine="CYCLES"
scene.cycles.samples=48
scene.cycles.use_denoising=False
scene.world=bpy.data.worlds.new("Warm fill")
scene.world.use_nodes=True
scene.world.node_tree.nodes["Background"].inputs["Color"].default_value=(.82,.86,.98,1)
scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value=.52
light("Large window",(-3,-5,8),620,6,(1,.92,.85))
light("Cool card",(3,-3,5),270,5,(.85,.94,1))
light("Oyster rim",(2,4,7),800,5,(.9,1,1))
bpy.ops.object.camera_add(location=(0,-14,4.6))
camera=bpy.context.object
camera.rotation_euler=(Vector((0,0,1.08))-camera.location).to_track_quat("-Z","Y").to_euler()
camera.data.type="ORTHO"
camera.data.ortho_scale=3*SPACING
scene.camera=camera
scene.render.film_transparent=True
scene.render.image_settings.color_mode="RGBA"
scene.render.resolution_percentage=100
scene.render.resolution_x,scene.render.resolution_y=3*440,440
scene.view_settings.view_transform="AgX"
scene.view_settings.look="AgX - Medium High Contrast"
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/"waterway-friends.blend"),compress=True)
