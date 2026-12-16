import * as T from 'three';

import {lighting} from './lighting.js';
import {parallax} from './surfaces.js';

export const fields = {
    aMaterialType: [Uint8Array, 1],
    aPatternID: [Uint8Array, 1],
    aCommitRecency: [Float32Array, 1],
    aCentrality: [Uint16Array, 1, true],
    aFileMetrics: [Float32Array, 4],
    aFileID: [Float32Array, 1],
    aShapeParams: [Float32Array, 4]
};

export function uniforms() {
    return {
        uRoomLight:{value:1},uRoomCeiling:{value:0},uSnow:{value:0}, uWetness:{value:0}, uFog:{value:0},
        uTime: {value: 0}, uTwilight: {value: 0}, uRainIntensity: {value: 0},
        uLightDir: {value: new T.Vector3(100,200,50).normalize()},
        uSelected: {value: -1}, uOccupied:{value:-1}
    };
}

// Unit shell. All five shells have the same lower room and open front portal.
export const forms=['cloister','hall','nave','drum','cathedral'];
export function cathedral(near,form) {
    const positions=[],uv=[],parts=[],indices=[];
    function face(part,...points){
        const i=parts.length;
        const [a,b]=points;
        for(const v of points){
            positions.push(...v);
            uv.push(Math.abs(a[0]-b[0])>Math.abs(a[2]-b[2])?v[0]:v[2],v[1]);
            parts.push(form*10+part);
        }
        indices.push(i,i+1,i+2);
        if(points.length===4)indices.push(i,i+2,i+3);
    }
    const square=r=>[[-r,r],[r,r],[r,-r],[-r,-r]];
    const octagon=r=>Array.from({length:8},(_,i)=>{
        const a=(i-.5)*Math.PI/4;
        return [r*Math.sin(a),r*Math.cos(a)];
    });
    const point=([x,z],y)=>[x,y,z];
    function band(ring,y,Y,part,skip=0){
        const sides=ring.length===2?1:ring.length;
        for(let i=skip;i<sides;i++){
            const a=ring[i],b=ring[(i+1)%ring.length];
            face(part,point(a,y),point(b,y),point(b,Y),point(a,Y));
        }
    }
    function cap(ring,y,Y,part){
        const center=ring.reduce(([x,z],[u,v])=>[x+u/ring.length,z+v/ring.length],[0,0]);
        ring.forEach((a,i)=>face(part,point(a,y),point(ring[(i+1)%ring.length],y),point(center,Y)));
    }
    function pillar(x,z,r,y,Y,part=1){
        const ring=square(r).map(([u,v])=>[x+u,z+v]);
        band(ring,y,Y,part);
        cap(ring,Y,Y,part);
        return ring;
    }
    const base=square(.41);
    band(base,0,.5,0,1);
    for(const [a,b,y] of [[-.41,-.13,0],[.13,.41,0],[-.13,.13,.16]])
        band([[a,.41],[b,.41]],y,.5,0,0); // front strips
    if(form===2||form===3){
        cap(base,.5,.5,2);
        const ring=form===3?octagon(.408):square(.332);
        band(ring,.5,.68,0);
        cap(ring,.68,form===3?.82:.68,2);
        if(form===2){
            pillar(0,0,.249,.68,.75,2);
            pillar(0,0,.158,.75,.82,2);
        }else cap(octagon(.075),.7,1,3);
    }else{
        band(base,.5,.68,0);
        if(form===1){
            // Long gabled nave.
            for(const sign of [-1,1]){
                const z=sign*.41;
                face(2,[-z,.68,z],[z,.68,z],[0,.82,z]);
                face(2,[z,.68,z],[z,.68,-z],[0,.82,-z],[0,.82,z]);
            }
        }else cap(base,.68,.82,2);
        if(form===4)for(const x of [-.235,.235]){
            const ring=pillar(x,.242,.154,.5,.737,2);
            cap(ring,.737,1,3);
        }
    }
    for(const x of [-.4,.4])for(const z of [-.4,.4]){
        const top=[.39,.66,.5,.51,.69][form];
        pillar(x,z,.054,0,top);
        if(near)pillar(x,z,.076,0,.24);
    }
    if(form===1||near)for(const x of [-.4,.4])pillar(x,0,.058,0,.48);
    const g=new T.BufferGeometry();
    g.setIndex(indices);
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.setAttribute('aPart',new T.Float32BufferAttribute(parts,1));
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
}

// CPU counterpart of the vertex deformation. Only ray candidates touch this scratch mesh.
export function deform(base,scratch,width,scale,shape){
    const {position:p,aPart}=base.attributes;
    const out=scratch.attributes.position;
    const [pitch,taper,flare,spire]=shape;
    for(let i=0;i<p.count;i++){
        let x=p.getX(i),y=p.getY(i),z=p.getZ(i);
        const part=aPart.getX(i)%10;
        if(part===0&&Math.abs(Math.abs(x)-.13)<1e-5)x=Math.sign(x)*.9/width;
        if(part===0&&Math.abs(y-.16)<1e-5)y=2.45/scale;
        const radial=1-taper*Math.min(1,Math.max(0,(y-.5)/.18))+
            (part===1?flare*Math.max(0,1-y*2):0);
        if(y>.68)y=.68+(y-.68)*(part===3&&y>.99?spire:pitch);
        out.setXYZ(i,x*radial,y,z*radial);
    }
    scratch.computeBoundingBox();
    scratch.computeBoundingSphere();
    return scratch;
}

export const vertexShader = `
in float aPart;
${Object.entries(fields).map(([name,[,size]])=>'in '+(size===4?'vec4':'float')+' '+name+';').join('\n')}
out vec3 world, norm, localMeters;
flat out vec4 facade;
flat out float panelRadius;
out vec2 meters;
flat out vec4 metrics, category;
flat out vec4 detail;
uniform float uSelected;
uniform highp sampler2D uDistrict;
flat out vec3 districtHue;
flat out float rangeLOD;
void main(){
    mat3 m=mat3(instanceMatrix);
    vec3 scale2=vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
    norm=normalize(m*(normal/scale2));
    vec3 p=position;
    float part=mod(aPart,10.);
    if(part==0.&&abs(abs(p.x)-.13)<.00001)p.x=sign(p.x)*.9/sqrt(scale2.x);
    if(part==0.&&abs(p.y-.16)<.00001)p.y=2.45/sqrt(scale2.y);
    float radial=1.-aShapeParams.y*clamp((p.y-.5)/.18,0.,1.);
    if(part==1.)radial+=aShapeParams.z*max(0.,1.-p.y*2.);
    p.xz*=radial;
    if(p.y>.68)p.y=.68+(p.y-.68)*(part==3.&&p.y>.99?aShapeParams.w:aShapeParams.x);
    localMeters=p*sqrt(scale2);
    facade=vec4(sqrt(scale2.x),.68*sqrt(scale2.y),float(normal.z>.99),float(abs(normal.x)>.99));
    world=(instanceMatrix*vec4(p,1.)).xyz;
    float horizontal=uv.x*radial;
    if(part==0.&&abs(abs(uv.x)-.13)<.00001)horizontal=p.x;
    // Reserve the widest corner pier in either mesh. Upper drum faces
    // need their own tangent and center, rather than a shared X/Z grid.
    float form=floor(aPart/10.);
    panelRadius=.305;
    if(part==0.&&form==3.&&length(position.xz)<.409){
        horizontal=dot(p.xz,vec2(normal.z,-normal.x));
        panelRadius=.146*(1.-aShapeParams.y);
    }
    if(part==0.&&form==2.&&abs(position.x)<.34&&abs(position.z)<.34)
        panelRadius=.31*(1.-aShapeParams.y);
    meters=vec2(horizontal,p.y)*sqrt(scale2.xy);
    rangeLOD=distance(cameraPosition,instanceMatrix[3].xyz);
    int id=int(aFileID);
    districtHue=texelFetch(uDistrict,ivec2(id%1024,id/1024),0).rgb;
    metrics=aFileMetrics;
    category=vec4(aMaterialType,aPatternID,aCommitRecency,aCentrality);
    detail=vec4(part,float(aFileID==uSelected),aFileID,floor(aPart/10.));
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;

import {panes,finishes} from './facade.js';
export {panes};

export const fragmentShader = `
${lighting}
uniform float uOccupied;
uniform bool uInsideView;
uniform float uRoomLight;
flat in vec3 districtHue;
flat in float rangeLOD;
in vec3 world, norm;
in vec2 meters;
flat in vec4 metrics, category;
flat in vec4 detail;
out vec4 fragColor;
${panes}
${parallax}
${finishes}
vec2 ridge(vec2 q,float r){
    float d=length(q)-r;
    return -2.*d*.018*exp(-d*d/.0016)*q/(.0016*max(length(q),.0001));
}
vec2 scales(vec2 p,float row){
    vec2 q=vec2(mod(p.x+.35*mod(row,2.),.7)-.35,p.y-row*.238);
    return ridge(q,.35)*(1.-smoothstep(-.08,.02,q.y));
}
void main(){
    vec2 p=meters;
    float footprint=length(fwidth(p));
    float seed=metrics.w*51.;
    float activity=max(category.z,0.)*(.25+metrics.z);
    float aa=clamp(.52*footprint,.005,.18);
    float fine=1.-smoothstep(.065,.45,footprint);
    Bay bay=elevation(p,seed);
    vec4 glass=glazing(bay,seed,aa);
    if(uInsideView&&detail.z==uOccupied&&detail.x==0.&&!gl_FrontFacing){
        if(roomPane(p,seed).a>.5)discard;
        float rib=completeBay(bay,p)?1.-smoothstep(.022,.05,abs(bay.edge)):0.;
        vec3 stone=vec3(.075,.037,.065)+vec3(.13,.053,.014)*exp(-abs(p.y-1.));
        fragColor=vec4((stone+rib*vec3(.33,.17,.045))*mix(.15,1.,uRoomLight),1.);
        return;
    }
    // Blend the two finishes in linear HDR. Keep one shared shadow result
    // through the overlap so reflections and direct light transition together.
    float farWeight=smoothstep(150.,330.,rangeLOD);
    vec3 distant=vec3(0),visibility=vec3(1);
    if(farWeight>0.){
        vec3 N=normalize(cross(dFdx(world),dFdy(world)));
        float nl=max(0.,dot(N,uLightDir));
        vec3 body=category.x==0.?vec3(.52,.226,.098):category.x==1.?vec3(.84,.54,.18):
            category.x==2.?vec3(.32,.40,.54):vec3(.105,.08,.185);
        if(detail.x>0.)body=detail.x==3.?vec3(.56,.29,.095):vec3(.075,.095,.125);
        visibility=shadow(world,nl);
        vec3 eye=normalize(cameraPosition-world);
        float edge=pow(1.-clamp(dot(eye,N),0.,1.),5.);
        vec3 env=environment(reflect(-eye,N),.46);
        vec3 tint=body*(.275+.26*nl*incident()*visibility);
        tint+=env*mix(body*.42,vec3(.52),edge);
        vec3 paneTint=glass.rgb*(category.x==3.?1.:.64)+env*(.085+.75*edge);
        distant=mix(tint,paneTint,detail.z==uOccupied?0.:glass.a);
        if(!gl_FrontFacing&&detail.x==0.)distant*=.16;
        if(farWeight>=1.){
            fragColor=vec4(extinction(districtHue*distant+category.w*.018,world),1.-detail.y);
            return;
        }
    }
    float row=floor(p.y/.238)+1.;
    vec2 slope=scales(p,row)+scales(p,row+1.);
    vec2 q=fract(p)-.5;
    q.x*=hash(floor(p)+seed)<.5?-1.:1.;
    if(category.y==2.) slope=-ridge(q+.5,.5)-ridge(q-.5,.5);
    float brush=sin(p.y*110.+seed)+.45*sin(p.y*213.+seed*.3);
    if(category.y==3.) slope=vec2(0.,.16*brush);
    vec2 k=vec2(4.,7.), j=vec2(-6.,3.);
    float t=uTime*(.2+activity)+seed;
    vec2 wave=.024*(.4+activity)*(k*cos(dot(p,k)+t)+j*cos(dot(p,j)-t));
    slope=mix(slope,wave,category.y==1.?1.:min(activity,1.));
    float fade=1.-smoothstep(.12,1.,footprint*(category.y==3.?30.:3.));
    float age=category.z<0.?0.:1.-category.z;
    float patina=smoothstep(.4,1.1,age+.14*sin(p.x*2.+sin(p.y+seed))+.08*cos(p.y*3.));
    Skin wall=Skin(mix(vec3(.91,.415,.208),vec3(.046,.24,.204),patina),.36+.32*patina,1.-patina,0.);
    if(category.x==1.)wall=Skin(vec3(1.,.73,.26),.24,.98,0.);
    if(category.x==2.)wall=Skin(vec3(.51,.59,.71),.28-.064*brush*fade,.96,0.);
    if(category.x==3.)wall=Skin(vec3(.095,.064,.151),.30,.14,0.);
    float relief=clamp(dot(slope,vec2(.037,.024)),-.026,.026)*fade;
    Finish f;
    finishSurface(f,wall,bay,p,seed,aa,fine,relief);
    // Convert the screen-space height differential to a world tangent gradient.
    vec3 dx=dFdx(world),dy=dFdy(world);
    vec3 n=normalize(cross(dx,dy));
    vec3 tx=cross(dy,n),ty=cross(n,dx);
    vec3 grad=(tx*dFdx(f.skin.h)+ty*dFdy(f.skin.h))/max(.0000001,dot(dx,tx));
    vec3 axis=abs(n.x)>abs(n.z)?vec3(0,0,1):vec3(1,0,0);
    vec3 tangent=normalize(axis-dot(axis,n)*n);
    vec3 bitan=cross(n,tangent);
    if(bitan.y<0.) bitan=-bitan;
    float coverage=f.pattern*(1.-glass.a);
    n=normalize(n-grad*min(fine,.82/max(.001,length(grad)))-fade*coverage*(tangent*slope.x+bitan*slope.y));
    tangent=normalize(tangent-dot(tangent,n)*n);
    bitan=cross(n,tangent);
    vec3 v=normalize(cameraPosition-world), l=uLightDir, h=normalize(v+l);
    float nv=max(dot(n,v),.001), nl=max(dot(n,l),0.);
    float wear=clamp(f.wear*fine,0.,1.);
    float cavity=1.-f.ao;
    float metal=mix(f.skin.metal,1.,wear);
    vec3 pigment=mix(f.skin.pigment,vec3(.78,.69,.52),wear*.66);
    vec3 f0=mix(vec3(.042),pigment,metal);
    vec3 base=pigment*(1.-.83*metal);
    float rough=clamp(f.skin.rough+.23*cavity-.16*wear,.135,.91);
    float a=rough*rough+.082*(1.-fine);
    vec2 axes=a*mix(vec2(1.),vec2(.51,1.79),category.x==2.?coverage:0.);
    vec3 ht=vec3(dot(h,tangent)/axes.x,dot(h,bitan)/axes.y,max(dot(h,n),0.));
    float d=1./max(.001,3.14159*axes.x*axes.y*pow(dot(ht,ht),2.));
    vec3 F=f0+(1.-f0)*pow(clamp(1.-dot(v,h),0.,1.),5.);
    if(farWeight==0.)visibility=shadow(world,max(0.,dot(normalize(cross(dx,dy)),l)));
    vec3 direct=incident()*visibility;
    float fresnel=pow(max(0.,1.-nv),5.);
    vec3 env=environment(reflect(-v,n),sqrt(a));
    vec3 color=base*(.28+lanterns(world,n)+direct*nl*.32)
        +direct*F*min(6.,nl*d/(4.*mix(nv,1.,a)*mix(nl,1.,a)))
        +env*mix(f0,vec3(1.),fresnel)*(.68-.38*a);
    if(detail.x==0. && detail.z!=uOccupied){
        if(glass.a>0.){
            float reveal=smoothstep(.035,.17,-bay.edge);
            float clear=smoothstep(-aa,aa,bay.bar);
            vec3 interior=vec3(.64);
            // A diffuse pool of light behind clear casements, without room parallax.
            vec2 uvPane=bay.q/bay.cell;
            float glow=1.-smoothstep(.02,.48,length(uvPane+vec2(.04,.17)));
            interior*=mix(1.,.47+.83*glow,fine);
            if(category.x==3.){
                vec3 eye=vec3(-dot(v,axis),-v.y,max(.0001,abs(dot(v,norm))));
                interior=mix(vec3(.85),room(bay,eye,seed),fine);
            }
            vec3 paneLight=glass.rgb*interior*(1.18+.4*activity);
            vec3 reflection=env*(.095+.905*fresnel)*clear;
            if(category.x!=3.)reflection+=fine*clear*vec3(.064,.095,.14)
                *smoothstep(-.08,.28,uvPane.y+.16*uvPane.x);
            vec3 lead=vec3(.024,.021,.032)*(1.-clear);
            color=mix(color,(paneLight+reflection+lead)*(.21+.79*reveal),glass.a);
        }
    }
    color*=mix(1.,f.ao,fine);
    if(!gl_FrontFacing&&detail.x==0.)color*=.16;
    color=mix(color,distant,farWeight)*districtHue;
    color+=category.w*.018;
    fragColor=vec4(extinction(color,world),1.-detail.y);
}`;
