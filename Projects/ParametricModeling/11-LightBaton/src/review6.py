import cv2,numpy as np
from mirror import frames,FIRST,LAST,replay,follow,F
v=cv2.VideoCapture('Commercial-v6.mp4')
assert int(v.get(cv2.CAP_PROP_FRAME_COUNT))==1560
v.set(1,FIRST-1+24)
errors=[]
shots=[]
for f,(ms,energy,received,charge,n,lit,hue) in frames().items():
    ok,im=v.read()
    assert ok
    if f in (780,788,821,850,868,900,935,977):shots.append(cv2.resize(im,(416,234)))
    if f<781:continue
    w=np.clip(min((f-744)/36,(983-f)/24),0.,1.)
    scale=(34-3.5*w*w*(3-2*w))*1280/36/3.515
    ys=np.rint(360+(.84-(np.arange(74)+.5)*1.64/74)*scale).astype(int)
    # Measure the outer strips, clear of the swinging foreground baton.
    edge=round(1.71*scale)
    for left,right in [(640-edge,692-edge),(588+edge,640+edge)]:
        levels=im[ys,left:right].max(2).mean(1)
        observed=int(np.count_nonzero(levels>85))
        errors.append(abs(lit-observed))
        if abs(lit-observed)>1:print('mismatch',f,lit,observed)
print('max error',max(errors),'mean',np.mean(errors))
cv2.imwrite('Mirror-preview.jpg',np.vstack([np.hstack(shots[i:i+2]) for i in range(0,8,2)]))
assert max(errors)==0
assert follow(F(0),F(1),F(.01))[1]==4
assert follow(F(.9995),F(1),F(.01))[0]==1
replay_data=replay()
for j,row in enumerate(replay_data):
    assert row[2]==replay_data[j-j%3][1]


