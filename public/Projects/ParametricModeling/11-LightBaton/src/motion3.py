"""Deterministic motion, CAD support points and simulated MPU samples."""
import numpy as np, json, random, math as m
from math import sin,cos,pi
FPS=24
end=1032
strikes=[742,772,806,832]
duel=[863,891,926,951,976]
lengths=[.72,.68,.56,.81,.62,.75]
widths=[1.24,1.11,.96,1.38,1.04,1.18]
parts=[]
for line in open('meshes.jsonl'):
    name,v,t=json.loads(line)
    kind,num=name.split()
    a=np.array(v).reshape(-1,3)
    if name=='tube 2':a[:,1:]*=-1
    if kind.endswith('Cover'):a[:,2]+=113
    if kind=='handle':a[:,2]+=13
    a[:,2]-=263
    parts.append((kind,int(num),a*.001,np.array(t).reshape(-1,3)))
points=np.concatenate([a for _,_,a,_ in parts])
def scale(i):return np.array([widths[i],widths[i],lengths[i]/.54])
def smooth(x):
    x=min(1,max(0,x))
    return x*x*(3-2*x)
def rot(a,b):
    return np.array([[cos(a),0,sin(a)],[sin(a)*sin(b),cos(b),-cos(a)*sin(b)],[-sin(a)*cos(b),sin(b),cos(a)*cos(b)]])
def axis(a,b):return rot(a,b)[:,2]
def support(i,a,b,k,sign):
    return max(points@(rot(a,b)[k]*scale(i)*sign))
def assembly(i,f):
    q=smooth((f-192-i*9)/22)
    return (.33*(1-q),-.31*(1-q))
r=random.Random(714)
phase=[r.uniform(0,6) for i in lengths]
def state(i,f):
    t=f/24
    p=phase[i]
    if f<264:
        lift=smooth((f-191-i*9)/10)
        return np.array([0,1.55+i*.18,.8+.0253*widths[i]+.19*lift]),pi/2,0
    if f<348:return None
    # Staggered angular acceleration, shared slow-down during the hero pass.
    elapsed=t-14.5
    u=min(elapsed,5.5)
    theta=2*pi*(u/5.5+i/6)+.17*sin(p+3*u)*sin(pi*u/5.5)
    theta-=.57*sin(theta)
    radius=2.56+.11*sin(2*t+p)
    a=1.13*sin(7.6*t+p)
    b=.53*cos(7.1*t+p)
    pos=np.array([radius*sin(theta),radius*cos(theta),1.42+.14*cos(t*3+p)])
    if i and f>=480:
        # Continue around the viewer slowly behind the hero.
        d=t-20
        theta+=.14*d+.04*sin(p+2*d)
        pos[:2]=[radius*sin(theta),radius*cos(theta)]
        if f>=538:
            dt=(f-538)/24
            a+=(pi/2-a)*smooth(dt/.42)
            b*=1-smooth(dt/.42)
            ground=widths[i]*.0253
            h=1.42+.14*cos(538/8+p)
            hit=m.sqrt(2*(h-ground)/9.81)
            pos[2]=h-4.905*dt*dt
            if dt>=hit:
                v=dt-hit
                pos[2]=ground+max(0,1.4*v-4.905*v*v,.56*(v-.286)-4.905*(v-.286)**2)
                pos[1]+=.21*(1-m.exp(-4*v))
        if f>=594 and f<840:return None
    if not i and f>=480:
        q=smooth((t-20)/1.23)
        burst=.34+.66*(.5+.5*sin(2.26*t))**.7
        pause=smooth((t-23.4)/.47)*(1-smooth((t-24.7)/.5))
        tilt=burst*(1.43*sin(7.1*t+p)+.49*sin(9.71*t)+.29*sin(3.31*t))
        pitch=.67*sin(5.47*t+p)+.21*cos(6.61*t)
        a=a*(1-q)+tilt*q
        b=b*(1-q)+pitch*q
        hand=np.array([.23*sin(4.3*t)+.14*cos(6.8*t),1.77+.16*sin(t*3.8),1.22+.09*cos(4.2*t)])
        a*=1-pause
        b*=1-pause
        hand=hand*(1-pause)+np.array([.01,1.77,1.19])*pause
        pos=pos*(1-q)+(hand+.165*axis(a,b))*q
    if 720<=f<840:
        if i:return None
        h=min(strikes,key=lambda n:abs(n-f))
        d=abs(f-h)
        # Cusp in tip velocity at exact contact. Use actual lowest CAD vertex.
        a=1.22+.93*max(0,1-d/11)**1.3
        b=.13*sin(4*t)
        gap=.42*min(1,d/11)**.85
        pos=np.array([-.13+.09*sin(3*t),2,.8+support(i,a,b,2,-1)+gap])
    if f>=840:
        if i>1 or f>=991:return None
        h=min(duel,key=lambda n:abs(n-f))
        d=abs(f-h)
        side=2*i-1
        k=max(0,1-d/11)
        a=-side*(.82*k-(1-k)*(.18+.28*sin(6*t+p)))
        b=.22*sin(t*4+p)*(1-k)
        # Place extreme vertices on opposite sides of one contact plane.
        cloud=(points*scale(i))@rot(a,b).T
        tip=cloud[np.argmax(-side*cloud[:,0])]
        pos=np.array([side*(.005+.53*(1-k)),2.11,1.57+.09*sin(h)])-tip*k
        pos[0]=side*(abs(tip[0])+.39*(1-k))
        pos[2]-=.23*(1-k)
    return pos,a,b
def simulate(i):
    # MotionAnalyzer.cpp and main.cpp, with synthetic specific force and gyro.
    data=np.zeros((end+1,76,3),np.float32)
    energy=0
    previous=None
    velocity=None
    for f in range(1,end+1):
        v=state(i,f)
        if v is None:
            previous=velocity=None
            energy=0
            continue
        pos,a,b=v
        imu=pos-.12*axis(a,b)
        mag=0
        if previous is not None:
            vel=(imu-previous[0])*FPS
            if velocity is not None:
                force=(vel-velocity)*FPS+[0,0,9.81]
                gyro=np.array([b-previous[2],a-previous[1],0])*FPS
                mag=np.linalg.norm(np.clip(gyro,-8.73,8.73))+abs(np.linalg.norm(np.clip(force,-78.45,78.45))-9.81)
            velocity=vel
        previous=(imu,a,b)
        energy=min(1,max(0,energy+(.1*mag-.6)/FPS))
        count=int(energy*76)
        if 348<=f<370:count=max(count,int(76*(f-348)/22))
        if f>=720:
            # Separate commercial delta preset. Flash only on contact and decay.
            age=min([f-n for n in (strikes if f<840 else duel) if n<=f],default=100)
            count=int(76*max(0,1-age/8)**1.5)
        hue=int((f-1)*1000/FPS/20)+i*71
        for j in range(count):
            data[f,j]=rainbow((hue+2*j)%256)
    return data
def rainbow(h):
    # FastLED eight-sector rainbow at full saturation and value.
    x=(h%32)*8
    third=(x*86)>>8
    two=(x*171)>>8
    rgb=[(255-third,third,0),(171,85+third,0),(171-two,170+third,0),
        (0,255-third,third),(0,171-two,85+two),(third,0,255-third),
        (85+third,0,171-third),(170+third,0,85-third)][h//32]
    return np.array(rgb)/255*np.array([1,176/255,240/255])*150/255
if __name__=='__main__':
    for f in range(1,end+1):
        bounds=[]
        for i in range(6):
            v=state(i,f)
            if v is None:continue
            pos,a,b=v
            cloud=(points*scale(i))@rot(a,b).T+pos
            lo,hi=cloud.min(0),cloud.max(0)
            if f<264:
                s,c=assembly(i,f)
                lo[0]+=c*scale(i)[2]
                hi[0]+=s*scale(i)[2]
            floor=.8 if f<264 or 720<=f<840 else 0
            if lo[2]<floor-1e-5:print('floor',f,i,lo[2])
            if max(abs(cloud[:,0]).max(),abs(cloud[:,1]).max())>3.5:print('wall',f)
            for other,l,h in bounds:
                if np.all(np.minimum(h,hi)-np.maximum(l,lo)>1e-6):print('pair',f,other,i)
            bounds.append((i,lo,hi))
