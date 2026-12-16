"""Decode delivery and check onsets against the final soundtrack."""
from pathlib import Path
import cv2,numpy as np,subprocess
path='Commercial-v5.mp4'
cap=cv2.VideoCapture(path)
assert cap.get(cv2.CAP_PROP_FPS)==24 and cap.get(cv2.CAP_PROP_FRAME_COUNT)==1560
audio=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',path,'-vn','-f','s16le','-ac','1','-ar','48000','-']),'<i2')
assert len(audio)>=65*48000
frames=[132,212,285,330,420,433,477,513,573,601,700,824,900,1030,1151,1291]
images=[]
flow=[]
last=None
levels={}
for f in range(1,1561):
    ok,img=cap.read()
    assert ok
    if 198<=f<=241:
        current=cv2.resize(cv2.cvtColor(img,cv2.COLOR_BGR2GRAY),(640,360))
        if last is not None:flow.append(cv2.absdiff(last,current).mean())
        last=current
    if 420<=f<622:
        levels[f]=int(((img[160:525,:,0].astype(float)+img[160:525,:,1]+img[160:525,:,2])>580).sum())
    if f in frames:images.append(cv2.resize(img,(360,202),interpolation=cv2.INTER_AREA))
    if f in (804,809,810,824,861,901,970):
        print('mirror',f,img[270:450,80:560].mean())
    if f in (1030,1060,1094,1120,1151,1179,1214,1239,1264):
        peak=np.max(np.abs(audio[(f-1)*2000:f*2000]))
        print('impact',f,peak,img.mean())
        assert peak>4000 and img.mean()>1
    if f in (1148,1177,1209,1236,1262):
        print('dark',f,img.mean())
        assert img.mean()<1
cv2.imwrite('V5-preview.jpg',np.vstack([np.hstack(images[i:i+4]) for i in range(0,16,4)]))

print('Transition differences at 09s',np.round(flow[14:21],2))
print('Largest transition',np.argmax(flow)+199,max(flow))
for peak,pause in [(433,461),(477,496),(513,556),(573,585),(601,620)]:
    print('highlights',peak,levels[peak],pause,levels[pause])
    assert levels[peak]>levels[pause]
