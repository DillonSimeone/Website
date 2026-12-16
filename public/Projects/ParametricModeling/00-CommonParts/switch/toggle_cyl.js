// Reusable Cylindrical Toggle Switch Geometry Model & Cutout (18.5mm diameter x 25mm depth)
import { makeBox, makeCylinder } from '../helpers.js';

export function generateCylindricalToggleGeometry(M, diameter = 18.5, depth = 25.0) {
    if (!M) return null;

    const r = diameter / 2;
    const body = makeCylinder(M, r, depth, 36, true).translate([0, 0, depth / 2]);
    const bezel = makeCylinder(M, r + 1.0, 2.0, 36, true).translate([0, 0, depth - 1.0]);
    const bat = makeCylinder(M, 1.8, 8.0, 20, true)
        .rotate([15, 0, 0])
        .translate([0, 0, depth + 3.5]);
    const pin1 = makeBox(M, 4.0, 0.8, 6.0, true).translate([-4.0, 0, -3.0]);
    const pin2 = makeBox(M, 4.0, 0.8, 6.0, true).translate([4.0, 0, -3.0]);

    const sw = body.add(bezel).add(bat).add(pin1).add(pin2);
    body.delete();
    bezel.delete();
    bat.delete();
    pin1.delete();
    pin2.delete();

    return sw;
}

export function generateCylindricalToggleCutout(M, diameter = 18.8, height = 30.0) {
    if (!M) return null;
    return makeCylinder(M, diameter / 2, height, 36, true);
}
