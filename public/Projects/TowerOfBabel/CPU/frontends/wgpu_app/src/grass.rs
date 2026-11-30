//! Lush multi-species swaying grass & wildflower meadow (inspired by 3DModelRacing GrassStudy).
//! Features 5-color depth gradients, 4 flora species (curved blades, clover tufts, tall plumes,
//! and wildflowers/petals), and cohesive wave-randomized directional wind.

use bytemuck::{Pod, Zeroable};
use tower_of_babel::rng::Mulberry32;
use tower_of_babel::world::{BiomeId, CellType, World, CHUNK_SIZE};
use wgpu::util::DeviceExt;

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct GrassVertex {
    pos: [f32; 3],
    uv: [f32; 2],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct GrassInstance {
    pub pos_yaw: [f32; 4], // xyz = world pos, w = yaw
    pub style: [f32; 4],   // x = heightScale, y = lean, z = plantType (0..3), w = colorSeed
    pub color: [f32; 4],   // rgb = linear tip color, a = clusterTint
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct GrassUniforms {
    view_proj: [[f32; 4]; 4],
    wind: [f32; 4], // x: wind_dir.x, y: wind_dir.y, z: wind_speed, w: time
}

const GRASS_SHADER: &str = r#"
struct GrassUniforms {
    view_proj: mat4x4<f32>,
    wind: vec4<f32>,
};
@group(0) @binding(0) var<uniform> u: GrassUniforms;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) t: f32,
    @location(1) plant_type: f32,
    @location(2) color_seed: f32,
    @location(3) tip_col: vec3<f32>,
    @location(4) shade: f32,
};

@vertex
fn vs_main(
    @location(0) pos: vec3<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) inst_pos: vec4<f32>,
    @location(3) inst_style: vec4<f32>,
    @location(4) inst_col: vec4<f32>,
) -> VsOut {
    let t = uv.y;
    let side = uv.x;
    let yaw = inst_pos.w;
    let plant_type = inst_style.z;
    let h_mod = select(select(select(1.0, 0.78, plant_type > 0.5), 1.24, plant_type > 1.5), 1.05, plant_type > 2.5);
    let h = 0.26 * inst_style.x * h_mod;

    // Soft velvety blade width profiling (wider, softer organic tufts instead of thin spikes)
    var w_mult = 1.0 - t * 0.68;
    if (plant_type > 2.5) {
        let blossom = smoothstep(0.66, 0.92, t);
        w_mult = mix(0.55, 2.35, blossom);
    } else if (plant_type > 1.5) {
        let plume = smoothstep(0.58, 0.88, t);
        w_mult = mix(0.85, 1.50, plume);
    } else if (plant_type > 0.5) {
        w_mult *= 1.65;
    }
    let w = 0.092 * w_mult;

    // Cohesive directional wave wind from World
    let wdir = normalize(u.wind.xy + vec2<f32>(0.0001, 0.0));
    let wspd = u.wind.z;
    let time = u.wind.w;
    let proj = dot(inst_pos.xz, wdir);
    let wave1 = sin(proj * 0.24 - time * (1.8 + wspd * 1.15));
    let wave2 = sin(proj * 0.52 + inst_pos.x * 0.17 - time * (2.9 + wspd * 1.4));
    let gust = (wave1 * 0.65 + wave2 * 0.35 + 0.35) * wspd * 0.22;

    let c = cos(yaw);
    let s = sin(yaw);
    let curve = t * t;
    let lean_z = inst_style.y * curve * h;
    let local = vec3<f32>(side * w * 0.5, pos.y * h - lean_z * 0.24, lean_z);
    let rotated = vec3<f32>(local.x * c - local.z * s, local.y, local.x * s + local.z * c);

    let sway_scale = select(1.0, 1.35, plant_type > 1.5);
    let wind_disp = gust * curve * h * sway_scale;
    let world_pos = inst_pos.xyz + rotated + vec3<f32>(wdir.x * wind_disp, -abs(wind_disp) * 0.26 - 0.04, wdir.y * wind_disp);

    // Macro patchiness + wind-tilt shimmer
    let patch_v = sin(inst_pos.x * 0.11 + inst_pos.z * 0.09) * 0.5 + 0.5;
    let shimmer = 1.0 + clamp(gust, 0.0, 0.65) * 0.35 * t;
    let shade = (0.82 + patch_v * 0.24) * shimmer;

    var out: VsOut;
    out.clip_pos = u.view_proj * vec4<f32>(world_pos, 1.0);
    out.t = t;
    out.plant_type = plant_type;
    out.color_seed = inst_style.w;
    out.tip_col = inst_col.rgb * mix(vec3<f32>(0.86, 1.03, 0.82), vec3<f32>(1.10, 0.96, 0.78), inst_col.a);
    out.shade = shade;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    // Soft sunlit meadow gradient: roots match the ground shader seamlessly (no dark spiky stubble!)
    let c_root  = in.tip_col * 0.68;
    let c_lower = in.tip_col * 0.80;
    let c_mid   = in.tip_col * 0.94;
    let c_upper = in.tip_col * 1.06;
    let c_tip   = in.tip_col * 1.16;

    var base = mix(c_root, c_lower, smoothstep(0.0, 0.22, in.t));
    base = mix(base, c_mid, smoothstep(0.22, 0.52, in.t));
    base = mix(base, c_upper, smoothstep(0.52, 0.82, in.t));
    base = mix(base, c_tip, smoothstep(0.82, 1.0, in.t));

    // Wildflower & archival petal blossoms (ivory, goldenrod, crimson poppy, sky blue)
    if (in.plant_type > 2.5 && in.t > 0.66) {
        var fcol = vec3<f32>(0.92, 0.84, 0.64); // ivory parchment
        if (in.color_seed < 0.28) {
            fcol = vec3<f32>(0.95, 0.72, 0.12); // goldenrod
        } else if (in.color_seed < 0.56) {
            fcol = vec3<f32>(0.78, 0.14, 0.10); // crimson poppy
        } else if (in.color_seed < 0.80) {
            fcol = vec3<f32>(0.18, 0.44, 0.86); // sky-blue cornflower
        }
        base = mix(base, fcol, smoothstep(0.66, 0.88, in.t));
    }

    return vec4<f32>(base * in.shade, 1.0);
}
"#;

pub struct GrassRenderer {
    pipeline: wgpu::RenderPipeline,
    vbuf: wgpu::Buffer,
    ibuf: wgpu::Buffer,
    ubuf: wgpu::Buffer,
    bg: wgpu::BindGroup,
    index_count: u32,
    instance_buf: wgpu::Buffer,
    instance_count: u32,
    max_instances: usize,
}

impl GrassRenderer {
    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let segs = 3usize;
        let mut verts = Vec::new();
        let mut indices: Vec<u16> = Vec::new();
        for i in 0..=segs {
            let t = i as f32 / segs as f32;
            if i < segs {
                verts.push(GrassVertex { pos: [-0.5, t, 0.0], uv: [-1.0, t] });
                verts.push(GrassVertex { pos: [0.5, t, 0.0], uv: [1.0, t] });
            } else {
                verts.push(GrassVertex { pos: [0.0, 1.0, 0.0], uv: [0.0, 1.0] });
            }
        }
        for i in 0..(segs - 1) {
            let b = (i * 2) as u16;
            indices.extend_from_slice(&[b, b + 1, b + 2, b + 1, b + 3, b + 2]);
        }
        let top_base = ((segs - 1) * 2) as u16;
        indices.extend_from_slice(&[top_base, top_base + 1, top_base + 2]);

        let vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("grass_vbuf"),
            contents: bytemuck::cast_slice(&verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let ibuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("grass_ibuf"),
            contents: bytemuck::cast_slice(&indices),
            usage: wgpu::BufferUsages::INDEX,
        });
        let ubuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("grass_ubuf"),
            contents: bytemuck::bytes_of(&GrassUniforms {
                view_proj: [[0.0; 4]; 4],
                wind: [0.82, 0.57, 1.2, 0.0],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: None,
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: ubuf.as_entire_binding(),
            }],
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("grass_shader"),
            source: wgpu::ShaderSource::Wgsl(GRASS_SHADER.into()),
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[&bgl],
            push_constant_ranges: &[],
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("grass_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<GrassVertex>() as u64,
                        step_mode: wgpu::VertexStepMode::Vertex,
                        attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x2],
                    },
                    wgpu::VertexBufferLayout {
                        array_stride: std::mem::size_of::<GrassInstance>() as u64,
                        step_mode: wgpu::VertexStepMode::Instance,
                        attributes: &wgpu::vertex_attr_array![2 => Float32x4, 3 => Float32x4, 4 => Float32x4],
                    },
                ],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState {
                cull_mode: None,
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth24Plus,
                depth_write_enabled: true,
                depth_compare: wgpu::CompareFunction::Less,
                stencil: Default::default(),
                bias: Default::default(),
            }),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let max_instances = 160_000;
        let instance_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("grass_insts"),
            size: (max_instances * std::mem::size_of::<GrassInstance>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        Self {
            pipeline,
            vbuf,
            ibuf,
            ubuf,
            bg,
            index_count: indices.len() as u32,
            instance_buf,
            instance_count: 0,
            max_instances,
        }
    }

    fn biome_grass_range(biome: BiomeId) -> ([f32; 3], [f32; 3]) {
        match biome {
            BiomeId::Plains => ([0.16, 0.36, 0.08], [0.36, 0.56, 0.16]),
            BiomeId::Mountains => ([0.18, 0.34, 0.18], [0.58, 0.64, 0.58]),
            BiomeId::Ocean => ([0.14, 0.42, 0.22], [0.34, 0.58, 0.30]),
            BiomeId::Ruins => ([0.22, 0.38, 0.20], [0.52, 0.56, 0.36]),
            BiomeId::Lava => ([0.18, 0.16, 0.14], [0.28, 0.20, 0.16]),
        }
    }

    pub fn rebuild(&mut self, queue: &wgpu::Queue, world: &World, skip_chunks: &[(i32, i32)]) {
        let mut instances = Vec::with_capacity(64_000);
        for ch in world.chunks.values() {
            if ch.biome == BiomeId::Lava || skip_chunks.iter().any(|&(sx, sz)| sx == ch.cx && sz == ch.cz) {
                continue;
            }
            let (low, high) = Self::biome_grass_range(ch.biome);
            let seed = ((ch.cx as u32).wrapping_mul(73_856_093))
                ^ ((ch.cz as u32).wrapping_mul(19_349_663))
                ^ 4242;
            let mut rng = Mulberry32::new(seed);
            let origin_x = ch.cx as f32 * CHUNK_SIZE;
            let origin_z = ch.cz as f32 * CHUNK_SIZE;

            // Natural clustered 3D grass tufts & wildflowers concentrated along ridges, rims, and meadow patches
            // (The procedural terrain shader handles the lush continuous meadow ground everywhere!)
            for _ in 0..920 {
                if instances.len() >= self.max_instances {
                    break;
                }
                let lx = (rng.next_f32() - 0.5) * CHUNK_SIZE;
                let lz = (rng.next_f32() - 0.5) * CHUNK_SIZE;
                let cx_w = origin_x + lx;
                let cz_w = origin_z + lz;
                let cluster_tint = rng.next_f32();
                let mix_t = rng.next_f32();
                let sp_cluster = rng.next_f32();

                let Some(cell) = world.get_cell_at_world(cx_w, cz_w) else {
                    continue;
                };
                if cell.cell_type != CellType::Grass || cell.occupied {
                    continue;
                }
                // Favor ridges (elevation tier >= 1), chunk edges, and natural organic patches
                let near_edge = lx.abs() > CHUNK_SIZE * 0.36 || lz.abs() > CHUNK_SIZE * 0.36;
                let patch_wave = ((cx_w * 0.34).sin() * (cz_w * 0.31).cos()) * 0.5 + 0.5;
                if cell.tier == 0 && !near_edge && patch_wave < 0.58 {
                    continue;
                }

                // Smooth biome color blending within 2.5 units of neighboring chunks
                let mut col_srgb = [
                    low[0] + (high[0] - low[0]) * mix_t,
                    low[1] + (high[1] - low[1]) * mix_t,
                    low[2] + (high[2] - low[2]) * mix_t,
                ];
                let half = CHUNK_SIZE * 0.5;
                let blend_w = 2.5_f32;
                let nx = if lx > half - blend_w { 1 } else if lx < -half + blend_w { -1 } else { 0 };
                let nz = if lz > half - blend_w { 1 } else if lz < -half + blend_w { -1 } else { 0 };
                if nx != 0 {
                    if let Some(nb) = world.chunks.get(&(ch.cx + nx, ch.cz)) {
                        if nb.biome != ch.biome {
                            let (nl, nh) = Self::biome_grass_range(nb.biome);
                            let t = ((blend_w - (half - lx.abs())) / blend_w).clamp(0.0, 1.0) * 0.5;
                            for k in 0..3 {
                                let nc = nl[k] + (nh[k] - nl[k]) * mix_t;
                                col_srgb[k] += (nc - col_srgb[k]) * t;
                            }
                        }
                    }
                }
                if nz != 0 {
                    if let Some(nb) = world.chunks.get(&(ch.cx, ch.cz + nz)) {
                        if nb.biome != ch.biome {
                            let (nl, nh) = Self::biome_grass_range(nb.biome);
                            let t = ((blend_w - (half - lz.abs())) / blend_w).clamp(0.0, 1.0) * 0.5;
                            for k in 0..3 {
                                let nc = nl[k] + (nh[k] - nl[k]) * mix_t;
                                col_srgb[k] += (nc - col_srgb[k]) * t;
                            }
                        }
                    }
                }
                let r = col_srgb[0].powf(2.2);
                let g = col_srgb[1].powf(2.2);
                let b = col_srgb[2].powf(2.2);

                // Emit a tight, natural radial tuft of 5-7 blades + occasional wildflower!
                let tuft_blades = if sp_cluster > 0.84 { 7usize } else { 5usize };
                for bi in 0..tuft_blades {
                    if instances.len() >= self.max_instances {
                        break;
                    }
                    let ang = (bi as f32 / tuft_blades as f32) * std::f32::consts::TAU + rng.next_f32() * 0.7;
                    let rad = 0.04 + rng.next_f32() * 0.16;
                    let wx = cx_w + ang.cos() * rad;
                    let wz = cz_w + ang.sin() * rad;
                    let wy = world.get_height_at(wx, wz);
                    let h_sc = 0.58 + rng.next_f32() * 0.62;
                    let lean = 0.24 + rng.next_f32() * 0.36;
                    let color_seed = rng.next_f32();
                    let plant_type = if sp_cluster > 0.84 && bi == 0 {
                        3.0 // wildflower blossom crowning the tuft
                    } else if sp_cluster > 0.68 && bi < 2 {
                        2.0 // tall plume
                    } else if bi % 2 == 0 {
                        1.0 // clover/broad blade
                    } else {
                        0.0
                    };
                    instances.push(GrassInstance {
                        pos_yaw: [wx, wy, wz, ang],
                        style: [h_sc, lean, plant_type, color_seed],
                        color: [r, g, b, cluster_tint],
                    });
                }
            }
        }
        self.instance_count = instances.len() as u32;
        if !instances.is_empty() {
            queue.write_buffer(&self.instance_buf, 0, bytemuck::cast_slice(&instances));
        }
    }

    pub fn update_uniforms(&self, queue: &wgpu::Queue, view_proj: [[f32; 4]; 4], wind_dir: [f32; 2], wind_speed: f32, time: f32) {
        queue.write_buffer(
            &self.ubuf,
            0,
            bytemuck::bytes_of(&GrassUniforms {
                view_proj,
                wind: [wind_dir[0], wind_dir[1], wind_speed, time],
            }),
        );
    }

    pub fn draw<'a>(&'a self, rp: &mut wgpu::RenderPass<'a>) {
        if self.instance_count == 0 {
            return;
        }
        rp.set_pipeline(&self.pipeline);
        rp.set_bind_group(0, &self.bg, &[]);
        rp.set_vertex_buffer(0, self.vbuf.slice(..));
        rp.set_vertex_buffer(1, self.instance_buf.slice(..));
        rp.set_index_buffer(self.ibuf.slice(..), wgpu::IndexFormat::Uint16);
        rp.draw_indexed(0..self.index_count, 0, 0..self.instance_count);
    }
}
