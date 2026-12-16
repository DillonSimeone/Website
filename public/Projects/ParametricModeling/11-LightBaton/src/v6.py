"""Replace the mirror shot in the editable Blender scene."""
import os,sys,bpy as b,numpy as np
sys.path.insert(0,os.path.abspath('src'))
import mirror as m
s=b.context.scene
prefs=b.context.preferences.addons['cycles'].preferences
prefs.compute_device_type='OPTIX'
for d in prefs.get_devices_for_type('OPTIX'):d.use=d.type=='OPTIX'
s.cycles.device='GPU'
s.frame_set(744)
root=next(o for o in s.objects if o.name.endswith(' / 1') and o.type=='EMPTY')
lamp=next(o.data for o in root.children if o.type=='LIGHT')
bank=b.data.objects['Mirror lift']
print('bank',len(bank.children),root.name)
def key(o,prop,v,f):
    setattr(o,prop,v)
    o.keyframe_insert(prop,frame=f)
def read(im):
    w,h=im.size
    a=np.empty(w*h*4,np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(h,w,4)
def store(matname,name,a):
    im=b.data.images.new(name,a.shape[1],a.shape[0],float_buffer=True)
    im.colorspace_settings.name='Non-Color'
    im.pixels.foreach_set(a.ravel())
    im.pack()
    tree=b.data.materials[matname].node_tree
    texture=next(n for n in tree.nodes if n.type=='TEX_IMAGE')
    texture.image=im
    return tree
handle=read(b.data.images['WS2812B 0'])
assert handle.shape==(1297,608,4)
assert handle[489,:,:3].max()>.1
receiver=np.zeros((1297,74*8,4),np.float32)
receiver[:,:,3]=1
trace=m.frames()
for f,(ms,energy,target,charge,n,nr,hue) in trace.items():
    # Pull back slightly for the full reach of the longer swings.
    w=np.clip(min((f-744)/36,(983-f)/24),0.,1.)
    key(s.camera.data,'lens',34-3.5*w*w*(3-2*w),f)
    p,r,a,beta=m.pose(f)
    key(root,'location',p,f)
    key(root,'rotation_euler',(beta,a,0),f)
    hp=m.pixels(n,hue,76)
    rp=m.pixels(nr,hue,74)
    for k in range(8):
        gain=.59+.41*np.sin(np.pi*(k+.5)/8)**2
        handle[f,k::8,:3]=hp*gain
        receiver[f,k::8,:3]=rp*gain
    rgb=hp.sum(0)
    key(lamp,'color',rgb/max(.001,max(rgb)),f)
    key(lamp,'energy',n*.175,f)
store('PETG diffuser 0','Handle WS2812B 76',handle)
tree=store('PETG diffuser 9','ESP-NOW follower 74',receiver)
# Every column has its own complete bottom-to-top 74-address run.
for obj in bank.children:
    mesh=obj.data
    uv=mesh.uv_layers.active.data
    for j,loop in enumerate(mesh.loops):
        uv[j].uv=((mesh.vertices[loop.vertex_index].co.z+1)*.5,0)
for k in tree.animation_data.action.fcurves:
    for pt in k.keyframe_points:pt.co.y=2.2
s.frame_set(1)
b.context.preferences.filepaths.save_version=0
b.ops.wm.save_as_mainfile(filepath=os.path.abspath('Version6.blend'),compress=True)
s.render.use_sequencer=False
if 'proof' in sys.argv:
    for f in (780,789,824,859,868,896,943,979):
        s.frame_set(f)
        s.render.filepath=os.path.abspath('mirror%d.png'%f)
        b.ops.render.render(write_still=True)
else:
    s.frame_start=m.FIRST
    s.frame_end=m.LAST
    s.render.image_settings.file_format='FFMPEG'
    s.render.ffmpeg.format='MPEG4'
    s.render.ffmpeg.codec='H264'
    s.render.ffmpeg.constant_rate_factor='HIGH'
    s.render.filepath='//Mirror6.mp4'
    b.ops.render.render(animation=True)
