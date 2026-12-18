// All dimensions in mm. The same coordinates drive the web map and the unmarked plate.
export function gaugeLayout() {
    const width = 248;
    const holes = [];
    let d = 15, y = 4;
    for (const count of [7,5,5,5,5,5]) {
        const largest = d + count - 1;
        for (let i=0; i<count; i++, d++) {
            holes.push({x:width*(i+.5)/count, y:y+largest/2, d});
        }
        y += largest + 4;
    }
    return {width, height:y, holes, clip:10};
}

export function workshop(M, p) {
    // Consume intermediate objects as we build each part.
    function move(shape, xyz) {
        const result = shape.translate(xyz);
        shape.delete();
        return result;
    }
    function combine(a,b,cut=false) {
        const result = cut ? a.subtract(b) : a.add(b);
        a.delete();
        b.delete();
        return result;
    }
    const box = (size, origin) => move(M.cube(size,false),origin);

    function gauge() {
        const {width:w,height:h,holes,clip:c} = gaugeLayout();
        let plate = M.extrude([[0,0],[w,0],[w,h],[c,h],[0,h-c]],3);
        for (const {x,y,d} of holes) {
            // Circumscribe the requested opening so the polygon flats are on size.
            const r = d/2/Math.cos(Math.PI/96);
            plate = combine(plate,move(M.cylinder(5,r,r,96,false),[x,h-y,-1]),true);
        }
        return plate;
    }

    function guide() {
        const r = p.rodOD/2, gap = p.guideGap;
        const outer = Math.hypot(r+p.ledHeight+gap,p.ledWidth/2+gap) + 2.4;
        const bore = (r+gap)/Math.cos(Math.PI/96);
        let collar = combine(M.cylinder(12,outer,outer,96,false),M.cylinder(12,bore,bore,96,false),true);
        const half = p.ledWidth/2 + gap;
        const lane = box([p.ledHeight+gap+1,2*half,14],[r-1,-half,-1]);
        for (const angle of [0,90,180,270]) collar = combine(collar,lane.rotate([0,0,angle]),true);
        lane.delete();
        const pair = collar.translate([outer*2+5,0,0]);
        return combine(collar,pair);
    }

    // Model each bay facing +Y, mirror the electronics to -Y at the end.
    function bay(battery) {
        return {half:battery?15:19, face:p.rodOD/2+(battery?28:23),
            length:battery?80:102, lock:battery?2:99, skirt:battery?14:9.5};
    }
    function orient(part,battery) {
        if (battery) return part;
        const result = part.mirror([0,1,0]);
        part.delete();
        return result;
    }
    function rails(battery, pocket) {
        const {half,face,length} = bay(battery);
        const g = pocket ? p.railGap : 0;
        const y = face-5;
        // Trapezoid with sloped flanks, printed lid face down.
        const x = half-1.2-g, edge = half+p.railGap+.4;
        const h = .65+g*1.5, flank = (edge-x)*1.05;
        const right = move(M.extrude([[x,y-h],[edge,y-h-flank],[edge,y+h+flank],[x,y+h]],
            length+2*g),[0,0,-g]);
        return combine(right,right.mirror([1,0,0]));
    }
    function lockHole(battery,pilot) {
        const {face,lock} = bay(battery);
        const r = (p.m3Diam+(pilot?-.5:.4))/2;
        const blank = M.cylinder(pilot?6:5,r,r,32,false);
        const horizontal = blank.rotate([90,0,0]);
        blank.delete();
        return move(horizontal,[0,face+(pilot?1:4),lock]);
    }
    function grooveGuard(guard) {
        for (const b of [true,false]) {
            guard = combine(guard,orient(rails(b,true),b),true);
            guard = combine(guard,orient(lockHole(b,true),b),true);
        }
        return guard;
    }
    function lid(battery) {
        const {half,face,length,skirt} = bay(battery);
        const inner = half+p.railGap, outer = inner+1.8;
        const blank = box([2*outer,skirt+p.railGap+2.4,length],[-outer,face-skirt,0]);
        const voidBox = box([2*inner,skirt+p.railGap+1,length+2],[-inner,face-skirt-1,-1]);
        const shell = combine(combine(blank,voidBox,true),rails(battery,false));
        return orient(combine(shell,lockHole(battery,false),true),battery);
    }
    function flatLid(battery) {
        const part = lid(battery);
        const flat = part.rotate([battery?-90:90,0,0]);
        part.delete();
        return move(flat,[battery?-24:24,battery?-40:51,-flat.boundingBox().min[2]]);
    }
    function covers() {
        return combine(flatLid(true),flatLid(false));
    }
    function railSample() {
        // Slice one real side of each lid and its matching guard wall.
        let plate;
        for (const b of [true,false]) {
            const {half,face} = bay(b);
            const wall = box([3.6,8,16],[half-3.6,face-8,0]);
            const slot = move(rails(b,true),[0,0,-20]);
            const piece = move(combine(wall,slot,true),[b?0:22,0,0]);
            const flat = flatLid(b);
            const crop = box([8,16,20],[half+(b?-24:24)-4,-8,0]);
            const tab = flat.intersect(crop);
            flat.delete();
            crop.delete();
            const pair = combine(piece,move(tab,[b?34:8,face-4,0]));
            plate = plate ? combine(plate,pair) : pair;
        }
        return plate;
    }
    return {guide,gauge,grooveGuard,lid,covers,railSample,bay};
}

// A closed radial mesh keeps the relief on the outside of the part. End loops
// step inward by 0.02 mm in print order so float32 rounding at the adjoining
// 32-sided flats cannot leave sliver triangles or unsupported ledges.
export function gripBand(M, style, radius, height, rise=0) {
    const ring = rise > 0;
    const count = 128;
    const rows = ring ? 12 : Math.max(8, Math.round(height/8)*8);
    const vertices = [], triangles = [];
    const wave = t => Math.abs(t-Math.round(t))*2;
    for (let j=0; j<=rows; j++) {
        const z = height*j/rows;
        const edge = Math.min(z,height-z);
        const t = ring ? j/rows : j/8;
        for (let i=0; i<count; i++) {
            const a = 2*Math.PI*i/count;
            const seam = j === 0 ? -.02 : j === rows ? .02 : 0;
            const base = (radius+seam)*Math.cos(Math.PI/32)/Math.cos((i%4-2)*Math.PI/64);
            const u = i*16/count;
            const diamond = Math.max(0, 1-Math.min(wave(u)+wave(t),wave(u+.5)+wave(t+.5)));
            const spiral = .5+.5*Math.cos(2*Math.PI*(u*.5-t*(ring ? .36 : .58)));
            const relief = style==='diamond' ? diamond : spiral;
            const r = ring
                ? base+Math.min(rise,edge*.76)*(.76+.24*relief)
                : base+.8*relief*Math.min(1,edge/2);
            vertices.push(r*Math.cos(a),r*Math.sin(a),z);
            if (j===rows) continue;
            const k = j*count+i, next = j*count+(i+1)%count;
            triangles.push(k,next,k+count, next,next+count,k+count);
        }
    }
    const top = rows*count;
    for (let i=1; i<count-1; i++) triangles.push(0,i+1,i, top,top+i,top+i+1);
    return new M({numProp:3,vertProperties:new Float32Array(vertices),triVerts:new Uint32Array(triangles)});
}

