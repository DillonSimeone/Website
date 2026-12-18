// Universe · standalone Git history exporter. Run with Node.js in a full Git checkout.
// No dependencies or uploads. The JSON includes historical filenames, even deleted ones.
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join,posix} from 'node:path';
import {pathToFileURL} from 'node:url';

export function buildManifest(cwd,output){
    const git=(args,input)=>execFileSync('git',args,{cwd,input,maxBuffer:256*1024*1024});
    const head=git(['rev-parse','HEAD']).toString().trim();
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
        // Preserve commit order even when a contributor's clock went backwards.
        time=Math.max(next,time);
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
    return {manifest,commits,eventCount:events.length};
}

// Check Git's accumulated line deltas against each current text blob. Only
// metadata and resolved repository-relative references leave this process.
export function measure(manifest,git){
    const active=new Map(manifest.files.filter(f=>f.history.at(-1)[1]!=null).map(f=>[f.path,f]));
    const edges=new Set(),suffixes=['','.js','.mjs','.ts','.jsx','.tsx','.css','/index.js','/index.ts'];
    const tree=git(['ls-tree','--full-tree','-rz',manifest.commit]).toString().split('\0');
    let batch=[],bytes=0,corrected=0;
    function scan(file,buf){
        let lines=buf.length&&buf.at(-1)!==10?1:0;
        for(let p=buf.indexOf(10);p>=0;p=buf.indexOf(10,p+1))lines++;
        if(file.lines!==lines){
            file.lines=file.history.at(-1)[2]=lines;
            corrected++;
        }
        if(!/\.(?:[cm]?[jt]sx?|css|scss|html?)$/i.test(file.path))return;
        const text=buf.toString();
        const pattern=/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*|\b(?:src|href)\s*=\s*|\burl\(\s*)["']([^"'\r\n]{1,512})["']/g;
        for(const match of text.matchAll(pattern)){
            const spec=match[1].split(/[?#]/,1)[0];
            if(!spec||/^(?:\w+:|\/\/)/.test(spec))continue;
            if(!spec.startsWith('.')&&!spec.startsWith('/')&&!/^(?:src|href|url)/.test(match[0]))continue;
            const base=spec.startsWith('/')?spec.slice(1):posix.join(posix.dirname(file.path),spec);
            for(const stem of spec.startsWith('/')?['public/'+base,base]:[base]){
                const dest=suffixes.map(s=>stem+s).find(path=>active.has(path));
                if(dest){
                    if(dest!==file.path)edges.add(file.path+'\0'+dest);
                    break;
                }
            }
        }
    }
    function flush(){
        if(!batch.length)return;
        const blobs=git(['cat-file','--batch'],batch.map(b=>b.oid).join('\n')+'\n');
        let start=0;
        for(const {file,oid} of batch){
            const end=blobs.indexOf(10,start);
            if(blobs.toString('ascii',start,end)!==oid+' blob '+file.size)throw Error('Blob mismatch '+file.path);
            scan(file,blobs.subarray(end+1,end+1+file.size));
            start=end+file.size+2;
        }
        bytes=0;
        batch=[];
    }
    for(const row of tree){
        const [meta,path]=row.split('\t'),file=active.get(path);
        if(file?.lines==null)continue;
        if(bytes+file.size>32*1024*1024||batch.length>=500)flush();
        batch.push({file,oid:meta.split(' ')[2]});
        bytes+=file.size;
    }
    flush();
    manifest.edges=[...edges].map(edge=>edge.split('\0'));
    console.log({edges:edges.size,corrected});
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
    try{
        const output='universe.json';
        const cwd=process.cwd();
        const {manifest}=buildManifest(cwd,output);
        if(!manifest.files.length)throw Error('No committed files found.');
        const dest=join(cwd,output);
        writeFileSync(dest,JSON.stringify(manifest),{flag:'wx'});
        console.log('Open',dest,'in Universe. Review historical filenames before sharing.');
    }catch(error){
        console.error(error.code==='EEXIST'?'Move or rename the existing universe.json and run again.':error.message);
        process.exitCode=1;
    }
}
