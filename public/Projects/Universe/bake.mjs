// Run node bake.mjs from Universe. Read only committed objects, never execute project files.
import {execFileSync} from 'node:child_process';
import {writeFileSync,renameSync} from 'node:fs';
import {measure} from './metrics.mjs';
import {fileURLToPath} from 'node:url';
import {normalize,snapshot} from './data.mjs';

const cwd=fileURLToPath(new URL('.',import.meta.url));
const git=(args,input)=>execFileSync('git',args,{cwd,input,maxBuffer:256*1024*1024});
const head=git(['rev-parse','HEAD']).toString().trim();
const output='universe-manifest.json';
const skip=git(['rev-parse','--show-prefix']).toString().trim()+output;
if(git(['rev-parse','--is-shallow-repository']).toString().trim()==='true')throw Error('Full history required');

console.log('Reading first-parent history at',head,'(large histories can take several minutes)');
const tokens=git(['log','--reverse','--first-parent','--diff-merges=first-parent','--root',
    '--no-ext-diff','--no-textconv','--no-abbrev','--raw','--numstat','-M','-l4000','-z',
    '--format=TIME%ct',head,'--',':/']).toString().split('\0');
const events=[],lastUse=new Map(),objects=new Set();
let time=0,commits=0;
for(let i=0;i<tokens.length-1;){
    const stamp=tokens[i++];
    if(!/^TIME\d+$/.test(stamp))throw Error('Unexpected Git record '+stamp);
    const next=Number(stamp.slice(4));
    if(next<time)throw Error('Non-monotone first-parent timestamps');
    time=next;
    commits++;
    const changes=new Map();
    while(tokens[i]?.trimStart().startsWith(':')){
        const [before,after,,oid,status]=tokens[i++].trimStart().slice(1).split(' ');
        const old=tokens[i++],path=status.startsWith('R')?tokens[i++]:old;
        changes.set(path,{old,path,oid,before,after,time});
    }
    while(tokens[i]&&!tokens[i].startsWith('TIME')){
        const [added,removed,name]=tokens[i++].split('\t');
        if(!name)i++; // old name in a -z rename pair
        const path=name||tokens[i++];
        const item=changes.get(path);
        if(!item)throw Error('Missing raw delta for '+path);
        changes.delete(path);
        if(path===skip)continue;
        const live=item.after.startsWith('100');
        if(!live&&!item.before.startsWith('100'))continue;
        if(live)objects.add(item.oid);
        lastUse.set(item.old,events.length);
        lastUse.set(path,events.length);
        events.push({...item,live,add:Number(added),del:Number(removed)});
    }
    if(changes.size)throw Error('Missing numstat for '+changes.keys().next().value);
}
const sizes=new Map(git(['cat-file','--batch-check=%(objectname) %(objectsize)'],
    [...objects].join('\n')+'\n').toString().trim().split('\n').map(row=>{
    const [oid,size]=row.split(' ');
    return [oid,Number(size)];
}));
const files=new Map(),current=new Map();
function record(path,t,live,oid,lines,churn){
    let f=files.get(path);
    if(!f){
        f={path,created:t,history:[]};
        files.set(path,f);
    }
    f.lastCommit=t;
    if(live){
        f.size=sizes.get(oid);
        f.lines=lines;
        f.churn=churn;
        current.set(path,oid);
    }else current.delete(path);
    if(f.history.at(-1)?.[0]===t)f.history.pop();
    f.history.push([t,live?f.size:null,live?lines:null,churn]);
}
for(const [index,e] of events.entries()){
    const {path,old,time:t,oid,live,add,del}=e;
    const prior=current.has(old)?files.get(old):null;
    const lines=Number.isFinite(add)&&(!prior||prior.lines!=null)?(prior?.lines??0)+add-del:null;
    const churn=Number.isFinite(add)?(prior?.churn??0)+add+del:null;
    if(old!==path&&prior){
        // Manifest v1 has one unique path per tower. Split reused names.
        if(lastUse.get(old)===index&&!files.has(path)){
            files.delete(old);
            current.delete(old);
            prior.id??=old;
            prior.path=path;
            files.set(path,prior);
        }else record(old,t,false,null,null,churn);
    }
    record(path,t,live,oid,lines,churn);
}

// Verify the replay against the pinned tree before replacing the previous bake.
const tree=git(['ls-tree','--full-tree','-rz',head]).toString().split('\0');
for(const row of tree){
    if(!row.startsWith('100'))continue;
    const [meta,path]=row.split('\t');
    if(path===skip)continue;
    if(current.get(path)!==meta.split(' ')[2])throw Error('Tree mismatch '+path);
    current.delete(path);
}
if(current.size)throw Error('Unexpected live path '+current.keys().next().value);
const manifest={version:1,commit:head,asOf:time,files:[...files.values()],edges:[]};
console.log('Verified tree. Checking text line counts and collecting local dependencies.');
measure(manifest,git);
const city=normalize(manifest);
const active=city.files.filter(f=>snapshot(f,time,'history'));
console.log({commits,events:events.length,active:active.length,total:files.size,
    counted:active.filter(f=>f.lines!=null).length, timeline:city.timeline});
writeFileSync(cwd+output+'.tmp',JSON.stringify(manifest));
renameSync(cwd+output+'.tmp',cwd+output);
