import * as T from 'three';

export function projectRoot(file,repo){
    if(repo)return '/';
    return file.path.match(/^\/public\/(?:Projects|MiniProjects)\/[^/]+\//i)?.[0]
        ??file.path.match(/^\/[^/]+\//)?.[0]??'/';
}

export function entries(city,folder){
    const folders=new Map(),files=[];
    for(const file of city.data.files){
        if(!city.records[file.id].state||!file.path.startsWith(folder))continue;
        const path=file.path.slice(folder.length),slash=path.indexOf('/');
        if(slash<0)files.push(file);
        else{
            const name=path.slice(0,slash+1);
            folders.set(name,{name,path:folder+name});
        }
    }
    const sort=(a,b)=>a.name.localeCompare(b.name);
    return [...Array.from(folders.values()).sort(sort),...files.sort(sort)];
}

// One reusable page texture per occupied room. Ray hits stay in page UVs.
export function directory(city,room,camera,inspect){
    const file=city.data.files[room.record.id],root=projectRoot(file,city.data.repo||city.data.source==='local');
    const canvas=document.createElement('canvas');
    canvas.width=1024;
    canvas.height=768;
    const ctx=canvas.getContext('2d');
    const map=new T.CanvasTexture(canvas);
    map.colorSpace=T.SRGBColorSpace;
    const board=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({map}));
    room.group.add(board);
    const rows=7,stack=[];
    let folder=root,page=0,list=[],time,selected=file.id;
    for(const part of file.path.slice(root.length).split('/').slice(0,-1)){
        stack.push({folder,page:0});
        folder+=part+'/';
    }
    function label(value,x,y,color,limit=915){
        ctx.fillStyle=color;
        if(ctx.measureText(value).width>limit){
            value='…'+value.slice(-Math.floor(limit/ctx.measureText('M').width)+2);
        }
        ctx.fillText(value,x,y,limit);
    }
    function paint(){
        const gold='#ffd294',blue='#7eeae8';
        ctx.fillStyle='#151020';
        ctx.fillRect(0,0,1024,768);
        ctx.strokeStyle='#af8052';
        ctx.lineWidth=5;
        ctx.strokeRect(5,5,1014,758);
        ctx.font='bold 36px monospace';
        label(stack.length?'‹  '+folder:'PROJECT FILES  '+(root==='/'?city.data.repo??'/':root.split('/').at(-2)),42,73,gold);
        for(let i=0;i<rows;i++){
            const item=list[page*rows+i];
            if(!item)break;
            const y=108+i*80;
            ctx.fillStyle=item.id===selected?'#19444c':i%2?'#211b30':'#292039';
            ctx.fillRect(22,y,980,76);
            label(item.id==null?'› '+item.name:item.name,45,y+51,item.id==null?gold:item.id===selected?blue:'#f1ecfc');
        }
        ctx.font='32px monospace';
        if(page)label('‹ PREV',44,728,blue);
        label((page+1)+' / '+Math.max(1,Math.ceil(list.length/rows)),417,728,gold);
        if((page+1)*rows<list.length)label('NEXT ›',850,728,blue);
        map.needsUpdate=true;
    }
    function refresh(){
        const initial=time===undefined;
        time=city.time;
        list=entries(city,folder);
        if(initial)page=Math.max(0,Math.floor(list.findIndex(item=>item.id===selected)/rows));
        page=Math.min(page,Math.max(0,Math.ceil(list.length/rows)-1));
        paint();
    }
    function update(viewportWidth=Infinity){
        if(time!==city.time)refresh();
        const depth=room.record.width*.29;
        // Leave the left column clear for file details at the entry pose.
        const portrait=camera.aspect<1;
        const span=2*depth*Math.tan(camera.fov*Math.PI/360);
        const available=span*camera.aspect;
        const margin=portrait?0:Math.min(.46,405/viewportWidth);
        const w=Math.min(3.7,depth*1.23,available*(.92-margin));
        const x=portrait?0:Math.min(depth*.94-w/2,Math.max(0,w/2-available*(.47-margin)));
        board.position.set(x,1.62,-depth);
        board.scale.set(w,w*.75,1);
    }
    function pick(caster){
        if(!board.visible)return false;
        const hit=caster.intersectObject(board,false)[0];
        if(!hit)return false;
        const x=hit.uv.x,y=(1-hit.uv.y)*768;
        if(y<108){
            if(stack.length){
                ({folder,page}=stack.pop());
                refresh();
            }
        }else if(y>=668){
            if(x<.35&&page)page--;
            if(x>.65&&(page+1)*rows<list.length)page++;
            paint();
        }else{
            const item=list[page*rows+Math.floor((y-108)/80)];
            if(item?.id!=null){
                selected=item.id;
                inspect(selected);
                paint();
            }else if(item){
                stack.push({folder,page});
                folder=item.path;
                page=0;
                refresh();
            }
        }
        return true;
    }
    return {update,pick,get folder(){return folder;},get visible(){return board.visible;},
        toggle(){board.visible=!board.visible;},
        dispose(){board.removeFromParent();board.geometry.dispose();board.material.dispose();map.dispose();}};
}
