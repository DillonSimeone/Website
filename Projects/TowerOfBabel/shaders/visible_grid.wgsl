// Three instance lists with one allocation each per live object.
struct Draw { vertices:u32, count:atomic<u32>, first:u32, base:u32 };
struct Page { pos:vec4<f32>, velocity:vec4<f32>, rotation:vec4<f32> };
@group(0) @binding(0) var<storage,read> pages:array<Page>;
@group(0) @binding(1) var<storage,read> water:array<vec4<f32>>;
@group(0) @binding(2) var<storage,read_write> draws:array<Draw,3>;
@group(0) @binding(3) var<storage,read_write> ids:array<u32>;

fn append(kind:u32,i:u32){
    let slot=atomicAdd(&draws[kind].count,1u);
    ids[kind*65536u+slot]=i;
}

@compute @workgroup_size(256)
fn compact_grid(@builtin(global_invocation_id) gid:vec3<u32>){
    let i=gid.x;
    if(pages[i].pos.w>0.0 && pages[i].velocity.w>0.0){ append(0u,i); }
    if(water[i].x>=0.03){
        append(1u,i);
        if(water[i].w>=0.5){ append(2u,i); }
    }
}
