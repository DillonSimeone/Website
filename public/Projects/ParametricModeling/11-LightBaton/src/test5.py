"""Export actual animation transforms for the solid collision check."""
import motion5 as m
import json,numpy as np
def pose(k,j,i,f):
    xyz,a,r=m.offset(k,j,i,f)
    return [*(xyz*1000),np.degrees(a),r]
def name(k,j):return k+str(j)
with open('offsets5.json','w') as out:
    json.dump([[f,i,m.lengths[i],{name(k,j):pose(k,j,i,f) for k,j in m.old.rest}]
               for i in range(6) for f in range(178,341)],out)
for k in ['guard','electronicsCover','batteryCover']:
    copies=[next(v for kind,j,v,_ in group if kind==k) for group in m.models]
    assert all(np.array_equal(v,copies[0]) for v in copies)
    print('identical',k,np.ptp(copies[0],axis=0)*1000)
for i in range(6):
    data=m.simulate(i)
    for start,peak,strength in m.cues:
        lit=np.count_nonzero(data[peak].max(1))
        assert lit==int(76*strength/100)
        assert not data[peak+int(.4*strength)+1].any()
        p,a,b=m.state(i,peak)
        for f in range(peak+1,peak+int(.4*strength)+1):
            q,c,d=m.state(i,f)
            assert np.allclose(p,q) and a==c and b==d
print('PASS all pauses',m.cues)
