// Evaluate actual triangle areas, ignoring faces in contact with the build plate.
export function analyze(part){
    if(part.analysis) return part.analysis
    const solid=part.blank??part.solid
    // The illuminated bridge has forks and rails on opposite faces. Stand it
    // on a long side so neither the forks nor the channel span a large gap.
    const candidates=part.kind==='skeleton'?[[-90,0,0]]:part.kind==='kit'?[[0,0,0]]:part.id.endsWith('LED bridge')?[[90,0,0],[0,90,0],[180,0,0]]:
        part.kind==='shell'?[[0,0,0],[0,-27*part.group[0],0],
        [0,-90*part.group[0],0],[90*part.group[1],0,0]]:[part.kind==='clip'?[180,0,0]:[0,0,0]]
    for(const rotation of candidates){
        const body=solid.rotate(rotation)
        const {min,max}=body.boundingBox()
        const flat=body.translate(min.map((x,i)=>i===2?-x:-(x+max[i])/2))
        const mesh=flat.getMesh(),v=mesh.vertProperties,t=mesh.triVerts
        let down=0,total=0,bed=0
        const risky=[]
        for(let i=0;i<t.length;i+=3){
            const a=t[i]*3,b=t[i+1]*3,c=t[i+2]*3
            const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2]
            const u=v[c]-v[a],w=v[c+1]-v[a+1],q=v[c+2]-v[a+2]
            const nz=x*w-y*u
            const area=Math.hypot(y*q-z*w,z*u-x*q,nz)/2
            total+=area
            if(Math.max(v[a+2],v[b+2],v[c+2])<.02) bed+=area
            else if(nz<-Math.SQRT2*area){down+=area;risky.push(i)}
        }
        const score=down+Math.max(0,120-bed)*10
        if(!part.analysis||score<part.analysis.score)
            part.analysis={solid:flat,score,risky,percent:(100*down/total).toFixed(1),bed:Math.round(bed)}
    }
    return part.analysis
}

// Reuse the individual print orientations. Separate shells let the slicer
// split the STL and assign plates and materials without touching the mask.
export function everything(model){
    if(model.kit) return model.kit
    const pieces=[]
    const snap=model.parts.find(p=>p.id==='Bridge 25')
    for(const part of model.parts){
        if(!part.print||['skeleton','sample'].includes(part.kind)) continue
        const regular=part.kind==='clip'&&part.id!=='Band lock'&&!part.id.endsWith('LED bridge')
        const body=analyze(regular?snap:part).solid
        const {min,max}=body.boundingBox()
        const piece={body,min,w:max[0]-min[0],h:max[1]-min[1]}
        pieces.push(piece)
        if(part.kind==='band'||part.id==='Band lock') pieces.push(piece)
    }
    pieces.sort((a,b)=>b.h-a.h)
    let x=0,y=0,row=0
    const solids=pieces.map(({body,min,w,h})=>{
        if(x&&x+w>270){x=0;y+=row+5;row=0}
        const placed=body.translate([x-min[0],y-min[1],0])
        x+=w+5
        row=Math.max(row,h)
        return placed
    })
    // The 5 mm gaps keep every shell disconnected during the union.
    const solid=model.combine(solids)
    return model.kit={id:'Everything',kind:'kit',group:[0,0],solid,count:pieces.length}
}
