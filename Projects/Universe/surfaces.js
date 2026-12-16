import {lighting} from './lighting.js';

export const parallax=`
vec3 room(Bay bay,vec3 ray,float seed){
    vec2 cell=bay.cell;
    vec2 id=bay.id;
    vec3 start=vec3(clamp(bay.q/cell+.5,.001,.999),0.);
    vec3 r=ray/vec3(cell,3.);
    vec3 dist=(step(vec3(0),r)-start)/(mix(vec3(-1),vec3(1),step(vec3(0),r))*max(abs(r),vec3(.00001)));
    dist=mix(dist,vec3(1e6),lessThan(abs(r),vec3(.00001)));
    float t=min(dist.x,min(dist.y,dist.z));
    vec3 hit=start+t*r;
    float x=dist.x==t?hit.z:hit.x;
    float light=hash(id+seed);
    float ribs=smoothstep(.025,.055,abs(fract(4.*x)-.5));
    float niche=exp(-32.*length(vec2(x-.5,hit.y-.36)));
    float glow=light>.38?1.5+.12*sin(uTime*5.+light*100.):.38;
    return vec3(1.,.8,.72)*glow*((hit.y<.001?.36:dist.z==t?.95:.61)*(.45+.55*ribs)+4.*niche);
}`;

export const floorVertex=`
out vec3 world;
void main(){
    world=(modelMatrix*vec4(position,1.)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;
import {puddles} from './atmosphere.mjs';
export const floorFragment=`
${lighting}
${puddles}
uniform mat4 uMirrorMatrix;
uniform sampler2D uMirror;

uniform highp sampler2D uStreets;
uniform float uMirrorMip;
in vec3 world;
out vec4 result;
float lobe(uint index,vec3 p){
    if(index==0u)return 0.;
    int i=3*(int(index)-1);
    vec4 f=owner(i), pose=owner(i+1);
    vec2 face=pose.xy,side=vec2(face.y,-face.x);
    vec2 delta=p.xz-f.xy;
    float across=dot(delta,face)-f.w*.82;
    if(pose.w<.5||across<=0.||across>17.)return 0.;
    float along=dot(delta,side);
    vec3 Q=vec3(f.x,min(4.,pose.z*.23),f.y)+vec3(face.x,0.,face.y)*f.w*.82;
    vec3 normal=normalize(vec3(face.x,-.09,face.y));
    float incidence=max(0.,dot(normal,uLightDir));
    float spec=pow(max(0.,dot(reflect(-uLightDir,normal),normalize(p-Q))),18.);
    float focus=1.-smoothstep(.25,1.,abs(along)/max(2.,f.z));
    float fall=1.-smoothstep(4.,17.,across);
    return spec*incidence*focus*fall*(owner(i+2).w==1.?1.:.55);
}
vec3 convergence(vec3 p,vec3 visibility,float distanceToEye){
    ivec2 c=cellAt(p);
    if(outsideGrid(c)||distanceToEye>140.)return vec3(0);
    uvec2 ids=texelFetch(uPairs,c,0).rg;
    float a=lobe(ids.x,p),b=lobe(ids.y,p);
    vec2 edge=abs(fract((p.xz-uOrigin)/12.)-.5);
    float fade=(1.-smoothstep(75.,140.,distanceToEye))*(1.-smoothstep(.34,.5,max(edge.x,edge.y)));
    return incident()*visibility*min(.16,.09*(a+b)+.14*a*b)*fade;
}
void main(){
    vec3 v=normalize(cameraPosition-world);
    float mask=uWetness>0.?.67*moisture(world.xz*.19)+.33*moisture(world.xz*.52):1.;
    float wet=smoothstep(.0,.18,uWetness-.82*mask);
    vec2 slope=ripples(world.xz,wet);
    vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
    float rough=mix(.32,.045,wet);
    vec4 clip=uMirrorMatrix*vec4(world,1.);
    vec2 uv=.5+.5*clip.xy/max(clip.w,.001)+n.xz*.083;
    vec2 border=min(uv,1.-uv);
    float fade=smoothstep(0.,.055,min(border.x,border.y))*step(.001,clip.w);
    vec3 ray=reflect(-v,n);
    // Prefilter subpixel highlights and widen the footprint across ripple edges.
    vec2 footprint=fwidth(uv)*vec2(textureSize(uMirror,0));
    float filterMip=log2(max(2.,max(footprint.x,footprint.y)));
    float grazing=1.-clamp(dot(v,n),0.,1.);
    float mip=max(rough*uMirrorMip,filterMip)+.65*grazing*grazing;
    vec3 reflection=textureLod(uMirror,uv,mip).rgb;
    vec3 fallback=environment(ray,rough);
    float fresnel=.19+.81*pow(grazing,5.);
    vec2 d=abs(world.xz);
    ivec2 cell=clamp(cellAt(world),ivec2(0),ivec2(uGrid)-1);
    vec4 road=texelFetch(uStreets,cell,0);
    vec2 segment=road.zw-road.xy;
    vec2 delta=world.xz-road.xy;
    float t=dot(delta,segment)/max(.001,dot(segment,segment));
    float dist=length(delta-segment*clamp(t,0.,1.));
    float aa=max(.006,length(fwidth(world.xz)));
    float lines=(1.-smoothstep(.04-aa,.04+aa,abs(dist-2.35)))*min(1.,.11/aa)
        *smoothstep(.0,.1,min(t,1.-t));
    // Keep the two processional avenues continuous across segment junctions.
    float axis=min(abs(world.x),abs(world.z));
    if(axis<6.)lines=(1.-smoothstep(.045-aa,.045+aa,abs(axis-3.6)))*min(1.,.12/aa);
    float nl=max(dot(n,uLightDir),0.);
    vec3 visibility=shadow(world,nl);
    vec3 direct=incident()*visibility*nl;
    float range=length(cameraPosition-world);
    vec3 base=mix(vec3(.024,.019,.038),vec3(.69,.41,.18),lines);
    float glint=pow(max(0.,dot(ray,uLightDir)),180.);
    vec3 color=base*(.29+direct+lanterns(world,n)*3.)+direct*glint*1.5;
    // The mirror already integrated both legs of the reflected path.
    color+=fresnel*(1.-fade)*fallback;
    color=extinction(color+convergence(world,visibility,range),world);
    result=vec4(color+fade*fresnel*reflection,1.);
}`;
