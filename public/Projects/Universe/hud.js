const el = id=>document.getElementById(id);
const encode = path=>path.split('/').map(encodeURIComponent).join('/');
const utc = seconds=>{
    const d=new Date(seconds*1000);
    return Number.isFinite(+d)?d.toISOString().replace('T',' ').slice(0,19)+' UTC':seconds+' Unix seconds';
};

export function link(data,file) {
    if(data.source==='local')return null;
    if(!data.repo && /^\/public\//i.test(file.path)){
        return 'https://dillonsimeone.com'+encode(file.path.slice(7));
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
import {historyPlayer} from './history.mjs';

export function hud(city,uniforms,zoom,navigation) {
    const {files,timeline:t,source,repo,ref}=city.data;
    const cursor=el('cursor'), panel=el('file-info');
    document.querySelector('.subtitle').textContent=source==='local'?city.data.filename:
        repo?repo+' @ '+ref.slice(0,8):source==='legacy'?'universe-data.json':'universe-manifest.json';
    const label={history:'File history',filter:'Last-change filter',disabled:'No dates available'};
    el('coverage').textContent=t.mode==='disabled'?'Sky & weather':label[t.mode];
    el('coverage').title=t.dated+'/'+files.length+' dated · '+t.histories+' histories';
    cursor.min=t.start??0;
    cursor.max=t.asOf;
    cursor.value=t.asOf;
    cursor.disabled=t.mode==='disabled'||t.start===t.asOf;
    el('timeline').open=true;
    cursor.hidden=t.mode==='disabled';
    let selected=null, pending=null;
    const replay=cursor.disabled?null:historyPlayer(files,t);
    const replayButton=el('history-play'),direction=el('history-direction'),rate=el('history-rate');
    function showReplay(){
        replayButton.textContent=replay.playing?'Pause history':'Play history';
        direction.value=String(replay.direction);
        rate.options[0].textContent=4*replay.speed+' changes/sec';
        rate.options[1].textContent=30*replay.speed+' days/sec';
    }
    if(replay){
        el('history-controls').hidden=false;
        replayButton.onclick=()=>{
            pending=replay.toggle()??pending;
            showReplay();
        };
        direction.onchange=()=>{replay.direction=Number(direction.value);};
        el('history-speed').onchange=e=>{replay.speed=Number(e.target.value);showReplay();};
        rate.onchange=()=>{replay.calendar=rate.value==='calendar';};
        el('history-bounce').onchange=e=>{replay.bounce=e.target.checked;};
        cursor.oninput=()=>{
            pending=cursor.valueAsNumber;
            replay.seek(pending);
            showReplay();
        };
    }
    function select(id,inspect=false){
        if(selected!==id&&!inspect)navigation.change(id);
        const record=city.records[id];
        if(!record?.state) id=null;
        const file=files[id];
        if(selected!==id) preview(repo||source==='local'?null:file);
        if(id!==null&&selected===null&&matchMedia('(max-width: 768px), (pointer: coarse)').matches)
            el('timeline').open=false;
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
        const url=link(city.data,file);
        if(url)el('node-path').href=url;
        else el('node-path').removeAttribute('href');
        el('node-size').textContent=s.size==null?'Unknown':s.size.toLocaleString()+' bytes';
        el('node-type').textContent=file.ext||'No extension';
        el('metrics').textContent=[
            ...(s.lines==null?[]:[s.lines+' lines']),
            ...(s.churn==null?[]:['Churn '+s.churn]),
            ...(file.centrality>0?['Centrality (snapshot) '+file.centrality.toFixed(3)]:[]),
            ...(file.created==null?[]:['First seen '+utc(file.created)]),
            ...(s.lastCommit==null||file.created===s.lastCommit?[]:['Last change '+utc(s.lastCommit)])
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
    const door=el('door'),exit=el('exit-room'),status=el('occupancy');
    const directory=el('files');
    directory.onclick=()=>{navigation.room?.directory?.toggle();directory.blur();};
    door.onclick=()=>{navigation.toggle();door.blur();};
    exit.onclick=()=>{navigation.toggle();exit.blur();};
    el('zoom-btn').onclick=e=>{ zoom(city.records[selected]); e.currentTarget.blur(); };
    const slider=el('phase'), play=el('play'), glare=el('glare');
    const weather=el('weather'), sky=climate(uniforms);
    weather.onchange=()=>sky.select(weather.value);
    weather.onchange();
    const query=new URLSearchParams(location.search);
    const dev=query.get('dev')==='1';
    el('cost').hidden=el('counts').hidden=!dev;
    let phase=Math.min(1,Math.max(0,Number(query.get('phase'))||0));
    let running=!query.has('phase')&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
    slider.oninput=()=>{phase=slider.valueAsNumber;running=false;};
    play.onclick=()=>{running=!running;};
    return {select,dispose(){changes.disconnect();preview(null);},snapshot:()=>({phase,running,weather:weather.value,
        blend:Object.fromEntries(['clear','rain','fog','snow'].map((key,i)=>[key,sky.weights[i]])),
        selected:files[selected]?.path??null,history:replay}),update(dt,seconds=dt){
        sky.update(dt);
        if(running)phase=(phase+dt/240)%1;
        phaseAt(uniforms,phase);
        uniforms.reduced.value=glare.checked;
        slider.value=phase;
        const caption=running?'Pause sky':'Play sky';
        if(play.textContent!==caption)play.textContent=caption;
        const label=Math.round(uniforms.uTwilight.value*100)+'% moon';
        if(el('sky-state').textContent!==label)el('sky-state').textContent=label;
        if(pending===null&&replay?.playing){
            pending=replay.advance(seconds);
            if(!replay.playing||direction.value!==String(replay.direction))showReplay();
        }
        if(pending===null)return false;
        cursor.value=pending;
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
        door.hidden=!!room||selected===null;
        exit.hidden=!room;
        const action=state==='approaching'?'Cancel':'Enter ↵';
        if(door.textContent!==action)door.textContent=action;
        const exitAction=state==='leaving'?'Cancel':'Exit ↵';
        if(exit.textContent!==exitAction)exit.textContent=exitAction;
        const caption=room?.type??(state==='approaching'?'Approaching':'');
        if(status.textContent!==caption)status.textContent=caption;
        if(!dev)return;
        if(el('cost').textContent!==cost)el('cost').textContent=cost;
        const text=city.visible+' submitted / '+city.total+' active · '+city.draws+' tower draws · '+calls+' total';
        if(el('counts').textContent!==text) el('counts').textContent=text;
    }};
}
