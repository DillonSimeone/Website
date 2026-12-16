"""Animated CAD variants and one-shot motion cues at 24 fps."""
from motion4 import ease,phase,rainbow,rot,axis
import motion4 as old
import numpy as np
from math import sin,cos,pi
import json,random,subprocess
end=1296
strikes=[v+120 for v in old.strikes]
duel=[v+120 for v in old.duel]
lengths=[440,406,332,460,365,424]
def parts(i):
    text=subprocess.check_output(['node','src/check.mjs','--meshes','--length='+str(lengths[i])],text=True)
    result=[]
    for line in text.splitlines():
        name,v,t=json.loads(line)
        kind,num=name.split()
        a=np.array(v).reshape(-1,3)
        if name=='tube 2':a[:,1:]*=-1
        if kind.endswith('Cover'):a[:,2]+=113
        if kind=='handle':a[:,2]+=13
        a[:,2]-=263
        result.append((kind,int(num),a*.001,np.array(t).reshape(-1,3)))
    return result
models=[parts(i) for i in range(6)]
points=[np.concatenate([v for _,_,v,_ in group]) for group in models]
def shift(i):return (lengths[i]-304.8)*.0005
def offset(kind,j,i,f):
    t=f-i*3
    xyz,angle,r=old.offset(kind,j,i,f)
    xyz[2]-=shift(i)
    if kind=='handle':
        xyz[2]-=.30*(1-ease(t,190,218))
    elif kind=='guard' or kind.endswith('Cover'):
        xyz[2]-=.45*(1-ease(t,193,226))+.246*(1-ease(t,187,211))
    elif kind=='core':
        xyz[0]-=.00208*(1-ease(t,178,187))
    else:
        xyz[2]+=(lengths[i]-304.8)*.001*(1-ease(t,193,226))
        xyz[2]+=.059*(j+int(kind=='tube'))*(1-ease(t,187,204))
    return xyz,angle,r
# Randomized permutation with repeatable timing and a dark gap between strokes.
rng=random.Random(510)
order=rng.sample([20,40,60,100],4)
cues=[]
start=396
for strength in order+[rng.choice([40,60])]:
    finish=start+13
    cues.append((start,finish,strength))
    start=finish+int(strength*.4)+7
def staged(i,f):
    pos=np.array([old.lanes[i]*.427,2.58+.16*(i%2)*ease(f,396,409),1.32])
    a=b=0
    for n,(begin,finish,k) in enumerate(cues):
        # Alternate end positions. No movement while the energy drains.
        q=ease(f,begin,finish)
        if not q:continue
        mode=(i+n)%6
        sign=(-1)**(i+n//2)
        size=.34+.66*k/100
        if mode==0:a=sign*.55*size*q+(1-q)*a
        elif mode==1:b=sign*1.03*size*q+(1-q)*b
        elif mode==2:pos[2]+=(1.32+.225*size-pos[2])*q
        elif mode==3:pos[2]+=(1.32-.24*size-pos[2])*q
        elif mode==4:
            pos[1]+=.31*sign*size*q
            b=sign*.65*size*q+(1-q)*b
        else:
            a=sign*.41*size*q+(1-q)*a
            b=-sign*.49*size*q+(1-q)*b
        if mode not in (0,5):a*=1-q
        if mode not in (1,4,5):b*=1-q
    return pos,a,b
def state(i,f):
    if 396<=f<623:
        p,a,b=staged(i,f)
        v=ease(f,596,623)
        pos,u,w=old.state(i,503)
        return p*(1-v)+pos*v,a*(1-v)+u*v,b*(1-v)+w*v
    g=f if f<396 else f-120
    v=old.state(i,g)
    if v is None:return None
    p,a,b=v
    if g<350:
        p[0]=-.27*(1-ease(f,189+3*i,225+3*i))
        p[2]=.8253+(.4947)*ease(f,189+3*i,225+3*i)
    if 350<=g<396:p[2]=1.32
    if 864<=g<984:
        cloud=(points[i]-[0,0,shift(i)])@rot(a,b).T
        nearest=min(abs(f-h) for h in strikes)
        p[2]=.8-cloud[:,2].min()+.42*min(1,nearest/11)**.85
    if 984<=g<1135:
        side=i*2-1
        h=min(duel,key=lambda x:abs(f-x))
        k=max(0,1-abs(h-f)/11)
        cloud=(points[i]-[0,0,shift(i)])@rot(a,b).T
        tip=cloud[np.argmax(-side*cloud[:,0])]
        p=np.array([side*(abs(tip[0])+.39*(1-k)),2.11,1.57+.09*sin(h-120)])-np.array([0,tip[1],tip[2]])*k
        p[2]-=.23*(1-k)
    return p,a,b
def simulate(i):
    original=old.simulate(i)
    packed=np.zeros((end+1,76,3),np.float32)
    packed[:396]=original[:396]
    packed[623:]=original[503:]
    e=0
    for f in range(396,623):
        mag=6+240/26 if 597<=f<=622 else 0
        for begin,finish,k in cues:
            if begin<f<=finish:
                mag=6+240*(k/100)/(finish-begin)
        e=min(1,max(0,e+(.1*mag-.6)/24))
        for j in range(int(e*76+1e-6)):
            packed[f,j]=rainbow((int((f-1)*1000/480)+i*71+2*j)%256)
    return packed
if __name__=='__main__':
    print(cues)
    data=simulate(0)
    for a,b,k in cues:print(k, np.count_nonzero(data[b].max(1)),np.count_nonzero(data[b+int(k*.4)+2].max(1)))
