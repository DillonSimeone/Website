"""Camera finish and titles. No motion sampling across edits or impact blackouts."""
import cv2, numpy as np,subprocess,sys
from PIL import Image,ImageDraw,ImageFont
cv2.setNumThreads(3)
W,H=1280,720
def title(label,headline):
    card=Image.new('RGBA',(1280,160))
    d=ImageDraw.Draw(card)
    for y in range(160):
        d.line((0,y,1280,y),fill=(4,9,21,int(210*(y/160)**.9)))
    d.rectangle((56,49,60,119),fill='#63f7fa')
    d.text((81,43),label,font=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',19),fill='#74f3fa')
    d.text((78,70),headline,font=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',46),fill='#f4faff')
    a=np.array(card)
    return a[:,:,2::-1].copy(),a[:,:,3:4]/np.float32(255)
cards=[(11,70,'01    /    CONFIGURE','Built your way.'),
       (125,187,'02    /    CORE','Steel. PVC. Wood. Bamboo.'),
       (267,345,'03    /    BAYONET','Twist. Lock. Go.'),
       (352,408,'04    /    MOTION','Motion becomes light.'),
       (620,714,'05    /    MIRROR','Faster. Brighter.'),
       (720,793,'06    /    DELTA','Stop. Flash.'),
       (807,841,'07    /    DUEL','Every impact counts.'),
       (989,1031,'08    /    HAPTICS','Feel the light.')]
titles=[(a,b,*title(l,h)) for a,b,l,h in cards]
def finish(frame,f,prev):
    out=frame
    if 348<=f<991:
        # Glare from bright emitting pixels only, at two optical scales.
        small=cv2.resize(frame,(320,180),interpolation=cv2.INTER_AREA)
        bright=cv2.subtract(small,(155,155,155,0))
        blur=cv2.addWeighted(cv2.GaussianBlur(bright,(9,9),2),.64,cv2.GaussianBlur(bright,(31,31),7),.49,0)
        out=cv2.add(frame,cv2.resize(blur,(W,H)))
        if 349<=f<720 and prev is not None:
            # Short shutter trail on the speed sequence.
            out=cv2.addWeighted(out,.87,prev,.13,0)
    for a,b,rgb,alpha in titles:
        if a<=f<=b:
            weight=alpha*min(1,(f-a)/6,(b-f)/6)
            out[-160:]=out[-160:]*(1-weight)+rgb*weight
    return out
if 'proof' in sys.argv:
    samples=[]
    for f in (271,333,370,508,659,742,863,923):
        im=cv2.imread('check%d.png'%f)
        samples.append(cv2.resize(finish(im,f,None),(448,252)))
    cv2.imwrite('finish-check.jpg',np.vstack([np.hstack(samples[k:k+2]) for k in range(0,8,2)]))
else:
    cap=cv2.VideoCapture('Sequence3.mp4')
    assert int(cap.get(cv2.CAP_PROP_FRAME_COUNT))==1032
    cmd=['ffmpeg','-loglevel','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s','1280x720','-r','24','-i','-',
         '-i','V3.wav','-vf','tpad=stop_mode=clone:stop_duration=11','-t','54','-c:v','libx264','-preset','fast',
         '-crf','16','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart','Commercial-v3.mp4']
    proc=subprocess.Popen(cmd,stdin=subprocess.PIPE)
    previous=None
    for f in range(1,1033):
        ok,raw=cap.read()
        assert ok
        if f==546:raw=cv2.imread('corrected546.png')
        out=finish(raw.copy(),f,previous)
        previous=raw
        proc.stdin.write(out.tobytes())
    proc.stdin.close()
    assert proc.wait()==0
