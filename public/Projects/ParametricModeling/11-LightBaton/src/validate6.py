"""Check the actual keyed transforms and mesh extents in the saved scene."""
import bpy as b
import numpy as np
from mathutils import Euler
s=b.context.scene
roots=[o for o in s.objects if ' / ' in o.name and o.type=='EMPTY']
roots.sort(key=lambda o:o.name[-1])
assert len(roots)==6
def tracks(o,prop):
    curves=o.animation_data.action.fcurves
    return np.array([[curves.find(prop,index=i).evaluate(f) for i in range(3)] for f in range(1,1256)])
def matrix(o):
    return np.array([Euler(tuple(row),o.rotation_mode).to_matrix() for row in tracks(o,'rotation_euler')])
def cloud(o):
    return np.array([tuple(o.matrix_local@v.co) for v in o.data.vertices])
s.frame_set(1)
bounds=[[] for _ in range(1256)]
errors=[]
dims=[]
for root in roots:
    guard=next(o for o in root.children_recursive if o.get('kind')=='guard')
    dims.append(tuple(round(float(x)*1000,3) for x in guard.dimensions))
print('Housings',dims)
assert len(set(dims))==1
for i,root in enumerate(roots):
    pos=tracks(root,'location')
    rot=matrix(root)
    groups=[]
    for o in root.children_recursive:
        if o.type!='MESH':continue
        vertices=np.array([tuple(v.co) for v in o.data.vertices])
        actions=o.animation_data.action.fcurves
        def curve(prop,j):
            c=actions.find(prop,index=j)
            return np.array([c.evaluate(f) if c else getattr(o,prop)[j] for f in range(1,341)])
        translation=np.stack([curve('location',j) for j in range(3)],axis=1)
        scales=np.stack([curve('scale',j) for j in range(3)],axis=1)
        angles=curve('rotation_euler',2)
        groups.append((vertices,translation,scales,angles))
    for f in range(1,1255):
        if 744<=f<1104 and i>0 or f>=1104 and i>1:continue
        if f<=340:
            mesh=np.concatenate([(v*sc[f-1])@np.array(Euler((0,0,ang[f-1])).to_matrix()).T+tr[f-1] for v,tr,sc,ang in groups])
        world=(mesh*np.array(root.scale))@rot[f-1].T+pos[f-1]
        lo,hi=world.min(0),world.max(0)
        base=.8 if f<391 or 984<=f<1104 else 0
        if lo[2]<base-.000005:errors.append(('floor or table',f,i,lo[2]-base))
        for name,low,high in [('desk',[-2.08,-.95,.685],[-1.62,.95,.755]),
                              ('screen',[-1.885,-.675,.95],[-1.8,.675,1.73]),
                              ('stand',[-1.94,-.05,.63],[-1.86,.05,1.05])]:
            if np.all(np.minimum(hi,high)-np.maximum(lo,low)>.000005):
                inside=np.all((world>np.array(low))&(world<np.array(high)),axis=1)
                print('bounds overlap',name,f,i,lo,hi,'inside vertices',inside.sum())
                errors.append((name,f,i))
        if np.abs(world[:,:2]).max()>3.86:errors.append(('wall',f,i))
        for j,a,c in bounds[f]:
            if np.all(np.minimum(hi,c)-np.maximum(lo,a)>.000005):errors.append(('overlap',f,i,j))
        bounds[f].append((i,lo,hi))
for f in [1006,1036,1070,1096]:
    print('table clearance mm',f,(bounds[f][0][1][2]-.8)*1120)
for f in [1127,1155,1190,1215,1240]:
    print('duel gap mm',f,(bounds[f][1][1][0]-bounds[f][0][2][0])*1120)
print('issues',len(errors),errors[:8])
assert not errors

# The lift uses black pixel samples until actual motion arrives.
import sys,os
sys.path.insert(0,os.path.abspath('src'))
import mirror
atlas=b.data.images['ESP-NOW follower 74']
rgba=np.array(atlas.pixels[:]).reshape(1297,74,8,4)
for f,row in mirror.frames().items():
    assert np.count_nonzero(rgba[f,:,:,:3].max(axis=(1,2)))==row[5]
assert not rgba[744:781,:,:,:3].any()
print('Verified follower LED counts and dark lift')
cam=s.camera
xyz=tracks(cam,'location')[190:260]
angles=tracks(cam,'rotation_euler')[190:260]
for name,v in [('translation',xyz),('rotation',angles)]:
    jump=np.linalg.norm(np.diff(v,axis=0),axis=1)
    print(name,'frame 216 step',jump[24], 'max',jump.max(),'accel',np.abs(np.diff(jump)).max())
    assert np.abs(np.diff(jump)).max()<.012
for root in roots:
    tape=next(o for o in root.children_recursive if o.name.startswith('Serpentine'))
    assert len(tape.data.polygons)==(76*3+4)*6
    addresses=[round(tape.data.uv_layers.active.data[p.loop_start].uv.x*76-.5) for p in tape.data.polygons if p.material_index==2][::6]
    assert addresses==list(range(19))+list(range(37,18,-1))+list(range(38,57))+list(range(75,56,-1))
print('Verified all 456 LED packages and their address order')
