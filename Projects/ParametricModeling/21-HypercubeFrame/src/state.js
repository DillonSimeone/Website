// State and parameter management for 21-HypercubeFrame (v4.1 Quad-Mode)
// Modes: 'screws' (Monocoque M-Screw Cube) | 'glue' (Minimal Centers-Only Glue Core) | 'octa' (Octa-Node Internal Screw Hubs) | 'miter' (45-deg Miter-Rail & Tapered Cotter-Pin)
export const context = {
    wasm: null,
    Manifold: null,
    currentMesh: null,
    scene: null,
    camera: null,
    renderer: null,
    controls: null,
    activePreset: 'cube_only',
};

export const params = {
    // 0. Toggleable Architecture Mode: 'screws' | 'glue' | 'octa' | 'miter'
    mountMode: 'screws',

    // 1. WS2812B-64 (8x8 5050 LED Matrix) & Universal M-Screw Specs
    pcbSize: 65.0,            // Nominal PCB width (65.0mm)
    pcbThickness: 1.6,        // Bare FR4 PCB thickness (1.6mm; back is 100% flat)
    printClearance: 0.25,     // Fit clearance for stand cradle & PCB drop-in slot (mm)
    holeSpacingX: 48.75,      // Horizontal center-to-center M-screw hole spacing (mm)
    holeSpacingY: 49.75,      // Vertical center-to-center M-screw hole spacing (+1.0mm vs X)
    midHoleOffset: 24.375,    // Mid-side hole offset (±24.375mm, 0mm)

    // Universal M-Screw Slider (M1.0 to M3.0 -> auto-computes PETG pilot & clearance holes!)
    screwNominalDia: 1.6,     // Nominal M-screw size (e.g., 1.0, 1.4, 1.6, 2.0, 3.0)

    // 2. Monocoque Screw Cube Parameters ('screws' mode)
    wallThickness: 5.0,
    diamondHalfSpan: 17.5,
    bottomHoleDia: 32.0,
    m2HoleDepth: 6.5,

    // 3. Modular Cross-Ring Tile Parameters ('octa' & 'miter' modes)
    tileThickness: 5.2,       // Total thickness of each modular tile (mm)
    crossBeamWidth: 5.0,      // Width of center '+' support cross beams (mm)
    pinClearance: 0.15,       // Cotter-pin / hub hole tolerance adjustment (mm)

    // 4. Corner Wire Pass-Through & Tilted Hypercube Pedestal Stand
    enableCornerWireBore: true,
    wireHoleDia: 5.5,
    standBaseRadius: 42.0,
    standHeight: 28.0,

    // 5. Slide-On Diffuser Cover Parameters ('screws' mode)
    diffuserGap: 5.0,           // Distance from LED top face to inner diffuser skin (mm)
    diffuserWall: 0.6,          // Diffuser skin/fin thickness (0.6mm = 1 perimeter on 0.6mm nozzle / 2 layers at 0.3mm)
    diffuserFinClearance: 0.6,  // Gap between fin tip and LED top face (mm)
    diffuserFins: false,        // Toggle internal LED-line fins (side + top), OFF by default
    showDiffuser: false,        // Overlay diffuser cover on Screw Cube assembly views

    // 6. Flat ESP32 Base Stand Parameters ('screws' & 'glue' modes)
    espBayLen: 58.0,            // Center ESP32 cavity length (mm)
    espBayWidth: 32.0,          // Center ESP32 cavity width (mm)
    espBayDepth: 15.0,          // Center ESP32 cavity depth (mm)
    usbSlotWidth: 14.0,         // USB-C cable exit tunnel width (mm)
    usbSlotHeight: 8.0,         // USB-C cable exit tunnel height (mm)

    // 7. Minimal Glue Core Parameters ('glue' mode)
    glueArmWidth: 12.0,         // Width of vertical center ribs and top cross arms (mm)
    glueWall: 3.6,              // Rib and arch wall thickness (mm; 6 walls at 0.6mm nozzle)
    glueBaseHeight: 3.0,        // Height of flat perimeter base ring (mm)
    glueBaseWidth: 4.5,         // Width of bottom perimeter ring (mm)

    // 8. Viewport & Visualization Controls
    showGhostPcbs: true,
    explodedView: 0.0,
    wireframe: false,
};

// Helper: Convert nominal M-screw size (1.0 - 3.0mm) to PETG self-tapping pilot & clearance diameters
export function getScrewPilotDia(p) {
    return Math.max(0.85, +(p.screwNominalDia * 0.85).toFixed(2));
}

export function getScrewClearanceDia(p) {
    return +(p.screwNominalDia + 0.35).toFixed(2);
}

export function updateParam(key, val) {
    if (key in params) {
        if (typeof params[key] === 'boolean') {
            params[key] = Boolean(val);
        } else if (typeof params[key] === 'string') {
            params[key] = String(val);
        } else {
            params[key] = parseFloat(val);
        }
    }
}
