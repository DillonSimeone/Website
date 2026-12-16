// Reusable Mini Push-Pull Solenoid (16mm L x 8mm H x 11mm D) Geometry Model
import { makeBox, makeCylinder } from '../helpers.js';

export function generateMiniSolenoidGeometry(M, length = 16.0, width = 11.0, height = 8.0) {
    if (!M) return null;

    const body = makeBox(M, width, length, height, true).translate([0, 0, height / 2]);
    const plunger = makeCylinder(M, 1.5, 8.0, 20, true)
        .rotate([90, 0, 0])
        .translate([0, length / 2 + 3.5, height / 2]);
    const tip = makeCylinder(M, 2.2, 2.0, 20, true)
        .rotate([90, 0, 0])
        .translate([0, length / 2 + 7.5, height / 2]);
    const leads = makeBox(M, 4.0, 3.0, 1.5, true)
        .translate([0, -length / 2 - 1.5, 1.0]);

    const res = body.add(plunger).add(tip).add(leads);
    body.delete();
    plunger.delete();
    tip.delete();
    leads.delete();

    return res;
}
