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
       (354,396,'04    /    MOTION','Motion becomes light.'),
       (620,663,'05    /    MIRROR','In sync.'),
       (864,937,'06    /    DELTA','Stop. Flash.'),
       (959,984,'07    /    DUEL','Every impact counts.'),
       (1133,1175,'08    /    HAPTICS','Feel the light.')]
titles=[(a,b,*title(l,h)) for a,b,l,h in cards]
def gauge(value,detail):
    badge=Image.new('RGBA',(302,94))
    d=ImageDraw.Draw(badge)
    d.rounded_rectangle((0,0,301,93),radius=10,fill=(4,11,22,214))
    d.text((18,11),value,font=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',37),fill='white')
    d.text((19,58),detail,font=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',16),fill='#87eaf7')
    a=np.array(badge)
    return a[:,:,2::-1].copy(),a[:,:,3:4]/np.float32(255)
badges=[(start,stop,*gauge(value,detail)) for start,stop,value,detail in [
    
    (412,429,'20%','MOTION   /   01'),(450,465,'60%','MOTION   /   02'),(489,513,'100%','MOTION   /   03'),
    (666,688,'20%','MIRROR   /   01'),(711,726,'60%','MIRROR   /   02'),(750,769,'100%','MIRROR   /   03'),
    (801,850,'40 - 60%','ONE SWEEP    /    2 SECONDS')]]
def finish(frame,f,prev):
    out=frame
    if 348<=f<1135:
        # Glare from bright emitting pixels only, at two optical scales.
        small=cv2.resize(frame,(320,180),interpolation=cv2.INTER_AREA)
        bright=cv2.subtract(small,(155,155,155,0))
        blur=cv2.addWeighted(cv2.GaussianBlur(bright,(9,9),2),.64,cv2.GaussianBlur(bright,(31,31),7),.49,0)
        out=cv2.add(frame,cv2.resize(blur,(W,H)))
        if 505<=f<590 and prev is not None:
            # Short shutter trail on the speed sequence.
            out=cv2.addWeighted(out,.87,prev,.13,0)
    for a,b,rgb,alpha in titles:
        if a<=f<=b:
            weight=alpha*min(1,(f-a)/6,(b-f)/6)
            out[-160:]=out[-160:]*(1-weight)+rgb*weight
    for a,b,rgb,alpha in badges:
        if a<=f<b:
            out[589:683,50:352]=out[589:683,50:352]*(1-alpha)+rgb*alpha
    return out
if __name__=='__main__':
    cap=cv2.VideoCapture('Sequence4.mp4')
    assert int(cap.get(cv2.CAP_PROP_FRAME_COUNT))==1176
    cmd=['ffmpeg','-loglevel','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s','1280x720','-r','24','-i','-',
         '-i','Master4.wav','-vf','tpad=stop_mode=clone:stop_duration=10','-t','60','-c:v','libx264','-preset','fast',
         '-crf','16','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart','Commercial-v4.mp4']
    proc=subprocess.Popen(cmd,stdin=subprocess.PIPE)
    previous=None
    for f in range(1,1177):
        ok,raw=cap.read()
        assert ok
        out=finish(raw.copy(),f,previous)
        previous=raw
        proc.stdin.write(out.tobytes())
        # Leave the assembled display completely still for one extra second.
        if f==394:
            for _ in range(24):proc.stdin.write(out.tobytes())
    proc.stdin.close()
    assert proc.wait()==0
