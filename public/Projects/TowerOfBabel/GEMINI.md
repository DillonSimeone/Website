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

---

## 5. HD-2D 3D-to-2D Baking, Corpse Management & Tower Specs

### 5.1 3D-First Baking Rule
- **Bake in 3D, never do 2D layer surgery**: All tower kinetics (Bookmark orbit + orb point-light, Bookshelf slide-out, Reading Lamp mirror-occluded flame, Inkwell quill flick, Glue Vat resting brushes, Story Relay centered astrolabe rings) and Monster Book flapping/Page-UVs are rendered in 3D inside `src/bin/bake_sprites.rs` at **build time** (24 frames x 8 azimuth angles) into `Texture2DArray` atlases.
- **Silhouette-Matched Shadows**: Towers, The Great Book, and Monster Books cast shape-matched shadows derived from their sprite silhouettes (no generic ovals).
- **Dev Room Workbench**: `devRoom.bat` (`src/bin/dev_room.rs`) provides an isolated live stage with `F5` / auto hot-reload of `shaders/*.wgsl` and `assets/*.png`.

### 5.2 Corpse & Loose Page Economy
- **Persistent Pages**: Loose pages stay on the ground indefinitely until they fall off the island, are eaten by a monster, or are harvested by a Bookbinder Press.
- **Press-Only Sequential Sewing**: Only **Bookbinder Presses** harvest pages, and only when books are on the field. One red thread + silver needle per Press sews sequentially through each page's spine (`0.30s` per page, max `16` pages per trip) into a growing stack before reeling the stack back into the Press.
- **Monster Consumption**: Incoming monster books consume unharvested pages on the path, swelling in size, HP, speed, and mass, and bursting into `2x` pages when killed. No Story Fragments are dropped by monsters (crafted strictly in Presses).

### 5.3 Canonical Tower & Great Book Behaviors
- **The Great Book**: Modular infinite vertical scaling (base + `tier` repeatable middle library shelves + floating Great Book crown), casting a world shadow scaling with `tier`. Couriers slide horizontally out of a middle shelf tier, arc to low-ammo towers, and slide back in. Taking damage causes the tower to rumble and burst harvestable loose pages (no crimson flash).
- **Bookmark Tower**: Orbiting golden bookmarks slowly circle the central orb, spin faster and illuminate from the orb's 3D point light when targets enter range, and launch matching flat golden bookmark ribbons that stick into the struck side of enemy books.
- **Bookshelf Tower**: Packed 360-degree shelves; gravity-push attacks slide the actual shelf books outward while triggering outward-curving blackhole gravitational lensing (`ScreenRipple`).
- **Inkwell Siphon**: Quill pen dips and flicks cyan ink arcs at targets, tinting hit books cyan.
- **Reading Lamp**: Curved parabolic mirror with a connected bronze bracket arm and centered burner cup; flame is occluded behind the mirror at back angles and grows larger/brighter as single-target beam heat ramps up.
- **Glue Vat**: 3 resting paintbrushes float in the vat when idle; up to 3 persistent Paintbrush Drones deploy (**1 brush per unique book**), painting targets with continuous slow before returning to re-dip.
- **Story Relay**: Floating astrolabe pedestal with counter-rotating brass & violet rings centered cleanly around the orb above the platform.
