from PIL import Image,ImageDraw,ImageFont
import textwrap
cyan='#63f6fe'
white='#eefaff'
def start(w=1920,h=1080):
    global im,d
    im=Image.new('RGB',(w,h),'#071221')
    d=ImageDraw.Draw(im)
def label(x,y,msg,size,color=white,bold=False):
    font=ImageFont.truetype('C:/Windows/Fonts/'+('arialbd' if bold else 'arial')+'.ttf',size)
    d.text((x,y),msg,font=font,fill=color)
start()
label(108,80,'DILLON SIMEONE     /     KINETIC PERFORMANCE',32,cyan,True)
label(104,156,'Motion-Reactive Haptic Light Baton',84,white,True)
label(108,277,'Price: $200.00',54,cyan,True)
copy='Swing it, it vibrates and glows! The Motion-Reactive Light Baton is an expressive kinetic performance instrument integrating 6-axis motion tracking, high-torque haptic vibration feedback, and dense addressable LED diffusion. As you swing, spin, and strike, internal inertial sensors map your kinetic velocity into real-time tactile pulses and trailing chromatic wave sweeps.'
for i,line in enumerate(textwrap.wrap(copy,76)):label(108,400+i*65,line,45)
d.line((108,830,1812,830),cyan,3)
label(108,888,'Get your batons at https://dillonsimeone.com/?page=Shop !',52,cyan,True)
im.save('shop.png')
for name,title,sub in [('speed','ONE BATON','Speed drives both arrays'),('delta','TWO BATONS','One array each   /   Strikes only'),('cores','CHOOSE A CORE','Steel    /    PVC    /    Wood    /    Bamboo')]:
    start(1540,104)
    label(28,25,title,45,cyan,True)
    label(560,25,sub,44)
    im.save(name+'.png')
