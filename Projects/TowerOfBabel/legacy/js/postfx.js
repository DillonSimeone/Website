/**
 * postfx.js — Unified Visual Presets Pipeline
 *
 * 4 live switchable presets:
 * 0: Tilt-Shift Pixel   (default diorama miniature DoF + crisp pixel scaling + warm grade)
 * 1: Crisp Pixelized    (retro Bayer-dithered pixel art)
 * 2: Library ASCII      (adapted from public/Projects/Library/ascii.js glyph-atlas shader)
 * 3: Painterly Tilt-Shift (full-res miniature diorama with soft vertical focus blur)
 */
import * as THREE from 'three';

const GLYPHS = ' .:-=+*#%@';

export const VISUAL_PRESETS = [
    { id: 'tilt_pixel', name: 'Tilt-Shift Pixel', scale: 0.42, mode: 0, nearest: true },
    { id: 'pixel',      name: 'Crisp Pixelized',  scale: 0.34, mode: 1, nearest: true },
    { id: 'ascii',      name: 'Library ASCII',    scale: 0.28, mode: 2, nearest: false },
    { id: 'tilt_shift', name: 'Painterly Tilt',   scale: 0.92, mode: 3, nearest: false },
];

function createGlyphAtlas() {
    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = size * GLYPHS.length;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 28px "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    [...GLYPHS].forEach((ch, i) => ctx.fillText(ch, i * size + size / 2, size / 2 + 1));

    const tex = new THREE.CanvasTexture(canvas);
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
}

export class PostFxPipeline {
    constructor(renderer) {
        this.renderer = renderer;
        this.presetIndex = 0;
        this.qualityScale = 1.0;
        this.width = window.innerWidth;
        this.height = window.innerHeight;

        this.target = new THREE.WebGLRenderTarget(1, 1, {
            minFilter: THREE.NearestFilter,
            magFilter: THREE.NearestFilter,
            depthBuffer: true,
        });

        this.glyphs = createGlyphAtlas();

        this.material = new THREE.ShaderMaterial({
            uniforms: {
                tScene: { value: this.target.texture },
                tGlyphs: { value: this.glyphs },
                uRes: { value: new THREE.Vector2(1, 1) },
                uTexel: { value: new THREE.Vector2(1, 1) },
                uMode: { value: 0 },
                uCell: { value: 8.0 },
                uGlyphs: { value: GLYPHS.length },
            },
            depthTest: false,
            depthWrite: false,
            vertexShader: /* glsl */ `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = vec4(position.xy, 0.0, 1.0);
                }
            `,
            fragmentShader: /* glsl */ `
                uniform sampler2D tScene;
                uniform sampler2D tGlyphs;
                uniform vec2 uRes;
                uniform vec2 uTexel;
                uniform int uMode;
                uniform float uCell;
                uniform float uGlyphs;
                varying vec2 vUv;

                float bayer4(vec2 p) {
                    vec2 f = mod(floor(p), 4.0);
                    int idx = int(f.y) * 4 + int(f.x);
                    if (idx == 0) return 0.0/16.0;
                    if (idx == 1) return 8.0/16.0;
                    if (idx == 2) return 2.0/16.0;
                    if (idx == 3) return 10.0/16.0;
                    if (idx == 4) return 12.0/16.0;
                    if (idx == 5) return 4.0/16.0;
                    if (idx == 6) return 14.0/16.0;
                    if (idx == 7) return 6.0/16.0;
                    if (idx == 8) return 3.0/16.0;
                    if (idx == 9) return 11.0/16.0;
                    if (idx == 10) return 1.0/16.0;
                    if (idx == 11) return 9.0/16.0;
                    if (idx == 12) return 15.0/16.0;
                    if (idx == 13) return 7.0/16.0;
                    if (idx == 14) return 13.0/16.0;
                    return 5.0/16.0;
                }

                vec3 tiltBlur(vec2 uv, float amount) {
                    vec2 off = uTexel * (1.2 + amount * 3.8);
                    vec3 c = texture2D(tScene, uv).rgb * 0.30;
                    c += texture2D(tScene, uv + vec2(off.x, 0.0)).rgb * 0.14;
                    c += texture2D(tScene, uv - vec2(off.x, 0.0)).rgb * 0.14;
                    c += texture2D(tScene, uv + vec2(0.0, off.y)).rgb * 0.14;
                    c += texture2D(tScene, uv - vec2(0.0, off.y)).rgb * 0.14;
                    c += texture2D(tScene, uv + off).rgb * 0.035;
                    c += texture2D(tScene, uv - off).rgb * 0.035;
                    c += texture2D(tScene, uv + vec2(off.x, -off.y)).rgb * 0.035;
                    c += texture2D(tScene, uv + vec2(-off.x, off.y)).rgb * 0.035;
                    return c;
                }

                void main() {
                    if (uMode == 2) {
                        // Library ASCII mode (adapted from public/Projects/Library/ascii.js)
                        vec2 frag = gl_FragCoord.xy;
                        vec2 cellId = floor(frag / uCell);
                        vec3 col = texture2D(tScene, (cellId + 0.5) * uCell / uRes).rgb;
                        float lum = dot(col, vec3(0.299, 0.587, 0.114));
                        float level = clamp(pow(lum * 2.1, 0.85), 0.0, 0.999);
                        float g = floor(level * uGlyphs);
                        vec2 inCell = fract(frag / uCell);
                        float mask = texture2D(tGlyphs, vec2((g + inCell.x) / uGlyphs, inCell.y)).r;
                        vec3 tint = col / max(max(col.r, max(col.g, col.b)), 0.001);
                        vec3 ink = tint * (0.32 + level * 1.15);
                        gl_FragColor = vec4(ink * mask + col * 0.22, 1.0);
                        return;
                    }

                    vec3 col = texture2D(tScene, vUv).rgb;

                    if (uMode == 0) {
                        // Tilt-Shift Pixel: crisp diorama pixels + gentle miniature focus band
                        float band = smoothstep(0.16, 0.46, abs(vUv.y - 0.5));
                        if (band > 0.01) {
                            col = mix(col, tiltBlur(vUv, band * 0.9), band * 0.85);
                        }
                        // Warm archival diorama grade + subtle vignette
                        float vig = 1.0 - dot((vUv - 0.5) * 1.2, (vUv - 0.5) * 1.2) * 0.35;
                        col = pow(max(col, vec3(0.0)), vec3(0.96)) * vec3(1.04, 1.01, 0.95) * vig;
                    } else if (uMode == 1) {
                        // Crisp Pixelized with subtle 4x4 Bayer dithering
                        float d = (bayer4(gl_FragCoord.xy * 0.5) - 0.5) * 0.045;
                        col = floor((col + d) * 18.0 + 0.5) / 18.0;
                    } else {
                        // Painterly Tilt-Shift: smooth miniature depth blur + warm saturation
                        float band = smoothstep(0.12, 0.45, abs(vUv.y - 0.5));
                        col = mix(col, tiltBlur(vUv, band * 1.5), band);
                        float lum = dot(col, vec3(0.299, 0.587, 0.114));
                        col = mix(vec3(lum), col, 1.18);
                        float vig = 1.0 - dot((vUv - 0.5) * 1.15, (vUv - 0.5) * 1.15) * 0.32;
                        col *= vig;
                    }

                    gl_FragColor = vec4(col, 1.0);
                }
            `,
        });

        const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
        quad.frustumCulled = false;
        this.quadScene = new THREE.Scene();
        this.quadScene.add(quad);
        this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

        this.applyPreset(0);
    }

    getPreset() {
        return VISUAL_PRESETS[this.presetIndex];
    }

    cyclePreset() {
        this.applyPreset((this.presetIndex + 1) % VISUAL_PRESETS.length);
        return this.getPreset();
    }

    applyPreset(idx) {
        this.presetIndex = idx % VISUAL_PRESETS.length;
        const p = this.getPreset();
        const filter = p.nearest ? THREE.NearestFilter : THREE.LinearFilter;
        this.target.texture.minFilter = filter;
        this.target.texture.magFilter = filter;
        this.target.texture.needsUpdate = true;
        this.material.uniforms.uMode.value = p.mode;
        this.resize(this.width, this.height);
    }

    setQualityScale(scale) {
        this.qualityScale = THREE.MathUtils.clamp(scale, 0.65, 1.0);
        this.resize(this.width, this.height);
    }

    resize(width, height) {
        this.width = Math.max(1, width);
        this.height = Math.max(1, height);
        const p = this.getPreset();
        const effScale = p.scale * this.qualityScale;
        const tw = Math.max(64, Math.round(this.width * effScale));
        const th = Math.max(64, Math.round(this.height * effScale));
        this.target.setSize(tw, th);
        this.material.uniforms.uRes.value.set(this.width, this.height);
        this.material.uniforms.uTexel.value.set(1 / tw, 1 / th);
    }

    render(scene, camera) {
        this.renderer.setRenderTarget(this.target);
        this.renderer.render(scene, camera);
        this.renderer.setRenderTarget(null);
        this.renderer.render(this.quadScene, this.quadCamera);
    }
}
