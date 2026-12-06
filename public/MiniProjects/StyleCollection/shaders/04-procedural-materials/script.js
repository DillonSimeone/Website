import { initShaderHud } from '../shared/shader-hud.js';
import { FULLSCREEN_VERT, createProgram, createFullscreenQuad, resizeCanvas } from '../shared/webgl-utils.js';

const PATTERN_NAMES = [
  'Smooth',
  'Brushed Anisotropic',
  'Twill Weave',
  'Voronoi Hammered',
  'Damascus Flow',
  'Wood Grain',
  'Micro-Prism',
  'Pebbled Leather',
  'Kintsugi Veins',
  'Liquid Ripple',
  'Faceted Crystal',
  'Wind-Swept Silk',
  'Bio-Flesh Subsurface',
  'Glacial Ice Cracks',
  'Molten Magma Crust',
  'Iridescent Scales',
];

const MATERIAL_PRESETS = [
  {
    id: '01 / ANISOTROPIC',
    chip: 'Ward BRDF',
    name: 'Brushed Aluminum',
    desc: 'Directional micro-grooves stretch specular highlights perpendicular to the brush grain.',
    params: {
      pattern: 1,
      albedoA: '#5f6878',
      albedoB: '#95a1b3',
      accent: '#dce8ff',
      metallic: 0.92,
      roughness: 0.36,
      clearcoat: 0.18,
      scale: 1.0,
      depth: 0.55,
      anisotropy: 0.88,
      iridescence: 0.08,
      sheen: 0.12,
      sparkles: 0.05,
    },
  },
  {
    id: '02 / THIN-FILM',
    chip: 'Interference',
    name: 'Oil-Slick Iridescence',
    desc: 'View-angle phase shift across procedural fBm film thickness creates shifting spectral bands.',
    params: {
      pattern: 0,
      albedoA: '#0b0e18',
      albedoB: '#18243a',
      accent: '#67e8f9',
      metallic: 0.72,
      roughness: 0.18,
      clearcoat: 0.88,
      scale: 1.15,
      depth: 0.52,
      anisotropy: 0.12,
      iridescence: 1.38,
      sheen: 0.25,
      sparkles: 0.04,
    },
  },
  {
    id: '03 / MICRO-FIBER',
    chip: 'Charlie Sheen',
    name: 'Royal Velvet Sheen',
    desc: 'Inverted grazing Fresnel lobe mimics upright textile fibers catching rim light along edges.',
    params: {
      pattern: 0,
      albedoA: '#240b3b',
      albedoB: '#5c2191',
      accent: '#e2a8ff',
      metallic: 0.0,
      roughness: 0.86,
      clearcoat: 0.0,
      scale: 1.4,
      depth: 0.42,
      anisotropy: 0.1,
      iridescence: 0.04,
      sheen: 1.38,
      sparkles: 0.06,
    },
  },
  {
    id: '04 / TWILL WEAVE',
    chip: '2x2 Normal Map',
    name: 'Woven Carbon Fiber',
    desc: 'Orthogonal warp and weft tow bundles flip anisotropic highlight axes per woven cell.',
    params: {
      pattern: 2,
      albedoA: '#101319',
      albedoB: '#2d3340',
      accent: '#b8c7e0',
      metallic: 0.48,
      roughness: 0.32,
      clearcoat: 0.58,
      scale: 1.05,
      depth: 0.85,
      anisotropy: 0.86,
      iridescence: 0.05,
      sheen: 0.15,
      sparkles: 0.08,
    },
  },
  {
    id: '05 / FORGED STEEL',
    chip: 'Domain Warp',
    name: 'Damascus Steel',
    desc: 'Layered high-carbon fold contours etched into contrasting dark and bright forged bands.',
    params: {
      pattern: 4,
      albedoA: '#222731',
      albedoB: '#a8b3c4',
      accent: '#e2ecff',
      metallic: 0.95,
      roughness: 0.28,
      clearcoat: 0.25,
      scale: 1.1,
      depth: 0.65,
      anisotropy: 0.36,
      iridescence: 0.1,
      sheen: 0.14,
      sparkles: 0.04,
    },
  },
  {
    id: '06 / HAND-FORGED',
    chip: 'Voronoi Dimples',
    name: 'Hammered Copper',
    desc: 'Concave cellular peen indentations catch warm metallic specular glints across every facet.',
    params: {
      pattern: 3,
      albedoA: '#8a3c1d',
      albedoB: '#e38552',
      accent: '#ffd0b0',
      metallic: 0.96,
      roughness: 0.25,
      clearcoat: 0.22,
      scale: 1.05,
      depth: 0.98,
      anisotropy: 0.15,
      iridescence: 0.08,
      sheen: 0.16,
      sparkles: 0.06,
    },
  },
  {
    id: '07 / OPTICAL GLASS',
    chip: 'Dichroic Coat',
    name: 'Frosted Dichroic Glass',
    desc: 'Micro-etched translucent dielectric slab splitting light into cool cyan and violet shifts.',
    params: {
      pattern: 0,
      albedoA: '#1d3150',
      albedoB: '#5b448f',
      accent: '#8cf2ff',
      metallic: 0.22,
      roughness: 0.42,
      clearcoat: 0.92,
      scale: 1.35,
      depth: 0.35,
      anisotropy: 0.08,
      iridescence: 1.18,
      sheen: 0.78,
      sparkles: 0.26,
    },
  },
  {
    id: '08 / NACRE SHELL',
    chip: 'Opalescent',
    name: 'Mother-of-Pearl',
    desc: 'Organic calcium-carbonate layers produce soft pastel iridescence under a satin clearcoat.',
    params: {
      pattern: 4,
      albedoA: '#cfd8e3',
      albedoB: '#f2e0eb',
      accent: '#b8f4ff',
      metallic: 0.32,
      roughness: 0.22,
      clearcoat: 0.88,
      scale: 0.75,
      depth: 0.38,
      anisotropy: 0.18,
      iridescence: 0.96,
      sheen: 0.62,
      sparkles: 0.12,
    },
  },
  {
    id: '09 / GOLD JOINERY',
    chip: 'Voronoi Cracks',
    name: 'Kintsugi Ceramic Glaze',
    desc: 'Glossy dark stoneware mended with raised molten gold veins along fracture seams.',
    params: {
      pattern: 8,
      albedoA: '#131722',
      albedoB: '#262d3f',
      accent: '#f5c249',
      metallic: 0.26,
      roughness: 0.22,
      clearcoat: 0.94,
      scale: 1.0,
      depth: 0.82,
      anisotropy: 0.12,
      iridescence: 0.06,
      sheen: 0.18,
      sparkles: 0.16,
    },
  },
  {
    id: '10 / DIFFRACTIVE',
    chip: 'Micro-Facet',
    name: 'Holographic Micro-Prism Foil',
    desc: 'Tilted micro-prism lattice scatters rainbow diffraction glints as the light angle sweeps.',
    params: {
      pattern: 6,
      albedoA: '#46546b',
      albedoB: '#9eb6d1',
      accent: '#a5f3fc',
      metallic: 0.9,
      roughness: 0.18,
      clearcoat: 0.75,
      scale: 1.25,
      depth: 0.9,
      anisotropy: 0.35,
      iridescence: 1.45,
      sheen: 0.3,
      sparkles: 0.88,
    },
  },
  {
    id: '11 / ORGANIC HIDE',
    chip: 'Cellular Grain',
    name: 'Pebbled Leather Grain',
    desc: 'Tightly packed rounded grain domes and matte recessed pores with soft grazing sheen.',
    params: {
      pattern: 7,
      albedoA: '#2a1810',
      albedoB: '#5c3624',
      accent: '#c48d68',
      metallic: 0.02,
      roughness: 0.66,
      clearcoat: 0.16,
      scale: 1.35,
      depth: 1.05,
      anisotropy: 0.08,
      iridescence: 0.0,
      sheen: 0.48,
      sparkles: 0.02,
    },
  },
  {
    id: '12 / OXIDE LAYER',
    chip: 'Anodized',
    name: 'Anodized Titanium',
    desc: 'Electrolytic oxide interference over finely brushed titanium shifts between cobalt and violet.',
    params: {
      pattern: 1,
      albedoA: '#2d3f73',
      albedoB: '#664a9e',
      accent: '#7ce8ff',
      metallic: 0.95,
      roughness: 0.28,
      clearcoat: 0.35,
      scale: 1.15,
      depth: 0.48,
      anisotropy: 0.74,
      iridescence: 0.68,
      sheen: 0.25,
      sparkles: 0.08,
    },
  },
  {
    id: '13 / HARDWOOD',
    chip: 'Clearcoat',
    name: 'Lacquered Walnut Wood',
    desc: 'Warped cathedral growth rings and fine wood pores sealed beneath a deep piano gloss coat.',
    params: {
      pattern: 5,
      albedoA: '#2d180d',
      albedoB: '#7a4524',
      accent: '#f0b878',
      metallic: 0.04,
      roughness: 0.36,
      clearcoat: 0.95,
      scale: 1.0,
      depth: 0.56,
      anisotropy: 0.24,
      iridescence: 0.02,
      sheen: 0.22,
      sparkles: 0.0,
    },
  },
  {
    id: '14 / LIQUID METAL',
    chip: 'Dynamic Wave',
    name: 'Rippled Liquid Mercury',
    desc: 'Animated interference waves bend mirror-grade chrome reflections in real time.',
    params: {
      pattern: 9,
      albedoA: '#6c768a',
      albedoB: '#dce5f2',
      accent: '#ffffff',
      metallic: 1.0,
      roughness: 0.08,
      clearcoat: 0.82,
      scale: 1.0,
      depth: 0.96,
      anisotropy: 0.1,
      iridescence: 0.2,
      sheen: 0.3,
      sparkles: 0.08,
    },
  },
  {
    id: '15 / CRYSTAL',
    chip: 'Prism Facets',
    name: 'Faceted Amethyst Crystal',
    desc: 'Sharp Voronoi crystal facets split grazing light into violet internal dispersion and crisp glassy speculars.',
    params: {
      pattern: 10,
      albedoA: '#231042',
      albedoB: '#6d35b8',
      accent: '#e0b3ff',
      metallic: 0.28,
      roughness: 0.12,
      clearcoat: 1.0,
      scale: 1.05,
      depth: 1.25,
      anisotropy: 0.15,
      iridescence: 1.15,
      sheen: 0.55,
      sparkles: 0.42,
      subsurface: 0.65,
      flow: 0.2,
      emissive: 0.18,
    },
  },
  {
    id: '16 / WIND CLOTH',
    chip: 'Billow Flow',
    name: 'Wind-Swept Silk',
    desc: 'Continuous traveling wind folds ripple across luminous anisotropic silk with grazing edge sheen.',
    params: {
      pattern: 11,
      albedoA: '#1d3b58',
      albedoB: '#4895b8',
      accent: '#c7f9ff',
      metallic: 0.24,
      roughness: 0.34,
      clearcoat: 0.22,
      scale: 1.0,
      depth: 0.92,
      anisotropy: 0.85,
      iridescence: 0.45,
      sheen: 1.15,
      sparkles: 0.04,
      subsurface: 0.35,
      flow: 1.35,
      emissive: 0.0,
    },
  },
  {
    id: '17 / BIO-TACTILE',
    chip: 'Subsurface',
    name: 'Subsurface Bio-Flesh',
    desc: 'Warm hemoglobin subsurface wrap lighting softens micro-dermal pores and organic surface tension.',
    params: {
      pattern: 12,
      albedoA: '#9e5347',
      albedoB: '#d98f7c',
      accent: '#ff6b5c',
      metallic: 0.02,
      roughness: 0.54,
      clearcoat: 0.28,
      scale: 1.25,
      depth: 0.62,
      anisotropy: 0.05,
      iridescence: 0.04,
      sheen: 0.42,
      sparkles: 0.0,
      subsurface: 1.15,
      flow: 0.35,
      emissive: 0.08,
    },
  },
  {
    id: '18 / CRYOGENIC',
    chip: 'Internal Cracks',
    name: 'Glacial Fractured Ice',
    desc: 'Deep blue cryogenic ice layered with internal stress fractures and cold subsurface scatter.',
    params: {
      pattern: 13,
      albedoA: '#0f2f4a',
      albedoB: '#5eb8d9',
      accent: '#e6fbff',
      metallic: 0.15,
      roughness: 0.16,
      clearcoat: 0.96,
      scale: 1.15,
      depth: 0.95,
      anisotropy: 0.1,
      iridescence: 0.42,
      sheen: 0.72,
      sparkles: 0.34,
      subsurface: 0.85,
      flow: 0.15,
      emissive: 0.12,
    },
  },
  {
    id: '19 / VOLCANIC',
    chip: 'Conchoidal',
    name: 'Volcanic Obsidian',
    desc: 'Razor-glossy volcanic glass with subtle dark conchoidal ripple arcs and icy blue rim highlights.',
    params: {
      pattern: 10,
      albedoA: '#07080d',
      albedoB: '#1a1e2e',
      accent: '#7dd3fc',
      metallic: 0.45,
      roughness: 0.09,
      clearcoat: 1.0,
      scale: 0.85,
      depth: 0.55,
      anisotropy: 0.12,
      iridescence: 0.32,
      sheen: 0.38,
      sparkles: 0.06,
      subsurface: 0.0,
      flow: 0.05,
      emissive: 0.0,
    },
  },
  {
    id: '20 / THERMAL',
    chip: 'Magma Veins',
    name: 'Molten Magma Crust',
    desc: 'Charred basalt plates drifting slowly apart to reveal pulsing incandescent lava veins beneath.',
    params: {
      pattern: 14,
      albedoA: '#141214',
      albedoB: '#2b2220',
      accent: '#ff5e1a',
      metallic: 0.12,
      roughness: 0.78,
      clearcoat: 0.08,
      scale: 1.05,
      depth: 1.15,
      anisotropy: 0.05,
      iridescence: 0.0,
      sheen: 0.18,
      sparkles: 0.14,
      subsurface: 0.45,
      flow: 0.85,
      emissive: 1.35,
    },
  },
  {
    id: '21 / BOTANICAL',
    chip: 'Bio-Moss',
    name: 'Bioluminescent Moss',
    desc: 'Plush velvety forest lichen threaded with softly pulsing cyan-emerald bioluminescent spores.',
    params: {
      pattern: 12,
      albedoA: '#0c2418',
      albedoB: '#1f5434',
      accent: '#34f5b2',
      metallic: 0.04,
      roughness: 0.84,
      clearcoat: 0.06,
      scale: 1.45,
      depth: 0.92,
      anisotropy: 0.08,
      iridescence: 0.12,
      sheen: 1.05,
      sparkles: 0.28,
      subsurface: 0.65,
      flow: 0.6,
      emissive: 0.52,
    },
  },
  {
    id: '22 / CHITIN',
    chip: 'Hex Scales',
    name: 'Iridescent Dragon Scales',
    desc: 'Overlapping shingled armor scales shifting across emerald, gold, and cobalt as light sweeps across.',
    params: {
      pattern: 15,
      albedoA: '#0b2b2c',
      albedoB: '#1f6e5c',
      accent: '#7ef9ff',
      metallic: 0.78,
      roughness: 0.22,
      clearcoat: 0.86,
      scale: 1.1,
      depth: 1.15,
      anisotropy: 0.25,
      iridescence: 1.25,
      sheen: 0.42,
      sparkles: 0.22,
      subsurface: 0.18,
      flow: 0.35,
      emissive: 0.12,
    },
  },
];

const FRAG_SRC = `
precision highp float;

uniform vec2 u_origin;
uniform vec2 u_size;
uniform float u_time;
uniform vec2 u_lightPos;
uniform float u_lightZ;
uniform float u_hover;
uniform float u_isPreview;
uniform float u_radius;
uniform float u_specGain;
uniform float u_roughMult;
uniform float u_scaleMult;

uniform int u_pattern;
uniform vec3 u_albedoA;
uniform vec3 u_albedoB;
uniform vec3 u_accent;
uniform float u_metallic;
uniform float u_roughness;
uniform float u_clearcoat;
uniform float u_scale;
uniform float u_depth;
uniform float u_anisotropy;
uniform float u_iridescence;
uniform float u_sheen;
uniform float u_sparkles;
uniform float u_subsurface;
uniform float u_flow;
uniform float u_emissive;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(13.7, 7.1);
    a *= 0.5;
  }
  return v;
}

// Returns vec4(f1, f2 - f1, cellOffset.x, cellOffset.y)
vec4 voronoi(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float md1 = 8.0;
  float md2 = 8.0;
  vec2 bestOffset = vec2(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md1) {
        md2 = md1;
        md1 = d;
        bestOffset = r;
      } else if (d < md2) {
        md2 = d;
      }
    }
  }
  return vec4(sqrt(md1), sqrt(md2) - sqrt(md1), bestOffset.x, bestOffset.y);
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec3 thinFilm(float phase) {
  return 0.5 + 0.5 * cos(6.2831853 * (phase + vec3(0.0, 0.33, 0.67)));
}

void main() {
  vec2 localPx = gl_FragCoord.xy - u_origin;
  vec2 halfSize = u_size * 0.5;
  vec2 p = localPx - halfSize;
  float r = min(u_radius, min(halfSize.x, halfSize.y));
  float d = sdRoundBox(p, halfSize, r);
  float alpha = 1.0 - smoothstep(-1.0, 1.0, d);
  if (alpha <= 0.001) discard;

  vec2 uv = localPx / max(u_size, vec2(1.0));
  float aspect = u_size.x / max(u_size.y, 1.0);
  vec2 suv = vec2((uv.x - 0.5) * aspect + 0.5, uv.y);

  float sc = max(0.2, u_scale * u_scaleMult);
  float dep = u_depth;
  float rough = clamp(u_roughness * u_roughMult, 0.05, 1.0);

  vec2 nOffset = vec2(0.0);
  float colMix = 0.5;
  float anisoFlip = 0.0;
  float veinMask = 0.0;
  float phaseShift = 0.0;

  if (u_pattern == 0) {
    // 0: Smooth micro-undulation
    vec2 q = suv * 3.5 * sc;
    float n1 = fbm(q + vec2(u_time * 0.05, -u_time * 0.03));
    float n2 = fbm(q * 1.9 + n1 * 1.8);
    float micro = noise(suv * 180.0 * sc);
    nOffset = vec2((n1 - 0.5) * 0.7 + (micro - 0.5) * 0.14, (n2 - 0.5) * 0.7);
    colMix = clamp(n2 * 1.1, 0.0, 1.0);
    phaseShift = n2 * 1.9;
  } else if (u_pattern == 1) {
    // 1: Brushed Anisotropic
    float streak = noise(vec2(suv.x * 14.0 * sc, suv.y * 240.0 * sc));
    float fine = noise(vec2(suv.x * 46.0 * sc, suv.y * 520.0 * sc));
    float grain = mix(streak, fine, 0.45);
    nOffset = vec2((grain - 0.5) * 0.25, (fine - 0.5) * 0.65);
    colMix = grain;
    phaseShift = grain * 0.6 + suv.x * 0.5;
  } else if (u_pattern == 2) {
    // 2: Twill Weave (2x2 Carbon)
    vec2 g = suv * vec2(22.0, 22.0) * sc;
    vec2 cell = floor(g);
    vec2 f = fract(g);
    float twill = mod(cell.x + cell.y, 4.0);
    bool horiz = twill < 2.0;
    float curve = horiz ? (f.y - 0.5) * 2.0 : (f.x - 0.5) * 2.0;
    float strand = horiz ? sin(f.x * 3.14159) : sin(f.y * 3.14159);
    nOffset = horiz ? vec2(0.0, curve * 0.85) : vec2(curve * 0.85, 0.0);
    colMix = clamp(strand * 0.85 + (horiz ? 0.12 : 0.0), 0.0, 1.0);
    anisoFlip = horiz ? 0.0 : 1.0;
    phaseShift = strand * 0.5;
  } else if (u_pattern == 3) {
    // 3: Voronoi Hammered
    vec4 v = voronoi(suv * 9.0 * sc);
    nOffset = -v.zw * 1.55;
    colMix = clamp(1.0 - v.x * 0.95 + smoothstep(0.0, 0.14, v.y) * 0.2, 0.0, 1.0);
    phaseShift = v.x * 1.4;
  } else if (u_pattern == 4) {
    // 4: Damascus Flow
    vec2 q = suv * 4.2 * sc;
    float w1 = fbm(q);
    float w2 = fbm(q * 1.5 + vec2(w1 * 2.4, -w1 * 1.9));
    float bands = 0.5 + 0.5 * sin((suv.x * 7.0 + suv.y * 4.5) * sc + w2 * 10.5);
    float eps = 0.015;
    float bx = 0.5 + 0.5 * sin(((suv.x + eps) * 7.0 + suv.y * 4.5) * sc + fbm((suv + vec2(eps, 0.0)) * 4.2 * sc * 1.5 + w1 * 2.4) * 10.5);
    float by = 0.5 + 0.5 * sin((suv.x * 7.0 + (suv.y + eps) * 4.5) * sc + fbm((suv + vec2(0.0, eps)) * 4.2 * sc * 1.5 + w1 * 2.4) * 10.5);
    nOffset = vec2(bx - bands, by - bands) * 2.2;
    colMix = smoothstep(0.18, 0.82, bands);
    phaseShift = w2 * 1.7 + bands * 0.45;
  } else if (u_pattern == 5) {
    // 5: Wood Grain
    vec2 q = vec2(suv.x * 3.2, suv.y * 14.0) * sc;
    float warp = fbm(vec2(suv.x * 2.2, suv.y * 4.5) * sc) * 3.4;
    float ring = sin((suv.y * 22.0 * sc) + warp * 5.2 + sin(suv.x * 5.0 * sc) * 1.4);
    float ring01 = 0.5 + 0.5 * ring;
    float pores = noise(vec2(suv.x * 12.0 * sc, suv.y * 140.0 * sc));
    nOffset = vec2((pores - 0.5) * 0.25, cos((suv.y * 22.0 * sc) + warp * 5.2) * 0.48);
    colMix = clamp(mix(ring01, pores, 0.22), 0.0, 1.0);
    phaseShift = ring01 * 0.5;
  } else if (u_pattern == 6) {
    // 6: Micro-Prism
    vec2 g = suv * 26.0 * sc;
    vec2 cell = floor(g);
    vec2 f = fract(g);
    float tri = step(f.x, f.y);
    vec2 id = cell + vec2(tri * 0.5, tri * 0.25);
    vec2 tilt = (hash22(id) - 0.5) * 1.85;
    nOffset = tilt;
    colMix = hash12(id + 4.1);
    phaseShift = hash12(id) * 2.4 + dot(tilt, vec2(0.8, 0.6));
  } else if (u_pattern == 7) {
    // 7: Pebbled Leather
    vec4 v = voronoi(suv * 24.0 * sc);
    float dome = smoothstep(0.02, 0.22, v.y);
    nOffset = v.zw * 1.9 * dome;
    colMix = clamp(dome * 0.85 + noise(suv * 90.0 * sc) * 0.15, 0.0, 1.0);
    phaseShift = v.x;
  } else if (u_pattern == 8) {
    // 8: Kintsugi Veins
    vec2 warp = vec2(fbm(suv * 3.5 * sc), fbm(suv * 3.5 * sc + 9.2)) * 0.32;
    vec4 v = voronoi((suv + warp) * 4.5 * sc);
    float crack = 1.0 - smoothstep(0.015, 0.055, v.y);
    float glaze = fbm(suv * 8.0 * sc);
    nOffset = vec2((glaze - 0.5) * 0.25, (glaze - 0.5) * 0.25) + v.zw * crack * 1.4;
    colMix = clamp(glaze * 0.75 + 0.15, 0.0, 1.0);
    veinMask = crack;
    phaseShift = glaze * 0.8;
  } else if (u_pattern == 9) {
    // 9: Liquid Ripple
    float t = u_time * (0.6 + u_flow * 1.4);
    vec2 c1 = suv - vec2(0.32, 0.55);
    vec2 c2 = suv - vec2(0.72, 0.42);
    float r1 = length(c1) * 18.0 * sc - t * 2.4;
    float r2 = length(c2) * 15.0 * sc - t * 1.9;
    float h1 = sin(r1) * exp(-length(c1) * 1.4);
    float h2 = sin(r2) * exp(-length(c2) * 1.4);
    float wave = (h1 + h2) * 0.5;
    vec2 g1 = normalize(c1 + 1e-4) * cos(r1) * exp(-length(c1) * 1.4);
    vec2 g2 = normalize(c2 + 1e-4) * cos(r2) * exp(-length(c2) * 1.4);
    nOffset = (g1 + g2) * 0.75;
    colMix = clamp(0.5 + wave * 0.48, 0.0, 1.0);
    phaseShift = wave * 1.1;
  } else if (u_pattern == 10) {
    // 10: Faceted Crystal
    vec4 v = voronoi(suv * 6.5 * sc);
    vec2 facetDir = normalize(v.zw + 1e-4);
    float edge = 1.0 - smoothstep(0.0, 0.08, v.y);
    nOffset = facetDir * 1.45 + vec2(edge * 0.65);
    colMix = clamp(0.25 + v.x * 0.75 + edge * 0.35, 0.0, 1.0);
    phaseShift = v.x * 2.4 + dot(facetDir, vec2(0.7, 0.7)) * 1.3;
  } else if (u_pattern == 11) {
    // 11: Wind-Swept Silk
    float t = u_time * (0.45 + u_flow * 1.6);
    float w1 = sin(suv.x * 9.0 * sc - t * 2.1 + fbm(suv * 3.0 * sc + t * 0.25) * 2.8);
    float w2 = sin(suv.x * 16.0 * sc - suv.y * 4.5 * sc - t * 2.9);
    float fold = w1 * 0.65 + w2 * 0.35;
    float weave = noise(vec2(suv.x * 160.0 * sc, suv.y * 40.0 * sc));
    nOffset = vec2(cos(suv.x * 9.0 * sc - t * 2.1) * 0.85, (w2) * 0.45 + (weave - 0.5) * 0.14);
    colMix = clamp(0.5 + fold * 0.45, 0.0, 1.0);
    phaseShift = fold * 0.9 + suv.x * 0.5;
  } else if (u_pattern == 12) {
    // 12: Bio-Flesh Subsurface / Organic Pores
    float t = u_time * u_flow * 0.4;
    vec2 q = suv * 4.5 * sc;
    float organic = fbm(q + vec2(sin(t) * 0.12, cos(t) * 0.12));
    vec4 pores = voronoi(suv * 32.0 * sc + organic * 0.4);
    float dimple = smoothstep(0.04, 0.28, pores.x);
    nOffset = pores.zw * 0.75 * (1.0 - dimple) + vec2((organic - 0.5) * 0.55);
    colMix = clamp(organic * 0.75 + dimple * 0.25, 0.0, 1.0);
    phaseShift = organic * 0.8;
  } else if (u_pattern == 13) {
    // 13: Glacial Ice Cracks
    vec4 v1 = voronoi(suv * 5.2 * sc);
    vec4 v2 = voronoi(suv * 12.0 * sc + 3.7);
    float crack1 = 1.0 - smoothstep(0.0, 0.045, v1.y);
    float crack2 = (1.0 - smoothstep(0.0, 0.035, v2.y)) * 0.55;
    float frost = fbm(suv * 14.0 * sc);
    nOffset = v1.zw * 0.65 + v2.zw * crack2 * 1.1 + vec2((frost - 0.5) * 0.28);
    colMix = clamp(frost * 0.65 + crack1 * 0.55 + crack2 * 0.25, 0.0, 1.0);
    phaseShift = v1.x * 1.5 + crack1 * 0.9;
  } else if (u_pattern == 14) {
    // 14: Molten Magma Crust
    float t = u_time * (0.25 + u_flow * 0.85);
    vec2 drift = vec2(fbm(suv * 3.0 * sc + t * 0.15), fbm(suv * 3.0 * sc - t * 0.12 + 5.1)) * 0.35;
    vec4 v = voronoi((suv + drift) * 5.0 * sc);
    float fissure = 1.0 - smoothstep(0.02, 0.11, v.y);
    float pulse = 0.75 + 0.25 * sin(t * 3.2 + v.x * 6.0);
    float crust = fbm(suv * 18.0 * sc);
    nOffset = v.zw * (1.0 - fissure) * 0.9 + vec2((crust - 0.5) * 0.65);
    colMix = clamp(crust * 0.85, 0.0, 1.0);
    veinMask = fissure * pulse;
    phaseShift = fissure * 1.2;
  } else {
    // 15: Iridescent Scales
    vec2 g = suv * vec2(11.0, 13.0) * sc;
    float row = floor(g.y);
    g.x += mod(row, 2.0) * 0.5;
    vec2 f = fract(g) - vec2(0.5, 0.25);
    float dScale = length(vec2(f.x, f.y * 1.15));
    float ridge = smoothstep(0.55, 0.12, dScale);
    vec2 id = floor(g);
    nOffset = normalize(f + 1e-4) * ridge * 1.15;
    colMix = clamp(ridge * 0.75 + hash12(id) * 0.25, 0.0, 1.0);
    phaseShift = hash12(id + 2.3) * 1.8 + ridge * 0.9;
  }

  vec3 N = normalize(vec3(nOffset * dep, 1.0));
  vec3 L = normalize(vec3((u_lightPos - uv) * vec2(aspect, 1.0) * 2.2, u_lightZ));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(L + V);

  float ndotl = max(dot(N, L), 0.0);
  float ndotv = max(dot(N, V), 0.0);
  float ndoth = max(dot(N, H), 0.0);

  vec3 baseCol = mix(u_albedoA, u_albedoB, colMix);
  float effMetallic = u_metallic;
  float effRough = rough;

  // Kintsugi veins override to molten metallic accent
  if (veinMask > 0.01) {
    baseCol = mix(baseCol, u_accent, veinMask);
    effMetallic = mix(effMetallic, 1.0, veinMask);
    effRough = mix(effRough, 0.14, veinMask);
  }

  // Iridescence / Thin-Film Interference
  vec3 irid = thinFilm(phaseShift + (1.0 - ndotv) * 1.35 + dot(L.xy, uv - 0.5) * 0.85 + u_time * 0.04);
  float iridWeight = clamp(u_iridescence * 0.58, 0.0, 0.92);
  vec3 F0 = mix(vec3(0.04), baseCol, effMetallic);
  F0 = mix(F0, irid, iridWeight * 0.72);

  // Diffuse (energy-conserved with metallic)
  vec3 diffuse = baseCol * (1.0 - effMetallic * 0.82) * (0.28 + 0.88 * ndotl);

  // Anisotropic Ward-style specular lobe
  float ax = max(0.04, effRough * mix(1.0, 0.24, u_anisotropy));
  float ay = max(0.06, effRough * mix(1.0, 1.55, u_anisotropy));
  float hx = anisoFlip < 0.5 ? H.x : H.y;
  float hy = anisoFlip < 0.5 ? H.y : H.x;
  float anisoSpec = exp(-((hx * hx) / (ax * ax) + (hy * hy) / (ay * ay)) * 1.9);
  float isoSpec = pow(ndoth, mix(140.0, 10.0, effRough));
  float specLobe = mix(isoSpec, anisoSpec, clamp(u_anisotropy * 1.1, 0.0, 1.0));

  // Schlick Fresnel
  float fresnel = pow(1.0 - ndotv, 4.0);
  vec3 specCol = mix(F0, vec3(1.0), fresnel * 0.65);

  // Clearcoat sharp top lobe
  float coatLobe = pow(ndoth, 110.0) * u_clearcoat * 1.15;
  vec3 coatCol = mix(vec3(1.0), irid, iridWeight * 0.5);

  // Grazing Fresnel / Velvet Sheen
  float grazing = pow(1.0 - ndotl, 2.1) * 0.55 + pow(1.0 - ndotv, 2.3) * 0.65;
  vec3 sheenCol = u_accent * grazing * u_sheen * 0.72;

  // Subsurface scattering wrap lighting (warm translucent glow for flesh/crystal/ice)
  float wrapNdotL = clamp((dot(N, L) + 0.55) / 1.55, 0.0, 1.0);
  float backScatter = pow(clamp(1.0 - ndotl, 0.0, 1.0), 2.2) * 0.45 + pow(wrapNdotL, 2.0) * 0.55;
  vec3 sssCol = mix(baseCol, u_accent, 0.58) * backScatter * u_subsurface * (1.0 - effMetallic * 0.75) * 0.85;

  // Crisp sub-pixel Micro-Flake / Sparkle Glints (soft circular falloff, no solid square blocks)
  float sparkleMask = 0.0;
  if (u_sparkles > 0.005) {
    vec2 spGrid = suv * 150.0 * sc;
    vec2 spCell = floor(spGrid);
    vec2 spLocal = fract(spGrid) - 0.5;
    float spRand = hash12(spCell);
    vec2 spCenter = (hash22(spCell + 19.7) - 0.5) * 0.52;
    float spDot = smoothstep(0.30, 0.03, length(spLocal - spCenter));
    vec3 spNorm = normalize(vec3((hash22(spCell + 7.3) - 0.5) * 1.6, 1.0));
    float spGlint = pow(max(dot(spNorm, H), 0.0), 28.0);
    float densityMask = step(1.0 - u_sparkles * 0.38, spRand);
    sparkleMask = densityMask * spDot * spGlint * (0.35 + 0.65 * ndotl);
  }

  // Environment reflection hint for high-metallic / liquid surfaces
  vec3 R = reflect(-V, N);
  float envGrad = smoothstep(-0.6, 0.85, R.y + R.x * 0.35);
  vec3 envTint = mix(u_albedoA * 0.55, mix(u_albedoB, u_accent, 0.45), envGrad);
  vec3 envRefl = envTint * effMetallic * (1.0 - effRough * 0.72) * 0.52;

  vec3 col = diffuse + envRefl + sssCol;
  col += specCol * specLobe * (0.45 + 0.85 * effMetallic + 0.25 * (1.0 - effRough)) * u_specGain;
  col += coatCol * coatLobe * u_specGain;
  col += irid * iridWeight * (0.16 + 0.34 * ndotl) * (0.45 + 0.55 * fresnel);
  col += sheenCol * u_specGain;
  col += mix(u_accent, irid, iridWeight) * sparkleMask * 2.2 * u_specGain;
  if (u_emissive > 0.005) {
    float glowMask = veinMask > 0.01 ? veinMask : (0.18 + 0.82 * pow(colMix, 2.2));
    col += u_accent * glowMask * u_emissive * 0.95;
  }

  // Bottom vignette on preset cards for crisp UI text legibility
  if (u_isPreview < 0.5) {
    col *= mix(0.62, 1.04, smoothstep(0.0, 0.62, uv.y));
  }

  // Crisp metallic card rim
  float rim = 1.0 - smoothstep(0.0, 2.2, abs(d));
  col += mix(vec3(0.72, 0.84, 1.0), u_accent, 0.45) * rim * (0.28 + 0.48 * u_hover);

  // Subtle tone compression to avoid harsh clipping
  col = col / (1.0 + col * 0.22);

  gl_FragColor = vec4(col, alpha);
}
`;

function hexToRgb(hex) {
  const clean = String(hex || '#808080').replace('#', '').trim();
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [0.5, 0.5, 0.5];
  return [
    ((num >> 16) & 255) / 255,
    ((num >> 8) & 255) / 255,
    (num & 255) / 255,
  ];
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function isValidHex(val) {
  return typeof val === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(val.trim());
}

const state = {
  lightZ: 0.62,
  roughMult: 1.0,
  scaleMult: 1.0,
  specGain: 1.15,
  fallback: false,
  mouse: { x: window.innerWidth * 0.5, y: window.innerHeight * 0.35 },
  activePresetIndex: 0,
  simName: MATERIAL_PRESETS[0].name,
  simParams: { ...MATERIAL_PRESETS[0].params },
  simHover: 0,
  simHoverTarget: 0,
  tiltLocked: false,
  tiltDragging: false,
  tiltStart: { x: 0, y: 0 },
  tiltOffset: { x: 0, y: 0 },
  simLight: { x: 0.5, y: 0.62 },
};

// Build the 14 preset cards dynamically
const gridEl = document.getElementById('materials-grid');
const cardEls = [];
const hoverTargets = new Float32Array(MATERIAL_PRESETS.length);
const hoverSmooth = new Float32Array(MATERIAL_PRESETS.length);

MATERIAL_PRESETS.forEach((preset, idx) => {
  const card = document.createElement('article');
  card.className = 'mat-card' + (idx === 0 ? ' is-selected' : '');
  card.dataset.mat = String(idx);
  card.tabIndex = 0;
  card.style.setProperty('--fallback-a', preset.params.albedoA);
  card.style.setProperty('--fallback-b', preset.params.albedoB);

  card.innerHTML = `
    <div class="mat-top">
      <span class="mat-id">${preset.id}</span>
      <span class="mat-chip">${preset.chip}</span>
    </div>
    <h3>${preset.name}</h3>
    <p>${preset.desc}</p>
  `;

  card.addEventListener('pointerenter', () => { hoverTargets[idx] = 1; });
  card.addEventListener('pointerleave', () => { hoverTargets[idx] = 0; });
  card.addEventListener('click', () => loadPresetIntoSimulator(idx));
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      loadPresetIntoSimulator(idx);
    }
  });

  gridEl.appendChild(card);
  cardEls.push(card);
});

// Simulator DOM bindings
const simPreviewEl = document.getElementById('sim-preview');
const simPresetNameEl = document.getElementById('sim-preset-name');
const simPatternBadgeEl = document.getElementById('sim-pattern-badge');
const simStatusEl = document.getElementById('sim-status');
const simLightHintEl = document.getElementById('sim-light-hint');
const btnResetTilt = document.getElementById('btn-reset-tilt');

const btnRandomize = document.getElementById('btn-randomize');
const btnSaveJson = document.getElementById('btn-save-json');
const btnCopyJson = document.getElementById('btn-copy-json');
const btnLoadJson = document.getElementById('btn-load-json');
const btnPasteToggle = document.getElementById('btn-paste-toggle');
const inputLoadJson = document.getElementById('input-load-json');
const pasteDrawer = document.getElementById('paste-drawer');
const pasteArea = document.getElementById('paste-json-area');
const btnPasteApply = document.getElementById('btn-paste-apply');
const btnPasteCancel = document.getElementById('btn-paste-cancel');

const controlIds = [
  'pattern', 'albedoA', 'albedoB', 'accent',
  'metallic', 'roughness', 'clearcoat', 'scale',
  'depth', 'anisotropy', 'iridescence', 'sheen', 'sparkles',
  'subsurface', 'flow', 'emissive',
];

const controls = {};
controlIds.forEach((key) => {
  controls[key] = document.getElementById(`ctrl-${key}`);
});

let statusTimer = null;
function showStatus(msg, isError = false) {
  if (!simStatusEl) return;
  simStatusEl.textContent = msg;
  simStatusEl.classList.toggle('is-error', isError);
  if (statusTimer) clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    simStatusEl.textContent = '';
    simStatusEl.classList.remove('is-error');
  }, 3600);
}

function syncControlsFromState() {
  const p = state.simParams;
  if (simPresetNameEl) simPresetNameEl.textContent = state.simName;
  if (simPatternBadgeEl) {
    simPatternBadgeEl.textContent = `Pattern: ${PATTERN_NAMES[p.pattern] || 'Smooth'}`;
  }
  simPreviewEl.style.setProperty('--fallback-a', p.albedoA);
  simPreviewEl.style.setProperty('--fallback-b', p.albedoB);

  controlIds.forEach((key) => {
    const el = controls[key];
    if (!el) return;
    const rawVal = p[key] ?? (key === 'flow' ? 0.5 : 0);
    el.value = String(rawVal);
    const valEl = document.getElementById(`val-${key}`);
    if (valEl) {
      valEl.textContent = typeof rawVal === 'number' ? rawVal.toFixed(2) : String(rawVal);
    }
  });
}

function loadPresetIntoSimulator(idx) {
  const preset = MATERIAL_PRESETS[idx];
  if (!preset) return;
  state.activePresetIndex = idx;
  state.simName = preset.name;
  state.simParams = { ...preset.params };
  cardEls.forEach((el, i) => el.classList.toggle('is-selected', i === idx));
  syncControlsFromState();
  showStatus(`Loaded "${preset.name}" into Simulator.`);
}

controlIds.forEach((key) => {
  const el = controls[key];
  if (!el) return;
  const eventName = el.tagName === 'SELECT' ? 'change' : 'input';
  el.addEventListener(eventName, () => {
    if (key === 'pattern') {
      state.simParams.pattern = parseInt(el.value, 10) || 0;
    } else if (key === 'albedoA' || key === 'albedoB' || key === 'accent') {
      state.simParams[key] = el.value;
    } else {
      state.simParams[key] = parseFloat(el.value);
    }
    if (state.activePresetIndex !== -1) {
      state.simName = `${MATERIAL_PRESETS[state.activePresetIndex].name} (Custom)`;
      state.activePresetIndex = -1;
      cardEls.forEach((c) => c.classList.remove('is-selected'));
    }
    syncControlsFromState();
  });
});

function buildMaterialJson() {
  return JSON.stringify(
    {
      name: state.simName,
      patternName: PATTERN_NAMES[state.simParams.pattern] || 'Smooth',
      ...state.simParams,
    },
    null,
    2
  );
}

function applyMaterialJson(rawText) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    showStatus(`Invalid JSON: ${err.message}`, true);
    return false;
  }
  if (!parsed || typeof parsed !== 'object') {
    showStatus('JSON must be an object containing material parameters.', true);
    return false;
  }

  const next = { ...state.simParams };
  if (typeof parsed.pattern === 'number' && Number.isFinite(parsed.pattern)) {
    next.pattern = clamp(Math.round(parsed.pattern), 0, PATTERN_NAMES.length - 1);
  }
  if (isValidHex(parsed.albedoA)) next.albedoA = parsed.albedoA.trim();
  if (isValidHex(parsed.albedoB)) next.albedoB = parsed.albedoB.trim();
  if (isValidHex(parsed.accent)) next.accent = parsed.accent.trim();

  const ranges = {
    metallic: [0, 1],
    roughness: [0.05, 1],
    clearcoat: [0, 1],
    scale: [0.3, 3],
    depth: [0, 1.5],
    anisotropy: [0, 1],
    iridescence: [0, 1.5],
    sheen: [0, 1.5],
    sparkles: [0, 1],
    subsurface: [0, 1.2],
    flow: [0, 2.5],
    emissive: [0, 1.5],
  };

  Object.entries(ranges).forEach(([k, [min, max]]) => {
    if (typeof parsed[k] === 'number' && Number.isFinite(parsed[k])) {
      next[k] = clamp(parsed[k], min, max);
    }
  });

  state.simParams = next;
  state.simName = typeof parsed.name === 'string' && parsed.name.trim()
    ? parsed.name.trim().slice(0, 64)
    : 'Imported Material';
  state.activePresetIndex = -1;
  cardEls.forEach((c) => c.classList.remove('is-selected'));
  syncControlsFromState();
  showStatus(`Applied JSON material "${state.simName}".`);
  return true;
}

function hslToHex(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

btnRandomize?.addEventListener('click', () => {
  const baseHue = Math.random() * 360;
  const accentHue = (baseHue + 35 + Math.random() * 145) % 360;
  const pat = Math.floor(Math.random() * PATTERN_NAMES.length);
  const rand = (min, max) => +(min + Math.random() * (max - min)).toFixed(2);
  state.simParams = {
    pattern: pat,
    albedoA: hslToHex(baseHue, rand(0.22, 0.72), rand(0.08, 0.24)),
    albedoB: hslToHex(baseHue + rand(-25, 35), rand(0.32, 0.82), rand(0.28, 0.56)),
    accent: hslToHex(accentHue, rand(0.65, 1.0), rand(0.58, 0.82)),
    metallic: rand(0.05, 0.98),
    roughness: rand(0.08, 0.78),
    clearcoat: rand(0.0, 1.0),
    scale: rand(0.55, 2.2),
    depth: rand(0.25, 1.35),
    anisotropy: rand(0.0, 0.95),
    iridescence: Math.random() < 0.55 ? rand(0.35, 1.45) : rand(0.0, 0.25),
    sheen: rand(0.05, 1.15),
    sparkles: Math.random() < 0.45 ? rand(0.15, 0.75) : rand(0.0, 0.12),
    subsurface: Math.random() < 0.5 ? rand(0.3, 1.1) : rand(0.0, 0.2),
    flow: rand(0.15, 1.85),
    emissive: Math.random() < 0.35 ? rand(0.25, 1.15) : 0.0,
  };
  state.simName = `Synth ${PATTERN_NAMES[pat]} #${Math.floor(100 + Math.random() * 900)}`;
  state.activePresetIndex = -1;
  cardEls.forEach((c) => c.classList.remove('is-selected'));
  syncControlsFromState();
  showStatus(`Synthesized "${state.simName}".`);
});

btnSaveJson?.addEventListener('click', () => {
  const json = buildMaterialJson();
  const slug = state.simName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'material';
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showStatus(`Downloaded ${slug}.json`);
});

btnCopyJson?.addEventListener('click', async () => {
  const json = buildMaterialJson();
  try {
    await navigator.clipboard.writeText(json);
    showStatus('Copied material JSON to clipboard.');
  } catch {
    pasteDrawer.hidden = false;
    pasteArea.value = json;
    pasteArea.select();
    showStatus('Clipboard unavailable - JSON opened in box for manual copy.');
  }
});

btnLoadJson?.addEventListener('click', () => {
  inputLoadJson?.click();
});

inputLoadJson?.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    applyMaterialJson(String(reader.result || ''));
    inputLoadJson.value = '';
  };
  reader.readAsText(file);
});

btnPasteToggle?.addEventListener('click', () => {
  const opening = pasteDrawer.hidden;
  pasteDrawer.hidden = !opening;
  if (opening) {
    pasteArea.value = buildMaterialJson();
    pasteArea.focus();
  }
});

btnPasteCancel?.addEventListener('click', () => {
  pasteDrawer.hidden = true;
});

btnPasteApply?.addEventListener('click', () => {
  if (applyMaterialJson(pasteArea.value)) {
    pasteDrawer.hidden = true;
  }
});

// Interactive preview: cursor lighting + drag-to-tilt light angle
simPreviewEl.addEventListener('pointerenter', () => { state.simHoverTarget = 1; });
simPreviewEl.addEventListener('pointerleave', () => {
  state.simHoverTarget = 0;
  if (state.tiltDragging) {
    state.tiltDragging = false;
    simPreviewEl.classList.remove('is-dragging');
  }
});

simPreviewEl.addEventListener('pointerdown', (e) => {
  if (e.target === btnResetTilt) return;
  state.tiltDragging = true;
  state.tiltLocked = true;
  state.tiltStart.x = e.clientX;
  state.tiltStart.y = e.clientY;
  simPreviewEl.classList.add('is-dragging');
  simPreviewEl.setPointerCapture?.(e.pointerId);
  btnResetTilt.hidden = false;
  simLightHintEl.textContent = 'Light angle tilted - Drag to adjust';
});

simPreviewEl.addEventListener('pointermove', (e) => {
  const r = simPreviewEl.getBoundingClientRect();
  if (state.tiltDragging) {
    const dx = (e.clientX - state.tiltStart.x) / Math.max(1, r.width);
    const dy = (e.clientY - state.tiltStart.y) / Math.max(1, r.height);
    state.tiltStart.x = e.clientX;
    state.tiltStart.y = e.clientY;
    state.tiltOffset.x = clamp(state.tiltOffset.x + dx * 1.6, -1.2, 1.2);
    state.tiltOffset.y = clamp(state.tiltOffset.y - dy * 1.6, -1.2, 1.2);
  } else if (!state.tiltLocked) {
    state.simLight.x = clamp((e.clientX - r.left) / Math.max(1, r.width), -0.3, 1.3);
    state.simLight.y = clamp(1 - (e.clientY - r.top) / Math.max(1, r.height), -0.3, 1.3);
  }
});

simPreviewEl.addEventListener('pointerup', (e) => {
  state.tiltDragging = false;
  simPreviewEl.classList.remove('is-dragging');
  simPreviewEl.releasePointerCapture?.(e.pointerId);
});

btnResetTilt?.addEventListener('click', (e) => {
  e.stopPropagation();
  state.tiltLocked = false;
  state.tiltOffset.x = 0;
  state.tiltOffset.y = 0;
  btnResetTilt.hidden = true;
  simLightHintEl.textContent = 'Move cursor to light - Drag to tilt angle';
});

window.addEventListener('pointermove', (e) => {
  state.mouse.x = e.clientX;
  state.mouse.y = e.clientY;
});

syncControlsFromState();

// WebGL setup (single shared context + scissor/viewport per visible rect)
const canvas = document.getElementById('gl-canvas');
const gl = canvas.getContext('webgl', { antialias: true, alpha: true });

let program = null;
let locs = {};

if (gl) {
  try {
    program = createProgram(gl, FULLSCREEN_VERT, FRAG_SRC);
    gl.useProgram(program);
    createFullscreenQuad(gl, program);
    locs = {
      origin: gl.getUniformLocation(program, 'u_origin'),
      size: gl.getUniformLocation(program, 'u_size'),
      time: gl.getUniformLocation(program, 'u_time'),
      lightPos: gl.getUniformLocation(program, 'u_lightPos'),
      lightZ: gl.getUniformLocation(program, 'u_lightZ'),
      hover: gl.getUniformLocation(program, 'u_hover'),
      isPreview: gl.getUniformLocation(program, 'u_isPreview'),
      radius: gl.getUniformLocation(program, 'u_radius'),
      specGain: gl.getUniformLocation(program, 'u_specGain'),
      roughMult: gl.getUniformLocation(program, 'u_roughMult'),
      scaleMult: gl.getUniformLocation(program, 'u_scaleMult'),
      pattern: gl.getUniformLocation(program, 'u_pattern'),
      albedoA: gl.getUniformLocation(program, 'u_albedoA'),
      albedoB: gl.getUniformLocation(program, 'u_albedoB'),
      accent: gl.getUniformLocation(program, 'u_accent'),
      metallic: gl.getUniformLocation(program, 'u_metallic'),
      roughness: gl.getUniformLocation(program, 'u_roughness'),
      clearcoat: gl.getUniformLocation(program, 'u_clearcoat'),
      scale: gl.getUniformLocation(program, 'u_scale'),
      depth: gl.getUniformLocation(program, 'u_depth'),
      anisotropy: gl.getUniformLocation(program, 'u_anisotropy'),
      iridescence: gl.getUniformLocation(program, 'u_iridescence'),
      sheen: gl.getUniformLocation(program, 'u_sheen'),
      sparkles: gl.getUniformLocation(program, 'u_sparkles'),
      subsurface: gl.getUniformLocation(program, 'u_subsurface'),
      flow: gl.getUniformLocation(program, 'u_flow'),
      emissive: gl.getUniformLocation(program, 'u_emissive'),
    };
  } catch (err) {
    console.error(err);
    document.body.classList.add('css-fallback');
  }
} else {
  document.body.classList.add('css-fallback');
}

function drawMaterialBox(rect, dpr, canvasH, params, lightUv, hover, isPreview) {
  if (rect.width < 2 || rect.height < 2) return;
  if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) {
    return;
  }

  const x = Math.floor(rect.left * dpr);
  const w = Math.ceil(rect.width * dpr);
  const h = Math.ceil(rect.height * dpr);
  const y = Math.floor(canvasH - rect.bottom * dpr);

  gl.scissor(x, y, w, h);
  gl.viewport(x, y, w, h);

  const a = hexToRgb(params.albedoA);
  const b = hexToRgb(params.albedoB);
  const acc = hexToRgb(params.accent);

  gl.uniform2f(locs.origin, x, y);
  gl.uniform2f(locs.size, w, h);
  gl.uniform2f(locs.lightPos, lightUv.x, lightUv.y);
  gl.uniform1f(locs.hover, hover);
  gl.uniform1f(locs.isPreview, isPreview ? 1.0 : 0.0);
  gl.uniform1f(locs.radius, 22.0 * dpr);

  gl.uniform1i(locs.pattern, params.pattern);
  gl.uniform3f(locs.albedoA, a[0], a[1], a[2]);
  gl.uniform3f(locs.albedoB, b[0], b[1], b[2]);
  gl.uniform3f(locs.accent, acc[0], acc[1], acc[2]);
  gl.uniform1f(locs.metallic, params.metallic);
  gl.uniform1f(locs.roughness, params.roughness);
  gl.uniform1f(locs.clearcoat, params.clearcoat);
  gl.uniform1f(locs.scale, params.scale);
  gl.uniform1f(locs.depth, params.depth);
  gl.uniform1f(locs.anisotropy, params.anisotropy);
  gl.uniform1f(locs.iridescence, params.iridescence);
  gl.uniform1f(locs.sheen, params.sheen ?? 0.2);
  gl.uniform1f(locs.sparkles, params.sparkles ?? 0.0);
  gl.uniform1f(locs.subsurface, params.subsurface ?? 0.0);
  gl.uniform1f(locs.flow, params.flow ?? 0.5);
  gl.uniform1f(locs.emissive, params.emissive ?? 0.0);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}

function render(now) {
  requestAnimationFrame(render);
  if (!gl || !program || state.fallback) return;

  resizeCanvas(canvas, 2);
  const w = canvas.width;
  const h = canvas.height;
  const dpr = w / Math.max(1, canvas.clientWidth);

  gl.disable(gl.SCISSOR_TEST);
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.enable(gl.SCISSOR_TEST);
  gl.useProgram(program);

  gl.uniform1f(locs.time, now * 0.001);
  gl.uniform1f(locs.lightZ, state.lightZ);
  gl.uniform1f(locs.specGain, state.specGain);
  gl.uniform1f(locs.roughMult, state.roughMult);
  gl.uniform1f(locs.scaleMult, state.scaleMult);

  // 1. Render live Simulator preview
  state.simHover += (state.simHoverTarget - state.simHover) * 0.14;
  const simRect = simPreviewEl.getBoundingClientRect();
  const simLightUv = state.tiltLocked
    ? { x: 0.5 + state.tiltOffset.x, y: 0.5 + state.tiltOffset.y }
    : state.simLight;
  drawMaterialBox(simRect, dpr, h, state.simParams, simLightUv, state.simHover, true);

  // 2. Render all visible preset cards
  for (let i = 0; i < cardEls.length; i++) {
    hoverSmooth[i] += (hoverTargets[i] - hoverSmooth[i]) * 0.14;
    const r = cardEls[i].getBoundingClientRect();
    const cardLightUv = {
      x: (state.mouse.x - r.left) / Math.max(1, r.width),
      y: 1.0 - (state.mouse.y - r.top) / Math.max(1, r.height),
    };
    drawMaterialBox(r, dpr, h, MATERIAL_PRESETS[i].params, cardLightUv, hoverSmooth[i], false);
  }
}
requestAnimationFrame(render);

initShaderHud({
  title: '04 - Procedural Materials',
  badge: '14 Uber-BRDF',
  cssLimitNote: 'CSS gradients are static 2D fills; they cannot evaluate cursor-dependent anisotropic BRDFs, thin-film interference, Voronoi dimples, or micro-prism sparkles per pixel.',
  fragmentSource: FRAG_SRC,
  uniforms: [
    { key: 'lightZ', label: 'Light Elevation', min: 0.15, max: 1.5, step: 0.05, value: state.lightZ },
    { key: 'roughMult', label: 'Global Roughness', min: 0.4, max: 1.8, step: 0.05, value: state.roughMult },
    { key: 'scaleMult', label: 'Global Scale', min: 0.5, max: 2.0, step: 0.05, value: state.scaleMult },
    { key: 'specGain', label: 'Specular Gain', min: 0.3, max: 2.2, step: 0.05, value: state.specGain },
  ],
  onUniformChange(key, value) {
    state[key] = value;
  },
  onToggleFallback(isFallback) {
    state.fallback = isFallback;
  },
});
