# Tower of Babel — Project Guide, Single Source of Truth & Rust Ownership Rules

> Inherits workspace rules from [AGENTS.md](../../AGENTS.md): confine edits to `public/Projects/TowerOfBabel/`, do not spawn browser subagents, and do not run `npm run build`.

## 1. Vision & Design Pillars
**Objective**: Build a fun, tactile, and engaging tower defense game that breaks the standard TD mold through physicality, spatial agency, and diegetic systems:

1. **Physicalized Enemies & Ring-Outs**: Monster books have mass, momentum, airborne states, off-balance tilt from embedded bookmarks, and can be hurled off floating island cliffs into the abyss.
2. **Dynamic Maze Expansion**: Between waves, players draft and snap `6x6` biome chunks onto open frontier portals, actively lengthening the path and reshaping the valley.
3. **Diegetic Logistics**: Towers have finite magazines and are reloaded by physical books that pop off The Great Book's shelves (or warp through Story 2 Relay Portals).
4. **Story-Programming Instead of Linear Upgrades**: Harvested Story Fragments are inscribed into 3 slots per tower to mutate projectile behavior, weight, AoE, water, glue, and anti-air.
5. **Interactive Terrain & Shallow Water**: Elastic craters from Bookbinder Presses and Obsidian Lexicons deform the heightfield and splash pooled water outward; springs and Inkwell Siphons feed real flowing water that cascades off island rims.

---

## 2. Repository Layout
- **`src/`** (`Cargo.toml`): Pure Rust port (simulation core + native/WASM entrypoints).
- **`legacy/`**: Original HTML5/CSS/JS/Three.js prototype (`index.html`, `style.css`, `js/`), preserved for reference and feature parity.

---

## 3. Single Source of Truth (SSOT) Enforcement

Every rule, constant, and formula MUST live in **one canonical owner**. Other modules must import or query that owner rather than duplicating values, constants, or math.

| System / Domain | Canonical Owner | Must Own | Forbidden Elsewhere |
| :--- | :--- | :--- | :--- |
| **Grid, Biomes, Chunks, Flow-Field** | `world` | `CHUNK_CELLS`, `CELL_SIZE`, `BIOMES`, `CHUNK_TEMPLATES`, flow-field, height sampling | Duplicating biome multipliers or path/water cell rules |
| **The Great Book** | `world` (`GreatBook`) | Story tier, `max_pages`, `upgrade_cost`, `courier_speed_mult`, `max_couriers`, shelf slots | Hardcoding upgrade costs or scaling in UI/main |
| **Story Fragments & Compilation** | `stories` | `STORY_ARCHETYPES`, `MAX_STORY_BAG`, compatibility rules, `compile_tower_stories` | Hardcoding `16` bag cap or story mod math elsewhere |
| **Towers & Stat Formulas** | `towers` | `TOWER_SPECS`, `TOWER_ORDER`, `TARGET_MODES`, `compute_height_boost`, `compute_tower_stats` | Separate stat math between live refresh and hover preview |
| **Monster Books & Physics** | `books` | `BOOK_TYPES`, status timers (`wet`, `burn`, `glue`), dart torque, collision & ring-out logic | Mutating book physics or status rules outside `BookSwarm` |
| **Waves & Scaling** | `waves` | `WaveDirector` wave counts, HP scaling, boss cadence, early-send bonus, next-wave intel | Duplicating wave count / boss formulas between plan & intel |
| **Couriers & Story Flights** | `couriers` | `CourierSystem` reload flights, relay warps, story drop/fuse arcs | Mutating shelf slots without going through `World` |
| **Shallow Water & Waterfalls** | `water` | `WaterSystem` sparse cell simulation, spring emission, crater splashes | Separate water depth/flow state |
| **UI / HUD** | `hud` | All UI state, popups, modals, tooltips, and display bindings | Direct UI/DOM manipulation from the game loop |

---

## 4. Rust Ownership & Anti-Borrow-Checker-Appeasement Rules

**Zero-Tolerance Rule**: Never silence the Rust borrow checker with `.clone()`, `Rc<RefCell<...>>`, `Arc<Mutex<...>>`, `Box::leak`, or `static mut` when ownership can be moved, borrowed mutably, or partitioned cleanly.

1. **Disjoint Field Borrows & Split Structs**:
   - Structure `GameState` into disjoint subsystems (`world`, `water`, `swarm`, `towers`, `couriers`, `waves`) passed as `&mut` arguments to pure step functions rather than putting everything behind `Rc<RefCell<...>>` or `Arc<Mutex<...>>`.
2. **Indices / Generational Handles Over `Rc` / `.clone()`**:
   - Store entities (`Book`, `Tower`, `Projectile`) in contiguous `Vec`s / generational arenas and reference them by `usize` index or lightweight `Copy` ID handles instead of `Rc<RefCell<...>>` or cloning structs.
3. **Consume, Retain, & `std::mem::take` Over `.clone()`**:
   - Use `std::mem::take` or `std::mem::swap` to move owned `Vec`s/`HashMap`s temporarily instead of cloning collections.
   - Use `Vec::retain_mut` or index-based swap-remove for entity cleanup.
   - Never call `.clone()` inside per-frame loops or on large collections (`Vec`, `HashMap`, `HashSet`).
4. **Borrow for Read-Only Inspection & Serialization**:
   - Pass `&T` slices and lightweight borrowed views (`struct StatPreview<'a>`) instead of cloning owned data for UI previews or serialization.
5. **Pre-Commit Self-Check**:
   - Audit every `.clone()` call; justify or eliminate it.
   - Verify `0` occurrences of `Rc::new`, `RefCell`, `Box::leak`, and `static mut`.
