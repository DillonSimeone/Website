import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Treat browser ESM .js files as ES modules and stub 'three' for headless Node verification
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === 'three' || specifier.startsWith('three/')) {
            return {
                url: 'data:text/javascript,export default {}; export class BufferGeometry{}; export class Float32BufferAttribute{}; export class Uint32BufferAttribute{}; export class OrbitControls{}; export const MathUtils={degToRad:d=>d*Math.PI/180};',
                shortCircuit: true
            };
        }
        return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
        if (url.startsWith('file://') && url.endsWith('.js')) {
            return { format: 'module', source: readFileSync(fileURLToPath(url), 'utf8'), shortCircuit: true };
        }
        return nextLoad(url, context);
    }
});

const { PARTS_CATALOG } = await import('./src/parts-catalog.js');
const { createBinFromPreset, state } = await import('./src/state.js');
const { placeNewBin } = await import('./src/packer.js');
const { buildTrayLidManifold } = await import('./src/lid.js');

const mockSolid = () => {
    const s = { translate: () => s, rotate: () => s, add: () => s, subtract: () => s, delete: () => {} };
    return s;
};
const mockM = { cube: mockSolid, cylinder: mockSolid };

const ids = new Set();
for (const p of PARTS_CATALOG) {
    if (!p.id || !p.name) throw new Error(`Invalid part entry: ${JSON.stringify(p)}`);
    if (ids.has(p.id)) throw new Error(`Duplicate part id: ${p.id}`);
    ids.add(p.id);
    if (p.buildGhost) p.buildGhost(mockM);
    const bin = createBinFromPreset(p.id);
    state.bins.push(bin);
    placeNewBin(bin);
}

buildTrayLidManifold(mockM);
console.log(`PASS: ${PARTS_CATALOG.length} parts validated (catalog, buildGhost, state, packer, lid).`);
