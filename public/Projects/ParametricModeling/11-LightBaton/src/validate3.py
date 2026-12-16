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
    return np.array([[curves.find(prop,index=i).evaluate(f) for i in range(3)] for f in range(1,992)])
def matrix(o):
    return np.array([Euler(tuple(row),o.rotation_mode).to_matrix() for row in tracks(o,'rotation_euler')])
def cloud(o):
    return np.array([tuple(o.matrix_local@v.co) for v in o.data.vertices])
s.frame_set(1)
bounds=[[] for _ in range(992)]
errors=[]
for i,root in enumerate(roots):
    pos=tracks(root,'location')
    rot=matrix(root)
    groups=[(tracks(g,'location'),np.concatenate([cloud(c) for c in g.children if c.type=='MESH'])) for g in root.children if g.type=='EMPTY']
    for f in range(1,992):
        if 264<=f<348 or 594<=f<840 and i>0 or f>=840 and i>1:continue
        mesh=np.concatenate([vertices+translation[f-1] for translation,vertices in groups])
        world=(mesh*np.array(root.scale))@rot[f-1].T+pos[f-1]
        lo,hi=world.min(0),world.max(0)
        base=.8 if f<264 or 720<=f<840 else 0
        if lo[2]<base-.000005:errors.append(('floor or table',f,i,lo[2]-base))
        for name,low,high in [('desk',[-2.08,-.95,.685],[-1.62,.95,.755]),
                              ('screen',[-1.885,-.675,.95],[-1.8,.675,1.73]),
                              ('stand',[-1.94,-.05,.63],[-1.86,.05,1.05])]:
            if np.all(np.minimum(hi,high)-np.maximum(lo,low)>.000005):
                inside=np.all((world>np.array(low))&(world<np.array(high)),axis=1)
                print('bounds overlap',name,f,i,lo,hi,'inside vertices',inside.sum())
                errors.append((name,f,i))
        if np.abs(world[:,:2]).max()>3.5:errors.append(('wall',f,i))
        for j,a,c in bounds[f]:
            if np.all(np.minimum(hi,c)-np.maximum(lo,a)>.000005):errors.append(('overlap',f,i,j))
        bounds[f].append((i,lo,hi))
for f in [742,772,806,832]:
    print('table clearance mm',f,(bounds[f][0][1][2]-.8)*1000)
for f in [863,891,926,951,976]:
    print('duel gap mm',f,(bounds[f][1][1][0]-bounds[f][0][2][0])*1000)
print('issues',len(errors),errors[:8])
assert not errors
