import * as T from 'three';
import {effect,table} from './weather.js';
import {fog} from './atmosphere.mjs';

export const ghostVertex=`
uniform highp sampler2D uRoutes;
uniform float uTime;
in vec4 aWalker;
out vec3 pointWorld,surface,cloth;
void main(){
    int row=int(aWalker.x)*2;
    float total=texelFetch(uRoutes,ivec2(0,row),0).w;
    float phase=fract(aWalker.y+uTime*aWalker.z/total)*256.;
    ivec2 a=ivec2(int(phase),row),b=ivec2((a.x+1)%256,row);
    vec3 p=mix(texelFetch(uRoutes,a,0).xyz,texelFetch(uRoutes,b,0).xyz,fract(phase));
    a.y++;b.y++;
    vec3 dir=normalize(mix(texelFetch(uRoutes,a,0).xyz,texelFetch(uRoutes,b,0).xyz,fract(phase)));
    mat3 basis=mat3(dir.z,0.,-dir.x,0.,1.,0.,dir);
    float t=uTime*1.7+aWalker.y*60.;
    cloth=position;
    vec3 body=position;
    body.xz+=vec2(.085*sin(t+body.z*6.),-.12+.06*cos(t+body.x*9.))*(1.-smoothstep(0.,.85,body.y));
    pointWorld=p+basis*body*aWalker.w+vec3(0.,.084*sin(t),0.);
    surface=basis*normal;
    gl_Position=projectionMatrix*viewMatrix*vec4(pointWorld,1.);
}`;

export const ghostFragment=`
uniform float uTime,uTwilight;
${fog}
in vec3 pointWorld,surface,cloth;
out vec4 result;
void main(){
    vec3 eye=normalize(cameraPosition-pointWorld);
    float rim=pow(1.-min(1.,abs(dot(normalize(surface),eye))),2.);
    float noise=.5+.26*sin(22.*cloth.x+uTime+sin(17.*cloth.y))+.24*sin(25.*cloth.z-2.*uTime+cloth.y*13.);
    float veil=smoothstep(.12,.81,cloth.y+.55*noise);
    float a=(.16+.44*rim+.14*noise)*veil;
    vec3 silk=mix(vec3(.19,.28,.48),vec3(.81,1.43,1.72),rim);
    result=vec4(extinction(silk,pointWorld)*a,a);
}`;

export function processionMesh(routes,u){
    const count=routes.length/2048;
    u.uRoutes={value:table(routes,256)};
    const vertices=[],indices=[];
    // Shared rings from hem to crown leave no interior shoulder faces.
    // Height, half width, depth, forward offset and fold strength.
    const rings=[
        [0,.47,.36,0,1],[.55,.36,.27,0,1],[1.1,.29,.2,0,1],
        [1.31,.4,.24,0,.7],[1.41,.34,.21,0,.45],[1.49,.22,.19,.01,.2],
        [1.56,.2,.215,.025,0],[1.69,.23,.26,.035,0],
        [1.82,.21,.235,.025,0],[1.92,.155,.17,.01,0],[1.98,.08,.09,0,0]
    ];
    const sides=24;
    rings.forEach(([height,radius,depth,offset,folds],j)=>{
        for(let k=0;k<sides;k++){
            const theta=k*2*Math.PI/sides;
            const fold=1+.084*folds*Math.sin(8*theta);
            vertices.push(radius*Math.sin(theta)*fold,height,offset+depth*Math.cos(theta)*fold);
            const a=j*sides+k,b=j*sides+(k+1)%sides;
            if(j)indices.push(a-sides,b-sides,a,a,b-sides,b);
        }
    });
    const top=vertices.length/3;
    vertices.push(0,2,0);
    for(let k=0;k<sides;k++)indices.push(top-sides+k,top-sides+(k+1)%sides,top);
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const walkers=new Float32Array(96*4);
    for(let i=0;i<96;i++){
        const route=i%count;
        const offset=(route*.618034+Math.floor(i/count)/Math.ceil((96-route)/count))%1;
        walkers.set([route,(offset+1-5/routes[route*2048+3])%1,.82+.39*((route*.37)%1),.86+.21*((i*.73)%1)],4*i);
    }
    geometry.setAttribute('aWalker',new T.InstancedBufferAttribute(walkers,4));
    const mesh=effect(u,geometry,96,ghostVertex,ghostFragment);
    // Blend only the nearest side of the veil.
    mesh.material.side=T.FrontSide;
    mesh.renderOrder=2;
    return mesh;
}
