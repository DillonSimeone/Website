"""Decode delivery and check onsets against the final soundtrack."""
from pathlib import Path
import cv2,numpy as np,subprocess
path='Commercial-v4.mp4'
cap=cv2.VideoCapture(path)
assert cap.get(cv2.CAP_PROP_FPS)==24 and cap.get(cv2.CAP_PROP_FRAME_COUNT)==1440
audio=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',path,'-vn','-f','s16le','-ac','1','-ar','48000','-']),'<i2')
assert len(audio)>=60*48000
frames=[132,207,285,331,409,445,480,519,575,681,700,742,781,848,910,1031]
images=[]
for f in range(1,1441):
    ok,img=cap.read()
    assert ok
    if f in frames:images.append(cv2.resize(img,(360,202),interpolation=cv2.INTER_AREA))
    if f in (684,689,690,704,741,781,850):
        print('mirror',f,img[270:450,80:560].mean())
    if f in (910,940,974,1000,1031,1059,1094,1119,1144):
        peak=np.max(np.abs(audio[(f-1)*2000:f*2000]))
        print('impact',f,peak,img.mean())
        assert peak>4000 and img.mean()>1
    if f in (1028,1057,1089,1116,1142):
        print('dark',f,img.mean())
        assert img.mean()<1
cv2.imwrite('V4-preview.jpg',np.vstack([np.hstack(images[i:i+4]) for i in range(0,16,4)]))
