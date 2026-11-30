//! Tower of Babel — Pure Rust Simulation Core.

pub mod books;
pub mod couriers;
pub mod rng;
pub mod stories;
pub mod towers;
pub mod water;
pub mod waves;
pub mod world;

use books::{BookStepEvents, BookSwarm};
use couriers::{CourierStepEvents, CourierSystem};
use rng::Mulberry32;
use stories::{generate_story_fragment, StoryFragment};
use towers::TowerManager;
use water::WaterSystem;
use waves::WaveDirector;
use world::World;

pub struct GameSim {
    pub rng: Mulberry32,
    pub world: World,
    pub water: WaterSystem,
    pub swarm: BookSwarm,
    pub towers: TowerManager,
    pub couriers: CourierSystem,
    pub waves: WaveDirector,
    pub pages: u32,
    pub gold: u32,
    pub tomes_bound: u32,
    pub stories: Vec<StoryFragment>,
    pub next_story_uid: u32,
    pub game_over: bool,
    pub victory_reached: bool,
    pub frame_crater_pops: Vec<(f32, f32, f32)>,
    pub frame_killed: Vec<books::KilledBookEvent>,
    pub frame_press_ripples: Vec<towers::PressRippleEvent>,
    pub frame_tome_arrivals: Vec<[f32; 3]>,
    pub frame_heart_damage: u32,
    last_wind_wave: u32,
    book_events: BookStepEvents,
    courier_events: CourierStepEvents,
}

impl GameSim {
    pub fn new(seed: u32) -> Self {
        let mut rng = Mulberry32::new(seed);
        let mut world = World::new(seed, &mut rng);
        let water = WaterSystem::new(&world);
        let mut next_story_uid = 1;
        let stories = vec![
            generate_story_fragment(&mut next_story_uid, &mut rng, None),
            generate_story_fragment(&mut next_story_uid, &mut rng, None),
        ];
        for st in &stories {
            if let Some((slot_idx, _)) = world.great_book.reserve_story_slot(st.uid, &mut rng) {
                world.great_book.commit_story_on_shelf(Some(slot_idx));
            }
        }

        Self {
            rng,
            world,
            water,
            swarm: BookSwarm::new(),
            towers: TowerManager::new(),
            couriers: CourierSystem::new(),
            waves: WaveDirector::new(),
            pages: 20,
            gold: 260,
            tomes_bound: 0,
            stories,
            next_story_uid,
            game_over: false,
            victory_reached: false,
            frame_crater_pops: Vec::new(),
            frame_killed: Vec::new(),
            frame_press_ripples: Vec::new(),
            frame_tome_arrivals: Vec::new(),
            frame_heart_damage: 0,
            last_wind_wave: 0,
            book_events: BookStepEvents::new(),
            courier_events: CourierStepEvents::new(),
        }
    }

    pub fn clear_frame_events(&mut self) {
        self.frame_crater_pops.clear();
        self.frame_killed.clear();
        self.frame_press_ripples.clear();
        self.frame_tome_arrivals.clear();
        self.frame_heart_damage = 0;
    }

    pub fn step(&mut self, dt: f32) {
        if self.game_over {
            return;
        }
        self.world.wind_time += dt;
        self.world.great_book.shelf_pulse_timer =
            (self.world.great_book.shelf_pulse_timer - dt * 1.4).max(0.0);
        if self.world.great_book.rise_anim > 0.0 {
            self.world.great_book.rise_anim = (self.world.great_book.rise_anim - dt / 1.10).max(0.0);
        }
        if self.waves.wave != self.last_wind_wave {
            self.last_wind_wave = self.waves.wave;
            self.world.randomize_wind(&mut self.rng);
        }

        let mut pops = std::mem::take(&mut self.frame_crater_pops);
        pops.clear();
        self.world.update_craters(dt, &mut pops);
        for &(wx, wz, radius) in &pops {
            self.water.splash_outward(&self.world, wx, wz, radius);
            self.swarm.launch_from_crater(wx, wz, radius, &mut self.rng);
        }
        self.frame_crater_pops = pops;

        self.water.update(dt, &self.world);

        if let Some(cleared_wave) =
            self.waves
                .update(dt, &self.world, &mut self.swarm, &mut self.rng)
        {
            self.gold += 30 + cleared_wave * 7;
            if cleared_wave == 20 {
                self.victory_reached = true;
            }
        }

        let active_combat = self.waves.active || !self.swarm.books.is_empty();
        self.book_events.clear();
        self.swarm.update(
            dt,
            &mut self.world,
            &self.water,
            active_combat,
            &mut self.rng,
            &mut self.book_events,
        );

        self.courier_events.clear();
        self.couriers.update(dt, &mut self.world, &mut self.courier_events);
        for &tower_id in &self.courier_events.reloaded_towers {
            if let Some(t) = self.towers.towers.iter_mut().find(|t| t.id == tower_id && !t.sold) {
                t.ammo = t.stats.max_ammo as f32;
                t.reload_in_flight = false;
            }
        }
        for ev in self.courier_events.fused_stories.drain(..) {
            if let Some(replaced) =
                self.towers
                    .inscribe_story_by_id(&self.world, ev.tower_id, ev.slot_idx, ev.story)
            {
                if let Some((slot_idx, _)) = self.world.great_book.reserve_story_slot(replaced.uid, &mut self.rng) {
                    self.world.great_book.commit_story_on_shelf(Some(slot_idx));
                }
                self.stories.push(replaced);
            }
        }
        for arrival_pos in self.courier_events.delivered_tomes.drain(..) {
            if self.pages < self.world.great_book.max_pages {
                self.pages += 1;
            }
            self.frame_tome_arrivals.push(arrival_pos);
        }

        self.towers.update(
            dt,
            &mut self.world,
            &mut self.water,
            &mut self.swarm,
            &mut self.couriers,
            active_combat,
            &mut self.rng,
            &mut self.book_events,
        );

        if self.towers.bound_bookmarks_earned > 0 {
            self.gold += self.towers.bound_bookmarks_earned;
            self.towers.bound_bookmarks_earned = 0;
        }
        for rp in self.towers.press_ripples.drain(..) {
            self.frame_press_ripples.push(rp);
        }
        for pos in self.towers.bound_story_positions.drain(..) {
            self.tomes_bound += 1;
            if self.stories.len() < self.world.great_book.story_capacity() {
                let st = generate_story_fragment(&mut self.next_story_uid, &mut self.rng, None);
                self.couriers.send_bound_tome_delivery(
                    pos[0],
                    pos[1],
                    pos[2],
                    Some(&st),
                    &mut self.world,
                    &mut self.rng,
                );
                self.stories.push(st);
            } else {
                self.couriers.send_bound_tome_delivery(
                    pos[0],
                    pos[1],
                    pos[2],
                    None,
                    &mut self.world,
                    &mut self.rng,
                );
            }
        }

        if self.book_events.heart_damage > 0 {
            self.frame_heart_damage += self.book_events.heart_damage;
            self.pages = self.pages.saturating_sub(self.book_events.heart_damage);
            if self.pages == 0 {
                self.game_over = true;
            }
        }

        for k in self.book_events.killed.drain(..) {
            self.gold += k.reward;
            self.waves.total_killed += 1;
            // Bookbinder Presses are the sole way to earn new Stories during a run!
            self.frame_killed.push(k);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::books::BookTypeId;
    use crate::stories::{compile_tower_stories, is_story_compatible, StoryArchId};
    use crate::towers::{compute_tower_stats, tower_spec, TowerTypeId};
    use crate::waves::WaveDirector;

    #[test]
    fn ssot_wave_counts_match_intel() {
        let c5 = WaveDirector::get_wave_counts(5);
        assert!(c5.has_flying);
        assert!(c5.has_boss);
        assert_eq!(c5.bosses, 1);
        assert_eq!(c5.total, c5.base_count + 1);
    }

    #[test]
    fn ssot_tower_stats_and_story_compilation() {
        let mut rng = Mulberry32::new(42);
        let mut uid = 1;
        let s = generate_story_fragment(&mut uid, &mut rng, Some(BookTypeId::Crimson));
        let slots = [Some(s), None, None];
        let compiled = compile_tower_stories(&slots);
        assert!(compiled.dmg_mult > 0.0);

        let stats = compute_tower_stats(
            tower_spec(TowerTypeId::Catalog),
            2,
            world::biome_spec(world::BiomeId::Plains),
            &slots,
        );
        assert!(stats.range > 0.0);
        assert!(is_story_compatible(StoryArchId::LeadBookmark, TowerTypeId::Catalog));
        assert!(!is_story_compatible(StoryArchId::LeadBookmark, TowerTypeId::Lamp));
    }

    #[test]
    fn sim_runs_wave_and_physics_cleanly() {
        let mut sim = GameSim::new(1337);
        assert_eq!(sim.stories.len(), 2);
        assert!(!sim.world.portals.is_empty());

        // Place a Bookmark Tower on a buildable cell
        let build_cell = sim
            .world
            .cells
            .iter()
            .find(|(_, c)| c.cell_type == world::CellType::Grass && !c.occupied)
            .map(|(&pos, _)| pos)
            .expect("should have buildable grass cell");
        let placed = sim
            .towers
            .place_tower(&mut sim.world, TowerTypeId::Catalog, build_cell.0, build_cell.1, None);
        assert!(placed.is_some());

        let bonus = sim
            .waves
            .start_next_wave(false, sim.swarm.books.len(), &mut sim.rng);
        assert_eq!(bonus, Some(0));

        // Step 120 frames (~4 seconds of gameplay)
        for _ in 0..120 {
            sim.step(1.0 / 30.0);
        }
        assert!(sim.waves.active);
    }

    #[test]
    fn portal_placement_never_destroys_portals() {
        let mut sim = GameSim::new(42);
        let initial_portals = sim.world.portals.len();
        assert!(initial_portals >= 2);
        let slots = sim.world.get_frontier_slots();
        let slot = slots[0];
        let tpl = &world::CHUNK_TEMPLATES[1]; // bend_east
        let valids = sim.world.get_valid_rotations(&slot, tpl);
        assert!(!valids.is_empty());
        let mut rng = sim.rng;
        sim.world.place_template_chunk(slot.cx, slot.cz, tpl, valids[0], world::BiomeId::Plains, 0, &mut rng);
        assert!(sim.world.portals.len() >= initial_portals);
    }

    #[test]
    fn story_capacity_scales_with_great_book_tier() {
        let mut sim = GameSim::new(77);
        assert_eq!(sim.world.great_book.story_capacity(), 16);
        assert_eq!(sim.world.great_book.shelf_books.iter().filter(|s| s.is_story_slot).count(), 16);
        assert_eq!(sim.world.great_book.shelf_books.iter().filter(|s| s.is_story_slot && s.story_arrived).count(), 2);
        let gy = sim.world.get_height_at(sim.world.heart_x, sim.world.heart_z);
        sim.world.great_book.upgrade(sim.world.heart_x, sim.world.heart_z, gy);
        assert_eq!(sim.world.great_book.story_capacity(), 32);
        assert_eq!(sim.world.great_book.shelf_books.iter().filter(|s| s.is_story_slot).count(), 32);
    }

    #[test]
    fn loose_pages_empower_books_and_needles_bind_stories() {
        let mut sim = GameSim::new(99);
        // Spawn a book and kill it to scatter loose pages
        let (px, pz) = (sim.world.portals[0].spawn_x, sim.world.portals[0].spawn_z);
        let id = sim.swarm.spawn(BookTypeId::Cobalt, px, pz, 1.0, &sim.world, &mut sim.rng).unwrap();
        let idx = sim.swarm.find_index_by_id(id).unwrap();
        let mut ev = BookStepEvents::new();
        sim.swarm.apply_damage(idx, 999.0, 0.0, 0.0, 0.0, &mut sim.rng, &mut ev, &sim.world);
        assert_eq!(sim.swarm.loose_pages.len(), 12);

        // Land the pages onto the road and spawn a passing Crimson book over the first loose page
        for p in &mut sim.swarm.loose_pages {
            p.age = 1.0;
            p.grounded = true;
            p.x = px;
            p.z = pz;
        }
        let lp = sim.swarm.loose_pages[0];
        let b2_id = sim.swarm.spawn(BookTypeId::Crimson, lp.x, lp.z, 1.0, &sim.world, &mut sim.rng).unwrap();
        let b2_idx = sim.swarm.find_index_by_id(b2_id).unwrap();
        let orig_mass = sim.swarm.books[b2_idx].mass;
        let orig_hp = sim.swarm.books[b2_idx].max_hp;
        sim.swarm.books[b2_idx].x = lp.x;
        sim.swarm.books[b2_idx].z = lp.z;
        // Step 0.5s so the visible page-absorption flight finishes sliding into the book!
        for _ in 0..30 {
            sim.step(1.0 / 60.0);
        }
        let b2 = sim.swarm.books.iter().find(|b| b.id == b2_id).unwrap();
        assert!(b2.absorbed_pages >= 1);
        assert!(b2.mass > orig_mass);
        assert!(b2.max_hp > orig_hp);
        assert!(b2.thickness_mult > 1.0);
    }
}
