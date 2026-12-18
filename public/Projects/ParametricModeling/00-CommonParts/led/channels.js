// ProtoTray diamond cutters. The bore is centred on X and runs along Y.
export function groovePair(M, width, length, z, diagonal = 1.8) {
    return [-1, 1].map(sign => M.cube([diagonal, length, diagonal], true)
        .rotate([0, 45, 0]).translate([sign * width / 2, 0, z]))
}

export function polygonEdges(sides, radius, phase = sides === 4 ? Math.PI / 4 : Math.PI / 2) {
    const points = Array.from({length:sides}, (_, i) => {
        const a = phase + i * 2 * Math.PI / sides
        return [radius * Math.cos(a), radius * Math.sin(a)]
    })
    return points.map(([x,y], i) => {
        const [u,v] = points[(i+1)%sides]
        return {x:(x+u)/2, y:(y+v)/2, angle:Math.atan2(v-y,u-x)*180/Math.PI,
            length:Math.hypot(u-x,v-y)}
    })
}

// Open ends leave room for corner jumpers. Chamfer the slide to match the upper V.
export function slideRail(M, length, bore = 8.6, gap = .3) {
    const box = (w,l,h,z) => M.cube([w,l,h],true).translate([0,0,z])
    const rail = box(bore+4.8,length,8.2,3.9)
        .subtract(box(bore,length+2,10,5))
        .subtract(M.union([...groovePair(M,bore,length+2,1.5,2),
                           ...groovePair(M,bore,length+2,6.5)]))
    const half = bore/2-gap
    const slide = M.hull([box(2*half,length-.6,1.6,0),
                          box(2*half+1.8,length-.6,.2,0)])
    return {rail,slide}
}

// Continuous raceway with a shoulder for a front-loaded translucent cover.
// Offsets are measured normal to each side, including at the mitres.
export function ringChannel(M,n,apothem,gap){
    const half=Math.PI/n
    function prism(offset,h,z){
        const r=(apothem+offset)/Math.cos(half)
        return M.cylinder(h,r,r,n).rotate([0,0,90-180/n]).translate([0,0,z])
    }
    const ring=(outer,inner,h,z)=>prism(outer,h,z).subtract(prism(inner,h+2,z-1))
    const rail=ring(6.8,-6.8,8.2,-.2)
        .subtract(ring(4.3,-4.3,10,0)).subtract(ring(5.5,-5.5,3,6.4))
    const lid=ring(5.5-gap,-5.5+gap,1.6,0)
    return {rail,lid,edges:polygonEdges(n,apothem/Math.cos(half),Math.PI/2-half)}
}
