import math
import sys
from pathlib import Path
import bpy
from mathutils import Vector

out = Path(sys.argv[-1]).resolve()
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'

def color(name, rgb):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*rgb, 1)
    p.inputs['Roughness'].default_value = .74
    return m

toast = color('Baked edge', (.47,.30,.126))
latte = color('Outer shell', (.96,.75,.37))
cream = color('Warm face', (1,.88,.60))
yellow = color('Pale jumpsuit', (.96,.84,.50))
dark = color('Eyes and boots', (.016,.026,.043))
rose = color('Blush', (1,.36,.34))
stem = color('Sprout stem', (.43,.33,.085))
green = color('Fresh leaf', (.15,.54,.024))
lime = color('Young leaf', (.32,.75,.048))

def box(name, loc, full, material, radius):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o=bpy.context.object
    o.name=name
    o.dimensions=full
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(material)
    bev=o.modifiers.new('Soft toy corners','BEVEL')
    bev.width=radius
    bev.segments=5 if name in {'Face','Head shell','Head frame'} else 3
    o.modifiers.new('Weighted face normals','WEIGHTED_NORMAL')
    return o

def orb(name,loc,scale,material,tilt=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=1, location=loc)
    o=bpy.context.object
    o.name=name
    o.scale=scale
    o.rotation_euler.y=tilt
    o.data.materials.append(material)
    for p in o.data.polygons: p.use_smooth=True
    return o

def link(name, a, b, r, mat):
    v=Vector(b)-Vector(a)
    bpy.ops.mesh.primitive_cone_add(vertices=9,radius1=r,radius2=r*.68,depth=v.length,location=(Vector(a)+Vector(b))/2)
    o=bpy.context.object
    o.name=name
    o.rotation_euler=v.to_track_quat('Z','Y').to_euler()
    o.data.materials.append(mat)

box('Body',(0,.01,.43),(.85,.57,.58),yellow,.15)
box('Belt',(0,-.01,.30),(.9,.62,.13),latte,.05)
for x in (-1,1):
    box('Boot',(x*.26,-.08,.122),(.36,.46,.244),latte,.095)
    arm=box('Sleeve',(x*.53,-.02,.50),(.28,.36,.44),yellow,.10)
    arm.rotation_euler.y=x*math.radians(16)
orb('Seed emblem',(0,-.310,.51),(.128,.031,.122),green)
box('Head frame',(0,0,1.23),(1.70,1.05,1.08),latte,.38)
box('Head shell',(0,-.12,1.25),(1.64,.98,1.02),latte,.35)
box('Face',(0,-.435,1.24),(1.44,.45,.91),cream,.217)
for x in (-1,1):
    orb('Eye',(x*.29,-.662,1.32),(.095,.043,.111),dark)
    box('Eye glint',(x*.285+.041,-.692,1.365),(.042,.016,.045),cream,.008)
    orb('Cheek',(x*.457,-.653,1.141),(.142,.036,.079),rose)
orb('Back shell button', (0,.518,1.25),(.22,.048,.204),cream)
orb('Back leaf left',(-.075,.554,1.26),(.12,.037,.058),green,.43)
orb('Back leaf right',(.07,.557,1.30),(.124,.039,.060),lime,-.42)
box('Smile',(0,-.665,1.142),(.122,.029,.044),toast,.018)
link('Stem bottom',(0,.04,1.65),(.015,.02,2.10),.114,stem)
link('Stem fork',(.015,.02,2.04),(-.35,.0,2.25),.072,stem)
link('Stem tip',(.015,.02,2.10),(.33,.03,2.42),.070,green)
orb('Left leaf',(-.36,.01,2.24),(.33,.18,.105),green,.36)
orb('Right leaf',(.355,.03,2.38),(.38,.20,.113),lime,-.38)

def aim(o,point):
    o.rotation_euler=(Vector(point)-o.location).to_track_quat('-Z','Y').to_euler()
for name,pos,energy,size in [('Key', (1,-4,6),570,5),('Fill',(-4,-2,3),270,5),('Rim',(1,4,5),460,4)]:
    bpy.ops.object.light_add(type='AREA',location=pos)
    obj=bpy.context.object
    obj.name=name
    obj.data.energy=energy
    obj.data.shape='DISK'
    obj.data.size=size
    aim(obj,(0,0,1))
world=bpy.data.worlds.new('Studio')
world.use_nodes=True
world.node_tree.nodes.get('Background').inputs['Strength'].default_value=.68
scene.world=world
bpy.ops.object.camera_add(location=(0,-7,4.5))
camera=bpy.context.object
camera.data.type='ORTHO'
camera.data.ortho_scale=3.18
scene.camera=camera
scene.render.engine='CYCLES'
scene.cycles.samples=32
scene.cycles.use_denoising=False
scene.render.threads_mode='FIXED'
scene.render.threads=4
scene.render.resolution_x=144
scene.render.resolution_y=144
scene.render.resolution_percentage=100
scene.render.film_transparent=True
scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGBA'
scene.view_settings.view_transform='AgX'
scene.view_settings.exposure=1.55
# Bright game-scale color without touching the actual scene lighting or geometry.
scene.use_nodes=True
tree=scene.node_tree
tree.nodes.clear()
layers=tree.nodes.new('CompositorNodeRLayers')
grade=tree.nodes.new('CompositorNodeHueSat')
grade.label='Dot vivid preview'
grade.inputs['Saturation'].default_value=1.43
output=tree.nodes.new('CompositorNodeComposite')
tree.links.new(layers.outputs['Image'],grade.inputs['Image'])
tree.links.new(grade.outputs['Image'],output.inputs['Image'])
positions={'down':(0,-7,4.35),'left':(-6.2,-3.2,4.35),'right':(6.2,-3.2,4.35),'up':(0,7,4.35)}
aim(camera,(0,0,1.23))
bpy.ops.wm.save_as_mainfile(filepath=str(out/'dot-sprout.blend'))
for face,loc in positions.items():
    camera.location=loc
    aim(camera,(0,0,1.23))
    scene.render.filepath=str(out/(face+'.png'))
    bpy.ops.render.render(write_still=True)
deps=bpy.context.evaluated_depsgraph_get()
tris=0
for obj in scene.objects:
    if obj.type!='MESH': continue
    mesh=obj.evaluated_get(deps).to_mesh()
    mesh.calc_loop_triangles()
    tris+=len(mesh.loop_triangles)
    obj.evaluated_get(deps).to_mesh_clear()
print('DCC_TRIANGLES',tris)
