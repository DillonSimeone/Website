//! Packed DawnLike sprite atlas and optical-flow GLSL shader.
//!
//! Loads `atlas_f0.png`, `atlas_f1.png`, and `atlas_flow.png` from an optional
//! runtime `assets/` override folder, falling back to bytes embedded via
//! `include_bytes!` for single-executable portability.

use macroquad::prelude::*;

use crate::base::BuildingKey;
use crate::cards::CardKind;
use crate::enemies::EnemyKind;
use crate::hero::{HazardKind, HeroClass};

const ATLAS_F0_BYTES: &[u8] = include_bytes!("../assets/atlas_f0.png");
const ATLAS_F1_BYTES: &[u8] = include_bytes!("../assets/atlas_f1.png");
const ATLAS_FLOW_BYTES: &[u8] = include_bytes!("../assets/atlas_flow.png");

const COLS: usize = 16;
const ROWS: usize = 8;
const CELL: f32 = 20.0;
const ATLAS_W: f32 = COLS as f32 * CELL; // 320.0
const ATLAS_H: f32 = ROWS as f32 * CELL; // 160.0
const MAX_FLOW_PX: f32 = 2.0;

const SPRITE_VERT: &str = r#"#version 100
attribute vec3 position;
attribute vec2 texcoord;
attribute vec4 color0;

varying lowp vec2 uv;
varying lowp vec4 color;

uniform mat4 Model;
uniform mat4 Projection;

void main() {
    gl_Position = Projection * Model * vec4(position, 1.0);
    color = color0 / 255.0;
    uv = texcoord;
}
"#;

const SPRITE_FLOW_FRAG: &str = r#"#version 100
precision mediump float;

varying vec2 uv;
varying vec4 color;

uniform sampler2D Texture;
uniform sampler2D u_tex1;
uniform sampler2D u_flow;

uniform float u_phase;
uniform vec2 u_flow_scale;
uniform vec2 u_texel;
uniform vec3 u_ambient;
uniform float u_light;
uniform float u_fire;
uniform float u_water;
uniform float u_corr;
uniform float u_flash;
uniform vec3 u_rim_col;
uniform float u_rim_str;

void main() {
    vec4 fl = texture2D(u_flow, uv);
    vec2 fwd = (fl.rg * 2.0 - 1.0) * u_flow_scale;
    vec2 bwd = (fl.ba * 2.0 - 1.0) * u_flow_scale;

    float t = clamp(u_phase, 0.0, 1.0);
    vec2 uv0 = uv - fwd * t;
    vec2 uv1 = uv - bwd * (1.0 - t);

    vec4 c0 = texture2D(Texture, uv0);
    vec4 c1 = texture2D(u_tex1, uv1);

    // Premultiplied alpha blend prevents dark edge fringing during morph
    vec3 pm = mix(c0.rgb * c0.a, c1.rgb * c1.a, t);
    float a = mix(c0.a, c1.a, t);

    // Optional crisp rim highlight (for elites, champions, or hovered tiles)
    if (a < 0.25 && u_rim_str > 0.01) {
        float n0 = texture2D(Texture, uv0 + vec2(u_texel.x, 0.0)).a;
        float n1 = texture2D(Texture, uv0 - vec2(u_texel.x, 0.0)).a;
        float n2 = texture2D(Texture, uv0 + vec2(0.0, u_texel.y)).a;
        float n3 = texture2D(Texture, uv0 - vec2(0.0, u_texel.y)).a;
        float rim = max(max(n0, n1), max(n2, n3));
        if (rim > 0.45) {
            gl_FragColor = vec4(u_rim_col, u_rim_str);
            return;
        }
    }

    if (a < 0.05) {
        discard;
    }

    vec3 col = pm / max(a, 0.001);

    // Loop Hero dark-fantasy color grading:
    // Deepen shadows toward cool abyssal indigo while keeping warm/vivid accents readable.
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 muted = mix(vec3(luma), col, 0.80);
    vec3 shadow_tint = vec3(0.075, 0.065, 0.125);
    vec3 graded = mix(shadow_tint, muted, smoothstep(0.04, 0.92, luma) * 0.85 + 0.15);

    // Dynamic ambient (day/night) + warm campfire light falloff
    vec3 light_col = u_ambient + vec3(1.05, 0.62, 0.24) * u_light * 0.72;
    graded *= light_col;

    // Preserve self-luminous pixels (fire, glowing eyes, gold highlights)
    float hot = smoothstep(0.72, 0.98, max(col.r, max(col.g, col.b)));
    graded = mix(graded, col * 1.08, hot * 0.45);

    // Elemental field tinting (fire, water, corruption)
    if (u_fire > 0.02) {
        graded = mix(graded, graded + vec3(0.55, 0.18, 0.04), clamp(u_fire * 0.65, 0.0, 0.65));
    }
    if (u_water > 0.02) {
        graded = mix(graded, graded * vec3(0.78, 0.95, 1.18) + vec3(0.03, 0.10, 0.16), clamp(u_water * 0.55, 0.0, 0.55));
    }
    if (u_corr > 0.02) {
        graded = mix(graded, graded * vec3(0.88, 0.65, 1.15) + vec3(0.14, 0.03, 0.20), clamp(u_corr * 0.65, 0.0, 0.65));
    }

    // Combat hit flash
    if (u_flash > 0.01) {
        graded = mix(graded, vec3(1.0, 0.92, 0.85), clamp(u_flash, 0.0, 1.0));
    }

    gl_FragColor = vec4(graded * color.rgb, a * color.a);
}
"#;

/// Indices into the 16x8 packed DawnLike atlas. Must match `tools/pack_dawnlike.py`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SpriteId(pub usize);

impl SpriteId {
    pub fn hero(class: HeroClass) -> Self {
        match class {
            HeroClass::Warrior => SpriteId(0),
            HeroClass::Necromancer => SpriteId(1),
            HeroClass::Rogue => SpriteId(2),
        }
    }

    pub fn enemy(kind: EnemyKind) -> Self {
        SpriteId(3 + kind as usize)
    }

    pub fn card(kind: CardKind) -> Self {
        SpriteId(31 + kind as usize)
    }

    pub fn building(key: BuildingKey) -> Self {
        SpriteId(57 + key as usize)
    }

    pub const CAMPFIRE: SpriteId = SpriteId(69);
    pub const ARENA: SpriteId = SpriteId(70);
    pub const ROAD_SLAB: SpriteId = SpriteId(71);
    pub const HAZARD_FIRE: SpriteId = SpriteId(72);
    pub const HAZARD_CORPSE: SpriteId = SpriteId(73);
    pub const HAZARD_TRAP: SpriteId = SpriteId(74);

    pub fn hazard(kind: HazardKind) -> Self {
        match kind {
            HazardKind::Fire => Self::HAZARD_FIRE,
            HazardKind::Corpse => Self::HAZARD_CORPSE,
            _ => Self::HAZARD_TRAP,
        }
    }

    pub fn slot(slot: crate::items::Slot) -> Self {
        SpriteId(75 + slot as usize)
    }

    pub fn src_rect(self) -> Rect {
        let col = self.0 % COLS;
        let row = self.0 / COLS;
        Rect::new(col as f32 * CELL, row as f32 * CELL, CELL, CELL)
    }
}

#[derive(Clone, Copy, Debug)]
pub struct SpriteDrawParams {
    pub phase: f32,
    pub ambient: [f32; 3],
    pub light: f32,
    pub fire: f32,
    pub water: f32,
    pub corr: f32,
    pub flash: f32,
    pub rim_col: [f32; 3],
    pub rim_str: f32,
    pub flip_x: bool,
    pub tint: Color,
}

impl Default for SpriteDrawParams {
    fn default() -> Self {
        Self {
            phase: 0.0,
            ambient: [0.92, 0.90, 1.00],
            light: 0.25,
            fire: 0.0,
            water: 0.0,
            corr: 0.0,
            flash: 0.0,
            rim_col: [0.0, 0.0, 0.0],
            rim_str: 0.0,
            flip_x: false,
            tint: WHITE,
        }
    }
}

pub struct SpriteAtlas {
    f0: Texture2D,
    f1: Texture2D,
    flow: Texture2D,
    shader: Option<Material>,
}

fn load_png_with_override(path: &str, fallback: &[u8], filter: FilterMode) -> Texture2D {
    let bytes = std::fs::read(path);
    let data: &[u8] = match &bytes {
        Ok(b) => b.as_slice(),
        Err(_) => fallback,
    };
    let tex = Texture2D::from_file_with_format(data, Some(ImageFormat::Png));
    tex.set_filter(filter);
    tex
}

impl SpriteAtlas {
    pub fn load() -> Self {
        // Nearest on f0/f1 keeps crisp pixel edges with smooth sub-pixel flow motion.
        let f0 = load_png_with_override("assets/atlas_f0.png", ATLAS_F0_BYTES, FilterMode::Nearest);
        let f1 = load_png_with_override("assets/atlas_f1.png", ATLAS_F1_BYTES, FilterMode::Nearest);
        // Linear on flow gives continuous sub-pixel displacement vectors.
        let flow = load_png_with_override("assets/atlas_flow.png", ATLAS_FLOW_BYTES, FilterMode::Linear);

        let shader = load_material(
            ShaderSource::Glsl {
                vertex: SPRITE_VERT,
                fragment: SPRITE_FLOW_FRAG,
            },
            MaterialParams {
                uniforms: vec![
                    UniformDesc::new("u_phase", UniformType::Float1),
                    UniformDesc::new("u_flow_scale", UniformType::Float2),
                    UniformDesc::new("u_texel", UniformType::Float2),
                    UniformDesc::new("u_ambient", UniformType::Float3),
                    UniformDesc::new("u_light", UniformType::Float1),
                    UniformDesc::new("u_fire", UniformType::Float1),
                    UniformDesc::new("u_water", UniformType::Float1),
                    UniformDesc::new("u_corr", UniformType::Float1),
                    UniformDesc::new("u_flash", UniformType::Float1),
                    UniformDesc::new("u_rim_col", UniformType::Float3),
                    UniformDesc::new("u_rim_str", UniformType::Float1),
                ],
                textures: vec!["u_tex1".to_string(), "u_flow".to_string()],
                pipeline_params: PipelineParams {
                    color_blend: Some(miniquad::BlendState::new(
                        miniquad::Equation::Add,
                        miniquad::BlendFactor::Value(miniquad::BlendValue::SourceAlpha),
                        miniquad::BlendFactor::OneMinusValue(miniquad::BlendValue::SourceAlpha),
                    )),
                    ..Default::default()
                },
            },
        )
        .ok();

        Self { f0, f1, flow, shader }
    }

    /// Smooth cosine ping-pong phase in [0, 1] for optical-flow frame interpolation.
    pub fn anim_phase(clock: f32, speed: f32, seed: f32) -> f32 {
        0.5 - 0.5 * (clock * speed + seed).cos()
    }

    /// Draw a sprite centered at `(cx, cy)` with visual size `size` (scaled for 20x20 padded cell).
    pub fn draw(&self, id: SpriteId, cx: f32, cy: f32, size: f32, params: SpriteDrawParams) {
        // Because each 16x16 sprite sits inside a 20x20 padded cell, draw at 20/16 = 1.25x
        // so the visible 16x16 sprite occupies `size`.
        let draw_size = size * (CELL / 16.0);
        let x = cx - draw_size * 0.5;
        let y = cy - draw_size * 0.5;

        if let Some(mat) = &self.shader {
            mat.set_texture("u_tex1", self.f1.clone());
            mat.set_texture("u_flow", self.flow.clone());
            mat.set_uniform("u_phase", params.phase);
            mat.set_uniform("u_flow_scale", [MAX_FLOW_PX / ATLAS_W, MAX_FLOW_PX / ATLAS_H]);
            mat.set_uniform("u_texel", [1.0 / ATLAS_W, 1.0 / ATLAS_H]);
            mat.set_uniform("u_ambient", params.ambient);
            mat.set_uniform("u_light", params.light);
            mat.set_uniform("u_fire", params.fire);
            mat.set_uniform("u_water", params.water);
            mat.set_uniform("u_corr", params.corr);
            mat.set_uniform("u_flash", params.flash);
            mat.set_uniform("u_rim_col", params.rim_col);
            mat.set_uniform("u_rim_str", params.rim_str);

            gl_use_material(mat);
            draw_texture_ex(
                &self.f0,
                x,
                y,
                params.tint,
                DrawTextureParams {
                    dest_size: Some(vec2(draw_size, draw_size)),
                    source: Some(id.src_rect()),
                    flip_x: params.flip_x,
                    ..Default::default()
                },
            );
            gl_use_default_material();
        } else {
            draw_texture_ex(
                &self.f0,
                x,
                y,
                params.tint,
                DrawTextureParams {
                    dest_size: Some(vec2(draw_size, draw_size)),
                    source: Some(id.src_rect()),
                    flip_x: params.flip_x,
                    ..Default::default()
                },
            );
        }
    }
}
