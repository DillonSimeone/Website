// Reusable SF5015SL 50x50x15mm Centrifugal Blower Fan Geometry Model
import { makeBox, makeCylinder } from '../helpers.js';

export function generateBlower5015Geometry(M, size = 50.0, thick = 15.0) {
    if (!M) return null;

    const bodyR = size / 2 - 1.0;
    const volute = makeCylinder(M, bodyR, thick, 48, true).translate([0, 0, thick / 2]);
    const ductW = 20.0;
    const duct = makeBox(M, ductW, size / 2, thick, true)
        .translate([size / 2 - ductW / 2 - 1.0, size / 4, thick / 2]);
    let shell = volute.add(duct);
    volute.delete();
    duct.delete();

    // Top circular intake recess
    const intake = makeCylinder(M, 15.5, 4.0, 36, true).translate([0, 0, thick - 1.5]);
    const exhaust = makeBox(M, ductW - 3.0, 12.0, thick - 3.0, true)
        .translate([size / 2 - ductW / 2 - 1.0, size / 2 - 4.0, thick / 2]);
    let carved = shell.subtract(intake).subtract(exhaust);
    shell.delete();
    intake.delete();
    exhaust.delete();

    // Center impeller hub inside intake
    const hub = makeCylinder(M, 8.5, thick - 2.0, 24, true).translate([0, 0, (thick - 2.0) / 2]);
    const res = carved.add(hub);
    carved.delete();
    hub.delete();

    return res;
}
