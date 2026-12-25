import {BufferGeometry,BufferAttribute,Mesh,Group,Frustum,Matrix4} from 'three'
import {tile,edge} from './world.js'

export function forest(scene,material){
  const worker=new Worker(new URL('./grove.js',import.meta.url),{type:'module'})
  const loaded=new Map(),wanted=new Map()
  const radius=Math.ceil(edge/tile)+1
  // Reuse the same empty vertex channels for the immutable terrain and trees.
  const zeros=new BufferAttribute(new Float32Array(262144*4),4)

  const total=(radius*2+1)**2
  let permanent=0
  let pending,queue=[],ready=[],center='',metrics
  function resetStats(){
    metrics={generated:0,workerMs:0,maxWorkerMs:0,removed:0,uploadedMB:0}
  }
  resetStats()
  function pump(){
    if(pending||!queue.length||ready.length>=4)return
    pending=queue.shift()
    worker.postMessage(pending)
  }
  worker.onmessage=({data})=>{
    pending=null
    metrics.generated++
    metrics.workerMs+=data.ms
    metrics.maxWorkerMs=Math.max(metrics.maxWorkerMs,data.ms)
    if(wanted.get(data.key)===data.lod)ready.push(data)
    pump()
  }
  worker.onerror=event=>{
    const message=document.createElement('p')
    message.textContent='Woodland generation failed. '+event.message
    message.id='loading'
    document.body.append(message)
  }
  function remove(key){
    const old=loaded.get(key)
    if(!old)return
    scene.remove(old)
    old.children.forEach(mesh=>mesh.geometry.dispose())
    loaded.delete(key)
    metrics.removed++
  }
  function plan(x,z){
    center=x+','+z

    wanted.clear()
    queue=[]
    for(let i=-radius;i<=radius;i++)for(let j=-radius;j<=radius;j++){
      // Prefetch the opposite rim before reaching the fog.
      const span=edge*2/tile
      const dx=Math.abs(i-x),dz=Math.abs(j-z)
      const dist=Math.hypot(Math.min(dx,Math.abs(span-dx)),Math.min(dz,Math.abs(span-dz)))
      const here=Math.hypot(dx,dz)
      for(const lod of [2,1,0]){
        if(lod!==2&&(Math.abs(i)>=radius||Math.abs(j)>=radius))continue
        if(lod===1&&dist>5.1||lod===0&&dist>3.55)continue
        const key=[i,j,lod].join(',')
        wanted.set(key,lod)
        if(loaded.has(key)||pending?.key===key||ready.some(job=>job.key===key))continue
        queue.push({i,j,key,lod,priority:dist+lod*.13+(here>dist?4:0)})
      }
    }
    for(const key of loaded.keys())if(!wanted.has(key))remove(key)
    queue.sort((a,b)=>a.priority-b.priority)
    pump()
  }
  function install({parts,key,lod},time){
    const group=new Group()
    group.lod=lod
    group.bytes=0
    for(const [pos,paint,data,index,caster,anchors] of parts){
      const g=new BufferGeometry()
      g.setAttribute('position',new BufferAttribute(pos,3))
      g.setAttribute('pigment',new BufferAttribute(paint,3))
      g.setAttribute('detail',new BufferAttribute(data,4))
      g.setAttribute('clump',anchors?new BufferAttribute(anchors,4):zeros)

      g.setIndex(new BufferAttribute(index,1))
      group.bytes+=(anchors?anchors.byteLength:0)+pos.byteLength+paint.byteLength+data.byteLength+index.byteLength
      if(anchors){
        g.computeBoundingBox()
        g.boundingBox.expandByScalar(.55)
      }
      g.computeBoundingSphere()
      g.boundingSphere.radius+=3
      const mesh=new Mesh(g,material)
      if(caster)mesh.layers.enable(1)
      group.add(mesh)
    }
    metrics.uploadedMB+=group.bytes/1048576
    remove(key)
    loaded.set(key,group)
    scene.add(group)
    if(lod===2)permanent++
  }
  // Keep an offscreen buffer for turns and the fog crossing, but submit only
  // ground-cover meshes intersecting the current view (including reflections).
  const frustum=new Frustum(),projection=new Matrix4()
  scene.userData.cullCover=camera=>{
    camera.updateMatrixWorld()
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(projection,camera.coordinateSystem)
    const {x,z}=camera.position
    for(const group of loaded.values()){
      if(group.lod===2)continue
      for(const mesh of group.children){
        const box=mesh.geometry.boundingBox
        const dx=Math.max(0,box.min.x-x,x-box.max.x)
        const dz=Math.max(0,box.min.z-z,z-box.max.z)
        const range=group.lod===0?25:41
        mesh.visible=dx*dx+dz*dz<range*range&&frustum.intersectsBox(box)
      }
    }
  }
  function update(p,time){
    const x=Math.round(p.x/tile),z=Math.round(p.z/tile)
    if(center!==x+','+z)plan(x,z)
    const start=performance.now()
    while(ready.length&&performance.now()-start<2.5){
      const job=ready.shift()
      if(wanted.get(job.key)===job.lod)install(job,time)
    }
    pump()
  }
  function stats(){
    const levels=[0,0,0]
    let bytes=zeros.array.byteLength
    for(const group of loaded.values()){levels[group.lod]++;bytes+=group.bytes}
    return {...metrics,levels,queued:queue.length+ready.length+Number(!!pending),bufferMB:Math.round(bytes/1048576)}
  }
  return {update,stats,resetStats,get visible(){return permanent===total&&loaded.size===wanted.size}}
}