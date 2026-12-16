# Universe · Twilight Cathedral

## Design and scope

Keep Three.js r187 for the main city, r160 for legacy mode, native ES modules, the import map and the standalone page. Target WebGL2. Keep the existing renderer available as a compatibility path during migration. The fallback catalog has 7,078 file entries. Make one file one tower, replacing repeated story instances with procedural floors. Preserve parent-folder districts, picking, links, zoom, FlyControls, touch and lazy previews. Put media in the selected file panel to avoid thousands of video surfaces. Keep the current street layout logic where possible, export its road centerlines and replace opaque asphalt with markings in the mirror floor shader.

The skyline should read from three distances. At altitude, dense folders rise around a central nave with a broad processional avenue. At street level, stepped buttresses, lancets, ribbed roofs and needle spires break up the silhouettes. Inside, dim brass, colored glass and candlelight keep the skyline visible. Use pumpkin amber and deep plum in the windows, with thin silver edges at twilight. Reserve near-white for solar glints.

## Module boundaries and ownership

| Module | Responsibility |
|---|---|
| universe.js | Boot, renderer, camera, input, frame clock, resize, context recovery and teardown |
| data.js + city.worker.js | Fetch, validate, normalize, compute graph scores, pack districts, occupancy, lights and routes. Transfer typed arrays once |
| city.js | Shared tower geometries, chunk bounds, instance attributes, pick index, timeline updates |
| celestial.js | Sky, light vectors, prefiltered cube pair, shadow camera and shared uniform objects |
| shaders/*.js | GLSL ES 3 template strings for common math, tower, depth, floor, sky, glass and effects. No runtime source fetches |
| render.js | Explicit pass order, render target pool, quality controls, GPU measurements |
| weather.js + ghosts.js | State weights, precipitation and procession draws |
| interiors.js | Occupancy transitions, seeded room builder, shared resource cache and disposal |
| hud.js | File details, repo source, timeline, celestial, weather, Enter and Exit |

Use a single requestAnimationFrame loop. Advance simulation from elapsed seconds with a capped delta after tab suspension. Apply input, resolve occupancy, update uniforms and visible chunks, then render. Keep CPU coordinates in world units, Y up, ground at zero. One unit is approximately one meter. Store all lighting in linear HDR until final display.

## Data contract and honest timeline

Default to universe-manifest.json, falling back on a missing file to the existing nested universe-data.json. Flatten children whether singleton or array. Report malformed manifests with a field and path. An explicit GitHub URL selects remote mode. Keep the current city alive until a replacement validates. Abort stale fetches and discard obsolete worker results by generation ID.

Version 1 example with UTC Unix seconds, bytes, changed lines and directed importer-to-dependency edges:

```json
{
  "version": 1, "repo": "owner/project", "ref": "main", "asOf": 1767225600,
  "files": [
    {"path":"src/app.js","size":8900,"lines":240,"created":1735689600,
     "lastCommit":1767139200,"churn":123,
     "history":[[1735689600,6400,180,90],[1767139200,8900,240,123]]},
    {"path":"src/ui.js","size":1200,"lines":40,"lastCommit":1767000000,"churn":18}
  ],
  "edges":[["src/app.js","src/ui.js"]]
}
```

History tuples are timestamp, bytes, lines and cumulative churn. A null byte count marks deletion. Include deleted paths for historical playback. Sort unique normalized repo-relative paths, preserve case, reject traversal and duplicates, bound finite metrics, deduplicate edges and report unresolved imports. Optional offline bake reads a user-selected checkout, walks Git history chronologically, tracks renames, counts text lines, records binary metrics as unknown and resolves local imports by language. Keep stable file IDs across renames via an optional ID field. Centrality defaults to percentile of log(1 + unique inbound count) over nonzero counts, zero for isolated files. Label graph scores as snapshot values unless timestamped edges are supplied.

Remote mode parses HTTPS github.com owner/repo URLs, resolves the default or selected ref to a commit, requests the recursive Git tree and walks subtrees if truncated. Skip submodules and symlinks, encode path components, use bounded concurrency, cache by commit in IndexedDB and surface rate-limit reset and partial coverage. Fetch text and per-path history lazily within a request budget. Never execute repo content. Use textContent and validated links. A tree alone supplies paths and sizes. Missing dates get neutral copper, missing graphs confer no gold, missing lines use a labeled size proxy. Disable timeline when dates are absent.

Reserve lots across the whole timeline. Binary-search events at scrub time, coalesce input once per frame, update only changed ranges and keep IDs fixed. With only lastCommit, offer a labeled last-change filter, never imply historical reconstruction. With history, use the last event at or before the cursor. Update bounds, light ownership, shadow visibility, picking and occupancy together. Exit before hiding an occupied file. Recency = exp2(-max(0, cursorDay - lastDay) / 90). Pass days relative to the dataset epoch for float precision.

## Tower GPU contract

Use one GLSL3 ShaderMaterial for all exterior towers, shared across spatial chunks of roughly 128–256 files. One InstancedMesh per visible chunk and LOD, one active LOD per chunk with distance hysteresis. Merge base, buttresses, roof and spire into a unit indexed mesh with hard normals, facade UVs and a part ID. Far geometry keeps the silhouette. Use positive nonuniform scale and yaw only. Derive width from bounded log size and height from bounded log lines plus folder density. Keep a clear rectangular interior and a street-facing open entrance. Use matching cutouts in depth and picking. Use a grid ray traversal against transformed local boxes and roof triangles, then resolve chunk-local instance ID to stable file ID.

| Per-instance field | GPU format | Meaning |
|---|---|---|
| instanceMatrix | 4 × vec4 float32 | Lot transform including dimensions |
| aMaterialType | uint8 unnormalized | 0 copper, 1 gold, 2 steel, 3 glass |
| aPatternID | uint8 unnormalized | 0 scales, 1 waves, 2 Truchet, 3 brush |
| aCommitRecency | float32 | Recency at reference day, negative sentinel for unknown. Rebase on timeline changes |
| aCentrality | normalized uint16 | Graph score |
| aFileMetrics | vec4 float32 | Normalized log bytes, lines, churn, path hash fraction |
| aFileID | float32 | Stable integer for selection and occupied-shell suppression |

Separate typed buffers total 92 bytes per instance, about 636 KiB for 7,078 files excluding geometry and indices. Four base attributes plus four matrix columns and six custom attributes use 14 locations. Bind scalar integer storage as float inputs, forward categories flat. Maintain a CPU mapping for every batch. Hide absent instances via a visibility attribute or compact active prefix shared with depth passes. Avoid singular transforms. Use inverse scale on normals before yaw and normalize.

Priority is gold for the top 5% of connected hubs, then glass for frontend/media/shaders, steel for infrastructure/config/firmware, copper otherwise. Keep glass insets on web hubs. Derive pattern from type, churn and path seed. Recent active files blend toward waves. Apply patina with smoothstep over age plus low-frequency mottling, blending copper conductor F0 toward a rough teal dielectric. Use anisotropic GGX aligned to the brushing tangent for steel, polished gold F0 for hubs and Fresnel leaded glass for windows.

## Surface math

Use facade coordinates p in meters and orthonormal tangent T, bitangent B, normal N. For relief h and gradient g = dh/dp, shade with normalize(N - T*g.x - B*g.y). For arbitrary mappings use screen derivatives of world position and height, invert the local Jacobian with a guarded determinant. Evaluate derivatives before divergent branches. Fade relief as fwidth(p) approaches a cell and fold unresolved slope variance into squared roughness.

- Scales use staggered rows spaced 0.68 radii vertically. Evaluate the nearest arc in this row and the overlapping row. For q relative to each center, d = length(q) - r, ridge = A exp(-d²/w²), gradient = -2d ridge q / (w² max(length(q),epsilon)). Smoothly mask upper arcs and blend overlapping gradients.
- Waves sum A sin(dot(k,p) + speed*time + seed). Gradient sums A k cos(phase). Scale amplitude and speed by activity.
- Truchet tiles hash cell parity to select paired corner arcs. Use the same radial derivative with negative relief. Brush grooves sum fine directional sinusoids with small seeded offsets. Reduce roughness on polished crests.
- Glass uses metric-dependent lancet spacing, mirrored diagonal diamonds and circular rose tracery. Smooth the minimum distance to each lead line with fwidth. Hash pane IDs into amber, garnet and violet. Reuse the exact pane function for transmitted light.

## Light, sky and frame graph

Use a 240-second round trip with t = 0.5 - 0.5*cos(2π phase). Scrubbing holds phase until Play. Interpolate azimuth and elevation in angles so the dominant direction never collapses. Move from 4° amber grazing light to 14° silver-blue moonlight. Crossfade sun and moon discs through dusk. Blend crimson horizon, violet zenith and a direction-hashed, antialiased starfield. A single fitted, texel-snapped orthographic depth map covers nearby streets with a long up-light caster margin. Fade shadowing at its boundary. Use slope bias and small PCF.

Bake two linear HDR cubemaps from the district silhouettes, luminous arches and endpoint skies. Prefilter each mip once with GGX importance sampling at roughness = mip / maxMip. Use separate source and destination cubes, consistent face orientation and seamless edges. Exclude sharp discs and evaluate those through direct GGX. Use a self-contained GLSL3 sampler with explicit samplerCube uSunEnv, samplerCube uMoonEnv, float uMaxMip and float uTwilight. Compute lod = clamp(roughness,0.,1.) * uMaxMip and mix the two textureLod samples by uTwilight. No private CubeUV chunks, automatic defines or ordinary box-filter mip generation. Dispose sources after baking and rebuild on repo replacement or context restoration.

1. Render dominant-light depth with one linearly filtered RGBA16F color attachment. Evaluate the shared pane math here in caster-local coordinates. Write linear RGB transmittance and alpha coverage for glass, black for opaque surfaces and lead. Clear to black. Retain opaque-only depth to reject blockers behind glass. In the receiver pass, compare biased depths first. Use ordinary direct light in front of the first caster, zero behind opaque blockers and otherwise a single filtered transmittance fetch at light UV. Multiply by incident radiance and cosine. No caster IDs, normal payload, file lookup or pane reconstruction on receivers. This models one transmitting layer.
2. Render a mirrored camera across y=0 with oblique near clipping into a half-linear-resolution RGBA16F target. Exclude floor, transparent interior overlay and recursive passes. Reflect sky, towers and visible ghosts. Restore camera, viewport, clipping and target state. Generate filtered mips or a small blur pyramid.
3. Render sky, opaque city, room and obsidian floor into a full-resolution HDR target with depth. Floor samples projected mirror UV with perspective divide, normal distortion, roughness LOD, Fresnel, edge fade and prefiltered cubemap fallback. Blend road markings into the same surface. Render precipitation and ghosts with depth test and no depth writes, splitting exterior effects before the inside-glass composite when occupied.
4. While inside, sample a separate resolved scene color and depth copy for refraction. Render back-facing window surfaces with depth testing into a distinct target. Never sample an active color attachment. Keep opaque room details in front.
5. Extract bright specular/emissive pixels above a soft HDR threshold, blur a half-to-sixteenth-resolution pyramid, add bloom, apply ACES tone mapping and convert to sRGB once. Clamp extreme energy and expose a reduced-glare setting.

### Local illumination and street convergence

Build a world-aligned grid with 12 m cells. Place at least 256 seeded lantern/window candidates along roads and facades. Grid origin and dimensions are uniforms. Hash with floor((world.xz-origin)/12), reject out-of-bounds cells and flatten z*width+x. During packing insert each light into every cell intersecting its radius, rank by bounded potential contribution and retain four per cell. Track overflow. No per-frame CPU light selection.

- RGBA32F nearest, no mipmaps, eight texels per cell. Slot i stores (x,y,z,radius) and (linear RGB times intensity, ownerID). Radius zero means empty. Use a fixed texture row width divisible by eight and texelFetch via linear offset. A 128² grid costs 2 MiB. Four evaluations per fragment with squared smooth cutoff divided by max(distance²,0.25). Hash slot position for subtle flicker. Fetch owner visibility from a per-file table.
- File table uses three RGBA32F texels per ID for (centerX,centerZ,halfWidth,halfDepth), (sinYaw,cosYaw,height,visible), (seed,lines,churn,type). Use for street lighting only.
- A separate RG32UI grid stores up to two opposing reflective facade IDs per street cell, with zero reserved for empty and IDs offset by one. At receiver P find the closest valid facade points Q, evaluate pow(max(dot(reflect(-L,N),normalize(P-Q)),0), exponent) with distance, material, incidence and shadow attenuation. Bias Q toward authored beveled facets above street level so rays can reach the ground. Add a bounded product of the two lobes for convergence. This is an art-directed caustic approximation. Bloom operates on the resulting HDR energy.
- For distant windows transform the eye ray into facade-local room coordinates. Intersect a unit box using the minimum positive exit distance to signed planes, guarding near-zero ray components. Shade the hit wall, ribs, floor and candle niches from room ID and time. Disable the illusion on the occupied shell.

## Weather and procession

Blend normalized clear, rain, fog and snow weights with smoothstep over 6 seconds from the current mixture, including interrupted transitions. Auto mode dwells 45 seconds per state. Manual selection holds. Separate wetness attack and slower evaporation from instantaneous uRainIntensity. All particle motion is shader-driven.

One precipitation InstancedMesh of camera-facing quads uses instance ID hashes and a fixed world lattice. Compute camera + mod(seedPosition + windAndFall(time) - camera + extent/2, extent) - extent/2. Fade edges and near-camera intersections. Crossfade particle populations by seed, stretch rain along projected velocity and sway snow. Disable CPU frustum culling on the wrapped mesh. Reject particles within the occupied building and beneath roofs using a lot-height lookup.

On the floor, threshold two octaves of world-space value noise by wetness. Blend roughness from 0.32 to 0.045. For nearby wet cells hash impact center and birth phase, evaluate a radially expanding Gaussian ring with d = radius - speed*age and decaying amplitude. Reuse the scale derivative for the normal. Include adjacent cells, fade before age wraps and suppress distant rings.

For height fog integrate density rho0 exp(-k*y) along the camera ray. Optical depth = rho0 * distance * exp(-k*cameraY) * (1-exp(-k*deltaY))/(k*deltaY). Use the limit 1 near zero, bound exponentials and blend toward live horizon radiance with 1-exp(-depth). Apply consistently in mirror and main passes. This gives height-dependent extinction without ray marching.

Generate 96 ghosts in one InstancedMesh per view. Merge hood, shoulders and tapered hollow cloak into one indexed geometry. Build closed centripetal Catmull-Rom loops through road centerlines, round corners and validate swept clearance against lots. Resample uniformly by arc length. Pack RGBA32F, width 256 samples, height two rows per route. Even row stores xyz and loop length, odd row stores unit tangent xyz and spare. Wrap indices modulo 256 and interpolate adjacent positions and tangents. Per-instance vec4 stores route, phase offset, speed and scale. Vertex phase = fract(offset + time*speed/length). Rotate by horizontal tangent, add bob and hem drift. Fragment alpha combines Fresnel rim, height and animated noise dissolve. Use premultiplied blending with depth writes off. No CPU agents.

## Enterable rooms and geometric rain

Use the same world space throughout. Every lot has an oriented footprint, base portal and spawn pose. Test swept camera segments against nearby local boxes so fast flight cannot skip a crossing. Permit walk-through at the base, provide a ground-relative walk toggle and retain free flight. Enter moves along a short eased path through the selected portal. Exit returns just outside. Manual motion cancels scripted travel. Provide keyboard and touch equivalents.

State sequence is outside → approaching → inside → leaving → outside. Prewarm shared shaders and geometry at boot. On threshold crossing allocate only that room, suppress its exterior fake windows by file ID and render inward-facing surfaces aligned to the shell. Keep the roof and external shadow caster. Use a small exit hysteresis and process the earliest crossing first. On exit restore facade uniforms, detach room, dispose owned buffers, materials and refraction targets, release shared references and invalidate pending loads. Run the same cleanup on timeline removal, repo switch and teardown.

Seed a deterministic PRNG from normalized path. Scale bays, shelves and prism counts with metrics under a fixed geometry cap. Code gets rib vaults, brass catwalks and illuminated desks. Web and shaders get a rose-window observatory with hanging prisms. Config and docs get brushed-steel reliquaries. Media gets an observatory with a lazy preview. Batch repeated props and keep entry and camera paths clear. Every room has glass apertures.

### Interior shader construction

Use pane-local meters p with positive y upward. Split the pane into narrow lanes. Within each lane generate a continuous polyline from top to bottom with vertical runs and diagonal runs of equal horizontal and vertical displacement. Hash lane and segment to choose left or right within lane bounds. Use fixed vertical step H and alternating vertical and diagonal segments. Each pair has length H*(1+sqrt(2)). This makes the route analytically addressable without a path texture.

For each nearby segment A→B compute:

```glsl
vec2 v = B - A;
float f = clamp(dot(p-A,v) / max(dot(v,v),1e-6), 0.0, 1.0);
vec2 q = p - (A + f*v);
float s = prefixLength + f*length(v);
float behind = mod(speed*uTime + phase - s, spacing);
float trail = exp(-behind/decay) * exp(-dot(q,q)/(width*width));
```

Use periodic triangular horizontal offsets at pair boundaries so segments join exactly. Evaluate the current and adjacent segments to seal corners. Locate the nearest head by inverting its arc length into pair index and within-pair distance. Use a rounded cap centered on that exact point. Fade heads at pane boundaries. Combine maximum trail and cap into a height field scaled by rain intensity. Differentiate height in screen space, clamp refraction to a few pixels and attenuate near depth discontinuities. Sample the resolved exterior with that offset, mix pane tint and live Fresnel reflection, then composite opaque lead. Keep clear glass transmissive at zero rain. Screen-space refraction cannot reveal occluded geometry.

## Controls, budgets and acceptance

Keep file info and Zoom. Add Enter or Exit and a collapsible bottom strip with UTC timeline and coverage label, phase slider with Play, weather selector with Auto and a reduced-glare toggle. Prevent HUD input from driving flight. Support keyboard focus, touch and reduced motion. Show actual source and actionable error states.

Target 16.7 ms at 1080p, pixel ratio 1 on a representative desktop GPU. Initial budgets in ms are CPU 2, shadows 2.5, mirror 3, main scene 5, weather and glass 1.5, post 2, margin 0.7. These are targets to measure. Check float renderability and filtering, texture limits and timer-query availability. Use GPU timer queries when available, frame-time percentiles otherwise. Lower mirror resolution and update rate, shadow range, bloom levels, particle count and finally render scale with hysteresis. Keep controls responsive. Fall back to LDR and environment reflections when HDR or mirror targets fail. Report active quality.

Implementation and verification order:

1. Validate both local formats, truncated API fixtures, missing metrics, renames and deletion. Check deterministic layout and file ID round trips on all 7,078 entries.
2. Replace towers and floor. Verify normals under nonuniform scale, LOD transitions, picking, touch, zoom and links. Compile all shader variants and check attribute and sampler budgets.
3. Add sky, prefiltered cubemap, shadows, projected glass, grid lighting, convergence and bloom. Inspect noon-free endpoint colors, grazing angles, mirror clipping and shadow stability with fixed camera captures.
4. Add weather and ghosts. Test long time steps, interrupted blends, loop seams, road clearance and camera wrapping. Confirm one draw per effect per view.
5. Stream rooms. Exercise every archetype, manual and scripted crossings, rain on both sides of glass and timeline removal. Repeat 100 entries and check renderer memory returns to a stable baseline.
6. Profile street, aerial and interior views through a full cycle on desktop and mobile. Record median and p95 frame times, draw counts, grid overflow and peak target memory. Test resize, context loss and source swaps before retiring the legacy path.
