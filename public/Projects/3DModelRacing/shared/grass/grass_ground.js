import * as THREE from 'three';

// Camera-relative, independent of the player and of the ring radii.
export const GRASS_GROUND_BLEND = `
    float grassGroundBlend(vec3 toGround) {
        float overhead = smoothstep(10.0, 65.0, -toGround.y);
        float distant = smoothstep(100.0, 360.0, length(toGround));
        return 1.0 - (1.0 - overhead) * (1.0 - distant);
    }
`;

// Bake a tile of tapered strokes once. Mipmaps average subpixel blades at altitude.
function createTurfTile() {
    const canvas = document.createElement('canvas');
    const size = canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d');
    let seed = 413;
    const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
    ctx.fillStyle = '#777';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 11000; i++) {
        const x = random() * size, y = random() * size;
        const angle = random() * Math.PI * 2;
        const dx = Math.cos(angle), dy = Math.sin(angle);
        const len = 4 + random() * 13;
        const shade = 52 + Math.floor(random() * 155);
        ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
        // Copy strokes that cross tile boundaries.
        const ox = x < 18 ? size : x > size - 18 ? -size : 0;
        const oy = y < 18 ? size : y > size - 18 ? -size : 0;
        for (const a of ox ? [x, x + ox] : [x]) {
            for (const b of oy ? [y, y + oy] : [y]) {
                ctx.beginPath();
                ctx.moveTo(a - dy, b + dx);
                ctx.lineTo(a + dx * len, b + dy * len);
                ctx.lineTo(a + dy, b - dx);
                ctx.fill();
            }
        }
    }
    const tile = new THREE.CanvasTexture(canvas);
    tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
    return tile;
}

export function attachGrassGround(mesh, getField) {
    const mat = mesh.material;
    const tile = createTurfTile();
    const tint = new THREE.Color();
    const strength = { value: 0 };
    mat.addEventListener('dispose', () => tile.dispose());
    mesh.onBeforeRender = () => {
        const field = getField();
        strength.value = field && field.viewMode !== 'SINGLE' ? 1 : 0;
        if (field) tint.fromArray(field.config.colors.colMid).multiply(field.lightTint);
    };
    const compile = mat.onBeforeCompile;
    mat.onBeforeCompile = function(shader, renderer) {
        compile.call(this, shader, renderer);
        shader.uniforms.uTurfTile = { value: tile };
        shader.uniforms.uTurfTint = { value: tint };
        shader.uniforms.uTurfStrength = strength;
        shader.vertexShader = 'varying vec3 vTurfWorld;\n' + shader.vertexShader.replace(
            '#include <project_vertex>',
            `vTurfWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
             #include <project_vertex>`
        );
        // Match the blade shader's output-space palette before scene fog.
        shader.fragmentShader = GRASS_GROUND_BLEND + `
            varying vec3 vTurfWorld;
            uniform sampler2D uTurfTile;
            uniform vec3 uTurfTint;
            uniform float uTurfStrength;
        ` + shader.fragmentShader.replace('#include <colorspace_fragment>', `
            #include <colorspace_fragment>
            vec2 turfXZ = vTurfWorld.xz;
            float fine = texture2D(uTurfTile, turfXZ / 16.0).r;
            vec2 rotated = mat2(0.8, 0.6, -0.6, 0.8) * turfXZ;
            float coarse = texture2D(uTurfTile, rotated / 47.0).r;
            float meadow = sin(rotated.x * 0.13) * cos(turfXZ.y * 0.093);
            float detail = 1.0 + (fine - 0.5) * 0.64 + (coarse - 0.5) * 0.32 + meadow * 0.075;
            float blend = grassGroundBlend(vTurfWorld - cameraPosition);
            vec3 turf = mix(gl_FragColor.rgb, uTurfTint, 0.78) * detail;
            gl_FragColor.rgb = mix(gl_FragColor.rgb, turf, uTurfStrength * mix(0.38, 1.0, blend));
        `);
    };
}
