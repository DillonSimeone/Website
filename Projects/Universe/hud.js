const el = id=>document.getElementById(id);
const encode = path=>path.split('/').map(encodeURIComponent).join('/');
const utc = seconds=>{
    const d=new Date(seconds*1000);
    return Number.isFinite(+d)?d.toISOString().replace('T',' ').slice(0,19)+' UTC':seconds+' Unix seconds';
};

export function link(data,file) {
    if(!data.repo && /^\/public\//i.test(file.path)){
        let target=file.ext==='.html'?file:null;
        let folder=file.folder;
        while(!target && folder){
            target=data.files.find(f=>f.ext==='.html' && f.folder===folder);
            folder=folder.split('/').slice(0,-1).join('/');
        }
        if(target) return 'https://dillonsimeone.com'+encode(target.path.slice(7));
    }
    return 'https://github.com/'+(data.repo??'DillonSimeone/Website')+'/blob/'+
        encodeURIComponent(data.repo?data.ref:'main')+encode(file.path);
}

function preview(file) {
    const container=el('preview');
    const old=container.querySelector('video,audio');
    if(old){
        old.pause();
        old.removeAttribute('src');
        old.load();
    }
    container.replaceChildren();
    if(!file?.path.startsWith('/public/')) return;
    const tag=/^\.(png|webp|gif|jpe?g|avif|svg|bmp)$/.test(file.ext)?'img':
        /^\.(mp4|webm|mov|m4v)$/.test(file.ext)?'video':
        /^\.(mp3|wav|ogg|m4a)$/.test(file.ext)?'audio':null;
    if(!tag) return;
    const media=document.createElement(tag);
    media.alt=file.name;
    media.controls=true;
    media.playsInline=true;
    media.preload='metadata';
    media.onerror=()=>{ if(media.isConnected) container.textContent='Preview unavailable'; };
    container.append(media);
    media.src=encode(file.path.slice(7));
}

import {climate} from './atmosphere.mjs';
import {phaseAt} from './celestial.js';

export function hud(city,uniforms,zoom,navigation) {
    const {files,timeline:t,source,repo,ref}=city.data;
    const cursor=el('cursor'), panel=el('file-info');
    document.querySelector('.subtitle').textContent=repo?repo+' @ '+ref:source==='legacy'?'universe-data.json':'universe-manifest.json';
    const label={history:'File history',filter:'Last-change filter',disabled:'No dates available'};
    el('coverage').textContent='Sky / '+label[t.mode]+' · '+t.dated+'/'+files.length+' dated · '+t.histories+' histories';
    cursor.min=t.start??0;
    cursor.max=t.asOf;
    cursor.value=t.asOf;
    cursor.disabled=t.mode==='disabled'||t.start===t.asOf;
    el('timeline').open=true;
    cursor.hidden=t.mode==='disabled';
    let selected=null, pending=null;
    cursor.oninput=()=>{pending=cursor.valueAsNumber;};
    function select(id,inspect=false){
        if(selected!==id&&!inspect)navigation.change(id);
        const record=city.records[id];
        if(!record?.state) id=null;
        const file=files[id];
        if(selected!==id) preview(repo?null:file);
        selected=id;
        uniforms.uSelected.value=id??-1;
        panel.hidden=id===null;
        if(!file) return;
        const s=record.state;
        el('node-name').textContent=file.name;
        el('node-name').title=file.name;
        el('node-path').title=file.path;
        const path=document.createElement('bdi');
        path.dir='ltr';
        path.textContent=file.path;
        el('node-path').replaceChildren(path);
        el('node-path').href=link(city.data,file);
        el('node-size').textContent=s.size==null?'Unknown':s.size.toLocaleString()+' bytes';
        el('node-type').textContent=file.ext||'No extension';
        el('metrics').textContent=[
            s.lines==null?'Lines unknown (height uses size proxy)':s.lines+' lines',
            'Churn '+(s.churn??'unknown'), 'Centrality (snapshot) '+file.centrality.toFixed(3),
            ...(file.created==null?[]:['First seen '+utc(file.created)]),
            s.lastCommit==null?'Undated':'Last change '+utc(s.lastCommit)
        ].join(' · ');
    }
    // Fit the real content, including late media and font loads.
    const fitPanel=()=>{
        if(panel.hidden)return;
        const timeline=el('timeline').getBoundingClientRect();
        const box=panel.getBoundingClientRect();
        const mobile=el('mobile-controls').getBoundingClientRect();
        let bottom=Math.min(mobile.height?mobile.top:innerHeight,
            timeline.left<box.left+panel.offsetWidth?timeline.top:innerHeight);
        if(navigation.room?.directory?.visible&&innerWidth<innerHeight){
            bottom=Math.min(bottom,Math.max(box.top+160,innerHeight*.5-innerWidth*.30));
        }
        const available=Math.max(1,bottom-box.top-10);
        const scale=Math.min(1,available/panel.offsetHeight);
        panel.style.transform='scale('+scale+')';
    };
    const changes=new ResizeObserver(fitPanel);
    for(const node of [panel,el('timeline'),document.querySelector('header'),el('hud')])changes.observe(node);
    select(null);
    el('date').textContent=cursor.disabled&&t.mode==='disabled'?'':utc(t.asOf);
    el('close').onclick=()=>select(null);
    const door=el('door'),walk=el('walk'),status=el('occupancy');
    const directory=el('files');
    directory.onclick=()=>{navigation.room?.directory?.toggle();directory.blur();};
    door.onclick=()=>{navigation.toggle();door.blur();};
    walk.onclick=()=>{navigation.toggleWalk();walk.blur();};
    el('zoom-btn').onclick=e=>{ zoom(city.records[selected]); e.currentTarget.blur(); };
    const slider=el('phase'), play=el('play'), glare=el('glare');
    const weather=el('weather'), sky=climate(uniforms);
    weather.onchange=()=>sky.select(weather.value);
    weather.onchange();
    const query=new URLSearchParams(location.search);
    let phase=Math.min(1,Math.max(0,Number(query.get('phase'))||0));
    let running=!query.has('phase')&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
    slider.oninput=()=>{phase=slider.valueAsNumber;running=false;};
    play.onclick=()=>{running=!running;};
    return {select,update(dt){
        sky.update(dt);
        if(running)phase=(phase+dt/240)%1;
        phaseAt(uniforms,phase);
        uniforms.reduced.value=glare.checked;
        slider.value=phase;
        const caption=running?'Pause':'Play';
        if(play.textContent!==caption)play.textContent=caption;
        const label=Math.round(uniforms.uTwilight.value*100)+'% moon';
        if(el('sky-state').textContent!==label)el('sky-state').textContent=label;
        if(pending===null) return false;
        navigation.seek(pending);
        city.seek(pending);
        el('date').textContent=utc(pending);
        pending=null;
        select(selected);
        return true;
    },stats(calls,cost){
        const {room}=navigation;
        directory.hidden=!room;
        const expanded=String(!!room?.directory?.visible);
        if(directory.ariaPressed!==expanded){
            directory.ariaPressed=expanded;
            fitPanel();
        }
        const state=navigation.state();
        door.disabled=!room&&selected===null;
        const action=state==='approaching'||state==='leaving'?'Cancel':room?'Exit ↵':'Enter ↵';
        if(door.textContent!==action)door.textContent=action;
        const caption=room?.type??(state==='approaching'?'Approaching':'');
        if(status.textContent!==caption)status.textContent=caption;
        if(walk.ariaPressed!==String(navigation.walk))walk.ariaPressed=String(navigation.walk);
        if(el('cost').textContent!==cost)el('cost').textContent=cost;
        const text=city.visible+' submitted / '+city.total+' active · '+city.draws+' tower draws · '+calls+' total';
        if(el('counts').textContent!==text) el('counts').textContent=text;
    }};
}
