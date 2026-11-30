//! Shelf-popping reload couriers, relay portal warps, & Story drop/fusion flights.

use crate::rng::Mulberry32;
use crate::stories::StoryFragment;
use crate::towers::Tower;
use crate::world::World;

pub const MAX_COURIERS: usize = 96;

#[derive(Debug, Clone, Copy)]
pub enum CourierKind {
    Reload {
        tower_id: u32,
        shelf_slot: Option<usize>,
        returning: bool,
    },
    StoryDrop {
        shelf_slot: Option<usize>,
        hover_timer: f32,
        from_press: bool,
    },
    StoryFuse {
        tower_id: u32,
        slot_idx: usize,
        story: StoryFragment,
    },
    SkyBook {
        shelf_slot: usize,
        delay: f32,
    },
}

pub struct Courier {
    pub kind: CourierKind,
    pub color_hex: u32,
    pub sx: f32,
    pub sy: f32,
    pub sz: f32,
    pub tx: f32,
    pub ty: f32,
    pub tz: f32,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub prev_x: f32,
    pub prev_y: f32,
    pub prev_z: f32,
    pub t: f32,
    pub duration: f32,
}

pub struct CourierFusedEvent {
    pub tower_id: u32,
    pub slot_idx: usize,
    pub story: StoryFragment,
}

pub struct CourierStepEvents {
    pub reloaded_towers: Vec<u32>,
    pub fused_stories: Vec<CourierFusedEvent>,
    pub delivered_tomes: Vec<[f32; 3]>,
}

impl CourierStepEvents {
    pub fn new() -> Self {
        Self {
            reloaded_towers: Vec::new(),
            fused_stories: Vec::new(),
            delivered_tomes: Vec::new(),
        }
    }

    pub fn clear(&mut self) {
        self.reloaded_towers.clear();
        self.fused_stories.clear();
        self.delivered_tomes.clear();
    }
}

pub struct CourierSystem {
    pub couriers: Vec<Courier>,
}

impl Default for CourierSystem {
    fn default() -> Self {
        Self::new()
    }
}

impl CourierSystem {
    pub fn new() -> Self {
        Self {
            couriers: Vec::with_capacity(MAX_COURIERS),
        }
    }

    pub fn request_reload(
        &mut self,
        tower: &mut Tower,
        relays: &[&Tower],
        world: &mut World,
        rng: &mut Mulberry32,
    ) -> bool {
        if tower.reload_in_flight {
            return false;
        }
        if self.couriers.len() >= MAX_COURIERS.min(world.great_book.max_couriers) {
            return false;
        }

        let borrowed = world.great_book.borrow_shelf_book(rng);
        let (shelf_slot, ox, oy, oz, color_hex) = match borrowed {
            Some((idx, sb)) => (Some(idx), sb.world_x, sb.world_y, sb.world_z, sb.default_color),
            None => (
                None,
                world.heart_x,
                world.great_book.summit_y,
                world.heart_z,
                0xffd778,
            ),
        };

        let mut start_x = ox;
        let mut start_y = oy;
        let mut start_z = oz;
        let mut best_dist = (tower.wx - ox).hypot(tower.wz - oz);

        for r in relays {
            let d = (tower.wx - r.wx).hypot(tower.wz - r.wz);
            if d + 2.5 < best_dist {
                best_dist = d;
                start_x = r.wx;
                start_y = r.wy + 2.1;
                start_z = r.wz;
            }
        }

        let base_speed = 10.2 * world.great_book.courier_speed_mult;
        let duration = (best_dist / base_speed).max(0.30);

        tower.reload_in_flight = true;
        self.couriers.push(Courier {
            kind: CourierKind::Reload {
                tower_id: tower.id,
                shelf_slot,
                returning: false,
            },
            color_hex,
            sx: start_x,
            sy: start_y,
            sz: start_z,
            tx: tower.wx,
            ty: tower.wy + 2.0,
            tz: tower.wz,
            x: start_x,
            y: start_y,
            z: start_z,
            prev_x: start_x,
            prev_y: start_y,
            prev_z: start_z,
            t: 0.0,
            duration,
        });
        true
    }

    pub fn send_story_drop(
        &mut self,
        from_x: f32,
        from_y: f32,
        from_z: f32,
        story: &StoryFragment,
        world: &mut World,
        rng: &mut Mulberry32,
    ) {
        self.send_story_drop_with_hover(from_x, from_y, from_z, story, 0.0, false, world, rng);
    }

    pub fn send_bound_tome_delivery(
        &mut self,
        from_x: f32,
        from_y: f32,
        from_z: f32,
        story: Option<&StoryFragment>,
        world: &mut World,
        rng: &mut Mulberry32,
    ) {
        if let Some(st) = story {
            self.send_story_drop_with_hover(from_x, from_y, from_z, st, 0.65, true, world, rng);
            return;
        }
        if self.couriers.len() >= MAX_COURIERS {
            return;
        }
        let tx = world.heart_x;
        let ty = world.great_book.summit_y;
        let tz = world.heart_z;
        let dist = (tx - from_x).hypot(tz - from_z);
        let duration = (dist / 8.5).clamp(0.85, 2.2);
        self.couriers.push(Courier {
            kind: CourierKind::StoryDrop {
                shelf_slot: None,
                hover_timer: 0.65,
                from_press: true,
            },
            color_hex: 0xf2cf83,
            sx: from_x,
            sy: from_y + 0.6,
            sz: from_z,
            tx,
            ty,
            tz,
            x: from_x,
            y: from_y + 0.6,
            z: from_z,
            prev_x: from_x,
            prev_y: from_y + 0.6,
            prev_z: from_z,
            t: 0.0,
            duration,
        });
    }

    pub fn send_story_drop_with_hover(
        &mut self,
        from_x: f32,
        from_y: f32,
        from_z: f32,
        story: &StoryFragment,
        hover_seconds: f32,
        from_press: bool,
        world: &mut World,
        rng: &mut Mulberry32,
    ) {
        if self.couriers.len() >= MAX_COURIERS {
            return;
        }
        let reserved = world.great_book.reserve_story_slot(story.uid, rng);
        let (shelf_slot, tx, ty, tz) = match reserved {
            Some((idx, sb)) => (Some(idx), sb.world_x, sb.world_y, sb.world_z),
            None => (None, world.heart_x, world.great_book.summit_y, world.heart_z),
        };
        let dist = (tx - from_x).hypot(tz - from_z);
        let speed = if hover_seconds > 0.0 { 8.5 } else { 12.5 };
        let duration = (dist / speed).clamp(0.85, 2.4);

        self.couriers.push(Courier {
            kind: CourierKind::StoryDrop {
                shelf_slot,
                hover_timer: hover_seconds,
                from_press,
            },
            color_hex: story.color_hex,
            sx: from_x,
            sy: from_y + 0.6,
            sz: from_z,
            tx,
            ty,
            tz,
            x: from_x,
            y: from_y + 0.6,
            z: from_z,
            prev_x: from_x,
            prev_y: from_y + 0.6,
            prev_z: from_z,
            t: 0.0,
            duration,
        });
    }

    pub fn send_story_fusion(
        &mut self,
        story: StoryFragment,
        tower_id: u32,
        tx: f32,
        ty: f32,
        tz: f32,
        slot_idx: usize,
        world: &mut World,
    ) -> bool {
        let origin = world.great_book.take_story_from_shelf(story.uid);
        let (sx, sy, sz) = match origin {
            Some(sb) => (sb.world_x, sb.world_y, sb.world_z),
            None => (world.heart_x, world.great_book.summit_y, world.heart_z),
        };
        if self.couriers.len() >= MAX_COURIERS {
            return false;
        }
        let dist = (tx - sx).hypot(tz - sz);
        let duration = (dist / 18.0).clamp(0.38, 1.25);

        self.couriers.push(Courier {
            kind: CourierKind::StoryFuse {
                tower_id,
                slot_idx,
                story,
            },
            color_hex: story.color_hex,
            sx,
            sy,
            sz,
            tx,
            ty: ty + 2.0,
            tz,
            x: sx,
            y: sy,
            z: sz,
            prev_x: sx,
            prev_y: sy,
            prev_z: sz,
            t: 0.0,
            duration,
        });
        true
    }

    pub fn spawn_sky_books_for_upgrade(&mut self, world: &mut World, rng: &mut Mulberry32) {
        let total = world.great_book.shelf_books.len();
        let start = total.saturating_sub(96);
        let mut candidates: Vec<usize> = (start..total)
            .filter(|&idx| {
                let sb = world.great_book.shelf_books[idx];
                !sb.is_story_slot && !sb.borrowed
            })
            .collect();
        // Pick up to 16 books spread around the new floor to dive in from the skies!
        let mut spawned = 0usize;
        while spawned < 16 && !candidates.is_empty() && self.couriers.len() < MAX_COURIERS {
            let pick = rng.range_usize(candidates.len());
            let slot_idx = candidates.swap_remove(pick);
            let sb = &mut world.great_book.shelf_books[slot_idx];
            sb.borrowed = true;
            let (tx, ty, tz, col) = (sb.world_x, sb.world_y, sb.world_z, sb.default_color);
            let ang = (tx - world.heart_x).atan2(tz - world.heart_z) + (rng.next_f32() - 0.5) * 1.1;
            let rad = 7.5 + rng.next_f32() * 7.5;
            let sx = world.heart_x + ang.sin() * rad;
            let sz = world.heart_z + ang.cos() * rad;
            let sy = ty + 15.0 + rng.next_f32() * 8.0;
            let delay = spawned as f32 * 0.045 + rng.next_f32() * 0.08;
            let duration = 0.80 + rng.next_f32() * 0.42;
            self.couriers.push(Courier {
                kind: CourierKind::SkyBook {
                    shelf_slot: slot_idx,
                    delay,
                },
                color_hex: col,
                sx,
                sy,
                sz,
                tx,
                ty,
                tz,
                x: sx,
                y: sy,
                z: sz,
                prev_x: sx,
                prev_y: sy,
                prev_z: sz,
                t: 0.0,
                duration,
            });
            spawned += 1;
        }
    }

    pub fn update(&mut self, dt: f32, world: &mut World, events: &mut CourierStepEvents) {
        let mut i = self.couriers.len();
        while i > 0 {
            i -= 1;
            let c = &mut self.couriers[i];
            if let CourierKind::StoryDrop { ref mut hover_timer, .. } = c.kind {
                if *hover_timer > 0.0 {
                    *hover_timer = (*hover_timer - dt).max(0.0);
                    // Rise gently and hover gleaming above the Bookbinder Press before taking flight!
                    c.y += dt * 1.15;
                    c.sy = c.y;
                    continue;
                }
            } else if let CourierKind::SkyBook { ref mut delay, .. } = c.kind {
                if *delay > 0.0 {
                    *delay = (*delay - dt).max(0.0);
                    continue;
                }
            }
            c.prev_x = c.x;
            c.prev_y = c.y;
            c.prev_z = c.z;
            c.t += dt / c.duration;
            let u = c.t.min(1.0);
            let smooth_u = u * u * (3.0 - 2.0 * u);
            let arc_h = match c.kind {
                CourierKind::StoryDrop { from_press: true, .. } => 4.6 + (c.duration * 1.5).min(4.2),
                CourierKind::StoryDrop { .. } => 3.2 + (c.duration * 1.4).min(3.8),
                CourierKind::SkyBook { .. } => 2.4,
                _ => 1.8 + (c.duration * 1.1).min(3.2),
            };
            let arc = (u * std::f32::consts::PI).sin() * arc_h;
            let mut nx = c.sx + (c.tx - c.sx) * smooth_u;
            let ny = c.sy + (c.ty - c.sy) * smooth_u + arc;
            let mut nz = c.sz + (c.tz - c.sz) * smooth_u;

            // Cylindrical collision avoidance around The Great Book tower so books pop radially out
            // from their shelf and bank smoothly around the tower like birds around a lighthouse!
            let hx = world.heart_x;
            let hz = world.heart_z;
            let clear_r = 3.18_f32;
            let s_rad = (c.sx - hx).hypot(c.sz - hz);
            let t_rad = (c.tx - hx).hypot(c.tz - hz);
            if s_rad < clear_r && s_rad > 0.1 {
                // Pop radially outward from shelf on launch
                let pop = ((u / 0.35).min(1.0) * std::f32::consts::PI).sin() * 1.45;
                nx += ((c.sx - hx) / s_rad) * pop;
                nz += ((c.sz - hz) / s_rad) * pop;
            }
            if t_rad < clear_r && t_rad > 0.1 {
                // Approach shelf radially from outside on landing
                let pop = (((1.0 - u) / 0.35).min(1.0) * std::f32::consts::PI).sin() * 1.45;
                nx += ((c.tx - hx) / t_rad) * pop;
                nz += ((c.tz - hz) / t_rad) * pop;
            }
            if ny < world.great_book.summit_y - 0.35 {
                let rx = nx - hx;
                let rz = nz - hz;
                let dist = rx.hypot(rz);
                let edge_blend = ((u / 0.08).min(1.0)) * (((1.0 - u) / 0.08).min(1.0));
                let target_r = if s_rad < clear_r || t_rad < clear_r {
                    2.35 + (clear_r - 2.35) * edge_blend
                } else {
                    clear_r
                };
                if dist < target_r {
                    let (ux, uz) = if dist > 0.05 {
                        (rx / dist, rz / dist)
                    } else {
                        // Pick perpendicular to flight chord so it smoothly banks around one side
                        let fdx = c.tx - c.sx;
                        let fdz = c.tz - c.sz;
                        let fl = fdx.hypot(fdz).max(0.01);
                        (-fdz / fl, fdx / fl)
                    };
                    nx = hx + ux * target_r;
                    nz = hz + uz * target_r;
                }
            }
            c.x = nx;
            c.y = ny;
            c.z = nz;

            if c.t >= 1.0 {
                match c.kind {
                    CourierKind::StoryDrop { shelf_slot, from_press, .. } => {
                        world.great_book.commit_story_on_shelf(shelf_slot);
                        if from_press {
                            events.delivered_tomes.push([c.tx, c.ty, c.tz]);
                        }
                        self.couriers.swap_remove(i);
                    }
                    CourierKind::SkyBook { shelf_slot, .. } => {
                        world.great_book.return_shelf_book(Some(shelf_slot));
                        self.couriers.swap_remove(i);
                    }
                    CourierKind::StoryFuse {
                        tower_id,
                        slot_idx,
                        story,
                    } => {
                        events.fused_stories.push(CourierFusedEvent {
                            tower_id,
                            slot_idx,
                            story,
                        });
                        self.couriers.swap_remove(i);
                    }
                    CourierKind::Reload {
                        tower_id,
                        shelf_slot,
                        returning: false,
                    } => {
                        events.reloaded_towers.push(tower_id);
                        c.kind = CourierKind::Reload {
                            tower_id,
                            shelf_slot,
                            returning: true,
                        };
                        c.t = 0.0;
                        std::mem::swap(&mut c.sx, &mut c.tx);
                        std::mem::swap(&mut c.sy, &mut c.ty);
                        std::mem::swap(&mut c.sz, &mut c.tz);
                        c.duration = (c.duration * 0.8).max(0.28);
                    }
                    CourierKind::Reload {
                        shelf_slot,
                        returning: true,
                        ..
                    } => {
                        world.great_book.return_shelf_book(shelf_slot);
                        self.couriers.swap_remove(i);
                    }
                }
            }
        }
    }
}
