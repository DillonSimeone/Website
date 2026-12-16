import * as T from 'three';
import {panes,vertexShader} from './tower.js';

export function phaseAt(u,phase){
    const t=.5-.5*Math.cos(phase*2*Math.PI);
    u.uTwilight.value=t;
    u.uLightDir.value.setFromSphericalCoords(1,(86-10*t)*Math.PI/180,1.15+1.14*t);
}

export function fit(camera,light,u){
    const dir=u.uLightDir.value;
    const center=camera.getWorldDirection(new T.Vector3());
    // Keep the map near the viewer on foot and under the aim point from above.
    const aim=Math.min(155,Math.max(65,camera.position.y/Math.max(.1,-center.y)));
    const reach=65+(aim-65)*T.MathUtils.smoothstep(-center.y,0,.4);
    center.multiplyScalar(reach).add(camera.position);
    center.y=24;
    light.position.copy(dir);
    light.lookAt(0,0,0);
    center.applyQuaternion(light.quaternion.clone().invert());
    for(const key of ['x','y']){
        const step=(key==='x'?400:240)/2048;
        center[key]=Math.round(center[key]/step)*step;
    }
    center.applyQuaternion(light.quaternion);
    light.position.copy(center).addScaledVector(dir,1640);
    light.updateMatrixWorld();
    u.uShadow.value.multiplyMatrices(light.projectionMatrix,light.matrixWorldInverse);
}

export const skyVertex=`
out vec3 ray;
void main(){
    ray=position;
    vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
    gl_Position=p.xyww;
}`;
import {fog} from './atmosphere.mjs';
export const skyFragment=`
in vec3 ray;
uniform float uTwilight;
${fog}
uniform vec3 uLightDir;
uniform bool baking;
out vec4 result;
float randomStar(vec3 p){
    p=fract(p*.1031);
    p+=dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
}
void main(){
    vec3 d=normalize(ray);
    float t=uTwilight;
    vec3 horizon=mix(vec3(1.22,.108,.042),vec3(.195,.048,.139),t);
    vec3 zenith=mix(vec3(.125,.048,.275),vec3(.011,.009,.062),t);
    vec3 color=mix(horizon,zenith,1.-exp(-4.*abs(d.y)));
    float angle=length(d-uLightDir);
    float aa=max(.0001,length(fwidth(d)));
    color+=mix(vec3(2.2,.71,.12),vec3(.24,.32,.61),t)*exp(-angle*6.);
    vec3 p=d*145.;
    float seed=randomStar(floor(p));
    float star=length(fract(p)-.5);
    color+=vec3(.85,.88,1.)*smoothstep(.04,.33,d.y)*smoothstep(.18,.8,t)
        *step(.88,seed)*(1.-smoothstep(.035,.08+aa*80.,star))*min(1.,.001/aa)*seed*2.;
    if(!baking){
        float sun=(1.-smoothstep(.22,.6,t))*(1.-smoothstep(.023-aa,.023+aa,angle));
        float moon=smoothstep(.4,.78,t)*(1.-smoothstep(.017-aa,.017+aa,angle));
        color+=sun*vec3(17,10,4)+moon*vec3(2.5,3.,5.);
    }
    color=mix(color,vec3(.018,.01,.028),smoothstep(.0,.18,-d.y));
    result=vec4(baking?color:extinction(color,cameraPosition+d*6000.),1);
}`;

export const filterFragment=`
in vec3 ray;
uniform samplerCube sourceCube;
uniform float rough;
out vec4 result;
void main(){
    vec3 n=normalize(ray);
    if(rough==0.){result=textureLod(sourceCube,n,0.);return;}
    vec3 x=normalize(cross(abs(n.y)<.999?vec3(0,1,0):vec3(1,0,0),n));
    vec3 y=cross(n,x);
    vec3 sum=vec3(0);
    float weight=0.;
    float a=rough*rough;
    for(uint i=0u;i<128u;i++){
        uint b=i;
        float v=0.;
        for(int j=0;j<7;j++){v=v*2.+float(b&1u);b>>=1u;}
        v/=128.;
        float phi=float(i)*6.2831853/128.;
        float c=sqrt((1.-v)/(1.+(a*a-1.)*v));
        vec3 h=c*n+sqrt(max(0.,1.-c*c))*(cos(phi)*x+sin(phi)*y);
        vec3 l=reflect(-n,h);
        float w=max(dot(n,l),0.);
        sum+=textureLod(sourceCube,l,0.).rgb*w;
        weight+=w;
    }
    result=vec4(sum/weight,1.);
}`;

export const captureFragment=`
in vec2 meters;
in vec3 world;
flat in vec4 metrics;
flat in vec4 detail;
flat in vec4 category;
uniform vec3 uLightDir;
out vec4 result;
${panes}
void main(){
    vec4 glass=pane(meters,metrics.w*51.);
    vec3 wall=vec3(.075,.042,.066)*(.48+max(dot(normalize(cross(dFdx(world),dFdy(world))),uLightDir),0.));
    result=vec4(wall+(detail.x==0.?glass.a*glass.rgb*1.8:vec3(0)),1);
}`;

export function shader(uniforms,vertexShader,fragmentShader,options={}){
    return new T.ShaderMaterial({glslVersion:T.GLSL3,uniforms,vertexShader,fragmentShader,...options});
}
export function dome(u,fragment=skyFragment){
    const sky=new T.Mesh(new T.BoxGeometry(2,2,2),shader(u,skyVertex,fragment,
        {side:T.BackSide,depthWrite:false}));
    sky.frustumCulled=false;
    sky.renderOrder=-10;
    return sky;
}

export function bake(renderer,city,u,hdr){
    const maxMip=7, size=2**maxMip;
    const source=new T.WebGLCubeRenderTarget(size,{...hdr,minFilter:T.LinearFilter,generateMipmaps:false});
    const capture=new T.Scene(), sky=dome(u);
    const material=shader(u,vertexShader,captureFragment,{side:T.DoubleSide});
    capture.add(sky);
    const parent=city.group.parent;
    capture.add(city.group);
    city.floor.visible=false;
    for(const {mesh} of city.chunks){
        mesh.visible=mesh.count>0;
        mesh.material=material;
    }
    const filter=dome({sourceCube:{value:source.texture},rough:{value:0}},filterFragment);
    const cam=new T.CubeCamera(.1,8000,source);
    cam.position.set(0,4,city.avenue);
    const targets=[];
    u.baking.value=true;
    u.uMaxMip.value=maxMip;
    for(const key of ['uSunEnv','uMoonEnv']){
        phaseAt(u,targets.length*.5);
        cam.update(renderer,capture);
        const dest=new T.WebGLCubeRenderTarget(size,{...hdr,depthBuffer:false,
            generateMipmaps:false,minFilter:T.LinearMipmapLinearFilter});
        // r160 allocates one framebuffer per supplied level per face.
        dest.texture.mipmaps=Array.from({length:maxMip+1},()=>({}));
        const probe=new T.CubeCamera(.1,10,dest);
        for(let mip=0;mip<=maxMip;mip++){
            dest.viewport.set(0,0,size>>mip,size>>mip);
            probe.activeMipmapLevel=mip;
            filter.material.uniforms.rough.value=mip/maxMip;
            probe.update(renderer,filter);
        }
        u[key].value=dest.texture;
        targets.push(dest);
    }
    u.baking.value=false;
    source.dispose();
    material.dispose();
    for(const obj of [sky,filter]){obj.material.dispose();obj.geometry.dispose();}
    parent.add(city.group);
    city.floor.visible=true;
    for(const {mesh} of city.chunks)mesh.material=city.material;
    return targets;
}

// Orthographic coverage in light space. At grazing angles the vertical
// projection of the city is much shorter than its horizontal span.
export function fitWide(camera,light,u,radius,local){
    const dir=u.uLightDir.value;
    const center=new T.Vector3(0,21,0);
    if(local){
        const aim=camera.getWorldDirection(new T.Vector3());
        center.x=camera.position.x+aim.x*95;
        center.z=camera.position.z+aim.z*95;
    }
    const half=local?Math.min(radius,650):radius;
    const vertical=half*dir.y+85;
    light.left=-half;light.right=half;
    light.top=vertical;light.bottom=-vertical;
    light.near=.1;light.far=2*radius+200;
    light.updateProjectionMatrix();
    light.position.copy(dir);
    light.lookAt(0,0,0);
    const q=light.quaternion;
    center.applyQuaternion(q.clone().invert());
    const pixels=local?1024:2048;
    center.x=Math.round(center.x*pixels/(2*half))*2*half/pixels;
    center.y=Math.round(center.y*1024/(2*vertical))*2*vertical/1024;
    center.applyQuaternion(q);
    light.position.copy(center).addScaledVector(dir,radius+100);
    light.updateMatrixWorld();
    (local?u.uMidMatrix:u.uFarMatrix).value.multiplyMatrices(light.projectionMatrix,light.matrixWorldInverse);
}
