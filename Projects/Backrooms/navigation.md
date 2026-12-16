# Navigation and encounter guide

## Runtime

WorldManager owns one Navigation instance. Call navigation.layer(position, radius, height) before planning. The returned layer caches half-meter cells by floor and body dimensions. Reload the layer after a world mutation. CollisionGrid.revision changes on indexed additions and removals. Chunk build, unload and instanced removal also invalidate navigation, including tiles without collision proxies. Support is cached per chunk. Floor tiles, backing and the loaded ceiling below can support a route. Stair lanes are excluded from flat paths.

Use firstHit for visibility and layer.clear for movement. Both consume the Phase 1 collision query immediately. The sweep expands each solid box by the moving body and checks the full segment. Floor support is sampled at intervals of at most 0.4 m along the center path. Phasing skips solid boxes during motion but still requires support and clear space at contact.

Direct chase takes priority when the body fits. Otherwise reverse Dijkstra expands up to 320 cells per active size and floor per simulation tick, sharing results across pursuers. A cell within 0.3 m of a solid beyond body clearance costs 1.6 times normal. A moving goal can refresh after 0.35 seconds and 0.6 m of displacement. Smoothing looks up to eight edges ahead. Local separation steers away from nearby actors. Collision and support checks still apply to the final motion.

## Encounters

The Shadow Stalker slows at a distance. The Drywall Brute pursues directly. The Phase Wraith crosses walls. The Strata Warden flanks and retains its tendril ability. After losing sight, actors can search the last visible position for 2.5 seconds before using the shared field. Forge blueprints use existing IDs, boss flags and organ stats. No JSON migration is needed.

A swing commits to a player or the first blocking barricade. The rig reaches peak extension after 0.35 seconds. Range, height, facing, visibility and target validity are checked again then. The remaining animation takes 0.35 seconds and the earliest next swing starts 1.1 seconds after the previous start. Barricades use the same userData.hp as harvesting and WorldManager.removeObject for cleanup. An actor that neither attacks nor moves beyond 0.6 m for 12 seconds retires without drops or XP.

### Reading a lunge

An amber glow, backward lean and crouch signal a locked direction. Step sideways during the 0.65 s wind-up. The entity then travels up to 2.5 m over 0.15 s, stopping short of the player. It checks contact once at full extension for 55% of normal damage, rounded to whole HP. A miss leaves the same 0.9 s opening for a counterattack. Each entity rolls a 5–8 s cooldown from launch commitment. White hit flashes take priority over amber.

In src/encounter.js, a lunge requires a clear approach beyond swing range and within an extra 2.5 m. Even phasing enemies must sweep solid geometry and supported ground. A newly blocked dash fails without damaging a barricade. During backpedaling enemies close to within 0.75 m beyond swing range before committing.

In src/player.js, holding backward within 10 m of a living enemy keeps full speed for 1.2 s, then eases the base input speed to 1.65 over 0.8 s, including sprint and diagonal retreat. Buffs and upgrades still apply. Releasing backward or leaving proximity resets the timer. Proximity uses straight-line distance, so walls and floors can hide a nearby threat. Check this tuning in play.

## Rovers

Each scan sorts nearby salvage and tries up to four candidates, rotating after failures. A* searches up to 450 cells per candidate for a visible approach within 1.4 m. Mining rechecks visibility and target validity. Follow and delivery routes use up to 1,200 cells and refresh every 0.65 seconds or on invalidation. Search limits can defer valid long detours. Cargo stays aboard until the player is visible within 2.2 m on the same floor.

## Vertical traversal

Navigation.floor uses the shared elevation model in layout.js. Basin and exposed backing offsets are approximated at the room baseline for AI. Player physics uses surface raycasts.

src/world/seams.js rebuilds the upper chunk's directed links when either side loads, unloads or loses a relevant surface. Stair flights require all treads and matching lanes. A drop requires all three slab elements gone and starts beside the opening. There is no reverse climb for a mined hole.

Navigation.traversal considers nearby entrances first, checks loaded support at both ends and sweeps the actor through the passage against the current collision grid. Obstructions disable use until cleared. Actors approach by A* and transfer within 0.3 m of the entrance. Transfers are instantaneous and cover one adjacent level. Long routes, multiple flights and motion on individual treads remain limitations.
