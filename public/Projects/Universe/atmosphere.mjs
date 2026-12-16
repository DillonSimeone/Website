export const fog=`
uniform float uFog;
vec3 extinction(vec3 color,vec3 p){
    if(uFog<=0.)return color;
    // Mirror rays follow a folded path through positive world heights.
    float eye=abs(cameraPosition.y), y=max(p.y,0.);
    float k=.036;
    float h=k*abs(y-eye);
    float mean=exp(-min(60.,k*min(y,eye)))*(h<.001?1.-.5*h:(1.-exp(-h))/h);
    float dist=distance(cameraPosition,p);
    if(cameraPosition.y<0.){
        float integral=2.-exp(-k*eye)-exp(-k*y);
        mean=eye+y<.01?1.:integral/(k*(eye+y));
    }
    vec3 horizon=mix(vec3(1.22,.108,.042),vec3(.195,.048,.139),uTwilight);
    return mix(color,horizon,1.-exp(-min(60.,uFog*dist*mean)));
}`;

export const puddles=`
uniform float uWetness,uRainIntensity;
float dropHash(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
}
float moisture(vec2 p){
    vec2 i=floor(p),f=smoothstep(0.,1.,fract(p));
    return mix(mix(dropHash(i),dropHash(i+vec2(1,0)),f.x),
               mix(dropHash(i+vec2(0,1)),dropHash(i+1.),f.x),f.y);
}
vec2 ripples(vec2 p,float wet){
    float strength=wet*uRainIntensity*(1.-smoothstep(12.,42.,distance(p,cameraPosition.xz)))
        *(1.-smoothstep(.025,.11,length(fwidth(p))));
    if(strength<=0.)return vec2(0.);
    vec2 slope=vec2(0.);
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
        vec2 id=floor(p)+vec2(i,j);
        vec2 q=p-id-vec2(dropHash(id),dropHash(id+17.));
        float age=fract(uTime*1.35+dropHash(id+54.));
        float d=length(q)-.78*age;
        float a=.003*exp(-3.*age-d*d/.0012)*smoothstep(0.,.06,age)*(1.-smoothstep(.7,1.,age));
        slope+=-2.*d*a*q/(.0012*max(length(q),.0001));
    }
    return strength*slope;
}`;

export function climate(u){
    let auto=false,target=0,elapsed=6;
    const weights=[1,0,0,0];
    let from=weights.slice();
    function start(index){
        from=weights.slice();
        target=index;
        elapsed=0;
    }
    return {
        weights,
        select(mode){
            auto=mode==='auto';
            start(auto?(target+1)%4:['clear','rain','fog','snow'].indexOf(mode));
        },
        update(dt){
            while(dt>0){
                const step=Math.min(dt,elapsed<6 ? .1 : dt,auto?51-elapsed:dt);
                elapsed+=step;
                dt-=step;
                const f=Math.min(1,elapsed/6),s=f*f*(3-2*f);
                for(let i=0;i<4;i++)weights[i]=from[i]*(1-s)+(i===target?s:0);
                const wet=u.uWetness,rain=weights[1];
                wet.value+=(rain-wet.value)*(1-Math.exp(-step/(rain>wet.value?2:23)));
                if(auto&&elapsed>=51)start((target+1)%4);
            }
            u.uRainIntensity.value=weights[1];
            u.uFog.value=.003*weights[1]+.024*weights[2]+.006*weights[3];
            u.uSnow.value=weights[3];
        }
    };
}
