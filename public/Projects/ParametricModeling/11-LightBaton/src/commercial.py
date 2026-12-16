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
s.cycles.samples=4
s.cycles.denoiser='OPTIX'
s.cycles.max_bounces=3
s.cycles.use_denoising=True
s.render.use_persistent_data=True
s.render.resolution_x,s.render.resolution_y,s.render.resolution_percentage=1280,720,100
s.render.fps=24
s.frame_end=1056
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
make((-1.85,0,.72),(.8,1.9,.07),black)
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
key(table,'location',(0,0,0),258)
key(table,'location',(0,0,-1),293)
b.ops.object.camera_add()
cam=s.camera=b.context.object
cam.data.lens=36
cam.data.clip_start=.02
for name,a,c in [('cores',122,191),('speed',440,528),('delta',573,718)]:
    card=screen(name,cam,(0,-.224,-1),.8,1540/104)
    for f,v in [(1,True),(a,False),(c,True)]:key(card,'hide_render',v,f)
bars=[]
def inputs(a):return a.node_tree.nodes.get('Principled BSDF').inputs
for j in range(32):
    x=(j-15.5)*.103
    a=mat('Receiver',(.025,.04,.06))
    bar=make((x,3.6,-1),(.051,.04,1.72),a)
    key(bar,'location',(x,3.6,-1),413+j%16)
    key(bar,'location',(x,3.6,1.26),435+j%16)
    bars.append(inputs(a))
# Use the manifold meshes in assembled coordinates. Undo the print-bed flip.
parts=[]
for line in open('meshes.jsonl'):
    name,v,t=json.loads(line)
    kind,num=name.split()
    j=int(num)
    vertices=[]
    for x,y,z in zip(*[iter(v)]*3):
        if name=='tube 2':y,z=-y,-z
        if kind.endswith('Cover'):z+=113
        if kind=='handle':z+=13
        vertices.append((x*.001,y*.001,z*.001-.263))
    mesh=b.data.meshes.new(name)
    mesh.from_pydata(vertices,[],list(zip(*[iter(t)]*3)))
    mesh.update()
    parts.append((kind,j,mesh))
def diffuser():
    a=mat('Opal LED strip',(.13,.16,.21),.13)
    n=a.node_tree
    # Soft periodic bands show emitter spacing under the opal sleeve.
    coord=n.nodes.new('ShaderNodeTexCoord')
    wave=n.nodes.new('ShaderNodeTexWave')
    wave.bands_direction='Z'
    wave.inputs['Scale'].default_value=1.42
    n.links.new(coord.outputs['Generated'],wave.inputs['Vector'])
    mix=n.nodes.new('ShaderNodeMath')
    mix.operation='MULTIPLY_ADD'
    mix.inputs[1].default_value=.34
    mix.inputs[2].default_value=.66
    n.links.new(wave.outputs['Fac'],mix.inputs[0])
    level=n.nodes.new('ShaderNodeMath')
    level.operation='MULTIPLY'
    n.links.new(mix.outputs[0],level.inputs[0])
    n.links.new(level.outputs[0],inputs(a)['Emission Strength'])
    return a,level.inputs[1]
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
    leds=[]
    for kind,j,mesh in parts:
        o=b.data.objects.new(mesh.name,mesh.copy())
        s.collection.objects.link(o)
        o.parent=shell
        a=accent if kind in ('trim','batteryCover','electronicsCover') else black
        if kind=='ring':a=steel
        if kind=='tube':
            a,level=diffuser()
            leds.append((inputs(a)['Emission Color'],level))
        o.data.materials.append(a)
    # Core enters through the open end of the guard. Handle seats last.
    handle=next(o for o in shell.children if o.name.startswith('handle'))
    handle.parent=root
    for obj,start,end in [(core,-.32,0),(shell,.32,0),(handle,-.31,0)]:
        for k in range(3):
            offset=[start,start if obj==handle else end,end][k]
            key(obj,'location',(0,0,offset),192+9*i+[3,16,23][k])
    lamp=light((0,-.06,.12),(.2,.8,1),0,.12,root)
    actors.append((root,leds,lamp,length,width,rng.uniform(0,6)))
def pose(i,t):
    root,_,_,L,w,seed=actors[i]
    sign=2*i-1
    delay=8+i*.375
    lift=ramp((t-delay)/.4)
    rise=ramp((t-delay-.95)/.85)
    tilt=pi/2
    pos=Vector((0,1.55+.18*i,.8+.044*w+.19*lift))
    roll=0
    if t<11.8:
        theta=(i-2.5)*.157
        pos=pos.lerp(Vector((2.25*sin(theta),2.25*cos(theta),1.41)),rise)
        pos.z+=.12*sin(pi*rise)
        tilt*=1-rise
    else:
        # One full lap around a fixed camera. Stagger entry and return.
        q=ramp((t-11.8-(5-i)*.49)/1.95)
        phase=(i-2.5)*.157+2*pi*q
        pos=Vector((2.25*sin(phase),2.25*cos(phase),1.41+.13*sin(q*pi*6+seed)*sin(pi*q)))
        tilt=.39*sin(q*19+seed)*sin(pi*q)
    if t>=16.2 and i:
        dt=t-16.2
        floor=.043*w
        hit=m.sqrt(2*(1.41-floor)/9.81)
        pos.x+=((i-2.7)*.455-pos.x)*ramp(dt/.56)
        pos.y+=(1.45+.283*i-pos.y)*ramp(dt/.56)
        pos.z=max(floor,1.41-4.905*dt*dt)
        tilt=pi/2*ramp(dt/(hit*.83))
        if dt>hit:
            u=dt-hit
            pos.z=floor+max(0,1.57*u-4.905*u*u,.64*(u-.32)-4.905*(u-.32)**2)
            travel=(1-m.exp(-2*u))*(.39 if i!=1 else -.16)
            pos.y+=travel
            roll=travel/floor
    if i==0 and t>16.2 or i==1 and t>22:
        pick=ramp((t-(16.2 if not i else 22))/1.3)
        duet=ramp((t-22.7)/1.3)
        solo=.92*sin(4.6*t+seed)+.36*sin(7.21*t)+.21*cos(2.45*t)
        # Asymmetric strokes with a shared tip contact and independent recovery.
        hit=min([24.62,25.91,27.54,28.6,29.78],key=lambda h:abs(h-t))
        d=t-hit
        swing=1-ramp(abs(d)/(.42+.07*sin(hit*4) if d<0 else .31))
        angle=.75*swing-(1-swing)*(.29+.23*sin(6*t+seed))
        x=.48*(1-swing)+(.023+L*.49*sin(.75))*swing
        center=Vector((sign*x,2.07,1.37-L*.49*cos(.75)+.24+.09*sin(4*t+seed)*(1-swing)))
        soloPos=Vector((.31*sin(3*t)+.13*sin(5.3*t),1.93+.12*cos(4*t),1.39+.082*cos(6*t)))
        pos=pos.lerp(soloPos.lerp(center,duet) if not i else center,pick)
        tilt=tilt*(1-pick)+pick*((solo*(1-duet)-angle*sign*duet) if not i else -angle)
        roll*=1-pick
    return pos,tilt,roll
def tip(i,t):
    p,a,r=pose(i,t)
    return p+Vector((sin(a),0,cos(a)))*actors[i][3]*.5
for f in range(1,794):
    t=f/24
    pan=ramp((t-3)/2)
    back=ramp((t-30)/2.3)
    scan=ramp((t-5)/2.8)
    reset=ramp((t-7.6)/1.15)
    high=pan*(1-ramp((t-9.5)/2.2))
    drop=ramp((t-16.2)/.56)*(1-ramp((t-17.42)/1))
    pickup=ramp((t-21.7)/.55)*(1-ramp((t-22.45)/1.04))
    key(cam,'location',(-.5*(1-pan+back)+pan*(-.46+.92*scan)*(1-reset),high*(.83-.73*reset),1.34+high*(1.12-.58*reset)),f)
    key(cam,'rotation_euler',(pi/2-high*(.92-.48*reset)-.51*drop-.45*pickup,0,pi/2*(1-pan+back)),f)
    for i,(root,leds,lamp,L,w,seed) in enumerate(actors):
        pos,angle,roll=pose(i,t)
        key(root,'location',pos,f)
        key(root,'rotation_euler',(0,angle,roll),f)
        speed=(tip(i,t)-tip(i,t-1/24)).length*24
        energy=min(1,speed/2.4) if t>10.9 else 0
        if t>23.8:
            age=min([t-h for h in [24.62,25.91,27.54,28.6,29.78] if h<=t],default=10)
            energy=max(0,1-age/.32)**2 if i<2 else 0
        hue=t*.29+i*.17
        color=colorsys.hsv_to_rgb(hue%1,.97,1)
        for j,(socket,level) in enumerate(leds):
            rgb=colorsys.hsv_to_rgb((hue-j*.086)%1,.97,1)
            key(socket,'default_value',(*rgb,1),f)
            key(level,'default_value',energy*(2.7+1.2*sin(15*t-j*1.4)),f)
        key(lamp,'energy',energy*9,f)
        key(lamp,'color',color,f)
        if i<2 and f>=410:
            if i==1 and t<23.8:continue
            group=bars if t<23.8 else bars[16*i:16*i+16]
            for k,bar in enumerate(group):
                key(bar['Emission Color'],'default_value',(*color,1),f)
                key(bar['Emission Strength'],'default_value',max(0,min(1,energy*17-abs(k%16-7.5)*2))*1.45,f)
s.render.image_settings.file_format='PNG'
s.render.filepath='//frames/'
b.context.preferences.filepaths.save_version=0
b.ops.wm.save_as_mainfile(filepath=os.path.abspath('Commercial.blend'))
if 'proof' in sys.argv:
    for f in (36,124,187,217,270,334,411,489,541,591,615,790):
        s.frame_set(f)
        s.render.filepath=os.path.abspath('shot%d.png'%f)
        b.ops.render.render(write_still=True)
else:
    s.frame_end=793
    s.render.image_settings.file_format='FFMPEG'
    s.render.ffmpeg.format='MPEG4'
    s.render.ffmpeg.codec='H264'
    s.render.ffmpeg.constant_rate_factor='HIGH'
    s.render.filepath='//Sequence.mp4'
    b.ops.render.render(animation=True)
