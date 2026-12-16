# Backrooms audit baseline

Source review before Phase 1. Line references in the original discussion may drift. Use these function names. No browser or GPU benchmark was performed.

## Performance

Keep capped pixel ratio, pooled lighting, instanced debris, existing instanced tiles and walls, scratch vectors, visibility culling and throttled radar. WorldManager.update built two queued chunks regardless of cost. Player and enemy movement scanned chunk collections repeatedly. Game.animate kept rendering bloom during pauses and wrote shake directly into physics coordinates. Particle bursts allocated records and spliced on expiry. The profiler grouped radar, AI and rovers. Measure these separately before further batching, especially repeated props. Profile idle, sustained harvesting, sprinting across seams and a crowded wave with the same seed. Compare frame intervals, slowest 1%, draw counts and memory after backtracking.

## World and AI

WorldManager.getConnectivity reused a hash for east and south. In 10,000 Level 0 coordinates from -50 through 49 on each axis, all matched and 130 returned no openings. Matching neighboring edges alone cannot guarantee a connected world. Room templates mix furnishing and structure. Some variants are unreachable from getRoomType. Chair rotation used unseeded randomness. Fixed 20 m layer spacing leaves empty space.

Before Phase 2, EntityManager.update chased directly and tested steering only when nearly stationary. Sliding counted as progress. Collision candidates were centered on the player, probes could damage barricades, and vertical position followed the player's stratum. Attacks applied damage on animation start without wall validation. Rovers moved straight to targets and timed out.

### Phase 2 follow-up

The former steering and probe-damage branch has been removed. The [navigation guide](navigation.md) covers shared routing, impact checks, rover selection and the Phase 3 interface. tests/navigation.test.mjs exercises synthetic corridors, collision changes, floor support, a directed link, mixed blueprint behavior, attack timing and sealed salvage. Actual rig clearance, crowd motion, mining reach and route costs during streaming still need owner playtesting. No FPS result is inferred from Node timings.

The Phase 2 combat follow-up addresses sustained retreat. At steady input, player friction and acceleration imply about 4.56 m/s walking backward before modifiers. That covers 2.96 m during a 0.65 s warning alone. The [combat notes](navigation.md#reading-a-lunge) explain the short dodge window and subsequent slowdown. Synthetic tests cover a moving target and a blocked charge. Check warning visibility under CRT effects, overlapping attackers and movement feel near concealed enemies in play.

### Phase 3 follow-up

The original connectivity and 20 m spacing findings are addressed by the regional graph, common envelope and matching stair shafts. The previous height-specific template dispatch was replaced. The seed now reproduces a new layout. Stage 1 collision indexing, profiling and queued streaming remain in use. Tests exercise generated chunks with inert rendering resources, including both build orders, wall restoration and AI transfers. The logical flood-fill does not measure rig clearance. Check stair motion, shaft edges, pool tile seams, draw counts and streaming cost in the browser before drawing performance conclusions.

## Feel and interface

Preserve knockback, rig reactions, hit flashes, sound and debris. Improve timing, stagger, direction cues and material response. Persistent inventory, controls and radar compete for attention. Small text and fixed layouts merit viewport checks. Preserve quiet exploration between encounters. See phases 4 and 5 for approved design details.

### Phase 4 follow-up

Source review found that the old melee cone preceded the harvesting ray, allowing wall penetration and simultaneous damage to a second target. Projectile movement also skipped the first meter and sampled enemies only at the end of each step. The new [feedback guide](feedback.md) describes shared bounds, obstruction ordering, recovery timing and terminal controls. Aim uses the local harvesting mesh list and expands to loaded geometry for distant candidates. Profile sustained ranged aim and harvesting with magnet perks before changing batching.

The quiet HUD keeps integrity, location, active gear and dim radar visible. The terminal and E loadout hold detailed records and materials. Node checks use synthetic rays, actors, canvas and DOM surfaces. They establish logical state changes only. Visual alignment, pointer lock, warning audibility, display scaling and hardware cost remain owner checks.

### Phase 4 usability follow-up

Owner feedback identified changing page heights, unclear terminology and duplicate gear purchases. Source review confirmed the weapon recipes ignored failed inventory inserts and the old preview listed effects absent from the simulation. The terminal now shares a fixed responsive frame, explains outcomes and checks both storage areas before spending. The Bestiary describes movement and counterplay. Help begins with a playable first upgrade. Synthetic tests cover the purchase and menu state changes. Viewport fit, text readability and first-time comprehension remain owner checks.

### Phase 5 follow-up

The previous 14-second opening and fixed 16-second rest left little time for exploration. The depth trigger could replace an active spawn queue. The director now reserves recovery and queues one milestone for the next wave. Survey tracking uses grounded chunk transitions, independent of radar discoveries. Its visited set grows with unique rooms during the run. Echoes reuse the existing radar query and outages use existing lights and shared biome materials. No new render pass or terrain edits. Node checks cover rest windows and preset pixel ratios and bloom flags. Measure actual frame cost and warning readability in play.
