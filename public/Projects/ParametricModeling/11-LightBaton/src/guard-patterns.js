/** One cylinder carries two locking collars and a stack of identical loose rings.
 * Each shoulder stops short of the next socket. The lip overlaps inside it.
 */
export function guardLayout(p, length) {
    const collar = Math.min(12, (length - 13) / 2);
    const lip = 1.6;
    const span = length - 2 * collar;
    const count = Math.max(1, Math.ceil(span / (p.guardMax - lip)));
    const gap = .6 / (count+1); // limit total end play even on long cylinders
    const pitch = span / count;
    const parts = [{kind:'lower', z:0, height:collar-gap, lip}];
    for (let i=0; i<count; i++) {
        parts.push({kind:'middle', z:collar+i*pitch, height:pitch-gap, lip});
    }
    parts.push({kind:'upper', z:length-collar, height:collar, lip:0});
    return parts;
}

// All radii are measured from the common sliding bore. The female end goes
// on the bed. Its inner cone closes gradually, without a horizontal ceiling.
export function patternedGuard(M, p, radius, part) {
    const {kind, height:h, lip} = part;
    const bore = (radius + p.guardGap) / Math.cos(Math.PI/96);
    const socket = 1.2 + p.jointGap;
    const rim = socket + 1.2;
    const profile = [];
    if (kind === 'lower') {
        profile.push([0,0],[1.2,0],[1.2,h-3],[rim,h-.3]);
    } else {
        profile.push([socket,0],[rim,0],[rim,2]);
        if (kind === 'upper') {
            profile.push([1.2,5],[1.2,h],[0,h]);
        } else {
            profile.push([p.ridgeHeight+p.ridgeRamp,5.6],
                         [p.ridgeHeight,h-3.9],[rim,h-.3]);
        }
    }
    if (lip) profile.push([rim,h],[1.2,h],[1.2,h+lip],[0,h+lip]);
    if (kind !== 'lower') profile.push([0,4.9],[socket,2]);
    const shell = M.revolve([profile.map(([r,z])=>[bore+r,z])],96);
    if (kind !== 'middle') return shell;
    return cutWindows(M, shell, p, bore, 5.7, h-4);
}

// Counterclockwise window boundaries. Upper edges run leftward. Every roof
// climbs to a point without a flat bridge or a hanging central island.
function windowProfile(style) {
    const shapes = {
        hex: [[0,-1],[1,-.5],[1,.05],[0,1],[-1,.05],[-1,-.5]],
        grid: [[-1,-1],[1,-1],[1,.22],[0,1],[-1,.22]],
        net: [[0,-1],[1,0],[0,1],[-1,0]],
        stars: [[0,-.48],[.64,-1],[.43,-.23],[1,.04],[.35,.51],[0,1],
                [-.35,.51],[-1,.04],[-.43,-.23],[-.64,-1]],
        chevron: [[-1,-1],[0,-.12],[1,-1],[1,-.08],[0,1],[-1,-.08]],
        shield: [[0,-1],[.8,-.55],[1,.18],[0,1],[-1,.18],[-.8,-.55]],
        cross: [[-.34,-1],[.34,-1],[.34,-.4],[1,-.4],[1,-.2],
                [.34,.32],[.34,.66],[0,1],[-.34,.66],[-.34,.32],[-1,-.2],[-1,-.4],[-.34,-.4]],
        triangle: [[-1,-1],[1,-1],[0,1]],
        droplet: Array.from({length:13}, (_,i) => {
            const a = Math.PI*(1+i/12);
            return [Math.cos(a),-.32+.68*Math.sin(a)];
        }).concat([[0,1]]),
        spiral: [[-1,-1],[.08,-1],[1,.47],[.52,1],[-.1,.46]]
    };
    return shapes[style];
}

function cutWindows(M, shell, p, bore, low, high) {
    const span = high-low;
    const rows = Math.max(1, Math.min(p.guardRows, Math.floor(span/6.5)));
    const pitch = 360/p.guardColumns;
    const step = (span+p.ridgeWidth)/rows;
    const h = (step-p.ridgeWidth)/2;
    const shape = windowProfile(p.guardPattern);
    // Conservative circumferential projection at the widest cut. Limit width
    // independently of the row spacing so squat cells still have steep roofs.
    let w = bore * Math.sin(Math.PI/p.guardColumns) - p.ridgeWidth/2;
    for (let i=0; i<shape.length; i++) {
        const [x,y] = shape[i], [u,v] = shape[(i+1)%shape.length];
        if (x > u) w = Math.min(w, h*Math.abs(y-v)/(x-u)/1.45);
    }
    const blank = M.extrude([shape.map(([x,y])=>[x*w,y*h])], bore+p.ridgeHeight+p.ridgeRamp+1);
    const tool = blank.rotate([90,0,0]);
    blank.delete();
    const cuts = [];
    for (let j=0; j<rows; j++) {
        const shift = p.guardPattern==='spiral' ? j*.6 :
            ['net','droplet','stars'].includes(p.guardPattern) ? (j%2)/2 : 0;
        for (let i=0; i<p.guardColumns; i++) {
            const rotated = tool.rotate([0,0,(i+shift)*pitch]);
            cuts.push(rotated.translate([0,0,low+h+j*step]));
            rotated.delete();
        }
    }
    const windows = M.union(cuts);
    const result = shell.subtract(windows);
    for (const part of [tool,shell,windows,...cuts]) part.delete();
    return result;
}
