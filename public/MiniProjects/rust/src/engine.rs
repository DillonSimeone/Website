use crate::config::{resolve_shader_path, AppConfig};
use crate::desktop_host::{cursor_position, MonitorInfo, PixelRect};
use crate::presets::{clamp_preset_index, SingularityParams, PRESETS};
use bytemuck::{Pod, Zeroable};
use raw_window_handle::{
    RawDisplayHandle, RawWindowHandle, Win32WindowHandle, WindowsDisplayHandle,
};
use std::fs;
use std::num::NonZeroIsize;
use std::path::Path;
use windows::Win32::Foundation::HWND;

pub const DEFAULT_SINGULARITY_WGSL: &str = include_str!("../shaders/singularity.wgsl");
pub const DEFAULT_PARTICLES_WGSL: &str = include_str!("../shaders/particles.wgsl");
pub const DEFAULT_BLIT_WGSL: &str = include_str!("../shaders/blit.wgsl");

#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct Uniforms {
    pub resolution: [f32; 2],
    pub time: f32,
    pub dt: f32,
    pub cursor_ndc: [f32; 2],
    pub cursor_strength: f32,
    pub render_scale: f32,
    pub particle_count: u32,
    pub seed: u32,
    pub disk_tilt_x: f32,
    pub disk_tilt_z: f32,
    pub inner_color: [f32; 4],
    pub outer_color: [f32; 4],
    pub accent_color: [f32; 4],
    pub bg_tint: [f32; 4],
    pub lensing_strength: f32,
    pub disk_turbulence: f32,
    pub ring_sharpness: f32,
    pub jet_intensity: f32,
    pub particle_speed: f32,
    pub swirl_rate: f32,
    pub particle_size: f32,
    pub disk_density: f32,
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct Particle {
    pub pos_life: [f32; 4],
    pub vel_temp: [f32; 4],
}

pub struct PresetDirector {
    pub current_idx: usize,
    pub target_idx: usize,
    morph_t: f32,
    hold_elapsed: f32,
    from_params: SingularityParams,
}

impl PresetDirector {
    pub fn new(start_idx: usize) -> Self {
        let idx = clamp_preset_index(start_idx);
        Self {
            current_idx: idx,
            target_idx: idx,
            morph_t: 1.0,
            hold_elapsed: 0.0,
            from_params: PRESETS[idx].params,
        }
    }

    pub fn active_name(&self) -> &'static str {
        PRESETS[self.target_idx].name
    }

    pub fn jump_to(&mut self, next_idx: usize) {
        let idx = clamp_preset_index(next_idx);
        if idx == self.target_idx && self.morph_t >= 1.0 {
            return;
        }
        self.from_params = self.current_params();
        self.current_idx = self.target_idx;
        self.target_idx = idx;
        self.morph_t = 0.0;
        self.hold_elapsed = 0.0;
    }

    pub fn next_preset(&mut self) -> usize {
        let next = (self.target_idx + 1) % PRESETS.len();
        self.jump_to(next);
        next
    }

    pub fn current_params(&self) -> SingularityParams {
        self.from_params
            .lerp(PRESETS[self.target_idx].params, self.morph_t)
    }

    /// Advances smooth morphing and auto-cycle timer. Returns `(params, changed_preset)`.
    pub fn update(&mut self, dt: f32, cfg: &AppConfig) -> (SingularityParams, bool) {
        let mut changed = false;
        if self.morph_t < 1.0 {
            // 10.0-second smooth visual transition between Singularities.
            self.morph_t = (self.morph_t + dt / 10.0).min(1.0);
        } else if cfg.auto_cycle_presets {
            self.hold_elapsed += dt;
            let cycle_secs = (cfg.preset_cycle_seconds as f32).max(15.0);
            if self.hold_elapsed >= cycle_secs {
                self.next_preset();
                changed = true;
            }
        }
        (self.current_params(), changed)
    }
}

struct CompiledPipelines {
    singularity_pipeline: wgpu::RenderPipeline,
    particle_compute_pipeline: wgpu::ComputePipeline,
    particle_render_pipeline: wgpu::RenderPipeline,
    blit_pipeline: wgpu::RenderPipeline,
}

struct SharedLayouts {
    uniform_only_bgl: wgpu::BindGroupLayout,
    compute_bgl: wgpu::BindGroupLayout,
    particle_render_bgl: wgpu::BindGroupLayout,
    blit_bgl: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
}

pub struct MonitorSlot {
    pub index: usize,
    pub screen_rect: PixelRect,
    pub viewport_x: u32,
    pub viewport_y: u32,
    pub viewport_w: u32,
    pub viewport_h: u32,
    pub hdr_texture: wgpu::Texture,
    pub hdr_view: wgpu::TextureView,
    pub uniform_buffer: wgpu::Buffer,
    pub particle_buffer: wgpu::Buffer,
    pub uniform_bg: wgpu::BindGroup,
    pub compute_bg: wgpu::BindGroup,
    pub particle_render_bg: wgpu::BindGroup,
    pub blit_bg: wgpu::BindGroup,
    pub particle_capacity: u32,
    pub cursor_smoothed: [f32; 2],
    pub is_occluded: bool,
}

pub struct RenderEngine {
    device: wgpu::Device,
    queue: wgpu::Queue,
    pub canvas_hwnd: HWND,
    surface: wgpu::Surface<'static>,
    surface_config: wgpu::SurfaceConfiguration,
    swapchain_format: wgpu::TextureFormat,
    layouts: SharedLayouts,
    pipelines: CompiledPipelines,
    pub slots: Vec<MonitorSlot>,
    pub sim_time: f32,
}

impl RenderEngine {
    pub fn new(
        canvas_hwnd: HWND,
        canvas_rect: PixelRect,
        monitors: &[MonitorInfo],
        base_dir: &Path,
        cfg: &AppConfig,
    ) -> Result<Self, String> {
        if monitors.is_empty() {
            return Err("No monitors provided".to_string());
        }

        let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
            backends: wgpu::Backends::DX12 | wgpu::Backends::VULKAN,
            ..Default::default()
        });

        let surface = create_surface(&instance, canvas_hwnd)?;

        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::None,
            compatible_surface: Some(&surface),
            force_fallback_adapter: false,
        }))
        .ok_or_else(|| "No compatible GPU adapter found".to_string())?;

        let (device, queue) = pollster::block_on(adapter.request_device(
            &wgpu::DeviceDescriptor {
                label: Some("singularity-device"),
                required_features: wgpu::Features::empty(),
                required_limits: wgpu::Limits::default(),
                memory_hints: wgpu::MemoryHints::Performance,
            },
            None,
        ))
        .map_err(|e| format!("Failed to create wgpu device: {e}"))?;

        let caps = surface.get_capabilities(&adapter);
        let swapchain_format = caps
            .formats
            .iter()
            .copied()
            .find(|f| !f.is_srgb())
            .unwrap_or(caps.formats[0]);

        // Prefer non-blocking Mailbox or Immediate so dual-monitor/59Hz setups never double-stall VSync.
        let present_mode = if caps.present_modes.contains(&wgpu::PresentMode::Mailbox) {
            wgpu::PresentMode::Mailbox
        } else if caps.present_modes.contains(&wgpu::PresentMode::Immediate) {
            wgpu::PresentMode::Immediate
        } else {
            wgpu::PresentMode::Fifo
        };
        let alpha_mode = if caps
            .alpha_modes
            .contains(&wgpu::CompositeAlphaMode::Opaque)
        {
            wgpu::CompositeAlphaMode::Opaque
        } else {
            caps.alpha_modes[0]
        };

        let surface_config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format: swapchain_format,
            width: (canvas_rect.width() as u32).max(1),
            height: (canvas_rect.height() as u32).max(1),
            present_mode,
            alpha_mode,
            view_formats: vec![],
            desired_maximum_frame_latency: 1,
        };
        surface.configure(&device, &surface_config);

        let layouts = create_shared_layouts(&device);
        let pipelines = compile_all_pipelines(&device, &layouts, swapchain_format, base_dir, cfg)?;

        let mut slots = Vec::with_capacity(monitors.len());
        for (idx, mon) in monitors.iter().enumerate() {
            let vx = (mon.monitor_rect.left - canvas_rect.left).max(0) as u32;
            let vy = (mon.monitor_rect.top - canvas_rect.top).max(0) as u32;
            let vw = (mon.monitor_rect.width() as u32).max(1);
            let vh = (mon.monitor_rect.height() as u32).max(1);
            slots.push(build_slot(
                idx,
                mon.monitor_rect,
                vx,
                vy,
                vw,
                vh,
                &device,
                &layouts,
                cfg,
            ));
        }

        Ok(Self {
            device,
            queue,
            canvas_hwnd,
            surface,
            surface_config,
            swapchain_format,
            layouts,
            pipelines,
            slots,
            sim_time: 0.0,
        })
    }

    pub fn reload_shaders(&mut self, base_dir: &Path, cfg: &AppConfig) -> Result<(), String> {
        let next = compile_all_pipelines(
            &self.device,
            &self.layouts,
            self.swapchain_format,
            base_dir,
            cfg,
        )?;
        self.pipelines = next;
        Ok(())
    }

    pub fn apply_config_changes(&mut self, cfg: &AppConfig) {
        for slot in &mut self.slots {
            let desired_w = ((slot.viewport_w as f32) * cfg.render_scale)
                .round()
                .max(1.0) as u32;
            let desired_h = ((slot.viewport_h as f32) * cfg.render_scale)
                .round()
                .max(1.0) as u32;

            let hdr_extent = slot.hdr_texture.size();
            if hdr_extent.width != desired_w || hdr_extent.height != desired_h {
                let (hdr_texture, hdr_view) = create_hdr_target(&self.device, desired_w, desired_h);
                slot.blit_bg = create_blit_bind_group(
                    &self.device,
                    &self.layouts,
                    &slot.uniform_buffer,
                    &hdr_view,
                );
                slot.hdr_texture = hdr_texture;
                slot.hdr_view = hdr_view;
            }

            if slot.particle_capacity < cfg.particle_count {
                let new_buf = create_particle_buffer(&self.device, cfg.particle_count);
                slot.compute_bg = create_compute_bind_group(
                    &self.device,
                    &self.layouts,
                    &slot.uniform_buffer,
                    &new_buf,
                );
                slot.particle_render_bg = create_particle_render_bind_group(
                    &self.device,
                    &self.layouts,
                    &slot.uniform_buffer,
                    &new_buf,
                );
                slot.particle_buffer = new_buf;
                slot.particle_capacity = cfg.particle_count;
            }
        }
    }

    pub fn resize_single_slot(&mut self, width: u32, height: u32, render_scale: f32) {
        let w = width.max(1);
        let h = height.max(1);
        if self.surface_config.width == w && self.surface_config.height == h {
            return;
        }
        self.surface_config.width = w;
        self.surface_config.height = h;
        self.surface.configure(&self.device, &self.surface_config);

        if let Some(slot) = self.slots.first_mut() {
            slot.viewport_x = 0;
            slot.viewport_y = 0;
            slot.viewport_w = w;
            slot.viewport_h = h;
            let rw = ((w as f32) * render_scale).round().max(1.0) as u32;
            let rh = ((h as f32) * render_scale).round().max(1.0) as u32;
            let (hdr_texture, hdr_view) = create_hdr_target(&self.device, rw, rh);
            slot.blit_bg = create_blit_bind_group(
                &self.device,
                &self.layouts,
                &slot.uniform_buffer,
                &hdr_view,
            );
            slot.hdr_texture = hdr_texture;
            slot.hdr_view = hdr_view;
        }
    }

    pub fn render_active_slots(
        &mut self,
        dt: f32,
        cfg: &AppConfig,
        params: &SingularityParams,
        allow_cursor: bool,
    ) {
        if self.active_slot_count() == 0 {
            return;
        }

        let frame = match self.surface.get_current_texture() {
            Ok(tex) => tex,
            Err(wgpu::SurfaceError::Lost | wgpu::SurfaceError::Outdated) => {
                self.surface.configure(&self.device, &self.surface_config);
                return;
            }
            Err(_) => return,
        };

        let swap_view = frame
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());

        self.sim_time += dt;
        let cursor_pos = if allow_cursor && cfg.cursor_reactivity {
            cursor_position()
        } else {
            None
        };

        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("singularity-unified-encoder"),
            });

        // 1. Update compute + render HDR passes ONLY for unoccluded monitors.
        for slot in &mut self.slots {
            if slot.is_occluded {
                continue;
            }

            let target_cursor = if let Some((cx, cy)) = cursor_pos {
                let w = slot.screen_rect.width().max(1) as f32;
                let h = slot.screen_rect.height().max(1) as f32;
                let nx = ((cx - slot.screen_rect.left) as f32 / w) * 2.0 - 1.0;
                let ny = -(((cy - slot.screen_rect.top) as f32 / h) * 2.0 - 1.0);
                [nx.clamp(-1.0, 1.0), ny.clamp(-1.0, 1.0)]
            } else {
                [0.0, 0.0]
            };

            let smooth = (dt * 7.0).clamp(0.0, 1.0);
            slot.cursor_smoothed[0] += (target_cursor[0] - slot.cursor_smoothed[0]) * smooth;
            slot.cursor_smoothed[1] += (target_cursor[1] - slot.cursor_smoothed[1]) * smooth;

            let hdr_size = slot.hdr_texture.size();
            let p_count = cfg.particle_count.min(slot.particle_capacity);
            let uniforms = Uniforms {
                resolution: [hdr_size.width as f32, hdr_size.height as f32],
                time: self.sim_time,
                dt,
                cursor_ndc: slot.cursor_smoothed,
                cursor_strength: if allow_cursor && cfg.cursor_reactivity {
                    cfg.cursor_strength
                } else {
                    0.0
                },
                render_scale: cfg.render_scale,
                particle_count: p_count,
                seed: (slot.index as u32).wrapping_mul(7919).wrapping_add(1337),
                disk_tilt_x: params.disk_tilt_x,
                disk_tilt_z: params.disk_tilt_z,
                inner_color: params.inner_color,
                outer_color: params.outer_color,
                accent_color: params.accent_color,
                bg_tint: params.bg_tint,
                lensing_strength: params.lensing_strength,
                disk_turbulence: params.disk_turbulence,
                ring_sharpness: params.ring_sharpness,
                jet_intensity: params.jet_intensity,
                particle_speed: params.particle_speed,
                swirl_rate: params.swirl_rate,
                particle_size: params.particle_size,
                disk_density: params.disk_density,
            };
            self.queue
                .write_buffer(&slot.uniform_buffer, 0, bytemuck::bytes_of(&uniforms));

            // Pass 1: Compute particle infall update.
            {
                let mut cpass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                    label: Some("particles-compute"),
                    timestamp_writes: None,
                });
                cpass.set_pipeline(&self.pipelines.particle_compute_pipeline);
                cpass.set_bind_group(0, &slot.compute_bg, &[]);
                cpass.dispatch_workgroups((p_count + 63) / 64, 1, 1);
            }

            // Pass 2 + 3: Raymarched singularity + additive particle streaks into monitor's HDR texture.
            {
                let mut rpass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("singularity-hdr-pass"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &slot.hdr_view,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                });
                rpass.set_pipeline(&self.pipelines.singularity_pipeline);
                rpass.set_bind_group(0, &slot.uniform_bg, &[]);
                rpass.draw(0..3, 0..1);

                rpass.set_pipeline(&self.pipelines.particle_render_pipeline);
                rpass.set_bind_group(0, &slot.particle_render_bg, &[]);
                rpass.draw(0..6, 0..p_count);
            }
        }

        // 2. Single unified swapchain pass: blit each active monitor into its exact screen region.
        {
            let mut bpass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("unified-swapchain-blit"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &swap_view,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
            });
            bpass.set_pipeline(&self.pipelines.blit_pipeline);

            let max_w = self.surface_config.width;
            let max_h = self.surface_config.height;

            for slot in &self.slots {
                if slot.is_occluded {
                    continue;
                }
                let vx = slot.viewport_x.min(max_w.saturating_sub(1));
                let vy = slot.viewport_y.min(max_h.saturating_sub(1));
                let vw = slot.viewport_w.min(max_w.saturating_sub(vx));
                let vh = slot.viewport_h.min(max_h.saturating_sub(vy));
                if vw == 0 || vh == 0 {
                    continue;
                }
                bpass.set_viewport(vx as f32, vy as f32, vw as f32, vh as f32, 0.0, 1.0);
                bpass.set_scissor_rect(vx, vy, vw, vh);
                bpass.set_bind_group(0, &slot.blit_bg, &[]);
                bpass.draw(0..3, 0..1);
            }
        }

        self.queue.submit(std::iter::once(encoder.finish()));
        frame.present();
    }

    pub fn active_slot_count(&self) -> usize {
        self.slots.iter().filter(|s| !s.is_occluded).count()
    }
}

fn create_surface(instance: &wgpu::Instance, hwnd: HWND) -> Result<wgpu::Surface<'static>, String> {
    let raw_isize = NonZeroIsize::new(hwnd.0 as isize)
        .ok_or_else(|| "Invalid null HWND for surface".to_string())?;
    let win_handle = Win32WindowHandle::new(raw_isize);
    let raw_window = RawWindowHandle::Win32(win_handle);
    let raw_display = RawDisplayHandle::Windows(WindowsDisplayHandle::new());

    unsafe {
        instance
            .create_surface_unsafe(wgpu::SurfaceTargetUnsafe::RawHandle {
                raw_display_handle: raw_display,
                raw_window_handle: raw_window,
            })
            .map_err(|e| format!("create_surface_unsafe failed: {e}"))
    }
}

fn create_shared_layouts(device: &wgpu::Device) -> SharedLayouts {
    let uniform_entry = wgpu::BindGroupLayoutEntry {
        binding: 0,
        visibility: wgpu::ShaderStages::VERTEX_FRAGMENT | wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    };

    let uniform_only_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("uniform-only-bgl"),
        entries: &[uniform_entry],
    });

    let compute_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("particles-compute-bgl"),
        entries: &[
            uniform_entry,
            wgpu::BindGroupLayoutEntry {
                binding: 1,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Storage { read_only: false },
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
        ],
    });

    let particle_render_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("particles-render-bgl"),
        entries: &[
            uniform_entry,
            wgpu::BindGroupLayoutEntry {
                binding: 1,
                visibility: wgpu::ShaderStages::VERTEX,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Storage { read_only: true },
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
        ],
    });

    let blit_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("blit-bgl"),
        entries: &[
            uniform_entry,
            wgpu::BindGroupLayoutEntry {
                binding: 1,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Float { filterable: true },
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            },
            wgpu::BindGroupLayoutEntry {
                binding: 2,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                count: None,
            },
        ],
    });

    let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
        label: Some("hdr-linear-sampler"),
        mag_filter: wgpu::FilterMode::Linear,
        min_filter: wgpu::FilterMode::Linear,
        mipmap_filter: wgpu::FilterMode::Nearest,
        address_mode_u: wgpu::AddressMode::ClampToEdge,
        address_mode_v: wgpu::AddressMode::ClampToEdge,
        ..Default::default()
    });

    SharedLayouts {
        uniform_only_bgl,
        compute_bgl,
        particle_render_bgl,
        blit_bgl,
        sampler,
    }
}

fn load_wgsl_or_default(base_dir: &Path, configured: &str, fallback: &str) -> String {
    let path = resolve_shader_path(base_dir, configured);
    match fs::read_to_string(&path) {
        Ok(src) if !src.trim().is_empty() => src,
        _ => fallback.to_string(),
    }
}

fn compile_all_pipelines(
    device: &wgpu::Device,
    layouts: &SharedLayouts,
    swapchain_format: wgpu::TextureFormat,
    base_dir: &Path,
    cfg: &AppConfig,
) -> Result<CompiledPipelines, String> {
    let singularity_src =
        load_wgsl_or_default(base_dir, &cfg.active_shader, DEFAULT_SINGULARITY_WGSL);
    let particles_src =
        load_wgsl_or_default(base_dir, &cfg.particles_shader, DEFAULT_PARTICLES_WGSL);
    let blit_src = load_wgsl_or_default(base_dir, &cfg.blit_shader, DEFAULT_BLIT_WGSL);

    device.push_error_scope(wgpu::ErrorFilter::Validation);

    let singularity_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("singularity-shader"),
        source: wgpu::ShaderSource::Wgsl(singularity_src.into()),
    });
    let particles_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("particles-shader"),
        source: wgpu::ShaderSource::Wgsl(particles_src.into()),
    });
    let blit_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("blit-shader"),
        source: wgpu::ShaderSource::Wgsl(blit_src.into()),
    });

    let singularity_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("singularity-pl"),
        bind_group_layouts: &[&layouts.uniform_only_bgl],
        push_constant_ranges: &[],
    });

    let singularity_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("singularity-render-pipeline"),
        layout: Some(&singularity_pl),
        vertex: wgpu::VertexState {
            module: &singularity_module,
            entry_point: Some("vs_main"),
            buffers: &[],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: &singularity_module,
            entry_point: Some("fs_main"),
            targets: &[Some(wgpu::ColorTargetState {
                format: wgpu::TextureFormat::Rgba16Float,
                blend: None,
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        }),
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        multiview: None,
        cache: None,
    });

    let compute_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("particles-compute-pl"),
        bind_group_layouts: &[&layouts.compute_bgl],
        push_constant_ranges: &[],
    });

    let particle_compute_pipeline =
        device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("particles-compute-pipeline"),
            layout: Some(&compute_pl),
            module: &particles_module,
            entry_point: Some("cs_update"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });

    let particle_render_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("particles-render-pl"),
        bind_group_layouts: &[&layouts.particle_render_bgl],
        push_constant_ranges: &[],
    });

    let particle_render_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("particles-render-pipeline"),
        layout: Some(&particle_render_pl),
        vertex: wgpu::VertexState {
            module: &particles_module,
            entry_point: Some("vs_main"),
            buffers: &[],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: &particles_module,
            entry_point: Some("fs_main"),
            targets: &[Some(wgpu::ColorTargetState {
                format: wgpu::TextureFormat::Rgba16Float,
                blend: Some(wgpu::BlendState {
                    color: wgpu::BlendComponent {
                        src_factor: wgpu::BlendFactor::One,
                        dst_factor: wgpu::BlendFactor::One,
                        operation: wgpu::BlendOperation::Add,
                    },
                    alpha: wgpu::BlendComponent::OVER,
                }),
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        }),
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        multiview: None,
        cache: None,
    });

    let blit_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("blit-pl"),
        bind_group_layouts: &[&layouts.blit_bgl],
        push_constant_ranges: &[],
    });

    let blit_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("blit-render-pipeline"),
        layout: Some(&blit_pl),
        vertex: wgpu::VertexState {
            module: &blit_module,
            entry_point: Some("vs_main"),
            buffers: &[],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: &blit_module,
            entry_point: Some("fs_main"),
            targets: &[Some(wgpu::ColorTargetState {
                format: swapchain_format,
                blend: None,
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        }),
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        multiview: None,
        cache: None,
    });

    if let Some(err) = pollster::block_on(device.pop_error_scope()) {
        return Err(format!("Shader validation failed: {err}"));
    }

    Ok(CompiledPipelines {
        singularity_pipeline,
        particle_compute_pipeline,
        particle_render_pipeline,
        blit_pipeline,
    })
}

fn create_hdr_target(
    device: &wgpu::Device,
    width: u32,
    height: u32,
) -> (wgpu::Texture, wgpu::TextureView) {
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("hdr-offscreen"),
        size: wgpu::Extent3d {
            width: width.max(1),
            height: height.max(1),
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba16Float,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view)
}

fn create_particle_buffer(device: &wgpu::Device, count: u32) -> wgpu::Buffer {
    let bytes = (count.max(64) as usize) * std::mem::size_of::<Particle>();
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("particles-storage"),
        size: bytes as u64,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

fn create_compute_bind_group(
    device: &wgpu::Device,
    layouts: &SharedLayouts,
    uniform_buffer: &wgpu::Buffer,
    particle_buffer: &wgpu::Buffer,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("particles-compute-bg"),
        layout: &layouts.compute_bgl,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform_buffer.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: particle_buffer.as_entire_binding(),
            },
        ],
    })
}

fn create_particle_render_bind_group(
    device: &wgpu::Device,
    layouts: &SharedLayouts,
    uniform_buffer: &wgpu::Buffer,
    particle_buffer: &wgpu::Buffer,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("particles-render-bg"),
        layout: &layouts.particle_render_bgl,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform_buffer.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: particle_buffer.as_entire_binding(),
            },
        ],
    })
}

fn create_blit_bind_group(
    device: &wgpu::Device,
    layouts: &SharedLayouts,
    uniform_buffer: &wgpu::Buffer,
    hdr_view: &wgpu::TextureView,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("blit-bg"),
        layout: &layouts.blit_bgl,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform_buffer.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::TextureView(hdr_view),
            },
            wgpu::BindGroupEntry {
                binding: 2,
                resource: wgpu::BindingResource::Sampler(&layouts.sampler),
            },
        ],
    })
}

#[allow(clippy::too_many_arguments)]
fn build_slot(
    index: usize,
    screen_rect: PixelRect,
    viewport_x: u32,
    viewport_y: u32,
    viewport_w: u32,
    viewport_h: u32,
    device: &wgpu::Device,
    layouts: &SharedLayouts,
    cfg: &AppConfig,
) -> MonitorSlot {
    let rw = ((viewport_w as f32) * cfg.render_scale)
        .round()
        .max(1.0) as u32;
    let rh = ((viewport_h as f32) * cfg.render_scale)
        .round()
        .max(1.0) as u32;
    let (hdr_texture, hdr_view) = create_hdr_target(device, rw, rh);

    let uniform_buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("singularity-uniforms"),
        size: std::mem::size_of::<Uniforms>() as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let particle_buffer = create_particle_buffer(device, cfg.particle_count);

    let uniform_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("singularity-uniform-bg"),
        layout: &layouts.uniform_only_bgl,
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: uniform_buffer.as_entire_binding(),
        }],
    });
    let compute_bg =
        create_compute_bind_group(device, layouts, &uniform_buffer, &particle_buffer);
    let particle_render_bg =
        create_particle_render_bind_group(device, layouts, &uniform_buffer, &particle_buffer);
    let blit_bg = create_blit_bind_group(device, layouts, &uniform_buffer, &hdr_view);

    MonitorSlot {
        index,
        screen_rect,
        viewport_x,
        viewport_y,
        viewport_w,
        viewport_h,
        hdr_texture,
        hdr_view,
        uniform_buffer,
        particle_buffer,
        uniform_bg,
        compute_bg,
        particle_render_bg,
        blit_bg,
        particle_capacity: cfg.particle_count,
        cursor_smoothed: [0.0, 0.0],
        is_occluded: false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uniforms_and_particle_sizes_match_wgsl_alignment() {
        assert_eq!(std::mem::size_of::<Uniforms>(), 144);
        assert_eq!(std::mem::size_of::<Particle>(), 32);
    }

    #[test]
    fn embedded_wgsl_shaders_compile_with_wgpu_naga() {
        for (name, src) in [
            ("singularity.wgsl", DEFAULT_SINGULARITY_WGSL),
            ("particles.wgsl", DEFAULT_PARTICLES_WGSL),
            ("blit.wgsl", DEFAULT_BLIT_WGSL),
        ] {
            let module = wgpu::naga::front::wgsl::parse_str(src)
                .unwrap_or_else(|e| panic!("WGSL parse failed in {name}: {}", e.emit_to_string(src)));
            let mut validator = wgpu::naga::valid::Validator::new(
                wgpu::naga::valid::ValidationFlags::all(),
                wgpu::naga::valid::Capabilities::all(),
            );
            validator
                .validate(&module)
                .unwrap_or_else(|e| panic!("WGSL validation failed in {name}: {e}"));
        }
    }
}
