"""Mirror shot. Positions in metres, angles in radians, timestamps in ms."""
import numpy as np
from math import sin,cos,pi
import csv
F=np.float32
FIRST,LAST=744,983
# Smooth wrist arcs. No brightness keyframes.
strokes=[
    (782,788,.92,.17,.24,.18),
    (811,818,-1.06,-.25,-.23,-.14),
    (844,851,1.2,.17,.24,.14),
    (857,864,-1.15,-.22,-.24,-.12),
    (907,914,.86,.24,.14,.08),
    (922,929,-.68,-.28,-.10,-.04),
    (938,945,.86,.14,.16,.055),
    (954,963,0,0,0,0)]
def matrix(a,b):
    return np.array([[cos(a),0,sin(a)],[sin(a)*sin(b),cos(b),-cos(a)*sin(b)],[-sin(a)*cos(b),sin(b),cos(a)*cos(b)]])
def pose(frame):
    v=np.zeros(4)
    for start,end,*goal in strokes:
        q=np.clip((frame-start)/(end-start),0.,1.)
        v+=(np.array(goal)-v)*(.5-.5*cos(q*pi))
    a,b,x,z=v
    rotation=matrix(a,b)
    root=np.array([x,1.91,1.10+z])+.22*rotation[:,2]
    return root,rotation,a,b
def imu(frame,dt=.01):
    center,r,a,b=pose(frame)
    before,rb,ab,bb=pose(frame-24*dt)
    after,ra,aa,ba=pose(frame+24*dt)
    # Specific force at the sensor, 120 mm toward the grip from the model origin.
    acc=(after+before-2*center-.12*(ra[:,2]+rb[:,2]-2*r[:,2]))/(dt*dt)
    local=r.T@(acc+[0,0,9.81])
    ga,gb=(aa-ab)/(2*dt),(ba-bb)/(2*dt)
    gyro=np.array([gb*cos(a),ga,gb*sin(a)])
    return np.clip(gyro,-8.73,8.73),np.clip(local,-78.45,78.45)
def charge(energy,gyro,accel,dt):
    # MotionAnalyzer.cpp -> main.cpp::updateEnergy
    mag=F(np.linalg.norm(gyro)+abs(np.linalg.norm(accel)-9.81))
    energy+=mag*F(.1)*dt
    energy-=F(.6)*dt
    return F(min(1,max(0,energy)))
def follow(current,received,dt):
    # reactiveFollowerLightMotion/src/main.cpp, including pre-update snap check.
    target=F(min(1,max(0,received)))
    diff=target-current
    current+=diff*F(6)*dt
    if abs(diff)<F(.001):current=target
    return current,min(74,max(0,int(current*F(74)+F(.5))))
def replay():
    energy=current=target=F(0)
    hue=0
    rows=[]
    for ms in range(0,10001,10):
        gyro,acc=imu(FIRST+ms*.024)
        energy=charge(energy,gyro,acc,F(.01))
        if ms%30==0:target=F(energy)
        current,lit=follow(current,target,F(.01))
        rows.append((ms,energy,target,current,int(energy*F(76)),lit,hue))
        if ms and ms%20==0:hue=(hue+1)%256
    return rows
def rainbow(h):
    # FastLED eight-sector rainbow at full saturation and value.
    x=(h%32)*8
    third=(x*86)>>8
    two=(x*171)>>8
    rgb=[(255-third,third,0),(171,85+third,0),(171-two,170+third,0),
        (0,255-third,third),(0,171-two,85+two),(third,0,255-third),
        (85+third,0,171-third),(170+third,0,85-third)][h//32]
    return np.array(rgb)/255*np.array([1,176/255,240/255])*150/255
def pixels(lit,hue,count):
    result=np.zeros((count,3),np.float32)
    for j in range(lit):result[j]=rainbow((hue+2*j)%256)
    return result

def frames():
    samples=replay()
    return {f:samples[(f-FIRST)*100//24] for f in range(FIRST,LAST+1)}
if __name__=='__main__':
    with open('Mirror.csv','w',newline='') as out:
        w=csv.writer(out)
        w.writerow(['ms','energyLevel','targetCharge','currentCharge','handleLEDs','followerLEDs','hue'])
        w.writerows(replay())
    rows=frames()
    for i,(start,end,*_) in enumerate(strokes):
        block=range(start,strokes[i+1][0] if i+1<len(strokes) else LAST+1)
        print(start,end,[(max(rows[f][j] for f in block),rows[block[-1]][j]) for j in (4,5)])
