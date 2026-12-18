import * as T from 'three';

function table(data,width,integer=false){
    const tex=new T.DataTexture(data,width,data.length/(width*(integer?2:4)),
        integer?T.RGIntegerFormat:T.RGBAFormat,integer?T.UnsignedIntType:T.FloatType);
    // r160 otherwise passes unsized RG_INTEGER to WebGL2 texStorage2D.
    if(integer)tex.internalFormat='RG32UI';
    tex.needsUpdate=true;
    return tex;
}

export function grid(city,u){
    const {min,max}=city.extent;
    const origin=new T.Vector2(min.x-24,min.z-24);
    const w=Math.ceil((max.x-origin.x+24)/12), h=Math.ceil((max.z-origin.y+24)/12);
    const cells=w*h, floats=n=>new Float32Array(Math.ceil(n/4096)*4096);
    const files=floats(city.records.length*12), lamps=floats(cells*32);
    const faces=new Uint32Array(cells*2);
    const scores=new Float32Array(cells*4), distances=new Float32Array(cells*2);
    const lights=table(lamps,1024), owners=table(files,1024), pairs=table(faces,w,true);
    // Store nearest segments for finite, arbitrary-angle street markings.
    const roads=new Float32Array(cells*4),nearest=new Float32Array(cells).fill(Infinity);
    const segments=city.data.streets;
    for(let k=0;k<segments.length;k+=4){
        const [x,z,X,Z]=segments.subarray(k,k+4);
        const dx=X-x,dz=Z-z;
        const left=Math.max(0,Math.floor((Math.min(x,X)-origin.x-10)/12));
        const right=Math.min(w-1,Math.floor((Math.max(x,X)-origin.x+10)/12));
        const top=Math.max(0,Math.floor((Math.min(z,Z)-origin.y-10)/12));
        const bottom=Math.min(h-1,Math.floor((Math.max(z,Z)-origin.y+10)/12));
        for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
            const u=origin.x+i*12+6-x,v=origin.y+j*12+6-z;
            const t=Math.max(0,Math.min(1,(u*dx+v*dz)/(dx*dx+dz*dz)));
            const d=(u-t*dx)**2+(v-t*dz)**2,cell=j*w+i;
            if(d>=nearest[cell])continue;
            nearest[cell]=d;
            roads.set([x,z,X,Z],4*cell);
        }
    }
    const markings=table(roads,w);
    const colors=floats(city.records.length*4);
    const hues=[[1.22,.83,.58],[.58,1.14,1.28],[.89,.72,1.46],[.62,1.32,.86],[1.34,.69,.83],[1.17,1.04,.68]];
    for(const [,ids] of city.data.districts){
        const hue=hues[city.data.files[ids[0]].seed%hues.length];
        for(const id of ids)colors.set(hue,4*id);
    }
    const palette=table(colors,1024);
    Object.assign(u,{uStreets:{value:markings},uOrigin:{value:origin},uGrid:{value:new T.Vector2(w,h)},
        uOwners:{value:owners},uLights:{value:lights},uPairs:{value:pairs},
        uDistrict:{value:palette}});
    const occupancy=new Uint8Array(cells);
    let time,overflow,count,crowded,lit;
    function update(){
        if(time===city.time)return;
        time=city.time;
        overflow=count=crowded=lit=0;
        occupancy.fill(0);
        files.fill(0); lamps.fill(0); faces.fill(0); scores.fill(0); distances.fill(Infinity);
        const repeats=Math.ceil(256/Math.max(1,city.total));
        for(const r of city.records){
            if(!r.state)continue;
            const {x,z,width,height,id,yaw,metrics,type}=r;
            const sin=Math.sin(yaw),cos=Math.cos(yaw);
            files.set([x,z,width/2,width/2,sin,cos,height,1,metrics[3],metrics[1],metrics[2],type],id*12);
            const street=[r.streetX,r.streetZ];
            const row=Math.floor((street[1]-origin.y)/12);
            const column=Math.floor((street[0]-origin.x)/12);
            for(let j=row-1;j<=row+1;j++)for(let i=column-1;i<=column+1;i++){
                const u=origin.x+i*12+6,v=origin.y+j*12+6;
                const d=Math.hypot(u-street[0],v-street[1]);
                if(d>12||(u-x)*sin+(v-z)*cos<width*.43)continue;
                const first=2*(j*w+i);
                const other=city.records[faces[first]-1];
                const opposing=other&&Math.cos(other.yaw-yaw)<-.72;
                const slot=first+(opposing?1:0);
                if(d>=distances[slot])continue;
                if(!opposing&&faces[first+1]&&Math.cos(city.records[faces[first+1]-1].yaw-yaw)>=-.72){
                    faces[first+1]=0;distances[first+1]=Infinity;
                }
                faces[slot]=id+1;
                distances[slot]=d;
            }
            for(let k=0;k<repeats;k++){
                const seed=(metrics[3]+k*.618034)%1;
                const offset=(seed-.5)*width*.74, reach=width*.5+.6;
                const X=seed<.32?street[0]-sin*3:x+sin*reach+offset*cos;
                const Z=seed<.32?street[1]-cos*3:z+cos*reach-offset*sin;
                const Y=2+seed*2;
                const power=5+8*seed,R=13+4*seed;
                count++;
                const colMin=Math.max(0,Math.floor((X-R-origin.x)/12));
                const colMax=Math.min(w-1,Math.floor((X+R-origin.x)/12));
                const rowMin=Math.max(0,Math.floor((Z-R-origin.y)/12));
                const rowMax=Math.min(h-1,Math.floor((Z+R-origin.y)/12));
                for(let j=rowMin;j<=rowMax;j++)
                for(let i=colMin;i<=colMax;i++){
                    const dx=Math.max(0,Math.abs(X-origin.x-i*12-6)-6);
                    const dz=Math.max(0,Math.abs(Z-origin.y-j*12-6)-6);
                    const d=dx*dx+dz*dz;
                    if(d>=R*R)continue;
                    const score=power*(1-d/(R*R))**2/Math.max(.25,d);
                    const cell=j*w+i;
                    if(!occupancy[cell])lit++;
                    if(occupancy[cell]===4)crowded++;
                    if(occupancy[cell]<5)occupancy[cell]++;
                    let slot=cell*4;
                    for(let a=slot+1;a<(j*w+i)*4+4;a++)if(scores[a]<scores[slot])slot=a;
                    if(scores[slot])overflow++;
                    if(score<=scores[slot])continue;
                    scores[slot]=score;
                    lamps.set([X,Y,Z,R,power,.31*power,.065*power,id],slot*8);
                }
            }
        }
        for(const t of [lights,owners,pairs])t.needsUpdate=true;
    }
    update();
    return {update,get overflow(){return overflow;},get count(){return count;},
        get crowded(){return crowded;},get lit(){return lit;},
        dispose(){for(const t of [lights,owners,pairs,markings,palette])t.dispose();}};
}

import {fog} from './atmosphere.mjs';
export const lighting=`
uniform samplerCube uSunEnv,uMoonEnv;
uniform float uMaxMip,uTwilight,uTime;
${fog}
uniform vec3 uLightDir;
uniform mat4 uShadow,uMidMatrix,uFarMatrix;
uniform float uAltitude,uDepthRange;
uniform highp sampler2D uMidDepth,uFarDepth;
uniform highp sampler2D uFirst,uOpaque,uTransmission,uLights,uOwners;
uniform highp usampler2D uPairs;
uniform vec2 uOrigin,uGrid;
vec3 environment(vec3 ray,float roughness){
    float lod=clamp(roughness,0.,1.)*uMaxMip;
    return mix(textureLod(uSunEnv,ray,lod).rgb,textureLod(uMoonEnv,ray,lod).rgb,uTwilight);
}
vec3 incident(){return mix(vec3(5.,1.93,.65),vec3(.65,.95,1.64),uTwilight);}
float coverage(vec3 s){
    vec3 e=abs(s-.5);
    return 1.-smoothstep(.32,.48,max(e.x,max(e.y,e.z)));
}
float broadShadow(highp sampler2D map,vec3 s,float cosine,float bias){
    vec2 size=vec2(textureSize(map,0));
    vec2 texel=s.xy*size-.5;
    vec2 base=(floor(texel)+.5)/size;
    vec2 f=fract(texel),px=1./size;
    float depth=s.z-bias*(.52+1.-cosine)/uDepthRange;
    vec4 taps=step(vec4(depth),vec4(textureLod(map,base,0.).r,
        textureLod(map,base+vec2(px.x,0),0.).r,textureLod(map,base+vec2(0,px.y),0.).r,
        textureLod(map,base+px,0.).r));
    return .12+.88*mix(mix(taps.x,taps.y,f.x),mix(taps.z,taps.w,f.x),f.y);
}
vec3 shadow(vec3 p,float cosine){
    vec3 s=(uShadow*vec4(p,1.)).xyz*.5+.5;
    float nearWeight=coverage(s)*(1.-smoothstep(55.,145.,uAltitude));
    vec3 distant=vec3(0);
    if(nearWeight<1.){
        vec3 m=(uMidMatrix*vec4(p,1.)).xyz*.5+.5;
        float midWeight=coverage(m)*(1.-smoothstep(155.,320.,uAltitude));
        if(midWeight<1.){
            vec3 farUV=(uFarMatrix*vec4(p,1.)).xyz*.5+.5;
            distant=vec3(broadShadow(uFarDepth,farUV,cosine,max(1.2,uDepthRange/2200.)));
        }
        if(midWeight>0.)distant=mix(distant,vec3(broadShadow(uMidDepth,m,cosine,.72)),midWeight);
    }
    if(nearWeight>0.){
    float depth=s.z-(.035+.23*(1.-cosine))/2000.;
    vec2 pixel=1./vec2(textureSize(uFirst,0));
    float openSky=0.,through=0.;
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
        vec2 uv=s.xy+vec2(i,j)*pixel;
        float front=step(depth,textureLod(uFirst,uv,0.).r);
        openSky+=front;
        through+=(1.-front)*step(depth,textureLod(uOpaque,uv,0.).r);
    }
    vec3 light=vec3(openSky);
    if(through>0.) light+=through*textureLod(uTransmission,s.xy,0.).rgb;
    distant=mix(distant,light/9.,nearWeight);
    }
    return distant;
}
ivec2 address(int i){return ivec2(i%1024,i/1024);}
ivec2 cellAt(vec3 p){return ivec2(floor((p.xz-uOrigin)/12.));}
bool outsideGrid(ivec2 c){return any(lessThan(c,ivec2(0)))||any(greaterThanEqual(c,ivec2(uGrid)));}
vec4 owner(int i){return texelFetch(uOwners,address(i),0);}
vec3 lightCell(vec3 p,vec3 n,ivec2 c){
    if(outsideGrid(c))return vec3(0);
    int start=(c.y*int(uGrid.x)+c.x)*8;
    vec3 sum=vec3(0);
    for(int i=0;i<8;i+=2){
        vec4 a=texelFetch(uLights,address(start+i),0);
        vec3 v=a.xyz-p;
        float d=dot(v,v);
        if(d>=a.w*a.w)continue;
        vec4 b=texelFetch(uLights,address(start+i+1),0);
        float flicker=.96+.04*sin(6.*uTime+dot(a.xz,vec2(13.17,35.9)));
        float fall=1.-d/(a.w*a.w);
        sum+=b.rgb*owner(int(b.w)*3+1).w*flicker*fall*fall*max(0.,dot(n,v)*inversesqrt(max(.001,d)))/max(.25,d);
    }
    return sum;
}
vec3 lanterns(vec3 p,vec3 n){
    if(p.y>22.||uAltitude>155.)return vec3(0);
    ivec2 c=cellAt(p);
    vec3 sum=lightCell(p,n,c);
    vec2 q=fract((p.xz-uOrigin)/12.)-.5;
    vec2 w=.5*smoothstep(.38,.5,abs(q));
    ivec2 dx=ivec2(int(sign(q.x)),0),dz=ivec2(0,int(sign(q.y)));
    if(w.x>0.)sum=mix(sum,lightCell(p,n,c+dx),w.x);
    if(w.y>0.){
        vec3 other=lightCell(p,n,c+dz);
        if(w.x>0.)other=mix(other,lightCell(p,n,c+dx+dz),w.x);
        sum=mix(sum,other,w.y);
    }
    return sum*(1.-smoothstep(85.,155.,uAltitude));
}
`;
