export const eyes=[
    [[13,21],[17,32],[57,40],[66,39],[56,21],[34,13],[19,14]],
    [[13,12],[15,40],[66,25]],
    [[13,26],[23,39],[53,39],[65,26],[53,13],[23,13]],
    [[14,17],[14,34],[65,37],[61,17]]
]

// Base patterns occupy predefined pads. Freehand relief is applied after assembly cuts.
export function decorate(M,p,name,cx,cy,radius,accent){
    const tiles=[],sites=[]
    function tile(x,y,r,scale,key,zone){
        const id=name+key
        sites.push({id,x,y,zone})
        const type=p.ink?.[id]??p.pattern
        if(!type) return
        const h=scale*p.relief
        const cone=(n,end)=>M.cylinder(h+.35,r,end,n).translate([x,y,-.35])
        let t
        if(type===1) t=cone(6,r)
        if(type===2) t=cone(5,.95)
        if(type===3) t=M.hull([M.cylinder(.5,r,r,8).translate([x,y,-.3]),
            M.cylinder(.6,r*.68,r*.68,8).translate([x,y-1,h*.5])])
        if(type===4) t=cone(4,.8)
        if(type===5) t=cone(12,r*.68).scale([1,1,.45])
        if(type===6) t=M.cube([r*1.6,1.8,h+.3],true).rotate([0,0,35]).translate([x,y,h/2-.3])
        tiles.push({t,zone})
    }
    for(let row=0;row<3;row++) for(let col=0;col<9;col++){
        const x=19+col*6.2+(row%2)*3.1
        if((row===2 && x>60)||(accent && x>20)) continue
        tile(x,81+row*5.4,3.4,.36+.58*Math.abs(Math.sin(col*.72+row)),'b'+row+col,1)
    }
    for(let i=-2;i<=2;i++) for(let j=-2;j<=2;j++){
        const u=i*5+(j%2)*2.5,v=j*4.5
        if(Math.hypot(u,v)<radius-9.6) tile(cx+u,cy+v,2.6,1-Math.hypot(u,v)/20,'c'+i+','+j,-1)
    }
    for(let i=0;i<4;i++) tile(17,-76-i*5,2.9,.6+i*.08,'j'+i,-1)
    const solids=zone=>tiles.filter(t=>t.zone===zone).map(t=>t.t)
    return {sites,crown:solids(1),textures:solids(-1)}
}

// Preview routes follow the same bend axes as the printed panels.
export function world(side,x,y,z){
    if(y<-73){
        const a=24*Math.PI/180
        ;[y,z]=[-73+(y+73)*Math.cos(a)-z*Math.sin(a),(y+73)*Math.sin(a)+z*Math.cos(a)]
    }
    if(x>13){
        const a=27*Math.PI/180
        ;[x,z]=[13+(x-13)*Math.cos(a)+z*Math.sin(a),z*Math.cos(a)-(x-13)*Math.sin(a)]
    }
    return [side*x,y,z]
}

