import {readFileSync} from 'node:fs';
const {default:Module}=await import(process.env.BATON_KERNEL || 'manifold-3d');
const THREE=await import(process.env.BATON_THREE || 'three');
const kernel=await Module();
kernel.setup();
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const app=read('../app.js');
const elements=new Map();
function control(){
    return {min:0,max:100,dataset:{},children:[],classList:{add(){},remove(){}},
        addEventListener(type,fn){this[type]=fn;},append(el){this.children.push(el);},
        setAttribute(k,v){this[k]=v;},getAttribute(k){return this[k];}};
}
const document={
    createElementNS:control,
    getElementById(id){
        if(!elements.has(id))elements.set(id,control());
        return elements.get(id);
    },
    querySelectorAll(){return [];}
};
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const run=new AsyncFunction('THREE','Manifold','document',
    read('guard-patterns.js').replaceAll('export function','function')
    + read('../../00-CommonParts/bayonet.js').replace('export function','function')
    + read('led-preview.js').replace('export function','function')
    + read('workshop.js').replaceAll('export function','function')
    + read('workshop-ui.js').split('export function').pop().replace(' setupWorkshop(', ' function setupWorkshop(')
    + app.slice(app.indexOf('const params ='),app.indexOf('function init()'))
    + app.slice(app.indexOf('function manifoldToThree'),app.indexOf('// ─── Animation Loop'))
    + `
const requestAnimationFrame=resolve=>queueMicrotask(resolve);
const mainGroup=new THREE.Group();
redrawDialog.showModal=()=>{redrawDialog.open=true;};
redrawDialog.close=()=>{redrawDialog.open=false;};
document.getElementById('led-brightness').value='80';
document.getElementById('led-effect').value='solid';
document.getElementById('led-color').value='#28ffc3';
inputColor();
function inputColor(){document.getElementById('led-color').input();document.getElementById('led-brightness').input();}
mainGroup.add(screwHoleGroup);

grid=new THREE.Group();
document.getElementById('light-mode').value='auto';
setupUIListeners();
visibilities.screwholes=true;
const input=(id,value)=>document.getElementById(id).input({target:{value}});
for(const mode of ['blueprint','rendered']){
    params.mode=mode;
    const start=performance.now();
    await rebuild();
    const build=performance.now()-start;
    const original=movingParts.map(({mesh})=>[mesh,mesh.geometry,mesh.position.z]);
    const t=performance.now();
    for(let i=0;i<1000;i++)input('input-explode',i%101);
    const duration=performance.now()-t;
    for(const v of [0,20,50,80,100]){
        input('input-explode',v);
        const lid=sledMesh.getObjectByName('batteryCover');
        if(grid.position.y>=Math.min(handleMesh.position.z-20,sledMesh.position.z+lid.position.z))
            throw Error('Grid above model');
    }
    if(mode==='rendered'){
        const light=ledMeshes[0].children.find(c=>c.isPointLight);
        const glow=ledMeshes[0].getObjectByName('LED glow');
        if(!glow.visible || glow.count!==18 || cylinderMeshes[0].material.depthWrite)throw Error('Hidden LEDs');
        if(!light.visible)throw Error('Missing LED light');
        for(let t=1;t<=2201;t+=50)ledPreview.tick(t);
        if(light.visible || glow.visible)throw Error('Slow FPS fallback');
        const select=document.getElementById('light-mode');
        select.value='on'; select.change();
        if(!light.visible || !glow.visible)throw Error('Manual light');
        const effect=document.getElementById('led-effect');
        const picker=document.getElementById('led-color');
        picker.value='#ff0000'; picker.input();
        const color=new THREE.Color();
        glow.getColorAt(0,color);
        if(color.r<.79||color.g!==0||color.b!==0)throw Error('Color selection');
        const level=document.getElementById('led-brightness');
        level.value='0'; level.input();
        if(glow.visible || light.visible)throw Error('Zero brightness');
        level.value='60'; level.input();
        for(const name of ['rainbow','pulse','chase']){
            effect.value=name; effect.change();
            ledPreview.tick(3000);
            const before=glow.instanceColor.array.slice();
            ledPreview.tick(3400);
            if(!glow.instanceColor.array.some((v,i)=>v!==before[i]))throw Error(name);
            if(name==='rainbow' && before[0]===before[3] && before[1]===before[4] && before[2]===before[5])
                throw Error('Missing axial gradient');
        }
        if(pendingRedraw)throw Error('Lighting triggered CAD');
        select.value='off'; select.change();
        if(light.visible || glow.visible)throw Error('Light disabled');
        const density=document.getElementById('led-density');
        density.value=144; density.change();
        if(glow.count!==43||ledMeshes[0].children[1].count!==43)throw Error('LED count');
    }
    if(cylinderMeshes[0].position.z!==75||guardMesh.position.z!==-45||
       sledMesh.getObjectByName('batteryCover').position.z!==-225)throw Error('travel');
    input('val-explode',0);
    input('input-opacity',45);
    if(mode==='rendered'&&guardMesh.material.opacity!==.45)throw Error('opacity');
    if(original.some(([m,g,z],i)=>m!==movingParts[i].mesh||m.geometry!==g||m.position.z!==z))
        throw Error('Mesh rebuilt or position drifted');
    console.log('PASS',mode,'build ms',build.toFixed(2),'1000 slider events ms',duration.toFixed(2));
}
const rod=rodMesh;
for(let d=16;d<=26;d++)input('input-rodOD',d);
if(rodMesh!==rod||params.rodOD!==27)throw Error('Premature rebuild');
const range=document.getElementById('input-rodOD');
range.value=26;
range.change();
if(!redrawDialog.open || rodMesh!==rod)throw Error('Dialog did not precede build');
await pendingRedraw;
if(redrawDialog.open)throw Error('Dialog remained open');
if(rodMesh===rod||params.rodOD!==26)throw Error('Missing release rebuild');
console.log('PASS commit on release');
const holes=document.getElementById('gauge-map').children;
holes[23].pointerenter();
if(params.gaugeDiameter!==null)throw Error('Hover changed opening');
holes[23].click();
await pendingRedraw;
if(params.gaugeDiameter!==38 || ringFit().opening!==38.4 || finFit(getLayoutZones()).tip!==13)
    throw Error('Gauge click');
document.getElementById('gauge-auto').onclick();
await pendingRedraw;
if(!ringFit().automatic)throw Error('Gauge reset');
console.log('PASS gauge controls');
`);
await run(THREE,kernel.Manifold,document);
