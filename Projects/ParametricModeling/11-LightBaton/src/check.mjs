import Module from 'manifold-3d';
import {readFileSync} from 'node:fs';
const read = path=>readFileSync(new URL(path,import.meta.url),'utf8');
const app=read('../app.js');
const kernel=await Module();
kernel.setup();
const source=read('../../00-CommonParts/bayonet.js').replace('export function','function')
 + app.slice(app.indexOf('const params ='),app.indexOf('const visibilities'))
 + app.slice(app.indexOf('function getLayoutZones'),app.indexOf('function setupUIListeners'));
const coverStart=app.indexOf("case 'covers':",app.indexOf('function exportComponentSTL'));
const covers=app.slice(app.indexOf('const z =',coverStart),app.indexOf('// Lay both covers',coverStart));
if(coverStart<0 || !covers.includes('finalElCover'))throw Error('Cover geometry missing');
const test=new Function('Manifold','ledLength',source+`
function coverParts(){
    ${covers}
    return {batteryCover:finalBatCover,electronicsCover:finalElCover};
}
if(ledLength){params.ledSectionLen=ledLength;params.maxCylLen=155;}
const z=getLayoutZones();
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
    for(const [name,part] of Object.entries({tube:i===z.N-1?tube.rotate([180,0,0]):tube,ring:rings[i],trim:generateDecorativeRidges(i),...(i?{}:{guard:generateGuard(),handle:generateHandle(),...coverParts()})})){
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
test(kernel.Manifold,Number(process.argv.find(v=>v.startsWith('--length='))?.split('=')[1]));
