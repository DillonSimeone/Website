# Field terminal and feedback

Esc or focus loss pauses play until you click to resume. All six slots stay visible, with the selected slot enlarged. Tab pauses the world and opens Craft. Tab again closes the terminal. All five pages use the same window height. E opens Loadout separately. Drag items to numbered slots or right-click a weapon to upgrade it. Perks live on Character.

| Key | Page | What to try |
| --- | --- | --- |
| 1 | Craft | Pick a category with A/D and a recipe with W/S, or click them. P tracks material costs. Click the action button or press Enter or Space to buy. |
| 2 | Character | Check your XP, run records and lifetime totals. Hover over a perk or use ↑/↓ to read what it does. |
| 3 | Bestiary | Aim at an enemy within reach or hit it to record its behavior, an escape tip and the number defeated this run. |
| 4 | Settings | ↑/↓ selects a row, ←/→ adjusts ranges and presets, Space toggles a checkbox. |
| 5 | Help | Follow the first mining and crafting steps, then learn to handle a chase, find another floor and read the radar. |

## Your first upgrade

Break four yellow wall panels on Level 0 with the starting prybar and collect the pieces. Choose Upgrades and select Reinforced Prybar Edge. It costs 15 drywall and 8 wood before discounts. Click Install to add 22 mining power and increase melee damage. You keep the same prybar.

- Weapons offers one Nailgun and one Arc-Rifle per run. The recipe shows where the weapon will go. If every slot is full, crafting a new item spends nothing.
- Upgrades lists the next level for each owned weapon, including weapons in the backpack. The right-click shortcut in Loadout uses the same costs and previews. Prybar levels improve combat damage. The edge and ram also improve mining. The edge, ram, lantern and boots disappear once installed. Filters can stack.
- Supplies adds charges, drinks and rations to existing stacks when possible.
- Placeables stores items separately from your numbered slots. A rover deploys immediately. R or 7 buys another rover with the same materials.

Press P on the same recipe to stop tracking it. Single purchases clear their pins. A tracked weapon level updates to the next cost. Settings and lifetime totals use local browser storage. The bestiary, perk list, equipment, pin and radar reset on reload.

## Reading the HUD

The center remains fixed as prompts change. Amber marks a mining target, cyan an interaction or required action, green a pickup and red an enemy. Text identifies the action without relying on color. Player.updateHarvesting resolves instanced and standalone surfaces with the harvesting ray. The prybar checks upright rig bounds out to 3.2 m and mines below 3.8 m. A nearer wall blocks an enemy. A melee hit cannot also mine. Projectile targeting uses speed × 1.8 seconds, with the same bounds and first obstruction as the swept flight segment. An upgraded piercing arc can pass through walls and hit each enemy once. Aim shows the current straight path. It cannot predict movement, spread, bounces or the landing point of a thrown charge.

Pickup hints use magnet range. Pad, scaffold and vault prompts indicate how to approach. Existing proximity triggers still perform the interaction. Radar samples nearby geometry every 80 ms, remembering 6 m sectors per stratum. It draws current loaded walls in discovered sectors. Red and magenta dots show enemies and bosses, cyan squares show rovers. Triangles indicate adjacent floors. A same-floor threat within roughly 11 m brightens the display, even behind cover.

## Combat and settings

The red arc indicates the attacker's horizontal bearing at impact. Stereo impacts use camera-relative pan and distance attenuation. A rising tone accompanies the amber lunge warning. Stagger pauses pursuit for 140 ms (60 ms for bosses), with an 850 ms cooldown. Committed attacks keep their timing. Hits during recovery deal 1.5× damage. Confirmation priority is elimination, critical, then hit. Hitstop lasts 45, 32 or 18 ms respectively, with at least 160 ms between starts.

Reduced motion initially follows the operating system. It suppresses terminal static, shake, walking bob, tool sway, sprint FOV changes, hitstop and CSS transitions. Combat warnings remain visible. Adjust the reticle shape and size, HUD scale, damage numbers, enemy health, base FOV and master volume independently.

Low caps pixel ratio at 1 with bloom off. Balanced retains 1.5 and bloom. High permits 2 with bloom. O temporarily toggles bloom. Use ?seed=office&perf=1 for coordinates and the existing profiler. Compare the same scene, route and hardware before considering more batching.

## Pacing and field notes

The first wave arrives after 48 seconds of simulation. Clearing a wave gives 36–50 seconds of seeded recovery plus 15 seconds below half integrity. Crossing three more floors in absolute depth queues a boss for the next wave. Multiple triggers merge. Every fifth wave still includes a boss.

With 22 seconds left the ballast hum fades. Footsteps and warnings remain audible. From 19 to 11 seconds remaining, every third incoming wave has a grid outage. Dismantling a luminaire before the hum fades during recovery also schedules one. Fixture glow, pooled lighting and Ambient Siphon stop together. The lantern and ambient light remain available. Other intervals can bring blue fog and a radar echo that charts nearby walls on the current floor. Echo chance rises from 12% to 30% with depth milestones. The countdown appears for the last seven seconds.

Character (Tab, 2) keeps six maintenance logs for the run. Each five distinct grounded 12 m chunks, including the starting chunk, earn 12 XP. Floors count separately. Cartographer doubles this reward and extends wall discovery from 28 to 42 radar pixels. Survey Relay boosts manual mining and rover drilling by 50% for 20 seconds after each survey. Further surveys refresh the timer. The boost multiplies existing bonuses.

The XP curve starts at 150 instead of 60 and keeps the 1.45 exponent. Rover deliveries grant 8 XP plus 2 per item before multipliers. Drafts reserve one of the three slots for exploration or structural demolition while those perks remain.
