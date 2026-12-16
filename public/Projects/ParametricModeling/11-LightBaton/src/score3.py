"""Synthesize a stereo score and synchronized foley, then hold the closing card."""
import numpy as np
import subprocess,wave
from scipy.signal import butter,sosfilt
sr=48000
mix=np.zeros((54*sr,2))
rng=np.random.default_rng(7)
def note(start,length,hz,level,decay=4,pan=0,sweep=0,noise=False,attack=.006):
    i=int(start*sr)
    t=np.arange(min(int(length*sr),len(mix)-i))/sr
    if noise:
        sig=sosfilt(butter(2,[hz,hz*3],btype='bandpass',fs=sr,output='sos'),rng.normal(size=len(t)))
    else:
        phase=2*np.pi*(hz*t+sweep*(t-t*t/length/2))
        sig=np.sin(phase)+.16*np.sin(2.005*phase)
    sig*=level*np.exp(-decay*t/length)*np.minimum(1,t/attack)*np.minimum(1,(length-t)/.04)
    mix[i:i+len(t)]+=sig[:,None]*np.sqrt([1-pan,1+pan])
for k in range(27):
    if 15<=k<=20: continue
    base=[55,41.203,65.406,48.999][k%4]
    for j,r in enumerate([1,2,3,4,6]):
        note(k*2,3,base*r,.058/(1+j*.36),1.7,(-1)**j*.38,attack=.3)
    if 2<=k<15 and k not in (6,11):
        for j in range(4):
            note(2*k+j*.5,.38,49,.145,6,sweep=56,attack=.002)
            note(2*k+j*.5+.25,.12,3900,.042,8,noise=True)
    for j,r in enumerate([4,6,8,9]):
        note(k*2+.25+j*.5,1.1,base*r,.027,5,.53*(-1)**j)
for i in range(6):
    for j in range(2):
        t=(208+9*i+7*j)/24
        note(t,.12,1300,.25,8,.45*(-1)**i,noise=True,attack=.001)
        note(t,.16,350+95*j,.071,7,sweep=220)

from motion3 import strikes,duel,simulate
# Short sliding ratchet, latch and electronic confirmation.
for i in range(5):
    note(12.7+i*.21,.14,890+120*i,.096,5,noise=True)
for t in [12.93,13.92]:
    note(t,.15,2800,.43,8,noise=True,attack=.001)
    note(t,.18,280,.19,6,sweep=160,attack=.001)
    note(t+.018,.12,1450,.16,5,noise=True)
for k in range(7):note(14.42+.104*k,.45,330*2**(k/7),.044)
for t in [3.16,7.94,10.72,15.36,16.48,17.56,18.37,19.76,21.31,22.12,23.25,24.94,26.43,27.5,29.04,41.35]:
    note(t,.69,340,.21,3,np.sin(t*4)*.63,noise=True,attack=.23)
for t in [22.94,23.01,23.28]:
    note(t,.31,72,.13,6,sweep=85)
    note(t,.14,490,.26,7,noise=True)
for frame in strikes+duel:
    t=(frame-1)/24
    hard=frame in duel
    note(t-.26,.29,530,.27,1.6,noise=True,attack=.19)
    note(t,.15,1700 if hard else 840,.43,7,noise=True,attack=.001)
    note(t,.42,64,.23,6,sweep=90)
    for r in ([628,921,1318] if hard else [143,206,370]):
        note(t,.39,r,.084,7,sweep=10,attack=.001)
        note(t+.105,.45,r,.018,6,pan=.42)
    # Haptic buzz with a short spin-up and amplitude modulation.
    note(t+.007,.22,141,.115,3,sweep=32,attack=.014)
    note(t+.009,.23,282,.044,4,sweep=64,attack=.014)
for i,hz in enumerate([440,660,880]):note(42.65+i*.16,2,hz,.055,4)
mix[-sr*2:]*=np.linspace(1,0,sr*2)[:,None]
with wave.open('V3.wav','wb') as out:
    out.setparams((2,2,sr,0,'NONE','NONE'))
    out.writeframes((np.tanh(mix*1.65)*29600).astype('<i2').tobytes())
