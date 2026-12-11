//! Offscreen render target + Tilt-Shift Pixel / Crisp Pixelized / Painterly post-FX (ported from legacy/js/postfx.js).

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VisualPreset {
    TiltPixel,
    CrispPixel,
    Painterly,
}

impl VisualPreset {
    pub fn name(self) -> &'static str {
        match self {
            Self::TiltPixel => "Tilt-Shift Pixel",
            Self::CrispPixel => "Crisp Pixelized",
            Self::Painterly => "Archival Metal (HD)",
        }
    }

    pub fn scale(self) -> f32 {
        match self {
            Self::TiltPixel => 0.45,
            Self::CrispPixel => 0.36,
            Self::Painterly => 1.0,
        }
    }

    pub fn mode_id(self) -> u32 {
        match self {
            Self::TiltPixel => 0,
            Self::CrispPixel => 1,
            Self::Painterly => 2,
        }
    }

    pub fn next(self) -> Self {
        match self {
            Self::TiltPixel => Self::CrispPixel,
            Self::CrispPixel => Self::Painterly,
            Self::Painterly => Self::TiltPixel,
        }
    }
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct PostUniforms {
    texel: [f32; 2],
    mode: u32,
    ripple_count: u32,
    ripples: [[f32; 4]; 4], // xy = screen UV, z = ring radius UV, w = strength (0..1)
}

const POST_SHADER: &str = r#"
struct PostUniforms {
    texel: vec2<f32>,
    mode: u32,
    ripple_count: u32,
    ripples: array<vec4<f32>, 4>,
};
@group(0) @binding(0) var t_scene: texture_2d<f32>;
@group(0) @binding(1) var s_scene: sampler;
@group(0) @binding(2) var<uniform> u: PostUniforms;

struct VsOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
    var out: VsOut;
    let x = f32(i32(vid & 1u) * 4 - 1);
    let y = f32(i32(vid & 2u) * 2 - 1);
    out.pos = vec4<f32>(x, y, 0.0, 1.0);
    out.uv = vec2<f32>(x * 0.5 + 0.5, 0.5 - y * 0.5);
    return out;
}

fn tilt_blur(uv: vec2<f32>, amount: f32) -> vec3<f32> {
    let off = u.texel * (1.2 + amount * 3.8);
    var c = textureSample(t_scene, s_scene, uv).rgb * 0.30;
    c += textureSample(t_scene, s_scene, uv + vec2<f32>(off.x, 0.0)).rgb * 0.14;
    c += textureSample(t_scene, s_scene, uv - vec2<f32>(off.x, 0.0)).rgb * 0.14;
    c += textureSample(t_scene, s_scene, uv + vec2<f32>(0.0, off.y)).rgb * 0.14;
    c += textureSample(t_scene, s_scene, uv - vec2<f32>(0.0, off.y)).rgb * 0.14;
    c += textureSample(t_scene, s_scene, uv + off).rgb * 0.035;
    c += textureSample(t_scene, s_scene, uv - off).rgb * 0.035;
    c += textureSample(t_scene, s_scene, uv + vec2<f32>(off.x, -off.y)).rgb * 0.035;
    c += textureSample(t_scene, s_scene, uv + vec2<f32>(-off.x, off.y)).rgb * 0.035;
    return c;
}

fn bloom_tap(uv: vec2<f32>) -> vec3<f32> {
    let s = textureSample(t_scene, s_scene, clamp(uv, vec2<f32>(0.001), vec2<f32>(0.999))).rgb;
    let l = max(dot(s, vec3<f32>(0.299, 0.587, 0.114)) - 0.85, 0.0);
    return s * min(l, 1.5);
}

fn sample_bloom(uv: vec2<f32>) -> vec3<f32> {
    let off = u.texel * 5.5;
    let diag = off * 0.707;
    var b = bloom_tap(uv + vec2<f32>(off.x, 0.0))
          + bloom_tap(uv - vec2<f32>(off.x, 0.0))
          + bloom_tap(uv + vec2<f32>(0.0, off.y))
          + bloom_tap(uv - vec2<f32>(0.0, off.y))
          + bloom_tap(uv + diag)
          + bloom_tap(uv - diag)
          + bloom_tap(uv + vec2<f32>(diag.x, -diag.y))
          + bloom_tap(uv + vec2<f32>(-diag.x, diag.y));
    return b * 0.045;
}

fn aces_filmic(x: vec3<f32>) -> vec3<f32> {
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d = 0.59;
    let e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    // True screen-space gravitational lensing distortion from Bookbinder Press magic ripples!
    var uv = in.uv;
    var chroma_shift = vec2<f32>(0.0, 0.0);
    var accretion_glow = 0.0;
    var void_pinch = 0.0;
    let aspect = u.texel.y / max(u.texel.x, 1e-6);

    for (var i = 0u; i < u.ripple_count; i = i + 1u) {
        let rip = u.ripples[i];
        let diff = uv - rip.xy;
        let scaled = vec2<f32>(diff.x * aspect, diff.y);
        let dist = length(scaled);
        let rad = rip.z;
        let str = rip.w;
        let ring_w = 0.042 + rad * 0.18;
        let band = exp(-pow((dist - rad) / ring_w, 2.0));
        if (band > 0.004 && dist > 0.001) {
            let dir = diff / max(dist, 0.001);
            // Black-hole lensing bends rays tangentially & radially across the expanding event ring
            let lens = sin((dist - rad) / ring_w * 3.14159) * band * str * 0.036;
            uv += dir * lens;
            chroma_shift += dir * band * str * 0.008;
            accretion_glow += pow(band, 2.5) * str * 0.65;
            void_pinch += exp(-pow((dist - rad * 0.88) / (ring_w * 0.45), 2.0)) * str * 0.42;
        }
    }

    var col: vec3<f32>;
    if (length(chroma_shift) > 0.0002) {
        let r = textureSample(t_scene, s_scene, clamp(uv + chroma_shift, vec2<f32>(0.001), vec2<f32>(0.999))).r;
        let g = textureSample(t_scene, s_scene, clamp(uv, vec2<f32>(0.001), vec2<f32>(0.999))).g;
        let b = textureSample(t_scene, s_scene, clamp(uv - chroma_shift, vec2<f32>(0.001), vec2<f32>(0.999))).b;
        col = vec3<f32>(r, g, b);
    } else {
        col = textureSample(t_scene, s_scene, uv).rgb;
    }

    col = col * (1.0 - clamp(void_pinch, 0.0, 0.55)) + vec3<f32>(1.0, 0.78, 0.34) * accretion_glow;
    col += sample_bloom(uv);

    if (u.mode == 0u) {
        let band = smoothstep(0.22, 0.48, abs(in.uv.y - 0.5));
        if (band > 0.01) {
            col = mix(col, tilt_blur(uv, band * 0.75), band * 0.72);
        }
        col = aces_filmic(col * 0.82);
        let d = (in.uv - 0.5) * 1.15;
        let vig = 1.0 - dot(d, d) * 0.28;
        col = col * vec3<f32>(1.02, 1.00, 0.96) * vig;
    } else if (u.mode == 1u) {
        col = aces_filmic(col * 0.84);
        col = floor(col * 22.0 + 0.5) / 22.0;
    } else {
        let band = smoothstep(0.28, 0.50, abs(in.uv.y - 0.5));
        if (band > 0.01) {
            col = mix(col, tilt_blur(uv, band * 0.55), band * 0.42);
        }
        col = aces_filmic(col * 0.86);
        let lum = dot(col, vec3<f32>(0.299, 0.587, 0.114));
        col = mix(vec3<f32>(lum), col, 1.08);
        let d = (in.uv - 0.5) * 1.08;
        let vig = 1.0 - dot(d, d) * 0.22;
        col *= vig;
    }
    return vec4<f32>(col, 1.0);
}
"#;

pub struct PostFx {
    pub preset: VisualPreset,
    pub offscreen_format: wgpu::TextureFormat,
    pub color_view: wgpu::TextureView,
    pub depth_view: wgpu::TextureView,
    pub offscreen_w: u32,
    pub offscreen_h: u32,
    sampler_nearest: wgpu::Sampler,
    sampler_linear: wgpu::Sampler,
    ubuf: wgpu::Buffer,
    bgl: wgpu::BindGroupLayout,
    bg: wgpu::BindGroup,
    pipeline: wgpu::RenderPipeline,
}

impl PostFx {
    pub fn new(
        device: &wgpu::Device,
        surface_format: wgpu::TextureFormat,
        win_w: u32,
        win_h: u32,
    ) -> Self {
        let preset = VisualPreset::Painterly;
        let offscreen_format = wgpu::TextureFormat::Rgba16Float;
        let (ow, oh) = Self::calc_size(win_w, win_h, preset);
        let (color_view, depth_view) = Self::create_targets(device, offscreen_format, ow, oh);

        let sampler_nearest = device.create_sampler(&wgpu::SamplerDescriptor {
            mag_filter: wgpu::FilterMode::Nearest,
            min_filter: wgpu::FilterMode::Nearest,
            ..Default::default()
        });
        let sampler_linear = device.create_sampler(&wgpu::SamplerDescriptor {
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });

        let ubuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("post_ubuf"),
            contents: bytemuck::bytes_of(&PostUniforms {
                texel: [1.0 / ow as f32, 1.0 / oh as f32],
                mode: preset.mode_id(),
                ripple_count: 0,
                ripples: [[0.0; 4]; 4],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: None,
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });

        let bg = Self::make_bg(device, &bgl, &color_view, &sampler_linear, &ubuf);

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("post_shader"),
            source: wgpu::ShaderSource::Wgsl(POST_SHADER.into()),
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[&bgl],
            push_constant_ranges: &[],
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("post_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: surface_format,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        Self {
            preset,
            offscreen_format,
            color_view,
            depth_view,
            offscreen_w: ow,
            offscreen_h: oh,
            sampler_nearest,
            sampler_linear,
            ubuf,
            bgl,
            bg,
            pipeline,
        }
    }

    fn calc_size(win_w: u32, win_h: u32, preset: VisualPreset) -> (u32, u32) {
        let s = preset.scale();
        (
            ((win_w as f32 * s).round() as u32).max(64),
            ((win_h as f32 * s).round() as u32).max(64),
        )
    }

    fn create_targets(
        device: &wgpu::Device,
        format: wgpu::TextureFormat,
        w: u32,
        h: u32,
    ) -> (wgpu::TextureView, wgpu::TextureView) {
        let color_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("offscreen_color"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let depth_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("offscreen_depth"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Depth24Plus,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        });
        (
            color_tex.create_view(&Default::default()),
            depth_tex.create_view(&Default::default()),
        )
    }

    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        view: &wgpu::TextureView,
        sampler: &wgpu::Sampler,
        ubuf: &wgpu::Buffer,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: ubuf.as_entire_binding(),
                },
            ],
        })
    }

    pub fn resize(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, win_w: u32, win_h: u32) {
        let (ow, oh) = Self::calc_size(win_w, win_h, self.preset);
        if ow == self.offscreen_w && oh == self.offscreen_h {
            return;
        }
        self.offscreen_w = ow;
        self.offscreen_h = oh;
        let (cv, dv) = Self::create_targets(device, self.offscreen_format, ow, oh);
        self.color_view = cv;
        self.depth_view = dv;
        let sampler = if self.preset == VisualPreset::Painterly {
            &self.sampler_linear
        } else {
            &self.sampler_nearest
        };
        self.bg = Self::make_bg(device, &self.bgl, &self.color_view, sampler, &self.ubuf);
        queue.write_buffer(
            &self.ubuf,
            0,
            bytemuck::bytes_of(&PostUniforms {
                texel: [1.0 / ow as f32, 1.0 / oh as f32],
                mode: self.preset.mode_id(),
                ripple_count: 0,
                ripples: [[0.0; 4]; 4],
            }),
        );
    }

    pub fn update_ripples(&self, queue: &wgpu::Queue, ripples: &[[f32; 4]]) {
        let mut arr = [[0.0_f32; 4]; 4];
        let count = ripples.len().min(4);
        arr[..count].copy_from_slice(&ripples[..count]);
        queue.write_buffer(
            &self.ubuf,
            0,
            bytemuck::bytes_of(&PostUniforms {
                texel: [1.0 / self.offscreen_w as f32, 1.0 / self.offscreen_h as f32],
                mode: self.preset.mode_id(),
                ripple_count: count as u32,
                ripples: arr,
            }),
        );
    }

    pub fn cycle_preset(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, win_w: u32, win_h: u32) {
        self.preset = self.preset.next();
        self.offscreen_w = 0; // force recreate with new scale/sampler
        self.resize(device, queue, win_w, win_h);
    }

    pub fn draw<'a>(&'a self, rp: &mut wgpu::RenderPass<'a>) {
        rp.set_pipeline(&self.pipeline);
        rp.set_bind_group(0, &self.bg, &[]);
        rp.draw(0..3, 0..1);
    }
}
