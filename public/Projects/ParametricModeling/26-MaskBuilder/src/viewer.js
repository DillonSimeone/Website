import {analyze,everything} from './print.js'
import * as THREE from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'

const el=id=>document.getElementById(id)
export function viewport(stage,onStroke){
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(32,1,1,3000)
    const renderer=new THREE.WebGLRenderer({alpha:true,antialias:true})
    renderer.setPixelRatio(Math.min(devicePixelRatio,2))
    const canvas=renderer.domElement
    stage.append(canvas)
    const orbit=new OrbitControls(camera,canvas)
    orbit.enablePan=false
    const draw=()=>renderer.render(scene,camera)
    orbit.addEventListener('change',draw)
    const studio=new THREE.Group(),group=new THREE.Group()
    scene.add(studio,group)
    studio.add(new THREE.HemisphereLight(0xc1dbff,0x8982de,1.15))
    function sun(color,x,y,z,strength){
        const lamp=new THREE.DirectionalLight(color,strength)
        lamp.position.set(x,y,z)
        studio.add(lamp)
    }
    sun(0xf4fbff,-3,5,4,2.4)
    sun(0x58faff,4,1,1,2)
    sun(0xbca4ff,-2,1,-4,3)
    const materials={}
    for(const [kind,color] of Object.entries({shell:0x34465e,clip:0x8592a1,device:0xc27d49,
        light:0xe8fffa,band:0x549bae,skeleton:0x48b69f,sample:0x34465e,pcb:0x187159,switch:0x282936})){
        materials[kind]=new THREE.MeshPhysicalMaterial({
            color,roughness:.43,metalness:.19,flatShading:true,
            transparent:kind==='light',opacity:kind==='light'?.9:1
        })
    }
    const ink=new THREE.MeshBasicMaterial({color:0xc4ffed,depthTest:false,transparent:true,opacity:.67})
    const overhang=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide})
    // A soft additive halo approximates camera bloom at the lit pixels.
    const disc=document.createElement('canvas')
    disc.width=disc.height=96
    const ctx=disc.getContext('2d')
    const fade=ctx.createRadialGradient(48,48,0,48,48,48)
    fade.addColorStop(0,'#fff')
    fade.addColorStop(.36,'#ffffff45')
    fade.addColorStop(1,'#ffffff00')
    ctx.fillStyle=fade
    ctx.fillRect(0,0,96,96)
    const glow=new THREE.SpriteMaterial({map:new THREE.CanvasTexture(disc),
        blending:THREE.AdditiveBlending,depthWrite:false,transparent:true})
    const lamps=[],casting=new THREE.Raycaster(),mouse=new THREE.Vector2()
    let mode='Face',anim,painting=false,stroke=null
    const tip=el('tip')
    function lighting(t=0){
        const color=new THREE.Color(el('tint').value)
        const fx=el('effect').value
        if(fx==='Spectrum') color.setHSL((t/6000)%1,.95,.55)
        const power=Number(el('power').value)*(fx==='Off'?0:fx==='Pulse'?.55+.45*Math.sin(t*.003):1)
        materials.light.emissive.copy(color).multiplyScalar(power*1.75)
        glow.color.copy(color)
        glow.opacity=Math.min(1,power*.52)
        for(const lamp of lamps){
            lamp.color.copy(color)
            lamp.intensity=power*235
        }
        studio.visible=mode==='Print'||!el('night').classList.contains('active')
        draw()
        cancelAnimationFrame(anim)
        if(lamps.length&&(fx==='Spectrum'||fx==='Pulse')) anim=requestAnimationFrame(lighting)
    }
    for(const id of ['effect','tint','power']) el(id).oninput=()=>lighting()
    el('night').onclick=()=>{el('night').classList.toggle('active');lighting()}
    let printSize=240
    function frame(){
        const w=stage.clientWidth,h=stage.clientHeight
        renderer.setSize(w,h)
        camera.aspect=w/h
        camera.updateProjectionMatrix()
        const size={Skeleton:236,Band:285,Test:145,Split:340,Print:printSize}[mode]||287
        const distance=size*1.8/Math.min(1,camera.aspect)
        orbit.target.set(0,0,['Band','Test','Print'].includes(mode)?0:-18)
        if(mode==='Print') camera.position.set(.35,-.9,.63)
        else camera.position.set(mode==='Face'&&!painting?.35:0,mode==='Test'?.35:.04,mode==='Rear'?-1:1)
        if(mode==='Side') camera.position.set(1,0,0)
        camera.position.normalize().multiplyScalar(distance).add(orbit.target)
        orbit.update()
        draw()
    }
    new ResizeObserver(frame).observe(stage)
    function probe(e){
        const r=canvas.getBoundingClientRect()
        mouse.set(2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height)
        casting.setFromCamera(mouse,camera)
        const hits=casting.intersectObjects(group.children,false)
        const hit=hits.find(h=>!h.object.userData.preview)
        const obj=hit?.object
        tip.hidden=painting||!obj?.name
        if(obj?.name){
            tip.textContent=obj.name
            tip.style.left=Math.max(0,Math.min(e.clientX-r.left+14,r.width-tip.offsetWidth-6))+'px'
            tip.style.top=Math.max(0,e.clientY-r.top-43)+'px'
        }
        if(!painting) return
        const brush=el('cursor')
        const radius=Number(el('diameter').value)/2
        brush.hidden=!obj?.userData.shell
        if(brush.hidden) return
        const {x,y}=hit.point
        const size=radius*r.height/(camera.position.z-hit.point.z)/Math.tan(camera.fov*Math.PI/360)
        Object.assign(brush.style,{left:mouse.x*r.width/2+r.width/2+'px',top:e.clientY-r.top+'px',
            width:size+'px',height:size+'px'})
        if(!stroke) return
        for(let u=Math.floor((x-radius)/4)*4+2;u<=x+radius;u+=4)
            for(let v=Math.floor((y-radius)/4)*4+2;v<=y+radius;v+=4){
                if(Math.hypot(u-x,v-y)>radius) continue
                const id='P'+u+','+v
                if(stroke.has(id)) continue
                stroke.add(id)
                const dot=put(new THREE.CircleGeometry(2,10),ink,'',[u,v,hit.point.z])
                dot.renderOrder=10
                dot.userData.preview=true
            }
        for(const site of activeSites)
            if(Math.hypot(site.pos[0]-x,site.pos[1]-y)<radius+2) stroke.add(site.id)
        draw()
    }
    let activeSites=[]
    canvas.addEventListener('pointermove',probe)
    canvas.addEventListener('pointerleave',()=>{tip.hidden=el('cursor').hidden=true})
    canvas.addEventListener('pointerdown',e=>{
        if(!painting) return
        stroke=new Set()
        canvas.setPointerCapture(e.pointerId)
        probe(e)
    })
    canvas.addEventListener('lostpointercapture',()=>{
        if(stroke?.size) onStroke([...stroke])
        stroke=null
    })
    function put(g,mat,name,pos){
        const mesh=new THREE.Mesh(g,mat)
        mesh.name=name
        mesh.position.fromArray(pos)
        group.add(mesh)
        return mesh
    }
    return function show(model,next,hardware,reset=false){
        if(!model) return
        const {parts,paths,sites}=model
        for(const obj of group.children){
            obj.geometry?.dispose()
            if(obj.userData.own) obj.material.dispose()
        }
        group.clear()
        lamps.length=0
        painting=next==='Face'&&el('paint').classList.contains('active')
        orbit.enabled=!painting
        canvas.style.touchAction='none'
        canvas.style.cursor=painting?'crosshair':'grab'
        function render(part,x=0,y=0,z=0,analysis=null){
            const data=part.solid.getMesh()
            const g=new THREE.BufferGeometry()
            g.setAttribute('position',new THREE.BufferAttribute(data.vertProperties,3))
            g.setIndex(new THREE.BufferAttribute(data.triVerts,1))
            g.computeVertexNormals()
            if(analysis){
                const flat=g.toNonIndexed()
                g.dispose()
                const colors=new Float32Array(flat.attributes.position.count*3)
                const risk=new Set(analysis.risky)
                for(let i=0;i<colors.length;i+=9) for(let j=0;j<9;j+=3)
                    colors.set(risk.has(i/3)?[1,.055,.025]:[.13,.34,.43],i+j)
                flat.setAttribute('color',new THREE.BufferAttribute(colors,3))
                put(flat,overhang,part.id,[0,0,0])
                return
            }
            const mat=/TP4056|ESP32|MAX4466/.test(part.id)?'pcb':part.id.includes('KCD')?'switch':part.kind
            put(g,materials[mat],part.id,[x,y,z]).userData.shell=part.kind==='shell'
            if(part.kind==='light'&&next!=='Test') for(const pos of part.pixels){
                const lamp=new THREE.PointLight(0x00ffbf,100,42)
                lamp.position.fromArray(pos).add(new THREE.Vector3(x,y,z))
                const halo=new THREE.Sprite(glow)
                halo.scale.set(34,34,1)
                lamp.add(halo)
                group.add(lamp)
                lamps.push(lamp)
            }
        }
        const kit=next==='Print'&&el('part').value==='Everything'?everything(model):null
        printSize=240
        if(kit){
            const {min,max}=kit.solid.boundingBox()
            printSize=Math.hypot(...max.map((v,i)=>v-min[i]))*1.12
        }
        for(const part of kit?[kit]:parts){
            const {id,kind,group:[sx,sy]}=part
            if(next==='Print'){
                if(id!==el('part').value) continue
                const a=analyze(part)
                render({...part,solid:a.solid},0,0,0,a)
                if(kit) continue
                const bed=new THREE.GridHelper(256,16,0x46cebe,0x304051)
                bed.rotation.x=Math.PI/2
                bed.position.z=-.1
                bed.userData.own=true
                group.add(bed)
            }else if(next==='Skeleton'){
                if(kind==='skeleton') render(part)
            }else if(next==='Band'){
                if(id==='Band tail') for(const y of [-22,22]) render(part,-112,y)
                if(id==='Crown strap') for(const y of [-55,55]) render(part,-112,y)
                if(id==='Band lock') for(const x of [-16,16]) render(part,x)
            }else if(next==='Test'){
                if(kind==='sample') render(part,-33,0)
                if(id==='Bridge 25') render(part,-33,0,12)
                if(id==='Right diffuser') render({...part,solid:part.blank},17,0,13)
            }else if(!['sample','skeleton','band'].includes(kind)&&id!=='Band lock'&&(hardware||kind!=='device')){
                if(next==='Split') render(part,sx*23,sy*22,{clip:26,device:20,light:16}[kind]||0)
                else render(part)
            }
        }
        if(el('wires').classList.contains('active')&&['Face','Side','Rear'].includes(next)){
            for(const path of paths){
                const line=new THREE.CurvePath()
                const v=path.points.map(q=>new THREE.Vector3(...q))
                for(let i=1;i<v.length;i++) line.add(new THREE.LineCurve3(v[i-1],v[i]))
                const tube=new THREE.TubeGeometry(line,90,1.05,8,false)
                put(tube,new THREE.MeshStandardMaterial({color:path.color}),path.id,[0,0,0]).userData.own=true
            }
        }
        activeSites=sites
        el('cursor').hidden=true
        mode=next
        if(reset) frame()
        lighting()
    }
}
