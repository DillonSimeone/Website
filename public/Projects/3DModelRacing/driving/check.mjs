// Run in Node without changing the parent site's module configuration.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {newRun,World,simulate,curve,SIZE,GRID} from './world.mjs';
import {carMesh,parseModel,orient} from './models.mjs';
const load=async path=>import('data:text/javascript;base64,'+(await readFile(new URL(path,import.meta.url))).toString('base64'));
const {PerformanceGovernor}=await load('../shared/grass/perf_governor.js');
const g=new PerformanceGovernor({mode:'auto',hardwareProfile:{initialDensityScale:.76,maxDpr:1.5}});
const replay=(fps,seconds)=>{for(let i=0;i<fps*seconds;i++)g.update(1/fps)};
replay(25,5);assert.equal(g.densityScale,.12);
g.update(9);assert.equal(g.densityScale,.12);
replay(60,3);assert.ok(g.densityScale>.12);
replay(60,35);assert.equal(g.densityScale,1);assert.equal(g.activeRingLimit,6);assert.equal(g.currentDpr,1.5);
replay(30,5);g.reset();
for(let i=0;i<200&&!g.trial;i++)g.update(1/60);
assert.ok(g.trial);
const before=g.trial.densityScale;
while(g.trial)g.update(1/30);
assert.equal(g.densityScale,before);assert.ok(g.retry>0);
replay(144,15);assert.equal(g.densityScale,1);
g.setMode('low',false);const manual=g.densityScale;replay(30,5);replay(120,5);assert.equal(g.densityScale,manual);
console.log('Governor passed capped recovery, rollback, pause, fast refresh and manual mode');

const obj='v 0 0 0\nv 2 0 0\nv 0 1 0\nf -3 -2 -1';
const stl='solid mesh\nvertex 0 0 0\nvertex 2 0 0\nvertex 0 1 0\nendsolid';
const bin=new ArrayBuffer(134);
new DataView(bin).setUint32(80,1,true);
new Float32Array(bin,96,9).set([0,0,0,2,0,0,0,1,0]);
const meta=JSON.stringify({accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3'}],
    bufferViews:[{buffer:0,byteLength:36}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],
    nodes:[{mesh:0,translation:[1,2,3]}],scenes:[{nodes:[0]}]});
const size=Math.ceil(meta.length/4)*4,glb=new ArrayBuffer(size+64);
const header=new Uint32Array(glb,0,5);
header.set([0x46546c67,2,glb.byteLength,size,0x4e4f534a]);
new Uint8Array(glb,20,size).set(new TextEncoder().encode(meta.padEnd(size)));
new Uint32Array(glb,20+size,2).set([36,0x004e4942]);
new Uint8Array(glb,28+size).set(new Uint8Array(bin,96,36));
for(const [name,data] of [['a.obj',obj],['b.stl',stl],['c.stl',bin],['d.glb',glb]]){
    const model=parseModel(typeof data==='string'?new TextEncoder().encode(data).buffer:data,name);
    assert.equal(model.length,12);
    assert.equal(orient(model,0,0,0).w,3);
    assert.equal(orient(model,Math.PI/2,0,0).l,3);
}
assert.throws(()=>parseModel(new ArrayBuffer(0),'bad.obj'));
console.log('OBJ, binary and ASCII STL, GLB, rotation and invalid import passed');

const world=new World(45);
const old=world.tile(0,0);
world.update(65,0);world.update(0,0);assert.equal(world.tile(0,0),old);
const stride=GRID+1;
for(const t of world.ordered){
    const right=world.tiles.get((t.i+1)+','+t.j),next=world.tiles.get(t.i+','+(t.j+1));
    for(let k=0;k<=GRID;k++){
        if(right)assert.equal(t.grid[k*stride+GRID],right.grid[k*stride]);
        if(next)assert.equal(t.grid[GRID*stride+k],next.grid[k]);
    }
    assert.ok(Math.abs(curve(SIZE/2,t.a))<1e-10);
}
for(let i=0;i<1200;i++){
    const s=Math.min(i,1200-i)*36;
    world.update(s,s*.73);
    assert.equal(world.tiles.size,25);
    assert.ok(Number.isFinite(world.height(s,s*.73)));
}
world.update(0,0);assert.notEqual(world.tile(0,0),old);
assert.notEqual(world.tile(0,0).h,old.h);
const stats=orient(carMesh(),0,0,0);
const keys={forward:true,reverse:false,left:false,right:false,boost:false,drift:false};
const run=newRun('drive',212);
run.traffic=[];
let jumped=false,loop=false;
for(let i=0;i<120*20;i++){
    simulate(run,keys,stats,1/120);
    jumped ||= run.p.air;
    loop ||= !!run.p.loop;
}
assert.ok(jumped&&loop);
const rogue=newRun('rogue',77);
for(let i=0;i<120*20&&!rogue.pending;i++)simulate(rogue,keys,stats,1/120);
assert.ok(rogue.pending);
const gate=newRun('drive',181);
gate.p.z=2*SIZE+29.7;
gate.p.speed=45;
gate.traffic=[];
for(let i=0;i<220;i++)simulate(gate,{...keys,boost:true},stats,1/120);
assert.ok(gate.finished);
const longRun=newRun('drive',123);
const reverse={...keys,forward:false,reverse:true};
for(let i=0;i<120*1200;i++){
    simulate(longRun,i<120*600?keys:reverse,stats,1/120);
    if(i%120===0){
        assert.ok(Number.isFinite(longRun.p.y));
        assert.equal(longRun.world.tiles.size,25);
        assert.ok(longRun.traffic.every(car=>Number.isFinite(car.y)));
    }
}
console.log('20-minute simulated drive, metres:',Math.round(longRun.distance));
assert.ok(longRun.distance>12000);
console.log('Seams, 20-minute tile traversal, fresh return, jump, loop and XP passed');
