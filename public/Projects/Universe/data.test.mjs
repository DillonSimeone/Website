import { test } from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,copyFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {normalize, loadCity, snapshot,repositoryURL} from './data.mjs';
import {historyPlayer} from './history.mjs';

test('source picker accepts GitHub URLs or shorthand, rejects unrelated sites',()=>{
    assert.equal(repositoryURL(' owner/project '),'https://github.com/owner/project');
    assert.equal(repositoryURL('https://github.com/owner/project.git'),'https://github.com/owner/project');
    assert.throws(()=>repositoryURL('https://example.com/owner/project'));
    assert.throws(()=>repositoryURL('owner/..'));
});

test('downloaded exporter and local import replay a Git fixture without network access',async t=>{
    const base=dirname(fileURLToPath(import.meta.url));
    const cwd=mkdtempSync(join(base,'.export-test-'));
    t.after(()=>{
        if(dirname(cwd)===base&&cwd.startsWith(join(base,'.export-test-')))rmSync(cwd,{recursive:true,force:true});
    });
    let stamp;
    const git=(...args)=>execFileSync('git',args,{cwd,stdio:'pipe',env:{...process.env,GIT_COMMITTER_DATE:stamp}});
    git('init','-q');
    const commit=date=>{
        stamp=date;
        git('-c','user.name=Fixture','-c','user.email=fixture@example.com',
            '-c','commit.gpgsign=false','commit','-qm','Example','--date='+date);
    };
    writeFileSync(join(cwd,'old.js'),'// private source text\n');
    writeFileSync(join(cwd,'gone.txt'),'temporary');
    git('add','old.js','gone.txt');
    commit('2025-01-01T00:00:00Z');
    git('mv','old.js','new.js');
    git('rm','gone.txt');
    writeFileSync(join(cwd,'entry.js'),"import './new.js';\n");
    git('add','entry.js');
    commit('2025-02-01T00:00:00Z');
    writeFileSync(join(cwd,'new.js'),'// private source text\nexport default 1;\n');
    git('add','new.js');
    commit('2025-03-01T00:00:00Z');
    copyFileSync(join(base,'universe-export.mjs'),join(cwd,'universe-export.mjs'));
    const run=()=>execFileSync(process.execPath,['universe-export.mjs'],{cwd,stdio:'pipe'});
    run();
    const raw=readFileSync(join(cwd,'universe.json'),'utf8');
    assert.doesNotMatch(raw,/private source text|fixture@example.com|universe-export/);
    assert.throws(run,/Move or rename/);
    const local=text=>loadCity({file:{name:'test.json',text:async()=>text}},()=>assert.fail('network access'));
    const city=await local(raw);
    assert.equal(city.source,'local');
    assert.equal(city.timeline.mode,'history');
    assert.ok(city.timeline.start<city.timeline.asOf);
    assert.equal(snapshot(city.files.find(f=>f.name==='gone.txt'),city.timeline.start,'history').size,9);
    assert.equal(city.files.find(f=>f.name==='new.js').lines,2);
    assert.equal(city.edges.length,2);
    assert.equal(snapshot(city.files.find(f=>f.name==='gone.txt'),city.timeline.asOf,'history'),null);
    await assert.rejects(local('{oops'),/Cannot read/);
    await assert.rejects(local('{"version":1,"files":[]}'),/No files/);
});

test('history playback groups changes, reverses, pauses on scrub and stops at bounds',()=>{
    const files=[{history:[[1],[4],[20]]},{history:[[4],[9],[20]]}];
    const p=historyPlayer(files,{start:1,asOf:20});
    assert.equal(p.toggle(),1);
    assert.equal(p.advance(.125),null);
    assert.equal(p.advance(.125),4);
    p.speed=2;
    assert.equal(p.advance(.125),9);
    p.bounce=true;
    p.speed=3;
    assert.equal(p.advance(1/12),20);
    assert.equal(p.direction,-1);
    assert.equal(p.advance(1/12),9);
    p.seek(8);
    assert.equal(p.advance(1),null);
    p.toggle();
    assert.equal(p.advance(.1),4);
    assert.equal(p.advance(.1),1);
    assert.equal(p.direction,1);
    p.bounce=false;
    p.direction=-1;
    assert.equal(p.advance(.1),20);
    assert.equal(p.advance(.1),9);
    assert.equal(p.advance(.1),4);
    assert.equal(p.advance(.1),1);
    assert.equal(p.playing,false);
});

test('calendar playback tracks real seconds at all speeds and clamps the final date',()=>{
    const day=86400;
    const p=historyPlayer([],{start:0,asOf:200*day});
    p.calendar=true;
    assert.equal(p.toggle(),0);
    assert.equal(p.advance(1),30*day);
    p.speed=2;
    assert.equal(p.advance(1),90*day);
    p.speed=3;
    assert.equal(p.advance(1),180*day);
    assert.equal(p.advance(1),200*day);
    assert.equal(p.playing,false);
    p.direction=-1;
    assert.equal(p.toggle(),null);
    assert.equal(p.advance(.5),155*day);
});

const legacy = readFileSync(new URL('./universe-data.json', import.meta.url));
const fixture = {
    version:1, asOf:30, files:[
        {path:'a.js',size:8,history:[[5,8,1,1],[10,null,null,2],[25,8,1,3]]},
        {path:'b.js',size:1,history:[[2,1,1,0]]}
    ], edges:[['a.js','b.js'],['a.js','b.js'],['missing','b.js']]
};

test('legacy fallback handles BOM, stable IDs and collision-free lots', async () => {
    const city = await loadCity({}, async url => url.includes('manifest')
        ? new Response(null,{status:404}) : new Response(legacy));
    const again = normalize(JSON.parse(legacy.toString().trim()).reverse());
    assert.equal(city.files.length,7078);
    assert.equal(city.timeline.mode,'disabled');
    assert.deepEqual(city.lots,again.lots);
    const occupied = new Set();
    for (const [i,file] of city.files.entries()) {
        assert.equal(file.id,i);
        assert.equal(again.files[i].path,file.path);
        occupied.add(city.lots[i*4]+','+city.lots[i*4+1]);
    }
    assert.equal(occupied.size,city.files.length);
    assert.equal(city.districts.flatMap(([,ids])=>ids).length,city.files.length);
});

test('manifest events, graph and transfer round trip', async () => {
    const result = await loadCity({}, async () => Response.json(fixture));
    const city = structuredClone(result,{transfer:[result.lots.buffer,result.streets.buffer,result.edges.buffer]});
    assert.equal(result.lots.byteLength,0);
    assert.equal(city.timeline.mode,'history');
    assert.deepEqual([...city.edges],[0,1]);
    assert.equal(city.unresolved,1);
    assert.equal(city.files[1].centrality,1);
    const at = t => snapshot(city.files[0],t,city.timeline.mode);
    assert.equal(at(4),null);
    assert.equal(at(5).size,8);
    assert.equal(at(10),null);
    assert.equal(at(24),null);
    assert.equal(at(25).churn,3);
});

test('singleton legacy children, filter and rename identity', () => {
    assert.equal(normalize([{type:'dir',children:{type:'file',path:'/p/x',size:0}}]).files[0].depth,1);
    const renamed = path => normalize({version:1,files:[{id:'stable',path,size:1,lastCommit:4}]});
    const a = renamed('x');
    assert.equal(a.files[0].seed,renamed('y').files[0].seed);
    assert.equal(a.timeline.mode,'filter');
    assert.equal(snapshot(a.files[0],3,'filter'),null);
});

test('invalid input fails without silently loading another source', async () => {
    for (const files of [
        [{path:'../x',size:0}], [{path:'a',size:-1}],
        [{path:'a',size:0},{path:'/a',size:1}],
        [{path:'a',size:0,history:[[3,1,1,1],[2,1,1,1]]}]
    ]) assert.throws(()=>normalize({version:1,files}));
    await assert.rejects(loadCity({},async()=>Response.json({version:2})),/manifest/);
    await assert.rejects(loadCity({repo:'https://example.com/a/b'}),/Expected/);
});

test('truncated GitHub tree walks subtrees and skips links and submodules', async () => {
    const options = {repo:'https://github.com/org/project'};
    const responses = {
        '':{default_branch:'main'}, '/commits/main':{sha:'abc',commit:{tree:{sha:'root'}}},
        '/git/trees/root?recursive=1':{truncated:true},
        '/git/trees/root':{tree:[{type:'tree',path:'src',sha:'dir'},{type:'commit',path:'sub'}]},
        '/git/trees/dir':{tree:[{type:'blob',path:'link',mode:'120000'},{type:'blob',path:'x.js',size:123}]}
    };
    const city = await loadCity(options,async url=>Response.json(responses[url.split('org/project')[1]]));
    assert.equal(city.ref,'abc');
    assert.deepEqual(city.files.map(f=>f.path),['/src/x.js']);
    assert.equal(city.timeline.mode,'disabled');
    await assert.rejects(loadCity(options,async()=>new Response(null,{status:403})),/403/);
});

test('avenue, connected district plans and clear approaches',()=>{
    const layout=normalize(JSON.parse(legacy.toString().trim()));
    const {lots,streets,approaches,precincts}=layout;
    const kinds=new Set(precincts.map(p=>p.kind));
    assert.equal(kinds.size,8);
    const bins=new Map();
    const key=(x,z)=>Math.floor(x/16)+','+Math.floor(z/16);
    for(let i=0;i<lots.length;i+=4){
        const [x,z,yaw]=lots.subarray(i,i+3);
        const X=approaches[i/2],Z=approaches[i/2+1];
        assert.ok(Math.min(Math.abs(x),Math.abs(z))>=21);
        assert.ok(Math.abs((X-x)*Math.cos(yaw)-(Z-z)*Math.sin(yaw))<.001);
        assert.ok(Math.hypot(X-x,Z-z)>9.9);
        for(let u=x-16;u<=x+16;u+=16)for(let v=z-16;v<=z+16;v+=16){
            for(const [a,b] of bins.get(key(u,v))??[])assert.ok(Math.hypot(x-a,z-b)>12.9);
        }
        if(!bins.has(key(x,z)))bins.set(key(x,z),[]);
        bins.get(key(x,z)).push([x,z]);
    }
    for(let i=0;i<streets.length;i+=4){
        const [x,z,X,Z]=streets.subarray(i,i+4);
        const dx=X-x,dz=Z-z,len=dx*dx+dz*dz;
        assert.ok(len>0);
        for(let u=Math.min(x,X)-12;u<=Math.max(x,X)+28;u+=16)
        for(let v=Math.min(z,Z)-12;v<=Math.max(z,Z)+28;v+=16){
            for(const [a,b] of bins.get(key(u,v))??[]){
                const t=Math.max(0,Math.min(1,((a-x)*dx+(b-z)*dz)/len));
                const d=Math.hypot(a-x-t*dx,b-z-t*dz);
                assert.ok(d>=9.9,'clearance '+d+' near '+[a,b,x,z,X,Z]);
            }
        }
    }
});

test('every approach meets one connected street network, including intersections inside segments',()=>{
    const {streets,approaches}=normalize(JSON.parse(legacy.toString().trim()));
    // Rasterize the walks on a meter lattice for a conservative connectivity check.
    const network=new Set(),stride=16384;
    const index=(x,z)=>Math.round(x)+stride*Math.round(z);
    for(let i=0;i<streets.length;i+=4){
        const [x,z,X,Z]=streets.subarray(i,i+4);
        const n=Math.ceil(2*Math.hypot(X-x,Z-z));
        for(let j=0;j<=n;j++)network.add(index(x+(X-x)*j/n,z+(Z-z)*j/n));
    }
    for(let i=0;i<approaches.length;i+=2){
        const k=index(approaches[i],approaches[i+1]);
        let found=false;
        for(let x=-2;x<=2;x++)for(let z=-2;z<=2;z++)found||=network.has(k+x+stride*z);
        assert.ok(found,'street missing at file '+i/2);
    }
    const stack=[0];
    network.delete(0);
    while(stack.length){
        const k=stack.pop();
        for(let x=-1;x<=1;x++)for(let z=-1;z<=1;z++){
            const next=k+x+stride*z;
            if(network.delete(next))stack.push(next);
        }
    }
    assert.equal(network.size,0);
});
