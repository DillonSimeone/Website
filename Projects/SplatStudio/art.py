"""Art direction pass. Run in the site folder with the original reconstruction archive as argument."""
import sys
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation
from scipy.spatial import cKDTree

def dots(X,Y,Z,color,r=.6,h=None,opacity=250):
    # Project authored details back into the calibrated capture coordinate system.
    X,Y,Z,r,h,opacity=np.broadcast_arrays(X,Y,Z,r,r if h is None else h,opacity)
    xyz=np.stack([(X-400)*Z/F,(Y-225)*Z/F,Z],-1).reshape(-1,3)@R.T+pos
    scale=np.stack([r,h,np.minimum(r,h)*.45],-1).reshape(-1,3)*Z.reshape(-1,1)*100/F
    m=R*scale[:,None,:]
    cov=m@m.transpose(0,2,1)
    packed=cov[:,[0,0,0,1,1,2],[0,1,2,1,2,2]].astype('<f2')
    rgb=np.broadcast_to(color,X.shape+(3,)).reshape(-1,3)
    parts.append(np.c_[xyz.astype('<f4').view('u1'),np.clip(rgb,0,255).astype('u1'),opacity.ravel().astype('u1'),packed.copy().view('u1')])

def monitor(cx,cy,width,depth):
    # Miniature multitrack session on a matte display.
    k=width/112
    y,x=np.mgrid[-32:32:.5,-56:56:.5]
    rgb=np.full((*x.shape,3),[15,20,29],float)
    rgb[abs(x)%12<.6]=[36,42,52]
    rgb[y<-27]=[45,55,65]
    rgb[(abs(x)>54)|(abs(y)>30)]=[8,10,15]
    for j,c in enumerate([[63,205,188],[106,166,222],[183,147,246],[255,155,90],[213,234,119]]):
        row=y+21-j*10
        mask=(abs(row)<4)&(x>-50)&(x<49)&((x+52+j*4)%32<30)
        peak=(.5+2.8*rng.random(x.shape[1]))*(.65+.35*np.cos(.4*x+j))
        rgb[mask]=np.array(c)*.37
        rgb[mask&(abs(row)<peak)]=c
    rgb[(abs(x-12)<.42)&(abs(y)<27)]=[249,239,201]
    dots(cx+k*x,cy+k*y,depth+.00014*x,rgb,k*.39)
    
def woofer(cx,cy,r,depth):
    y,x=np.mgrid[-r:r:.65,-r:r:.65]
    d=np.hypot(x,y)/r
    keep=d<1
    tone=37+12*y/r+11*x/r+20*np.exp(-((d-.86)/.055)**2)-17*(d>.91)-14*(d<.39)+17*np.exp(-((d-.39)/.05)**2)
    dots(cx+x[keep],cy+y[keep],depth+.014*(1-d[keep]),tone[keep,None]+[0,2,7],.49)

def keys():
    y,x=np.mgrid[0:43:.55,0:378:.55]
    p=x%10.5
    black=(np.isin(np.floor((x+5.25)/10.5)%7,[1,2,4,5,6]))&(abs((x+5.25)%10.5-5.25)<2.85)&(y<27)
    value=np.where(black,19+y*.45+10*(p<1),np.where(p<.74,52,210+.68*y-25*(y<5)))
    value+=np.where(black&(y>25),33,0)
    dots(263+x+(x/378-.5)*y*.39,62+y+.006*x,1.688-x*.00009-y*.0012-black*.009,value[...,None]+[3,1,-5],.39)
    for x0 in [316,522]:
        j,l=np.mgrid[0:2,0:9]
        X=x0+l*10
        Y=32+j*13
        dots(X,Y,1.69-X*.000099,[18,23,29],4,4)
        dots(X,Y,1.686-X*.000099,[121,149,172],2.6,2.7)
        dots(X,Y-2,1.681-X*.000099,[218,225,219],2,.5)

def cables():
    for (x,y,w,h) in [(475,165,195,46),(184,323,236,76),(461,326,222,67)]:
        j,l=np.mgrid[0:3,0:14]
        X=x+l*w/13
        Y=y+j*h/3
        Z=1.62-(X-460)*.00014-(Y-165)*.00044
        dots(X,Y,Z,[170,174,171],3)
        dots(X,Y,Z-.004,[18,22,30],2.2)
        dots(X-.5,Y-1,Z-.009,[138,151,151],.75)
        ends=rng.choice(42,16,replace=False).reshape(-1,2)
        for n,(a,b) in enumerate(ends):
            c=np.array([[239,169,40],[226,96,41],[62,147,176],[209,209,169],[198,62,54],[206,198,57],[55,57,72],[92,165,112]])[(n+int(x))%8]
            t=np.linspace(0,1,260)
            # Cubic leads curl away from the jack before sagging under gravity.
            start,end=X.flat[a],X.flat[b]
            top,bottom=Y.flat[a],Y.flat[b]
            s=1-t
            bow=rng.uniform(25,91)*(-1 if n%3==0 else 1)
            U=start*s**3+3*s*s*t*(start+rng.uniform(-46,46))+3*s*t*t*(end+rng.uniform(-46,46))+end*t**3
            V=top*s**3+3*s*s*t*(top+bow)+3*s*t*t*(bottom+bow*rng.uniform(.35,1.4))+bottom*t**3
            D=1.61-(U-460)*.00014-(V-165)*.00044-(.036+n*.012)*np.sin(np.pi*t)
            dots(U,V+.6,D+.003,[27,23,25],.86,opacity=92)
            dots(U,V,D,c*(.74+.26*np.sin(t*5+n))[:,None],.62)
            dots(U,V-.37,D-.002,c+18,.28,opacity=99)
            for j in [0,-1]:
                dots(U[j],V[j],D[j]-.006,c,1.55)

def console(cx,cy,k,depth):
    y,x=np.mgrid[-8:8:.5,-38:38:.5]
    def face(x,y,z,color,r,h):
        dots(cx+k*(x-.48*y),cy+k*(y+.016*x),depth-y*.005-z,color,k*r,k*h)
    face(x,y,0,[36,37,41],.44,.42)
    x=np.arange(-33,33,5)
    face(x,1,.008,[6,9,11],.65,3)
    face(x,rng.uniform(-1,5,len(x)),.016,[203,197,178],1.5,.75)
    face(x,-5,.017,[118,125,131],1.45,1)
    face(x[::3],-3,.02,[250,155,51],.68,.5)
    y,x=np.mgrid[0:4,0:8]
    face(49+x*5,2+y*2,.012,np.where(((x+y)%4==0)[...,None],[224,116,56],[144,160,158]),1.75,.75)

for i,(name,pos,yaw,pitch,F) in enumerate([('room',[.025,.045,.035],-6,-9,632),('synth',[0,0,0],4,4,736),('desk',[.075,0,0],0,-4,848)]):
    rng=np.random.default_rng(77)
    a=np.fromfile(Path(sys.argv[1])/('overview.bin' if i==0 else name+'.bin'),'u1').reshape(-1,28)
    R=Rotation.from_euler('YX',[-yaw,pitch],degrees=True).as_matrix()@np.diag([1,-1,-1])
    xyz=a[:,:12].copy().view('f4')
    # Local contrast in world space remains stable through camera motion.
    tree=cKDTree(xyz)
    rgb=a[:,12:15].astype(float)
    for batch in np.array_split(np.arange(len(a)),32):
        near=tree.query(xyz[batch],k=28,workers=6)[1]
        delta=rgb[batch]-rgb[near].mean(1)
        a[batch,12:15]=np.clip(rgb[batch]+np.clip(delta*.38,-23,23)+[1,1,3],0,255)
    parts=[a]
    if i==0:
        monitor(498,117,87,1.742)
        woofer(649,161,18,1.59)
        woofer(350,152,15,1.45)
        console(412,189,.72,1.389)
    elif i==1:
        keys()
        cables()
    else:
        monitor(366,174,116,1.779)
        woofer(559,225,24,1.633)
        woofer(161,224,22,1.656)
        console(249,268,1,1.46)
    out=np.concatenate(parts)
    assert np.isfinite(out[:,:12].copy().view('f4')).all()
    print(name,len(out))
    out.tofile(name+'.bin')
