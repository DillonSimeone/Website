# Universe · WebGPU port plan

Status — future work. The main city uses Three.js r187 WebGLRenderer with WebGL2. The separate legacy entry uses r160. Neither path currently starts WebGPU.

## Benchmark first

Use the Intel UHD laptop at 1528 × 732 CSS pixels with scale 1. Capture the same camera, timestamp, phase, weather and manifest commit for both renderers. The original r160 aerial sample recorded 39.3 FPS, 24.4 ms median, 26.6 ms p95, 9.73 ms for the mirror and 11.71 ms for the main pass. Those pass times came from one GPU sample. Repeat on the optimized WebGL2 build before comparing backends.

Collect six five-second windows after warmup for each of `?view=aerial&dev=1`, `?view=street&dev=1`, `?view=procession&dev=1` and an occupied room with diagnostics enabled. Add rain, snow, timeline scrubbing, rapid travel and 100 room cycles. Record the actual backend, resolution, startup time, frame percentiles, draw and triangle counts, pass frequencies and resource growth. Use GPU timestamps only when supported. Keep adaptive resolution off for comparisons.

## Implementation order

1. Add an opt-in `?backend=webgpu` entry. Check secure context and adapter availability before creating a canvas context. Initialize asynchronously and verify the selected backend. On failure dispose partial resources and start the existing WebGL2 renderer on a fresh canvas. Keep the default page and `?legacy=1` available throughout.
2. Keep the worker, manifest, stable IDs, timeline, lot transforms, routes, picking and navigation shared. Separate the renderer-specific objects constructed in city.js from the CPU records. Start with a single instanced district and compare its silhouette, bounds and selected IDs against WebGL2.
3. Prototype Three.js node materials with TSL. Port the tower vertex deformation and facade shading first. Translate the GLSL helpers in tower.js, facade.js and lighting.js into reusable nodes. Verify integer IDs, storage layout, normals, linear HDR output and selection alpha before adding effects. Avoid loading two Three.js cores in one scene.
4. Rebuild render.js in stages. Add sky and environment filtering, then the three shadow ranges and colored transmission, the clipped mirror, floor, glass, bloom and final display. Recheck depth range, clipping plane math, UV orientation, winding, mip generation and alpha blending for each backend. Keep cached textures paired with their original matrices. Never sample an attachment while writing it.
5. Port the single ghost draw, wrapped precipitation and roof exclusion. Reuse the route data and weather state. Add the interior entry fade, directory canvas texture and refraction pass. Verify interrupted entry, resizing, disposal and device loss.
6. Profile before adding compute. Compare CPU chunk culling against a small GPU culling prototype only if submission is limiting. For expensive fragment passes first test mirror cadence, pixel count and shadow coverage. Preserve CPU picking and deterministic file IDs.

## Release gate

Compare matched screenshots for portal alignment, glass depth, reflection edges, silhouettes, timeline deletions and weather. Test touch, Shift travel, reduced motion and fallback with WebGPU disabled. Keep WebGPU optional until visual parity, memory stability and frame-time measurements justify changing the default. Target 16.7 ms per frame and report p95 separately.

See the [Three.js WebGPURenderer reference](https://threejs.org/docs/pages/WebGPURenderer.html) for initialization and backend fallback. Recheck the pinned release before starting the port.
