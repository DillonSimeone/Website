# 3D Model Racing · Open Road

Serve the project directory over HTTPS or localhost. From 3DModelRacing, run `node grassStudy/server.mjs --preview` and visit [the launcher](http://127.0.0.1:8100/play/index.html). Preview mode only serves local reads. The existing Grass Study server has a config writer and is for local development only. Deploy the static files on your own server with .mjs served as JavaScript.

- `play/index.html` chooses WebGPU when available. Append `?renderer=three` for the original version.
- `driving/index.html` starts the native game. Failed WebGPU initialization opens `three.js/index.html`. If a running device is lost, reload or switch to Three.js.
- The new renderer imports the shared performance governor and the existing audio synthesizer. It does not import Three.js. The original game still needs its CDN modules.

## Controls

1. Choose Endless Drive or Roguelite Run. In the garage, drag to orient the car or use the 90° buttons. Shift-drag rolls. The front arrow points down the road.
2. Import triangle geometry from OBJ, binary or ASCII STL, or an uncompressed GLB 2.0 scene. Files stay in the browser. The garage uses a single paint material, scales the longest dimension to 3 m and calculates handling from the oriented bounds. Limits are 32 MB and 500,000 triangles. Textures, skins, animation, sparse accessors and mesh compression are unsupported.
3. Drive with WASD or arrows. Shift boosts, Space drifts and R recovers. Drag the view to look around and use the wheel to zoom. Use the screen buttons on touch devices. Esc opens the pit stop.
4. Go straight for the starting ramp and approach a blue loop faster than 43 km/h. Boost through a gold star gate above 58 km/h to finish. Skip gates to keep exploring. The position counter counts nearby vehicles ahead of your current heading.
5. V cycles visual themes. Q changes quality. Auto targets 60 FPS and retries quality increases when stable. The engine sets no upper FPS cap. Browsers, displays, thermal limits and hardware can still constrain it.

## Implementation

- `world.mjs` keeps logical travel in JavaScript doubles. The 120 Hz simulation uses the same terrain triangles as the renderer. A bounded 5 × 5 neighborhood of 128 m tiles follows the car. Roads meet at fixed edge positions. Interior curves, hills, props and stunts regenerate after retirement. The loop uses a guided arc.
- `renderer.mjs` uploads static props when the neighborhood changes. Per-frame uniforms give each tile a player-relative origin. The car renders at horizontal zero while vehicles, lamps and radar use relative coordinates.
- `shaders.mjs` culls vegetation patches in compute and feeds a GPU indirect draw. A sunlight pass adds RGB absorption through grass and flowers. Ground and foliage sample it alongside a depth shadow map. This estimates colored direct transmission. It does not trace secondary bounces.
- `game.mjs` handles the menu, garage, fixed updates, modes, procedural audio, HUD, weather, controls and six quality levels. `models.mjs` creates meshes and parses local geometry.

## Regression checks

Run from the project directory. No Vite build is required.

1. `node driving/check.mjs` checks frame timing, manual settings, import fixtures, seams, tile retirement, driving, loops, gates and leveling.
2. With the Grass Study Puppeteer dependency installed, `node grassStudy/check-driving.mjs` starts a temporary loopback server and tests native pipelines, driving, restart, upgrades, touch input and routing. Its WebGPU test flag is for headless diagnostics only.
3. In PowerShell, set `$env:BASELINE='1'` before the browser test for the Grass Study stress case and a controlled camera orbit. This requires access to the original game's CDN. The comparison matches resolution, projection, relative yaw and submitted blade counts. It measures animation frame intervals, not raw GPU execution. The two worlds, meshes and lighting costs differ.
4. On physical devices, repeat the camera shake and zoom test in Grass Study Auto. Let the view settle. Check density, resolution and frame pacing. Test both modes, turn across a tile corner, reverse and drive off-road. Inspect memory over a long drive. Test without browser flags and verify fallback on a device without WebGPU.

