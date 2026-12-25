// Browser approximations of the built-in Showcase.h programs. Keep the
// strobe thumbnail gentle and use smooth value noise for the Perlin fields.
const PreviewPatterns=(()=>{
  const clamp=x=>Math.min(1,Math.max(0,x));
  const fract=x=>x-Math.floor(x);
  const wave=x=>.5+.5*Math.sin(2*Math.PI*x);
  const tri=x=>1-Math.abs(fract(x)*2-1);
  const hash=x=>fract(Math.sin(x*127.1+57.2)*43758.5453);
  const smooth=x=>x*x*(3-2*x);
  const mix=(a,b,t)=>a+(b-a)*t;
  function noise(x,y=0) {
    const k=Math.floor(x)+Math.floor(y)*79,u=smooth(fract(x));
    return mix(mix(hash(k),hash(k+1),u),mix(hash(k+79),hash(k+80),u),smooth(fract(y)));
  }
  function color(h,s=1,v=1) {
    const channel=k=>clamp(v)*(1-s*clamp(Math.min(k,4-k)));
    h=fract(h)*6;
    return [channel((h+5)%6),channel((h+3)%6),channel((h+1)%6)];
  }
  const stops=[[255,12,4],[255,54,4],[246,142,6],[115,230,18],[5,216,125],[6,160,255],[56,50,255],[169,28,248]];
  function ring(hz,level,t,cfg={},volume=0) {
    const octave=7*clamp(Math.log2(hz/62.5)/7),j=Math.min(6,Math.floor(octave));
    return {t,speed:(cfg.ringSpeed??47)*.01*(1+volume*(cfg.speedBoost??180)*.01),
      fade:(cfg.ringFade??35)*.01,width:(.21-.009*octave)*(cfg.ringWidth??100)*.01,color:stops[j].map((c,i)=>mix(c,stops[j+1][i],octave-j)/255),level};
  }
  function cube(rings,x,y,t) {
    const distance=(Math.hypot(.5,x/7,y/7)-.5)/.3660254;
    let color=[0,0,0],best=0;
    for (const r of rings) {
      const radius=r.radius??((t-r.t)*r.speed-.1);
      const value=smooth(clamp(1-Math.abs(distance-radius)/r.width))*(1-r.fade*radius)*r.level;
      if (value>best) {best=value;color=r.color;}
    }
    return color.map(c=>c*best);
  }
  function pixel(name,i,n,t,a,tune) {
    const hsv=(h,s=1,v=1)=>{
      if (!tune) return color(h,s,v);
      return color(h+tune[3]/360,clamp(s*tune[2]/100),v<=0?0:clamp((v-.5)*tune[4]/100+.5)*tune[1]/100);
    };
    const x=i/n,b=Math.floor(x*8),u=i%8-3.5,v=Math.floor(i/8)%8-3.5;
    const fall=(pos,w)=>clamp(1-Math.abs(i-pos)/w);
    let k;
    const xx=i%8/8,y=(v+3.5)/8,r=Math.hypot(u,v)/8;
    const {pow,abs,floor}=Math,bandAt=k=>a.bands[Math.floor(k)];
    switch(name) {
      case 'Shifting Rainbow': return hsv(x+t/8);
      case 'Breathing Aurora': return hsv(.5+.4*noise(i*.05+t*.1),1,.1+.9*wave(t/6));
      case 'Fire Lick': k=noise(x*3,t*1.4);return hsv(.05-.05*k,1,k*1.5-x*.4);
      case 'Ocean Swell': k=noise(x*2,t*.4);return hsv(.5+.1*k,1-.3*k,wave(x+t*.1));
      case 'Comet Trail': return hsv(.6,.4,fall(fract(t/4)*n,8)**2);
      case 'KITT Scanner': return hsv(0,1,fall(tri(t/3)*n,4)**2);
      case 'Sparkle Snow': return hsv(.6,.2,wave(t*1.5+hash(i)*10)**6);
      case 'Plasma Field': return hsv(noise(x*4+t*.3,t*.2)+t/20);
      case 'Square Pulse': return hsv(t/15,1,+(fract(i*.1+t/2)<.4));
      case 'Triangle Chase': return hsv(x+t/10,1,tri(x*3+t/4));
      case 'Lava Lamp': k=smooth(clamp((noise(x*2.5,t*.5)-.45)/.15));return hsv(.02+.1*k,1,.1+.9*k);
      case 'Heartbeat': return hsv(0,1,wave(t/.6)**8+.7*wave(t/.6+.3)**8);
      case 'Cylon Rainbow': return hsv(x+t/8,1,fall(tri(t/5)*n,6));
      case 'Twinkle Forest': return hsv(hash(i+5)>.92?.07:.33+hash(i+1)*.06,.9,wave(t*.8+hash(i)*7)**4);
      case 'Stripes': return hsv(Math.floor(fract(x+t/8)*4)/4);
      case 'Bouncing Dot': return hsv(.83,1,+(i===Math.round(tri(t/2)*(n-1))));
      case 'Perlin Painter': return hsv(noise(i*.04,t*.15),.6+.4*noise(i*.1+100));
      case 'Strobe': return hsv(t/6,1,.35+.45*wave(t*.65));
      case 'Pendulum': return hsv(.55,1,fall(wave(t/3)*(n-1),3)**2);
      case 'Galaxy': k=wave(t*.7+hash(i)*9)**8;return hsv(.72+noise(i*.1,t*.2)*.03,1-k*.3,k+.12*noise(i*.1,t*.2));
      case 'Frequency Rainbow': return hsv(b/8*.83,1,a.bands[b]);
      case 'Spectrum Bars': return hsv(b/8*.83,1,a.bands[b]>fract(x*8)?a.bands[b]:0);
      case 'VU Meter': return hsv((1-x)*.33,1,+(x<a.vu));
      case 'Beat Pulse': return hsv(t/20,1,a.beat);
      case 'Bass Bloom': return hsv(noise(i*.05+t*.2),1,a.bands[0]*1.3+.05);
      case 'Pitch Painter': return hsv(a.pitch*.83,1,clamp(1-Math.abs(x-a.pitch)*4)*(a.vu+.1));
      case 'Treble Sparkle': return hsv(.7+hash(i)*.15,.3,wave(t*4+hash(i)*7)**8*a.bands[6]*4);
      case 'Equalizer': k=Math.floor(x*7);return hsv(x*.83,1,mix(a.bands[k],a.bands[k+1],fract(x*7)));
      case 'Tile Bloom': k=(u*u+v*v)/32;return hsv(.78+k*.22,.76,.1+.7*wave(k-t/6));
      case 'Polar Silk': k=wave((v+3.5)/8+.24*wave(Math.abs(u)/5+t/9)-t/7);return hsv(.44+.2*k,.84,.09+.62*k*k);
      case 'Solar Weave': return hsv(0.06+xx*0.1,1,wave(xx+t*0.12)*wave(y-t*0.14));
      case 'Prism Steps': return hsv(floor((xx+y)*4+t*1.5)/8,1,0.7);
      case 'Moon Pool': return hsv(0.6+r*0.15,1,wave(r*2-t*0.24));
      case 'Lanterns': return hsv(0.07+0.04*wave(y+t*0.1),1,pow(wave(xx*2+t*0.16)*wave(y*2),2));
      case 'Mint Rain': return hsv(0.42,1,pow(wave(y+xx*xx*5+t*0.6),5));
      case 'Sunset': return hsv(0.86+y*0.24,1,0.45+0.5*wave(y*0.6+t*0.1));
      case 'Diamond Drift': return hsv(0.5+t*0.06,1,wave((abs(xx-0.5)+abs(y-0.5))*2-t*0.3));
      case 'Silk Road': return hsv(xx*0.7+t*0.04,1,pow(wave(y+wave(xx+t*0.2)*0.4),4));
      case 'Spectrum Towers': return hsv(xx*0.8,1,clamp((bandAt(xx*8)-y)*8,0,1));
      case 'Bass Sun': {
        const power = a.sunPower ?? a.bands[0];
        const disk = clamp((power * .78 - r + .12) * 4.2);
        const contrast = clamp((disk - .5) * (tune?.[4] ?? 100) / 100 + .5);
        const hue = (a.sunHue ?? 0) + .055 * r + .018 * Math.sin(t * 2 - r * 8);
        return color(hue + (tune?.[3] ?? 0) / 360,
          clamp((.8 + .32 * r) * (tune?.[2] ?? 100) / 100),
          contrast * Math.sqrt(power) * (tune?.[1] ?? 100) / 100);
      }
      case 'Vocal Veil': return hsv(0.38+y*0.24,1,a.bands[3]*wave(xx+y+t*0.3));
      case 'Crystal Rain': return hsv(0.56+xx*0.2,1,a.bands[6]*pow(wave(y+xx*xx*8+t),4));
      case 'Beat Diamonds': return hsv(0.87,1,a.beat*wave((abs(xx-0.5)+abs(y-0.5))*2));
      case 'Pitch Beacon': return hsv(a.pitch*0.8,1,a.vu*clamp(1-abs(xx-a.pitch)*4,0,1));
      case 'Stereo Petals': return hsv(0.1+xx*0.5,1,bandAt(abs(xx-0.5)*14)*wave(y+t*0.2));
      case 'Level Tide': return hsv(0.32-y*0.32,1,clamp((a.vu-y+0.05*wave(xx+t))*8,0,1));
      case 'Octave Orbit': return hsv(r,1,bandAt(r*10)*wave(r*3-t*0.4));
      case 'Cymatic Cube': return cube(a.rings,u,v,t);
      case 'White Light': return hsv(0,0,1);
      default: return [0,0,0];
    }
  }
  return {pixel,ring};
})();
if (typeof module!=='undefined') module.exports=PreviewPatterns;
