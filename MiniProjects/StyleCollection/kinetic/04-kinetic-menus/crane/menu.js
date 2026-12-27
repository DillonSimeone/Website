const $=s=>document.querySelector(s)
const chapters=['Low pass','Pine run','Cloud sea','Afterglow']
const choices=[
 ['Reed beds','Alongside','Head on'],['Trunks','Branches','Canopy'],
 ['Mist','Glide','Overhead'],['Sunset','Starlight','Dawn']
]
document.title=$('#title').textContent='CRANE / 03'
const draw=craneRenderer($('canvas'))
let index=0,item=-1,live=!matchMedia('(prefers-reduced-motion: reduce)').matches
const nav=$('nav')
let hover
nav.onpointerleave=()=>clearTimeout(hover)
function paint(){
 clearTimeout(hover)
 const open=item>=0
 $('footer span').textContent=open?'← →  View':'↑ ↓  Route'
 document.body.dataset.mode=open?'scene'+index:'home'
 $('h1').textContent=open?chapters[index]:'Flight routes'
 const names=open?choices[index]:chapters
 const current=open?item:index
 nav.querySelectorAll('button').forEach((b,i)=>{
  b.hidden=i>=names.length
  b.textContent=names[i]||''
  b.setAttribute('aria-pressed',current===i)
 })
 $('strong').textContent='0'+(current+1)
 $('aside span').textContent=names[current]
 $('#motion').textContent=live?'Motion on':'Motion off'
 $('#zoom').textContent=open?'Esc  /  Routes':'Enter  /  Views'
 draw(index,false,live,item)
}
function initialSlot(){
 return 1
}
function choose(i,enter=false){
 if(item>=0)item=i
 else {index=i;if(enter)item=initialSlot()}
 paint()
}
for(let i=0;i<4;i++){
 const b=document.createElement('button')
 b.dataset.id='0'+(i+1)
 b.style.setProperty('--i',i)
  b.onpointerenter=e=>{
   clearTimeout(hover)
   if(e.pointerType==='mouse'&&live&&i!==(item<0?index:item))hover=setTimeout(()=>choose(i),165)
  }
  b.onpointerleave=()=>clearTimeout(hover)
 b.onclick=()=>choose(i,true)
 nav.append(b)
}
$('#motion').onclick=()=>{live=!live;paint()}
$('#zoom').onclick=()=>{item=item<0?initialSlot():-1;paint()}
addEventListener('keydown',e=>{
 if(e.altKey||e.ctrlKey||e.metaKey)return
 if(e.key==='Escape'){
  if(item<0)location.href='../index.html'
  else {item=-1;paint()}
  return
 }
 if(e.key==='Enter'&&!e.target.closest('a,button')){$('#zoom').click();return}
 const dir={ArrowUp:-1,ArrowDown:1,ArrowLeft:-1,ArrowRight:1}[e.key]
 if(dir){
  e.preventDefault()
  const n=item<0?4:3
  const i=((item<0?index:item)+dir+n)%n
  choose(i)
  nav.querySelectorAll('button')[i].focus({preventScroll:true})
 }
})
addEventListener('resize',paint)
paint()
