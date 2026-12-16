// Paired 22.5 degree bayonets. Local depth runs inward from the socket lip.
// Consumes the input solid. Keep rotational pitch aligned with the 32-gon bore.
export function joint(M, solid, radius, lip, direction, socket) {
    const owned = [];
    const keep = obj => (owned.push(obj), obj);
    const r = radius - .25;
    function profile(depth, peak, half, flat) {
        const inner = r - .35;
        const slope = (peak - inner)*1.03;
        const z = lip + direction * depth;
        const frustum = (a,b,h,start) => keep(keep(M.cylinder(h,a,b,32,false)).translate([0,0,start]));
        const foot = frustum(inner,peak,slope+.01,z-flat-slope);
        const body = frustum(peak,peak,2*flat,z-flat);
        const head = frustum(peak,inner,slope+.01,z+flat-.01);
        const band = keep(M.hull([foot,body,head]));
        const core = frustum(inner,inner,2*(flat+slope+1),z-flat-slope-1);
        const shell = keep(band.subtract(core));
        if (!half) return shell;
        const box = keep(M.cube([80,80,60],false));
        const side = keep(box.translate([0,-80,z-30]));
        const wedge = keep(keep(box.translate([0,0,z-30])).rotate([0,0,-half]));
        return keep(shell.intersect(keep(wedge.intersect(keep(side.rotate([0,0,half]))))));
    }
    function apply(tool) {
        const next = socket ? solid.subtract(tool) : solid.add(tool);
        solid.delete();
        solid = next;
    }
    // Annular detent, nominal 0.10 mm radial interference during insertion.
    apply(profile(1.35,r+(socket ? .58 : .35),0,.12));
    const lug = profile(5,r+(socket ? 1.25 : .95),socket ? 18 : 5,.45);
    const entry = socket && profile(2.5,r+1.25,6.75,3.2);
    for (const angle of [45,225]) {
        apply(keep(lug.rotate([0,0,angle+(socket ? 11.25 : 0)])));
        if (socket) apply(keep(entry.rotate([0,0,angle+22.5])));
    }
    owned.forEach(o=>o.delete());
    return solid;
}


