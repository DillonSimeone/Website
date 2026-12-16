# Backrooms agent guide

Work only inside public/Projects/Backrooms. Do not inspect parent folders, change portfolio cards, run npm run build, or delegate browser testing. The owner handles builds and visual playtesting. Preserve unrelated changes.

Read [phase.md](phase.md) for the current handoff and [audit.md](audit.md) for evidence and priorities. Read [world-generation.md](world-generation.md) when changing terrain. One agent owns one phase. Update the tracker with verification, limitations and the next entry point before handing off.

## Design direction

Survival horror and destructible sandbox exploration come first. Keep roguelite rewards slower, preserve quiet intervals, and make strange architecture more frequent with depth. Keep the CRT identity, Entity Forge JSON compatibility, harvesting, crafting, vertical exploration and rovers. Support graphics presets across hardware. Destruction persistence should depend on biome.

## Runtime map

- index.html loads Three.js 0.160.0 via import map and src/main.js via ES modules. Serve this folder over HTTP. style.css owns the HUD. No framework or local dependency install is needed for gameplay.
- main.js owns rendering, sound, scene lifecycle, simulation and telemetry. input.js handles pointer lock and controls. player.js owns movement, harvesting, interactions and pickups.
- src/world contains streaming, templates, materials and world objects. debris.js manages debris and dust. minimap.js reads nearby geometry.
- entities.js manages waves and behavior. entityRigs.js builds and animates rigs. entities/manifest.json lists blueprints. entity-forge.html, src/entityForge.js and forge-server are the editor workflow.
- progression.js, levelups.js and crafting.js own progression and resources. rover.js handles automation. weapons.js handles game projectiles.

## Checks

Run `node --check` on changed JavaScript and `node --test tests/*.test.mjs` with Node 24. Run `git diff --check -- .` from this folder. Report which checks actually ran. Keep browser observations separate from source findings. Record the seed, scene and hardware for any FPS comparison.
