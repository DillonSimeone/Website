// Minimal Glue-Core architecture for 21-HypercubeFrame
// Centers-only cross-arch core with a perimeter base ring compatible with
// the Screw Cube slide-on diffuser cover and flat ESP32 base stand.
// Prints flat on bed with 45-degree self-supporting arches (zero supports).

export function buildGlueCore(M, p) {
    const cubeSize = p.pcbSize;
    const half = cubeSize / 2;
    const armW = Math.min(cubeSize - 8.0, Math.max(4.0, p.glueArmWidth));
    const wall = Math.min(half - 4.0, Math.max(1.2, p.glueWall));
    const baseH = Math.max(1.2, p.glueBaseHeight);
    const baseW = Math.min(half - 4.0, Math.max(2.0, p.glueBaseWidth));

    // 1. Flat perimeter base ring (sits on bed at z = 0..baseH)
    // Outer envelope matches Screw Cube (pcbSize x pcbSize) so it seats
    // cleanly inside buildEsp32BaseStand's cube groove and clears the diffuser.
    const innerBaseHalf = half - baseW;
    const baseOuter = M.cube([cubeSize, cubeSize, baseH], true)
        .translate([0, 0, baseH / 2]);
    const baseInner = M.cube([innerBaseHalf * 2, innerBaseHalf * 2, baseH + 2.0], true)
        .translate([0, 0, baseH / 2]);
    let core = baseOuter.subtract(baseInner);
    baseOuter.delete();
    baseInner.delete();

    // 2. Two intersecting 45-degree self-supporting center arches (+X/-X and +Y/-Y)
    // Outer faces sit at +/-half and top face sits at z = cubeSize so all 6 PCBs
    // glue straight onto the exact same envelope as Screw Cube.
    const innerHalf = half - wall;
    const apexZ = cubeSize - wall;
    // 45-degree roof lines meet the vertical inner walls at z = apexZ - innerHalf.
    // Clamp to at least baseH so extreme slider combinations stay valid.
    const archSpringZ = Math.max(baseH, apexZ - innerHalf);

    // 2D cross-section cutout polygon (CCW) for the 45-degree arch opening
    const cutoutPoly = [
        [-innerHalf, -0.5],
        [innerHalf, -0.5],
        [innerHalf, archSpringZ],
        [0, apexZ],
        [-innerHalf, archSpringZ]
    ];

    // Build arch X (spans along X, width armW along Y)
    const outerX = M.cube([cubeSize, armW, cubeSize], true)
        .translate([0, 0, half]);
    // Extrude along +Z then rotate +90 around X so polygon (x, y) maps to world (x, z)
    const cutX = M.extrude(cutoutPoly, armW + 2.0)
        .translate([0, 0, -(armW + 2.0) / 2])
        .rotate([90, 0, 0]);
    const archX = outerX.subtract(cutX);
    outerX.delete();
    cutX.delete();

    // Arch Y is Arch X rotated 90 degrees around Z
    const archY = archX.rotate([0, 0, 90]);

    core = core.add(archX).add(archY);
    archX.delete();
    archY.delete();

    // 3. Small chamfer on the outer base corners (4mm) to keep corner
    // solder pads open while maintaining full bearing contact on the ESP32 bay rim.
    const cornerChamfer = 4.0;
    const champCut = M.cube([cornerChamfer * 2, cornerChamfer * 2, baseH + 2.0], true)
        .rotate([0, 0, 45]);
    for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
            core = core.subtract(champCut.translate([sx * half, sy * half, baseH / 2]));
        }
    }
    champCut.delete();

    return core;
}

export function buildGluePrintPlate(M, p, buildEsp32BaseStandFn) {
    const core = buildGlueCore(M, p).translate([-44, 0, 0]);
    const stand = buildEsp32BaseStandFn(M, p).translate([48, 0, 0]);
    const plate = core.add(stand);
    core.delete();
    stand.delete();
    return plate;
}
