import * as T from 'three';
import {fog} from './atmosphere.mjs';

export function table(data,width){
    const texture=new T.DataTexture(data,width,data.length/(4*width),T.RGBAFormat,T.FloatType);
    texture.needsUpdate=true;
    return texture;
}

export function effect(u,geometry,count,vertexShader,fragmentShader){
    const material=new T.ShaderMaterial({uniforms:u,vertexShader,fragmentShader,glslVersion:T.GLSL3,
        // Preserve the opaque selection mask under precipitation and ghosts.
        transparent:true,premultipliedAlpha:true,blending:T.CustomBlending,
        blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,
        blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor,
        depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
    const mesh=new T.InstancedMesh(geometry,material,count);
    mesh.frustumCulled=false;
    return mesh;
}

export const particleVertex=`
uniform float uTime,uRainIntensity,uSnow,uOccupied;
uniform int uCells;
uniform highp sampler2D uLots,uRoofs;
out vec2 coord;
out float alpha,snow;
out vec3 pointWorld;
vec4 readAt(highp sampler2D tex,int i){return texelFetch(tex,ivec2(i%1024,i/1024),0);}
bool blocked(vec3 p){
    ivec2 cell=ivec2(floor(p.xz/12.))+uCells/2;
    if(any(lessThan(cell,ivec2(0)))||any(greaterThanEqual(cell,ivec2(uCells))))return false;
    vec2 span=readAt(uLots,cell.y*uCells+cell.x).xy;
    for(int j=0;j<int(span.y);j++){
        int id=int(readAt(uLots,int(span.x)+j).x);
        vec4 lot=readAt(uRoofs,id*2),bounds=readAt(uRoofs,id*2+1);
        if(bounds.x<=0.||p.y>bounds.y)continue;
        vec2 local=mat2(lot.w,lot.z,-lot.z,lot.w)*(p.xz-lot.xy);
        if(max(abs(local.x),abs(local.y))<bounds.x+(float(id)==uOccupied?.08:0.))return true;
    }
    return false;
}
float hashID(uint x){
    x=(x^(x>>16u))*0x7feb352du;
    x=(x^(x>>15u))*0x846ca68bu;
    return float(x^(x>>16u))/4294967296.;
}
void main(){
    uint i=uint(gl_InstanceID)*5u;
    vec3 seed=vec3(hashID(i),hashID(i+1u),hashID(i+2u));
    snow=step(.5,hashID(i+3u));
    float phase=6.283*hashID(i+4u);
    vec3 extent=vec3(52,32,52);
    vec3 velocity=mix(vec3(2.6,-22.-seed.x*6.,.9),vec3(.68,-1.3-seed.x,.24),snow);
    vec3 drift=uTime*velocity+snow*vec3(sin(uTime+phase),0.,cos(phase+uTime*.7))*.58;
    vec3 delta=mod(seed*extent+drift-cameraPosition+.5*extent,extent)-.5*extent;
    vec3 p=cameraPosition+delta;
    vec3 edge=abs(delta)/extent;
    alpha=mix(uRainIntensity,uSnow,snow)*smoothstep(.2,1.4,length(delta))
        *(1.-smoothstep(.39,.5,max(max(edge.x,edge.y),edge.z)))*smoothstep(.0,.33,p.y);
    if(alpha<=0.||blocked(p)){gl_Position=vec4(2,2,2,1);return;}
    vec2 axis=(mat3(viewMatrix)*velocity).xy;
    float speed=length(axis);
    axis=speed>.001?axis/speed:vec2(0,1);
    vec2 size=mix(vec2(.023,.065+.018*speed),vec2(.057+.041*seed.z),snow);
    vec2 offset=mat2(axis.y,-axis.x,axis.x,axis.y)*(position.xy*size);
    coord=position.xy*2.;
    pointWorld=p;
    gl_Position=projectionMatrix*(viewMatrix*vec4(p,1.)+vec4(offset,0.,0.));
}`;

export const particleFragment=`
uniform float uTwilight;
${fog}
in vec2 coord;
in float alpha,snow;
in vec3 pointWorld;
out vec4 result;
void main(){
    float a=alpha*mix(.44,.89,snow)*(1.-smoothstep(.12,1.,dot(coord,coord)));
    result=vec4(extinction(vec3(.93,1.12,1.45),pointWorld)*a,a);
}`;

export function precipitation(city,u){
    const {lookup,size}=city.data.procession;
    const lots=table(lookup,1024);
    const data=new Float32Array(4096*Math.ceil(city.records.length/512));
    const roofs=table(data,1024);
    Object.assign(u,{uCells:{value:size},uLots:{value:lots},uRoofs:{value:roofs}});
    const mesh=effect(u,new T.PlaneGeometry(),30000,particleVertex,particleFragment);
    mesh.renderOrder=3;
    let time;
    function update(){
        mesh.visible=u.uRainIntensity.value+u.uSnow.value>0;
        if(!mesh.visible||time===city.time)return;
        time=city.time;
        for(const r of city.records){
            data.set([r.x,r.z,Math.sin(r.yaw),Math.cos(r.yaw),r.state?r.width*.5:0,r.height||0],8*r.id);
        }
        roofs.needsUpdate=true;
    }
    return {mesh,update,dispose(){lots.dispose();roofs.dispose();}};
}
