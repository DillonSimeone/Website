# Meadow

A standalone WebGPU grass and wildflower field under the MIT license. No dependencies, bundler, assets or Three.js required for the renderer.

## Run the demo

Extract the ZIP. In the extracted directory run `python -m http.server 8000 --bind 127.0.0.1` and open http://localhost:8000/index.html. For deployment, serve the directory over HTTPS with .mjs files served as JavaScript. The demo uses preview.png when live WebGPU is unavailable. The engine requires a working WebGPU adapter.

## Embed

Copy meadow.mjs and LICENSE into your project. Give the canvas an explicit CSS size to keep the drawing buffer independent of layout.

```html
<canvas id="meadow" style="width:100%;height:55vh"></canvas>
<script type="module">
  import { createMeadow } from './meadow.mjs';
  const canvas = document.querySelector('#meadow');
  const fallback = error => { canvas.replaceWith(error.message); };
  try {
    const field = await createMeadow(canvas, {
      sun: 0.54, tint: 1, camera: 0.87, wind: 1,
      onStats: ({fps, level, blades, resolution}) => console.log(fps, level, blades, resolution),
      onError: fallback
    });
    field.settings.camera = 1.2;
    // Call field.destroy() when unmounting the component.
  } catch (error) { fallback(error); }
</script>
```

Use one field per dedicated canvas. Settings are live. Suggested ranges are sun from -0.92 to 0.92, tint from 0 (neutral shadows) to 1 (colored transmission), camera from 0.48 to 2.4 and wind from 0 (freeze) to 1 (normal speed). onStats reports animation frame cadence about every 750 ms. onError reports device loss. Recreate the field after recovery.

## How it works

- The embedded WGSL blade function generates a fixed plot from repeatable instance IDs. Change pigment, height, wind or species thresholds here. Both passes reuse it.
- The project and deposit shaders rasterize plants along an oblique light direction into three additive RGB optical-depth maps. Each contains one height band. The landscape and shade shaders exponentiate the sampled depth above each receiver to estimate transmitted sunlight. The sky is illustrative.
- This approximation can self-shadow within a band, saturate in thick patches and blur small shadows. It does not simulate indirect light bounces. Only the built-in ground and foliage participate. For another WebGPU scene, supply matching world coordinates, camera matrices and depth, bind the three maps and sampler, and call sunlight(worldPosition) on receiving materials.
- Five automatic levels trade plant count (7,000–110,000), segments, pixel budget and light resolution (128–768 per side) against a 60 FPS target. Lower levels reuse light maps for 2–5 frames. A slowdown delays quality increases for 30 seconds. Browser throttling, power limits and slow hardware can still prevent 60 FPS.
- JavaScript handles setup, controls, timing and GPU submission. No CPU plant loop or per-frame GPU readback is needed.

## Verify changes

1. Pause wind and raise the camera. Toggle tint between the endpoints and compare the soil and lower leaves.
2. Move the sun slider. Shadows should shift across the field.
3. Resume wind and resize the window. Check frame cadence and light resolution.
4. Test on real devices before setting a performance budget.

## Distribution

Keep LICENSE in redistributions. To refresh the optional download from this directory, run the following in PowerShell.

```powershell
Compress-Archive -Path meadow.mjs,index.html,style.css,preview.png,README.md,LICENSE -DestinationPath meadow.zip -Force
```

