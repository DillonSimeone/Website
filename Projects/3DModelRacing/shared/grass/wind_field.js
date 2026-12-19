// Bake a periodic, divergence-free flow once. Only the packed tile crosses
// from WebGPU to WebGL, never simulation data during a frame.
const size = 256;
let cached;

export function windField() {
    return cached ??= bake().catch(error => {
        console.warn('Using procedural grass wind', error);
        return null;
    });
}

async function bake() {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter || adapter.isFallbackAdapter) return null;
    const device = await adapter.requestDevice();
    try {
        const module = device.createShaderModule({ code: `
            @group(0) @binding(0) var<storage, read_write> tile: array<u32>;
            @compute @workgroup_size(8, 8)
            fn main(@builtin(global_invocation_id) id: vec3u) {
                let uv = vec2f(id.xy) * (6.2831853 / ${size}.0);
                var flow = vec2f(0.0);
                for (var i = 1; i <= 32; i++) {
                    let phase = f32(i) * 2.399963;
                    let k = round(vec2f(cos(phase), sin(phase)) * (2.0 + f32(i)));
                    flow += vec2f(-k.y, k.x) * sin(dot(k, uv) + phase * phase) / dot(k, k);
                }
                tile[id.y * ${size}u + id.x] = pack4x8unorm(vec4f(0.5 + flow * 0.48, 0.0, 1.0));
            }` });
        const pipeline = await device.createComputePipelineAsync({
            layout: 'auto', compute: { module, entryPoint: 'main' }
        });
        const bytes = size * size * 4;
        const buffer = device.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        const staging = device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer } }]
        }));
        pass.dispatchWorkgroups(size / 8, size / 8);
        pass.end();
        encoder.copyBufferToBuffer(buffer, 0, staging, 0, bytes);
        device.queue.submit([encoder.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        return new Uint8Array(staging.getMappedRange().slice(0));
    } finally {
        device.destroy();
    }
}
