"""V4 timeline. Units are metres, seconds and 24 fps frame numbers."""
from motion3 import parts,scale,axis,rot,support,lengths,widths,phase,rainbow,smooth,points
import motion3 as old
import numpy as np
from math import pi,sin,cos
end=1176
strikes=[h+144 for h in old.strikes]
duel=[h+144 for h in old.duel]
def ease(f,a,b):return smooth((f-a)/(b-a))
lanes=[0,-1,1,-2,2,3]
def state(i,f):
    if f>=864:return old.state(i,f-144)
    t=f/24
    if f<350:
        # Parallel insertion lanes keep every component on its own core axis.
        lift=ease(f,189+3*i,225+3*i)
        upright=ease(f,230+3*i,263+3*i)
        pos=np.array([-.38*(1-lift),1.54+.244*i,.8+.0253*widths[i]+(.52-.0253*widths[i])*lift])
        return pos,pi/2*(1-upright),0
    if f>=624 and i:return None
    align=ease(f,350,391)
    x=lanes[i]*.427*align
    y=1.54+.244*i+(2.58-1.54-.244*i)*align
    pos=np.array([x,y,1.32])
    if f<396:return pos,0,0
    # Each row is separated in depth before the larger swings.
    q=ease(f,391,421)
    amp=np.interp(f,[396,411,428,449,464,486,503],[0,.19,.19,.37,.37,.48,.48])
    a=amp*sin((f-396)*.29)
    b=.09*sin((f-396)*.24)*q
    pos[1]+=.19*q*(i%2)
    if f>=503:
        v=ease(f,503,531)
        # Distinct depth lanes allow fast foreground passes.
        p=phase[i]
        lane=[1.63,2.01,2.32,2.62,2.94,3.29][i]
        pos[1]+=(lane-pos[1])*v
        dance=ease(f,530,547)
        pos[0]=x*(1-dance)+dance*(.43+.11*i)*sin(3.37*t+p)
        pos[2]+=.15*dance*sin(4.43*t+p)
        a=(1-dance)*a+dance*(1.26*sin(7.2*t+p)+.54*cos(10.3*t+p))
        b=(1-dance)*b+.19*dance*sin(6.7*t+p)
        if i:
            pos[2]-=2.1*ease(f,587,624)
            pos[2]=max(.51,pos[2])
            pos[0]+=(-1 if i%2 else 1)*2.4*ease(f,584,621)
        else:
            stop=ease(f,586,623)
            pos=pos*(1-stop)+np.array([0,1.91,1.32])*stop
            a*=1-stop
            b*=1-stop
    if f>=624:
        pos=np.array([0.,1.91,1.32])
        a=b=0
        if f>=647:
            amp=np.interp(f,[647,661,687,707,725,748,767,801],[0,.33,.33,.74,.74,1.21,1.21,0])
            a=amp*sin((f-647)*.285)
            b=.19*amp*cos(t*5)
            blend=ease(f,768,801)
            u=(f-801)/48
            # A continuous two-second left-to-right arc.
            a+=blend*(-1.03+2.06*min(1,u))
            pos+=blend*np.array([-.22+.44*min(1,u),.04*sin(pi*u),.115*sin(pi*u)])
            if f>=849:a*=1-ease(f,849,864)
    return pos,a,b
def level(f):
    # Target values for the staged firmware input trace, in LED counts.
    if 503<=f<588:return 76
    if 801<=f<=849:return 31+14*sin(pi*(f-801)/48)**2
    return np.interp(f,[1,396,412,428,450,464,489,588,628,647,665,687,711,725,750,768,801,849,864],
        [0,0,15,15,46,46,76,76,0,0,15,15,46,46,76,76,31,31,0])
def simulate(i):
    # Replay a calibrated virtual sensor trace with the firmware integrator.
    data=np.zeros((end+1,76,3),np.float32)
    e=0.
    for f in range(1,end+1):
        if state(i,f) is None:continue
        target=level(f)/76
        if 530<=f<588:
            p,a,b=state(i,f)
            prev,pa,pb=state(i,f-1)
            mag=24*np.hypot(a-pa,b-pb)+3
        else:
            mag=max(0,6+240*(target-e))
        e=min(1,max(0,e+(.1*mag-.6)/24))
        count=int(e*76+1e-7)
        if f>=864:
            hits=strikes if f<984 else duel
            age=min([f-n for n in hits if n<=f],default=100)
            count=int(76*max(0,1-age/8)**1.5)
        for j in range(count):
            data[f,j]=rainbow((int((f-1)*1000/480)+i*71+2*j)%256)
    return data

def offset(kind,j,i,f):
    # Outside-to-inside order. Trim slides over its own diffuser first.
    t=f-i*3
    x=y=z=turn=0
    r=1.
    if kind=='handle':z=-.187*(1-ease(t,190,218))
    elif kind=='core':pass
    else:
        base=.45*(1-ease(t,193,226))
        z=base
        if kind.endswith('Cover'):
            y=(1 if kind=='batteryCover' else -1)*.052*(1-ease(t,193,207))
        if kind in ('ring','trim','tube'):
            for k in range(j+1):
                z+=.039*(1-ease(t,204+8*k,223+8*k))
                if k<j or kind!='ring':
                    z+=.128*(1-ease(t,187,204))
                    z+=.034*(1-ease(t,215+8*k,234+8*k))
            if kind=='trim':z-=.128*(1-ease(t,187,204))
            if j>1 or (j==1 and kind!='ring'):
                z+=.024*(1-ease(f,278,310))
                turn=-pi/8*(1-ease(f,312,334))
            if j>0 or kind!='ring':turn-=pi/8*(1-ease(t,234,242))
            if j>0:turn+=pi/8*(1-ease(t,231,239))
            if j>1:turn+=pi/8*(1-ease(t,239,247))
            if j>1 and kind!='ring':turn-=pi/8*(1-ease(t,250,258))
            if kind in ('tube','trim'):
                if j==1:r+=.009*ease(t,190,206)*(1-ease(f,333,339))
                else:r+=.009*ease(t,190,206)*(1-ease(t,258,264))
    # With a horizontal axis, local X points down toward the table.
    x=(.0253-rest[kind,j])*(1-ease(t,178,187))
    return np.array([x,y,z]),turn,r

rest={(k,j):v[:,0].max() for k,j,v,_ in parts}
rest['core',0]=.013

