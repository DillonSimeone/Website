//! The windowed front-end.
//!
//! The terminal front-end draws glyphs into a grid and reads a keyboard. This one draws
//! sprites out of a single atlas and reads a mouse, and it owns no game rules of its own:
//! every click and every key resolves to the same `tui::In` the terminal sends, and the
//! world advances through the same `App::tick`. A run played in the window is a run the
//! headless tests can reproduce.
//!
//! The atlas is why this stays cheap. A board is a few hundred tiles; every tile is a quad
//! sampled from one 512x512 texture, so the whole picture is a handful of batched draws
//! rather than a few hundred texture binds.

use macroquad::prelude::*;

use std::sync::OnceLock;

use crate::atlas::{SpriteAtlas, SpriteDrawParams, SpriteId};
use crate::cards::CardKind;
use crate::hero::HeroClass;
use crate::items::Slot;
use crate::map::Site;
use crate::palette::Palette;
use crate::res::Resources;
use crate::stats::StatKey;
use crate::tui::{self, In};
use crate::world::{CampMode, DT, Phase, World};

// ---------------------------------------------------------------- geometry

/// Preferred window size. The board is authored in a 62x19 canvas and reprojected into
/// whatever the window gives it, so any size works; this is only a default.
const WIN_W: i32 = 1280;
const WIN_H: i32 = 720;

/// The terminal grid the borrowed cursor-stepping projection is calibrated for. Arrow keys
/// go through `App::press`, which steps the cursor over the character canvas, so the
/// window keeps a terminal-sized grid around for that one job.
const GRID_W: usize = 150;
const GRID_H: usize = 45;

const PANEL_W: f32 = 322.0;
const TOP_H: f32 = 42.0;
const CARD_W: f32 = 104.0;
const CARD_H: f32 = 128.0;
const CARD_GAP: f32 = 12.0;
const HAND_H: f32 = CARD_H + 52.0;

// ---------------------------------------------------------------- palette

const BG: Color = Color::new(0.055, 0.050, 0.070, 1.0);
const PANEL: Color = Color::new(0.100, 0.090, 0.115, 1.0);
const RAISE: Color = Color::new(0.145, 0.132, 0.165, 1.0);
const EDGE: Color = Color::new(0.235, 0.215, 0.275, 1.0);
const INK: Color = Color::new(0.910, 0.900, 0.930, 1.0);
const DIM: Color = Color::new(0.740, 0.730, 0.800, 1.0);
const GOLD: Color = Color::new(0.960, 0.790, 0.360, 1.0);
const BAD: Color = Color::new(0.860, 0.300, 0.300, 1.0);
const OK: Color = Color::new(0.430, 0.790, 0.460, 1.0);
const INFO: Color = Color::new(0.420, 0.630, 0.930, 1.0);
const PURE: Color = Color::new(1.0, 1.0, 1.0, 1.0);

// ---------------------------------------------------------------- shaders

const SHADER_VERT: &str = r#"#version 100
attribute vec3 position;
attribute vec2 texcoord;
attribute vec4 color0;

varying lowp vec2 uv;
varying lowp vec4 color;

uniform mat4 Model;
uniform mat4 Projection;

void main() {
    gl_Position = Projection * Model * vec4(position, 1);
    color = color0 / 255.0;
    uv = texcoord;
}
"#;

const VOID_FRAG: &str = r#"#version 100
precision mediump float;

varying vec2 uv;
varying vec4 color;

uniform float u_time;
uniform vec3 u_biome;
uniform vec2 u_cam;
uniform float u_zoom;
uniform vec2 u_board_size;

void main() {
    vec2 screen_off = (uv - vec2(0.5)) * u_board_size;
    vec2 world_g = u_cam + screen_off / max(u_zoom, 1.0);

    vec2 p = world_g * 0.45;
    float t = u_time * 0.22;
    float w1 = sin(p.x * 1.4 + t) * cos(p.y * 1.1 - t * 0.7);
    float w2 = sin((p.x + p.y) * 2.1 - t * 0.5) * cos((p.x - p.y) * 1.7 + t * 0.4);
    float mist = 0.5 + 0.25 * w1 + 0.25 * w2;

    vec2 centered = uv - vec2(0.5);
    float dist = length(centered);
    float vignette = smoothstep(0.92, 0.10, dist);

    // Crisp infinite 2D tile grid aligned with world_g cells (each tile centered on integer coords)
    vec2 cell_f = abs(fract(world_g + vec2(0.5)) - 0.5);
    float line = smoothstep(0.465, 0.50, max(cell_f.x, cell_f.y)) * 0.18;

    vec3 base_col = u_biome * 0.36;
    vec3 fog_col = u_biome * 1.15;
    vec3 col = mix(base_col, fog_col, mist * 0.58 * vignette) + (u_biome * 1.35 + vec3(0.06)) * line * vignette;
    gl_FragColor = vec4(col, 1.0);
}
"#;

const AURA_FRAG: &str = r#"#version 100
precision mediump float;

varying vec2 uv;
varying vec4 color;

uniform float u_time;
uniform float u_fire;
uniform float u_water;
uniform float u_corr;

void main() {
    vec2 p = uv - vec2(0.5);
    float d = length(p) * 2.0;
    float ring = smoothstep(1.0, 0.25, d);
    float pulse = 0.75 + 0.25 * sin(u_time * 3.5 - d * 6.0);

    vec3 col = vec3(0.0);
    float alpha = 0.0;

    if (u_fire > 0.05) {
        float flicker = 0.8 + 0.2 * sin(u_time * 8.0 + p.x * 12.0 + p.y * 9.0);
        col += vec3(1.0, 0.42, 0.12) * u_fire * flicker;
        alpha += u_fire * 0.45 * ring * pulse;
    }
    if (u_water > 0.05) {
        float ripple = 0.5 + 0.5 * sin(d * 14.0 - u_time * 4.0);
        col += vec3(0.20, 0.68, 0.95) * u_water * (0.6 + 0.4 * ripple);
        alpha += u_water * 0.40 * ring;
    }
    if (u_corr > 0.05) {
        col += vec3(0.68, 0.22, 0.85) * u_corr * pulse;
        alpha += u_corr * 0.42 * ring;
    }

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.75));
}
"#;

struct Shaders {
    void_bg: Option<Material>,
    tile_aura: Option<Material>,
}

impl Shaders {
    fn load() -> Self {
        let void_bg = load_material(
            ShaderSource::Glsl {
                vertex: SHADER_VERT,
                fragment: VOID_FRAG,
            },
            MaterialParams {
                uniforms: vec![
                    UniformDesc::new("u_time", UniformType::Float1),
                    UniformDesc::new("u_biome", UniformType::Float3),
                    UniformDesc::new("u_cam", UniformType::Float2),
                    UniformDesc::new("u_zoom", UniformType::Float1),
                    UniformDesc::new("u_board_size", UniformType::Float2),
                ],
                ..Default::default()
            },
        )
        .ok();

        let tile_aura = load_material(
            ShaderSource::Glsl {
                vertex: SHADER_VERT,
                fragment: AURA_FRAG,
            },
            MaterialParams {
                uniforms: vec![
                    UniformDesc::new("u_time", UniformType::Float1),
                    UniformDesc::new("u_fire", UniformType::Float1),
                    UniformDesc::new("u_water", UniformType::Float1),
                    UniformDesc::new("u_corr", UniformType::Float1),
                ],
                pipeline_params: PipelineParams {
                    color_blend: Some(miniquad::BlendState::new(
                        miniquad::Equation::Add,
                        miniquad::BlendFactor::Value(miniquad::BlendValue::SourceAlpha),
                        miniquad::BlendFactor::OneMinusValue(miniquad::BlendValue::SourceAlpha),
                    )),
                    ..Default::default()
                },
                ..Default::default()
            },
        )
        .ok();

        Shaders { void_bg, tile_aura }
    }
}

/// The simulation's palette, in RGB, so log lines keep their meaning in the window.
fn tint(p: Palette) -> Color {
    use Palette::*;
    match p {
        Default | White => INK,
        Black | DarkGrey | Grey => DIM,
        Red => BAD,
        LightRed => Color::new(1.0, 0.48, 0.44, 1.0),
        Green | LightGreen => OK,
        Yellow | Orange | Brown => GOLD,
        Blue | LightBlue => INFO,
        Magenta | Purple => Color::new(0.80, 0.45, 0.90, 1.0),
        Cyan => Color::new(0.45, 0.85, 0.90, 1.0),
    }
}

// ---------------------------------------------------------------- type
//
// The old front-end drew with macroquad's bundled 8-pixel bitmap font, which turns to
// mush at panel sizes and on high-DPI screens. One real typeface fixes that: VT323 is a
// pixel-terminal face bundled into the binary, so there is no asset path to get wrong.
// VT323 is a narrow face and reads smaller than the bitmap font at the same nominal
// size, so every layout size passes through `px` on its way to the rasteriser.

thread_local! {
    static FONT: OnceLock<Font> = OnceLock::new();
}

/// The bundled face. `Font` is an Arc over the GPU atlas, so handing out clones is cheap.
fn font() -> Font {
    FONT.with(|f| {
        f.get_or_init(|| {
            match macroquad::text::load_ttf_font_from_bytes(include_bytes!("../assets/VT323.ttf"))
            {
                Ok(f) => f,
                Err(e) => panic!("the bundled font failed to load: {e}"),
            }
        })
        .clone()
    })
}

/// Layout size -> rasteriser size. VT323's glyphs sit small in its em box, so the panel
/// sizes authored against the bitmap font need roughly half again as many pixels.
fn px(size: u16) -> u16 {
    ((size as f32) * 1.45).round() as u16
}

/// Width of `s` at layout size `size`, in pixels.
fn text_width(s: &str, size: u16) -> f32 {
    let f = font();
    measure_text(s, Some(&f), px(size), 1.0).width
}

// (Sprite rendering is handled by `crate::atlas::SpriteAtlas`.)

// ---------------------------------------------------------------- entry

/// Open the window and run until the player closes it or quits. This is blocking, like
/// the terminal front-end: there is one front-end per process.
pub fn launch(seed: u64) {
    macroquad::Window::from_config(window_conf(), play(seed));
}

/// Render a single GUI frame with `class` selected and the loop loaded, save to `path`, and exit.
pub fn screenshot(seed: u64, class: HeroClass, path: String) {
    macroquad::Window::from_config(window_conf(), play_screenshot(seed, class, path));
}

fn window_conf() -> Conf {
    Conf {
        window_title: "RustyHeroWalker".to_owned(),
        window_width: WIN_W,
        window_height: WIN_H,
        high_dpi: false,
        window_resizable: true,
        ..Default::default()
    }
}

async fn play(seed: u64) {
    let mut g = Gui::new(seed);
    while !g.app.done {
        g.step();
        next_frame().await;
    }
}

async fn play_screenshot(seed: u64, class: HeroClass, path: String) {
    let mut g = Gui::new(seed);
    g.app.start_run(class);
    // Warm up a couple of frames, then draw and read back before next_frame() swaps buffers.
    for _ in 0..2 {
        g.clock += 1.0 / 60.0;
        g.draw();
        next_frame().await;
    }
    g.clock += 1.0 / 60.0;
    g.draw();
    get_screen_data().export_png(&path);
}

// ---------------------------------------------------------------- state

/// A card being dragged out of the hand. `moved` separates a click (select) from a drag
/// (place), so a stray tap on a card does not plant it somewhere by accident.
struct Particle {
    pos: Vec2,
    vel: Vec2,
    age: f32,
    max_age: f32,
    size: f32,
    col: Color,
    world_space: bool,
}

struct ShockRing {
    grid_pos: Vec2,
    age: f32,
    max_age: f32,
    col: Color,
}

struct LootOrb {
    start: Vec2,
    target: Vec2,
    age: f32,
    max_age: f32,
    col: Color,
}

struct CardSpring {
    pos: Vec2,
    vel: Vec2,
    lift: f32,
    lift_vel: f32,
    rot: f32,
    rot_vel: f32,
    scale: f32,
    scale_vel: f32,
}

impl CardSpring {
    fn new(start: Vec2) -> Self {
        Self {
            pos: start,
            vel: Vec2::ZERO,
            lift: 0.0,
            lift_vel: 0.0,
            rot: 0.0,
            rot_vel: 0.0,
            scale: 1.0,
            scale_vel: 0.0,
        }
    }

    fn step(&mut self, dt: f32, target_pos: Vec2, target_lift: f32, target_rot: f32, target_scale: f32) {
        let k = 260.0;
        let d = 19.0;
        let f_pos = (target_pos - self.pos) * k - self.vel * d;
        self.vel += f_pos * dt;
        self.pos += self.vel * dt;

        let f_lift = (target_lift - self.lift) * k - self.lift_vel * d;
        self.lift_vel += f_lift * dt;
        self.lift += self.lift_vel * dt;

        let f_rot = (target_rot - self.rot) * (k * 0.9) - self.rot_vel * (d * 0.95);
        self.rot_vel += f_rot * dt;
        self.rot += self.rot_vel * dt;

        let f_sc = (target_scale - self.scale) * k - self.scale_vel * d;
        self.scale_vel += f_sc * dt;
        self.scale += self.scale_vel * dt;
    }
}

struct Drag {
    hand: usize,
    pos: Vec2,
    from: Vec2,
    moved: bool,
    vel_x: f32,
}

const BUILD_TABS: [(&str, [crate::base::BuildingKey; 4]); 3] = [
    (
        "CAMP",
        [
            crate::base::BuildingKey::Campfire,
            crate::base::BuildingKey::Kitchen,
            crate::base::BuildingKey::Garden,
            crate::base::BuildingKey::Brewery,
        ],
    ),
    (
        "FORGE",
        [
            crate::base::BuildingKey::Blacksmith,
            crate::base::BuildingKey::Forge,
            crate::base::BuildingKey::Workshop,
            crate::base::BuildingKey::Watchtower,
        ],
    ),
    (
        "ARCANE",
        [
            crate::base::BuildingKey::Library,
            crate::base::BuildingKey::Sanctum,
            crate::base::BuildingKey::Vault,
            crate::base::BuildingKey::Altar,
        ],
    ),
];

struct Gui {
    app: tui::App,
    white: Texture2D,
    atlas: SpriteAtlas,
    shaders: Shaders,
    /// Wall clock, for pulses and animations.
    clock: f32,
    /// Fixed-step accumulator for the expedition tick.
    acc: f32,
    drag: Option<Drag>,
    /// Grid cell `(gx, gy)` currently under the mouse cursor.
    hover_cell: Option<(i32, i32)>,
    /// Camera center in infinite 2D grid coordinates.
    cam: Vec2,
    /// Pixels per grid tile (zoom level).
    cam_zoom: f32,
    /// Whether the camera smoothly follows the hero.
    cam_follow: bool,
    /// Active camera pan drag anchor `(mouse_start, cam_start)`.
    pan_anchor: Option<(Vec2, Vec2)>,
    /// Smoothly interpolated biome tint RGB for background and UI accents.
    biome_tint: [f32; 3],
    /// Selected Camp Build tab (0 = CAMP, 1 = FORGE, 2 = ARCANE).
    build_tab: usize,
    /// Building currently selected for grid placement around the Campfire.
    placing_building: Option<crate::base::BuildingKey>,
    /// Building currently hovered in the Camp Build grid (for tooltip).
    hover_building: Option<crate::base::BuildingKey>,
    /// Card index selected by click (for highlight-to-place).
    selected_card_click: Option<usize>,
    /// Card index currently hovered in hand (for spring lift + rich tooltip).
    hover_card: Option<usize>,
    /// Smoothly animated vertical lift (pixels) per hand card slot.
    card_lifts: Vec<f32>,
    /// Character sheet open over the board.
    sheet: bool,
    /// How-to-play overlay, toggled with H.
    help: bool,
    /// FFXII-style Gambits editor overlay, toggled with G or button.
    gambits: bool,
    /// Emergency mid-loop Recall confirmation modal (prevents accidental teleport).
    confirm_recall: bool,
    /// Equipped slot (0..8) currently hovered in the sidebar.
    hover_equip: Option<usize>,
    /// Loot bag slot (0..10) currently hovered in the sidebar.
    hover_bag: Option<usize>,
    /// Underdamped spring physics per card in hand (fly-in, glide, fan rotation, scale).
    card_springs: Vec<CardSpring>,
    /// World & screen-space particles (embers, footsteps, placement bursts, battle sparks).
    particles: Vec<Particle>,
    /// Expanding placement shockwave rings in grid space.
    rings: Vec<ShockRing>,
    /// Newly placed/pushed tile spring-bounce timers (0..1).
    tile_pops: std::collections::HashMap<(i32, i32), f32>,
    /// Arcing loot orbs flying from kills to the top resource bar.
    loot_orbs: Vec<LootOrb>,
    /// Ambient particle spawn timer & last kill/hit counts for triggering FX.
    fx_timer: f32,
    last_kills: u32,
    /// Brief freeze-frame on heavy blows/crits while the struck monster flashes white & vibrates.
    hitstop: f32,
    /// True if the hitstop is vibrating the struck enemy (false = hero).
    hitstop_enemy: bool,
    /// Trailing ghost HP fractions for readable damage drain bars.
    hero_hp_ghost: f32,
    enemy_hp_ghosts: [f32; 3],
    /// Tracks seen battle hits to fire hitstop + spark bursts exactly once per blow.
    last_battle_hit_text: String,
}

impl Gui {
    fn new(seed: u64) -> Gui {
        Gui {
            app: tui::App::new(seed, GRID_W, GRID_H),
            white: Texture2D::from_rgba8(1, 1, &[255, 255, 255, 255]),
            atlas: SpriteAtlas::load(),
            shaders: Shaders::load(),
            clock: 0.0,
            acc: 0.0,
            drag: None,
            hover_cell: None,
            cam: Vec2::new(2.0, 1.5),
            cam_zoom: 62.0,
            cam_follow: true,
            pan_anchor: None,
            biome_tint: [0.14, 0.11, 0.22],
            build_tab: 0,
            placing_building: None,
            hover_building: None,
            selected_card_click: None,
            hover_card: None,
            card_lifts: Vec::new(),
            sheet: false,
            help: false,
            gambits: false,
            confirm_recall: false,
            hover_equip: None,
            hover_bag: None,
            card_springs: Vec::new(),
            particles: Vec::new(),
            rings: Vec::new(),
            tile_pops: std::collections::HashMap::new(),
            loot_orbs: Vec::new(),
            fx_timer: 0.0,
            last_kills: 0,
            hitstop: 0.0,
            hitstop_enemy: true,
            hero_hp_ghost: 1.0,
            enemy_hp_ghosts: [1.0; 3],
            last_battle_hit_text: String::new(),
        }
    }

    fn spawn_place_fx(&mut self, gx: i32, gy: i32, col: Color) {
        self.tile_pops.insert((gx, gy), 0.0);
        self.rings.push(ShockRing {
            grid_pos: Vec2::new(gx as f32, gy as f32),
            age: 0.0,
            max_age: 0.45,
            col,
        });
        for i in 0..14 {
            let ang = (i as f32 / 14.0) * std::f32::consts::TAU + self.clock;
            let spd = 1.4 + ((i * 7) % 5) as f32 * 0.35;
            self.particles.push(Particle {
                pos: Vec2::new(gx as f32, gy as f32),
                vel: Vec2::new(ang.cos() * spd, ang.sin() * spd),
                age: 0.0,
                max_age: 0.42 + ((i * 3) % 4) as f32 * 0.06,
                size: 3.2,
                col,
                world_space: true,
            });
        }
    }

    fn update_fx(&mut self, dt: f32) {
        // Age particles, rings, tile pops, loot orbs.
        for p in &mut self.particles {
            p.age += dt;
            p.pos += p.vel * dt;
            p.vel *= 1.0 - (dt * 2.4).min(0.5);
        }
        self.particles.retain(|p| p.age < p.max_age);
        for r in &mut self.rings {
            r.age += dt;
        }
        self.rings.retain(|r| r.age < r.max_age);
        self.tile_pops.retain(|_, age| {
            *age += dt * 3.4;
            *age < 1.0
        });
        for o in &mut self.loot_orbs {
            o.age += dt;
        }
        self.loot_orbs.retain(|o| o.age < o.max_age);

        let v = self.view();
        let (camp_g, hero_g, walking, kills, hand_n) = match self.app.world.as_ref() {
            Some(w) => {
                let cg = w
                    .map
                    .nodes
                    .get(w.map.campfire as usize)
                    .map(|n| Vec2::new(n.gx as f32, n.gy as f32));
                let hg = self.hero_grid_pos(w);
                let wk = w.phase == Phase::Expedition && !w.paused && !w.in_battle();
                (cg, hg, wk, w.run.kills, w.deck.hand.len())
            }
            None => return,
        };

        // Smooth underdamped springs for card hand (fly-in, glide, neighbor parting, fan rotation, hover scale).
        let target_rects = self.card_rects(hand_n);
        if self.card_springs.len() > hand_n {
            self.card_springs.truncate(hand_n);
        }
        while self.card_springs.len() < hand_n {
            self.card_springs.push(CardSpring::new(Vec2::new(v.hand.x + v.hand.w + 90.0, v.hand.y + 40.0)));
        }
        self.card_lifts.resize(hand_n, 0.0);
        let mid = (hand_n as f32 - 1.0) * 0.5;
        for i in 0..hand_n {
            let mut tx = target_rects[i].x;
            if let Some(hc) = self.hover_card {
                if i < hc {
                    tx -= 10.0;
                } else if i > hc {
                    tx += 10.0;
                }
            }
            let fan_dip = (i as f32 - mid).abs() * 2.8;
            let ty = target_rects[i].y + fan_dip;
            let hovered = self.hover_card == Some(i);
            let selected = self.selected_card_click == Some(i);
            let target_lift = if hovered { 18.0 } else if selected { 10.0 } else { 0.0 };
            let target_rot = if hovered { 0.0 } else { (i as f32 - mid) * 0.042 };
            let target_scale = if hovered { 1.08 } else if selected { 1.03 } else { 1.0 };
            self.card_springs[i].step(dt, Vec2::new(tx, ty), target_lift, target_rot, target_scale);
            self.card_lifts[i] = self.card_springs[i].lift;
        }

        // Hitstop decay, trailing ghost HP bars, and battle impact spark bursts!
        if self.hitstop > 0.0 {
            self.hitstop = (self.hitstop - dt).max(0.0);
        }
        if let Some(w) = self.app.world.as_ref() {
            let h_frac = w.hero.life_frac();
            if h_frac < self.hero_hp_ghost {
                self.hero_hp_ghost = (self.hero_hp_ghost - dt * 0.55).max(h_frac);
            } else {
                self.hero_hp_ghost = h_frac;
            }
            for (ei, e) in w
                .enemies
                .iter()
                .filter(|e| e.alive && !e.ally && e.node == w.hero.node)
                .take(3)
                .enumerate()
            {
                let ef = e.life_frac();
                if ef < self.enemy_hp_ghosts[ei] {
                    self.enemy_hp_ghosts[ei] = (self.enemy_hp_ghosts[ei] - dt * 0.55).max(ef);
                } else {
                    self.enemy_hp_ghosts[ei] = ef;
                }
            }
            if w.in_battle() {
                if let Some(latest) = w.battle.hits.last() {
                    let key = format!("{}:{}:{}", w.battle.hits.len(), latest.text, latest.is_hero_target);
                    if latest.age < 0.08 && key != self.last_battle_hit_text {
                        self.last_battle_hit_text = key;
                        let is_crit = latest.text.ends_with('!');
                        let is_dmg = latest.text.chars().any(|c| c.is_ascii_digit());
                        if is_dmg {
                            self.hitstop = if is_crit { 0.085 } else { 0.048 };
                            self.hitstop_enemy = !latest.is_hero_target;
                            // Spawn crisp screen-space battle impact sparks!
                            let bw = (v.board.w * 0.84).clamp(600.0, 840.0);
                            let bh = 286.0;
                            let bx = v.board.x + (v.board.w - bw) * 0.5;
                            let by = v.board.y + (v.board.h - bh) * 0.5;
                            let log_w = (bw * 0.30).clamp(190.0, 240.0);
                            let side_w = (bw - log_w - 56.0) * 0.5;
                            let cx = if latest.is_hero_target {
                                bx + 48.0
                            } else {
                                bx + 18.0 + side_w + log_w + 44.0
                            };
                            let cy = by + 78.0;
                            let scol = if is_crit { GOLD } else if latest.is_hero_target { BAD } else { PURE };
                            for sp in 0..(if is_crit { 14 } else { 8 }) {
                                let ang = (sp as f32 / 14.0) * std::f32::consts::TAU + self.clock * 3.0;
                                let spd = if is_crit { 190.0 } else { 130.0 } + ((sp * 19) % 70) as f32;
                                self.particles.push(Particle {
                                    pos: Vec2::new(cx, cy),
                                    vel: Vec2::new(ang.cos() * spd, ang.sin() * spd),
                                    age: 0.0,
                                    max_age: 0.28 + ((sp * 5) % 4) as f32 * 0.04,
                                    size: if is_crit { 3.8 } else { 2.8 },
                                    col: scol,
                                    world_space: false,
                                });
                            }
                        }
                    }
                }
            } else {
                self.enemy_hp_ghosts = [1.0; 3];
            }
        }

        // Spawn arcing loot orbs when enemies are slain!
        if kills > self.last_kills {
            let start = self.grid_to_screen(&v, hero_g.x, hero_g.y);
            for k in 0..4 {
                self.loot_orbs.push(LootOrb {
                    start: start + Vec2::new((k as f32 - 1.5) * 8.0, -6.0),
                    target: Vec2::new(380.0 + k as f32 * 38.0, 20.0),
                    age: 0.0,
                    max_age: 0.55 + k as f32 * 0.08,
                    col: if k % 2 == 0 { GOLD } else { OK },
                });
            }
        }
        self.last_kills = kills;

        // Ambient campfire embers & hero footstep dust.
        self.fx_timer += dt;
        if self.fx_timer >= 0.14 {
            self.fx_timer = 0.0;
            if let Some(cg) = camp_g {
                let jitter = ((self.clock * 17.3).sin()) * 0.28;
                self.particles.push(Particle {
                    pos: cg + Vec2::new(jitter, -0.1),
                    vel: Vec2::new(jitter * 0.6, -0.95),
                    age: 0.0,
                    max_age: 1.1,
                    size: 2.8,
                    col: Color::new(1.0, 0.66, 0.22, 0.9),
                    world_space: true,
                });
            }
            if walking {
                let jx = (self.clock * 23.0).cos() * 0.14;
                self.particles.push(Particle {
                    pos: hero_g + Vec2::new(jx, 0.25),
                    vel: Vec2::new(-jx * 0.5, -0.25),
                    age: 0.0,
                    max_age: 0.45,
                    size: 2.5,
                    col: Color::new(0.75, 0.72, 0.82, 0.55),
                    world_space: true,
                });
            }
        }
    }

    fn step(&mut self) {
        let dt = get_frame_time().min(0.1);
        self.clock += dt;
        self.input();
        self.keys();
        self.sim();
        self.update_camera_and_biome(dt);
        self.update_fx(dt);
        self.draw();
    }

    fn hero_grid_pos(&self, w: &World) -> Vec2 {
        let cur = w.map.nodes.get(w.hero.node as usize);
        let a = cur.map_or(Vec2::ZERO, |n| Vec2::new(n.gx as f32, n.gy as f32));
        let speed = crate::world::BASE_SPEED * (w.hero.stats().get(StatKey::Speed) as f32 / 100.0);
        let ht = if w.in_battle() || w.paused || w.phase != Phase::Expedition {
            w.hero.t
        } else {
            (w.hero.t + speed * self.acc).min(1.0)
        };
        match w.hero.next.and_then(|nid| w.map.nodes.get(nid as usize)) {
            Some(b) => a.lerp(Vec2::new(b.gx as f32, b.gy as f32), ht.clamp(0.0, 1.0)),
            None => a,
        }
    }

    fn target_biome_tint(&self, w: &World) -> [f32; 3] {
        let Some(node) = w.map.nodes.get(w.hero.node as usize) else {
            return [0.14, 0.11, 0.22];
        };
        // Inspect the hero's current tile and orthogonal neighbors to pick the dominant biome mood.
        let mut kinds: Vec<CardKind> = Vec::new();
        if let Some(k) = node.kind() {
            kinds.push(k);
        }
        for nb in crate::map::Map::ortho_neighbors(node.gx, node.gy) {
            if let Some(crate::map::GridCell::Terrain { kind, .. }) = w.map.grid.get(&nb) {
                kinds.push(*kind);
            }
        }
        if kinds.is_empty() {
            if node.is_campfire() {
                return [0.24, 0.14, 0.10];
            }
            return [0.14, 0.11, 0.22];
        }
        let mut acc = [0.0f32; 3];
        for k in &kinds {
            let c = match k {
                CardKind::Forest | CardKind::AncientGrove | CardKind::Meadow | CardKind::LumberMill | CardKind::Farm => [0.09, 0.24, 0.13],
                CardKind::Swamp | CardKind::Thorns => [0.11, 0.20, 0.14],
                CardKind::Volcano | CardKind::LavaField | CardKind::Desert => [0.28, 0.12, 0.08],
                CardKind::River | CardKind::Glacier | CardKind::Oasis => [0.09, 0.19, 0.29],
                CardKind::BurialGround | CardKind::Necropolis | CardKind::Ruins | CardKind::Obelisk | CardKind::MageTower => [0.21, 0.10, 0.27],
                CardKind::Mountain | CardKind::MountainPeak => [0.16, 0.17, 0.24],
                _ => [0.20, 0.16, 0.14],
            };
            acc[0] += c[0];
            acc[1] += c[1];
            acc[2] += c[2];
        }
        let n = kinds.len() as f32;
        [acc[0] / n, acc[1] / n, acc[2] / n]
    }

    fn update_camera_and_biome(&mut self, dt: f32) {
        let Some(w) = self.app.world.as_ref() else { return };
        if self.cam_follow {
            let target = if w.phase == Phase::Base {
                // Center slightly on the small loop around campfire during camp view.
                let mut sum = Vec2::ZERO;
                let n = w.map.nodes.len().max(1) as f32;
                for nd in &w.map.nodes {
                    sum += Vec2::new(nd.gx as f32, nd.gy as f32);
                }
                sum / n
            } else {
                self.hero_grid_pos(w)
            };
            let k = (dt * 5.0).clamp(0.0, 1.0);
            self.cam = self.cam.lerp(target, k);
        }
        let tb = self.target_biome_tint(w);
        let bk = (dt * 2.5).clamp(0.0, 1.0);
        for i in 0..3 {
            self.biome_tint[i] += (tb[i] - self.biome_tint[i]) * bk;
        }
    }

    fn grid_to_screen(&self, v: &View, gx: f32, gy: f32) -> Vec2 {
        Vec2::new(
            v.board.x + v.board.w * 0.5 + (gx - self.cam.x) * self.cam_zoom,
            v.board.y + v.board.h * 0.5 + (gy - self.cam.y) * self.cam_zoom,
        )
    }

    fn screen_to_grid(&self, v: &View, p: Vec2) -> (i32, i32) {
        let gx = ((p.x - (v.board.x + v.board.w * 0.5)) / self.cam_zoom + self.cam.x).round() as i32;
        let gy = ((p.y - (v.board.y + v.board.h * 0.5)) / self.cam_zoom + self.cam.y).round() as i32;
        (gx, gy)
    }
}

// ---------------------------------------------------------------- input

/// Keys that mean the same thing here as in the terminal. Everything else in the window
/// (drag, hover, the character sheet) is presentation and never becomes an `In`.
const KEYS: &[(KeyCode, In)] = &[
    (KeyCode::Up, In::Up),
    (KeyCode::Down, In::Down),
    (KeyCode::Left, In::Left),
    (KeyCode::Right, In::Right),
    (KeyCode::Enter, In::Enter),
    (KeyCode::KpEnter, In::Enter),
    (KeyCode::Escape, In::Esc),
    (KeyCode::Tab, In::Tab),
    (KeyCode::Space, In::Space),
    (KeyCode::P, In::Char('p')),
    (KeyCode::R, In::Char('r')),
    (KeyCode::E, In::Char('e')),
    (KeyCode::X, In::Char('x')),
    (KeyCode::Q, In::Char('q')),
    (KeyCode::Key1, In::Char('1')),
    (KeyCode::Key2, In::Char('2')),
    (KeyCode::Key3, In::Char('3')),
    (KeyCode::Key4, In::Char('4')),
    (KeyCode::Key5, In::Char('5')),
    (KeyCode::Key6, In::Char('6')),
    (KeyCode::Key7, In::Char('7')),
    (KeyCode::Key8, In::Char('8')),
    (KeyCode::Key9, In::Char('9')),
];

fn inside(r: Rect, p: Vec2) -> bool {
    p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h
}

impl Gui {
    fn speed_btn_rect(&self) -> Rect {
        let board_w = screen_width() - PANEL_W;
        Rect { x: board_w - 380.0, y: 7.0, w: 46.0, h: 28.0 }
    }

    fn gambit_btn_rect(&self) -> Rect {
        let board_w = screen_width() - PANEL_W;
        Rect { x: board_w - 328.0, y: 7.0, w: 72.0, h: 28.0 }
    }

    fn cam_btn_rect(&self) -> Rect {
        let board_w = screen_width() - PANEL_W;
        Rect { x: board_w - 250.0, y: 7.0, w: 48.0, h: 28.0 }
    }

    fn retreat_btn_rect(&self) -> Rect {
        let board_w = screen_width() - PANEL_W;
        Rect { x: board_w - 468.0, y: 7.0, w: 84.0, h: 28.0 }
    }

    fn equip_slot_rects(&self, w: &World, v: &View) -> [Rect; 8] {
        let x = v.panel.x + 14.0;
        let pw = v.panel.w - 28.0;
        let has_mana = w.hero.stats().get(StatKey::ManaMax) > 0;
        let y0 = v.panel.y + 10.0 + 48.0 + 17.0 + if has_mana { 15.0 } else { 0.0 } + 18.0;
        let slot_w = (pw - 18.0) / 4.0;
        let slot_h = 38.0;
        std::array::from_fn(|i| {
            let col_i = (i % 4) as f32;
            let row_i = (i / 4) as f32;
            Rect {
                x: x + col_i * (slot_w + 6.0),
                y: y0 + row_i * (slot_h + 4.0),
                w: slot_w,
                h: slot_h,
            }
        })
    }

    fn bag_slot_rects(&self, v: &View) -> [Rect; 10] {
        let x = v.panel.x + 14.0;
        let pw = v.panel.w - 28.0;
        let log_h = 104.0;
        let bag_y0 = v.panel.y + v.panel.h - log_h - 94.0;
        let sw = (pw - 20.0) / 5.0;
        let sh = 32.0;
        std::array::from_fn(|i| {
            let col = (i % 5) as f32;
            let row = (i / 5) as f32;
            Rect {
                x: x + col * (sw + 5.0),
                y: bag_y0 + row * (sh + 4.0),
                w: sw,
                h: sh,
            }
        })
    }

    fn build_tab_rects(&self, v: &View, y0: f32) -> [Rect; 3] {
        let x = v.panel.x + 14.0;
        let pw = v.panel.w - 28.0;
        let tw = (pw - 8.0) / 3.0;
        [
            Rect { x, y: y0, w: tw, h: 24.0 },
            Rect { x: x + tw + 4.0, y: y0, w: tw, h: 24.0 },
            Rect { x: x + (tw + 4.0) * 2.0, y: y0, w: tw, h: 24.0 },
        ]
    }

    fn build_icon_rects(&self, v: &View, y0: f32) -> [Rect; 4] {
        let x = v.panel.x + 14.0;
        let pw = v.panel.w - 28.0;
        let cw = (pw - 8.0) * 0.5;
        let ch = 60.0;
        let iy = y0 + 30.0;
        [
            Rect { x, y: iy, w: cw, h: ch },
            Rect { x: x + cw + 8.0, y: iy, w: cw, h: ch },
            Rect { x, y: iy + ch + 8.0, w: cw, h: ch },
            Rect { x: x + cw + 8.0, y: iy + ch + 8.0, w: cw, h: ch },
        ]
    }

    fn shatter_btn_rect(&self, v: &View, y0: f32) -> Rect {
        let x = v.panel.x + 14.0;
        let pw = v.panel.w - 28.0;
        Rect { x, y: y0 + 170.0, w: pw, h: 30.0 }
    }

    fn input(&mut self) {
        let (mx, my) = mouse_position();
        let m = Vec2::new(mx, my);
        let v = self.view();
        self.hover_building = None;
        self.hover_equip = None;
        self.hover_bag = None;

        if self.confirm_recall {
            self.hover_cell = None;
            self.drag = None;
            if is_mouse_button_pressed(MouseButton::Left) {
                let sw = screen_width();
                let sh = screen_height();
                let (bw, bh) = (400.0, 156.0);
                let (x, y) = ((sw - bw) * 0.5, (sh - bh) * 0.5);
                let yes_r = Rect { x: x + 28.0, y: y + bh - 44.0, w: 162.0, h: 30.0 };
                let no_r = Rect { x: x + bw - 190.0, y: y + bh - 44.0, w: 162.0, h: 30.0 };
                if inside(yes_r, m) {
                    self.confirm_recall = false;
                    if let Some(w) = self.app.world.as_mut() {
                        w.retreating = false;
                        w.end_expedition(false, true);
                    }
                } else if inside(no_r, m) || !inside(Rect { x, y, w: bw, h: bh }, m) {
                    self.confirm_recall = false;
                }
            }
            return;
        }

        if self.sheet {
            self.hover_cell = None;
            self.drag = None;
            return;
        }
        if self.help {
            if is_mouse_button_pressed(MouseButton::Left) {
                self.help = false;
            }
            self.hover_cell = None;
            self.drag = None;
            return;
        }
        if self.gambits {
            self.hover_cell = None;
            self.drag = None;
            if is_mouse_button_pressed(MouseButton::Left) {
                self.gambit_click(m);
            }
            return;
        }

        // Mouse wheel zooms the infinite 2D grid camera.
        let (_, wy) = mouse_wheel();
        if wy.abs() > 0.01 && inside(v.board, m) {
            self.cam_zoom = (self.cam_zoom + wy * 6.0).clamp(36.0, 92.0);
        }

        let hand_n = self.app.world.as_ref().map_or(0, |w| w.deck.hand.len());
        let cards = self.card_rects(hand_n);
        // Hit-test union of resting + lifted card rect so top-edge hover never jitters!
        self.hover_card = cards.iter().enumerate().rev().find_map(|(i, r)| {
            let lift = self.card_lifts.get(i).copied().unwrap_or(0.0).max(0.0);
            let hit_r = Rect { x: r.x, y: r.y - lift, w: r.w, h: r.h + lift };
            if inside(hit_r, m) { Some(i) } else { None }
        });

        let live = matches!(
            self.app.world.as_ref().map(|w| w.phase),
            Some(Phase::Base) | Some(Phase::Expedition)
        );
        self.hover_cell = if live && inside(v.board, m) {
            Some(self.screen_to_grid(&v, m))
        } else {
            None
        };

        // Track hovered building icon, equipped slots, and Loot Bag slots in sidebar.
        if let Some(w) = self.app.world.as_ref() {
            if w.phase == Phase::Base {
                let y0 = Self::build_rows_y0(w, &v) - 18.0;
                let rects = self.build_icon_rects(&v, y0);
                let keys = BUILD_TABS[self.build_tab % 3].1;
                for (i, r) in rects.iter().enumerate() {
                    if inside(*r, m) {
                        self.hover_building = Some(keys[i]);
                    }
                }
            }
            if matches!(w.phase, Phase::Base | Phase::Expedition) {
                for (i, r) in self.equip_slot_rects(w, &v).iter().enumerate() {
                    if inside(*r, m) {
                        self.hover_equip = Some(i);
                    }
                }
                for (i, r) in self.bag_slot_rects(&v).iter().enumerate() {
                    if i < w.hero.inventory.len() && inside(*r, m) {
                        self.hover_bag = Some(i);
                    }
                }
            }
        }

        // Left-click equips/swaps a Loot Bag item; Right-click salvages it.
        if let Some(bi) = self.hover_bag {
            if is_mouse_button_pressed(MouseButton::Left) {
                if let Some(w) = self.app.world.as_mut() {
                    w.equip_carried(bi);
                }
                return;
            }
            if is_mouse_button_pressed(MouseButton::Right) {
                if let Some(w) = self.app.world.as_mut() {
                    w.salvage_carried(bi);
                }
                return;
            }
        }

        // Right-mouse drag pans the camera smoothly.
        if is_mouse_button_pressed(MouseButton::Right) {
            if self.placing_building.is_some() || self.selected_card_click.is_some() {
                self.placing_building = None;
                self.selected_card_click = None;
            } else if live && inside(v.board, m) {
                self.pan_anchor = Some((m, self.cam));
                self.cam_follow = false;
            }
        }
        if is_mouse_button_down(MouseButton::Right) {
            if let Some((start_m, start_c)) = self.pan_anchor {
                let delta = (m - start_m) / self.cam_zoom;
                self.cam = start_c - delta;
            }
        }
        if is_mouse_button_released(MouseButton::Right) {
            self.pan_anchor = None;
        }

        if is_mouse_button_pressed(MouseButton::Left) && self.overlay_click(m) {
            return;
        }

        // Top bar buttons (Speed 1x/2x/3x, Gambits, Camera Follow, Retreat).
        if live && is_mouse_button_pressed(MouseButton::Left) {
            if inside(self.speed_btn_rect(), m) {
                if let Some(w) = self.app.world.as_mut() {
                    w.speed_mult = if w.speed_mult < 1.5 {
                        2.0
                    } else if w.speed_mult < 2.5 {
                        3.0
                    } else {
                        1.0
                    };
                }
                return;
            }
            if inside(self.gambit_btn_rect(), m) {
                self.gambits = true;
                return;
            }
            if inside(self.cam_btn_rect(), m) {
                self.cam_follow = true;
                return;
            }
            if self.app.world.as_ref().map_or(false, |w| w.phase == Phase::Expedition)
                && inside(self.retreat_btn_rect(), m)
            {
                self.trigger_retreat_action();
                return;
            }
        }

        // Camp controls: Begin Expedition, Build Tabs, Build Icon Grid, Shatter World.
        if let Some(w) = self.app.world.as_ref() {
            if w.phase == Phase::Base && is_mouse_button_pressed(MouseButton::Left) {
                if inside(self.begin_btn_rect(&v), m) {
                    self.placing_building = None;
                    self.selected_card_click = None;
                    self.app.press(In::Char('e'));
                    return;
                }
                let y0 = Self::build_rows_y0(w, &v) - 18.0;
                for (ti, tr) in self.build_tab_rects(&v, y0).iter().enumerate() {
                    if inside(*tr, m) {
                        self.build_tab = ti;
                        return;
                    }
                }
                let keys = BUILD_TABS[self.build_tab % 3].1;
                for (bi, br) in self.build_icon_rects(&v, y0).iter().enumerate() {
                    if inside(*br, m) {
                        let key = keys[bi];
                        let already_built = key == crate::base::BuildingKey::Campfire || w.base.level(key) > 0;
                        let can_build = w.base.can_build(key, &w.bank);
                        if can_build {
                            if already_built {
                                if let Some(wm) = self.app.world.as_mut() {
                                    wm.build(key);
                                }
                            } else {
                                self.placing_building = Some(key);
                                self.selected_card_click = None;
                            }
                        } else if let Some(wm) = self.app.world.as_mut() {
                            wm.log(format!("Need more resources for {}.", key.def().name), Palette::Red);
                        }
                        return;
                    }
                }
                if inside(self.shatter_btn_rect(&v, y0), m) {
                    self.placing_building = None;
                    self.selected_card_click = None;
                    if let Some(wm) = self.app.world.as_mut() {
                        wm.shatter_world();
                    }
                    return;
                }
            }
        }

        if is_mouse_button_pressed(MouseButton::Left) {
            if let Some(i) = cards.iter().position(|r| inside(*r, m)) {
                self.placing_building = None;
                self.selected_card_click = Some(i);
                self.select_card(i);
                self.drag = Some(Drag { hand: i, pos: m, from: m, moved: false, vel_x: 0.0 });
            } else if let Some((gx, gy)) = self.hover_cell {
                // 1. Placing a selected Camp Building onto a highlighted camp grid cell.
                if let Some(bkey) = self.placing_building {
                    let placed = self
                        .app
                        .world
                        .as_mut()
                        .map_or(false, |w| w.build_at_grid(bkey, gx, gy));
                    if placed {
                        self.placing_building = None;
                        self.spawn_place_fx(gx, gy, GOLD);
                    }
                    return;
                }
                // 2. Placing a click-selected card onto a valid road or outward grid cell.
                if let Some(hand_idx) = self.selected_card_click {
                    let placed = self.try_place_card_at_cell(hand_idx, gx, gy);
                    if placed {
                        self.selected_card_click = None;
                        self.spawn_place_fx(gx, gy, OK);
                        return;
                    }
                }
                // 3. Otherwise start left-drag pan on empty board.
                self.pan_anchor = Some((m, self.cam));
                self.cam_follow = false;
            }
        }

        if is_mouse_button_down(MouseButton::Left) {
            if let Some(d) = self.drag.as_mut() {
                d.vel_x = d.vel_x * 0.72 + (m.x - d.pos.x) * 0.28;
                d.pos = m;
                if (m - d.from).length() > 6.0 {
                    d.moved = true;
                }
            } else if let Some((start_m, start_c)) = self.pan_anchor {
                let delta = (m - start_m) / self.cam_zoom;
                self.cam = start_c - delta;
            }
        }
        if is_mouse_button_released(MouseButton::Left) {
            self.pan_anchor = None;
            if let Some(d) = self.drag.take() {
                if d.moved {
                    if let Some((gx, gy)) = self.hover_cell {
                        if self.try_place_card_at_cell(d.hand, gx, gy) {
                            self.selected_card_click = None;
                            self.spawn_place_fx(gx, gy, OK);
                        }
                    }
                }
            }
        }
    }

    fn try_place_card_at_cell(&mut self, hand_idx: usize, gx: i32, gy: i32) -> bool {
        let Some(w) = self.app.world.as_mut() else { return false };
        let Some(&kind) = w.deck.hand.get(hand_idx) else { return false };
        if let Some(crate::map::GridCell::Road(node_id)) = w.map.grid.get(&(gx, gy)).copied() {
            match w.place_card(hand_idx, node_id) {
                Ok(()) => true,
                Err(msg) => {
                    w.log(msg, Palette::Red);
                    false
                }
            }
        } else if kind != CardKind::Road {
            match w.place_card_on_grid(hand_idx, gx, gy) {
                Ok(()) => true,
                Err(msg) => {
                    w.log(msg, Palette::Red);
                    false
                }
            }
        } else {
            w.log("Place Road cards on an existing road tile to expand outward.", Palette::Yellow);
            false
        }
    }

    fn gambit_click(&mut self, m: Vec2) {
        let sw = screen_width();
        let sh = screen_height();
        let bw = 540.0;
        let bh = 360.0;
        let x = (sw - bw) * 0.5;
        let y = (sh - bh) * 0.5;
        let modal = Rect { x, y, w: bw, h: bh };
        if !inside(modal, m) {
            self.gambits = false;
            return;
        }
        let Some(w) = self.app.world.as_mut() else { return };
        // Row 0: Potion gambit condition pill.
        let pot_pill = Rect { x: x + bw - 210.0, y: y + 66.0, w: 184.0, h: 28.0 };
        if inside(pot_pill, m) {
            w.hero.cycle_potion_gambit();
            return;
        }
        // Ability rows
        let n = w.hero.abilities.len();
        for i in 0..n {
            let ry = y + 114.0 + i as f32 * 44.0;
            let up_r = Rect { x: x + 20.0, y: ry, w: 28.0, h: 28.0 };
            let dn_r = Rect { x: x + 52.0, y: ry, w: 28.0, h: 28.0 };
            let pill_r = Rect { x: x + bw - 210.0, y: ry, w: 184.0, h: 28.0 };
            if inside(up_r, m) {
                w.hero.move_gambit(i, true);
                return;
            }
            if inside(dn_r, m) {
                w.hero.move_gambit(i, false);
                return;
            }
            if inside(pill_r, m) {
                w.hero.cycle_gambit(i);
                return;
            }
        }
        // Close button
        let close_r = Rect { x: x + bw - 96.0, y: y + bh - 42.0, w: 76.0, h: 28.0 };
        if inside(close_r, m) {
            self.gambits = false;
        }
    }

    /// Clicks on a screen that is not the board. Each one is resolved to the intent the
    /// keyboard would send, so an overlay never implements a rule of its own.
    fn overlay_click(&mut self, m: Vec2) -> bool {
        let sw = screen_width();
        let sh = screen_height();
        enum Hit {
            Class(usize),
            Boon(usize),
            Over,
        }
        let hit = match &self.app.world {
            None => self
                .class_rects(sw, sh)
                .iter()
                .position(|r| inside(*r, m))
                .map(Hit::Class),
            Some(w) => match w.phase {
                Phase::BoonChoice => self
                    .boon_rects(sw, sh, w.pending_boons.len())
                    .iter()
                    .position(|r| inside(*r, m))
                    .map(Hit::Boon),
                Phase::GameOver | Phase::Victory => Some(Hit::Over),
                _ => None,
            },
        };
        match hit {
            Some(Hit::Class(i)) => {
                let n = HeroClass::ALL.len();
                let steps = (i + n - self.app.chosen % n) % n;
                for _ in 0..steps {
                    self.app.press(In::Right);
                }
                self.app.press(In::Enter);
                true
            }
            Some(Hit::Boon(i)) => {
                self.app.press(In::Char((b'1' + i as u8) as char));
                true
            }
            Some(Hit::Over) => {
                self.app.press(In::Enter);
                true
            }
            None => false,
        }
    }

    fn trigger_retreat_action(&mut self) {
        let Some(w) = self.app.world.as_mut() else { return };
        if w.phase != Phase::Expedition {
            return;
        }
        if w.hero.node == w.map.campfire {
            w.retreating = false;
            w.end_expedition(false, true);
        } else if !w.retreating {
            w.retreating = true;
            w.log(
                "Heading back to Campfire (will stop smoothly with 100% loot). Press X again to Emergency Recall.",
                Palette::Yellow,
            );
        } else {
            self.confirm_recall = true;
        }
    }

    fn keys(&mut self) {
        if self.confirm_recall {
            if is_key_pressed(KeyCode::Escape) {
                self.confirm_recall = false;
            } else if is_key_pressed(KeyCode::Enter) {
                self.confirm_recall = false;
                if let Some(w) = self.app.world.as_mut() {
                    w.retreating = false;
                    w.end_expedition(false, true);
                }
            }
            return;
        }
        if is_key_pressed(KeyCode::X) {
            self.trigger_retreat_action();
            return;
        }
        if is_key_pressed(KeyCode::G) {
            self.gambits = !self.gambits;
            return;
        }
        if self.gambits && is_key_pressed(KeyCode::Escape) {
            self.gambits = false;
            return;
        }
        if is_key_pressed(KeyCode::F) {
            self.cam_follow = true;
            return;
        }
        if is_key_pressed(KeyCode::C) {
            self.sheet = !self.sheet;
            return;
        }
        if self.sheet && is_key_pressed(KeyCode::Escape) {
            self.sheet = false;
            return;
        }
        if is_key_pressed(KeyCode::H) {
            self.help = !self.help;
            return;
        }
        if self.help && is_key_pressed(KeyCode::Escape) {
            self.help = false;
            return;
        }
        if is_key_pressed(KeyCode::Escape) && (self.placing_building.is_some() || self.selected_card_click.is_some()) {
            self.placing_building = None;
            self.selected_card_click = None;
            return;
        }
        if self.gambits {
            return;
        }
        for &(code, key) in KEYS {
            if is_key_pressed(code) {
                self.app.press(key);
            }
        }
    }

    /// Advance the simulation. Freezes completely during hitstop while visuals vibrate/flash.
    fn sim(&mut self) {
        if self.hitstop > 0.0 {
            return;
        }
        let (live, speed_mult) = match &self.app.world {
            Some(w) => (
                w.phase == Phase::Expedition
                    && !w.paused
                    && !self.sheet
                    && !self.help
                    && !self.gambits
                    && !self.confirm_recall,
                w.speed_mult,
            ),
            None => (false, 1.0),
        };
        if !live {
            self.acc = 0.0;
            return;
        }
        self.acc += get_frame_time() * speed_mult;
        let mut n = 0;
        while self.acc >= DT && n < 8 {
            self.app.tick();
            self.acc -= DT;
            n += 1;
        }
        if n == 8 {
            self.acc = 0.0;
        }
    }

    // ---------------------------------------------------------- cursor and cards

    /// Select a card in hand.
    fn select_card(&mut self, i: usize) {
        let steps = {
            let Some(w) = self.app.world.as_ref() else { return };
            if !matches!(w.phase, Phase::Base | Phase::Expedition) {
                return;
            }
            let n = w.deck.hand.len();
            if i >= n || n == 0 {
                return;
            }
            (i + n - w.selected % n) % n
        };
        self.place_mode();
        for _ in 0..steps {
            self.app.press(In::Tab);
        }
    }

    /// Cards can only be placed from the placing mode, so entering it is part of picking a
    /// card up with the mouse.
    fn place_mode(&mut self) {
        let need = match &self.app.world {
            Some(w) => {
                w.phase == Phase::Base && w.camp == CampMode::Build && !w.deck.hand.is_empty()
            }
            None => false,
        };
        if need {
            self.app.press(In::Char('p'));
        }
    }
}

// ---------------------------------------------------------------- view

struct View {
    board: Rect,
    panel: Rect,
    hand: Rect,
}

/// Position of something that is walking: the tile it left, the tile it is entering, and
/// how far along the crossing it is.
fn entity_pos(cur: u32, next: Option<u32>, t: f32, pos: &[Vec2]) -> Vec2 {
    let a = pos.get(cur as usize).copied().unwrap_or_default();
    match next.and_then(|n| pos.get(n as usize).copied()) {
        Some(b) => a.lerp(b, t.clamp(0.0, 1.0)),
        None => a,
    }
}

impl Gui {
    fn view(&self) -> View {
        let sw = screen_width();
        let sh = screen_height();
        let has_cards = self
            .app
            .world
            .as_ref()
            .map_or(false, |w| !w.deck.hand.is_empty());
        let hand_h = if has_cards { HAND_H } else { 36.0 };
        let bw = (sw - PANEL_W).max(1.0);
        let bh = (sh - TOP_H - hand_h).max(1.0);
        let board = Rect { x: 0.0, y: TOP_H, w: bw, h: bh };
        let panel = Rect { x: sw - PANEL_W, y: 0.0, w: PANEL_W, h: sh };
        let hand = Rect { x: 0.0, y: sh - hand_h, w: bw, h: hand_h };
        View { board, panel, hand }
    }

    /// Node centres in window pixels, projected via the hero-following infinite 2D grid camera.
    fn project(&self) -> Vec<Vec2> {
        let v = self.view();
        match &self.app.world {
            Some(w) => w
                .map
                .nodes
                .iter()
                .map(|n| self.grid_to_screen(&v, n.gx as f32, n.gy as f32))
                .collect(),
            None => Vec::new(),
        }
    }

    /// The camp's one obvious next move, as an actual button. It sits at the bottom of
    /// the board, above the hand strip, and does exactly what `E` does.
    fn begin_btn_rect(&self, v: &View) -> Rect {
        let w = 300.0;
        let h = 46.0;
        Rect {
            x: v.board.x + (v.board.w - w) * 0.5,
            y: v.hand.y - h - 14.0,
            w,
            h,
        }
    }

    /// Hand cards sit cleanly above the 20px bottom footer and compress smoothly if 8+ cards are held.
    fn card_rects(&self, n: usize) -> Vec<Rect> {
        let v = self.view();
        let max_w = (v.hand.w - 32.0).max(CARD_W);
        let step = if n <= 1 {
            CARD_W + CARD_GAP
        } else {
            ((max_w - CARD_W) / (n - 1) as f32).min(CARD_W + CARD_GAP).max(52.0)
        };
        let total = if n == 0 { 0.0 } else { CARD_W + (n - 1) as f32 * step };
        let x0 = v.hand.x + (v.hand.w - total) * 0.5;
        let y0 = v.hand.y + 20.0;
        (0..n)
            .map(|i| {
                Rect {
                    x: x0 + i as f32 * step,
                    y: y0,
                    w: CARD_W,
                    h: CARD_H,
                }
            })
            .collect()
    }

    /// Smooth day/night ambient tint based on loop progress.
    fn day_ambient(&self, w: &World) -> [f32; 3] {
        let ring = w.map.ring.max(1) as f32;
        let frac = ((w.visited as f32) / ring).fract();
        // 0.0 = dusk/campfire, 0.5 = midnight, 1.0 = dawn
        let night = (frac * std::f32::consts::PI).sin().clamp(0.0, 1.0);
        let day_col = [0.96, 0.91, 0.94];
        let night_col = [0.74, 0.78, 1.00];
        [
            day_col[0] + (night_col[0] - day_col[0]) * night * 0.65,
            day_col[1] + (night_col[1] - day_col[1]) * night * 0.65,
            day_col[2] + (night_col[2] - day_col[2]) * night * 0.65,
        ]
    }

    /// Radial warm torchlight falloff from the Campfire tile.
    fn campfire_light(&self, p: Vec2, camp_pos: Option<Vec2>, tile: f32) -> f32 {
        let Some(cp) = camp_pos else { return 0.15 };
        let dist = (p - cp).length();
        let radius = tile * 5.2;
        let flicker = 0.92 + 0.08 * (self.clock * 7.5).sin();
        ((1.0 - dist / radius).clamp(0.0, 1.0).powf(1.5) * 1.15 * flicker).max(0.08)
    }
}

// ---------------------------------------------------------------- small drawing helpers

fn bevel_rect(r: Rect, fill: Color, hi: Color, lo: Color) {
    draw_rectangle(r.x, r.y, r.w, r.h, fill);
    // Top & left highlight
    draw_line(r.x, r.y + 1.0, r.x + r.w, r.y + 1.0, 2.0, hi);
    draw_line(r.x + 1.0, r.y, r.x + 1.0, r.y + r.h, 2.0, hi);
    // Bottom & right shadow
    draw_line(r.x, r.y + r.h - 1.0, r.x + r.w, r.y + r.h - 1.0, 2.0, lo);
    draw_line(r.x + r.w - 1.0, r.y, r.x + r.w - 1.0, r.y + r.h, 2.0, lo);
}

fn ltext(s: &str, x: f32, y: f32, size: u16, c: Color) {
    let f = font();
    draw_text_ex(
        s,
        x,
        y + size as f32 * 0.80,
        TextParams {
            font: Some(&f),
            font_size: px(size),
            color: c,
            ..Default::default()
        },
    );
}

fn ctext(s: &str, cx: f32, y: f32, size: u16, c: Color) {
    let w = text_width(s, size);
    ltext(s, cx - w * 0.5, y, size, c);
}

impl Gui {
    fn bar(&self, x: f32, y: f32, w: f32, h: f32, frac: f32, fg: Color) {
        let f = frac.clamp(0.0, 1.0);
        draw_rectangle(x, y, w, h, BG.with_alpha(0.9));
        if f > 0.0 {
            draw_rectangle(x, y, w * f, h, fg);
        }
        draw_rectangle_lines(x, y, w, h, 1.0, EDGE);
    }

    fn bar_ghost(&self, x: f32, y: f32, w: f32, h: f32, frac: f32, ghost: f32, fg: Color) {
        let f = frac.clamp(0.0, 1.0);
        let g = ghost.clamp(f, 1.0);
        draw_rectangle(x, y, w, h, BG.with_alpha(0.9));
        if g > f {
            draw_rectangle(x, y, w * g, h, Color::new(1.0, 0.90, 0.65, 0.85));
        }
        if f > 0.0 {
            draw_rectangle(x, y, w * f, h, fg);
        }
        draw_rectangle_lines(x, y, w, h, 1.0, EDGE);
    }
}

/// Draw a 5-segment tapered curved crescent slash arc on combat impact.
fn draw_crescent_slash(cx: f32, cy: f32, radius: f32, flip: bool, strength: f32, col: Color) {
    let dir = if flip { -1.0 } else { 1.0 };
    let pts = 6;
    let a0 = -1.15;
    let a1 = 1.15;
    for i in 0..pts {
        let t0 = i as f32 / pts as f32;
        let t1 = (i + 1) as f32 / pts as f32;
        let ang0 = a0 + (a1 - a0) * t0;
        let ang1 = a0 + (a1 - a0) * t1;
        let p0 = Vec2::new(cx + ang0.cos() * radius * dir, cy + ang0.sin() * radius);
        let p1 = Vec2::new(cx + ang1.cos() * radius * dir, cy + ang1.sin() * radius);
        let taper = ((t0 + t1) * 0.5 * std::f32::consts::PI).sin();
        let thick = (1.5 + taper * 4.5) * strength;
        draw_line(p0.x, p0.y, p1.x, p1.y, thick, col.with_alpha(strength));
    }
}

/// Draw rotated + scaled card via macroquad's GL model matrix (true Balatro/StS card physics).
fn draw_with_card_transform(cx: f32, cy: f32, rot: f32, scale: f32, draw_fn: impl FnOnce()) {
    unsafe {
        let gl = get_internal_gl();
        let mat = Mat4::from_translation(Vec3::new(cx, cy, 0.0))
            * Mat4::from_rotation_z(rot)
            * Mat4::from_scale(Vec3::new(scale, scale, 1.0))
            * Mat4::from_translation(Vec3::new(-cx, -cy, 0.0));
        gl.quad_gl.push_model_matrix(mat);
    }
    draw_fn();
    unsafe {
        get_internal_gl().quad_gl.pop_model_matrix();
    }
}

/// Measure exact rendered height of `wrap(s, ..., w, size, ...)`.
fn measure_wrap_height(s: &str, w: f32, size: u16) -> f32 {
    let mut line = String::new();
    let mut h = 0.0f32;
    let step = px(size) as f32 + 2.0;
    for word in s.split_whitespace() {
        let next = if line.is_empty() {
            word.to_string()
        } else {
            format!("{line} {word}")
        };
        if text_width(&next, size) > w && !line.is_empty() {
            h += step;
            line = word.to_string();
        } else {
            line = next;
        }
    }
    if !line.is_empty() {
        h += step;
    }
    h.max(step)
}

/// Word-wrapped text; returns the y the next line should start at.
fn wrap(s: &str, x: f32, y: f32, w: f32, size: u16, c: Color) -> f32 {
    let mut line = String::new();
    let mut y = y;
    for word in s.split_whitespace() {
        let next = if line.is_empty() {
            word.to_string()
        } else {
            format!("{line} {word}")
        };
        if text_width(&next, size) > w && !line.is_empty() {
            ltext(&line, x, y, size, c);
            y += px(size) as f32 + 2.0;
            line = word.to_string();
        } else {
            line = next;
        }
    }
    if !line.is_empty() {
        ltext(&line, x, y, size, c);
        y += px(size) as f32 + 2.0;
    }
    y
}

// ---------------------------------------------------------------- drawing

fn res_text(r: &Resources) -> String {
    let parts: Vec<String> = r
        .non_zero()
        .iter()
        .map(|(k, n)| format!("{} {}", n, k.name()))
        .collect();
    if parts.is_empty() {
        "none".to_string()
    } else {
        parts.join("  ")
    }
}

impl Gui {
    fn draw(&self) {
        let sw = screen_width();
        let sh = screen_height();
        clear_background(BG);
        let v = self.view();
        match &self.app.world {
            None => self.draw_class_select(sw, sh),
            Some(w) => {
                let pos = self.project();
                self.draw_board(w, &v, &pos);
                self.draw_top(w);
                self.draw_panel(w, &v);
                if w.phase == Phase::Base {
                    self.draw_begin_btn(&v);
                }
                if matches!(w.phase, Phase::Base | Phase::Expedition) {
                    self.draw_hand(w, &v);
                }
                if w.phase == Phase::Expedition && w.in_battle() {
                    self.draw_battle(w, &v);
                } else if let Some(sum) = &w.battle.summary {
                    self.draw_battle_summary(sum, &v);
                }
                if let Some((msg, pal)) = &w.last_message {
                    let c = tint(*pal);
                    let bw = text_width(msg, 15) + 26.0;
                    let x = v.board.x + (v.board.w - bw) * 0.5;
                    let y = v.board.y + 8.0;
                    draw_rectangle(x, y, bw, 30.0, (BG).with_alpha(0.92));
                    draw_rectangle_lines(x, y, bw, 30.0, 1.0, c);
                    ctext(msg, x + bw * 0.5, y + 7.0, 15, c);
                }
                if w.phase == Phase::BoonChoice {
                    self.draw_boons(w, sw, sh);
                }
                if matches!(w.phase, Phase::GameOver | Phase::Victory) {
                    self.draw_over(w, sw, sh);
                }
                if self.gambits {
                    self.draw_gambits(w, sw, sh);
                }
                if self.confirm_recall {
                    self.draw_confirm_recall(w, sw, sh);
                }
                if self.sheet {
                    self.draw_sheet(w, sw, sh);
                }
                if self.help {
                    self.draw_help(sw, sh);
                }
                // Floating hover tooltips ride above the board & sidebar (when no modal is open).
                if !self.sheet && !self.help && !self.gambits && !self.confirm_recall && matches!(w.phase, Phase::Base | Phase::Expedition) {
                    if let Some(ei) = self.hover_equip {
                        self.draw_equip_tooltip(w, ei);
                    } else if let Some(bi) = self.hover_bag {
                        self.draw_bag_tooltip(w, bi);
                    } else if let Some(bkey) = self.hover_building {
                        self.draw_building_tooltip(w, bkey);
                    } else if let Some(ci) = self.hover_card {
                        if let Some(&ck) = w.deck.hand.get(ci) {
                            let rects = self.card_rects(w.deck.hand.len());
                            let anchor = rects.get(ci).copied();
                            let lift = self.card_lifts.get(ci).copied().unwrap_or(0.0);
                            self.draw_card_tooltip(ck, anchor, lift);
                        }
                    } else if let Some((gx, gy)) = self.hover_cell {
                        self.draw_tile_tooltip(w, gx, gy);
                    }
                }
            }
        }
        // Screen-space battle impact sparks ride above the Battle Overlay!
        for pt in self.particles.iter().filter(|p| !p.world_space) {
            let t = (pt.age / pt.max_age).clamp(0.0, 1.0);
            draw_circle(pt.pos.x, pt.pos.y, pt.size * (1.0 - t * 0.5), pt.col.with_alpha((1.0 - t) * pt.col.a));
        }
        // Arcing loot orbs flying from slain monsters to the top resource bar.
        for o in &self.loot_orbs {
            let t = (o.age / o.max_age).clamp(0.0, 1.0);
            let arc = (t * std::f32::consts::PI).sin() * 48.0;
            let pt = o.start.lerp(o.target, t * t * (3.0 - 2.0 * t)) - Vec2::new(0.0, arc);
            draw_circle(pt.x, pt.y, 5.5 * (1.0 - t * 0.4), o.col.with_alpha(0.35));
            draw_circle(pt.x, pt.y, 3.0, o.col);
        }
        // The dragged card rides above everything with velocity-driven rotational banking & deep shadow.
        if let (Some(d), Some(w)) = (&self.drag, self.app.world.as_ref()) {
            if let Some(kind) = w.deck.hand.get(d.hand) {
                let bank = (d.vel_x * 0.032).clamp(-0.34, 0.34);
                let cx = d.pos.x - CARD_W * 0.5;
                let cy = d.pos.y - CARD_H * 0.5;
                draw_with_card_transform(d.pos.x, d.pos.y, bank, 1.08, || {
                    draw_rectangle(cx + 8.0, cy + 12.0, CARD_W, CARD_H, Color::new(0.0, 0.0, 0.0, 0.55));
                    self.draw_card(*kind, cx, cy, true, true);
                });
            }
        }
    }

    fn draw_board(&self, w: &World, v: &View, pos: &[Vec2]) {
        // 1. Biome-reactive infinite 2D grid & void fog shader.
        if let Some(mat) = &self.shaders.void_bg {
            mat.set_uniform("u_time", self.clock);
            mat.set_uniform("u_biome", self.biome_tint);
            mat.set_uniform("u_cam", [self.cam.x, self.cam.y]);
            mat.set_uniform("u_zoom", self.cam_zoom);
            mat.set_uniform("u_board_size", [v.board.w, v.board.h]);
            gl_use_material(mat);
            draw_texture_ex(
                &self.white,
                v.board.x,
                v.board.y,
                PURE,
                DrawTextureParams {
                    dest_size: Some(Vec2::new(v.board.w, v.board.h)),
                    ..Default::default()
                },
            );
            gl_use_default_material();
        }

        let tile = self.cam_zoom;
        let ambient = self.day_ambient(w);
        let camp_pos = w
            .map
            .nodes
            .iter()
            .find(|n| matches!(n.site, Site::Campfire))
            .and_then(|n| pos.get(n.id as usize).copied());

        // 2. Highlight valid placement cells when placing a Camp Building or dragging/selecting a Card.
        let pulse = 0.5 + 0.5 * (self.clock * 4.5).sin();
        if self.placing_building.is_some() {
            for (gx, gy) in w.map.valid_building_cells() {
                let p = self.grid_to_screen(v, gx as f32, gy as f32);
                if p.x < v.board.x - tile || p.x > v.board.x + v.board.w + tile || p.y < v.board.y - tile || p.y > v.board.y + v.board.h + tile {
                    continue;
                }
                let hovered = self.hover_cell == Some((gx, gy));
                draw_rectangle(
                    p.x - tile * 0.46,
                    p.y - tile * 0.46,
                    tile * 0.92,
                    tile * 0.92,
                    GOLD.with_alpha(if hovered { 0.28 } else { 0.10 + 0.08 * pulse }),
                );
                draw_rectangle_lines(
                    p.x - tile * 0.46,
                    p.y - tile * 0.46,
                    tile * 0.92,
                    tile * 0.92,
                    if hovered { 2.0 } else { 1.2 },
                    GOLD.with_alpha(if hovered { 1.0 } else { 0.55 + 0.35 * pulse }),
                );
            }
        } else if let Some(hand_idx) = self.drag.as_ref().map(|d| d.hand).or(self.selected_card_click) {
            if let Some(&card_kind) = w.deck.hand.get(hand_idx) {
                if card_kind == CardKind::Road {
                    // Highlight expandable road tiles and draw a live 2-tile detour preview on hover!
                    for &nid in &w.map.loop_order {
                        if w.map.preview_road_expand(nid).is_none() {
                            continue;
                        }
                        let Some(&p) = pos.get(nid as usize) else { continue };
                        let n = &w.map.nodes[nid as usize];
                        let hovered = self.hover_cell == Some((n.gx, n.gy));
                        draw_rectangle_lines(
                            p.x - tile * 0.48,
                            p.y - tile * 0.48,
                            tile * 0.96,
                            tile * 0.96,
                            if hovered { 2.5 } else { 1.5 },
                            GOLD.with_alpha(if hovered { 1.0 } else { 0.55 + 0.35 * pulse }),
                        );
                        if hovered {
                            if let Some((p1, p2, _)) = w.map.preview_road_expand(nid) {
                                for pp in [p1, p2] {
                                    let sp = self.grid_to_screen(v, pp.0 as f32, pp.1 as f32);
                                    draw_rectangle(
                                        sp.x - tile * 0.44,
                                        sp.y - tile * 0.44,
                                        tile * 0.88,
                                        tile * 0.88,
                                        GOLD.with_alpha(0.24),
                                    );
                                    draw_rectangle_lines(
                                        sp.x - tile * 0.44,
                                        sp.y - tile * 0.44,
                                        tile * 0.88,
                                        tile * 0.88,
                                        2.0,
                                        GOLD,
                                    );
                                }
                            }
                        }
                    }
                } else {
                    // Highlight empty outward grid cells adjacent to existing road or terrain.
                    for (gx, gy) in w.map.valid_terrain_cells() {
                        let p = self.grid_to_screen(v, gx as f32, gy as f32);
                        if p.x < v.board.x - tile || p.x > v.board.x + v.board.w + tile || p.y < v.board.y - tile || p.y > v.board.y + v.board.h + tile {
                            continue;
                        }
                        let hovered = self.hover_cell == Some((gx, gy));
                        draw_rectangle(
                            p.x - tile * 0.46,
                            p.y - tile * 0.46,
                            tile * 0.92,
                            tile * 0.92,
                            OK.with_alpha(if hovered { 0.28 } else { 0.08 + 0.06 * pulse }),
                        );
                        draw_rectangle_lines(
                            p.x - tile * 0.46,
                            p.y - tile * 0.46,
                            tile * 0.92,
                            tile * 0.92,
                            if hovered { 2.0 } else { 1.0 },
                            OK.with_alpha(if hovered { 1.0 } else { 0.45 + 0.35 * pulse }),
                        );
                        // Live translucent ghost sprite + pulsing combo connectors on hovered valid cell!
                        if hovered {
                            self.atlas.draw(
                                SpriteId::card(card_kind),
                                p.x,
                                p.y,
                                tile * 0.86,
                                SpriteDrawParams {
                                    phase: SpriteAtlas::anim_phase(self.clock, 2.5, 0.0),
                                    ambient: [1.0, 1.0, 1.0],
                                    light: 0.6,
                                    tint: Color::new(1.0, 1.0, 1.0, 0.58),
                                    ..Default::default()
                                },
                            );
                            let mut same_nbs = 0;
                            for nb in crate::map::Map::ortho_neighbors(gx, gy) {
                                if let Some(crate::map::GridCell::Terrain { kind: nk, .. }) = w.map.grid.get(&nb) {
                                    let is_combo = *nk == card_kind
                                        || matches!(
                                            (card_kind, *nk),
                                            (CardKind::Meadow, CardKind::River)
                                                | (CardKind::River, CardKind::Meadow)
                                                | (CardKind::Desert, CardKind::River)
                                                | (CardKind::River, CardKind::Desert)
                                                | (CardKind::Mountain, CardKind::Volcano)
                                                | (CardKind::Mountain, CardKind::LavaField)
                                        );
                                    if *nk == card_kind {
                                        same_nbs += 1;
                                    }
                                    if is_combo {
                                        let np = self.grid_to_screen(v, nb.0 as f32, nb.1 as f32);
                                        draw_line(p.x, p.y, np.x, np.y, 2.5, GOLD.with_alpha(0.65 + 0.35 * pulse));
                                    }
                                }
                            }
                            if same_nbs >= 1 {
                                ctext(
                                    if same_nbs >= 2 { "CLUSTER!" } else { "LEVEL UP!" },
                                    p.x,
                                    p.y - tile * 0.68,
                                    11,
                                    GOLD,
                                );
                            }
                        }
                    }
                }
            }
        }

        // 3. Placed 2D grid terrain & camp buildings (strictly snapped to grid coordinates).
        for (&(gx, gy), cell) in &w.map.grid {
            if matches!(cell, crate::map::GridCell::Road(_)) {
                continue;
            }
            let p = self.grid_to_screen(v, gx as f32, gy as f32);
            if p.x < v.board.x - tile || p.x > v.board.x + v.board.w + tile || p.y < v.board.y - tile || p.y > v.board.y + v.board.h + tile {
                continue;
            }
            let hovered = self.hover_cell == Some((gx, gy));
            let pop_scale = self
                .tile_pops
                .get(&(gx, gy))
                .map_or(1.0, |&t| {
                    // Elastic pop-in: 0.3 -> 1.18 -> 1.0
                    let s = (t * std::f32::consts::PI).sin() * 0.22 * (1.0 - t);
                    (0.35 + 0.65 * t.min(1.0) + s).clamp(0.3, 1.25)
                });
            let s = tile * 0.94 * pop_scale;
            let light = self.campfire_light(p, camp_pos, tile);
            let seed = (gx * 13 + gy * 31) as f32 * 0.2;

            match *cell {
                crate::map::GridCell::Terrain { kind, level, env, spawn_timer, spawn_interval, .. } => {
                    let corr = (env.corruption as f32 / 100.0).clamp(0.0, 1.0);
                    if env.fire > 0.05 || env.water > 0.05 || env.corruption > 5 {
                        if let Some(mat) = &self.shaders.tile_aura {
                            mat.set_uniform("u_time", self.clock);
                            mat.set_uniform("u_fire", env.fire);
                            mat.set_uniform("u_water", env.water);
                            mat.set_uniform("u_corr", corr);
                            gl_use_material(mat);
                            draw_texture_ex(
                                &self.white,
                                p.x - s * 0.85,
                                p.y - s * 0.85,
                                PURE,
                                DrawTextureParams {
                                    dest_size: Some(Vec2::new(s * 1.7, s * 1.7)),
                                    ..Default::default()
                                },
                            );
                            gl_use_default_material();
                        }
                    }
                    draw_rectangle(p.x - s * 0.48, p.y - s * 0.48, s * 0.96, s * 0.96, Color::new(0.08, 0.075, 0.11, 0.90));
                    let phase = SpriteAtlas::anim_phase(self.clock, 2.4, seed);
                    self.atlas.draw(
                        SpriteId::card(kind),
                        p.x,
                        p.y,
                        s * 0.88,
                        SpriteDrawParams {
                            phase,
                            ambient,
                            light,
                            fire: env.fire,
                            water: env.water,
                            corr,
                            rim_col: [GOLD.r, GOLD.g, GOLD.b],
                            rim_str: if hovered { 0.85 } else { 0.0 },
                            ..Default::default()
                        },
                    );
                    draw_rectangle_lines(p.x - s * 0.48, p.y - s * 0.48, s * 0.96, s * 0.96, if hovered { 1.8 } else { 1.0 }, tint(kind.def().palette).with_alpha(if hovered { 0.95 } else { 0.48 }));
                    if tile >= 38.0 {
                        ctext(&level.to_string(), p.x + s * 0.34, p.y - s * 0.46, 10, GOLD);
                    }
                    // Mystical violet spawn-charge bar (distinct from red HP bars).
                    if spawn_interval > 0.0 {
                        let frac = (1.0 - spawn_timer / spawn_interval).clamp(0.0, 1.0);
                        let bw = s * 0.78;
                        draw_rectangle(p.x - bw * 0.5, p.y + s * 0.38, bw, 3.0, BG.with_alpha(0.85));
                        draw_rectangle(p.x - bw * 0.5, p.y + s * 0.38, bw * frac, 3.0, Color::new(0.76, 0.46, 0.96, 0.90));
                    }
                }
                crate::map::GridCell::Building { key, level, env } => {
                    let x0 = p.x - s * 0.48;
                    let y0 = p.y - s * 0.48;
                    draw_rectangle(x0, y0, s * 0.96, s * 0.96, Color::new(0.11, 0.09, 0.12, 0.94));
                    let phase = SpriteAtlas::anim_phase(self.clock, 3.0, seed);
                    self.atlas.draw(
                        SpriteId::building(key),
                        p.x,
                        p.y,
                        s * 0.86,
                        SpriteDrawParams {
                            phase,
                            ambient,
                            light: light.max(0.50),
                            fire: env.fire,
                            water: env.water,
                            corr: (env.corruption as f32 / 100.0).clamp(0.0, 1.0),
                            rim_col: [GOLD.r, GOLD.g, GOLD.b],
                            rim_str: if hovered { 0.85 } else { 0.0 },
                            ..Default::default()
                        },
                    );
                    draw_rectangle_lines(x0, y0, s * 0.96, s * 0.96, if hovered { 1.8 } else { 1.2 }, GOLD.with_alpha(if hovered { 1.0 } else { 0.55 }));
                    ctext(&format!("L{}", level), p.x + s * 0.32, y0 + 1.0, 10, GOLD);
                }
                crate::map::GridCell::Road(_) => {}
            }
        }

        // 4. Orthogonal cobblestone road paths with strictly clockwise flow beads along `loop_order`.
        let road_outer = (tile * 0.62).clamp(18.0, 44.0);
        let road_inner = (tile * 0.42).clamp(12.0, 30.0);
        let loop_n = w.map.loop_order.len();
        for idx in 0..loop_n {
            let a_id = w.map.loop_order[idx];
            let b_id = w.map.loop_order[(idx + 1) % loop_n];
            let (Some(a), Some(b)) = (pos.get(a_id as usize), pos.get(b_id as usize)) else {
                continue;
            };
            let core_col = Color::new(0.27, 0.25, 0.33, 0.95);
            draw_line(a.x, a.y, b.x, b.y, road_outer, Color::new(0.08, 0.07, 0.10, 0.95));
            draw_line(a.x, a.y, b.x, b.y, road_inner, core_col);
            let phase = (self.clock * 0.55 + (idx as f32 * 0.17)).fract();
            let bead = a.lerp(*b, phase);
            draw_circle(bead.x, bead.y, 2.0, GOLD.with_alpha(0.45));
        }

        // 4. Road nodes & elemental auras.
        for n in w.map.nodes.iter() {
            let Some(&p) = pos.get(n.id as usize) else { continue };
            let light = self.campfire_light(p, camp_pos, tile);
            let corr = (n.env.corruption as f32 / 100.0).clamp(0.0, 1.0);
            if n.env.fire > 0.05 || n.env.water > 0.05 || n.env.corruption > 5 {
                if let Some(mat) = &self.shaders.tile_aura {
                    mat.set_uniform("u_time", self.clock);
                    mat.set_uniform("u_fire", n.env.fire);
                    mat.set_uniform("u_water", n.env.water);
                    mat.set_uniform("u_corr", corr);
                    gl_use_material(mat);
                    draw_texture_ex(
                        &self.white,
                        p.x - tile * 0.85,
                        p.y - tile * 0.85,
                        PURE,
                        DrawTextureParams {
                            dest_size: Some(Vec2::new(tile * 1.7, tile * 1.7)),
                            ..Default::default()
                        },
                    );
                    gl_use_default_material();
                }
            }
            match &n.site {
                Site::Campfire => {
                    let pulse = 0.88 + 0.12 * (self.clock * 4.5).sin();
                    draw_circle(p.x, p.y, tile * 1.35 * pulse, Color::new(0.95, 0.48, 0.12, 0.12));
                    draw_circle(p.x, p.y, tile * 0.78 * pulse, Color::new(0.98, 0.68, 0.22, 0.20));
                    draw_rectangle(p.x - tile * 0.46, p.y - tile * 0.46, tile * 0.92, tile * 0.92, Color::new(0.14, 0.11, 0.10, 0.92));
                    let phase = SpriteAtlas::anim_phase(self.clock, 6.2, 0.0);
                    self.atlas.draw(
                        SpriteId::CAMPFIRE,
                        p.x,
                        p.y,
                        tile * 0.92,
                        SpriteDrawParams {
                            phase,
                            ambient: [1.0, 0.96, 0.90],
                            light: 1.0,
                            fire: 0.35,
                            ..Default::default()
                        },
                    );
                    draw_rectangle_lines(p.x - tile * 0.48, p.y - tile * 0.48, tile * 0.96, tile * 0.96, 1.5, GOLD.with_alpha(0.75));
                }
                Site::Arena => {
                    draw_rectangle(p.x - tile * 0.48, p.y - tile * 0.48, tile * 0.96, tile * 0.96, Color::new(0.14, 0.06, 0.08, 0.92));
                    let phase = SpriteAtlas::anim_phase(self.clock, 3.2, n.id as f32);
                    self.atlas.draw(
                        SpriteId::ARENA,
                        p.x,
                        p.y,
                        tile * 0.94,
                        SpriteDrawParams {
                            phase,
                            ambient,
                            light,
                            fire: 0.4,
                            ..Default::default()
                        },
                    );
                }
                Site::Card { kind, level, .. } => {
                    draw_rectangle(p.x - tile * 0.48, p.y - tile * 0.48, tile * 0.96, tile * 0.96, Color::new(0.09, 0.08, 0.12, 0.92));
                    let phase = SpriteAtlas::anim_phase(self.clock, 2.4, n.id as f32 * 0.6);
                    self.atlas.draw(
                        SpriteId::card(*kind),
                        p.x,
                        p.y,
                        tile * 0.92,
                        SpriteDrawParams {
                            phase,
                            ambient,
                            light,
                            fire: n.env.fire,
                            water: n.env.water,
                            corr,
                            ..Default::default()
                        },
                    );
                    draw_rectangle_lines(p.x - tile * 0.48, p.y - tile * 0.48, tile * 0.96, tile * 0.96, 1.2, tint(kind.def().palette).with_alpha(0.60));
                    if tile >= 34.0 {
                        ctext(&level.to_string(), p.x + tile * 0.34, p.y - tile * 0.46, 11, GOLD);
                    }
                }
                Site::Empty => {
                    let s = tile * 0.66;
                    let tint_col = if w.map.on_ring(n.id) {
                        Color::new(0.86, 0.84, 0.94, 0.96)
                    } else {
                        Color::new(0.65, 0.62, 0.74, 0.88)
                    };
                    self.atlas.draw(
                        SpriteId::ROAD_SLAB,
                        p.x,
                        p.y,
                        s,
                        SpriteDrawParams {
                            ambient,
                            light,
                            fire: n.env.fire,
                            water: n.env.water,
                            corr,
                            tint: tint_col,
                            ..Default::default()
                        },
                    );
                }
            }
            // Fork signpost diamond on junction nodes.
            if n.neighbors.len() > 2 {
                draw_poly(p.x + tile * 0.36, p.y - tile * 0.36, 4, 5.5, 45.0, GOLD);
            }
        }

        for (h_idx, h) in w.hazards.iter().enumerate() {
            let Some(&p) = pos.get(h.node as usize) else { continue };
            let light = self.campfire_light(p, camp_pos, tile);
            let phase = SpriteAtlas::anim_phase(self.clock, 5.0, h_idx as f32 * 1.3);
            self.atlas.draw(
                SpriteId::hazard(h.kind),
                p.x,
                p.y + tile * 0.12,
                tile * 0.66,
                SpriteDrawParams {
                    phase,
                    ambient,
                    light: light.max(0.35),
                    ..Default::default()
                },
            );
        }

        // Subtle hover box on the hovered grid cell (replaces confusing TUI cursor box).
        if let Some((gx, gy)) = self.hover_cell {
            let hp_cell = self.grid_to_screen(v, gx as f32, gy as f32);
            draw_rectangle_lines(
                hp_cell.x - tile * 0.50,
                hp_cell.y - tile * 0.50,
                tile,
                tile,
                1.5,
                PURE.with_alpha(0.55),
            );
        }

        let size = (tile * 0.92).clamp(28.0, 88.0);
        for (e_idx, e) in w.enemies.iter().filter(|e| e.alive).enumerate() {
            let p = entity_pos(e.node, e.next, e.t, pos);
            let light = self.campfire_light(p, camp_pos, tile);
            let bob = (self.clock * 5.2 + e_idx as f32 * 1.7).sin().abs() * 2.2;
            let flip_x = e.next
                .and_then(|nid| pos.get(nid as usize))
                .map_or(false, |np| np.x < p.x - 0.5);
            let (rim_col, rim_str) = if e.champion {
                ([GOLD.r, GOLD.g, GOLD.b], 0.92)
            } else if e.elite {
                ([BAD.r, BAD.g, BAD.b], 0.85)
            } else {
                ([0.0, 0.0, 0.0], 0.0)
            };
            // Ground shadow
            draw_ellipse(p.x, p.y + size * 0.34, size * 0.34, size * 0.13, 0.0, Color::new(0.0, 0.0, 0.0, 0.45));
            let phase = SpriteAtlas::anim_phase(self.clock, 4.2, e_idx as f32 * 1.1);
            self.atlas.draw(
                SpriteId::enemy(e.kind),
                p.x,
                p.y - bob,
                size * 0.94,
                SpriteDrawParams {
                    phase,
                    ambient,
                    light,
                    rim_col,
                    rim_str,
                    flip_x,
                    ..Default::default()
                },
            );
            let col = if e.champion { GOLD } else if e.elite { BAD } else { PURE };
            let f = e.life_frac();
            if f < 0.999 {
                let bw = size * 0.85;
                self.bar(p.x - bw * 0.5, p.y - size * 0.55 - 6.0, bw, 4.0, f, col);
            }
        }
        let speed = crate::world::BASE_SPEED * (w.hero.stats().get(StatKey::Speed) as f32 / 100.0);
        let hero_t = if w.in_battle() || w.paused || w.phase != Phase::Expedition {
            w.hero.t
        } else {
            (w.hero.t + speed * self.acc).min(1.0)
        };
        let hp = entity_pos(w.hero.node, w.hero.next, hero_t, pos);
        let h_light = self.campfire_light(hp, camp_pos, tile).max(0.45);
        let h_bob = if w.phase == Phase::Expedition && !w.paused && !w.in_battle() {
            (self.clock * 8.5).sin().abs() * 3.0
        } else {
            (self.clock * 3.2).sin().abs() * 1.2
        };
        let h_flip = w.hero.next
            .and_then(|nid| pos.get(nid as usize))
            .map_or(false, |np| np.x < hp.x - 0.5);
        draw_ellipse(hp.x, hp.y + size * 0.38, size * 0.38, size * 0.14, 0.0, Color::new(0.0, 0.0, 0.0, 0.55));
        let h_phase = SpriteAtlas::anim_phase(self.clock, if w.in_battle() { 6.5 } else { 4.8 }, 0.0);
        self.atlas.draw(
            SpriteId::hero(w.hero.class),
            hp.x,
            hp.y - h_bob,
            size * 1.06,
            SpriteDrawParams {
                phase: h_phase,
                ambient,
                light: h_light,
                rim_col: [GOLD.r, GOLD.g, GOLD.b],
                rim_str: 0.72,
                flip_x: h_flip,
                ..Default::default()
            },
        );

        // Placement shockwave rings & world particles (embers, footsteps, bursts).
        for r in &self.rings {
            let t = (r.age / r.max_age).clamp(0.0, 1.0);
            let sp = self.grid_to_screen(v, r.grid_pos.x, r.grid_pos.y);
            let rad = tile * (0.35 + t * 0.95);
            draw_circle_lines(sp.x, sp.y, rad, 2.2 * (1.0 - t), r.col.with_alpha(1.0 - t));
        }
        for pt in self.particles.iter().filter(|p| p.world_space) {
            let t = (pt.age / pt.max_age).clamp(0.0, 1.0);
            let sp = self.grid_to_screen(v, pt.pos.x, pt.pos.y);
            draw_circle(sp.x, sp.y, pt.size * (1.0 - t * 0.5), pt.col.with_alpha((1.0 - t) * pt.col.a));
        }
    }

    /// Dedicated 3-column Battle Arena Diorama with a centered Combat Log between Hero and Monsters.
    fn draw_battle(&self, w: &World, v: &View) {
        let bw = (v.board.w * 0.84).clamp(600.0, 840.0);
        let bh = 286.0;
        let shake_x = (self.clock * 48.0).sin() * w.battle.shake * 5.0;
        let shake_y = (self.clock * 61.0).cos() * w.battle.shake * 3.5;
        let bx = v.board.x + (v.board.w - bw) * 0.5 + shake_x;
        let by = v.board.y + (v.board.h - bh) * 0.5 + shake_y;

        draw_rectangle(bx + 5.0, by + 5.0, bw, bh, Color::new(0.0, 0.0, 0.0, 0.55));
        draw_rectangle(bx, by, bw, bh, BG.with_alpha(0.96));
        draw_rectangle_lines(bx, by, bw, bh, 2.0, GOLD);
        let biome_hdr = Color::new(
            (self.biome_tint[0] * 1.1 + 0.08).min(0.45),
            (self.biome_tint[1] * 1.1 + 0.08).min(0.45),
            (self.biome_tint[2] * 1.1 + 0.10).min(0.45),
            1.0,
        );
        draw_rectangle(bx, by, bw, 28.0, biome_hdr);
        ctext("ENCOUNTER", bx + bw * 0.5, by + 6.0, 15, GOLD);

        // 3 columns: Left (Hero + Gambits), Center (Combat Log), Right (Enemies)
        let log_w = (bw * 0.30).clamp(190.0, 240.0);
        let side_w = (bw - log_w - 56.0) * 0.5;
        let hx = bx + 18.0;
        let hy = by + 42.0;
        let log_x = hx + side_w + 10.0;
        let ex = log_x + log_w + 10.0;

        // --- Center Column: Easy-to-read Newest-First Battle Combat Log ---
        draw_rectangle(log_x, hy, log_w, bh - 56.0, Color::new(0.06, 0.055, 0.085, 0.94));
        draw_rectangle_lines(log_x, hy, log_w, bh - 56.0, 1.0, EDGE);
        ctext("COMBAT LOG", log_x + log_w * 0.5, hy + 6.0, 12, GOLD);
        draw_rectangle(log_x + 8.0, hy + 23.0, log_w - 16.0, 1.0, EDGE.with_alpha(0.7));
        let mut ly = hy + 30.0;
        for (fi, (line, pal)) in w.battle.feed.iter().rev().enumerate() {
            let newest = fi == 0;
            let c = tint(*pal).with_alpha(if newest { 1.0 } else { 0.76 });
            ly = wrap(line, log_x + 8.0, ly, log_w - 16.0, 11, c) + 3.0;
            if ly > hy + bh - 68.0 {
                break;
            }
        }

        // --- Left Column: Hero + Summoned Frontline + Auto-Cast Gambits ---
        let interval = w.hero_atk_interval().max(0.05);
        let atk_prog = 1.0 - (w.hero.atk_cd / interval).clamp(0.0, 1.0);
        let hero_windup = if atk_prog > 0.85 { -((atk_prog - 0.85) / 0.15) * 6.0 } else { 0.0 };
        let hero_lunge = if atk_prog < 0.14 { (1.0 - atk_prog / 0.14) * 14.0 } else { hero_windup };
        let hero_hit_flash = w
            .battle
            .hits
            .iter()
            .filter(|h| h.is_hero_target && h.age < 0.22)
            .map(|h| (1.0 - h.age / 0.22).clamp(0.0, 1.0))
            .fold(0.0f32, f32::max);
        let hero_in_hitstop = self.hitstop > 0.0 && !self.hitstop_enemy;
        let hero_vib = if hero_in_hitstop { (self.clock * 145.0).sin() * 5.0 } else { 0.0 };
        let hero_recoil = -hero_hit_flash * 7.0 + hero_vib;
        let hero_flash = if hero_in_hitstop { 1.0 } else { hero_hit_flash };
        draw_ellipse(hx + 30.0 + hero_lunge + hero_recoil, hy + 66.0, 22.0, 7.0, 0.0, Color::new(0.0, 0.0, 0.0, 0.55));
        self.atlas.draw(
            SpriteId::hero(w.hero.class),
            hx + 30.0 + hero_lunge + hero_recoil,
            hy + 40.0,
            60.0,
            SpriteDrawParams {
                phase: SpriteAtlas::anim_phase(self.clock, 6.0, 0.0),
                ambient: [0.96, 0.92, 0.98],
                light: 0.55,
                flash: hero_flash,
                rim_col: [GOLD.r, GOLD.g, GOLD.b],
                rim_str: 0.65,
                ..Default::default()
            },
        );
        // Curved crescent slash arc on hero impact
        if hero_hit_flash > 0.28 {
            draw_crescent_slash(hx + 30.0, hy + 40.0, 26.0, false, hero_hit_flash, BAD);
        }
        ltext(w.hero.class.name(), hx + 68.0, hy + 4.0, 14, GOLD);
        let st = w.hero.stats();
        let life = st.get(StatKey::Life);
        let life_max = st.get(StatKey::LifeMax).max(1);
        self.bar_ghost(
            hx + 68.0,
            hy + 24.0,
            side_w - 70.0,
            12.0,
            life as f32 / life_max as f32,
            self.hero_hp_ghost,
            BAD,
        );
        ltext(&format!("HP {} / {}", life, life_max), hx + 72.0, hy + 24.0, 11, PURE);
        self.bar(hx + 68.0, hy + 41.0, side_w - 70.0, 7.0, atk_prog, GOLD);
        ltext(
            &format!("ATK {}  DEF {}  SHLD {}", st.get(StatKey::Attack), st.get(StatKey::Defense), w.hero.shield),
            hx + 68.0,
            hy + 53.0,
            10,
            DIM,
        );

        // Frontline summoned minions strip
        let allies: Vec<&crate::world::Enemy> = w
            .enemies
            .iter()
            .filter(|e| e.alive && e.ally && e.node == w.hero.node)
            .take(3)
            .collect();
        if !allies.is_empty() {
            for (ai, al) in allies.iter().enumerate() {
                let ax = hx + 18.0 + ai as f32 * 40.0;
                let ay_m = hy + 94.0;
                self.atlas.draw(
                    SpriteId::enemy(al.kind),
                    ax,
                    ay_m,
                    30.0,
                    SpriteDrawParams {
                        phase: SpriteAtlas::anim_phase(self.clock, 5.5, ai as f32),
                        ambient: [0.92, 0.85, 1.0],
                        light: 0.45,
                        rim_col: [0.72, 0.42, 0.96],
                        rim_str: 0.70,
                        ..Default::default()
                    },
                );
                self.bar(ax - 14.0, ay_m + 16.0, 28.0, 4.0, al.life_frac(), Color::new(0.75, 0.45, 0.95, 1.0));
            }
        }

        // Auto-cast Gambit status
        let mut ay = hy + if allies.is_empty() { 84.0 } else { 126.0 };
        ltext("AUTO GAMBITS [G]", hx, ay, 11, GOLD);
        ay += 16.0;
        for (gi, ab) in w.hero.abilities.iter().take(4).enumerate() {
            if ay > by + bh - 18.0 {
                break;
            }
            let ready = ab.cd <= 0.0;
            let disabled = ab.gambit == crate::hero::GambitCond::Disabled;
            let just_fired = w.battle.last_gambit_trigger.map_or(false, |(ti, _)| ti == gi);
            if just_fired {
                draw_rectangle(hx - 4.0, ay - 2.0, side_w, 15.0, GOLD.with_alpha(0.24));
            }
            let txt = if disabled {
                format!("{} [OFF]", ab.def.name)
            } else if just_fired {
                format!(">> {}!", ab.def.name)
            } else if ready {
                format!("{} ({})", ab.def.name, ab.gambit.label())
            } else {
                format!("{} ({:.1}s)", ab.def.name, ab.cd)
            };
            let col = if just_fired { GOLD } else if disabled { DIM.with_alpha(0.5) } else if ready { OK } else { DIM };
            ltext(&txt, hx, ay, 10, col);
            ay += 15.0;
        }

        // --- Right Column: Enemies ---
        let enemy_flash = w
            .battle
            .hits
            .iter()
            .filter(|h| !h.is_hero_target && h.age < 0.22)
            .map(|h| (1.0 - h.age / 0.22).clamp(0.0, 1.0))
            .fold(0.0f32, f32::max);
        let mut ey = hy;
        for (idx, e) in w.enemies.iter().filter(|e| e.alive && !e.ally && e.node == w.hero.node).take(3).enumerate() {
            let col = if e.champion { GOLD } else if e.elite { BAD } else { PURE };
            let est = e.stats();
            let e_int = w.enemy_atk_interval(e);
            let e_prog = 1.0 - (e.atk_cd / e_int.max(0.1)).clamp(0.0, 1.0);
            let e_windup = if e_prog > 0.85 { -((e_prog - 0.85) / 0.15) * 5.0 } else { 0.0 };
            let e_lunge = if e_prog < 0.14 { (1.0 - e_prog / 0.14) * 10.0 } else { e_windup };
            let in_hitstop = idx == 0 && self.hitstop > 0.0 && self.hitstop_enemy;
            let e_vib = if in_hitstop { (self.clock * 145.0).sin() * 5.5 } else { 0.0 };
            let e_recoil = if idx == 0 { enemy_flash * 7.0 + e_vib } else { 0.0 };
            let e_flash_val = if in_hitstop { 1.0 } else if idx == 0 { enemy_flash } else { 0.0 };
            let (rim_col, rim_str) = if e.champion {
                ([GOLD.r, GOLD.g, GOLD.b], 0.85)
            } else if e.elite {
                ([BAD.r, BAD.g, BAD.b], 0.80)
            } else {
                ([0.0, 0.0, 0.0], 0.0)
            };
            let esx = ex + 24.0 - e_lunge + e_recoil;
            draw_ellipse(esx, ey + 44.0, 18.0, 6.0, 0.0, Color::new(0.0, 0.0, 0.0, 0.50));
            self.atlas.draw(
                SpriteId::enemy(e.kind),
                esx,
                ey + 24.0,
                46.0,
                SpriteDrawParams {
                    phase: SpriteAtlas::anim_phase(self.clock, 5.2, idx as f32 * 1.4),
                    ambient: [0.95, 0.90, 0.98],
                    light: 0.45,
                    flash: e_flash_val,
                    rim_col,
                    rim_str,
                    flip_x: true,
                    ..Default::default()
                },
            );
            // Curved crescent slash arc on struck enemy
            if idx == 0 && (enemy_flash > 0.28 || in_hitstop) {
                draw_crescent_slash(esx, ey + 24.0, 24.0, true, enemy_flash.max(if in_hitstop { 1.0 } else { 0.0 }), GOLD);
            }
            ltext(&e.name, ex + 54.0, ey + 1.0, 13, col);
            let el = est.get(StatKey::Life);
            let elm = est.get(StatKey::LifeMax).max(1);
            let ghost_f = self.enemy_hp_ghosts.get(idx).copied().unwrap_or(1.0);
            self.bar_ghost(ex + 54.0, ey + 19.0, side_w - 56.0, 10.0, el as f32 / elm as f32, ghost_f, BAD);
            ltext(&format!("{} / {}", el, elm), ex + 58.0, ey + 18.0, 10, PURE);
            let windup_col = if e_prog > 0.85 { BAD } else { INFO };
            self.bar(ex + 54.0, ey + 33.0, side_w - 56.0, 6.0, e_prog, windup_col);
            ltext(
                &format!("ATK {}  DEF {}", est.get(StatKey::Attack), est.get(StatKey::Defense)),
                ex + 54.0,
                ey + 43.0,
                10,
                DIM,
            );
            ey += 68.0;
        }

        // Arcing outlined pop-in floating damage/block numbers
        for (idx, hit) in w.battle.hits.iter().enumerate() {
            let dir = if idx % 2 == 0 { 1.0 } else { -1.0 };
            let rx = if hit.is_hero_target { hx + 32.0 } else { ex + 26.0 } + dir * hit.age * 16.0;
            let ry = by + 56.0 - hit.age * 34.0 + (hit.age * hit.age) * 14.0;
            let alpha = (1.0 - hit.age / 1.2).clamp(0.0, 1.0);
            let c = tint(hit.palette).with_alpha(alpha);
            let base_sz: u16 = if hit.text.ends_with('!') { 20 } else { 15 };
            let pop = if hit.age < 0.14 { 1.0 + (1.0 - hit.age / 0.14) * 0.45 } else { 1.0 };
            let fsz = ((base_sz as f32) * pop).round() as u16;
            ctext(&hit.text, rx + 1.5, ry + 1.5, fsz, Color::new(0.0, 0.0, 0.0, alpha * 0.85));
            ctext(&hit.text, rx, ry, fsz, c);
        }
    }

    /// Post-battle Loot & XP summary banner with dynamically measured width/height.
    fn draw_battle_summary(&self, sum: &crate::world::BattleSummary, v: &View) {
        let mut loot_parts = Vec::new();
        let res = sum.resources.summary();
        if res != "none" {
            loot_parts.push(res);
        }
        if !sum.items.is_empty() {
            loot_parts.push(sum.items.join(", "));
        }
        if !sum.cards.is_empty() {
            loot_parts.push(format!("Cards: {}", sum.cards.join(", ")));
        }
        let line = if loot_parts.is_empty() {
            "No drops".to_string()
        } else {
            loot_parts.join("  |  ")
        };
        let header = format!("VICTORY  -  {} slain   +{} XP", sum.kills, sum.xp_gained);
        let bw = (text_width(&header, 14).max(text_width(&line, 12)) + 36.0).clamp(320.0, v.board.w - 40.0);
        let body_h = measure_wrap_height(&line, bw - 24.0, 12);
        let bh = 36.0 + body_h + 8.0;
        let x = v.board.x + (v.board.w - bw) * 0.5;
        let y = v.board.y + 46.0;
        draw_rectangle(x, y, bw, bh, RAISE.with_alpha(0.95));
        draw_rectangle_lines(x, y, bw, bh, 1.5, OK);
        ctext(&header, x + bw * 0.5, y + 8.0, 14, GOLD);
        wrap(&line, x + 12.0, y + 32.0, bw - 24.0, 12, OK);
    }

    /// The "Begin Expedition" button: filled, bordered, bright. It cannot be missed.
    fn draw_begin_btn(&self, v: &View) {
        let r = self.begin_btn_rect(v);
        let (mx, my) = mouse_position();
        let hover = inside(r, Vec2::new(mx, my));
        let pulse = 0.5 + 0.5 * (self.clock * 2.4).sin();
        // Fill
        draw_rectangle(r.x, r.y, r.w, r.h, RAISE);
        // Border, breathing brighter when hovered or idle-pulsing so the eye lands on it.
        let border = if hover { GOLD } else { GOLD.with_alpha(0.65 + 0.35 * pulse) };
        draw_rectangle_lines(r.x, r.y, r.w, r.h, 2.0, border);
        if hover {
            draw_rectangle(r.x, r.y, r.w, r.h, (GOLD).with_alpha(0.10));
        }
        let label = ">>  BEGIN EXPEDITION  [E]";
        ctext(label, r.x + r.w * 0.5, r.y + (r.h - 18.0) * 0.5, 18, if hover { PURE } else { GOLD });
    }

    fn draw_top(&self, w: &World) {
        let sw = screen_width();
        let board_w = sw - PANEL_W;
        let biome_hi = Color::new(
            (self.biome_tint[0] * 1.6 + 0.14).min(0.65),
            (self.biome_tint[1] * 1.6 + 0.12).min(0.65),
            (self.biome_tint[2] * 1.6 + 0.16).min(0.65),
            1.0,
        );
        bevel_rect(
            Rect { x: 0.0, y: 0.0, w: sw, h: TOP_H },
            PANEL,
            biome_hi,
            Color::new(0.04, 0.035, 0.05, 1.0),
        );
        let title = if w.prestige_level > 0 {
            format!("RustyHero P{}", w.prestige_level)
        } else {
            "RustyHeroWalker".to_string()
        };
        ltext(&title, 12.0, 12.0, 16, GOLD);

        // Day / Loop progress bar
        let ring_total = w.map.ring.max(1) as f32;
        let loop_frac = (w.visited as f32 / (ring_total * 0.5)).clamp(0.0, 1.0);
        ltext(&format!("D{}", w.day), 146.0, 13.0, 13, INK);
        self.bar(176.0, 14.0, 56.0, 12.0, loop_frac, OK);

        let phase = match w.phase {
            Phase::ClassSelect => "CHOOSE",
            Phase::Base => "CAMP",
            Phase::Expedition => if w.paused { "PAUSED" } else { "EXPEDITION" },
            Phase::BoonChoice => "BOON",
            Phase::GameOver => "DEFEAT",
            Phase::Victory => "VICTORY",
        };
        ltext(phase, 240.0, 13.0, 11, if w.paused { GOLD } else { INFO });

        // Compact resource pills (all 6 fit cleanly before the Retreat/Speed buttons at 1280x720)
        let mut rx = 286.0;
        let max_rx = if w.phase == Phase::Expedition {
            board_w - 476.0
        } else {
            board_w - 388.0
        };
        let show_res = [
            (crate::res::ResourceKind::Earth, "E", DIM),
            (crate::res::ResourceKind::Wood, "W", OK),
            (crate::res::ResourceKind::Fire, "F", BAD),
            (crate::res::ResourceKind::Water, "A", INFO),
            (crate::res::ResourceKind::Gold, "G", GOLD),
            (crate::res::ResourceKind::Mana, "M", Color::new(0.75, 0.45, 0.95, 1.0)),
        ];
        for (rk, tag, col) in show_res {
            if rx + 30.0 > max_rx {
                break;
            }
            let total = w.bank.get(rk) + w.pool.get(rk);
            ltext(&format!("{}:{}", tag, total), rx, 13.0, 11, col);
            rx += 32.0;
        }

        // Interactive top-bar buttons: Retreat (walk home / emergency recall), Speed (1x/2x/3x), Gambits, Camera Follow.
        if w.phase == Phase::Expedition {
            let rr = self.retreat_btn_rect();
            let col = if w.retreating { GOLD } else { OK };
            draw_rectangle(rr.x, rr.y, rr.w, rr.h, col.with_alpha(if w.retreating { 0.26 } else { 0.14 }));
            draw_rectangle_lines(rr.x, rr.y, rr.w, rr.h, 1.2, col);
            let lbl = if w.retreating { "RECALL NOW" } else { "STOP AT CAMP" };
            ctext(lbl, rr.x + rr.w * 0.5, rr.y + 7.0, 10, col);
        }

        let sr = self.speed_btn_rect();
        let fast = w.speed_mult >= 1.5;
        let spd_label = if w.speed_mult >= 2.5 {
            "3x"
        } else if w.speed_mult >= 1.5 {
            "2x"
        } else {
            "1x"
        };
        draw_rectangle(sr.x, sr.y, sr.w, sr.h, if fast { GOLD.with_alpha(0.22) } else { RAISE });
        draw_rectangle_lines(sr.x, sr.y, sr.w, sr.h, 1.2, if fast { GOLD } else { EDGE });
        ctext(spd_label, sr.x + sr.w * 0.5, sr.y + 6.0, 12, if fast { GOLD } else { INK });

        let gr = self.gambit_btn_rect();
        draw_rectangle(gr.x, gr.y, gr.w, gr.h, if self.gambits { INFO.with_alpha(0.28) } else { RAISE });
        draw_rectangle_lines(gr.x, gr.y, gr.w, gr.h, 1.2, if self.gambits { INFO } else { EDGE });
        ctext("GAMBITS", gr.x + gr.w * 0.5, gr.y + 6.0, 11, if self.gambits { PURE } else { GOLD });

        let cr = self.cam_btn_rect();
        draw_rectangle(cr.x, cr.y, cr.w, cr.h, if self.cam_follow { OK.with_alpha(0.20) } else { RAISE });
        draw_rectangle_lines(cr.x, cr.y, cr.w, cr.h, 1.2, if self.cam_follow { OK } else { EDGE });
        ctext("CAM", cr.x + cr.w * 0.5, cr.y + 6.0, 11, if self.cam_follow { OK } else { DIM });

        let bx = board_w - 194.0;
        ltext("BOSS", bx, 13.0, 12, BAD);
        self.bar(bx + 36.0, 14.0, 114.0, 12.0, w.boss_meter / 100.0, BAD);
        ltext(&format!("{:.0}%", w.boss_meter), bx + 155.0, 13.0, 12, DIM);
    }

    fn draw_panel(&self, w: &World, v: &View) {
        let r = v.panel;
        let biome_hi = Color::new(
            (self.biome_tint[0] * 1.5 + 0.14).min(0.60),
            (self.biome_tint[1] * 1.5 + 0.12).min(0.60),
            (self.biome_tint[2] * 1.5 + 0.16).min(0.60),
            1.0,
        );
        bevel_rect(
            r,
            PANEL,
            biome_hi,
            Color::new(0.04, 0.035, 0.05, 1.0),
        );
        let x = r.x + 14.0;
        let pw = r.w - 28.0;
        let mut y = r.y + 10.0;

        // --- Hero header + bars
        draw_rectangle(x, y, 44.0, 44.0, BG.with_alpha(0.9));
        draw_rectangle_lines(x, y, 44.0, 44.0, 1.5, GOLD.with_alpha(0.65));
        self.atlas.draw(
            SpriteId::hero(w.hero.class),
            x + 22.0,
            y + 22.0,
            38.0,
            SpriteDrawParams {
                phase: SpriteAtlas::anim_phase(self.clock, 3.6, 0.0),
                ambient: [0.98, 0.94, 0.98],
                light: 0.45,
                ..Default::default()
            },
        );
        ltext(w.hero.class.name(), x + 52.0, y + 1.0, 16, GOLD);
        ltext(
            &format!("Lv {}   {} / {} XP", w.hero.level, w.hero.xp, w.hero.xp_next()),
            x + 52.0,
            y + 21.0,
            12,
            DIM,
        );
        let st = w.hero.stats();
        let life = st.get(StatKey::Life);
        let life_max = st.get(StatKey::LifeMax).max(1);
        y += 48.0;
        self.bar(x, y, pw, 14.0, life as f32 / life_max as f32, BAD);
        ctext(&format!("HP {} / {}", life, life_max), x + pw * 0.5, y + 1.0, 11, PURE);
        y += 17.0;
        let mana = st.get(StatKey::Mana);
        let mana_max = st.get(StatKey::ManaMax);
        if mana_max > 0 {
            self.bar(x, y, pw, 12.0, mana as f32 / mana_max.max(1) as f32, INFO);
            ctext(&format!("MP {} / {}", mana, mana_max), x + pw * 0.5, y, 10, PURE);
            y += 15.0;
        }
        ltext(
            &format!("Shield {}   Potions {}/{}", w.hero.shield, w.hero.potions, w.hero.potion_max),
            x,
            y,
            11,
            DIM,
        );
        y += 18.0;

        // --- 4x2 Equipment Paper-Doll with real DawnLike item icons
        let eq_rects = self.equip_slot_rects(w, v);
        for (i, slot) in Slot::ALL.iter().enumerate() {
            let sr = eq_rects[i];
            let item = &w.hero.equipment[i];
            let hovered = self.hover_equip == Some(i);
            let border = match item {
                Some(it) => tint(it.rarity.palette()),
                None => EDGE.with_alpha(0.6),
            };
            draw_rectangle(sr.x, sr.y, sr.w, sr.h, BG.with_alpha(0.88));
            draw_rectangle_lines(
                sr.x,
                sr.y,
                sr.w,
                sr.h,
                if hovered || item.is_some() { 1.5 } else { 1.0 },
                if hovered { GOLD } else { border },
            );
            let icon_tint = if item.is_some() {
                PURE
            } else {
                Color::new(0.28, 0.27, 0.34, 0.55)
            };
            let icon_cx = if item.is_some() { sr.x + 17.0 } else { sr.x + sr.w * 0.5 };
            self.atlas.draw(
                SpriteId::slot(*slot),
                icon_cx,
                sr.y + sr.h * 0.5,
                24.0,
                SpriteDrawParams {
                    ambient: if item.is_some() { [1.0, 0.96, 1.0] } else { [0.5, 0.5, 0.6] },
                    light: if item.is_some() { 0.45 } else { 0.0 },
                    tint: icon_tint,
                    ..Default::default()
                },
            );
            if let Some(it) = item {
                ltext(&format!("L{}", it.level), sr.x + 33.0, sr.y + 5.0, 9, border);
                ltext(&format!("+{}", it.score()), sr.x + 33.0, sr.y + 19.0, 10, INK);
            }
        }
        y += 38.0 * 2.0 + 12.0;

        // --- Crimson-framed Stats summary box
        let stat_h = 62.0;
        draw_rectangle(x, y, pw, stat_h, Color::new(0.14, 0.06, 0.07, 0.90));
        draw_rectangle_lines(x, y, pw, stat_h, 1.5, Color::new(0.45, 0.20, 0.20, 0.95));
        let half = pw * 0.5;
        ltext(&format!("ATK  {}", st.get(StatKey::Attack)), x + 8.0, y + 6.0, 12, INK);
        ltext(&format!("DEF  {}", st.get(StatKey::Defense)), x + half + 4.0, y + 6.0, 12, INK);
        ltext(&format!("SPD  {}%", st.get(StatKey::Speed)), x + 8.0, y + 24.0, 12, INK);
        ltext(&format!("CRIT {}%", st.get(StatKey::Crit)), x + half + 4.0, y + 24.0, 12, INK);
        ltext(&format!("DODG {}%", st.get(StatKey::Dodge)), x + 8.0, y + 42.0, 12, INK);
        ltext(&format!("REGN {}", st.get(StatKey::Regen)), x + half + 4.0, y + 42.0, 12, INK);
        y += stat_h + 10.0;

        // --- Context-sensitive list (Tabbed Camp Build Grid or Auto-Cast Gambits)
        match w.phase {
            Phase::Base => {
                self.build_list(w, x, y, pw);
            }
            Phase::Expedition => {
                self.ability_list(w, x, y, pw);
            }
            _ => {
                ltext("-", x, y, 12, DIM);
            }
        }

        // --- Interactive 5x2 Loot Bag pinned cleanly above the Log
        let bag_rects = self.bag_slot_rects(v);
        let bag_hdr_y = bag_rects[0].y - 17.0;
        ltext(
            &format!("LOOT BAG ({}/{})  L:Equip R:Salvage", w.hero.inventory.len(), w.hero.inventory_cap),
            x,
            bag_hdr_y,
            10,
            GOLD,
        );
        for (i, br) in bag_rects.iter().enumerate() {
            let it_opt = w.hero.inventory.get(i);
            let hovered = self.hover_bag == Some(i);
            let border = match it_opt {
                Some(it) => tint(it.rarity.palette()),
                None => EDGE.with_alpha(0.40),
            };
            draw_rectangle(br.x, br.y, br.w, br.h, BG.with_alpha(0.85));
            draw_rectangle_lines(
                br.x,
                br.y,
                br.w,
                br.h,
                if hovered || it_opt.is_some() { 1.4 } else { 1.0 },
                if hovered { GOLD } else { border },
            );
            if let Some(it) = it_opt {
                self.atlas.draw(
                    SpriteId::slot(it.slot),
                    br.x + 15.0,
                    br.y + br.h * 0.5,
                    22.0,
                    SpriteDrawParams {
                        ambient: [1.0, 0.96, 1.0],
                        light: 0.45,
                        ..Default::default()
                    },
                );
                ltext(&format!("L{}", it.level), br.x + 28.0, br.y + 8.0, 9, border);
            }
        }

        // --- log, pinned to the bottom of the panel
        let log_h = 104.0;
        let ly = r.y + r.h - log_h - 8.0;
        draw_rectangle_lines(x, ly - 5.0, pw, 1.0, 1.0, EDGE);
        ltext("LOG", x, ly, 11, GOLD);
        let mut ty = ly + 15.0;
        for entry in w.log.iter().rev().take(4) {
            let c = tint(entry.palette);
            let line = format!("d{} {}", entry.day, entry.text);
            ty = wrap(&line, x, ty, pw, 10, c) + 1.0;
            if ty > ly + log_h {
                break;
            }
        }
    }

    fn section(&self, x: f32, y: f32, w: f32, title: &str) -> f32 {
        ltext(title, x, y, 13, GOLD);
        draw_rectangle(x, y + 19.0, w, 1.0, EDGE);
        y + 25.0
    }

    fn build_rows_y0(w: &World, v: &View) -> f32 {
        let has_mana = w.hero.stats().get(StatKey::ManaMax) > 0;
        // Exact match with draw_panel y passed into build_list (zero hitbox drift).
        v.panel.y + 10.0 + 48.0 + 17.0 + if has_mana { 15.0 } else { 0.0 } + 18.0 + (38.0 * 2.0 + 12.0) + (62.0 + 10.0) + 18.0
    }

    fn build_list(&self, w: &World, _x: f32, y: f32, _pw: f32) -> f32 {
        let v = self.view();
        let tab_rects = self.build_tab_rects(&v, y);
        for (i, (label, _)) in BUILD_TABS.iter().enumerate() {
            let tr = tab_rects[i];
            let active = i == self.build_tab % 3;
            draw_rectangle(tr.x, tr.y, tr.w, tr.h, if active { RAISE } else { BG.with_alpha(0.75) });
            draw_rectangle_lines(tr.x, tr.y, tr.w, tr.h, if active { 1.5 } else { 1.0 }, if active { GOLD } else { EDGE });
            ctext(label, tr.x + tr.w * 0.5, tr.y + 5.0, 11, if active { GOLD } else { DIM });
        }

        let keys = BUILD_TABS[self.build_tab % 3].1;
        let icon_rects = self.build_icon_rects(&v, y);
        for (i, &key) in keys.iter().enumerate() {
            let r = icon_rects[i];
            let lvl = w.base.level(key);
            let def = key.def();
            let maxed = lvl >= def.max_level as u32;
            let can = !maxed && w.base.can_build(key, &w.bank);
            let placing = self.placing_building == Some(key);
            let hovered = self.hover_building == Some(key);

            let bg_col = if placing {
                GOLD.with_alpha(0.22)
            } else if can {
                RAISE
            } else {
                BG.with_alpha(0.82)
            };
            let border = if placing || hovered {
                GOLD
            } else if can {
                OK.with_alpha(0.85)
            } else {
                EDGE.with_alpha(0.55)
            };
            draw_rectangle(r.x, r.y, r.w, r.h, bg_col);
            draw_rectangle_lines(r.x, r.y, r.w, r.h, if can || placing || hovered { 1.6 } else { 1.0 }, border);

            let sprite_tint = if can || placing {
                PURE
            } else {
                Color::new(0.42, 0.40, 0.48, 0.85)
            };
            self.atlas.draw(
                SpriteId::building(key),
                r.x + 26.0,
                r.y + r.h * 0.5,
                36.0,
                SpriteDrawParams {
                    phase: SpriteAtlas::anim_phase(self.clock, 2.8, i as f32),
                    ambient: if can { [1.0, 0.96, 0.98] } else { [0.55, 0.55, 0.65] },
                    light: if can { 0.55 } else { 0.05 },
                    tint: sprite_tint,
                    ..Default::default()
                },
            );
            let name_col = if can { INK } else { DIM.with_alpha(0.55) };
            ltext(def.name, r.x + 50.0, r.y + 10.0, 12, name_col);
            let sub = if maxed {
                "MAX".to_string()
            } else {
                format!("Lv {}/{}", lvl, def.max_level)
            };
            ltext(&sub, r.x + 50.0, r.y + 28.0, 11, if can { GOLD } else { DIM.with_alpha(0.55) });
            if placing {
                ltext("Click grid", r.x + 50.0, r.y + 43.0, 10, GOLD);
            } else if can {
                ltext(if lvl == 0 { "Build" } else { "Upgrade" }, r.x + 50.0, r.y + 43.0, 10, OK);
            }
        }

        // Shatter World (Prestige) button below the 2x2 icon grid (locked until Day 5 or Boss kill).
        let sr = self.shatter_btn_rect(&v, y);
        let (mx, my) = mouse_position();
        let can_shatter = w.can_shatter();
        let sh_hover = can_shatter && inside(sr, Vec2::new(mx, my));
        let bg = if !can_shatter {
            BG.with_alpha(0.85)
        } else if sh_hover {
            Color::new(0.32, 0.14, 0.42, 0.96)
        } else {
            Color::new(0.20, 0.10, 0.28, 0.94)
        };
        let border = if can_shatter {
            Color::new(0.78, 0.42, 0.96, 0.95)
        } else {
            EDGE.with_alpha(0.55)
        };
        draw_rectangle(sr.x, sr.y, sr.w, sr.h, bg);
        draw_rectangle_lines(sr.x, sr.y, sr.w, sr.h, if can_shatter { 1.5 } else { 1.0 }, border);
        let label = if can_shatter {
            format!("SHATTER WORLD (P{} -> P{})", w.prestige_level, w.prestige_level + 1)
        } else {
            format!("SHATTER LOCKED (Day {}/5 or Boss)", w.day)
        };
        let tcol = if !can_shatter {
            DIM.with_alpha(0.55)
        } else if sh_hover {
            PURE
        } else {
            Color::new(0.88, 0.65, 1.0, 1.0)
        };
        ctext(&label, sr.x + sr.w * 0.5, sr.y + 7.0, 11, tcol);
        sr.y + sr.h + 8.0
    }

    fn draw_tile_tooltip(&self, w: &World, gx: i32, gy: i32) {
        let Some(cell) = w.map.grid.get(&(gx, gy)) else {
            return;
        };
        let title: String;
        let mut lines: Vec<(String, Color)> = Vec::new();
        match *cell {
            crate::map::GridCell::Road(nid) => {
                let n = &w.map.nodes[nid as usize];
                match n.site {
                    Site::Campfire => {
                        title = "Campfire (Hub)".to_string();
                        lines.push(("Restores HP when passing. Safe extraction point.".into(), DIM));
                    }
                    Site::Arena => {
                        title = "Boss Arena".to_string();
                        lines.push(("Sacred ground for the World Boss.".into(), BAD));
                    }
                    Site::Card { kind, level, .. } => {
                        title = format!("{} (Lv {})", kind.name(), level);
                        lines.push((kind.def().desc.to_string(), DIM));
                        if n.spawn_interval > 0.0 {
                            lines.push((format!("Next spawn in {:.0}s", n.spawn_timer.max(0.0)), BAD));
                        }
                    }
                    Site::Empty => {
                        title = format!("Road Tile ({}, {})", gx, gy);
                        lines.push(("Drop a Road card here to expand the loop outward.".into(), DIM));
                    }
                }
                for e in w.enemies.iter().filter(|e| e.alive && !e.ally && e.node == nid) {
                    let est = e.stats();
                    let tr_tags: Vec<&str> = e
                        .kind
                        .def()
                        .traits
                        .iter()
                        .filter_map(|t| match t {
                            crate::enemies::Trait::Pack => Some("Pack"),
                            crate::enemies::Trait::OnHit(s, _, _) => Some(s.name()),
                            crate::enemies::Trait::Tenacious => Some("Crit-Immune"),
                            crate::enemies::Trait::Ranged => Some("Ranged"),
                            crate::enemies::Trait::Explodes(_) => Some("Explodes"),
                            crate::enemies::Trait::Splits => Some("Splits"),
                            _ => None,
                        })
                        .collect();
                    let tr_s = if tr_tags.is_empty() {
                        String::new()
                    } else {
                        format!(" [{}]", tr_tags.join(", "))
                    };
                    lines.push((
                        format!(
                            "{}{} - HP {}/{} ATK {} DEF {}",
                            e.name,
                            tr_s,
                            est.get(StatKey::Life),
                            est.get(StatKey::LifeMax),
                            est.get(StatKey::Attack),
                            est.get(StatKey::Defense)
                        ),
                        if e.champion { GOLD } else { BAD },
                    ));
                }
            }
            crate::map::GridCell::Terrain { kind, level, env, spawn_timer, spawn_interval, .. } => {
                let def = kind.def();
                title = format!("{} (Lv {})", kind.name(), level);
                lines.push((def.desc.to_string(), DIM));
                if let Some((rk, amt)) = def.yield_res {
                    let yld = (amt as f32 * (0.6 + 0.4 * level as f32)).round() as i32;
                    lines.push((format!("Yield: +{} {} every loop", yld, rk.name()), OK));
                }
                if !def.spawn.is_empty() {
                    let names: Vec<&str> = def.spawn.iter().map(|s| s.enemy.def().name).collect();
                    lines.push((
                        format!("Spawns: {} (in {:.0}s)", names.join(", "), spawn_timer.max(0.0)),
                        BAD,
                    ));
                } else {
                    lines.push(("Peaceful tile (no monster spawns)".into(), INFO));
                }
                let _ = spawn_interval;
                if env.fire > 0.1 || env.water > 0.1 || env.corruption > 5 {
                    lines.push((
                        format!("Env: Fire {:.0}%  Water {:.0}%  Corr {}", env.fire * 100.0, env.water * 100.0, env.corruption),
                        INFO,
                    ));
                }
            }
            crate::map::GridCell::Building { key, level, .. } => {
                title = format!("{} (Lv {})", key.def().name, level);
                lines.push((key.def().desc.to_string(), DIM));
                lines.push(("Permanent Camp structure (kept on Shatter World).".into(), GOLD));
            }
        }
        self.draw_floating_box_board(&title, &lines);
    }

    fn draw_card_tooltip(&self, kind: CardKind, anchor: Option<Rect>, lift: f32) {
        let def = kind.def();
        let title = kind.name().to_string();
        let mut lines: Vec<(String, Color)> = Vec::new();
        if kind == CardKind::Road {
            lines.push(("+2 Road tiles (pushes terrain outward)".into(), GOLD));
            lines.push(("Place on any loop road segment.".into(), INFO));
        } else {
            if let Some((rk, amt)) = def.yield_res {
                lines.push((format!("+{} {} / loop", amt, rk.name()), OK));
            }
            if !def.spawn.is_empty() {
                let names: Vec<&str> = def.spawn.iter().map(|s| s.enemy.def().name).collect();
                lines.push((format!("Spawns: {}", names.join(", ")), BAD));
            } else {
                lines.push(("Peaceful (no spawns)".into(), INFO));
            }
            let combo = match kind {
                CardKind::Meadow => Some("Meadow + River -> Swamp"),
                CardKind::River => Some("River + Meadow -> Swamp  |  + Desert -> Oasis"),
                CardKind::Mountain => Some("3 adjacent -> Mountain Peak"),
                CardKind::Forest => Some("3 adjacent -> Ancient Grove"),
                CardKind::BurialGround => Some("3 adjacent -> Necropolis"),
                _ => None,
            };
            if let Some(ch) = combo {
                lines.push((ch.to_string(), GOLD));
            }
        }
        lines.push((def.desc.to_string(), DIM));
        if let Some(r) = anchor {
            let bw = 280.0;
            let body_h: f32 = lines
                .iter()
                .map(|(txt, _)| measure_wrap_height(txt, bw - 20.0, 11) + 4.0)
                .sum();
            let bh = 36.0 + body_h + 10.0;
            let tx = (r.x + r.w * 0.5 - bw * 0.5).clamp(8.0, screen_width() - PANEL_W - bw - 8.0);
            let ty = (r.y - lift - bh - 10.0).max(TOP_H + 6.0);
            self.draw_floating_box_at(tx, ty, bw, bh, &title, &lines);
        } else {
            self.draw_floating_box_board(&title, &lines);
        }
    }

    fn draw_equip_tooltip(&self, w: &World, slot_idx: usize) {
        let slot = Slot::ALL[slot_idx];
        match &w.hero.equipment[slot_idx] {
            Some(it) => {
                let title = format!("{} (Lv {} {})", it.name, it.level, it.rarity.name());
                let mut lines: Vec<(String, Color)> = vec![(format!("Equipped in {} slot", slot.name()), DIM)];
                for k in StatKey::ALL {
                    let f = it.mods.add[k.idx()];
                    let m = it.mods.mul[k.idx()];
                    if f != 0 {
                        lines.push((format!("  +{} {}", f, k.name()), OK));
                    }
                    if m.abs() > 0.001 {
                        lines.push((format!("  +{:.0}% {}", m * 100.0, k.name()), OK));
                    }
                }
                self.draw_floating_box(&title, &lines);
            }
            None => {
                self.draw_floating_box(
                    &format!("Empty {} Slot", slot.name()),
                    &[("Defeat monsters to find gear for this slot.".into(), DIM)],
                );
            }
        }
    }

    fn draw_bag_tooltip(&self, w: &World, bag_idx: usize) {
        let Some(it) = w.hero.inventory.get(bag_idx) else { return };
        let title = format!("{} (Lv {} {})", it.name, it.level, it.rarity.name());
        let mut lines: Vec<(String, Color)> = vec![(format!("Slot: {} (Score {})", it.slot.name(), it.score()), DIM)];
        let eq = w.hero.item_in(it.slot);
        for k in StatKey::ALL {
            let nf = it.mods.add[k.idx()];
            let ef = eq.map_or(0, |e| e.mods.add[k.idx()]);
            let diff = nf - ef;
            if nf != 0 || diff != 0 {
                let d_txt = if diff > 0 {
                    format!(" (+{})", diff)
                } else if diff < 0 {
                    format!(" ({})", diff)
                } else {
                    String::new()
                };
                let col = if diff > 0 { OK } else if diff < 0 { BAD } else { INK };
                lines.push((format!("  {}: {}{}", k.name(), nf, d_txt), col));
            }
        }
        lines.push(("Left-click: Equip/Swap  |  Right-click: Salvage".into(), GOLD));
        self.draw_floating_box(&title, &lines);
    }

    fn draw_confirm_recall(&self, w: &World, sw: f32, sh: f32) {
        draw_rectangle(0.0, 0.0, sw, sh, BG.with_alpha(0.78));
        let (bw, bh) = (400.0, 156.0);
        let (x, y) = ((sw - bw) * 0.5, (sh - bh) * 0.5);
        draw_rectangle(x, y, bw, bh, PANEL);
        draw_rectangle_lines(x, y, bw, bh, 2.0, GOLD);
        ctext("EMERGENCY RECALL", x + bw * 0.5, y + 14.0, 18, GOLD);
        let safe = w.map.dist(w.hero.node, w.map.campfire) <= 3;
        let msg = if safe {
            "You are close to the Campfire. Return immediately with 100% of your carried loot?"
        } else {
            "Leave the loop immediately? You will keep 60% of carried loot (walk to Campfire for 100%)."
        };
        wrap(msg, x + 22.0, y + 48.0, bw - 44.0, 12, INK);
        let yes_r = Rect { x: x + 28.0, y: y + bh - 44.0, w: 162.0, h: 30.0 };
        let no_r = Rect { x: x + bw - 190.0, y: y + bh - 44.0, w: 162.0, h: 30.0 };
        draw_rectangle(yes_r.x, yes_r.y, yes_r.w, yes_r.h, BAD.with_alpha(0.25));
        draw_rectangle_lines(yes_r.x, yes_r.y, yes_r.w, yes_r.h, 1.5, BAD);
        ctext("RECALL NOW [Enter]", yes_r.x + yes_r.w * 0.5, yes_r.y + 7.0, 12, PURE);
        draw_rectangle(no_r.x, no_r.y, no_r.w, no_r.h, RAISE);
        draw_rectangle_lines(no_r.x, no_r.y, no_r.w, no_r.h, 1.5, OK);
        ctext("KEEP WALKING [Esc]", no_r.x + no_r.w * 0.5, no_r.y + 7.0, 12, OK);
    }

    fn draw_building_tooltip(&self, w: &World, key: crate::base::BuildingKey) {
        let def = key.def();
        let lvl = w.base.level(key);
        let maxed = lvl >= def.max_level as u32;
        let title = format!("{} (Lv {}/{})", def.name, lvl, def.max_level);
        let mut lines: Vec<(String, Color)> = vec![(def.desc.to_string(), INK)];
        if maxed {
            lines.push(("Maximum level reached.".into(), GOLD));
        } else {
            let cost = w.base.cost(key, lvl);
            lines.push(("Cost to build/upgrade:".into(), DIM));
            for (rk, need) in cost.non_zero() {
                let have = w.bank.get(rk);
                let col = if have >= need { OK } else { BAD };
                lines.push((format!("  {}: {} / {}", rk.name(), have, need), col));
            }
        }
        self.draw_floating_box(&title, &lines);
    }

    /// Floating tooltip clamped strictly inside the board pane (never overlaps the right sidebar).
    fn draw_floating_box_board(&self, title: &str, lines: &[(String, Color)]) {
        let (mx, my) = mouse_position();
        let bw = 280.0;
        let inner_w = bw - 20.0;
        let body_h: f32 = lines
            .iter()
            .map(|(txt, _)| measure_wrap_height(txt, inner_w, 11) + 4.0)
            .sum();
        let bh = 36.0 + body_h + 10.0;
        let max_x = (screen_width() - PANEL_W - bw - 10.0).max(8.0);
        let sh = screen_height();
        let mut x = mx + 16.0;
        let mut y = my + 16.0;
        if x > max_x {
            x = (mx - bw - 14.0).clamp(8.0, max_x);
        }
        if y + bh > sh - 8.0 {
            y = (sh - bh - 8.0).max(TOP_H + 6.0);
        }
        self.draw_floating_box_at(x, y, bw, bh, title, lines);
    }

    fn draw_floating_box(&self, title: &str, lines: &[(String, Color)]) {
        let (mx, my) = mouse_position();
        let bw = 290.0;
        let inner_w = bw - 20.0;
        let body_h: f32 = lines
            .iter()
            .map(|(txt, _)| measure_wrap_height(txt, inner_w, 11) + 4.0)
            .sum();
        let bh = 36.0 + body_h + 10.0;
        let sw = screen_width();
        let sh = screen_height();
        let mut x = mx + 16.0;
        let mut y = my + 16.0;
        if x + bw > sw - 8.0 {
            x = (mx - bw - 14.0).max(8.0);
        }
        if y + bh > sh - 8.0 {
            y = (sh - bh - 8.0).max(8.0);
        }
        self.draw_floating_box_at(x, y, bw, bh, title, lines);
    }

    fn draw_floating_box_at(&self, x: f32, y: f32, bw: f32, bh: f32, title: &str, lines: &[(String, Color)]) {
        let inner_w = bw - 20.0;
        // Subtle drop shadow
        draw_rectangle(x + 4.0, y + 4.0, bw, bh, Color::new(0.0, 0.0, 0.0, 0.55));
        draw_rectangle(x, y, bw, bh, BG.with_alpha(0.97));
        draw_rectangle_lines(x, y, bw, bh, 1.5, GOLD);
        ltext(title, x + 10.0, y + 8.0, 14, GOLD);
        draw_rectangle(x + 8.0, y + 27.0, bw - 16.0, 1.0, EDGE.with_alpha(0.75));
        let mut ty = y + 33.0;
        for (txt, col) in lines {
            ty = wrap(txt, x + 10.0, ty, inner_w, 11, *col) + 4.0;
        }
    }

    fn draw_gambits(&self, w: &World, sw: f32, sh: f32) {
        draw_rectangle(0.0, 0.0, sw, sh, BG.with_alpha(0.84));
        let bw = 540.0;
        let bh = 360.0;
        let x = (sw - bw) * 0.5;
        let y = (sh - bh) * 0.5;
        draw_rectangle(x, y, bw, bh, PANEL);
        draw_rectangle_lines(x, y, bw, bh, 2.0, GOLD);
        ctext("AUTO-CAST GAMBITS", x + bw * 0.5, y + 12.0, 20, GOLD);
        ctext("Evaluated top-to-bottom in battle. Click condition to cycle.", x + bw * 0.5, y + 38.0, 12, DIM);

        // Row 0: Potion gambit
        ltext("Drink Potion", x + 24.0, y + 71.0, 14, OK);
        let pot_pill = Rect { x: x + bw - 210.0, y: y + 66.0, w: 184.0, h: 28.0 };
        draw_rectangle(pot_pill.x, pot_pill.y, pot_pill.w, pot_pill.h, RAISE);
        draw_rectangle_lines(pot_pill.x, pot_pill.y, pot_pill.w, pot_pill.h, 1.2, OK);
        ctext(w.hero.potion_gambit.label(), pot_pill.x + pot_pill.w * 0.5, pot_pill.y + 6.0, 12, INK);

        // Ability rows
        for (i, ab) in w.hero.abilities.iter().enumerate() {
            let ry = y + 114.0 + i as f32 * 44.0;
            let up_r = Rect { x: x + 20.0, y: ry, w: 28.0, h: 28.0 };
            let dn_r = Rect { x: x + 52.0, y: ry, w: 28.0, h: 28.0 };
            draw_rectangle(up_r.x, up_r.y, up_r.w, up_r.h, RAISE);
            draw_rectangle_lines(up_r.x, up_r.y, up_r.w, up_r.h, 1.0, EDGE);
            ctext("^", up_r.x + 14.0, up_r.y + 6.0, 12, INK);
            draw_rectangle(dn_r.x, dn_r.y, dn_r.w, dn_r.h, RAISE);
            draw_rectangle_lines(dn_r.x, dn_r.y, dn_r.w, dn_r.h, 1.0, EDGE);
            ctext("v", dn_r.x + 14.0, dn_r.y + 6.0, 12, INK);

            let meta = if ab.def.cost > 0 {
                format!("{} ({} MP)", ab.def.name, ab.def.cost)
            } else {
                ab.def.name.to_string()
            };
            ltext(&meta, x + 90.0, ry + 5.0, 14, GOLD);

            let pill_r = Rect { x: x + bw - 210.0, y: ry, w: 184.0, h: 28.0 };
            let off = ab.gambit == crate::hero::GambitCond::Disabled;
            draw_rectangle(pill_r.x, pill_r.y, pill_r.w, pill_r.h, if off { BG } else { RAISE });
            draw_rectangle_lines(pill_r.x, pill_r.y, pill_r.w, pill_r.h, 1.2, if off { EDGE } else { INFO });
            ctext(ab.gambit.label(), pill_r.x + pill_r.w * 0.5, pill_r.y + 6.0, 12, if off { DIM } else { PURE });
        }

        let close_r = Rect { x: x + bw - 96.0, y: y + bh - 42.0, w: 76.0, h: 28.0 };
        draw_rectangle(close_r.x, close_r.y, close_r.w, close_r.h, RAISE);
        draw_rectangle_lines(close_r.x, close_r.y, close_r.w, close_r.h, 1.2, GOLD);
        ctext("DONE", close_r.x + close_r.w * 0.5, close_r.y + 6.0, 12, GOLD);
    }

    fn ability_list(&self, w: &World, x: f32, y: f32, pw: f32) -> f32 {
        let mut y = self.section(x, y, pw, "GAMBITS  [G to edit]") + 2.0;
        for ab in w.hero.abilities.iter() {
            let ready = ab.cd <= 0.0;
            let off = ab.gambit == crate::hero::GambitCond::Disabled;
            let col = if off { DIM.with_alpha(0.5) } else if ready { INK } else { DIM };
            ltext(ab.def.name, x, y, 12, col);
            let cond = if off { "OFF" } else { ab.gambit.label() };
            ltext(cond, x + 122.0, y, 11, if off { DIM.with_alpha(0.5) } else { INFO });
            y += 16.0;
        }
        y += 4.0;
        y = self.section(x, y, pw, "FIELD") + 2.0;
        let foes = w.enemies.iter().filter(|e| e.alive && !e.ally).count();
        let placed = w.map.grid.values().filter(|c| c.card().is_some()).count() + w.map.card_count();
        ltext(&format!("{} enemies   {} terrain   {} loop", foes, placed, w.map.ring), x, y, 11, DIM);
        y + 16.0
    }

    fn draw_hand(&self, w: &World, v: &View) {
        draw_rectangle(v.hand.x, v.hand.y, v.hand.w, v.hand.h, PANEL);
        draw_rectangle_lines(v.hand.x, v.hand.y, v.hand.w, v.hand.h, 1.0, EDGE);
        let rects = self.card_rects(w.deck.hand.len());
        let hand_n = w.deck.hand.len();
        // Draw non-hovered cards first, then hovered card LAST so it always sits cleanly on top!
        let mut order: Vec<usize> = (0..hand_n).collect();
        if let Some(hc) = self.hover_card {
            order.retain(|&i| i != hc);
            if hc < hand_n {
                order.push(hc);
            }
        }
        for i in order {
            let kind = w.deck.hand[i];
            if self.drag.as_ref().map_or(false, |d| d.hand == i) {
                continue;
            }
            let r = rects[i];
            let hovered = self.hover_card == Some(i);
            let sel = self.selected_card_click == Some(i) || hovered;
            let sp = self.card_springs.get(i);
            let pos = sp.map_or(Vec2::new(r.x, r.y), |s| s.pos);
            let lift = sp.map_or(0.0, |s| s.lift);
            let rot = sp.map_or(0.0, |s| s.rot);
            let scale = sp.map_or(1.0, |s| s.scale);
            let idle_bob = (self.clock * 2.2 + i as f32 * 0.9).sin() * 1.3;
            let cx = pos.x;
            let cy = pos.y - lift + idle_bob;
            let pivot_x = cx + CARD_W * 0.5;
            let pivot_y = cy + CARD_H * 0.5;
            draw_with_card_transform(pivot_x, pivot_y, rot, scale, || {
                draw_rectangle(cx + 4.0, cy + 5.0 + lift * 0.35, CARD_W, CARD_H, Color::new(0.0, 0.0, 0.0, 0.48));
                self.draw_card_at(kind, cx, cy, sel, hovered, i);
            });
        }
        let hint = match w.phase {
            Phase::Expedition => {
                "Drag/click cards onto grid  |  Space: Pause  |  G: Gambits  |  C: Gear  |  X: Camp  |  Scroll: Zoom"
            }
            _ if w.deck.hand.is_empty() => {
                "Build Camp structures or click BEGIN EXPEDITION (E)  |  G: Gambits  |  C: Gear  |  H: Help"
            }
            _ => {
                "Drag/click cards onto green grid tiles  |  Road cards expand the loop  |  BEGIN EXPEDITION (E)  |  G: Gambits"
            }
        };
        ctext(hint, v.hand.x + v.hand.w * 0.5, v.hand.y + v.hand.h - 19.0, 12, DIM);
    }

    fn draw_card(&self, kind: CardKind, x: f32, y: f32, ghost: bool, sheen: bool) {
        let def = kind.def();
        let cat_col = if kind == CardKind::Road {
            GOLD
        } else if !def.spawn.is_empty() {
            BAD
        } else if def.yield_res.is_some() {
            OK
        } else {
            Color::new(0.75, 0.45, 0.95, 1.0)
        };
        draw_rectangle(x, y, CARD_W, CARD_H, (RAISE).with_alpha(if ghost { 0.96 } else { 1.0 }));
        // 4px color-coded category header strip (Resource / Spawner / Road / Arcane)
        draw_rectangle(x + 1.0, y + 1.0, CARD_W - 2.0, 4.0, cat_col);
        draw_rectangle_lines(
            x,
            y,
            CARD_W,
            CARD_H,
            if ghost { 2.0 } else { 1.0 },
            if ghost { GOLD } else { EDGE },
        );
        let art_h = 70.0;
        let art_y = y + 12.0;
        draw_rectangle(x + 8.0, art_y, CARD_W - 16.0, art_h, BG.with_alpha(0.88));
        draw_rectangle_lines(
            x + 8.0,
            art_y,
            CARD_W - 16.0,
            art_h,
            1.0,
            tint(def.palette).with_alpha(0.60),
        );
        self.atlas.draw(
            SpriteId::card(kind),
            x + CARD_W * 0.5,
            art_y + art_h * 0.5,
            art_h * 0.80,
            SpriteDrawParams {
                phase: SpriteAtlas::anim_phase(self.clock, 2.4, kind as usize as f32 * 0.5),
                ambient: [0.96, 0.93, 0.98],
                light: 0.45,
                ..Default::default()
            },
        );
        // Subtle diagonal specular hover sheen sweep across the card face!
        if sheen {
            let sweep = ((self.clock * 1.4).fract() * (CARD_W + 40.0)) - 20.0;
            draw_line(
                (x + sweep).clamp(x + 2.0, x + CARD_W - 2.0),
                y + 5.0,
                (x + sweep - 26.0).clamp(x + 2.0, x + CARD_W - 2.0),
                y + CARD_H - 4.0,
                10.0,
                Color::new(1.0, 1.0, 1.0, 0.08),
            );
        }
        // Small role pip in top-right of art frame (crimson = spawns monsters, green = peaceful)
        draw_circle(x + CARD_W - 14.0, art_y + 7.0, 3.0, cat_col.with_alpha(0.90));

        let name = kind.name();
        let size: u16 = 13;
        let scale = ((CARD_W - 10.0) / text_width(name, size)).min(1.0);
        let f = font();
        draw_text_ex(
            name,
            x + CARD_W * 0.5 - text_width(name, size) * scale * 0.5,
            y + CARD_H - 22.0,
            TextParams {
                font: Some(&f),
                font_size: px(size),
                font_scale: scale,
                color: INK,
                ..Default::default()
            },
        );
        let sub = if kind == CardKind::Road {
            "Expand loop".to_string()
        } else if let Some((rk, amt)) = def.yield_res {
            format!("+{} {}", amt, rk.name())
        } else {
            "Special".to_string()
        };
        ctext(&sub, x + CARD_W * 0.5, y + CARD_H - 17.0, 10, GOLD.with_alpha(0.85));
    }

    fn draw_card_at(&self, kind: CardKind, x: f32, y: f32, sel: bool, sheen: bool, index: usize) {
        self.draw_card(kind, x, y, false, sheen);
        if sel {
            draw_rectangle_lines(x - 2.0, y - 2.0, CARD_W + 4.0, CARD_H + 4.0, 2.0, GOLD);
        }
        // Clean dark hotkey badge pill sitting cleanly outside the art frame corner.
        draw_rectangle(x + 3.0, y + 6.0, 14.0, 14.0, BG.with_alpha(0.95));
        draw_rectangle_lines(x + 3.0, y + 6.0, 14.0, 14.0, 1.0, if sel { GOLD } else { EDGE });
        ctext(&(index + 1).to_string(), x + 10.0, y + 7.0, 10, if sel { GOLD } else { DIM });
    }
}

// ---------------------------------------------------------------- overlays
//
// The select, boon-choice, death and character screens read the same state the terminal
// does and write nothing: a click on one of them is turned into the `In` a key would send,
// in `input`, and drawn here. Overlay geometry lives in these three functions so the pixels
// you see are exactly the pixels the click test uses.

impl Gui {
    fn class_rects(&self, sw: f32, sh: f32) -> Vec<Rect> {
        let (cw, ch, gap) = (268.0, 306.0, 24.0);
        let n = HeroClass::ALL.len() as f32;
        let total = cw * n + gap * (n - 1.0);
        let x0 = (sw - total) * 0.5;
        let y0 = (sh - ch) * 0.5 + 26.0;
        (0..HeroClass::ALL.len())
            .map(|i| {
                Rect {
                    x: x0 + i as f32 * (cw + gap),
                    y: y0,
                    w: cw,
                    h: ch,
                }
            })
            .collect()
    }

    fn boon_rects(&self, sw: f32, sh: f32, n: usize) -> Vec<Rect> {
        let (bw, bh, gap) = (296.0, 200.0, 20.0);
        let total = bw * n as f32 + gap * (n as f32 - 1.0).max(0.0);
        let x0 = (sw - total) * 0.5;
        let y0 = (sh - bh) * 0.5;
        (0..n)
            .map(|i| Rect {
                x: x0 + i as f32 * (bw + gap),
                y: y0,
                w: bw,
                h: bh,
            })
            .collect()
    }

    fn draw_class_select(&self, sw: f32, sh: f32) {
        draw_rectangle(0.0, 0.0, sw, sh, BG);
        ctext("RUSTY HERO WALKER", sw * 0.5, sh * 0.13, 40, GOLD);
        ctext(
            "walk the loop, place the world, survive the night",
            sw * 0.5,
            sh * 0.13 + 46.0,
            15,
            DIM,
        );
        let (mx, my) = mouse_position();
        let m = Vec2::new(mx, my);
        let rects = self.class_rects(sw, sh);
        for (i, &class) in HeroClass::ALL.iter().enumerate() {
            let r = rects[i];
            let hover = inside(r, m);
            let sel = i == self.app.chosen % HeroClass::ALL.len();
            bevel_rect(
                r,
                if hover { Color::new(0.18, 0.16, 0.22, 1.0) } else { RAISE },
                if sel || hover { GOLD } else { Color::new(0.30, 0.28, 0.36, 1.0) },
                if sel || hover { GOLD.with_alpha(0.6) } else { Color::new(0.06, 0.05, 0.08, 1.0) },
            );
            self.atlas.draw(
                SpriteId::hero(class),
                r.x + r.w * 0.5,
                r.y + 92.0,
                96.0,
                SpriteDrawParams {
                    phase: SpriteAtlas::anim_phase(self.clock, 4.0, i as f32 * 1.1),
                    ambient: [0.98, 0.95, 1.0],
                    light: if sel || hover { 0.65 } else { 0.35 },
                    rim_col: [GOLD.r, GOLD.g, GOLD.b],
                    rim_str: if sel || hover { 0.80 } else { 0.0 },
                    ..Default::default()
                },
            );
            ctext(
                class.name(),
                r.x + r.w * 0.5,
                r.y + 166.0,
                22,
                if sel || hover { GOLD } else { INK },
            );
            wrap(class.desc(), r.x + 22.0, r.y + 202.0, r.w - 44.0, 13, DIM);
        }
        ctext(
            "click a class   ·   arrows + Enter   ·   R new seed   ·   Q quit",
            sw * 0.5,
            sh - 64.0,
            15,
            DIM,
        );
        ctext(&format!("seed {}", self.app.seed), sw * 0.5, sh - 40.0, 15, INK);
    }

    fn draw_boons(&self, w: &World, sw: f32, sh: f32) {
        draw_rectangle(0.0, 0.0, sw, sh, (BG).with_alpha(0.88));
        ctext("CHOOSE A BOON", sw * 0.5, sh * 0.13, 30, GOLD);
        let (mx, my) = mouse_position();
        let m = Vec2::new(mx, my);
        let rects = self.boon_rects(sw, sh, w.pending_boons.len());
        for (i, b) in w.pending_boons.iter().enumerate() {
            let r = rects[i];
            let hover = inside(r, m);
            bevel_rect(
                r,
                if hover { Color::new(0.19, 0.17, 0.24, 1.0) } else { RAISE },
                if hover { GOLD } else { Color::new(0.32, 0.30, 0.40, 1.0) },
                if hover { GOLD.with_alpha(0.65) } else { Color::new(0.06, 0.05, 0.08, 1.0) },
            );
            if hover {
                draw_rectangle_lines(r.x - 1.0, r.y - 1.0, r.w + 2.0, r.h + 2.0, 2.0, GOLD);
            }
            ctext(&(i + 1).to_string(), r.x + r.w * 0.5, r.y + 12.0, 24, if hover { PURE } else { GOLD });
            ctext(b.name(), r.x + r.w * 0.5, r.y + 50.0, 18, if hover { GOLD } else { INK });
            wrap(b.desc(), r.x + 22.0, r.y + 86.0, r.w - 44.0, 14, if hover { INK } else { DIM });
        }
        ctext(
            "click a boon (pick 1 of 3)   -   or press 1-3",
            sw * 0.5,
            (sh + 200.0) * 0.5,
            15,
            DIM,
        );
    }

    fn draw_over(&self, w: &World, sw: f32, sh: f32) {
        let won = w.phase == Phase::Victory;
        let c = if won { OK } else { BAD };
        draw_rectangle(0.0, 0.0, sw, sh, (BG).with_alpha(0.9));
        let bw = 660.0;
        let bh = 440.0;
        let x = (sw - bw) * 0.5;
        let y = (sh - bh) * 0.5;
        draw_rectangle(x, y, bw, bh, PANEL);
        draw_rectangle_lines(x, y, bw, bh, 2.0, c);
        ctext(
            if won { "YOU WALKED OUT" } else { "YOU DIED" },
            sw * 0.5,
            y + 24.0,
            34,
            c,
        );
        ctext(
            &format!("{}  |  day {}  |  seed {}", w.hero.class.name(), w.day, w.seed),
            sw * 0.5,
            y + 66.0,
            15,
            DIM,
        );
        let mut stats_y0 = y + 124.0;
        if !won {
            if let Some(recap) = &w.battle.death_recap {
                let rh = measure_wrap_height(recap, bw - 72.0, 11) + 12.0;
                draw_rectangle(x + 28.0, y + 88.0, bw - 56.0, rh, Color::new(0.18, 0.06, 0.08, 0.92));
                draw_rectangle_lines(x + 28.0, y + 88.0, bw - 56.0, rh, 1.0, BAD);
                wrap(recap, x + 36.0, y + 94.0, bw - 72.0, 11, INK);
                stats_y0 = (y + 96.0 + rh).max(stats_y0);
            }
        }

        let r = &w.run;
        let rows = [
            ("level", w.hero.level.to_string()),
            ("kills", r.kills.to_string()),
            ("bosses", r.bosses.to_string()),
            ("loops", r.loops.to_string()),
            ("cards placed", r.cards_placed.to_string()),
            ("best day", r.best_day.to_string()),
            ("damage dealt", r.damage_dealt.to_string()),
            ("items found", r.items_found.to_string()),
            ("story stage", r.story_stage.to_string()),
            ("deaths", w.hero.deaths.to_string()),
        ];
        let col_w = (bw - 96.0) * 0.5;
        let per = (rows.len() + 1) / 2;
        for (i, (k, v)) in rows.iter().enumerate() {
            let col = i / per;
            let row = i % per;
            let cx = x + 36.0 + col as f32 * (col_w + 24.0);
            let cy = stats_y0 + row as f32 * 26.0;
            ltext(k, cx, cy, 15, DIM);
            ltext(v, cx + col_w - text_width(v, 15), cy, 15, INK);
        }

        ctext(
            "click   ·   or press Enter to walk again",
            sw * 0.5,
            y + bh - 44.0,
            15,
            GOLD,
        );
    }

    /// The how-to-play overlay. Pure presentation: a written-down version of the NEXT
    /// panel's promise, so a stuck player always has the whole rulebook one key away.
    fn draw_help(&self, sw: f32, sh: f32) {
        draw_rectangle(0.0, 0.0, sw, sh, (BG).with_alpha(0.93));
        let bw = (sw - 120.0).clamp(560.0, 860.0);
        let bh = (sh - 80.0).clamp(420.0, 640.0);
        let x = (sw - bw) * 0.5;
        let y = (sh - bh) * 0.5;
        draw_rectangle(x, y, bw, bh, PANEL);
        draw_rectangle_lines(x, y, bw, bh, 2.0, GOLD);
        ctext("HOW TO PLAY", sw * 0.5, y + 16.0, 26, GOLD);
        ctext(
            "walk the loop, shape the board, survive until the boss dies",
            sw * 0.5,
            y + 50.0,
            14,
            DIM,
        );

        let lx = x + 30.0;
        let lw = bw - 60.0;
        let mut ly = y + 84.0;
        let sections: [(&str, &[(&str, &str)]); 4] = [
            (
                "THE IDEA",
                &[
                    (
                        "",
                        "Your hero walks the loop alone and fights on their own. You win by \n shaping the world around them: buildings at camp, cards on the \n board, boons between loops. Kill the boss before your HP runs out.",
                    ),
                ],
            ),
            (
                "AT CAMP",
                &[
                    ("E", "begin the expedition"),
                    ("up/down + Enter", "pick and build from the BUILD list"),
                    ("P", "place mode: click a tile, then the selected card goes down"),
                    ("R", "rites, once unlocked"),
                ],
            ),
            (
                "ON THE LOOP",
                &[
                    ("drag", "a card from your hand onto any tile to place it"),
                    ("1 2 3", "fire hero abilities"),
                    ("P", "drink a potion"),
                    ("Space", "pause"),
                    ("X", "return to camp early"),
                ],
            ),
            (
                "ANY TIME",
                &[
                    ("C", "character sheet"),
                    ("H or Esc", "close this screen"),
                    ("Q", "quit"),
                ],
            ),
        ];
        for (title, rows) in sections {
            ltext(title, lx, ly, 14, GOLD);
            draw_rectangle(lx, ly + 19.0, lw, 1.0, EDGE);
            ly += 27.0;
            for (key, desc) in rows {
                if desc.is_empty() {
                    ly = wrap(key, lx + 8.0, ly, lw - 8.0, 12, INK) + 2.0;
                    continue;
                }
                ltext(key, lx + 8.0, ly, 12, INK);
                ly = wrap(desc, lx + 150.0, ly, lw - 158.0, 12, DIM) + 1.0;
            }
            ly += 8.0;
        }
        ctext("H closes", sw * 0.5, y + bh - 30.0, 13, DIM);
    }

    /// The character screen. Pure presentation: everything on it is a read of the world.
    fn draw_sheet(&self, w: &World, sw: f32, sh: f32) {
        let h = &w.hero;
        let st = h.stats();
        let bw = (sw - 100.0).clamp(460.0, 860.0);
        let bh = (sh - 70.0).clamp(340.0, 680.0);
        let x = (sw - bw) * 0.5;
        let y = (sh - bh) * 0.5;
        let bottom = y + bh - 34.0;
        draw_rectangle(0.0, 0.0, sw, sh, (BG).with_alpha(0.84));
        draw_rectangle(x, y, bw, bh, PANEL);
        draw_rectangle_lines(x, y, bw, bh, 2.0, GOLD);
        ctext("CHARACTER", sw * 0.5, y + 12.0, 22, GOLD);

        // ---------------------------------------------------------- left: the hero
        let lw = 214.0;
        let lx = x + 24.0;
        let rx = lx + lw + 26.0;
        let rw = (x + bw - 24.0) - rx;

        self.atlas.draw(
            SpriteId::hero(h.class),
            lx + lw * 0.5,
            y + 92.0,
            92.0,
            SpriteDrawParams {
                phase: SpriteAtlas::anim_phase(self.clock, 3.8, 0.0),
                ambient: [0.98, 0.95, 1.0],
                light: 0.55,
                rim_col: [GOLD.r, GOLD.g, GOLD.b],
                rim_str: 0.55,
                ..Default::default()
            },
        );
        ctext(
            &format!("{}  ·  level {}", h.class.name(), h.level),
            lx + lw * 0.5,
            y + 156.0,
            16,
            INK,
        );
        let xp = h.xp.max(0) as f32 / h.xp_next().max(1) as f32;
        self.bar(lx, y + 182.0, lw, 8.0, xp, INFO);
        ltext(
            &format!("xp {}/{}", h.xp, h.xp_next()),
            lx,
            y + 194.0,
            12,
            DIM,
        );
        self.bar(lx, y + 214.0, lw, 13.0, h.life_frac(), BAD);
        ltext(
            &format!("HP {} / {}", st.get(StatKey::Life), st.get(StatKey::LifeMax)),
            lx,
            y + 216.0,
            12,
            INK,
        );
        let mana = st.get(StatKey::ManaMax).max(1);
        self.bar(lx, y + 236.0, lw, 9.0, st.get(StatKey::Mana) as f32 / mana as f32, INFO);

        let mut ly = y + 262.0;
        ly = kv("shield", &h.shield.to_string(), lx, ly, lw);
        ly = kv(
            "potions",
            &format!("{} / {}", h.potions, h.potion_max),
            lx,
            ly,
            lw,
        );
        ly = kv("trophies", &h.trophies.to_string(), lx, ly, lw);
        ly = kv("kills", &h.kills.to_string(), lx, ly, lw);
        ly = kv("loops survived", &h.loops_survived.to_string(), lx, ly, lw);
        if ly < bottom {
            ltext("bank", lx, ly, 13, DIM);
            wrap(&res_text(&w.bank), lx, ly + 17.0, lw, 13, INK);
        }

        // ---------------------------------------------------------- right: numbers
        let mut ry = y + 46.0;
        ry = self.section(rx, ry, rw, "STATS") + 6.0;

        let mut stats: Vec<(String, String)> = Vec::new();
        for k in StatKey::ALL {
            let v = st.get(k);
            if v != 0 {
                stats.push((k.name().to_string(), v.to_string()));
            }
        }
        let col_w = rw * 0.5;
        let per = (stats.len() + 1) / 2;
        for (i, (k, v)) in stats.iter().enumerate() {
            let col = i / per;
            let cx = rx + col as f32 * col_w;
            let cy = ry + (i % per) as f32 * 18.0;
            if cy > bottom {
                break;
            }
            ltext(k, cx, cy, 13, DIM);
            ltext(v, cx + col_w - 46.0, cy, 13, INK);
        }
        ry += (per as f32) * 18.0 + 10.0;

        if !h.statuses.list.is_empty() {
            let s: Vec<String> = h
                .statuses
                .list
                .iter()
                .map(|s| format!("{} {}", s.kind.name(), s.stacks))
                .collect();
            ry = wrap(&s.join("  "), rx, ry, rw, 13, Color::new(0.85, 0.55, 0.95, 1.0));
            ry += 6.0;
        }

        ry = self.section(rx, ry, rw, "EQUIPPED") + 4.0;
        for (i, it) in h.equipment.iter().enumerate() {
            if ry > bottom {
                break;
            }
            ltext(Slot::ALL[i].name(), rx, ry, 13, DIM);
            match it {
                Some(it) => ltext(&it.display(), rx + 74.0, ry, 13, INK),
                None => ltext("-", rx + 74.0, ry, 13, EDGE),
            }
            ry += 18.0;
        }

        ry += 8.0;
        ry = self.section(rx, ry, rw, "CARRIED") + 4.0;
        if h.inventory.is_empty() {
            ltext("nothing", rx, ry, 13, EDGE);
        }
        for it in h.inventory.iter() {
            if ry > bottom {
                break;
            }
            ltext(
                &format!("{}  {}", it.rarity.name(), it.display()),
                rx,
                ry,
                13,
                tint(it.rarity.palette()),
            );
            ry += 18.0;
        }
        ltext(
            &format!("{}/{} slots", h.inventory.len(), h.inventory_cap),
            rx,
            bottom - 14.0,
            12,
            DIM,
        );

        ctext("C or Esc closes", sw * 0.5, bottom + 8.0, 14, DIM);
    }
}

/// A key/value line; returns the y the next line starts at.
fn kv(k: &str, v: &str, x: f32, y: f32, w: f32) -> f32 {
    ltext(k, x, y, 13, DIM);
    ltext(v, x + w - text_width(v, 13), y, 13, INK);
    y + 21.0
}
