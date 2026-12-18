import {generateESP32C3Geometry} from '../../00-CommonParts/mcu/esp32c3.js'
import {generateSwitchGeometry,generateSwitchCutout} from '../../00-CommonParts/switch/rocker.js'
import {generateTP4056Geometry} from '../../00-CommonParts/charger/tp4056.js'
import {paintSurface} from './paint.js'
import {eyes,decorate,world} from './details.js'
import {ringChannel,slideRail} from '../../00-CommonParts/led/channels.js'

// Front is +Z. All coordinates in mm. Build the right half, then reflect for the left.
export function build(M,p) {
    const parts = []
    const box = (w,h,d,x=0,y=0,z=0) => M.cube([w,h,d],true).translate([x,y,z])
    const hull = (points,d,z) => M.hull(points.map(([x,y])=>box(.4,.4,d,x,y,z)))
    const add = (id,solid,kind='shell',group=[0,0],print=true) =>
        parts.push({id,solid,kind,group,print})
    // Keep the LED bed clear on narrow fits and taper the returns inward.
    const temple = p.width/2+6
    const a = Math.max(84,temple+7)
    const rest = p.rest ?? 26
    const hinge = (s,x,angle)=>s.translate([-x,0,0]).rotate([0,angle,0]).translate([x,0,0])
    const wrap = s=>hinge(s,13,27)
    const rim = s=>wrap(hinge(s,79,28))
    const chin=s=>s.translate([0,73,0]).rotate([24,0,0]).translate([0,-73,0])
    const jawLine=box(240,180,160,0,17,0)
    const taper=s=>s.intersect(jawLine).add(chin(s.intersect(box(240,100,160,0,-123,0))).subtract(jawLine))
    // Intersect adjacent planes at the fold. Keep the rails and snap seats rigid.
    function fold(s,x,angle){
        const left=box(240,300,300,x-120)
        return s.intersect(left).add(hinge(s.intersect(box(240,300,300,x+117)),x,angle).subtract(left))
    }
    const dome=s=>fold(fold(s,79,28),13,27)
    const radius={3:10,4:17,5:15,6:17}[p.sides]
    const {edges,rail,lid}=ringChannel(M,p.sides,radius,p.gap)
    const length=2*(radius-4.3)*Math.tan(Math.PI/p.sides)
    const paths=[],sites=[],frames=[]
    const vents=p.vents??1
    const seam = .15
    const slot = 4.8+2*p.gap
    const stations = [24,62]
    const levels = [25,68,-51,-85]
    function clip(depth) {
        const shapes=[box(21,7,2.4,0,0,1.2)]
        for(const x of [-7,7]) for(const s of [-1,1]){
            const at = (w,z) => box(w,6,.2,x+s*(.8+w/2),0,z)
            shapes.push(box(1.6,6,depth+1,x+s*1.6,0,-depth/2),
                M.hull([at(1.6,-depth),at(2.35,-depth-.55),at(1.25,-depth-2)]))
        }
        return M.union(shapes)
    }
    const join = clip(5.1)
    // Carry both snap forks on a continuous LED bed. The cap drops in from above.
    const link=join.add(box(21,13.4,2.4,0,0,1.2))
        .add(box(21,13.4,8.2,0,0,6.3))
        .subtract(box(24,8.6,10,0,0,7.4)).subtract(box(24,11,3,0,0,10.3))
    const cover=box(20.6,11-2*p.gap,1.6,0,0,0)
    for(const y of levels){
        const bridge=join.translate([0,y,0])
        add('Bridge '+y,y<-73?chin(bridge):bridge,'clip')
    }
    for(const side of [-1,1]){
        const right=side===1
        const reflect = s => right?s:s.mirror([1,0,0])
        const name=right?'Right':'Left'
        const upper=[side,1], lower=[side,-1]
        const seed=Math.abs(Math.trunc(p.seed||0))%1000
        const variant=seed?1+Math.floor(1000*Math.abs(Math.sin(seed*(right?7:11)))):0
        const accent=p.brows===1||p.brows===2&&(seed%3===0||right===(seed%3===1))
        const phase=variant?((variant%5)-2):0
        const angle=phase*({3:1,4:5,5:7,6:12}[p.sides])
        const cx=46+phase*.65,cy=(p.sides===3?-37.6:-40)+phase*.6
        const locate=(s,z)=>s.rotate([0,0,angle]).translate([cx,cy,z])
        const art=decorate(M,p,name,cx,cy,radius,accent)
        const {crown,textures}=art
        for(const point of art.sites) sites.push({...point,side,pos:world(side,point.x,point.y,0)})
        const top=[],bottom=[],tc=[],bc=[]
        const keep=[],grooves=[],reserved=(s)=>keep.push(s)
        // Trim the centre split after union, including the faceted temple returns.
        top.push(hull([[0,0],[a-2,0],[a+4,47],[a-12,88],[54,99],[0,90]],4.8,-2.4),
            ...crown)
        let wing=M.hull([rim(box(5,48,3,a-5,32,-2.5)),box(5,40,6,temple+2,32,-54)])
            .add(M.hull([box(5,40,6,temple+2,32,-54),box(4,29,4,temple+2,32,-73)]))
            .subtract(box(16,17,5,temple+2,32,-65))
        // Lateral exhaust ports leave the rear strap slot and its load path intact.
        const ports=[]
        if(vents){
            for(const y of (vents===2?[20,28,36,44]:[25,33,41])){
                ports.push(box(58,3.6,12,temple, y,-51))
            }
            wing=wing.subtract(M.union(ports))
        }
        // A tapered pedestal ends in a broad landing for adhesive foam.
        const pad=M.hull([wrap(box(14,18,2,27,62,-4)),box(22,18,3,23,62,-rest)])
        // Triangular planes catch light along the rim without blocking the slides.
        const facet=(points,x,y,h)=>M.hull([hull(points,.6,-.3),box(.6,.6,.6,x,y,h)])
        top.push(facet([[67,11],[a-1,2],[a-1,65],[67,42]],a-6,39,7),
            facet([[1,38],[12,29],[17,54],[1,55]],7,44,9),
            facet([[11,27],[16,46],[64,47],[73,39]],23,36,11),
            facet([[14,12],[65,14],[71,35],[56,26]],52,16,7),
            facet([[1,77],[14,75],[27,96],[1,93]],9,88,6))
        // One full-depth jaw perimeter. Inset round tangencies replace the thin
        // decorative wedges that previously projected past the cheek and chin.
        const corners=[[0,0],[a-2,0],[a-6,-44],[65,-78],[39,-97],[0,-102]]
        bottom.push(M.hull(corners.map(([x,y])=>{
            const r=4
            return M.cylinder(4.8,r,r,24).translate([x?x-r:0,y?y+r:-r,-4.8])
        })),...textures)
        // Eyes, nose relief, two mouth vents and a vertical band slot.
        const style=p[right?'rightEye':'leftEye']||0
        const eye=hull(eyes[style]||eyes[2],60,0)
        reserved(eye)
        const ribs=[]
        if(style===4||style===5){
            for(const y of [17,33]) ribs.push(box(64,1.8,3,39,y,-1.5))
            if(style===5) for(const x of [18,23,48,54,60]) ribs.push(box(1.6,33,3,x,26,-1.5))
        }
        if(style===6) for(const x of [18,54]){
            ribs.push(box(3,32,3,x,26,-1.5),box(15,3,3,x,25,-1.5))
        }
        if(style===7) for(const x of [16,55]) for(const turn of [-28,28])
            ribs.push(box(2,38,3,0,0,-1.5).rotate([0,0,turn]).translate([x,26,0]))
        tc.push(ribs.length?eye.subtract(M.union(ribs)):eye)
        const nose=hull([[-2,12],[6,9],[13,-22],[9,-33],[-2,-36]],16,0)
        tc.push(nose)
        bc.push(nose,box(7,3,12,6,-64),box(7,3,12,6,-72))
        if(vents){
            for(const y of (vents===2?[-39,-44,-58,-78]:[-42,-58])){
                const inlet=box(8,2.8,50,6,y)
                bc.push(inlet)
                reserved(inlet)
            }
        }
        for(const y of levels) (y>0?tc:bc).push(box(slot,6.6,16,7,y))
        for(const x of stations){
            for(const sign of [-1,1]) (sign>0?tc:bc).push(box(6.6,slot,16,x,sign*7))
            const mount=s=>reflect(wrap(s.rotate([0,0,90]).translate([x,0,0])))
            reserved(box(x===62?15:9,23,60,x,0))
            if(x===62){
                tc.push(box(14,22,16,x,0,8))
                add(name+' LED bridge',mount(link),'clip',[side,0])
                parts.at(-1).blank=link
                add(name+' bridge cap',mount(cover.translate([0,0,9.6])),'light',[side,0])
                Object.assign(parts.at(-1),{blank:cover,pixels:[world(side,x,0,12)]})
            }else add(name+' latch '+x,mount(join),'clip',[side,0])
        }
        const mounts=[]
        // Tie-down slots straddle each pocket. Open the short end for connectors.
        function pocket(id,x,y,w,h,d,group) {
            const high=y>0
            const cuts=high?tc:bc
            reserved(box(w+9,h+10,60,x,y))
            mounts.push({cuts,solid:box(w+3.6,h+3.6,d+.4,x,y,d/2-.2)})
            cuts.push(box(w,h,d+1,x,y,d/2+.5),box(6,12,d+1,x+(id==='ESP32-C3'?-w:w)/2,y,d/2+.5),
                box(6,5,12,x+w/2-4,y))
            for(const sign of [-1,1]) cuts.push(box(4,2.2,12,x,y+sign*(h/2+3.5)))
            let device=box(w-.8,h-.8,d-.4,x,y,d/2)
            if(id==='TP4056') device=generateTP4056Geometry(M).rotate([0,0,-90]).translate([x,y,0])
            if(id==='ESP32-C3') device=generateESP32C3Geometry(M).rotate([0,0,90]).translate([x,y,0])
                .add(box(7,7,1.5,x+2,y,2.3))
            if(id==='MAX4466') device=box(21,14,1.6,x,y,.8)
                .add(M.cylinder(6.2,4.9,4.9,24).translate([x-4,y,1.5]))
                .add(box(5,5,3,x+5,y,3))
            add(id,reflect(wrap(high?device:chin(device))),'device',group,false)
            return x+w/2-4
        }
        const feed=pocket(right?'Battery':'ESP32-C3',42,62,right?p.pack:23,
            right?p.height:18.4,right?p.depth:8,upper)
        // Shared waypoints drive both recessed wire beds and preview bundles.
        const bus=72
        function route(id,cuts,points,color){
            for(let i=1;i<points.length;i++){
                const [x,y]=points[i-1], [u,v]=points[i]
                const slot=box(Math.abs(x-u)+3.4,Math.abs(y-v)+3.4,32,(x+u)/2,(y+v)/2,14.6)
                const low=id==='Switch leads'||id==='Brow LED feed'
                grooves.push({slot:low?slot.intersect(box(240,240,4)):slot,cuts})
                reserved(slot)
            }
            paths.push({id,color,points:points.map(([x,y])=>world(side,x,y,.15))})
        }
        route('Brow harness',tc,[[0,44],[13,44],[feed,44],[feed,62]],0xff6e58)
        route('Power and data',tc,[[feed,44],[bus,44],[bus,0]],0xffc356)
        route('Bridge supply',tc,[[bus,12],[62,12]],0xff9944)
        paths.at(-1).points.push(world(side,62,11,3.6),world(side,62,8,3.6))
        if(!right){
            reserved(box(16,22,60,65,62))
            const socket=box(14,19,15.2,65,62,7.4)
                .subtract(generateSwitchCutout(M).translate([65,62,7]))
                .subtract(box(11,16,15,65,62,4))
            mounts.push({cuts:tc,solid:socket})
            tc.push(box(11,5,10,65,62,-2))
            add('KCD11 rocker',reflect(wrap(generateSwitchGeometry(M).translate([65,62,15]))),'device',upper,false)
            route('Switch leads',tc,[[65,62],[65,44]],0xeb6971)
        }
        if(accent){
            const x=45+phase*1.5
            const bar=slideRail(M,34,8.6,p.gap)
            const seat=(s,z)=>s.rotate([0,0,90]).translate([x,86,z])
            reserved(box(64,15,60,x+14,86))
            mounts.push({cuts:tc,solid:seat(bar.rail,0)})
            tc.push(box(4,5,12,x+14,86))
            route('Brow LED feed',tc,[[x+14,86],[bus,86],[bus,44]],0x43f3ff)
            add(name+' brow slide',reflect(wrap(seat(bar.slide,6.5))),'light',upper)
            parts.at(-1).blank=bar.slide
            parts.at(-1).pixels=[-9,9].map(u=>world(side,x+u,86,10))
        }
        const theta=angle*Math.PI/180
        const fx=cx-radius*Math.sin(theta),fy=cy+radius*Math.cos(theta)
        route('Addressable LED feed',bc,[[bus,0],[bus,-12],[fx,-12],[fx,fy]],0x44deef)
        bc.push(box(5,4,12,fx,fy))
        const terminal=right?pocket('TP4056',39,-84,28.8,18,5,lower)
                            :pocket('MAX4466',39,-83,21.4,14.4,7,lower)
        route(right?'Charge leads':'Microphone leads',bc,
            [[terminal,right?-84:-83],[terminal,-70],[63,-70],[63,-62],[68,-62],[68,-52],[bus,-52],[bus,-12]],right?0xff7250:0x75e4ad)
        // Recess the cable bed before fitting the rails. Short tunnels preserve the
        // outside wall wherever leads enter a closed channel.
        const outer=(radius+7.3)/Math.cos(Math.PI/p.sides)
        const inner=(radius-7.3)/Math.cos(Math.PI/p.sides)
        reserved(locate(M.cylinder(50,outer,outer,p.sides)
            .subtract(M.cylinder(52,inner,inner,p.sides).translate([0,0,-1]))
            .rotate([0,0,90-180/p.sides]),-12))
        mounts.push({cuts:bc,solid:locate(rail,0)})
        add(name+' diffuser',reflect(wrap(locate(lid,6.4))),'light',lower)
        parts.at(-1).blank=lid
        parts.at(-1).pixels=edges.map(({x,y})=>world(side,cx+x*Math.cos(theta)-y*Math.sin(theta),
            cy+x*Math.sin(theta)+y*Math.cos(theta),10))
        // Hollow projecting muzzle over the open nose. Leave a vent underneath.
        const peak=(inset)=>M.hull([
            box(p.nose===2?12:2,3,3,0,p.nose===1?-28:-19,(p.nose===1?32:p.nose===2?17:23)-inset),box(3,3,3,0,14,4-inset),
            box(31-inset,5,4,0,-24,-1-inset),box(22-inset,3,5,0,6,-2-inset),
            box(17-inset,3,3,0,-35,-1-inset)])
        let snout=peak(0).subtract(peak(3.2)).subtract(box(12,6,24,0,-30,11))
        if(p.nose===3) for(const y of [-12,-18,-24])
            snout=snout.subtract(box(19,2.5,45,0,y,20))
        // The jig prints brow-down (Y=71 on the bed). Leave the lower sight
        // edges open instead of bridging across the eyes or grille bars.
        const clearance=M.hull([eye,eye.translate([0,-50,0])])
        const brow=dome(box(74,59,2.4,37,41.5,-3.6).subtract(clearance))
        // Both temple rails begin on the bed. The strap and vent roofs
        // converge at a steeper than 45 degree angle in the build direction.
        function peakedSlot(y,z,h,w){
            return M.hull([box(90,h,w,temple,y,z),
                box(90,.6,.6).rotate([45,0,0]).scale([1,1.3,1]).translate([temple,y-h/2-w*.65,z])])
        }
        const elbow=box(3,54,4,temple+2,44,-54)
        const sideRail=M.hull([wrap(box(4,54,2.4,71,44,-3.6)),elbow])
        let returnRail=M.hull([elbow,box(3,54,3,temple+2,44,-73)])
            .subtract(peakedSlot(32,-65,17,5))
        let arm=sideRail.add(returnRail)
        if(vents) arm=arm.subtract(peakedSlot(32,-51,30,12))
        // Reproduce the forehead contact landings and brace them from layer one.
        const landing=M.hull([wrap(box(12,18,2,27,62,-4)),box(22,18,3,23,62,-rest)])
        const half=M.union([brow,arm,landing]).intersect(box(120,180,200,60,0,0))
        frames.push(reflect(half))
        function finish(solids,cuts,sign){
            const channels=grooves.filter(g=>g.cuts===cuts).map(g=>g.slot)
            const trench=M.union(channels)
            const body=M.union(solids).subtract(trench)
            const fittings=M.union(mounts.filter(m=>m.cuts===cuts).map(m=>m.solid))
            const flat=body.add(fittings.subtract(trench.intersect(box(240,240,3)))).subtract(M.union(cuts))
            let shell=dome(sign>0?flat:taper(flat))
            if(sign>0) shell=M.union([shell,wing,pad])
            const bounds=box(120,120,180,60+seam,sign*(60+seam))
            const base=reflect(shell.add(snout).intersect(bounds))
            const painted=paintSurface(M,p,base,side,sign,()=>{
                const guards=[...keep,...levels.map(y=>box(23,9,60,0,y))]
                const occupied=M.union(guards)
                return reflect(dome(sign>0?occupied:taper(occupied)))
            })
            return sign>0&&ports.length?painted.subtract(reflect(M.union(ports))):painted
        }
        add(name+' brow',finish(top,tc,1),'shell',upper)
        add(name+' jaw',finish(bottom,bc,-1),'shell',lower)
    }
    // The nose gauge follows the selected projection on a continuous ramp.
    // Every layer grows from the preceding one, with no horizontal nose shelf.
    const tipY=p.nose===1?-28:-19
    const tipZ=p.nose===1?32:p.nose===2?17:23
    const ridge=M.hull([box(19,2,2.2,0,17,-3.6),
        box(p.nose===2?12:6,2,2.6,0,tipY,tipZ-1.9)])
    add('Fitting skeleton',M.union([...frames,ridge]),'skeleton')
    // Two T-ended tails, perforated on 14 mm centres for the shorter snap.
    const holes=Array.from({length:8},(_,i)=>box(slot,6.6,5,115+i*14))
    const tail=box(224,15,1.2,112).add(box(8,25,1.2,4)).subtract(M.union(holes))
    add('Band tail',tail,'band')
    // Thread each rear tail through both elongated slots at a crown root.
    // This lets the overhead strap slide fore/aft before tensioning the lock.
    const root=M.hull([box(23,30,1.2,13),box(6,18,1.2,32)])
    const crownTail=box(212,18,1.2,118).add(root)
        .subtract(M.union([...holes,...[-7,7].map(y=>box(17,3.2,6,13,y))]))
    add('Crown strap',crownTail,'band')
    add('Band lock',clip(2.7),'clip')
    add('Fit sample',box(34,16,4.8,0,0,-2.4).subtract(M.union([-7,7].map(x=>box(slot,6.6,12,x))))
        .add(rail.translate([50,0,0])).add(box(68,68,4.8,50,0,-2.4)),'sample')
    const panels=parts.filter(b=>b.kind==='shell')
    const width=Math.round(2*Math.max(...panels.map(b=>b.solid.boundingBox().max[0])))
    const bars=parts.filter(b=>b.id.endsWith('brow slide'))
    return {parts,length,width,sites,paths,bars,combine:solids=>M.union(solids)}
}





