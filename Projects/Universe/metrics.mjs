import {posix} from 'node:path';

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
