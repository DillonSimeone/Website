// Reusable Axial PC Cooling Fan Geometry Model (default 40x40x10mm)
import { makeBox, makeCylinder } from '../helpers.js';

export function generateAxialFanGeometry(M, size = 40.0, thick = 10.0, pitch = 32.0) {
    if (!M) return null;

    const frame = makeBox(M, size, size, thick, true).translate([0, 0, thick / 2]);
    const boreR = (size - 4.0) / 2;
    const bore = makeCylinder(M, boreR, thick + 2.0, 40, true).translate([0, 0, thick / 2]);
    let acc = frame.subtract(bore);
    frame.delete();
    bore.delete();

    const holeR = size <= 25 ? 1.2 : 1.7;
    const halfP = pitch / 2;
    for (const sx of [-halfP, halfP]) {
        for (const sy of [-halfP, halfP]) {
            const h = makeCylinder(M, holeR, thick + 2.0, 16, true).translate([sx, sy, thick / 2]);
            const next = acc.subtract(h);
            acc.delete();
            h.delete();
            acc = next;
        }
    }

    const hub = makeCylinder(M, Math.max(3.5, size * 0.18), thick * 0.8, 24, true)
        .translate([0, 0, thick * 0.45]);
    const res = acc.add(hub);
    acc.delete();
    hub.delete();

    return res;
}
