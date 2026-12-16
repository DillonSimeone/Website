# RustyHeroWalker - Agent Guide

## 1. Project Overview
`RustyHeroWalker` is a systems-driven loop-crawler written in Rust, inspired by Loop Hero with modifiable road topology, void-slotted terrain and camp buildings, threshold-driven elemental reactions, and animated GLSL shaders via `macroquad`.

## 2. Build & Run Commands
Ensure `C:\Users\DoctorNightmares\.cargo\bin` is in `$env:PATH` and use the configured GNU toolchain (`stable-x86_64-pc-windows-gnu`):

- **Run all tests:** `cargo test`
- **Launch GUI window:** `cargo run -- --gui`
- **Capture GUI screenshot (Warrior, loop loaded):** `cargo run -- --screenshot <path.png>`
- **Run terminal TUI:** `cargo run`
- **Run headless simulation:** `cargo run -- --headless --ticks 60000`

## 3. Architecture
- **`src/main.rs`**: CLI entry point (`--gui`, `--screenshot`, `--headless`, `--seed`, `--class`, `--ticks`, `--script`, `--trace`).
- **`src/map.rs`**: Dual-layer board model:
  - `nodes: Vec<Node>` forms the modifiable road graph (`ring` + shortcuts/spurs).
  - `fork_switch: HashMap<NodeId, NodeId>` stores player-toggled signpost directions at junctions (`toggle_fork`).
  - `void_slots: Vec<VoidSlot>` holds inner camp slots and outer terrain slots outside the road (`VoidOccupant::Empty | Card | Building`).
- **`src/world/`**: Deterministic simulation (`World::tick` at `TICK_RATE = 20.0` Hz):
  - `mod.rs`: `World` state, `BattleState` / `BattleSummary`, `on_loop_complete`, `build` / `build_at_void`.
  - `combat.rs`: Hero movement (respecting `fork_switch`, avoiding dead-ends unless switched, pausing when `in_battle()`), `hero_atk_interval()` / `atk_cd` pacing, enemy/ally combat, and floating `BattleHit` records.
  - `loot.rs`: Enemy kill drops (baseline `Earth`/`Wood` + `def.bonus` + items/cards) and `BattleState` loot tracking.
  - `terrain.rs`: Continuous elemental field propagation (`fire`, `water`, `corruption`) across road nodes and `void_slots`, triggering phase transitions (e.g. `Forge` heating `Mountain` -> `Volcano`, `River` -> `Desert`, `Forest` + `water` -> `Swamp`).
  - `synergy.rs`: Card placement on road nodes (`place_card`, including `CardKind::Road` shortcut bridging) and void slots (`place_card_on_void`).
- **`src/gui.rs`**: Macroquad windowed front-end with 100% procedural GLSL shaders (`VOID_FRAG` abyssal void fog, `AURA_FRAG` elemental tile auras, `TERRAIN_FRAG` painterly terrain/campfire shaders, `ENTITY_FRAG` hero/enemy/boss SDF silhouettes), void-slot rendering/placement, fork signpost toggling, and dedicated Battle Overlay + post-battle Loot/XP summary.
- **`src/tui.rs` & `src/screen.rs`**: Terminal front-end and headless test harness (`tui::auto`, `tui::play`).

## 4. Invariants & Conventions
- **Determinism:** Simulation logic lives in `src/world/` and uses seeded `Rng` streams (`rng`, `rng_combat`, `rng_loot`, `rng_terrain`). Keep front-ends (`gui.rs`, `tui.rs`) free of simulation rules.
- **UI & Writing Style:** Do not use emojis or em-dashes in code, UI copy, comments, or docs.
- **Verification:** Run `cargo test` after simulation changes and `cargo run -- --screenshot <png>` to visually verify GUI/shader changes.
