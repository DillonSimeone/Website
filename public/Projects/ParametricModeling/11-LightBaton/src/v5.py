import bpy as b, math as m, os,sys
from math import sin,cos,pi
from mathutils import Vector
b.ops.wm.read_factory_settings(use_empty=True)
s=b.context.scene
s.render.engine='CYCLES'
prefs=b.context.preferences.addons['cycles'].preferences
prefs.compute_device_type='OPTIX'
for device in prefs.get_devices_for_type('OPTIX'):device.use=device.type=='OPTIX'
s.cycles.device='GPU'
s.cycles.samples=3
s.cycles.denoiser='OPTIX'
s.cycles.max_bounces=3
s.cycles.use_denoising=True
s.render.use_persistent_data=True
s.render.resolution_x,s.render.resolution_y,s.render.resolution_percentage=1280,720,100
s.render.fps=24
s.frame_end=1560
s.view_settings.view_transform='AgX'
def empty(name,parent=None):
    o=b.data.objects.new(name,None)
    s.collection.objects.link(o)
    o.parent=parent
    return o
def mat(name,color,metal=0,glow=0):
    a=b.data.materials.new(name)
    a.use_nodes=True
    p=a.node_tree.nodes.get('Principled BSDF')
    for key,val in [('Base Color',(*color,1)),('Metallic',metal),('Roughness',.32),('Emission Color',(*color,1)),('Emission Strength',glow)]:
        p.inputs[key].default_value=val
    return a
def make(loc,size,material,parent=None,round=False):
    if round:b.ops.mesh.primitive_cylinder_add(vertices=48,radius=1,depth=2)
    else:b.ops.mesh.primitive_cube_add()
    o=b.context.object
    o.parent=parent
    o.location=loc
    o.scale=Vector(size)*.5
    o.data.materials.append(material)
    return o
def screen(name,parent,pos,width,ratio):
    b.ops.mesh.primitive_plane_add()
    o=b.context.object
    o.parent=parent
    o.location=pos
    o.scale=(width/2,width/ratio/2,1)
    a=mat(name,(0,0,0),0,1.6)
    n=a.node_tree
    tex=n.nodes.new('ShaderNodeTexImage')
    if name=='Configurator':
        tex.image=b.data.images.load(os.path.abspath('Configurator.mp4'))
        tex.image.filepath='//Configurator.mp4'
        tex.image_user.frame_duration=72
        tex.image_user.use_auto_refresh=True
    else:
        tex.image=b.data.images.load(os.path.abspath(name+'.png'))
        tex.image.pack()
    n.links.new(tex.outputs[0],n.nodes.get('Principled BSDF').inputs['Emission Color'])
    o.data.materials.append(a)
    o.visible_shadow=False
    return o
def light(pos,color,power,size,parent=None):
    b.ops.object.light_add(type='POINT')
    o=b.context.object
    o.parent=parent
    o.location=pos
    o.data.color=color
    o.data.energy=power
    o.data.shadow_soft_size=size
    return o.data
def key(obj,prop,value,f):
    setattr(obj,prop,value)
    obj.keyframe_insert(prop,frame=f)
def ramp(x):
    x=max(0,min(1,x))
    return x*x*(3-2*x)
slate=mat('Basalt',(.045,.065,.105),.28)
black=mat('Graphite',(.023,.032,.05),.55)
steel=mat('Brushed steel',(.52,.6,.7),.88)
teal=mat('Guide',(.015,.4,.65),0,2)
# Lift slot behind the stage.
make((0,-.76,-.05),(10,8.48,.1),slate)
make((0,4.29,-.05),(10,1.42,.1),slate)
for i in range(4):
    wall=empty('Studio')
    wall.rotation_euler.z=i*pi/2
    make((0,4,2),(8,.1,4),slate,wall)
    for j in range(-5,6):
        make((j*.72,3.92,2),(.028,.09,4),black,wall)
    make((0,3.89,.1),(8,.02,.012),teal,wall)
light((-1,1,3.2),(.55,.77,1),240,1)
light((2,2.8,2.4),(1,.44,.26),145,.7)
light((0,-2,2),(.2,.36,1),95,1)
display=empty('Console')
display.location=(-1.8,0,1.34)
display.rotation_euler=(pi/2,0,pi/2)
make((0,0,-.045),(1.35,.78,.08),black,display)
make((0,-.5,-.1),(.1,.42,.08),steel,display)
make((-1.85,0,.72),(.46,1.9,.07),black)
gui=screen('Configurator',display,(0,0,0),1.28,16/9)
shop=screen('shop',display,(0,0,-.002),1.28,16/9)
import json,colorsys,random
from mathutils import Euler
key(gui,'hide_render',False,1)
key(gui,'hide_render',True,180)
table=empty('Retracting display')
make((0,2,.76),(3.7,1.86,.08),black,table)
for x in [-1,1]:make((x,2,.36),(.08,.8,.72),slate,table)
make((0,1.069,.76),(3.69,.01,.009),teal,table)

import sys
sys.path.insert(0,os.path.abspath('src'))
import motion5 as motion
import numpy as np
def inputs(a):return a.node_tree.nodes.get('Principled BSDF').inputs
def show(o,first,last):
    for f,v in [(1,True),(first,False),(last+1,True)]:key(o,'hide_render',v,f)
b.ops.object.camera_add()
cam=s.camera=b.context.object
cam.data.lens=36
cam.data.clip_start=.005

for o in table.children:
    for f,v in [(1,False),(391,True),(984,False),(1104,True)]:key(o,'hide_render',v,f)
key(table,'location',(0,0,0),346)
key(table,'location',(0,0,-.79),390)
key(table,'location',(0,0,0),980)
for o in list(s.objects):
    if o.type=='LIGHT':
        power=o.data.energy
        for f,level in [(1,1),(331,1),(392,1),(608,.28),(661,.012),(740,.05),(770,.2),(786,.08),(983,.06),(984,.21),(1103,.21),(1104,0),(1254,0),(1274,1)]:
            key(o.data,'energy',power*level,f)
for f,v in [(1,2),(610,.15),(665,.01),(1103,.01),(1104,0),(1254,0),(1274,1)]:
    key(inputs(teal)['Emission Strength'],'default_value',v,f)
key(shop,'hide_render',True,182)
key(shop,'hide_render',False,1256)
def cad_parts(i):
    for kind,num,vertices,indices in motion.models[i]:
        mesh=b.data.meshes.new(kind+' '+str(num))
        mesh.from_pydata(vertices.tolist(),[],indices.tolist())
        mesh.update()
        yield kind,num,mesh
wood=mat('Oak',(.56,.21,.046))
bamboo=mat('Bamboo',(.72,.5,.15))
pvc=mat('PVC',(.82,.84,.87))
for material in [wood,bamboo]:
    n=material.node_tree
    coord=n.nodes.new('ShaderNodeTexCoord')
    scale=n.nodes.new('ShaderNodeVectorMath')
    scale.operation='MULTIPLY'
    scale.inputs[1].default_value=(7,7,.46)
    n.links.new(coord.outputs['Generated'],scale.inputs[0])
    grain=n.nodes.new('ShaderNodeTexNoise')
    n.links.new(scale.outputs[0],grain.inputs[0])
    mix=n.nodes.new('ShaderNodeMixRGB')
    mix.inputs[1].default_value=(.16,.042,.008,1)
    mix.inputs[2].default_value=(.94,.82,.29,1) if material==bamboo else inputs(material)['Base Color'].default_value
    n.links.new(grain.outputs[0],mix.inputs[0])
    n.links.new(mix.outputs[0],inputs(material)['Base Color'])
def strip(i,data,mirror=False):
    # A packed time atlas stores 76 independent RGB values per video frame.
    a=mat('PETG diffuser '+str(i),(.18,.24,.32),.12)
    n=a.node_tree
    pixels=np.ones((len(data),76*8,4),np.float32)
    for k in range(8):
        pixels[:,k::8,:3]=data*(.59+.41*sin(pi*(k+.5)/8)**2)
    im=b.data.images.new('WS2812B '+str(i),76*8,len(data),float_buffer=True)
    im.colorspace_settings.name='Non-Color'
    im.pixels.foreach_set(pixels.ravel())
    im.pack()
    tex=n.nodes.new('ShaderNodeTexImage')
    tex.image=im
    uv=n.nodes.new('ShaderNodeSeparateXYZ')
    n.links.new(n.nodes.new('ShaderNodeTexCoord').outputs['UV'],uv.inputs[0])
    vec=n.nodes.new('ShaderNodeCombineXYZ')
    n.links.new(uv.outputs[0],vec.inputs[0])
    vec.inputs[1].driver_add('default_value').driver.expression='(frame+0.5)/'+str(len(data))
    n.links.new(vec.outputs[0],tex.inputs[0])
    n.links.new(tex.outputs[0],inputs(a)['Emission Color'])
    if mirror:
        inputs(a)['Base Color'].default_value=(.17,.23,.29,1)
        for f,v in [(785,0),(786,3.5)]:key(inputs(a)['Emission Strength'],'default_value',v,f)
        return a
    inputs(a)['Emission Strength'].default_value=8
    inputs(a)['Transmission Weight'].default_value=.23
    inputs(a)['Roughness'].default_value=.48
    return a
def mapstrip(mesh,i):
    # One continuous run. Face the first lane toward the front of the room.
    uv=mesh.uv_layers.new()
    for face in mesh.polygons:
        x,y,_=face.center
        lane=round(m.atan2(-x,-y)/(pi/2))%4
        for index in face.loop_indices:
            z=mesh.vertices[mesh.loops[index].vertex_index].co.z
            u=min(1,max(0,(z+.032)/(.001*motion.lengths[i]-.010)))
            address=lane*19+.5+18*(1-u if lane%2 else u)
            uv.data[index].uv=(address/76,0)

def tapes(i,parent,led):
    # Combine all four flexible circuit tapes and LED packages in one mesh.
    verts=[]; faces=[]; ids=[]; addresses=[]
    def block(lane,z,w,r,h,d,material,address):
        base=len(verts)
        a=-lane*pi/2
        for dz in (-h/2,h/2):
            for dx,dy in [(-w/2,-d/2),(w/2,-d/2),(w/2,d/2),(-w/2,d/2)]:
                verts.append((dx*cos(a)-(dy-r)*sin(a),dx*sin(a)+(dy-r)*cos(a),z+dz))
        for corners in [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]:
            faces.append(tuple(base+c for c in corners))
            ids.append(material)
            addresses.append(address)
    length=.001*motion.lengths[i]-.012
    for lane in range(4):
        block(lane,-.032+length/2,.009,.01324,length,.00048,0,0)
        for j in range(19):
            z=-.032+length*(j+.5)/19
            address=19*lane+(18-j if lane%2 else j)
            block(lane,z,.0054,.01409,.0054,.00122,1,address)
            block(lane,z,.0042,.01489,.0042,.00038,2,address)
            block(lane,z+.0042,.006,.01355,.0012,.00014,3,address)
    mesh=b.data.meshes.new('Four bonded strips')
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    obj=b.data.objects.new('Serpentine LED run',mesh)
    s.collection.objects.link(obj)
    obj.parent=parent
    for material in [pcb,ceramic,led,gold]:mesh.materials.append(material)
    uv=mesh.uv_layers.new()
    for face,mat_id,address in zip(mesh.polygons,ids,addresses):
        face.material_index=mat_id
        for k in face.loop_indices:uv.data[k].uv=((address+.5)/76,0)
pcb=mat('Flexible PCB',(.021,.042,.045),.16)
ceramic=mat('LED package',(.95,.91,.72))
gold=mat('Titanium',(.85,.41,.11),.78)
violet=mat('Indigo',(.13,.09,.52),.24)
actors=[]
rng=random.Random(27)
for i,finish in enumerate([steel,pvc,wood,bamboo,steel,wood]):
    root=empty(finish.name+' / '+str(i+1))
    root.rotation_mode='ZYX'
    root.scale=(1,1,1)
    shell=empty('Sleeve stack',root)
    core=empty('Core',root)
    span=.001*(motion.lengths[i]+210.5)
    rod=make((0,0,0),(.026,.026,span),finish,core,True)
    rod['center']=span/2-.2495
    accent=mat('Anodised',colorsys.hsv_to_rgb(i/6,.69,.31),.56)

    data=motion.simulate(i)
    sleeve=strip(i,data)
    tapes(i,core,sleeve)
    for kind,j,mesh in cad_parts(i):
        o=b.data.objects.new(mesh.name,mesh.copy())
        s.collection.objects.link(o)
        o.parent=shell
        a=accent if kind in ('trim','batteryCover','electronicsCover') else black
        if kind=='ring':a=steel
        if kind=='tube':
            a=sleeve
            mapstrip(o.data,i)
        if kind=='ring':a=gold
        if kind=='trim' and not i:a=violet
        o['kind']=kind
        o['index']=j
        o.data.materials.append(a)
    root.rotation_mode='ZYX'
    lamp=light((0,-.067,.12),(.2,.8,1),0,.12,root)
    actors.append((root,core,shell,lamp,data))
# The same root and the same socket remain in shot from the layout to the dance.
for i,(root,core,shell,lamp,data) in enumerate(actors):
    for o in root.children_recursive:
        if o.type!='MESH':continue
        kind,j=o.get('kind','core'),o.get('index',0)
        for f in [1,744,984,1104,1255]:
            key(o,'hide_render',motion.state(i,f) is None,f)
        for f in [1,*range(178,341)]:
            offset,angle,r=motion.offset(kind,j,i,f)
            if kind!='core':
                key(o,'rotation_euler',(0,0,angle),f)
                key(o,'scale',(r,r,1),f)
            key(o,'location',offset+(np.array([0,0,o.get("center",0)]) if kind=='core' else 0),f)
    for f in range(1,1256):
        pose=motion.state(i,f)
        if pose is not None:
            pos,a,beta=pose
            key(root,'location',pos,f)
            key(root,'rotation_euler',(beta,a,0),f)
        rgb=data[f].sum(0)
        count=np.count_nonzero(data[f].max(1))
        key(lamp,'energy',count*.175,f)
        key(lamp,'color',rgb/max(.001,max(rgb)),f)
spot=light((-.038,1.434,1.402),(.66,.9,1),0,.045)
for f,val in [(240,0),(279,.67),(347,.67),(373,0)]:key(spot,'energy',val,f)

# Each bank has one column per address, sampled from the same LED atlas.
bank=empty('Mirror lift')
mirror=strip(9,actors[0][-1],True)
for side in [-1,1]:
    for j in range(76):
        o=make((side*(.17+j*.021),3.53,0),(.015,.03,1.64),mirror,bank)
        for uv in o.data.uv_layers.active.data:uv.uv=((j+.5)/76,0)
        show(o,744,983)
key(bank,'location',(0,0,-.84),744)
key(bank,'location',(0,0,1.32),780)
for curve in bank.animation_data.action.fcurves:
    for k in curve.keyframe_points:k.interpolation='BEZIER'
# Staggered pendants. No mirror bank remains in the duel.
rng=random.Random(142)
places=[]
for j in range(36):
    while True:
        y=rng.uniform(2.44,3.65)
        x=rng.uniform(-.52,.52)*y
        z=rng.uniform(1.91,1.41+y*.327)
        if all((x-u)**2+(y-v)**2>.023 for u,v in places):break
    places.append((x,y))
    a=mat('Pendant',(.04,.052,.068))
    size=rng.uniform(.059,.144)
    cube=make((x,y,z),(size,)*3,a)
    cube.rotation_euler.z=rng.random()*pi
    cable=make((x,y,(z+3.9)/2),(.004,.004,3.9-z),black)
    show(cube,1104,1254)
    show(cable,1104,1254)
    for f in range(1104,1256):
        rgb=actors[j%2][-1][f-j%4,j%26]
        key(inputs(a)['Emission Color'],'default_value',(*rgb,1),f)
        key(inputs(a)['Emission Strength'],'default_value',10,f)
for f in range(1,1297):
    t=f/24
    pan=ramp((f-72)/46)
    scan=ramp((f-116)/75)
    reset=ramp((f-184)/54)
    zoom=ramp((f-232)/52)*(1-ramp((f-343)/49))
    lens=36
    loc=Vector((-.5*(1-pan)+pan*(-.61+1.5*scan)*(1-reset),pan*(.89-.84*reset),1.34+pan*(1.39-1.16*reset)))
    if 157<=f<=232:
        focus=ramp((f-157)/38)*(1-ramp((f-204)/28))
        loc.x=loc.x*(1-focus)-.6*focus
    angle=(pi/2-pan*(.91-.78*reset),0,pi/2*(1-pan))
    if f>=207:
        x=.19*ramp((f-349)/43)
        loc=loc.lerp(Vector((-.039,1.435,1.397)),zoom)
        loc.x+=x
        target=Vector((x,1.54,1.32+.06*zoom))
        aim=(target-loc).to_track_quat('-Z','Y').to_euler()
        w=ramp((f-207)/39)
        angle=tuple((1-w)*prev+w*new for prev,new in zip(angle,aim))
        lens=36+7*zoom
    if f>=343:
        q=ramp((f-343)/49)
        loc=Vector((-.039,1.435,1.397)).lerp(Vector((.19,0,1.34)),q)
        target=Vector((0,1.54,1.38)).lerp(Vector((.19,2.58,1.32)),q)
        angle=(target-loc).to_track_quat('-Z','Y').to_euler()
        lens=43-12*q
    if f>=392:
        q=ramp((f-630)/26)
        loc=(.19*(1-q),0,1.34)
        angle=(pi/2,0,0)
        lens=31-6*q+9*ramp((f-709)/36)
    if 984<=f<1104:
        loc=(0,.45,1.29)
        angle=(pi/2-.068,0,0)
    if 1104<=f<1255:
        lens=30
        angle=(pi/2+.079,0,0)
    if f>=1255:
        v=ramp((f-1255)/40)
        loc=(-.5*v,0,1.34)
        angle=(pi/2,0,pi/2*v)
    key(cam,'location',loc,f)
    key(cam,'rotation_euler',angle,f)
    key(cam.data,'lens',lens,f)
s.render.image_settings.file_format='PNG'
b.context.preferences.filepaths.save_version=0
s.render.filepath='//v5frames/'
b.ops.wm.save_as_mainfile(filepath=os.path.abspath('Version5.blend'))
if 'proof' in sys.argv:
    for f in (132,196,216,229,250,284,322,379,409,453,489,549,577,812,945,1127):
        s.frame_set(f)
        s.render.filepath=os.path.abspath('look%d.png'%f)
        b.ops.render.render(write_still=True)
else:
    s.frame_end=1296
    s.render.image_settings.file_format='FFMPEG'
    s.render.ffmpeg.format='MPEG4'
    s.render.ffmpeg.codec='H264'
    s.render.ffmpeg.constant_rate_factor='HIGH'
    s.render.filepath='//Sequence5.mp4'
    b.ops.render.render(animation=True)

