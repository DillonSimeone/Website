// Sample the frontmost triangle at a brush position, including sloped nose facets.
function surfaceHeight(mesh,x,y){
    const v=mesh.vertProperties,t=mesh.triVerts
    let height=-Infinity
    for(let i=0;i<t.length;i+=3){
        const a=3*t[i],b=3*t[i+1],c=3*t[i+2]
        const dx=x-v[a],dy=y-v[a+1]
        const bx=v[b]-v[a],by=v[b+1]-v[a+1],cx=v[c]-v[a],cy=v[c+1]-v[a+1]
        const det=bx*cy-by*cx
        if(det<1e-6) continue
        const u=(dx*cy-dy*cx)/det,w=(bx*dy-by*dx)/det
        if(u<0||w<0||u+w>1) continue
        height=Math.max(height,v[a+2]*(1-u-w)+v[b+2]*u+v[c+2]*w)
    }
    return height
}

export function paintSurface(M,p,base,side,sign,keepouts){
    const cells=Object.entries(p.ink??{}).filter(([key,type])=>type&&key.startsWith('P'))
        .map(([key,type])=>[...key.slice(1).split(',').map(Number),type])
        .filter(([x,y])=>x*side>0&&y*sign>0)
    if(!cells.length) return base
    const mesh=base.getMesh(),tiles=[]
    for(const [x,y,type] of cells){
        const z=surfaceHeight(mesh,x,y)
        if(!Number.isFinite(z)||z < -54) continue
        const r=2.35,h=p.relief
        const cone=(n,end,height=h)=>M.cylinder(height+.7,r,end,n)
        let t
        if(type===1)t=cone(6,r,h*(.63+.37*Math.abs(Math.sin(x+y))))
        if(type===2)t=cone(6,.75)
        if(type===3)t=M.hull([M.cylinder(.8,r,r,10),M.cylinder(.7,1.6,1.6,10).translate([0,-1,h*.45])])
        if(type===4)t=cone(4,.6)
        if(type===5)t=cone(12,1.7,h*.45)
        if(type===6)t=M.cube([4,1.5,h+.7],true).rotate([0,0,35]).translate([0,0,(h+.7)/2])
        if(t)tiles.push(t.translate([x,y,z-.7]))
    }
    if(!tiles.length) return base
    const outline=base.project().extrude(140).translate([0,0,-75])
    const relief=M.union(tiles).intersect(outline).subtract(keepouts())
    // Discard isolated cut remnants at the edges of openings.
    return base.add(relief).decompose().reduce((a,b)=>a.volume()>b.volume()?a:b)
}
