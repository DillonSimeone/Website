// Shallow Water & Cascading Waterfall Direct Storage-Buffer Instanced Renderer
// Bindings (@group(0)):
//   0: RenderUniforms (uniform)
//   1: world_cells (storage, read)
//   2: water_cells (storage, read)

struct RenderUniforms {
    view_proj: mat4x4<f32>,
    time_pad: vec4<f32>, // x = time, y = wind_dir_x, z = wind_dir_z, w = wind_speed
};

struct WorldCellGpu {
    height: f32,
    flow_dx: f32,
    flow_dz: f32,
    flow_dist: f32,
    cell_type: u32,
    spring_rate: f32,
    deform: f32,
    pad: f32,
};

struct WaterCellGpu {
    depth: f32,
    vx: f32,
    vz: f32,
    waterfall: f32,
};

@group(0) @binding(0) var<uniform> u: RenderUniforms;
@group(0) @binding(1) var<storage, read> world_cells: array<WorldCellGpu>;
@group(0) @binding(2) var<storage, read> water_cells: array<WaterCellGpu>;

const GRID_DIM: u32 = 256u;
const GRID_ORIGIN: i32 = -128;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) world_pos: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) water_data: vec4<f32>, // x=depth, y=vx, z=vz, w=strength/foam
};

struct BoxVert {
    pos: vec3<f32>,
    normal: vec3<f32>,
    uv: vec2<f32>,
};

fn unit_box_vert(vi: u32) -> BoxVert {
    let face = vi / 6u;
    let tv = vi % 6u;
    // Triangle strip-style quad corner indices: (0,0), (1,0), (1,1), (0,0), (1,1), (0,1)
    var cu = 0.0;
    var cv = 0.0;
    if (tv == 1u || tv == 2u || tv == 4u) {
        cu = 1.0;
    }
    if (tv == 2u || tv == 4u || tv == 5u) {
        cv = 1.0;
    }
    let a = cu - 0.5;
    let b = cv - 0.5;

    var pos = vec3<f32>(0.0);
    var n = vec3<f32>(0.0);
    if (face == 0u) {
        pos = vec3<f32>(0.5, a, b);
        n = vec3<f32>(1.0, 0.0, 0.0);
    } else if (face == 1u) {
        pos = vec3<f32>(-0.5, a, -b);
        n = vec3<f32>(-1.0, 0.0, 0.0);
    } else if (face == 2u) {
        pos = vec3<f32>(a, 0.5, b);
        n = vec3<f32>(0.0, 1.0, 0.0);
    } else if (face == 3u) {
        pos = vec3<f32>(a, -0.5, -b);
        n = vec3<f32>(0.0, -1.0, 0.0);
    } else if (face == 4u) {
        pos = vec3<f32>(a, b, 0.5);
        n = vec3<f32>(0.0, 0.0, 1.0);
    } else {
        pos = vec3<f32>(-a, b, -0.5);
        n = vec3<f32>(0.0, 0.0, -1.0);
    }
    return BoxVert(pos, n, vec2<f32>(cu, cv));
}

fn srgb_to_linear(c: vec3<f32>) -> vec3<f32> {
    return pow(max(c, vec3<f32>(0.0)), vec3<f32>(2.2));
}

@vertex
fn vs_water(
    @builtin(vertex_index) vi: u32,
    @builtin(instance_index) cell_idx: u32,
) -> VsOut {
    var out: VsOut;
    let wc = world_cells[cell_idx];
    let w = water_cells[cell_idx];
    if (w.depth < 0.03 || wc.cell_type == 0u) {
        out.clip_pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
        return out;
    }

    let ix = i32(cell_idx % GRID_DIM) + GRID_ORIGIN;
    let iz = i32(cell_idx / GRID_DIM) + GRID_ORIGIN;
    let wx = f32(ix);
    let wz = f32(iz);

    let t = u.time_pad.x;
    let ripple = sin(t * 4.5 + wx * 0.9 + wz * 0.7) * 0.03;
    let h = min(w.depth * 0.85, 0.85);
    let box_h = max(h * 0.5, 0.12);
    let center = vec3<f32>(wx, wc.height + h * 0.5 + 0.05 + ripple, wz);
    let scale = vec3<f32>(1.06, box_h, 1.06);

    let bv = unit_box_vert(vi);
    let wp = center + bv.pos * scale;
    let spd = length(vec2<f32>(w.vx, w.vz)) * 0.14;
    let foam = min(1.0, max(spd * 0.55, select(0.0, 0.32, w.depth < 0.09)));

    out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
    out.normal = bv.normal;
    out.world_pos = wp;
    out.uv = bv.uv;
    out.water_data = vec4<f32>(w.depth, w.vx, w.vz, foam);
    return out;
}

@fragment
fn fs_water(in: VsOut) -> @location(0) vec4<f32> {
    let t = u.time_pad.x;
    let depth = in.water_data.x;
    let vx = in.water_data.y;
    let vz = in.water_data.z;
    let base_foam = in.water_data.w;

    // Animated flowing ripples & crests
    let flow_uv = in.world_pos.xz - vec2<f32>(vx, vz) * (t * 0.18);
    let w1 = sin(flow_uv.x * 4.2 + flow_uv.y * 3.1 + t * 3.4);
    let w2 = cos(flow_uv.x * 2.7 - flow_uv.y * 4.8 - t * 2.6);
    let crest = smoothstep(0.55, 0.95, (w1 + w2) * 0.5);
    let foam = clamp(base_foam + crest * 0.22, 0.0, 1.0);

    let n = normalize(in.normal + vec3<f32>(w1 * 0.08, 0.0, w2 * 0.08));
    let sun = normalize(vec3<f32>(0.55, 0.80, 0.35));
    let ndl = max(dot(n, sun), 0.0);
    let spec = pow(max(dot(n, normalize(sun + vec3<f32>(0.0, 0.65, 0.45))), 0.0), 36.0) * 0.45;

    let srgb_col = vec3<f32>(
        0.16 + foam * 0.68,
        0.52 + foam * 0.38,
        0.78 + foam * 0.20,
    );
    let col = srgb_to_linear(srgb_col) * (0.58 + ndl * 0.48) + vec3<f32>(0.75, 0.92, 1.0) * spec;
    let alpha = clamp(0.70 + depth * 0.22 + foam * 0.12, 0.72, 0.92);
    return vec4<f32>(col, alpha);
}

@vertex
fn vs_waterfall(
    @builtin(vertex_index) vi: u32,
    @builtin(instance_index) cell_idx: u32,
) -> VsOut {
    var out: VsOut;
    let wc = world_cells[cell_idx];
    let w = water_cells[cell_idx];
    if (w.waterfall < 0.5 || w.depth < 0.03 || wc.cell_type == 0u) {
        out.clip_pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
        return out;
    }

    let dir_idx = vi / 36u;
    let local_vi = vi % 36u;
    var dx = 0;
    var dz = 0;
    if (dir_idx == 0u) { dx = 1; }
    else if (dir_idx == 1u) { dx = -1; }
    else if (dir_idx == 2u) { dz = 1; }
    else { dz = -1; }

    let ix = i32(cell_idx % GRID_DIM);
    let iz = i32(cell_idx / GRID_DIM);
    let nx = ix + dx;
    let nz = iz + dz;

    // Only emit a waterfall ribbon on faces bordering cell_type == 0u (Empty cliff edge)
    if (nx >= 0 && nx < i32(GRID_DIM) && nz >= 0 && nz < i32(GRID_DIM)) {
        let n_cell = world_cells[u32(nz) * GRID_DIM + u32(nx)];
        if (n_cell.cell_type != 0u) {
            out.clip_pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
            return out;
        }
    }

    let wx = f32(ix + GRID_ORIGIN);
    let wz = f32(iz + GRID_ORIGIN);
    let t = u.time_pad.x;
    let strength = min(1.0, w.depth * 2.5);
    let shimmer = sin(t * 9.0 + wx * 1.7 + wz * 1.3) * 0.12;
    let width = 0.95 * (0.65 + strength * 0.45);

    let center = vec3<f32>(
        wx + f32(dx) * 0.55,
        wc.height - 5.6 + shimmer,
        wz + f32(dz) * 0.55,
    );
    let scale = select(
        vec3<f32>(width, 11.5, 0.28),
        vec3<f32>(0.28, 11.5, width),
        dx != 0,
    );

    let bv = unit_box_vert(local_vi);
    let wp = center + bv.pos * scale;

    out.clip_pos = u.view_proj * vec4<f32>(wp, 1.0);
    out.normal = bv.normal;
    out.world_pos = wp;
    out.uv = bv.uv;
    out.water_data = vec4<f32>(w.depth, f32(dx), f32(dz), strength);
    return out;
}

@fragment
fn fs_waterfall(in: VsOut) -> @location(0) vec4<f32> {
    let t = u.time_pad.x;
    let strength = in.water_data.w;

    // Vertical rushing foam streaks
    let fall_coord = in.world_pos.y + t * 11.5;
    let horiz = in.world_pos.x + in.world_pos.z;
    let streak1 = sin(fall_coord * 3.4 + horiz * 7.5) * 0.5 + 0.5;
    let streak2 = cos(fall_coord * 5.2 - horiz * 11.0 + t * 3.0) * 0.5 + 0.5;
    let foam = smoothstep(0.45, 0.92, streak1 * 0.65 + streak2 * 0.35);

    let n = normalize(in.normal);
    let sun = normalize(vec3<f32>(0.55, 0.80, 0.35));
    let ndl = max(dot(n, sun), 0.0);

    let base_srgb = mix(vec3<f32>(0.42, 0.80, 0.98), vec3<f32>(0.94, 0.98, 1.0), foam * 0.75);
    let col = srgb_to_linear(base_srgb) * (0.65 + ndl * 0.45) + vec3<f32>(0.18, 0.30, 0.38) * foam;
    let alpha = clamp(0.68 + foam * 0.22 + strength * 0.08, 0.65, 0.90);
    return vec4<f32>(col, alpha);
}
