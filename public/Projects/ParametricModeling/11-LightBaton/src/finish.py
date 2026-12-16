"""Synthesize a stereo score and synchronized foley, then hold the closing card."""
import numpy as np
import subprocess,wave
from scipy.signal import butter,sosfilt
sr=48000
mix=np.zeros((44*sr,2))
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
for k in range(22):
    base=[55,41.203,65.406,48.999][k%4]
    for j,r in enumerate([1,2,3,4,6]):
        note(k*2,3,base*r,.058/(1+j*.36),1.7,(-1)**j*.38,attack=.3)
    if 2<=k<16:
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
for t in [3.2,7.95,9.4,11.65,12.13,12.62,13.11,13.6,14.1,15.75,16.2,18.7,19.8,21.1,22.25,24.38,25.67,27.3,28.36,29.54,30.2]:
    note(t,.73,330,.22,3,np.sin(t*4)*.65,noise=True,attack=.21)
for t in [16.73,16.78,17.05,17.18]:
    note(t,.31,72,.17,6,sweep=85)
    note(t,.14,490,.36,7,noise=True)
for t in [24.62,25.91,27.54,28.6,29.78]:
    note(t,.19,1800,.32,8,noise=True,attack=.001)
    for r in [580,872,1370]:note(t,.8,r,.079,7,sweep=14)
    note(t,.39,64,.2,6,sweep=90)
for i,hz in enumerate([440,660,880]):note(32.3+i*.16,2,hz,.055,4)
mix[-sr*2:]*=np.linspace(1,0,sr*2)[:,None]
with wave.open('Pulse.wav','wb') as out:
    out.setparams((2,2,sr,0,'NONE','NONE'))
    out.writeframes((np.tanh(mix*1.7)*29600).astype('<i2').tobytes())
subprocess.run(['ffmpeg','-loglevel','error','-y','-i','Sequence.mp4','-i','Pulse.wav','-vf','tpad=stop_mode=clone:stop_duration=11','-t','44','-c:v','libx264','-crf','16','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart','Commercial.mp4'],check=True)
