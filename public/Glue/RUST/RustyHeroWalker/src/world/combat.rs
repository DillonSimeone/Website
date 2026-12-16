//! Movement, attacks, damage and class abilities.

use crate::enemies::Trait;
use crate::hero::AbilityEffect;
use crate::palette::Palette;
use crate::res::ResourceKind;
use crate::stats::{CombatView, DamageKind, StatKey, StatusKind, resolve_hit};
use crate::world::{BASE_SPEED, Enemy, World};

impl World {
    // ------------------------------------------------------------------ movement

    fn next_hero_node(&self) -> Option<u32> {
        if let Some(target) = self
            .map
            .fork_switch
            .get(&self.hero.node)
            .copied()
            .filter(|t| self.map.neighbors(self.hero.node).contains(t) && *t != self.hero_prev)
        {
            Some(target)
        } else {
            self.map.next_clockwise(self.hero.node)
        }
    }

    pub fn move_hero(&mut self, dt: f32) {
        if self.in_battle() {
            return;
        }
        if self.hero.statuses.has(StatusKind::Root) || self.hero.statuses.has(StatusKind::Stun) {
            return;
        }
        let speed = BASE_SPEED * (self.hero.stats().get(StatKey::Speed) as f32 / 100.0);

        if self.hero.next.is_none() {
            let Some(desired) = self.next_hero_node() else {
                return;
            };
            if desired == self.hero.node {
                return;
            }
            self.hero.next = Some(desired);
            self.hero.t = 0.0;
        }
        let next = self.hero.next.unwrap();
        self.hero.t += speed * dt;
        if self.hero.t >= 1.0 {
            let overflow = (self.hero.t - 1.0).clamp(0.0, 0.99);
            self.hero_prev = self.hero.node;
            self.hero.node = next;
            self.on_enter_node();
            if self.in_battle()
                || self.hero.statuses.has(StatusKind::Root)
                || self.hero.statuses.has(StatusKind::Stun)
            {
                self.hero.next = None;
                self.hero.t = 0.0;
            } else {
                self.hero.next = self.next_hero_node();
                self.hero.t = if self.hero.next.is_some() { overflow } else { 0.0 };
            }
        }
    }

    /// Terrain and hazard reactions when the hero steps somewhere.
    fn on_enter_node(&mut self) {
        let n = self.hero.node;
        let card = self.map.nodes[n as usize].kind();
        let env = self.map.nodes[n as usize].env;
        let def = card.map(|k| k.def());
        if let Some(d) = def {
            // Resting spots mend you on arrival.
            if d.special == crate::cards::Special::Rest {
                let heal = (self.hero.stats().get(StatKey::LifeMax) as f32 * 0.10).round() as i32;
                if heal > 0 {
                    self.heal_hero(heal);
                }
            }
        }
        for h in self.hazards.clone() {
            if h.node == n {
                match h.kind {
                    crate::hero::HazardKind::Trap => {
                        self.damage_hero((self.hero_power() * h.power) as i32, DamageKind::Physical);
                        self.hero.statuses.apply(StatusKind::Root, 1, 1.5);
                    }
                    _ => {}
                }
            }
        }
        if env.fire > 0.4 {
            self.damage_hero(3 + self.day as i32, DamageKind::Fire);
        }
    }

    pub fn move_enemies(&mut self, _dt: f32) {
        // Wild enemies hold their encounter tiles; summoned allies stay leashed to the hero's
        // battle tile so they never sprint off across the map solo-clearing encounters.
        for e in self.enemies.iter_mut() {
            if e.alive && e.ally {
                e.node = self.hero.node;
                e.next = None;
                e.t = 0.0;
            }
        }
    }

    /// Angle of a node around the campfire, in thousandths of a turn. Used to keep the
    /// hero circulating in a consistent direction instead of oscillating between two
    /// neighbours of equal distance.
    fn ring_key(&self, id: u32) -> i32 {
        let n = &self.map.nodes[id as usize];
        let dx = (n.x - self.map.canvas_w / 2) as f32;
        let dy = (n.y - self.map.canvas_h / 2) as f32;
        (dy.atan2(dx) * 1000.0).round() as i32
    }

    // ------------------------------------------------------------------ combat

    pub fn hero_atk_interval(&self) -> f32 {
        let haste = self.hero.stats().get(StatKey::Haste).max(-50) as f32;
        (1.45 / (1.0 + haste / 100.0)).clamp(0.45, 2.4)
    }

    pub fn enemy_atk_interval(&self, e: &Enemy) -> f32 {
        let rate = e.kind.def().rate.max(0.25);
        let haste = e.stats().get(StatKey::Haste).max(-50) as f32;
        ((1.35 / rate) / (1.0 + haste / 100.0)).clamp(0.50, 3.2)
    }

    fn gambit_matches(&self, cond: crate::hero::GambitCond) -> bool {
        use crate::hero::GambitCond;
        let hp_frac = self.hero.life_frac();
        let st = self.hero.stats();
        let mana_max = st.get(StatKey::ManaMax);
        let mana_frac = if mana_max > 0 {
            st.get(StatKey::Mana) as f32 / mana_max as f32
        } else {
            1.0
        };
        let foes: Vec<&Enemy> = self
            .enemies
            .iter()
            .filter(|e| e.alive && !e.ally && e.node == self.hero.node)
            .collect();
        if foes.is_empty() {
            return false;
        }
        match cond {
            GambitCond::Always => true,
            GambitCond::HpBelow70 => hp_frac < 0.70,
            GambitCond::HpBelow45 => hp_frac < 0.45,
            GambitCond::EnemiesAtLeast2 => foes.len() >= 2,
            GambitCond::VsEliteOrBoss => foes.iter().any(|e| e.elite || e.champion),
            GambitCond::EnemyHpBelow40 => foes.iter().any(|e| e.life_frac() < 0.40),
            GambitCond::ManaAbove50 => mana_frac >= 0.50,
            GambitCond::Disabled => false,
        }
    }

    /// Auto-evaluate FFXII-style Gambit rules for potions and class abilities during battle.
    fn eval_gambits(&mut self) {
        if !self.in_battle() {
            return;
        }
        if self.hero.potions > 0 && self.gambit_matches(self.hero.potion_gambit) {
            if self.use_potion() {
                self.battle.push_hit("POTION", Palette::LightGreen, true);
                self.battle.push_feed("Auto: Drink Potion!", Palette::LightGreen);
                return;
            }
        }
        let n = self.hero.abilities.len();
        for idx in 0..n {
            let (cd, cost, gambit, name) = {
                let ab = &self.hero.abilities[idx];
                (ab.cd, ab.def.cost, ab.gambit, ab.def.name)
            };
            if cd > 0.0 || gambit == crate::hero::GambitCond::Disabled {
                continue;
            }
            if cost > 0 && self.hero.stats().get(StatKey::Mana) < cost {
                continue;
            }
            if self.gambit_matches(gambit) {
                if self.use_ability(idx) {
                    self.battle.last_gambit_trigger = Some((idx, 0.75));
                    self.battle.push_hit(name, Palette::Yellow, false);
                    self.battle.push_feed(format!("Auto: {}!", name), Palette::Yellow);
                    break;
                }
            }
        }
    }

    pub fn combat_tick(&mut self, dt: f32) {
        self.status_tick(dt);
        self.hero.atk_cd = (self.hero.atk_cd - dt).max(0.0);

        let engaged = self.in_battle();
        if engaged && !self.battle.active {
            self.battle.clear_run();
            self.battle.active = true;
            self.battle.node = self.hero.node;
            // Wind up both sides so the Battle Overlay opens cleanly before the first blow lands.
            self.hero.atk_cd = self.hero_atk_interval() * 0.72;
            for e in self.enemies.iter_mut() {
                if e.alive && !e.ally && e.node == self.hero.node {
                    e.atk_cd = 1.15;
                }
            }
        }
        if engaged {
            self.eval_gambits();
        }

        // Enemies attack the hero (or frontline summoned minions if present).
        let mut i = 0;
        while i < self.enemies.len() {
            if !self.enemies[i].alive || self.enemies[i].ally {
                i += 1;
                continue;
            }
            let e = &self.enemies[i];
            let d = self.node_dist(e.node, self.hero.node);
            let range = e.kind.def().reach() as i32;
            if d == 0 || (range >= 2 && d <= range) {
                let stats = e.stats();
                let statuses = e.statuses.clone();
                let interval = self.enemy_atk_interval(e);
                let power = e.kind.def().power;
                let mut cd = e.atk_cd - dt;
                if cd <= 0.0 {
                    cd = interval;
                    // Frontline skeletons intercept 70% of incoming enemy blows!
                    let ally_idx = self
                        .enemies
                        .iter()
                        .position(|a| a.alive && a.ally && a.node == self.hero.node);
                    let hit_ally = ally_idx.is_some() && self.rng_combat.prob(0.70);
                    let atk = CombatView::new(&stats, &statuses, 0);
                    if let (true, Some(ai)) = (hit_ally, ally_idx) {
                        let astats = self.enemies[ai].stats();
                        let astatuses = self.enemies[ai].statuses.clone();
                        let def = CombatView::new(&astats, &astatuses, self.enemies[ai].shield);
                        let hit = resolve_hit(
                            &mut self.rng_combat,
                            &atk,
                            &def,
                            power,
                            DamageKind::Physical,
                            true,
                        );
                        if !hit.dodged && !hit.blocked && hit.dmg > 0 {
                            let cur = self.enemies[ai].scaled.get(StatKey::Life);
                            self.enemies[ai].scaled.set(StatKey::Life, (cur - hit.dmg).max(0));
                            if cur - hit.dmg <= 0 {
                                self.enemies[ai].alive = false;
                            }
                            self.battle.push_hit(format!("SKEL -{}", hit.dmg), Palette::Purple, true);
                            self.battle.push_feed(
                                format!("Skeleton intercepts {} dmg", hit.dmg),
                                Palette::Purple,
                            );
                        }
                    } else {
                        let hstats = self.hero.stats();
                        let hstatuses = self.hero.statuses.clone();
                        let def = CombatView::new(&hstats, &hstatuses, self.hero.shield);
                        let hit = resolve_hit(
                            &mut self.rng_combat,
                            &atk,
                            &def,
                            power,
                            DamageKind::Physical,
                            true,
                        );
                        self.apply_hero_hit(&hit);
                        if hit.crit {
                            self.battle.shake = self.battle.shake.max(0.85);
                            self.log(format!("{} lands a critical!", self.enemies[i].name), Palette::Orange);
                        }
                        if hit.dodged {
                            self.battle.push_hit("DODGE", Palette::Cyan, true);
                            self.battle.push_feed(format!("Dodged {}!", self.enemies[i].name), Palette::Cyan);
                        } else if hit.blocked {
                            self.battle.push_hit("BLOCK", Palette::Cyan, true);
                            self.battle.push_feed(format!("Blocked {}!", self.enemies[i].name), Palette::Cyan);
                        } else if hit.dmg > 0 {
                            let label = if hit.crit { format!("-{}!", hit.dmg) } else { format!("-{}", hit.dmg) };
                            self.battle.push_hit(label, if hit.crit { Palette::Orange } else { Palette::Red }, true);
                            self.battle.push_feed(
                                format!(
                                    "{} {} for {}{}",
                                    self.enemies[i].name,
                                    if hit.crit { "CRITS" } else { "hits" },
                                    hit.dmg,
                                    if hit.crit { "!" } else { "" }
                                ),
                                if hit.crit { Palette::Orange } else { Palette::Red },
                            );
                            let hmax = hstats.get(StatKey::LifeMax).max(1) as f32;
                            if (hit.dmg as f32 / hmax) >= 0.18 {
                                self.battle.shake = self.battle.shake.max(0.65);
                            }
                            // Apply enemy OnHit status traits (Poison, Burn, Chill, Weak, Marked).
                            let enemy_traits = self.enemies[i].kind.def().traits;
                            for tr in enemy_traits {
                                if let Trait::OnHit(st_kind, stacks, dur) = *tr {
                                    self.hero.statuses.apply(st_kind, stacks, dur);
                                    self.battle.push_hit(st_kind.name(), Palette::Purple, true);
                                }
                            }
                            // Record exact Death Recap if this blow kills the hero.
                            if self.hero.stats().get(StatKey::Life) <= 0 {
                                let tile_name = self
                                    .map
                                    .nodes
                                    .get(self.hero.node as usize)
                                    .and_then(|n| n.kind())
                                    .map_or("Road", |k| k.name());
                                let trait_tags: Vec<&str> = enemy_traits
                                    .iter()
                                    .filter_map(|t| match t {
                                        Trait::Pack => Some("Pack"),
                                        Trait::OnHit(s, _, _) => Some(s.name()),
                                        Trait::Tenacious => Some("Tenacious"),
                                        Trait::Ranged => Some("Ranged"),
                                        Trait::Explodes(_) => Some("Explodes"),
                                        _ => None,
                                    })
                                    .collect();
                                let tr_str = if trait_tags.is_empty() {
                                    String::new()
                                } else {
                                    format!(" [{}]", trait_tags.join(", "))
                                };
                                self.battle.death_recap = Some(format!(
                                    "Slain by {}{} on {} (Day {}) - {} Physical{}. Tip: Build Blacksmith/Campfire or tune Potion Gambit.",
                                    self.enemies[i].name,
                                    tr_str,
                                    tile_name,
                                    self.day,
                                    hit.dmg,
                                    if hit.crit { " CRIT" } else { "" }
                                ));
                            }
                        }
                    }
                }
                self.enemies[i].atk_cd = cd;
            }
            i += 1;
        }

        // Hero attacks nearest enemy in range (linear physical damage: power = 1.0).
        let mut target: Option<usize> = None;
        let mut best = i32::MAX;
        let hd = self.hero_dist();
        for (idx, e) in self.enemies.iter().enumerate() {
            if !e.alive || e.ally {
                continue;
            }
            let d = hd[e.node as usize];
            if d >= 0 && d < best {
                best = d;
                target = Some(idx);
            }
        }
        if let Some(idx) = target {
            let e = &self.enemies[idx];
            let d = self.node_dist(e.node, self.hero.node);
            let can_hit = d == 0 || d <= self.hero.stats().get(StatKey::Range).max(1) - 1;
            if can_hit && self.hero.atk_cd <= 0.0 {
                self.hero.atk_cd = self.hero_atk_interval();
                let stats = self.hero.stats();
                let statuses = self.hero.statuses.clone();
                let atk = CombatView::new(&stats, &statuses, 0);
                let target_stats = self.enemies[idx].stats();
                let target_statuses = self.enemies[idx].statuses.clone();
                let def = CombatView::new(&target_stats, &target_statuses, self.enemies[idx].shield);
                let can_crit = !self.enemies[idx]
                    .kind
                    .def()
                    .traits
                    .iter()
                    .any(|t| matches!(t, Trait::Tenacious));
                let hit = resolve_hit(
                    &mut self.rng_combat,
                    &atk,
                    &def,
                    1.0,
                    DamageKind::Physical,
                    can_crit,
                );
                if !hit.dodged && !hit.blocked {
                    let ename = self.enemies[idx].name.clone();
                    self.damage_enemy(idx, hit.dmg, DamageKind::Physical, true);
                    if hit.crit {
                        self.battle.shake = self.battle.shake.max(0.55);
                    }
                    let label = if hit.crit { format!("{}!", hit.dmg) } else { format!("{}", hit.dmg) };
                    self.battle.push_hit(label, if hit.crit { Palette::Yellow } else { Palette::White }, false);
                    self.battle.push_feed(
                        format!(
                            "You {} {} for {}{}",
                            if hit.crit { "CRIT" } else { "hit" },
                            ename,
                            hit.dmg,
                            if hit.crit { "!" } else { "" }
                        ),
                        if hit.crit { Palette::Yellow } else { Palette::White },
                    );
                    let ls = stats.get(StatKey::Lifesteal);
                    if ls > 0 {
                        let healed = (hit.dmg as f32 * ls as f32 / 100.0).round() as i32;
                        if healed > 0 {
                            self.heal_hero(healed);
                        }
                    }
                } else if hit.blocked {
                    self.battle.push_hit("BLOCK", Palette::Grey, false);
                    self.log(format!("{} blocks!", self.enemies[idx].name), Palette::Grey);
                } else {
                    self.battle.push_hit("MISS", Palette::Grey, false);
                }
            }
        }

        // Summoned allies only attack enemies in the hero's current battle tile (power = 0.85).
        let mut i = 0;
        while i < self.enemies.len() {
            if !self.enemies[i].alive || !self.enemies[i].ally {
                i += 1;
                continue;
            }
            let target_j = self
                .enemies
                .iter()
                .position(|e| e.alive && !e.ally && e.node == self.hero.node);
            if let Some(j) = target_j {
                let mut cd = self.enemies[i].atk_cd - dt;
                if cd <= 0.0 {
                    cd = 1.4;
                    let stats = self.enemies[i].stats();
                    let statuses = self.enemies[i].statuses.clone();
                    let atk = CombatView::new(&stats, &statuses, 0);
                    let ts = self.enemies[j].stats();
                    let tstatuses = self.enemies[j].statuses.clone();
                    let def = CombatView::new(&ts, &tstatuses, self.enemies[j].shield);
                    let hit = resolve_hit(
                        &mut self.rng_combat,
                        &atk,
                        &def,
                        0.85,
                        DamageKind::Physical,
                        true,
                    );
                    if !hit.dodged && !hit.blocked && hit.dmg > 0 {
                        self.damage_enemy(j, hit.dmg, DamageKind::Physical, true);
                        self.battle.push_hit(format!("+{}", hit.dmg), Palette::Purple, false);
                    }
                }
                self.enemies[i].atk_cd = cd;
            }
            i += 1;
        }

        // Reap the dead.
        let mut i = 0;
        while i < self.enemies.len() {
            if !self.enemies[i].alive {
                if self.boss_index == Some(i) {
                    self.boss_index = None;
                }
                self.enemies.remove(i);
                if let Some(b) = self.boss_index {
                    if b > i {
                        self.boss_index = Some(b - 1);
                    }
                }
            } else {
                i += 1;
            }
        }

        // If an encounter just finished, dissolve battle-bound minions and snapshot loot/XP.
        if self.battle.active && !self.in_battle() {
            self.enemies.retain(|e| !e.ally);
            self.battle.active = false;
            if self.battle.kills > 0 {
                self.battle.summary = Some(crate::world::BattleSummary {
                    kills: self.battle.kills,
                    xp_gained: self.battle.xp_gained,
                    resources: self.battle.resources,
                    items: std::mem::take(&mut self.battle.items),
                    cards: std::mem::take(&mut self.battle.cards),
                    timer: 2.4,
                });
            }
        }
    }

    fn apply_hero_hit(&mut self, hit: &crate::stats::Hit) {
        if hit.dodged {
            self.log("You dodge!", Palette::Cyan);
            return;
        }
        if hit.blocked {
            self.log("You block!", Palette::Cyan);
            return;
        }
        self.damage_hero(hit.dmg, DamageKind::Physical);
        // Thorns reflect.
        let thorns = self.hero.stats().get(StatKey::Thorns);
        if thorns > 0 {
            // Reflect to whoever is standing on the hero's tile.
            for i in 0..self.enemies.len() {
                if self.enemies[i].alive && !self.enemies[i].ally && self.enemies[i].node == self.hero.node {
                    self.damage_enemy(i, thorns, DamageKind::Physical, false);
                    break;
                }
            }
        }
    }

    pub fn damage_hero(&mut self, dmg: i32, kind: DamageKind) {
        let stats = self.hero.stats();
        let mut dmg = dmg;
        match kind {
            DamageKind::Fire => dmg = (dmg as f32 * (1.0 - stats.get(StatKey::FireRes) as f32 / 100.0)) as i32,
            DamageKind::Cold => dmg = (dmg as f32 * (1.0 - stats.get(StatKey::ColdRes) as f32 / 100.0)) as i32,
            DamageKind::Poison => dmg = (dmg as f32 * (1.0 - stats.get(StatKey::PoisonRes) as f32 / 100.0)) as i32,
            DamageKind::Magic => dmg = (dmg as f32 * (1.0 - stats.get(StatKey::MagicRes) as f32 / 100.0)) as i32,
            DamageKind::Bleed | DamageKind::True => {}
            DamageKind::Physical => {}
        }
        let mut dmg = dmg.max(0);
        if self.hero.shield > 0 {
            let absorbed = self.hero.shield.min(dmg);
            self.hero.shield -= absorbed;
            dmg -= absorbed;
        }
        if dmg > 0 {
            let cur = self.hero.core.get(StatKey::Life);
            self.hero.core.set(StatKey::Life, cur - dmg);
        }
    }

    pub fn damage_enemy(&mut self, idx: usize, dmg: i32, kind: DamageKind, _normal: bool) {
        if idx >= self.enemies.len() {
            return;
        }
        let stats = self.enemies[idx].stats();
        let mut dmg = dmg;
        match kind {
            DamageKind::Fire => dmg = (dmg as f32 * (1.0 - stats.get(StatKey::FireRes) as f32 / 100.0)) as i32,
            DamageKind::Cold => dmg = (dmg as f32 * (1.0 - stats.get(StatKey::ColdRes) as f32 / 100.0)) as i32,
            DamageKind::Poison => dmg = (dmg as f32 * (1.0 - stats.get(StatKey::PoisonRes) as f32 / 100.0)) as i32,
            DamageKind::Magic => dmg = (dmg as f32 * (1.0 - stats.get(StatKey::MagicRes) as f32 / 100.0)) as i32,
            _ => {}
        }
        let mut dmg = dmg.max(i32::from(kind == DamageKind::True));
        let hp = self.enemies[idx].scaled.get(StatKey::Life);
        let dealt = dmg.min(hp + self.enemies[idx].shield.max(0));
        self.run.damage_dealt += dealt as i64;
        if self.enemies[idx].shield > 0 {
            let absorbed = self.enemies[idx].shield.min(dmg);
            self.enemies[idx].shield -= absorbed;
            dmg -= absorbed;
        }
        if dmg > 0 {
            let cur = self.enemies[idx].scaled.get(StatKey::Life);
            self.enemies[idx].scaled.set(StatKey::Life, cur - dmg);
        }
        if self.enemies[idx].scaled.get(StatKey::Life) <= 0 {
            self.kill_enemy(idx);
        }
    }

    pub fn kill_enemy(&mut self, idx: usize) {
        if idx >= self.enemies.len() {
            return;
        }
        // Everything the corpse still tells us, copied out. Death traits push new
        // enemies onto the same vector, so a borrow of the old one cannot survive that.
        let kind = self.enemies[idx].kind;
        let elite = self.enemies[idx].elite;
        let champion = self.enemies[idx].champion;
        let node = self.enemies[idx].node;
        let xp = self.enemies[idx].xp;
        let scaling = self.enemies[idx].scaling;
        let generation = self.enemies[idx].generation;
        let atk = self.enemies[idx].scaled.get(StatKey::Attack);
        self.enemies[idx].alive = false;
        self.enemies[idx].scaled.set(StatKey::Life, 0);
        self.run.kills += 1;
        self.hero.kills += 1;
        self.battle.kills += 1;
        self.battle.xp_gained += xp;

        // Boss handling.
        if champion {
            self.boss_meter = 0.0;
            self.run.bosses += 1;
            self.run.story_stage += 1;
            self.pool.add(ResourceKind::Gold, 40 + self.day as i32 * 5);
            self.pool.add(ResourceKind::Blood, 20 + self.day as i32 * 2);
            self.log(format!("{} is slain! The loop loosens its grip.", kind.def().name), Palette::Yellow);
            if self.run.story_stage >= 3 {
                self.phase = crate::world::Phase::Victory;
                return;
            }
        }

        // XP and level ups.
        if self.hero.add_xp(xp) > 0 {
            self.pending_boons = crate::hero::roll_boons(
                &mut self.rng_loot,
                self.hero.class,
                &self.hero.boons_taken(),
            );
            self.phase = crate::world::Phase::BoonChoice;
        }

        // Death traits.
        let def = kind.def();
        for t in def.traits.iter().copied() {
            match t {
                Trait::Explodes(dmg) => {
                    let d = (dmg as f32 * atk as f32) as i32;
                    if self.node_dist(node, self.hero.node) <= 1 {
                        self.damage_hero(d, DamageKind::Fire);
                    }
                    self.hazards.push(crate::hero::Hazard {
                        kind: crate::hero::HazardKind::Fire,
                        node,
                        life: 1.5,
                        power: dmg as f32,
                    });
                }
                Trait::Splits => {
                    for _ in 0..2 {
                        let mut child = Enemy::new(kind, node, scaling, generation + 1);
                        child.home = node;
                        child.scaled.set(StatKey::LifeMax, child.scaled.get(StatKey::LifeMax) / 2);
                        child.scaled.set(StatKey::Life, child.scaled.get(StatKey::Life) / 2);
                        self.enemies.push(child);
                    }
                }
                Trait::Steals(res) => {
                    let amount = 5 + self.day as i32;
                    if self.pool.sub(res, amount) {
                        self.log(format!("{} steals {} {}.", kind.def().name, amount, res.name()), Palette::Red);
                    }
                }
                _ => {}
            }
        }

        // Loot.
        self.loot_from_kill(kind, elite, node);
    }

    fn status_tick(&mut self, dt: f32) {
        // Hero.
        let hero_stats = self.hero.stats();
        let mut ticked = self.hero.statuses.clone();
        let events = ticked.tick_with_power(dt, hero_stats.get(StatKey::Attack) as f32 * 0.5 + 4.0);
        for (kind, dmg, dk) in events {
            if dmg > 0 {
                self.damage_hero(dmg, dk);
                match kind {
                    StatusKind::Burn => self.hazards.push(crate::hero::Hazard {
                        kind: crate::hero::HazardKind::Fire,
                        node: self.hero.node,
                        life: 1.0,
                        power: 0.0,
                    }),
                    _ => {}
                }
            }
        }
        // Regen.
        let regen = hero_stats.get(StatKey::Regen) as f32 * dt * (1.0 + hero_stats.get(StatKey::Healing) as f32 / 100.0);
        if regen > 0.0 {
            let cur = self.hero.core.get(StatKey::Life);
            let max = hero_stats.get(StatKey::LifeMax);
            if regen >= 1.0 || (regen > 0.0 && self.rng_combat.prob(regen)) {
                self.hero.core.set(StatKey::Life, (cur + regen.ceil() as i32).min(max));
            }
        }
        let mana_regen = hero_stats.get(StatKey::ManaRegen) as f32 * dt;
        if mana_regen > 0.0 && self.rng_combat.prob(mana_regen) {
            let cur = self.hero.core.get(StatKey::Mana);
            let max = hero_stats.get(StatKey::ManaMax);
            self.hero.core.set(StatKey::Mana, (cur + 1).min(max));
        }
        self.hero.statuses = ticked;
        if self.hero.statuses.stacks(StatusKind::Burn) >= 5 && self.rng_combat.prob(0.25) {
            self.hero.statuses.apply(StatusKind::Stun, 1, 2.0);
        }

        // Enemies.
        let mut i = 0;
        while i < self.enemies.len() {
            if !self.enemies[i].alive {
                i += 1;
                continue;
            }
            let stats = self.enemies[i].stats();
            let mut st = self.enemies[i].statuses.clone();
            let events = st.tick_with_power(dt, stats.get(StatKey::Attack) as f32 * 0.5 + 3.0);
            for (_, dmg, dk) in events {
                if dmg > 0 {
                    let idx = i;
                    if idx < self.enemies.len() {
                        self.damage_enemy(idx, dmg, dk, false);
                    }
                }
            }
            let regen = stats.get(StatKey::Regen) as f32 * dt;
            if regen > 0.0 && self.rng_combat.prob(regen) && i < self.enemies.len() {
                let cur = self.enemies[i].scaled.get(StatKey::Life);
                let max = self.enemies[i].scaled.get(StatKey::LifeMax);
                self.enemies[i].scaled.set(StatKey::Life, (cur + 1).min(max));
            }
            // Boss phase transitions.
            if self.enemies[i].champion && i < self.enemies.len() {
                let frac = self.enemies[i].life_frac();
                let target_phase = ((1.0 - frac) * 4.0).ceil() as u32;
                if target_phase > self.enemies[i].phase {
                    self.enemies[i].phase = target_phase;
                    self.on_boss_phase(i, target_phase);
                }
            }
            if i < self.enemies.len() {
                self.enemies[i].statuses = st;
            }
            i += 1;
        }
    }

    fn on_boss_phase(&mut self, idx: usize, phase: u32) {
        if idx >= self.enemies.len() {
            return;
        }
        let name = self.enemies[idx].name.clone();
        match phase {
            2 => {
                let mut m = crate::stats::Mods::new();
                m.mul(StatKey::Attack, 0.25);
                m.mul(StatKey::Haste, 0.20);
                if idx < self.enemies.len() {
                    self.enemies[idx].bonus.merge(&m);
                }
                self.log(format!("{} enrages!", name), Palette::Red);
            }
            3 => {
                // Summon adds.
                for _ in 0..2 {
                    let node = self.map.neighbors(self.enemies[idx].node).first().copied().unwrap_or(self.map.campfire);
                    let mut add = Enemy::new(crate::enemies::EnemyKind::Skeleton, node, self.enemies[idx].scaling, 1);
                    add.ally = false;
                    self.enemies.push(add);
                }
                self.log(format!("{} calls for help!", name), Palette::Orange);
            }
            _ => {
                let mut m = crate::stats::Mods::new();
                m.mul(StatKey::Attack, 0.15);
                m.mul(StatKey::Defense, 0.2);
                if idx < self.enemies.len() {
                    self.enemies[idx].bonus.merge(&m);
                }
                self.log(format!("{} hardens.", name), Palette::Grey);
            }
        }
    }

    // ------------------------------------------------------------------ abilities

    pub fn use_ability(&mut self, slot: usize) -> bool {
        if slot >= self.hero.abilities.len() {
            return false;
        }
        let def = self.hero.abilities[slot].def;
        if self.hero.abilities[slot].cd > 0.0 {
            return false;
        }
        let mana = self.hero.core.get(StatKey::Mana);
        if mana < def.cost {
            self.log("Not enough mana.", Palette::Blue);
            return false;
        }
        self.hero.core.set(StatKey::Mana, mana - def.cost);
        self.hero.abilities[slot].cd = def.cd;
        let power = self.hero_power();
        match def.effect {
            AbilityEffect::ShieldBash { dmg, stun } => {
                let d = (power * dmg) as i32;
                if self.node_dist(self.hero.node, self.hero.node) == 0 {
                    for i in 0..self.enemies.len() {
                        if self.enemies[i].alive && !self.enemies[i].ally && self.node_dist(self.enemies[i].node, self.hero.node) <= 1 {
                            self.damage_enemy(i, d, DamageKind::Physical, true);
                            if self.enemies[i].alive {
                                self.enemies[i].statuses.apply(StatusKind::Stun, 1, stun);
                            }
                        }
                    }
                }
                self.log(format!("Shield Bash for {}.", d), Palette::Cyan);
            }
            AbilityEffect::Whirlwind { dmg } => {
                let d = (power * dmg) as i32;
                for i in 0..self.enemies.len() {
                    if self.enemies[i].alive && !self.enemies[i].ally && self.node_dist(self.enemies[i].node, self.hero.node) <= 2 {
                        self.damage_enemy(i, d, DamageKind::Physical, true);
                    }
                }
                self.log(format!("Whirlwind hits everything near you for {}.", d), Palette::Cyan);
            }
            AbilityEffect::SecondWind { heal, shield } => {
                let max = self.hero.stats().get(StatKey::LifeMax);
                self.heal_hero((max as f32 * heal) as i32);
                self.hero.shield += (max as f32 * shield) as i32;
                self.log("Second Wind.", Palette::LightGreen);
            }
            AbilityEffect::Banner { attack, defense, haste, dur } => {
                let mut m = crate::stats::Mods::new();
                m.add(StatKey::Attack, attack);
                m.add(StatKey::Defense, defense);
                m.add(StatKey::Haste, haste);
                self.hero.grant_temporary(&m, dur);
                self.hero.statuses.apply(StatusKind::Might, 1, dur);
                self.log("Banner raised.", Palette::Yellow);
            }
            AbilityEffect::SummonSkeletons { count, life } => {
                let active_allies = self.enemies.iter().filter(|e| e.alive && e.ally).count();
                let room = 3usize.saturating_sub(active_allies);
                let to_spawn = (count.max(0) as usize).min(room);
                for _ in 0..to_spawn {
                    let scaling = crate::enemies::Scaling::new(self.day);
                    let mut e = Enemy::new(crate::enemies::EnemyKind::Skeleton, self.hero.node, scaling, 0);
                    e.ally = true;
                    e.name = "Skeleton".to_string();
                    let hp = (e.scaled.get(StatKey::LifeMax) as f32 * life).max(12.0) as i32;
                    e.scaled.set(StatKey::LifeMax, hp);
                    e.scaled.set(StatKey::Life, hp);
                    self.enemies.push(e);
                }
                if to_spawn > 0 {
                    self.log(format!("Raised {} skeleton(s) to the frontline.", to_spawn), Palette::Purple);
                }
            }
            AbilityEffect::BoneSpear { dmg } => {
                let d = (power * dmg * (1.0 + self.hero.stats().get(StatKey::Int) as f32 / 100.0)) as i32;
                let mut best = i32::MAX;
                let mut idx = None;
                for (i, e) in self.enemies.iter().enumerate() {
                    if e.alive && !e.ally {
                        let dd = self.node_dist(e.node, self.hero.node);
                        if dd >= 0 && dd <= 3 && dd < best {
                            best = dd;
                            idx = Some(i);
                        }
                    }
                }
                if let Some(i) = idx {
                    self.damage_enemy(i, d, DamageKind::Magic, true);
                    self.log(format!("Bone Spear for {}.", d), Palette::Purple);
                }
            }
            AbilityEffect::LifeDrain { dmg, heal } => {
                let d = (power * dmg) as i32;
                let mut idx = None;
                let mut best = i32::MAX;
                for (i, e) in self.enemies.iter().enumerate() {
                    if e.alive && !e.ally {
                        let dd = self.node_dist(e.node, self.hero.node);
                        if dd >= 0 && dd < best {
                            best = dd;
                            idx = Some(i);
                        }
                    }
                }
                if let Some(i) = idx {
                    self.damage_enemy(i, d, DamageKind::Magic, true);
                    let healed = (d as f32 * heal) as i32;
                    self.heal_hero(healed);
                    self.log(format!("Life Drain: {} dealt, {} healed.", d, healed), Palette::Purple);
                }
            }
            AbilityEffect::CorpseBlast { dmg } => {
                let d = (power * dmg) as i32;
                let mut blasted = 0;
                for i in 0..self.enemies.len() {
                    if self.enemies[i].alive && !self.enemies[i].ally && self.node_dist(self.enemies[i].node, self.hero.node) <= 2 {
                        self.damage_enemy(i, d, DamageKind::Fire, true);
                        blasted += 1;
                    }
                }
                self.log(format!("Corpse Blast hits {}.", blasted), Palette::Orange);
            }
            AbilityEffect::SmokeBomb { dodge, dur } => {
                let mut m = crate::stats::Mods::new();
                m.add(StatKey::Dodge, dodge);
                self.hero.grant_temporary(&m, dur);
                self.hero.statuses.apply(StatusKind::Swift, 1, dur);
                self.log("Smoke Bomb.", Palette::Grey);
            }
            AbilityEffect::PoisonBlade { stacks } => {
                for i in 0..self.enemies.len() {
                    if self.enemies[i].alive && !self.enemies[i].ally && self.node_dist(self.enemies[i].node, self.hero.node) <= 1 {
                        self.enemies[i].statuses.add(StatusKind::Poison, stacks, 5.0, power * 0.2);
                    }
                }
                self.log("Blades poisoned.", Palette::LightGreen);
            }
            AbilityEffect::Backstab { crit, dur } => {
                let mut m = crate::stats::Mods::new();
                m.add(StatKey::Crit, crit);
                self.hero.grant_temporary(&m, dur);
                self.hero.statuses.apply(StatusKind::Swift, 1, dur);
                self.log("You circle for a backstab.", Palette::Yellow);
            }
            AbilityEffect::Trap { dmg, root } => {
                self.hazards.push(crate::hero::Hazard {
                    kind: crate::hero::HazardKind::Trap,
                    node: self.hero.node,
                    life: 6.0,
                    power: dmg,
                });
                let _ = root;
                self.log("Trap set.", Palette::Grey);
            }
        }
        true
    }

    pub fn tick_ability_cooldowns(&mut self, dt: f32) {
        for a in self.hero.abilities.iter_mut() {
            if a.cd > 0.0 {
                a.cd = (a.cd - dt).max(0.0);
            }
        }
        self.hero.tick_temporary(dt);
    }
}
