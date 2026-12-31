import {fields,param,getParams} from './state.js'
import {build} from './geometry.js'
import {viewport} from './viewer.js'
import {analyze,everything} from './print.js'
import {modelToSTL} from '../../00-CommonParts/Exporter/stl.js'

const el=id=>document.getElementById(id)
const form=el('controls'),menu=el('part'),download=el('download')
fields.forEach((field,i)=>param(el(i<3?'fit':'sizes'),...field))
for(const key of ['leftEye','rightEye']){
    const select=form.elements[key]
    ;['Raptor','Triangle','Hexagon','Visor','Grate','Net','Crosses','Lattice'].forEach((label,i)=>select.add(new Option(label,i)))
}
el('brush').innerHTML=form.elements.pattern.innerHTML
el('brush').value=4
let model,ink={},mode='Face',hardware=true,timer,revision=0
const history=[]
form.onsubmit=e=>e.preventDefault()
if(location.hash.startsWith('#design=')){
    try{
        const saved=JSON.parse(decodeURIComponent(location.hash.slice(8)))
        for(const input of form.querySelectorAll('[name]')){
            const value=saved.values[input.name]
            if(!Number.isFinite(value)) continue
            const old=input.value
            input.value=value
            if(!input.value||!input.validity.valid) input.value=old
        }
        for(const [key,value] of Object.entries(saved.ink)){
            if(/^(?:(Left|Right)[bcj][0-9,-]+|P-?\d+,-?\d+)$/.test(key)&&Number.isInteger(value)&&value>=0&&value<=6)
                ink[key]=value
        }
        if(/^#[a-f0-9]{6}$/i.test(saved.tint)) el('tint').value=saved.tint
    }catch{el('info').textContent='Invalid design link. Loading defaults.'}
}
el('save').onclick=async()=>{
    const url=new URL(location.href)
    url.hash='design='+encodeURIComponent(JSON.stringify({values:getParams(form),ink,tint:el('tint').value}))
    try{
        await navigator.clipboard.writeText(url.href)
        el('save').textContent='Copied!'
        setTimeout(()=>el('save').textContent='Copy design link',1600)
    }catch{window.prompt('Copy this design link',url.href)}
}
function commit(next){
    history.push(ink)
    ink=next
    update()
}
const show=viewport(el('stage'),ids=>{
    const next={...ink}
    for(const id of ids) next[id]=id.startsWith('P')?Number(el('brush').value):0
    commit(next)
})
el('paint').onclick=()=>{
    el('paint').classList.toggle('active')
    document.querySelector('[data-view=Face]').click()
}
el('undo').onclick=()=>{if(history.length){ink=history.pop();update()}}
el('clear').onclick=()=>commit({})
el('shuffle').onclick=()=>{
    form.elements.seed.value=(Number(form.elements.seed.value)+1)%1000
    update()
}
el('center').onclick=()=>{form.elements.seed.value=0;update()}
el('wires').onclick=()=>{el('wires').classList.toggle('active');paint(false)}
const selected=()=>model&&menu.value==='Everything'?everything(model):model?.parts.find(b=>b.id===menu.value)
function paint(reset){
    el('paint').textContent=el('paint').classList.contains('active')?'Done':'Paint'
    show(model,mode,hardware,reset)
    if(!model) return
    if(menu.value==='Everything'){
        el('risk').textContent=(22+model.bars.length)+' separate solids. Split to objects and auto-arrange across plates. Includes all mask and band parts, excluding the skeleton and calibration sample.'
        return
    }
    if(!selected()) return
    const a=analyze(selected())
    const note=selected().kind==='skeleton'?'Keep the brow flat on the bed as exported. Check the first layer and sloped slot roofs in your slicer. Fit with forehead foam. Rear band tails and crown straps are separate exports. ':selected().kind==='band'?'Print two rear tails, two crown straps and two locks. See assembly notes for threading. ':''
    el('risk').textContent=note+a.percent+'% steep underside area / '+a.bed+' mm\u00b2 bed contact. Print view highlights potential supports in red.'
}
menu.onchange=()=>paint(mode==='Print')
const init=import('https://unpkg.com/manifold-3d@4.0.0/manifold.js').then(m=>m.default)
async function rebuild(p,version){
    try{
        const create=await init
        const wasm=await create()
        if(version!==revision) return
        wasm.setup()
        const first=!model
        model=build(wasm.Manifold,p)
        const previous=menu.value
        menu.replaceChildren()
        const labels={'Bridge 25':'Snap bridge (6x)','Right LED bridge':'LED bridge (2x)','Right bridge cap':'Bridge diffuser (2x)','Right diffuser':'Ring diffuser (2x)',
            'Band tail':'Rear band tail (2x)','Crown strap':'Crown strap (2x)','Band lock':'Band lock (2x)'}
        if(model.bars.length) labels[model.bars[0].id]='Brow slide ('+model.bars.length+'x)'
        const unique=model.parts.filter(b=>b.print&&(b.kind==='shell'||b.kind==='sample'||b.kind==='skeleton'||
            b.id in labels||b.id==='Band lock'))
        for(const b of unique.reverse()) menu.add(new Option(labels[b.id]||b.id,b.id))
        menu.add(new Option('Everything','Everything'),0)
        menu.value=unique.some(b=>b.id===previous)?previous:'Everything'
        el('info').textContent=model.width+' mm wide / 2 rings / '+model.bars.length+' brow LEDs'
        el('spec').textContent='Inside edge per segment is '+model.length.toFixed(1)+' mm. Allow room for jumpers. '+
            (model.length<16.7?'Use short segments or individual pixels. ':'')+
            'Hover over parts for labels. Front grooves carry the exposed harness.'
        paint(first)
        el('paper').disabled=download.disabled=false
    }catch(error){
        el('info').textContent='Geometry unavailable. '+error.message
        console.error(error)
    }
}
function update(){
    const p={...getParams(form),ink}
    clearTimeout(timer)
    el('paper').disabled=download.disabled=true
    el('info').textContent='Rebuilding...'
    timer=setTimeout(rebuild,140,p,++revision)
}
form.addEventListener('input',e=>{if(e.target.name) update()})
document.querySelectorAll('nav button').forEach(button=>button.onclick=()=>{
    document.querySelector('nav .active').classList.remove('active')
    button.classList.add('active')
    mode=button.dataset.view
    if(mode!=='Face') el('paint').classList.remove('active')
    if(mode==='Skeleton') menu.value='Fitting skeleton'
    if(mode==='Band') menu.value='Crown strap'
    if(mode==='Test') menu.value='Fit sample'
    paint(true)
})
el('ghost').onclick=()=>{
    hardware=!hardware
    el('ghost').textContent='Hardware '+(hardware?'on':'off')
    paint(false)
}
download.onclick=()=>{
    const id='Facet-'+menu.selectedOptions[0].text.split(' (')[0].replaceAll(' ','-')
    const solid=analyze(selected()).solid
    const url=URL.createObjectURL(new Blob([modelToSTL(solid,id)],{type:'model/stl'}))
    const link=document.createElement('a')
    link.href=url
    link.download=id+'.stl'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(url),10000)
}
el('paper').onclick=()=>{
    const paths=model.parts.filter(b=>b.kind==='shell').flatMap(b=>b.solid.project().toPolygons())
        .map(loop=>'M'+loop.map(([x,y])=>x+','+(-y)).join('L')+'Z').join('')
    el('template').innerHTML='<svg width="202mm" height="224mm" viewBox="-101 -102 202 224">'+
        '<path fill="none" stroke="black" stroke-width=".25" d="'+paths+'"/>'+
        '<path stroke="black" stroke-width=".45" d="M-25 114v4m0 -2h50m0 -2v4"/></svg>'+
        'FACET / '+getParams(form).width+' mm temples / Print at 100%. The bar should measure 50 mm.'
    window.print()
}
update()
const width=form.elements.width
function syncSize(){
    el('preset').value=[140,154,168,180].includes(+width.value)?width.value:'0'
}
syncSize()
width.addEventListener('input',syncSize)
el('preset').onchange=()=>{
    if(+el('preset').value) width.value=el('preset').value
    else width.focus()
    update()
}
el('depthControl').append(form.elements.relief.closest('label'))
el('diameter').oninput=()=>el('diam').value=el('diameter').value+' mm'
function tab(id){
    for(const button of document.querySelectorAll('[data-tab]')){
        const active=button.dataset.tab===id
        button.classList.toggle('active',active)
        el(button.dataset.tab).hidden=!active
    }
    el('hardware').hidden=id!=='make'
    el('paint').textContent=el('paint').classList.contains('active')?'Done':'Paint'
    document.querySelector('aside').scrollTop=0
    if(id!=='art'&&el('paint').classList.contains('active')){
        el('paint').classList.remove('active')
        paint(false)
    }
}
for(const button of document.querySelectorAll('[data-tab]')){
    button.onclick=()=>{
        tab(button.dataset.tab)
        if(mode==='Print'&&button.dataset.tab!=='make') document.querySelector('[data-view=Face]').click()
    }
}
el('jig').onclick=()=>document.querySelector('[data-view=Skeleton]').click()
for(const view of ['Skeleton','Band','Test']) document.querySelector('[data-view='+view+']').addEventListener('click',()=>{
    tab('make')
    el('make').scrollIntoView({block:'nearest'})
})
document.querySelector('[data-view=Print]').addEventListener('click',()=>tab('make'))
