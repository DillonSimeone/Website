# Universe handoffs

Give a new agent the shared instructions and one numbered brief. Each phase ends with a runnable standalone page. Stop at the gate and record files changed, checks run, known gaps and contract changes here. The first visual review covers Phases 1 and 2 together. Wait for the owner's browser feedback before Phase 3.

## Shared instructions to copy

Work only inside public/Projects/Universe. Read PHASES.md and the relevant sections of ARCHITECTURE.md. Implement only the assigned phase. Preserve Three r187 for the city and r160 for legacy mode, the browser import map, vanilla ES modules, keyboard and touch interactions. No production build, parent searches, portfolio cards or browser subagents. Run node --test data.test.mjs and git diff --check -- . plus focused checks. Give the owner a short browser checklist. Do not claim a browser or GPU result without evidence. Update this handoff before stopping.

## Frozen interfaces

- universe.js starts city.worker.js with {repo,ref} from URL parameters. The one-shot worker returns {city} or {error}. data.mjs owns normalization and snapshot(file, unixSeconds, mode). Use an HTTP server with module MIME types. Default is universe-manifest.json v1, then universe-data.json on missing file or HTML fallback. A missing manifest may show a 404 in Network. To try another source append ?repo=https://github.com/owner/repo&ref=main to the page URL. Omit ref to use its default branch.
- city.files[id] is the complete catalog including historical files. Stable string stableID defaults to normalized repo path. Numeric id is dense within this catalog. Never use a filtered array index for picking. path has one leading slash. folder has none. Unknown metrics are null. city.edges is Uint32Array pairs of importer and dependency IDs. city.unresolved counts missing edges. city.districts holds [folder, ids] pairs.
- city.lots is Float32Array [x,z,yawRadians,maxFootprintWidth] at 4*id. Local +Z faces the street. Width and depth must fit the square. city.streets is Float32Array [x0,z0,x1,z1] per centerline. Streets run along the paired rows and both ends. Keep these arrays stable over scrubs.
- city.timeline has mode, dated, histories, start and asOf. Modes are history for complete event coverage, filter for partial dates and disabled for no dates. A null snapshot hides the file. Undated files remain visible in filter mode. Centrality is a snapshot. Keep the original catalog immutable.
- Phase 2 owns the GPU attribute table in ARCHITECTURE.md. Create one shared uniform registry, with uTime in elapsed seconds, uTwilight and uRainIntensity in [0,1], uLightDir normalized from surface to light. Later phases extend that registry. No duplicate independent clocks or hard-coded per-module attribute names.

## 1 · Data foundation — implemented, browser review pending

Load legacy trees, v1 manifests and public GitHub trees in a module worker. Validate metadata, graph, stable IDs, history and deterministic placement. Keep the existing renderer working at the latest snapshot.

Delivered in data.mjs, city.worker.js, universe.js and data.test.mjs. The current renderer still packs its own seeded districts and uses its original fixed instance pools. Phase 2 switches to worker lots and dynamically sized batches. Repo-backed files link to GitHub and skip local media lookups. Remote trees supply paths and sizes only. No Git history is fabricated.

Gate — five Node tests cover 7,078 files, 1,471 folders, singleton children, event boundaries, renames by supplied ID, transfer, malformed inputs and mocked GitHub truncation and errors. Browser check pending for the worker, default page and actual GitHub API. The optional offline baker, persistent cache and remote history enrichment are deferred to Phase 6.

## 2 · Instanced city — implemented, owner browser review pending

Replace legacy story pools and spiral placement with city.lots, city.streets and one tower per visible file. Build near and far indexed cathedral geometry, shared GLSL3 tower material, analytic patterns, plain dark floor, deterministic dimensions, chunk culling, LOD hysteresis and stable picking. Use neutral temporary lighting from the existing scene. Implement file panel previews, timeline controls and incremental snapshot updates. Preserve zoom, links, touch and movement. Dispose old buffers on rebuild. Avoid sky, shadow maps, weather and rooms in this phase.

Gate — test ID round trips, visibility and lot bounds for both LODs. Owner checks initial load, street and aerial views, click/double-click, zoom, links, touch and timeline changes with no uncaught errors or shader failures. Record draw counts and visible instances. Stop for review.

### Phase 2 handoff

The default page uses universe.js, city.js, tower.js and hud.js with updated index.html and style.css. legacy.js preserves the Phase 1 renderer behind ?legacy=1. city.test.mjs adds focused checks. No frozen interface changes. Worker, catalog and data.mjs are unchanged. The shared uniform factory and attribute formats live in tower.js. One instanced mesh per spatial chunk switches between two indexed geometries that share instance buffers. Streets define the ground extent and zoom lands on the street facing the selected entrance. Selection uses the same indexed openings as rendering. Local previews load only for selected public media. Repository links use the supplied ref and skip preview fetches.

Checks passed on Node 24 with Three r160. Ran node --test data.test.mjs (5), node --test city.test.mjs (4), ES module syntax checks and git diff --check -- . (line ending warnings only). For the focused tests set THREE_MODULE to the absolute path of three@0.160.0/build/three.module.js and GLSLANG to the glslangValidator executable. Both came from a temporary test installation. The offline ES 3 link supplies the r160 built-ins and color conversion for the one shared tower program, 14 vertex locations and zero samplers. Tests cover both LODs across 7,078 IDs, portal and roof rays, lot containment, scaled normals, frustum rejection, hysteresis, history compaction, filter visibility, recency, immutability and links.

CPU submission counts at 16:9, 60° vertical FOV, using the bundled catalog. The initial aerial camera submits 32 tower draws with 7,078 instances, all far. From (0,2,-592) looking toward (300,3,-592), 8 tower draws submit 1,769 instances with one near chunk. Counts include all active instances in intersecting chunks. The floor is separate. The HUD reports live submissions and renderer draw calls. Browser shader compilation, actual GPU results, input, previews and live GitHub access remain unverified.

Owner review — serve over HTTP with JS and MJS module MIME types. Check default worker load, console, aerial and street silhouettes, entrance selection, double-click and Zoom, WASD/RF/QE, drag, tap, double-tap, mobile buttons, previews and project/GitHub links. Try the repo URL above. Undated data should disable the timeline. To test history, use this temporary universe-manifest.json response via a local server override, then remove the override. Scrub across 150 and 200 in both directions. Selecting a.js then hiding it should close the panel. Replace b.js history with "lastCommit":150 to check the last-change filter.

```json
{"version":1,"asOf":250,"files":[
  {"path":"a.js","size":40,"history":[[100,40,2,1],[200,null,null,null]]},
  {"path":"b.js","size":9000,"history":[[150,300,10,2],[200,9000,400,30]]}
]}
```

## 3 · Sky, lighting and reflections — implemented, owner browser review pending

Implement the celestial scrubber, endpoint skies, stars, GGX-prefiltered mipmapped cubemaps with explicit GLSL3 textureLod sampling, shadowing, mirror floor, light grid, window parallax, convergence and HDR bloom. Follow the revised frame graph. Write pane transmittance directly into light-space RGBA16F. Receivers perform one filtered color fetch after depth tests. Never reconstruct caster coordinates or import private CubeUV helpers.

Gate — compare both endpoints and midpoint at fixed cameras. Verify opaque blocking, soft pane edges, mirror clipping, roughness mip progression, no recursive reflections, glare reduction and GPU costs. Stop for review.

### Phase 3 handoff

Added celestial.js, lighting.js, surfaces.js, render.js and post.js. Updated universe.js, city.js, tower.js, hud.js, index.html, style.css and city.test.mjs. No frozen interface changes. The worker, catalog, snapshot semantics, shared instance fields, Three r160 import map and legacy route are unchanged. The UI extends the timeline strip even for undated sources. Reduced motion starts paused.

The 240-second cycle drives the sky, direct lighting and blend between two 128-pixel HDR cubes. Each endpoint captures the loaded city once without discs. Separate destination cubes use eight explicit GGX levels. The bake repeats on context restoration. Scrubs update the active meshes, light table and opposing facade pairs. The baked environment remains a static approximation of the loaded snapshot. The 2048² shadow passes share geometry and pane math. Only the first stores filtered transmission. The second keeps opaque depth. A half-resolution clipped mirror feeds the road surface, followed by a full-resolution scene, four bloom levels and ACES filmic approximation. The HUD reports HDR or the limited LDR path when EXT_color_buffer_float is unavailable. It samples whole-frame GPU time when timer queries are available, otherwise frame interval median and p95 over 90 frames.

Checks passed on Node 24 with the temporary dependencies described in Phase 2. Ran node --test data.test.mjs (5), node --test city.test.mjs (7), module-mode syntax checks and git diff --check -- . (line ending warnings only). All eight GLSL ES 3 programs linked offline with at most ten fragment samplers. CPU tests cover the cycle, snapped projection, mirror half-space, grid ownership and history. A test renderer using real r160 cube cameras checked 108 bake views, roughness levels, pass targets, mirror exclusion and resize. The bundled city yielded 7,078 candidates, 3,524 opposing cells and 41,878 discarded or displaced cell entries at the four-light cap. These counts are CPU results. Browser compilation, fixed-camera captures, visual comparisons and actual GPU costs remain unverified.

Owner review over HTTP

1. Capture the initial aerial view with ?phase=0, ?phase=0.25 and ?phase=0.5. Repeat with &view=street appended (bundled pose at 0, 2, -560). Expect amber at 4°, dusk at 9° and silver-blue at 14°. Check stars, disc fades and the console. Scrubbing holds until Play.
2. Move slowly along the street and inspect shadow stability, opaque blocking behind panes, soft colored edges, window parallax and paired glints. Check that reflections clip at ground level without a repeated floor. Compare sharp and rough reflections for gradual blur and cube seams.
3. Toggle Reduce glare on bright windows and glints. Resize, zoom, select, scrub history and try touch controls. Record resolution, GPU, HUD timing type and values, draw counts and any console errors for both views.

The owner's Phase 3 review requested the following layout and silhouette pass before Phase 4. The old street preset coordinates above are superseded.

## 3.5 · Silhouette & Urban Breathing Room — implemented, owner browser review pending

Updated data.mjs, city.js, tower.js, celestial.js, lighting.js, surfaces.js, render.js, universe.js, data.test.mjs, city.test.mjs and this handoff. The worker message, catalog, lot and street array formats are unchanged. The old uniform street spacing no longer applies. Use the actual centerlines for future routes. City records expose street (the facing centerline Z), form, shape, scale (vertical matrix scale) and height (actual deformed peak). Use height for future occlusion.

The layout groups folders into blocks of up to 88 files around open courts. Larger folders span blocks. All placements are reserved across history. The bundled layout has a central east–west processional avenue at Z=0 with at least 28 m clear, widened boundary streets and courts with at least 50 × 44 m clear. Road markings, convergence pairs, light candidates, zoom, the street preset and the endpoint cube camera now use the new layout.

The authorized GPU contract extension is aShapeParams, a float32 vec4 for roof pitch, upper setback, buttress flare and spire height. This brings the total to 15 vertex locations and 108 bytes per instance, superseding the Phase 2 budget in ARCHITECTURE.md. The existing aPart stores 10 × form + local part. Spatial chunks share a material and one of five near/far geometry pairs. Form is fixed by catalog metadata to avoid rebatching on scrubs. Snapshot dimensions can change. Sub-KiB files stand 5.2–7 m high. The shared portal is 1.8 m wide and 2.45 m high at local Z = 0.41 × width. Keep the lower room inside the square shaft below 0.5 × scale. Picking deforms scratch geometry on demand. The color, shadow and cube passes share the same vertex and pane functions. Only material 3 gets dense lancets and room parallax. Other materials use sparse slits.

Node 24 checks passed with temporary Three r160 and glslangValidator as in Phase 2. Ran node --test data.test.mjs (6), node --test city.test.mjs (8 including eight offline shader links), module syntax checks and git diff --check -- . Tests cover deterministic courts and streets, both LODs across all 7,078 IDs, deformed bounds, doorway rays, timeline resizing, a 332-byte .ini fixture, opposing street IDs, grid ownership, mirror clipping and the simulated bake and render sequence.

Bundled CPU counts at 16:9 and 60° FOV

- 2,007 cloisters, 1,674 halls, 1,436 stepped naves, 1,390 drums and 571 twin-spire cathedrals. There are 6,060 distinct form and morph tuples. Their visual distinctness needs owner review.
- Aerial view submits 36 tower draws and 7,078 instances. The new central street view from (0, 2, 0) toward (300, 3, 0) submits 21 draws and 4,068 instances, including 13 near chunks. These are main-camera submissions only.
- 7,078 light candidates, 15,422 discarded or displaced cell entries and 4,222 opposing cells. No browser or GPU measurements yet.

Quick visual gate before Phase 4

1. Serve over HTTP. Compare ?phase=0 and ?phase=0.5 from the air. Look for readable folder blocks, open reflective courts, low roofs, gables, stepped tiers, drums and twin spires.
2. Try ?phase=0.25&view=street and scrub toward sunset. Check the avenue, metallic relief, stained-glass projections, road markings, glints and reflections. Check the console and HUD timing.
3. Zoom to a small config file and a large web file. Compare slit windows with glass parallax. Click doorway edges and roofs while moving across LOD transitions.

### Architectural material and facade detail — owner review pending

Added facade.js and updated tower.js, surfaces.js, render.js, celestial.js, lighting.js, universe.js and city.test.mjs. The material pass preserves the Phase 3.5 geometry, catalog, placement, portal rays, instance attributes and draws. Local facade dimensions come from existing vertex inputs. The stone base, framed blind arcades, metal courses and pilasters, buttress trim, weathered cornice and contrasting roof finishes use procedural relief. The arch and keystone surround the unchanged rectangular entrance. Only stained glass uses room parallax. Shadow transmission, endpoint capture and exterior shading share the bay layout and pane masks. The RG32UI convergence texture now explicitly specifies its sized internal format for Three r160.

The six data tests, eight renderer tests including eight offline ES 3 shader links, module syntax checks and git diff --check -- . passed. Fixed aerial and central street CPU checks still submit 36 and 21 tower draws with 15 vertex attribute locations. A direct headless Edge check with local Three r160 and the bundled catalog caught WebGL struct selection and integer texture allocation issues that offline linking missed. After fixes, steel, glass and copper close-ups at 860 × 560 rendered without console errors or shader warnings. No representative hardware timing was measured. Compare the live HUD against the owner's roughly 32 ms baseline on the same GPU, resolution and camera.

Quick review — append ?view=facade&material=steel&phase=0 to the HTTP page, then substitute glass or copper. Each preset picks an active example, preferring a mid-height front lit at sunset. Missing materials fall back to the first active building. Inspect frames and reveals from an angle, fly up to the cornice and roof, then scrub to moonlight. Check that the portal remains open and pane colors still project onto the street. The earlier sparse slit design is superseded.

The owner requested Phase 3.75 after reporting an aerial shadow rectangle, repeated highlights and a preference for the legacy district variety.

## 3.75 · Organic districts and lighting correction — implemented, owner review pending

Added districts.mjs. Updated data.mjs, city.worker.js, city.js, universe.js, lighting.js, surfaces.js, tower.js, celestial.js, render.js, post.js, data.test.mjs and city.test.mjs. Three r160, the worker envelope, files, stable IDs, lots, street tuples, tower geometry and 15 vertex locations remain unchanged. The bundled city uses 275 precincts and 10,816 finite centerline segments. Folder seed tints come from a separate vertex texture. Small folders can share a precinct and groups over 180 files split. Cathedral spokes and citadels reserve a central lot for the largest file. Other plans include observatories, crescents, cloisters, gardens, irregular quarters and processional rows.

For subsequent work, the Phase 3.5 axial road assumptions are obsolete. Lots now have arbitrary yaw. The worker also transfers city.approaches, a Float32Array of x,z pairs per catalog ID, and returns city.precincts with center, half extent and plan kind. Records expose streetX and streetZ. Use local +Z for portal direction. City.grid conservatively indexes rotated lots in 12 m cells. Check r.state and use the actual inverse yaw and width for precise occupancy. Streets can meet inside segments or overlap on parcel boundaries. Split at intersections and deduplicate before routing. Tests check street connectivity at meter resolution, approach proximity, clearance and rotated picking. No precipitation, ghost routes or rooms were added.

Nearby receivers retain the paired 2048² colored transmission and blocker passes. They blend to 1024² middle and 2048 × 1024 citywide solid depth maps. At altitude the local passes fade out and the mirror drops from half to quarter linear resolution with hysteresis. Each cached shadow texture retains its matching matrix until light, pose or snapshot invalidation. Mid and far shadows approximate glass as solid. Distant instances use simpler shading. The dry mirror is calm. Convergence uses oriented facade normals, visibility, distance and a bounded contribution. Lantern cells blend near boundaries. The bundled grid has 5,099 displaced or discarded assignments and 1,852 opposing cells. Fixed 16:9 CPU submissions are 36 tower draws / 7,078 instances from above and 21 / 4,036 from the central street.

The HUD reports sampled whole-frame GPU pass sums and individual timings in ms. Cached or disabled passes are omitted. The timer polls asynchronously every 29 frames, drops disjoint samples and uses frame interval median and p95 when GPU queries are unavailable. Tests passed on Node 24 with temporary Three r160 and glslangValidator dependencies, including node --test data.test.mjs (7), node --test city.test.mjs (10, eight offline shader links), module syntax checks and git diff --check -- .

### Phase 3.75 GPU profile

Headless Edge, Intel UHD Graphics 0xA7A8, ANGLE D3D11, HDR, 1280 × 720, pixel ratio 1, bundled data and Three r160. The phase375-review folder contains the two sunset captures and raw HUD query samples. No shader or WebGL errors appeared in the final run. The central rectangle and bright repeated bands were absent in those views. These fixed views do not cover every street or light angle.

Median GPU milliseconds after omitting the first reading of each series. Each paused sunset series has six retained readings. Each playing series has sixteen, starting at phase 0.25. Pass medians use only frames that executed that pass. The total is the median of sampled frame sums, so individual columns need not add up.

| View | Total | Far | Middle | Glass | Blockers | Mirror | Main | Bloom | Display |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Aerial paused | 19.73 | — | — | — | — | 8.30 | 9.71 | 0.73 | 0.92 |
| Aerial playing | 19.14 | 3.52 | — | — | — | 7.91 | 9.55 | 0.65 | 0.79 |
| Street paused | 16.63 | — | — | — | — | 7.05 | 8.34 | 0.59 | 0.54 |
| Street playing | 25.46 | 4.00 | 3.07 | 7.24 | 5.68 | 6.49 | 8.41 | 0.60 | 0.59 |

During playback the far pass ran in 6/16 aerial samples. On the street, far and middle each ran in 7/16 and the paired near passes ran in 8/16. Maximum sampled totals were 25.33 ms aerial and 33.77 ms street. A fresh local glass and blocker pair remains the most expensive intermittent work. This short profile does not establish sustained 60 FPS or a like-for-like speedup against the owner's previous viewport.

### Phase 3.75 browser gate

Inspect ?phase=0 and ?view=street&phase=0 at the same resolution as the previous review. Fly down across the shadow ranges and scrub through dusk to moonlight. Check for rectangular boundaries, light stripes, harsh transitions, reflection stability, zoom to rotated entrances and timeline changes. Compare HUD costs both paused and playing. Stop for owner feedback before Phase 4.

### Phase 3.75 follow-up — landmark and lighting review

Updated districts.mjs, city.js, tower.js, facade.js, celestial.js, render.js, lighting.js, universe.js and city.test.mjs. The radial cathedral and citadel centers have larger twin-spire landmarks. Only these sites override the usual size curve. They use reserved space inside the first walk, with a maximum 34 m lot and a peak up to about 82 m. Lot centers, street coordinates, file identity, entrance dimensions and the GPU attribute budget are unchanged. Camera-dependent shading now blends over 150–330 m in linear HDR. Shadow casters use a fixed geometry level, corrected cascade bounds and interpolated broad depth comparisons. Window layouts fit whole bays between supports, leaving solid masonry at setbacks. Main, transmission and capture shaders share the bay function.

Rechecked 7 data and 10 renderer tests, all eight offline shader links, module syntax and whitespace. CPU submission counts are 36 aerial and 21 street tower draws. The larger lots changed grid overflow to 5,108. The profile above predates these changes. Headless Edge at 1152 × 648 rendered the hub at phase 0.17 before and after a short backward move with time held, then at phase 0.235, plus a side buttress close-up. Captures are in landmark-review. No broad brightness jump was visible between the two paused captures. Cached shadows can still step when the light moves. The full cycle and other camera angles need owner review.

Try ?view=hub&phase=0.17, back away, then press Play. Compare with ?view=side&phase=0.17 for the side-wall layout. Stop for review before Phase 4.

## 4 · Weather and ghosts — implemented, owner browser review pending

Implement clear, rain, fog and snow transitions, wrapped precipitation, wetness and ripples, height extinction and 96 spline-driven cloaked ghosts. Generate routes and lot-height data from the worker layout. Keep particles and ghost movement entirely on the GPU.

Gate — interrupt each transition, cross a wrap boundary, inspect street clearance and loop seams, verify one draw per effect per view. Stop for review.

### Phase 4 handoff

Added atmosphere.mjs, procession.mjs, weather.js and ghosts.js. Updated city.worker.js, tower.js, lighting.js, celestial.js, surfaces.js, render.js, universe.js, hud.js, index.html, style.css and city.test.mjs. The worker message envelope, catalog, layout, tower attributes and Three r160 import map are unchanged. The additive city.procession field carries routes and lookup as transferred Float32Arrays plus the grid side length in cells. The renderer updates a separate oriented roof table on timeline changes while precipitation is active. Roof exclusion uses each visible tower's bounding square and peak, so it can leave dry space beside tapered roofs.

Clear is the default. Manual choices hold. Auto advances to the next state, blends for six seconds and dwells for 45 seconds. Wetness rises with a two-second time constant and dries over a 23-second time constant. All movement uses the existing capped frame clock. The worker checks rounded perimeter walks against reserved lots. The bundled city has 96 loops, with evenly staggered walkers sharing loops on smaller layouts.

Node 24 passed node --test data.test.mjs (7), node --test city.test.mjs (13 with THREE_MODULE and GLSLANG as in Phase 2), ten offline GLSL ES 3 links, module-mode syntax checks and git diff --check -- . Git reported line-ending warnings. Tests cover interrupted blends, long steps, wrapping math, roof removal and restoration, all 24,576 route segments including seams, and simulated view submissions. The r160 test renderer sees one single-pass 96-instance ghost mesh in mirror and main, one 30,000-instance precipitation mesh in wet or snowy main views, and neither in shadows. Browser compilation, visual quality, hardware draw counts and frame cost remain unverified.

### Phase 4 browser gate

1. Open ?view=procession&phase=0.5 over HTTP. The first walker crosses its loop seam about six seconds in. Watch its heading, hem, street clearance and reflection.
2. At ?view=street&phase=0.25 interrupt Rain, Fog, Snow and Clear before each six-second blend ends. Let Rain settle, then check puddles, ripples and gradual drying. Try Auto and a manual override.
3. Fly more than 52 m horizontally and 32 m vertically. Check for popping, indoor particles and fog discontinuities. Compare main and reflected silhouettes. In a WebGL capture check the instanced draws described above.

Phase 5 was subsequently requested. The Phase 4 browser checks remain open.

## 5 · Enterable interiors — implemented, owner browser review pending

Implement swept portal detection, walk and fly entry, Enter and Exit controls, one seeded room at a time, interior glass refraction and geometric rain trails. Handle canceled travel, selection changes, hidden occupied files and clean disposal.

Gate — verify every room type, inside and outside rain, depth edges, fast crossing, timeline removal and 100 entry cycles with stable GPU memory. Stop for review.

### Phase 5 handoff

Added interiors.js and glass.js. Updated universe.js, city.js, data.mjs, facade.js, tower.js, render.js, hud.js, index.html, style.css, city.test.mjs and this handoff. The worker envelope, immutable catalog, timeline, layout, tower attributes, import map, Three r160 and legacy route are unchanged. The existing hash is now exported for path-based room seeds.

The grid supplies candidate lots for swept local portal tests. The first inward crossing of the 1.8 × 2.45 m opening creates one room. Exit uses 5.5 cm of hysteresis. G toggles walking at 1.62 m. Enter toggles entry and exit, or cancels active travel. Motion and pointer input interrupt travel. Zoom and selecting another tower release the room. Closing the details panel keeps Exit available. Timeline changes that remove or resize an occupied file return the camera outside before the city updates. Source changes reload the page through the existing URL flow.

Room props share two geometries and one shader, with caps of 256 box and 48 prism instances. Media uses the existing lazy panel preview for local public files. The rear ground arch opens only in the occupied main view so short towers have a window too. Upper glass reuses the facade pattern. Shadows retain the original exterior. The resolved scene includes weather and room props, then a full-screen copy restores color and depth before the back faces of the occupied chunk draw glass into the main target. Refraction is screen-space and cannot recover hidden scenery. Geometry and material caches persist until teardown. Room instance buffers and the color/depth target are released on exit.

Node 24 passed node --test data.test.mjs (7), node --test city.test.mjs (15 with THREE_MODULE and GLSLANG as in Phase 2), 13 offline GLSL ES 3 links, module syntax checks and git diff --check -- . Git reported line-ending warnings. Tests cover all 7,078 oriented portals, high-speed and competing crossings, deterministic layouts, interruption, selection, hysteresis, timeline deletion and 100 scripted cycles. A separate simulated renderer check repeated 100 occupied passes alternating clear and rain, checking attachment separation, material restoration and target disposal. These checks do not establish browser compilation, visual quality or GPU memory stability.

### Phase 5 browser gate

1. Serve over HTTP. Try ?room=scriptorium, ?room=observatory, ?room=reliquary and ?room=media. Each positions the camera outside a matching file if present. Use Enter or the on-screen button. Check props, panel previews, exit and re-entry.
2. From a doorway use W in flight, then G and W to walk. Back out with S. Try touch controls, cancel both travel directions, close the panel and select another tower. With the Phase 2 history fixture enter a.js before 200 and scrub past deletion.
3. Let Rain settle outside, then enter. Inspect trails at corners, refraction near foreground props, dry interiors, clear glass after switching to Clear and resize behavior.
4. Open ?room=observatory&roomTest=100&phase=0.25 and leave controls idle. This opt-in test alternates inside and outside every frame. Compare the 100 exit samples in the console and check GPU memory in browser tooling. Three.js texture, geometry and program counts are indicators only.

### Phase 5 follow-up — selection, room files and window review

Added directory.mjs and updated tower.js, post.js, render.js, weather.js, facade.js, glass.js, interiors.js, universe.js, index.html, hud.js, style.css and city.test.mjs. The main target's alpha marks the visible selected silhouette for a post-bloom outline. Transparent effects preserve that mask. Inside, incomplete upper bays and trim are suppressed together. Wind reverses rain lanes with a fading wake. The details card fits available height and shows the end of long paths. Hover for the full path.

The in-room directory uses one disposable canvas texture and the current catalog. Local Projects and MiniProjects start at the named project, other local files at the first folder or root, and remote repositories at root. Click or tap a folder, its header to go up, or a file to inspect it without leaving. Use Files or B to reveal the windows. Check the VideoRecordingPlatform room, long paths, small screens, rainy glass and selection at street and aerial distances. Include the directory in the 100-cycle browser check. GPU and layout review remain pending.

Follow-up checks passed on Node 24 with Three r160. All 17 city and 7 data tests passed, including directory traversal for all 986 VideoRecordingPlatform files, paging, inspection and cleanup. All 13 offline shader links, module syntax checks and git diff --check -- . passed with Git line-ending warnings.

### Phase 5 follow-up — entry lighting and requested Git bake

Removed the added rear window and decorative ring. Only complete exterior bays show glass. Some low buildings have no complete upper bay. Entry uses a 1.35 second ramp for lighting and blends from an unfurnished view at the same camera pose before bloom. The extra scene pass and full-resolution target last only through the fade. Reduced motion and the accelerated cycle check skip it. Updated facade.js, interiors.js, tower.js, render.js, universe.js, hud.js and city.test.mjs.

The owner requested the offline walker ahead of Phase 6. Added bake.mjs, metrics.mjs and universe-manifest.json. Run `node bake.mjs` in Universe after commits. Node and Git suffice. The browser already loads this JSON by default. The walker reads the current checkout's committed HEAD, excludes its generated output, checks the replay against the pinned tree and writes the validated result locally. No uncommitted files, ignored build output, source bodies or author details are added. The public JSON includes historical paths, including deletions. The old universe-data.json remains the fallback.

Bake 180f68d5 covers 2018-08-17 to 2026-12-16 UTC. The first-parent replay uses merge-time changes, Unix commit seconds, same-second coalescing, per-version byte sizes, text lines and cumulative additions plus deletions. Renames retain one tower when possible. Reused paths may split identity and historical views use the final name. Binary line counts and churn remain unknown. The graph uses static local JS/TS, CSS and HTML references at HEAD, with no dynamic resolution. The panel labels first seen and last change separately.

Verified 8,291 live entries, 16,609 total records, 5,596 current text line counts against blobs and 4,759 resolved edges. Node 24 passed 18 city and 7 data tests including the baked start, midpoint and latest snapshots, alternating transition passes, 14 offline shader links and module syntax checks. Git diff check passed with line-ending warnings. Browser review should cover doorway continuity, lamps, glass placement, timeline scrubbing and memory after interrupted entry. Visual appearance and GPU cost remain unverified.

Stop here for owner feedback before Phase 6.

## 6 · Hardening and performance

Profile full-cycle street, aerial and room views. Add adaptive quality, context recovery, fallback paths, reduced motion and source replacement with cancellation. Complete persistent caching and budgeted optional GitHub metadata enrichment. Keep an optional manifest baker local to Universe and use fixtures only unless the owner authorizes another checkout. Update data tests deliberately if the bundled dataset changes.

Gate — report hardware, resolution, median and p95 frame times, peak memory, grid overflow, draw calls and fallback results. Treat 60 FPS as a measured target. Retire the legacy path only after review.

### Polish pass · laptop review

Use ?dev=1 to enable performance readouts and a copyable [Universe] JSON block every five seconds. Frames cover the reporting window. Position, weather, resource counts and draws describe its final frame. Cost includes the latest sampled GPU pass times when supported, otherwise frame timing. Resource counts do not measure VRAM. Use ?dev=1&scale=auto to profile adaptive resolution.

Compare ?view=procession with ?view=procession&scale=auto. Auto lowers resolution by ten percentage points after two slow windows and restores a step after six fast windows. The range is 60–100%. Use ?scale=0.8 for a fixed scale. The default remains 1.

Check ghost shoulders against bright sky and dark streets. Room files start in the tower file's own folder on its selected page. Use the header to ascend to the project root. Public paths now link directly to the deployed file. Historical files can be missing from the live site.

### Engine and laptop follow-up

The city and FlyControls use r187. The import map scopes legacy.js and its addon to r160. Keep that separation when bumping dependencies. The current renderer is WebGL2. See [portToWebGPU.md](portToWebGPU.md) for the future port.

The default view starts 12 m above the central avenue. Use ?view=aerial for the original overview. Shift raises flying speed from 30 to 180 m/s and outside walking from 3.4 to 10 m/s. Room movement stays at 3.4 m/s. Recheck the private FlyControls input fields used for touch and cancellation on any upgrade.

The reflection uses low-detail shells. The renderer can reuse one reflected frame with its original matrix during shadow updates or sustained slow frames. Rapid camera motion forces an update. Routine shadow cascades can wait up to two frames. The main view changes detail at 95 and 125 m. The final fullscreen canvas has no MSAA.

On the baked catalog the opening camera submits 3,919 towers in 43 tower draws at 1528 × 732 versus 8,291 in 88 for the old overview. Of 37,064 lit cells, 3,365 exceed the four-lamp shader budget. The 5,054 discarded assignments include repeated lamps across cells. The highest scoring four remain. Console blocks now include pass counts and grid coverage.

On Node 24 run npm ci --prefix .universe-tests once on a fresh checkout, then node --test city.test.mjs data.test.mjs. Windows x64 uses the pinned offline validator. Set GLSLANG elsewhere. The local node_modules directory is for tests only. Keep it out of published assets. All 27 tests passed including 14 GLSL links. Check the default start, Shift and blur, touch input, reflected motion during turns, shadow transitions, room exits and ?legacy=1 in a browser. Frame-time improvements still need laptop measurements.

### Reflection stability and history playback

The mirror now requires identical camera position and rotation for reuse. The floor filters reflected highlights using the projected pixel footprint and grazing angle. Compare reflection and frame counts during sustained forward movement with slow turns. Check dry and rainy pavement for shimmer and monitor GPU time.

History playback runs independently from sky playback. The default advances four distinct change timestamps per second at 1× and preserves each snapshot on slow frames. Calendar mode advances 30 days per second at 1× and samples up to eight times per second, so short-lived changes can be skipped. Both modes support 2×, 3×, reverse and auto-reverse. Dragging the date slider pauses playback. Play from the final date starts at the beginning when moving forward.

Node tests passed 29 of 29, including 14 shader links, small camera moves and playback boundaries. The baked manifest traversed all 678 timestamps. Laptop visuals and GPU impact remain for browser review.

### HUD and project discovery

The timeline folds at its date header. The left Controls tab toggles keyboard help. Enter lives above Zoom in the selected file panel. Exit stays available in the header inside rooms even if the panel closes. G still toggles walking. Both renderers default to quiet console output. The project head links to llms.txt and ARCHITECTURE.md and describes Dillon Simeone's work in JSON-LD. All 30 tests passed. Review the compact layout and tab on desktop and the selection flow on touch.

### Visitor repositories

The main HUD offers GitHub snapshot and Open JSON actions. sources.mjs sends a repo URL or a local File to the module worker. Closing the picker terminates pending work. Local JSON is read in the worker without uploads or storage, and local file paths never trigger media requests or portfolio links. GitHub sources get a shareable URL. Refreshing a local source returns to the bundled city.

The standalone universe-export.mjs uses Node.js and Git to write universe.json in a full checkout. It refuses to overwrite an existing export. The portfolio bake.mjs reuses that exporter and retains its own validation and destination. Node tests covered a standalone download in an isolated Git fixture with a rename, text edit, deletion and local dependency. Verify repeated live source changes, cancellation and GitHub network errors in the browser.
