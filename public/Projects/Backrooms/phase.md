# Backrooms implementation tracker

One agent per phase. Read AGENTS.md first. Keep completed work and remaining human checks explicit.

## 1 — Foundation and performance · implemented, playtest pending

- [x] Split telemetry, frame pacing, draw and resource counters.
- [x] Seeded layout and props, independent shared edge decisions.
- [x] Spatial collision index for player and enemies, including destruction and streaming.
- [x] Budget queued chunk builds, isolate shake, pool particles and skip paused renders.
- [x] Verify, record manual checks and hand off.

Six Node tests passed, including 10,000 doorway coordinates, 250,000 box comparisons and streaming with stub chunks. A separate mock render check covered particle reuse, pause/resume and shake restoration after a render exception. No browser benchmark yet.

Owner playtest: append ?seed=office&perf=1 to the game URL. Check the three-second profiler, sprint across seams, mine a boundary wall, place and remove barricades, open menus and resize, then compare the same route after reload. The 2 ms streaming target is soft. A single chunk can exceed it. CPU render timing measures submission, not GPU completion.

## 2 — Navigation and encounter fairness · implemented, playtest pending

- [x] Per-stratum occupancy, clearance costs, shared player flow, direct chase, smoothing, separation and crowd avoidance. Invalidate on collider changes, surface removal and streaming.
- [x] Pure probes, deliberate barricade damage, locked wind-up, validated contact and recovery.
- [x] Blueprint behavior, last-sighting search, reachable rover targets via A*, directed traversal API.
- [x] Exercise corridors, corners, crowds, sizes, changing walls, blocked hits, unreachable targets and floor transitions in Node.

Node 24.11.0 passed syntax checks on the Phase 2 modules and test, all 14 tests (including the six foundation checks), and git diff --check -- . with line-ending warnings. Synthetic geometry and a stub Three.js import exercise logic only. No browser playtest, FPS comparison or production build.

Owner playtest with ?seed=office&perf=1 — draw a mixed wave through two doorways, sidestep a wind-up, place a barricade mid-swing and mine an alternate route. Verify the Warden flanks, the Wraith emerges before hitting, and a rover detours and deposits cargo. Drop a floor, return and check that actors stayed behind. Compare the AI and rover counters on the same hardware and route as Phase 1.

Limits — routing uses loaded baseline tiles, sampled center support and torso size classes. Long detours may exceed the search budget. An enemy stranded for 12 seconds retires without rewards. Rovers keep undeliverable cargo. Phase 3 supersedes the original flat floor adapter. See [navigation.md](navigation.md) for behavior and tuning.

### Phase 2 combat follow-up · implemented, playtest pending

- [x] Add a locked, amber crouch before a swept lunge, separate cooldown, reduced damage and punishable recovery. Preserve ordinary swings and barricade behavior. Keep short backward dodges at full speed and taper sustained retreat near enemies. See [combat tuning](navigation.md#reading-a-lunge).

Node 24.11.0 passed syntax checks for the four changed source modules and navigation test, all 22 tests including the 20 prior checks, and git diff --check -- . with a line-ending warning. New tests cover timing, sidesteps, a mid-charge barricade, changing floors, damage, recovery and simulated retreat. They do not exercise live player physics or rendering. No browser playtest, FPS comparison or production build.

Owner playtest with ?seed=office&perf=1 — compare a brief backward dodge with holding backward and sprint, then sidestep the amber crouch and counter during recovery. Check hit flashes, mixed crowds and slowdown near hidden enemies. Phase 3 remains in place. Continue with Phase 4 below, preserving the lunge warning when adding stagger and audio.

## 3 — Layered generation and contiguous floors · implemented, playtest pending

- [x] Shared floor elevations, contiguous slabs, matching shafts, stair transfers and one-way drops.
- [x] Connected regions, BSP offices, two-room galleries, furniture footprints, route validation, dim rooms and depth-weighted inversions.
- [x] Per-biome edit replay and timed restoration. Updated [extension guide](world-generation.md), [navigation](navigation.md) and [audit](audit.md).

Node 24.11.0 passed node --check on 15 source modules and the new test module, all 20 tests (including the 14 earlier checks), and git diff --check -- . with line-ending warnings. Added coverage for 1,001 floor boundaries, 192 regions, build order, stair traversal in both directions by enemies and rovers, obstruction, broken treads, breach order, unloading and timed restoration. Rendering resources and biome materials were stubbed. No browser playtest, FPS measurement or production build.

Owner playtest with ?seed=office&perf=1 — visit the stairwell centered at X −6, Z 18. From Level 0 climb toward +Z at X −9.75, then descend and check the opposite lane. Lead an enemy and rover through it. Open a slab from each side, test jump pads and scaffolding, and check the landing under a fixture. Leave the streaming radius and revisit a mined wall. Compare radar, lighting and profiler readings on the same hardware. Layouts changed for existing seeds.

Limits — AI transfers at validated endpoints one level at a time. Players walk the treads. Basin recesses are 8 cm. Edits live for one run. Timed repairs happen only on vacant reloads. Route tests use cell footprints and cannot establish visual or physical clearance for every rig.

## 4 — Feedback, menus and accessibility · implemented, playtest pending

- [x] Contextual crosshair for reachable enemies, mineable surfaces, pickups and interactables. Use actual reach, occlusion and selected action. Distinguish hit, critical and elimination.
- [x] Stagger, short capped hitstop, layered spatial audio, material impacts, damage direction, optional numbers and health bars.
- [x] Minimal exploration HUD, contextual combat and harvesting states, prompts and help. Tab triggers 100–150 ms CRT static on menu transitions with reduced-motion option. Preserve fabrication and inventory shortcuts.
- [x] Character page with XP, fun lifetime/run stats, current perks with hover and keyboard tooltips. Inventory, pinned recipes, crafting and bestiary. Radar discovery, threat and elevation cues.
- [x] Responsive HUD scale, crosshair settings, motion, FOV, audio and graphics presets. Profile before additional batching.

See [feedback.md](feedback.md) for bindings, defaults, combat tuning and storage. Node 24.11.0 passed node --check on ten changed source modules and tests/feedback.test.mjs, node --test tests/*.test.mjs (29/29 including all 22 prior checks), and git diff --check -- . with line-ending warnings. No production build, browser playtest, GPU benchmark or extra batching.

Owner playtest with ?seed=office&perf=1 — use the Phase 3 stairwell and a mined slab. Check center alignment, rig reach, intervening walls, pickups, scaffold, jump pad, vault and radar triangles. Sidestep an amber lunge, counter during recovery and compare stereo cues and damage direction. Test Tab, page keys 1–5, P, E, crafting, perk tooltips, pointer relock, small windows, reduced motion and persisted settings after reload. Record hardware and compare the same route and crowded encounter across presets.

Limits — synthetic DOM, canvas, ray and rig stubs cover behavior only. Aim uses upright bounds and current positions. Lifetime totals depend on local browser storage. Check the cost of long sightlines and multiple projectiles during play.

### Phase 4 usability follow-up · implemented, playtest pending

- [x] Equal-height terminal pages, plain-language onboarding, behavior tips, numbered Loadout slots and Character-only perks.
- [x] Separate new weapons, upgrades, supplies and placeables. Check ownership across all slots, show purchase outcomes and share upgrade previews and costs with Loadout.

Node 24.11.0 passed syntax checks on the changed JavaScript and test module, all 32 tests and git diff --check -- . with line-ending warnings. Tests include backpack ownership, discounts, repeat purchases, full inventory, stacking, one-time gear, immediate deployment, pin toggling and Bestiary copy. No build or browser playtest.

Owner check — switch among pages 1–5 at desktop and narrow sizes. Check the frame stays still and long lists scroll. Follow Help to buy the edge. Pin and craft a Nailgun, move it to the backpack, compare Upgrades with right-click in Loadout, and check the next cost after leveling. See [feedback.md](feedback.md).

## 5 — Exploration and pacing · implemented, playtest pending

- [x] Slow XP progression, protect quiet intervals and defer milestone bosses. Add silence, grid failures, fixture chains, radar echoes and survey logs.
- [x] Link exploration to mining, rover drills and radar. Exercise timing, survey rewards, perk choices and graphics settings in Node.
- [ ] Owner playtest and performance comparison across presets.

See [pacing and field notes](feedback.md#pacing-and-field-notes) and [audit](audit.md). Node 24.11.0 passed node --check on nine source modules and both changed tests, node --test tests/*.test.mjs (37/37 including all 32 prior tests) and git diff --check -- . with line-ending warnings. No build, browser playtest or GPU benchmark. Synthetic checks cover settings and state, leaving perceived difficulty, lighting, mix and frame cost unverified.

Owner check with ?seed=office&perf=1 — mine a fixture in the first 20 seconds. Listen at 26 seconds, check lights at 29 and 37, warning at 41 and first wave at 48. Pause mid-outage. Cross five rooms, revisit and check Character. Compare Survey Relay with and without a rover. Cross three floors during recovery and check the boss waits. Compare the same stairwell route, outage and crowded fight on Low, Balanced and High. Record hardware, seed, scene, frame intervals, slowest 1% and draw counts.

Next entry point — use playtest results to tune src/director.js and src/progression.js. Check radar echoes in src/minimap.js and fixture recovery in src/main.js before expanding events. No further phase is assigned.

## Polish pass — implemented, owner playtest pending

Flights now end after one floor. Each region keeps a route across every boundary. Floor 0 still leads up at local (3,1). Other locations changed for existing seeds. Play starts paused and resumes on pointer lock. Esc, blur and hidden tabs suspend simulation. Six persistent HUD slots animate selection and item changes. Craft and Loadout share green stat previews. Edge and ram install once per run. Weapon levels and filters remain repeatable. Perk and equipment copy now describes the applied effects.

Verification on Node 24.11.0 passed syntax checks on all ten edited JS and test files, all 39 tests and git diff --check -- . (line ending warnings only). Focus tests use simulated events. No browser, hardware or FPS observations.

Next entry point — use ?seed=office&perf=1 at chunk (-1,0,1). Climb and find a separate descent below floor zero. During a wave press Esc, switch windows and return. Verify health and wave timing stay frozen until click. Check hotbar selection while mining, reduced motion and small windows. Compare both upgrade screens before and after installing the edge.
