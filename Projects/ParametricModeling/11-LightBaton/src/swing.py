import bpy as b, math as m, os
from mathutils import Vector
s=b.context.scene
b.ops.wm.read_factory_settings(use_empty=True)
s=b.context.scene
s.render.engine='CYCLES'
s.cycles.samples=4
s.cycles.max_bounces=4
s.cycles.use_denoising=True
s.render.resolution_x,s.render.resolution_y,s.render.resolution_percentage=640,360,100
s.render.fps=15
s.frame_end=120
def empty(parent=None):
    o=b.data.objects.new('Pivot',None)
    s.collection.objects.link(o)
    o.parent=parent
    return o
root=empty()
def part(r,h,z,color,parent=root,glow=False):
    b.ops.mesh.primitive_cylinder_add(vertices=48,radius=r,depth=h)
    o=b.context.object
    o.parent=parent
    o.location.z=z
    mat=b.data.materials.new('Finish')
    mat.use_nodes=True
    p=mat.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*color,1)
    p.inputs['Metallic'].default_value=.45
    if glow:p.inputs['Emission Color'].default_value=(*color,1)
    o.data.materials.append(mat)
    bevel=o.modifiers.new('Edge','BEVEL')
    bevel.width=.0007
    bevel.segments=2
    return o,p.inputs['Emission Strength']
dark=(.035,.05,.08)
part(.016, .113,0,dark)
for i in range(9):part(.017,.004,i*.011-.045,(.12,.15,.2))
lights=[]
for i in range(4):
    g=empty(root)
    for f,d in [(1,.069*(i+1)),(15+i*9,0),(21+i*9,0)]:
        g.location.z=d
        g.rotation_euler.z=.35 if f<=15+i*9 else 0
        g.keyframe_insert('location',frame=f)
        g.keyframe_insert('rotation_euler',frame=f)
    if not i:
        part(.023,.115,.114,dark,g)
        part(.024,.014,.135,(.25,.13,.06),g)
        continue
    z=.1715+(i-1)*.1016
    part(.022,.008,z+.004,dark,g)
    part(.020,.0936,z+.054,dark,g)
    for j in range(8):
        c=(.02,.52,1) if i!=3 else (.48,.05,1)
        o,e=part(.0204,.010,z+.014+j*.0115,c,g,True)
        lights.append(e)
    b.ops.object.light_add(type='POINT')
    l=b.context.object
    l.parent=g
    l.location=(0,-.032,z+.05)
    l.data.color=c
    l.data.shadow_soft_size=.055
    g['lamp']=l
    globals()['lamp'+str(i)]=l
for loc,rot in [((0,0,-.13),0),((0,.24,0),m.pi/2)]:
    b.ops.mesh.primitive_plane_add(size=5,location=loc,rotation=(rot,0,0))
    mat=b.data.materials.new('Slate')
    mat.diffuse_color=(.09,.11,.15,1)
    b.context.object.data.materials.append(mat)
b.ops.object.light_add(type='AREA',location=(0,-.35,.86))
a=b.context.object
a.data.energy=6
a.data.size=.55
b.ops.object.camera_add(location=(0,-1.18,.57))
s.camera=b.context.object
s.camera.data.lens=39
energy=0
for f in range(1,121):
    t=max(0,f-49)*.143
    angle=1.17*m.sin(t)
    energy+=((abs(m.cos(t)) if t else 0)-energy)*.38
    root.rotation_euler.y=angle
    root.keyframe_insert('rotation_euler',frame=f)
    for j,e in enumerate(lights):
        e.default_value=.22+7*max(0,min(1,energy*26-j))
        e.keyframe_insert('default_value',frame=f)
    for i in range(1,4):
        l=globals()['lamp'+str(i)]
        l.data.energy=2*max(0,min(1,energy*3-i+1))
        l.data.keyframe_insert('energy',frame=f)
    target=Vector((0,0,.34-.19*min(1,(f-1)/50)))
    s.camera.rotation_euler=(target-s.camera.location).to_track_quat('-Z','Y').to_euler()
    s.camera.keyframe_insert('rotation_euler',frame=f)
s.render.image_settings.file_format='FFMPEG'
s.render.ffmpeg.format='MPEG4'
s.render.ffmpeg.codec='H264'
s.render.filepath='//Swing.mp4'
b.ops.wm.save_as_mainfile(filepath=os.path.abspath('Swing.blend'))
b.ops.render.render(animation=True)
