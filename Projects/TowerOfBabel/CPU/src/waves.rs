//! Escalating Wave Director — Single Source of Truth for wave counts, boss cadence, & early bonus.

use std::collections::VecDeque;

use crate::books::{BookSwarm, BookTypeId};
use crate::rng::Mulberry32;
use crate::world::World;

#[derive(Debug, Clone, Copy)]
pub struct SpawnEntry {
    pub book_type: BookTypeId,
    pub delay: f32,
    pub hp_mult: f32,
}

#[derive(Debug, Clone, Copy)]
pub struct WaveCounts {
    pub base_count: usize,
    pub has_flying: bool,
    pub has_boss: bool,
    pub bosses: usize,
    pub total: usize,
}

#[derive(Debug, Clone, Copy)]
pub struct WaveIntel {
    pub wave: u32,
    pub total: usize,
    pub has_flying: bool,
    pub has_boss: bool,
    pub bosses: usize,
    pub swarm_est: usize,
    pub armored_est: usize,
    pub flying_est: usize,
}

pub struct WaveDirector {
    pub wave: u32,
    pub active: bool,
    pub waiting_for_tile: bool,
    pub spawn_queue: VecDeque<SpawnEntry>,
    pub spawn_timer: f32,
    pub prep_timer: f32,
    pub max_prep_time: f32,
    pub total_killed: u32,
}

impl Default for WaveDirector {
    fn default() -> Self {
        Self::new()
    }
}

impl WaveDirector {
    pub fn new() -> Self {
        Self {
            wave: 0,
            active: false,
            waiting_for_tile: false,
            spawn_queue: VecDeque::new(),
            spawn_timer: 0.0,
            prep_timer: 0.0,
            max_prep_time: 14.0,
            total_killed: 0,
        }
    }

    pub fn get_wave_counts(wave_num: u32) -> WaveCounts {
        let base_count = (10.0 + wave_num as f32 * 4.2).round() as usize;
        let has_flying = wave_num >= 5;
        let has_boss = wave_num > 0 && wave_num % 5 == 0;
        let bosses = if has_boss { (wave_num / 5).max(1) as usize } else { 0 };
        WaveCounts {
            base_count,
            has_flying,
            has_boss,
            bosses,
            total: base_count + bosses,
        }
    }

    pub fn enqueue_wave(&mut self, wave_num: u32, rng: &mut Mulberry32) {
        let counts = Self::get_wave_counts(wave_num);
        let w = wave_num as f32;
        let hp_mult = 1.0 + (w - 1.0) * 0.17 + (w - 10.0).max(0.0) * 0.08;
        let interval = (0.52 - w * 0.015).max(0.14);

        for _ in 0..counts.base_count {
            let r = rng.next_f32();
            let book_type = if wave_num >= 2 && r < 0.24 {
                BookTypeId::Cobalt
            } else if wave_num >= 3 && r < 0.44 {
                BookTypeId::Emerald
            } else if wave_num >= 4 && r < 0.60 {
                BookTypeId::Amber
            } else if wave_num >= 5 && r < 0.74 {
                BookTypeId::Violet
            } else {
                BookTypeId::Crimson
            };
            self.spawn_queue.push_back(SpawnEntry {
                book_type,
                delay: interval,
                hp_mult,
            });
        }

        for _ in 0..counts.bosses {
            self.spawn_queue.push_back(SpawnEntry {
                book_type: BookTypeId::Obsidian,
                delay: 1.6,
                hp_mult: hp_mult * 1.1,
            });
        }
    }

    pub fn can_send_early(&self) -> bool {
        if self.waiting_for_tile {
            return false;
        }
        if !self.active {
            return true;
        }
        self.spawn_queue.is_empty()
    }

    pub fn get_early_bonus(&self, active_book_count: usize) -> u32 {
        if self.wave == 0 {
            return 0;
        }
        if self.active && self.spawn_queue.is_empty() {
            return (18.0 + active_book_count as f32 * 1.8).round().max(15.0) as u32;
        }
        if !self.active && self.prep_timer > 0.0 {
            return (10.0 + self.prep_timer * 2.5).round() as u32;
        }
        0
    }

    pub fn start_next_wave(&mut self, is_early: bool, active_books: usize, rng: &mut Mulberry32) -> Option<u32> {
        if self.waiting_for_tile {
            return None;
        }
        let bonus = if is_early {
            self.get_early_bonus(active_books)
        } else {
            0
        };
        self.wave += 1;
        self.active = true;
        self.prep_timer = 0.0;
        self.enqueue_wave(self.wave, rng);
        self.spawn_timer = 0.15;
        Some(bonus)
    }

    pub fn update(
        &mut self,
        dt: f32,
        world: &World,
        swarm: &mut BookSwarm,
        rng: &mut Mulberry32,
    ) -> Option<u32> {
        if self.waiting_for_tile {
            return None;
        }

        if !self.active {
            if self.wave > 0 && self.prep_timer > 0.0 {
                self.prep_timer -= dt;
                if self.prep_timer <= 0.0 {
                    let count = swarm.books.len();
                    self.start_next_wave(false, count, rng);
                }
            }
            return None;
        }

        if !self.spawn_queue.is_empty() {
            self.spawn_timer -= dt;
            while self.spawn_timer <= 0.0 {
                let Some(entry) = self.spawn_queue.pop_front() else {
                    break;
                };
                if !world.portals.is_empty() {
                    let p_idx = rng.range_usize(world.portals.len());
                    let portal = world.portals[p_idx];
                    swarm.queue_portal_spawn(entry.book_type, portal, entry.hp_mult, rng);
                }
                self.spawn_timer += entry.delay;
            }
        } else if swarm.books.is_empty() && swarm.stars.is_empty() {
            self.active = false;
            self.waiting_for_tile = true;
            return Some(self.wave);
        }
        None
    }

    pub fn resume_after_tile_snap(&mut self) {
        self.waiting_for_tile = false;
        self.prep_timer = self.max_prep_time;
    }

    pub fn get_next_wave_intel(&self) -> WaveIntel {
        let next_w = self.wave + 1;
        let counts = Self::get_wave_counts(next_w);
        let armored_frac = if next_w >= 2 { 0.24 } else { 0.0 };
        let flying_frac = if next_w >= 5 { 0.14 } else { 0.0 };
        let armored_est = (counts.base_count as f32 * armored_frac).round() as usize;
        let flying_est = (counts.base_count as f32 * flying_frac).round() as usize;
        let swarm_est = counts.base_count.saturating_sub(armored_est + flying_est);
        WaveIntel {
            wave: next_w,
            total: counts.total,
            has_flying: counts.has_flying,
            has_boss: counts.has_boss,
            bosses: counts.bosses,
            swarm_est,
            armored_est,
            flying_est,
        }
    }

    pub fn get_remaining_count(&self, active_books: usize) -> usize {
        self.spawn_queue.len() + active_books
    }
}
