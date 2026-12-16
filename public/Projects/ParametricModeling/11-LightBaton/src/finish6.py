"""Replace only Mirror in the existing 24 fps edit, preserving the rest hold."""
import subprocess
import cv2,numpy as np
from finish5 import title
from mirror import FIRST,LAST
scene=cv2.VideoCapture('Mirror6.mp4')
assert int(scene.get(cv2.CAP_PROP_FRAME_COUNT))==LAST-FIRST+1
rgb,alpha=title('05    /    MIRROR','In sync.')
cmd=['ffmpeg','-loglevel','error','-y','-i','Commercial-v5.mp4',
     '-f','rawvideo','-pix_fmt','bgr24','-s','1280x720','-r','24','-i','-','-i','Master6.wav',
     '-filter_complex','[0:v]trim=end_frame=767,setpts=PTS-STARTPTS[a];[0:v]trim=start_frame=1007,setpts=PTS-STARTPTS[b];[a][1:v][b]concat=n=3:v=1:a=0[out]',
     '-map','[out]','-map','2:a','-r','24','-c:v','libx264','-preset','fast','-crf','15',
     '-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart','Commercial-v6.mp4']
proc=subprocess.Popen(cmd,stdin=subprocess.PIPE)
for f in range(FIRST,LAST+1):
    ok,im=scene.read()
    assert ok
    small=cv2.resize(im,(320,180),interpolation=cv2.INTER_AREA)
    bright=cv2.subtract(small,(155,155,155,0))
    glow=cv2.addWeighted(cv2.GaussianBlur(bright,(9,9),2),.64,cv2.GaussianBlur(bright,(31,31),7),.49,0)
    im=cv2.add(im,cv2.resize(glow,(1280,720)))
    if f<=783:
        a=alpha*min(1,(f-740)/6,(783-f)/6)
        im[-160:]=im[-160:]*(1-a)+rgb*a
    proc.stdin.write(im.tobytes())
proc.stdin.close()
assert proc.wait()==0
