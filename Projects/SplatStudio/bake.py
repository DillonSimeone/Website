"""Rebuild photographic samples and diffuse light atlas from the local studio source."""
import cv2, numpy as np
from numba import njit
from scipy.ndimage import gaussian_filter
v=cv2.VideoCapture('Studio.mp4')
for name,i,x,y,w,h in [('board',2780,18,440,388,310),('carpet',350,160,794,295,270),('board2',1400,80,315,510,260)]:
    v.set(1,i)
    cv2.imwrite(name+'.webp',v.read()[1][y:y+h,x:x+w],[cv2.IMWRITE_WEBP_QUALITY,97])
v.release()
# Axis aligned room and furniture proxies. Metres, RGB diffuse reflectances.
boxes=np.array([
[-2.55,-.11,-3,2.55,0,5,.19,.18,.18],
[-2.54,0,-3,-2.44,4.7,5,.46,.31,.18],
[2.44,0,-3,2.54,4.7,5,.46,.31,.18],
[-2.5,2.8,-3,2.5,2.93,1.6,.26,.25,.29],
[-2.5,4.66,1.6,2.5,4.76,5,.65,.68,.72],
[-2.5,0,4.91,2.5,4.7,5,.2,.19,.21],
[-2.5,0,-3,2.5,2.8,-2.94,.3,.29,.26],
[-2.5,2.8,1.5,2.5,4.7,1.6,.21,.2,.22],
[-1.02,.74,-2.61,1.02,.83,-1.73,.58,.32,.13],
[-1.64,0,-2.6,-1.15,1.9,-2.1,.24,.15,.09],
[1.46,0,-2.6,1.96,1.9,-2.1,.24,.15,.09],
[-2.28,.4,-1.37,-1.6,1.72,.04,.14,.15,.16],
[-2.39,0,-2.03,-1.78,1.28,-1.42,.15,.15,.16],
[-2.4,.71,.36,-1.72,.86,2.97,.12,.12,.13],
[-1.28,0,4.27,.54,1.75,4.84,.1,.1,.11],
[-1.12,.91,.3,0,1.07,.83,.24,.23,.21],
[1.95,0,-1.18,2.43,.78,.23,.75,.19,.045],
[-.54,1.12,-2.52,.54,1.75,-2.4,.15,.15,.15]])
@njit
def trace(boxes,N):
    np.random.seed(211)
    flux=np.zeros((8,160,100,3))
    for n in range(N):
        p=np.empty(3);d=np.empty(3)
        if n%3:
            p[:]=(np.random.uniform(-1.31,1.31),np.random.uniform(.5,2.7),-2.92)
            normal=2;sign=1.;power=np.array([1.,.95,.82])
        else:
            p[:]=(np.random.uniform(-2.38,2.38),np.random.uniform(3.93,4.58),4.88)
            normal=2;sign=-1.;power=np.array([.69,.82,1.])
        for bounce in range(5):
            angle=np.random.random()*6.283185; r=np.sqrt(np.random.random())
            d[normal]=sign*np.sqrt(1-r*r)
            d[(normal+1)%3]=r*np.sin(angle);d[(normal+2)%3]=r*np.cos(angle)
            best=100.;hit=-1
            for j in range(len(boxes)):
                near=0.;far=best;axis=0
                for k in range(3):
                    a=(boxes[j,k]-p[k])/d[k];b=(boxes[j,k+3]-p[k])/d[k]
                    if min(a,b)>near:near=min(a,b);axis=k
                    far=min(far,max(a,b))
                if far>near and near>0:
                    best=near;hit=j;normal=axis
            if hit<0: break
            sign=-np.sign(d[normal])
            p+=d*(best-.0001)
            if hit<8:
                u=(p[0]+2.5)/5 if normal!=0 else p[2]/8+.375
                v=(p[2]+3)/8 if normal==1 else 1-p[1]/4.8
                for k in range(3):
                    flux[hit,min(159,max(0,int(v*160))),min(99,max(0,int(u*100))),k]+=power[k]*(.25 if bounce==0 else 1.)
            for k in range(3):power[k]*=boxes[hit,6+k]
    return flux
f=gaussian_filter(trace(boxes,3000000),(0,2.3,1.6,0))
atlas=np.clip(64+116*np.sqrt(f/np.percentile(f[0],85)),62,245).astype('uint8')
cv2.imwrite('bounce.png',atlas.reshape(1280,100,3)[:,:,::-1])
