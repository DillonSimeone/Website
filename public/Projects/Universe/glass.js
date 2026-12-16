import {panes} from './tower.js';

export const copyScene=`
in vec2 coord;
uniform highp sampler2D roomColor,roomDepth;
out vec4 result;
void main(){
    result=texture(roomColor,coord);
    gl_FragDepth=texture(roomDepth,coord).r;
}`;

export const glassFragment=`
in vec3 world,norm;
in vec2 meters;
flat in vec4 metrics,category,detail;
uniform highp sampler2D roomColor,roomDepth;
uniform samplerCube uSunEnv,uMoonEnv;
uniform float uTime,uTwilight,uRainIntensity,uOccupied;
out vec4 result;
${panes}

const float H=.108, pairLength=H*2.41421356;
float offsetAt(float pair,float lane){
    float k=pair+floor(4.*hash(vec2(lane,2.)));
    // Randomize the direction at each center crossing. Even boundaries
    // always meet at the center, odd ones are exactly H away.
    return mod(k,2.)*H*mix(-1.,1.,step(.5,hash(vec2(lane,floor(k*.5)))));
}
vec2 route(float s,float lane){
    float i=floor(s/pairLength);
    float f=clamp((s-i*pairLength-H)/(pairLength-H),0.,1.);
    return vec2(mix(offsetAt(i,lane),offsetAt(i+1.,lane),f),2.*i*H+min(H,s-i*pairLength)+H*f);
}
float drops(vec2 p){
    float lane=floor(p.x/.32);
    p.x-=(lane+.5)*.32;
    p.y=facade.y-p.y;
    float seed=hash(vec2(lane,metrics.w));
    float spacing=1.05+seed;
    // Wind reverses individual lanes. Fade the wake at each reversal.
    float phase=uTime*.73+seed*6.283185;
    float head=.45*uTime+1.1*sin(phase)+seed*12.;
    float speed=.45+.803*cos(phase);
    float strength=0.;
    for(int j=-1;j<=1;j++){
        float n=floor(p.y/H)+float(j);
        float start=floor(n*.5)*pairLength+mod(n,2.)*H;
        vec2 a=route(start,lane),v=route(start+mix(H,pairLength-H,mod(n,2.)),lane)-a;
        float f=clamp(dot(p-a,v)/max(dot(v,v),1e-6),0.,1.);
        vec2 q=p-a-f*v;
        float s=start+f*length(v);
        float behind=mod((head-s)*sign(speed),spacing);
        vec2 cap=p-route(s+mod(head-s+.5*spacing,spacing)-.5*spacing,lane);
        float wake=smoothstep(.0,.28,abs(speed));
        strength=max(strength,max(wake*exp(-behind/.22-dot(q,q)/.000065),exp(-dot(cap,cap)/.00029)));
    }
    return strength*uRainIntensity*smoothstep(0.,.08,min(p.y,facade.y-p.y));
}
void main(){
    if(detail.z!=uOccupied||detail.x!=0.)discard;
    vec4 g=roomPane(meters,metrics.w*51.);
    float h=uRainIntensity>0.?drops(meters):0.;
    float edge=smoothstep(.5,.94,g.a);
    vec2 slope=vec2(dFdx(h),dFdy(h));
    if(g.a<=.5)discard;
    vec2 pixel=1./vec2(textureSize(roomColor,0));
    vec2 uv0=gl_FragCoord.xy*pixel;
    vec2 delta=clamp(slope*13.+.35*sin(meters*19.),vec2(-3.),vec2(3.))*pixel*edge;
    float z=texture(roomDepth,uv0).r;
    float dz=abs(texture(roomDepth,uv0+delta).r-z);
    delta*=1.-smoothstep(.012,.08,dz/max(1.-z,.00001));
    vec3 view=normalize(cameraPosition-world),N=-normalize(norm);
    vec3 R=reflect(-view,normalize(N+vec3(slope*.15,0.)));
    vec3 env=mix(textureLod(uSunEnv,R,1.).rgb,textureLod(uMoonEnv,R,1.).rgb,uTwilight);
    float fresnel=.055+.78*pow(1.-clamp(dot(N,view),0.,1.),5.);
    vec3 through=texture(roomColor,uv0+delta).rgb*(.68+.46*g.rgb)+.11*g.rgb;
    vec3 glass=mix(through,env,fresnel)+h*vec3(.23,.19,.15);
    result=vec4(mix(vec3(.028,.018,.025),glass,edge*smoothstep(.005,.05,length(g.rgb))),1.);
}`;
