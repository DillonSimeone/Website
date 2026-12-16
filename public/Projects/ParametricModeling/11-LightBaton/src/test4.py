import motion4 as m, json,numpy as np
with open('offsets.json','w') as out:
    def pose(k,j,i,f):
        xyz,a,r=m.offset(k,j,i,f)
        return [*(xyz*1000),np.degrees(a),r]
    json.dump([[f,i,{k+str(j):pose(k,j,i,f) for k,j in m.rest}] for i in [0,5] for f in range(178,341)],out)
for f in range(1,1135):
    seen=[]
    for i in range(6):
        v=m.state(i,f)
        if v is None:continue
        p,a,b=v
        if f<350:
            clouds=[]
            for k,j,verts,_ in m.parts:
                xyz,u,r=m.offset(k,j,i,f)
                x,y,z=verts.T
                clouds.append(np.column_stack(((x*np.cos(u)-y*np.sin(u))*r,(x*np.sin(u)+y*np.cos(u))*r,z))+xyz)
            mesh=np.concatenate(clouds)
        else:mesh=m.points
        world=(mesh*m.scale(i))@m.rot(a,b).T+p
        lo,hi=world.min(0),world.max(0)
        if lo[2]<(.8 if f<=350 or 864<=f<984 else 0)-.00001:raise AssertionError(('floor',f,i,lo[2]))
        for j,l,h in seen:
            if np.all(np.minimum(hi,h)-np.maximum(lo,l)>1e-5):raise AssertionError(('pair',f,i,j))
        seen.append((i,lo,hi))

data=m.simulate(0)
lit=np.count_nonzero(data.max(axis=2),axis=1)
for start,stop,count in [(391,396,0),(412,428,15),(450,464,46),(489,503,76),
                         (666,687,15),(711,725,46),(750,768,76)]:
    assert np.all(lit[start:stop+1]==count)
    print('frames',start,stop,'active',count)
assert lit[801:850].min()==31 and lit[801:850].max()==45
angles=[m.state(0,f)[1] for f in range(801,850)]
assert np.all(np.diff(angles)>0)
print('Sweep duration',48/24,'s. Lit range',lit[801:850].min(),lit[801:850].max())
