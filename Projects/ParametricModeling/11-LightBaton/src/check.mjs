const {default:Module}=await import(process.env.BATON_KERNEL || 'manifold-3d');
import {readFileSync} from 'node:fs';
const read = path=>readFileSync(new URL(path,import.meta.url),'utf8');
const app=read('../app.js');
const kernel=await Module();
kernel.setup();
const source=read('guard-patterns.js').replaceAll('export function','function')
    + read('../../00-CommonParts/bayonet.js').replace('export function','function')
 + read('workshop.js').replaceAll('export function','function')
 + app.slice(app.indexOf('const params ='),app.indexOf('const visibilities'))
 + app.slice(app.indexOf('function getLayoutZones'),app.indexOf('function setupUIListeners'));
const test=new Function('Manifold','ledLength','styles',source+`
function coverParts(){
    const tools=workshop(Manifold,params);
    return {batteryCover:tools.lid(true),electronicsCover:tools.lid(false)};
}
if(ledLength){params.ledSectionLen=ledLength;params.maxCylLen=155;}
const z=getLayoutZones();
function overhang(part){
    const mesh=part.getMesh(), v=mesh.vertProperties, t=mesh.triVerts;
    let area=0;
    for(let i=0;i<t.length;i+=3){
        const [a,b,c]=Array.from(t.slice(i,i+3),k=>v.slice(k*3,k*3+3));
        if(Math.max(a[2],b[2],c[2])<.001)continue;
        const u=b.map((x,k)=>x-a[k]),w=c.map((x,k)=>x-a[k]);
        const n=[0,1,2].map(k=>u[(k+1)%3]*w[(k+2)%3]-u[(k+2)%3]*w[(k+1)%3]);
        if(n[2]<-.70711*Math.hypot(...n))area+=Math.hypot(...n)/2;
    }
    return area;
}
if(process.argv.includes('--patterns')){
    const tube=generateTransparentCylinder(0);
    const layout=guardLayout(params,z.cylLen);
    function validate(piece,label,n,max=params.guardMax){
        const parts=piece.decompose(), bounds=piece.boundingBox();
        const bad=overhang(piece);
        if(piece.status()!=='NoError'||parts.length!==n||bad>.001||
           parts.some(p=>Math.abs(p.boundingBox().min[2])>.001)||
           bounds.max[2]>max+.001||piece.volume()<=0)
            throw Error(label+' pieces '+parts.length+' overhang '+bad+' bounds '+JSON.stringify(bounds));
        for(const p of parts)p.delete();
    }
    for (const mode of ['lower','upper','middle','fit','stack','all']){
        const plate=guardPlate(mode);
        validate(plate,mode,({fit:2,stack:layout.length,all:layout.length*z.N})[mode]||1);
        console.log(mode,plate.boundingBox());
        plate.delete();
    }
    const tip=generateTransparentCylinder(z.N-1);
    const end=z.ledStart+(z.N-1)*(z.cylLen+z.centerH)+z.centerH/2+z.cylLen;
    const probe=Manifold.cylinder(8,(params.m3Diam-.54)/2,(params.m3Diam-.54)/2,32)
        .rotate([0,90,0]).translate([params.cylOD/2-2.49,0,end-5]).rotate([0,0,-45]);
    const stop=probe.translate([-.3,.3,0]);
    if(tip.intersect(probe).volume()>.0001 || tip.intersect(stop).volume()<.001)
        throw Error('Capped pilot depth');
    for(const part of [tip,probe,stop])part.delete();
    for(const style of styles){
        params.guardPattern=style;
        const guard=generateDecorativeRidges(0);
        const pieces=guard.decompose();
        const overlap=guard.intersect(tube);
        const bounds=guard.boundingBox();
        const height=bounds.max[2]-bounds.min[2];
        if(guard.status()!=='NoError'||pieces.length!==layout.length||
           Math.abs(height-z.cylLen)>1e-5||overlap.volume()>1e-5)throw Error(style);
        const sample=guardPiece(layout[1]);
        const spin=sample.rotate([0,0,11.25]);
        const shifted=spin.translate([0,0,bounds.min[2]+layout[1].z]);
        const collision=shifted.intersect(tube);
        if(collision.volume()>.0001)throw Error('Rotation blocked');
        const others=pieces.filter(p=>Math.abs(p.boundingBox().min[2]-bounds.min[2]-layout[1].z)>.001);
        if(others.length!==pieces.length-1)throw Error('Ring position');
        for(const neighbor of others){
            const hit=shifted.intersect(neighbor);
            if(hit.volume()>.0001)throw Error('Lip interference');
            hit.delete();
        }
        for(const part of [guard,overlap,...pieces,sample,spin,shifted,collision])part.delete();
        for(const overrides of [{},{guardMax:24,guardColumns:16,guardRows:3,jointGap:.2},
                {guardMax:40,guardColumns:5,guardRows:1,jointGap:.5},
                {guardMax:40,guardColumns:16,guardRows:3,ridgeHeight:4,ridgeRamp:2}]){
            const p={...params,...overrides};
            const ring=patternedGuard(Manifold,p,params.cylOD/2,guardLayout(p,z.cylLen)[1]);
            validate(ring,style,1,p.guardMax);
            ring.delete();
        }
        console.log('PASS',style,pieces.length,'parts');
    }
    tube.delete();
    return;
}
if(process.argv.includes('--workshop')){
    const tools=workshop(Manifold,params);
    function inspect(name,solid,n){
        const bounds=solid.boundingBox(), size=bounds.max.map((x,i)=>x-bounds.min[i]);
        const count=solid.decompose().length;
        // STL stores only float32 positions. Check after welding identical coordinates.
        const {vertProperties:v,triVerts:t}=solid.getMesh();
        const keys=Array.from({length:v.length/3},(_,i)=>v.slice(3*i,3*i+3).join(','));
        const edges=new Map();
        for(let i=0;i<t.length;i+=3){
            for(let j=0;j<3;j++){
                const key=[keys[t[i+j]],keys[t[i+(j+1)%3]]].sort().join('/');
                edges.set(key,(edges.get(key)||0)+1);
            }
        }
        if([...edges.values()].some(n=>n!==2))throw Error('Unpaired STL edges '+name);
        console.log(name,solid.status(),count,size.map(x=>x.toFixed(2)));
        if(count!==n||solid.status()!=='NoError'||size.some(x=>x>256))throw Error(name);
    }
    const housing=generateGuard();
    function checkPath(name,size,center){
        const [x,y,h]=center;
        const probe=Manifold.cube(size,true).translate([x,y,z.guardStart+h]);
        if(probe.intersect(housing).volume()>.0001)throw Error('Blocked '+name);
    }
    const r=params.rodOD/2;
    checkPath('battery to switch',[5.98,5.98,11.98],[10.7,r+3.2,80]);
    checkPath('switch bypass',[5.7,12,.1],[r+3.3,0,84.7]);
    for(const side of [-1,1]){
        checkPath('motor lead',[5.7,4,.1],[side*(r+1.7),-10,57.5]);
        checkPath('motor roof',[2,.12,.12],[side*(r+2),2.95,61.7]);
    }
    const initialOpening=ringFit().opening;
    for(const [diameter,clearance] of [[38,.2],[40,.35],[46,1]]){
        params.gaugeDiameter=diameter;
        params.gaugeGap=clearance;
        const layout=getLayoutZones();
        const opening=diameter+2*clearance;
        if(ringFit().opening!==opening || finFit(layout).tip!==r)throw Error('Gauge sizing');
        const ring=generateConnectorRing(1), sleeve=generateTransparentCylinder(1);
        const bore=d=>Manifold.cylinder(params.rodLength,d/2,d/2,128,false);
        if(ring.intersect(bore(opening)).volume()>.0001 ||
           ring.intersect(bore(opening+.1)).volume()<.01 ||
           sleeve.intersect(ring).volume()>.0001)throw Error('Gauge ring '+diameter);
        const zMid=layout.ledStart+layout.cylLen*1.5+layout.centerH*1.5;
        const tipProbe=Manifold.cube([.4,.6,2],true).translate([r,0,zMid]).rotate([0,0,45]);
        if(Math.abs(sleeve.intersect(tipProbe).volume()-.24)>.0001)throw Error('Gauge moved fin');
    }
    params.gaugeDiameter=15;
    if(!ringFit().limited)throw Error('Small gauge warning missing');
    params.gaugeDiameter=null;
    params.gaugeGap=.2;
    getLayoutZones();
    if(ringFit().opening!==initialOpening)throw Error('Gauge reset');
    const plate=tools.gauge();
    inspect('gauge',plate,1);
    const map=gaugeLayout();
    for(const {x,y,d} of map.holes){
        const probe=r=>Manifold.cylinder(5,r,r,128,false).translate([x,map.height-y,-1]);
        if(plate.intersect(probe(d/2)).volume()>.0001||plate.intersect(probe(d/2+.05)).volume()<.01)
            throw Error('Gauge '+d);
    }
    for(const [part,count] of [['guide',2],['covers',2],['railSample',4]]){
        const solid=tools[part]();
        inspect(part,solid,count);
        if(solid.decompose().some(p=>Math.abs(p.boundingBox().min[2])>.001))throw Error('Bed '+part);
    }
    const collar=tools.guide(), rod=generateRod();
    if(collar.intersect(rod).volume()>.0001)throw Error('Collar bore');
    for(const angle of [0,90,180,270]){
        const strip=Manifold.cube([params.ledHeight,params.ledWidth,12],false)
            .translate([params.rodOD/2,-params.ledWidth/2,0]).rotate([0,0,angle]);
        if(collar.intersect(strip).volume()>.0001)throw Error('Collar lane');
    }
    for(const style of ['smooth','diamond','spiral']){
        params.handleTexture=params.ringTexture=style;
        inspect(style+' handle',generateHandle(),1);
        inspect(style+' ring',generateConnectorRing(1),1);
    }
    const handle=generateHandle().translate([0,0,13]);
    for(const gap of [.15,.25,.5]){
        params.railGap=gap;
        const guard=generateGuard();
        inspect('guard '+gap,guard,1);
        for(const b of [true,false]){
            const lid=tools.lid(b), {face,lock}=tools.bay(b);
            const pin=Manifold.cylinder(7,1.23,1.23,32,false).rotate([b?90:-90,0,0])
                .translate([0,(b?1:-1)*(face+3),z.guardStart+lock]);
            if(guard.intersect(pin).volume()>.0001)throw Error('Pilot');
            for(let dz=0;dz<=130;dz+=5){
                const moving=lid.translate([0,0,z.guardStart-dz]);
                if([guard,handle].some(part=>moving.intersect(part).volume()>.0001))
                    throw Error('Lid travel '+b+' '+dz);
            }
        }
    }
    console.log('PASS workshop');
    return;
}
if(process.argv.includes('--fins')){
    for(const [rodOD,ledWidth,ledHeight,finGap] of [[27,12,4,0],[27,12,4,.2],[15,12,2,0],[30,16,6,.3]]){
        Object.assign(params,{rodOD,ledWidth,ledHeight,finGap});
        const layout=getLayoutZones();
        if(!finFit(layout).valid)throw Error('Missing fins');
        const rod=generateRod();
        const pcb=Manifold.cube([ledHeight,ledWidth,layout.actualLedLen],false)
            .translate([rodOD/2,-ledWidth/2,layout.ledStart]);
        for(let i=0;i<layout.N;i++){
            const tube=generateTransparentCylinder(i), ring=generateConnectorRing(i);
            const box=tube.boundingBox();
            if(tube.status()!=='NoError'||tube.decompose().length!==1||
               box.max.some((v,k)=>v-box.min[k]>256)||tube.intersect(rod).volume()>.0001)
                throw Error('Sleeve geometry');
            const middle=layout.ledStart+i*(layout.cylLen+layout.centerH)+(layout.centerH+layout.cylLen)/2;
            for(const angle of [0,90,180,270]){
                const strip=pcb.rotate([0,0,angle]);
                if([tube,ring].some(p=>p.intersect(strip).volume()>.0001))throw Error('Strip collision');
                // Probe across the nominal tangent plane to verify each land.
                const probe=Manifold.cube([.4,.6,2],true)
                    .translate([rodOD/2+finGap,0,middle]).rotate([0,0,angle+45]);
                if(Math.abs(tube.intersect(probe).volume()-.24)>.0001)throw Error('Fin position');
            }
        }
        console.log('PASS fins',rodOD,ledWidth,ledHeight,finGap,'OD',params.cylOD.toFixed(2),'length',layout.cylLen.toFixed(2));
    }
    params.rodOD=15;
    if(finFit(getLayoutZones()).valid)throw Error('Incompatible strip accepted');
    return;
}
if(process.argv.includes('--assembly')){
    const parts={guard:generateGuard(),handle:generateHandle().translate([0,0,13]),
        core:Manifold.cylinder(511,13,13,32,false).translate([0,0,13.5])};
    for(const [name,cover] of Object.entries(coverParts()))parts[name]=cover.translate([0,0,113]);
    for(let i=0;i<z.N;i++){
        parts['ring'+i]=generateConnectorRing(i);
        parts['sleeve'+i]=generateTransparentCylinder(i);
        parts['trim'+i]=generateDecorativeRidges(i);
    }
    const names=Object.keys(parts);
    for(const [i,name] of names.entries()){
        for(const next of names.slice(i+1)){
            const overlap=parts[name].intersect(parts[next]).volume();
            if(overlap>.0001)throw Error(name+' intersects '+next);
            if(name==='handle'||name==='core'||next==='handle'||next==='core'){
                if(name==='handle'&&next==='core')continue;
                const moving=name==='handle'||name==='core'?name:next;
                const fixed=moving===name?next:name;
                for(let step=1;step<=44;step++){
                    const q=step/44, d=640*q*q*(3-2*q);
                    const shifted=parts[moving].translate([0,0,-d]);
                    const collision=shifted.intersect(parts[fixed]);
                    if(collision.volume()>.0001)throw Error(moving+' crosses '+fixed);
                    collision.delete();
                    shifted.delete();
                }
            }
        }
    }
    console.log('PASS assembly');
    return;
}
if(process.argv.includes('--macro')){
    const ring=generateConnectorRing(1);
    const tube=generateTransparentCylinder(1);
    const trim=generateDecorativeRidges(1);
    function ramp(x){x=Math.min(1,Math.max(x,0));return x*x*(3-2*x)}
    let worst=0;
    for(let f=264;f<=347;f+=.5){
        const dz=24*(1-ramp((f-278)/32));
        const r=1+.009*ramp((f-276)/10)*(1-ramp((f-333)/6));
        const angle=-22.5*(1-ramp((f-312)/22));
        for(const piece of [tube,trim]){
            const shifted=piece.scale([r,r,1]).rotate([0,0,angle]).translate([0,0,dz]);
            const volume=ring.intersect(shifted).volume();
            if(volume>worst){worst=volume;console.log('max overlap at',f,volume)}
        }
    }
    if(worst>.0001)throw Error('Bayonet interference');
    console.log('max mm3',worst);
    return;
}
if(process.argv.includes('--plate')){
    for(const diameter of [2.8,3,3.6]){
        params.m3Diam=diameter;
        for(const depth of [1,1.5,3]){
            params.screwDepth=depth;
            const plate=testPlate();
            const bounds=plate.boundingBox();
            const pieces=plate.decompose();
            if(plate.status()!=='NoError'||pieces.length!==5||
                pieces.some(p=>Math.abs(p.boundingBox().min[2])>.001)||
                bounds.max.some((v,i)=>v-bounds.min[i]>256))throw Error('Invalid plate');
            for(const p of pieces)p.delete();
            plate.delete();
            for(let i=0;i<z.N;i++){
                const start=z.ledStart+i*(z.cylLen+z.centerH)+z.centerH/2;
                const tube=generateTransparentCylinder(i),trim=generateDecorativeRidges(i);
                for(const end of i===z.N-1?[0]:[0,1]){
                    const ring=generateConnectorRing(i+end);
                    const height=start+(end?z.cylLen-5:5);
                    const axis=params.cylOD/2-params.cylWall;
                    const probe=(r,offset)=>Manifold.cylinder(14,r,r,32,false)
                        .rotate([0,90,0]).translate([axis+offset,0,height]).rotate([0,0,-45]);
                    const clearance=probe(diameter/2,-.1);
                    const pilot=probe((diameter-.52)/2,-.24-pilotDepth());
                    if(tube.intersect(clearance).volume()>.0001||
                       trim.intersect(clearance).volume()>.0001||
                       ring.intersect(pilot).volume()>.0001||
                       ring.intersect(tube).volume()>.0001)throw Error('Lock alignment');
                    if(ring.intersect(probe(.25,-params.cylLedGap)).volume()<=.001)
                        throw Error('Pilot breaks into bore');
                    ring.delete();
                }
                tube.delete();
                trim.delete();
            }
            console.log('PASS',diameter,depth,'mm',pieces.length,'pieces');
        }
    }
    return;
}
const rings=Array.from({length:z.N},(_,i)=>generateConnectorRing(i));
for(let i=0;i<z.N;i++){
    const tube=generateTransparentCylinder(i);
    for(const ring of rings.slice(i,i+2)){
        const overlap=tube.intersect(ring).volume();
        if(!process.argv.includes('--meshes'))console.log('joint',i,'overlap mm3',overlap);
        if(overlap>.001){console.error('joint overlap',i,overlap);process.exitCode=1;}
    }
    for(const [name,part] of Object.entries({tube:i===z.N-1?tube.rotate([180,0,0]):tube,ring:rings[i],trim:guardPlate("stack"),...(i?{}:{guard:generateGuard(),handle:generateHandle(),...coverParts()})})){
        if(part.isEmpty() || part.status()!=='NoError')throw Error(name);
        const mesh=part.getMesh(), v=mesh.vertProperties, t=mesh.triVerts;
        if(process.argv.includes('--meshes')){
            console.log(JSON.stringify([name+' '+i,Array.from(v),Array.from(t)]));
            continue;
        }
        const bottom=part.boundingBox().min[2];
        let bad=0;
        for(let j=0;j<t.length;j+=3){
            const [a,b,c]=Array.from(t.slice(j,j+3),k=>v.slice(k*3,k*3+3));
            if(Math.max(a[2],b[2],c[2])<=bottom+.001)continue;
            const u=b.map((x,k)=>x-a[k]),w=c.map((x,k)=>x-a[k]);
            const n=[0,1,2].map(k=>u[(k+1)%3]*w[(k+2)%3]-u[(k+2)%3]*w[(k+1)%3]);
            if(n[2]<-.70711*Math.hypot(...n))bad+=Math.hypot(...n)/2;
        }
        if(bad>.001)process.exitCode=1;
        console.log(name,i,'overhang mm2',bad.toFixed(3));
    }
}
`);
const options=read('../index.html').split('id="guardPattern">')[1].split('</select>')[0];
const styles=Array.from(options.matchAll(/value="(\w+)"/g), m=>m[1]);
if(new Set(styles).size!==10)throw Error('Expected ten guard patterns');
test(kernel.Manifold,Number(process.argv.find(v=>v.startsWith('--length='))?.split('=')[1]),styles);
