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
s.frame_end=1296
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
make((0,0,-.05),(10,10,.1),slate)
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
make((0,2,.76),(2.42,1.22,.08),black,table)
for x in [-1,1]:make((x,2,.36),(.08,.8,.72),slate,table)
make((0,1.38,.76),(2.4,.01,.009),teal,table)

import sys
sys.path.insert(0,os.path.abspath('src'))
import motion3 as motion
import numpy as np
def inputs(a):return a.node_tree.nodes.get('Principled BSDF').inputs
def show(o,first,last):
    for f,v in [(1,True),(first,False),(last+1,True)]:key(o,'hide_render',v,f)
b.ops.object.camera_add()
cam=s.camera=b.context.object
cam.data.lens=36
cam.data.clip_start=.005
for o in table.children:
    for f,v in [(1,False),(264,True),(720,False),(840,True)]:key(o,'hide_render',v,f)
for o in list(s.objects):
    if o.type=='LIGHT':
        for f,level in [(1,1),(348,.32),(466,.08),(504,.009),(702,.009),(720,.21),(839,.21),(840,0),(990,0),(1010,1)]:
            if f==1:power=o.data.energy
            key(o.data,'energy',power*level,f)
for f,v in [(1,2),(465,.2),(503,.01),(839,.01),(840,0),(990,0),(1010,1)]:
    key(inputs(teal)['Emission Strength'],'default_value',v,f)
# Hide the emissive monitor during dark shots.
for o in [gui,shop]:
    key(o,'hide_render',True,264)
key(shop,'hide_render',False,995)
bars=[]
for j in range(32):
    x=(j-15.5)*.113
    a=mat('Receiver',(.025,.04,.06))
    bar=make((x,3.6,1.17),(.042,.035,1.8),a)
    key(bar,'scale',(.021,.0175,.0001),608+j%16)
    key(bar,'scale',(.021,.0175,.9),630+j%16)
    show(bar,608,990)
    bars.append(inputs(a))
for j in range(26):
    a=mat('Satellite',(.002,.003,.005))
    dot=make(((j-12.5)*.151,3.77,2.24+.14*cos(j)),(.039,.03,.039),a)
    show(dot,840,990)
    bars.append(inputs(a))
parts=[]
for kind,num,vertices,indices in motion.parts:
    mesh=b.data.meshes.new(kind+' '+str(num))
    mesh.from_pydata(vertices.tolist(),[],indices.tolist())
    mesh.update()
    parts.append((kind,num,mesh))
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
    mix.inputs[2].default_value=inputs(material)['Base Color'].default_value
    n.links.new(grain.outputs[0],mix.inputs[0])
    n.links.new(mix.outputs[0],inputs(material)['Base Color'])
def strip(i,data):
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
    inputs(a)['Emission Strength'].default_value=8
    inputs(a)['Transmission Weight'].default_value=.23
    inputs(a)['Roughness'].default_value=.48
    return a
def mapstrip(mesh,j):
    uv=mesh.uv_layers.new()
    for face in mesh.polygons:
        x,y,_=face.center
        lane=round(m.atan2(y,x)/(pi/2))%4
        for index in face.loop_indices:
            z=mesh.vertices[mesh.loops[index].vertex_index].co.z
            step=min(18.5,max(.5,(z+.031)/.301*19))
            if lane%2:step=19-step
            uv.data[index].uv=((19*lane+step)/76,0)
actors=[]
rng=random.Random(27)
for i,(finish,length,width) in enumerate(zip([steel,pvc,wood,bamboo,steel,wood],[.72,.68,.56,.81,.62,.75],[1.24,1.11,.96,1.38,1.04,1.18])):
    root=empty(finish.name+' / '+str(i+1))
    root.rotation_mode='ZYX'
    root.scale=(width,width,length/.54)
    shell=empty('Sleeve stack',root)
    core=empty('Core',root)
    make((0,0,.006),(.026,.026,.511),finish,core,True)
    if finish==bamboo:
        for z in [-.2,-.05,.1,.22]:make((0,0,z),(.0269,.0269,.007),wood,core,True)
    accent=mat('Anodised',colorsys.hsv_to_rgb(i/6,.69,.31),.56)

    data=motion.simulate(i)
    sleeve=strip(i,data)
    for kind,j,mesh in parts:
        o=b.data.objects.new(mesh.name,mesh.copy())
        s.collection.objects.link(o)
        o.parent=shell
        a=accent if kind in ('trim','batteryCover','electronicsCover') else black
        if kind=='ring':a=steel
        if kind=='tube':
            a=sleeve
            mapstrip(o.data,j)
        if kind=='handle':o.parent=core
        o.data.materials.append(a)
    root.rotation_mode='ZYX'
    lamp=light((0,-.067,.12),(.2,.8,1),0,.12,root)
    actors.append((root,core,shell,lamp,data))
# Separate macro stage, with the flex of the socket during insertion.
macro=empty('Bayonet detail')
macro.location=(0,1.9,1.26)
macro.rotation_euler.z=-2.36
flex=empty('Socket',macro)
gold=mat('Titanium',(.85,.41,.11),.78)
violet=mat('Indigo',(.13,.09,.52),.24)
for kind,j,mesh in parts:
    if j!=1 or kind not in ('tube','ring','trim'):continue
    o=b.data.objects.new('Detail '+kind,mesh.copy())
    s.collection.objects.link(o)
    o.parent=macro if kind=='ring' else flex
    o.data.materials.append({'ring':gold,'tube':slate,'trim':violet}[kind])
    show(o,264,347)
spot=light((.035,1.825,1.36),(.66,.9,1),0,.04)
for f,val in [(263,0),(264,.38),(347,.38),(348,0)]:key(spot,'energy',val,f)
for f in range(264,348):
    offset=.024*(1-ramp((f-278)/32))
    key(flex,'location',(0,0,offset),f)
    key(flex,'rotation_euler',(0,0,-pi/8*(1-ramp((f-312)/22))),f)
    radial=1+.009*ramp((f-276)/10)*(1-ramp((f-333)/6))
    key(flex,'scale',(radial,radial,1),f)
for i,(root,core,shell,lamp,data) in enumerate(actors):
    for o in list(root.children_recursive):
        if o.type=='MESH':
            for f in [1,264,348,594,720,840,991]:
                key(o,'hide_render',264<=f<348 or motion.state(i,f) is None,f)
    for f in range(1,265):
        s1,c1=motion.assembly(i,f)
        key(shell,'location',(0,0,s1),f)
        key(core,'location',(0,0,c1),f)
    for f in range(1,992):
        pose=motion.state(i,f)
        if pose is not None and not 264<=f<348:
            pos,a,beta=pose
            key(root,'location',pos,f)
            key(root,'rotation_euler',(beta,a,0),f)
        values=data[f]
        rgb=values.sum(0)
        count=np.count_nonzero(values.max(1))
        key(lamp,'energy',0 if 264<=f<348 else count*.175,f)
        key(lamp,'color',rgb/max(.001,max(rgb)),f)
for f in range(1,1033):
    t=f/24
    pan=ramp((t-3)/2)
    scan=ramp((t-5)/2.8)
    reset=ramp((t-7.6)/1.15)
    high=pan*(1-ramp((t-10)/1.8))
    loc=(-.5*(1-pan)+pan*(-.46+.92*scan)*(1-reset),high*(.83-.73*reset),1.34+high*(1.12-.58*reset))
    angle=(pi/2-high*(.92-.48*reset),0,pi/2*(1-pan))
    lens=36
    if 264<=f<348:
        loc=(.024*sin((f-295)*.043),1.797,1.349)
        angle=(Vector((0,1.9,1.337))-Vector(loc)).to_track_quat('-Z','Y').to_euler()
        lens=42
    elif f>=348:
        loc=(0,0,1.34)
        lens=24+10*ramp((f-480)/36)
        angle=(pi/2,0,0)
        if 720<=f<840:
            loc=(0,.45,1.29)
            angle=(pi/2-.068,0,0)
        if f>=991:
            v=ramp((f-991)/40)
            loc=(-.5*v,0,1.34)
            angle=(pi/2,0,pi/2*v)
    key(cam,'location',loc,f)
    key(cam,'rotation_euler',angle,f)
    key(cam.data,'lens',lens,f)
    if 607<=f<=991:
        for k,bar in enumerate(bars):
            actor=1 if f>=840 and (16<=k<32 or k>=45) else 0
            data=actors[actor][-1][f-(k%5 if k>=32 and f>=840 else 0)]
            index=int(abs(k%16-7.5)*9.6) if k<32 else (k*7)%76
            key(bar['Emission Color'],'default_value',(*data[index],1),f)
            key(bar['Emission Strength'],'default_value',(1.2 if f>=720 else 2) if k<32 else 12,f)
s.render.image_settings.file_format='PNG'
b.context.preferences.filepaths.save_version=0
s.render.filepath='//v3frames/'
b.ops.wm.save_as_mainfile(filepath=os.path.abspath('Version3.blend'))
if 'proof' in sys.argv:
    for f in (235,271,298,333,370,421,508,557,659,742,863,923):
        s.frame_set(f)
        s.render.filepath=os.path.abspath('check%d.png'%f)
        b.ops.render.render(write_still=True)
else:
    s.frame_end=1032
    s.render.image_settings.file_format='FFMPEG'
    s.render.ffmpeg.format='MPEG4'
    s.render.ffmpeg.codec='H264'
    s.render.ffmpeg.constant_rate_factor='HIGH'
    s.render.filepath='//Sequence3.mp4'
    b.ops.render.render(animation=True)
