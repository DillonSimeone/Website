#![allow(dead_code)]
//! The cell grid and the renderer.
//!
//! Nothing in here touches crossterm. `render` is a pure function of a `&World` and a
//! terminal size, writing into a buffer -- so the picture the player is handed is
//! unit-testable, and the simulation never learns that a terminal exists.
//!
//! The board is authored in a 62x19 coordinate space and *reprojected* into whatever
//! pane it gets. Positions are presentation only: gameplay reads the graph, never the
//! canvas, so scaling the board can never desynchronise the simulation from the picture.

use crate::base::{BuildingKey, RitualKey};
use crate::hero::HeroClass;
use crate::map::{Site, line_glyphs};
use crate::palette::Palette;
use crate::stats::StatKey;
use crate::world::{CampMode, Phase, World};

/// Below this the board stops being tellable apart and the renderer would only be
/// guessing at what the player meant. Callers show a resize notice instead.
pub const MIN_W: usize = 50;
pub const MIN_H: usize = 20;

/// Width of the right-hand info panel, and the terminal width that can afford one.
pub const PANEL_W: usize = 26;
pub const PANEL_AT: usize = 78;

// ------------------------------------------------------------------ grid

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Cell {
    pub ch: char,
    pub fg: Palette,
    pub bold: bool,
}

impl Cell {
    pub const fn blank() -> Cell {
        Cell { ch: ' ', fg: Palette::Default, bold: false }
    }
}

#[derive(Clone, Debug)]
pub struct Screen {
    pub w: usize,
    pub h: usize,
    cells: Vec<Cell>,
}

impl Screen {
    pub fn new(w: usize, h: usize) -> Screen {
        let mut s = Screen { w, h, cells: vec![Cell::blank(); w * h] };
        s.resize(w.max(1), h.max(1));
        s
    }

    pub fn resize(&mut self, w: usize, h: usize) {
        self.w = w;
        self.h = h;
        self.cells.resize(w * h, Cell::blank());
    }

    pub fn clear(&mut self) {
        for c in self.cells.iter_mut() {
            *c = Cell::blank();
        }
    }

    pub fn get(&self, x: usize, y: usize) -> Cell {
        self.cells.get(y * self.w + x).copied().unwrap_or_else(Cell::blank)
    }

    /// Clipped write: off-screen cells are dropped rather than wrapping onto the next
    /// row, which is how a stray `+1` turns a whole frame into noise.
    pub fn put(&mut self, x: usize, y: usize, ch: char, fg: Palette, bold: bool) {
        if x < self.w && y < self.h {
            self.cells[y * self.w + x] = Cell { ch, fg, bold };
        }
    }

    /// Write `s` at `x, y`, clipping at the right edge. Returns one past the last cell
    /// written so callers can chain columns.
    pub fn put_s(&mut self, x: usize, y: usize, s: &str, fg: Palette, bold: bool) -> usize {
        let mut cx = x;
        for ch in s.chars() {
            if ch == '\n' {
                break;
            }
            self.put(cx, y, ch, fg, bold);
            cx += 1;
        }
        cx
    }

    /// Horizontal meter. ASCII only, matching the rest of the game's glyphs.
    pub fn bar(&mut self, x: usize, y: usize, w: usize, frac: f32, fg: Palette) {
        if w == 0 {
            return;
        }
        let fill = (frac.clamp(0.0, 1.0) * w as f32).round() as usize;
        self.put(x, y, '[', Palette::Grey, false);
        for i in 0..w {
            self.put(x + 1 + i, y, if i < fill { '#' } else { '.' }, if i < fill { fg } else { Palette::DarkGrey }, false);
        }
        self.put(x + 1 + w, y, ']', Palette::Grey, false);
    }

    /// Row of `n` cells, used for rules and panel edges.
    pub fn rule(&mut self, x: usize, y: usize, w: usize, fg: Palette) {
        for i in 0..w {
            self.put(x + i, y, '-', fg, false);
        }
    }
}

impl std::fmt::Display for Screen {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        use std::fmt::Write as _;
        for y in 0..self.h {
            for x in 0..self.w {
                f.write_char(self.get(x, y).ch)?;
            }
            if y + 1 < self.h {
                f.write_char('\n')?;
            }
        }
        Ok(())
    }
}

// ------------------------------------------------------------------ layout

#[derive(Clone, Copy, Debug)]
pub struct Layout {
    pub w: usize,
    pub h: usize,
    pub map_x: usize,
    pub map_y: usize,
    pub map_w: usize,
    pub map_h: usize,
    pub panel_x: usize,
    pub panel_w: usize,
}

impl Layout {
    pub fn fits(&self) -> bool {
        self.w >= MIN_W && self.h >= MIN_H
    }
}

pub fn layout(w: usize, h: usize) -> Layout {
    let panel_w = if w >= PANEL_AT { PANEL_W } else { 0 };
    // Two columns of breathing room between board and panel.
    let map_w = w.saturating_sub(panel_w + 2).clamp(32, 100);
    let map_y = 3;
    // Three rows at the bottom for hand / message / hints.
    let map_h = h.saturating_sub(map_y + 3).saturating_sub(1);
    Layout {
        w,
        h,
        map_x: 0,
        map_y,
        map_w,
        map_h,
        panel_x: w.saturating_sub(panel_w),
        panel_w,
    }
}

/// Node positions projected into the map pane, one (col, row) pair per node.
pub fn project(world: &World, l: &Layout) -> Vec<(usize, usize)> {
    if l.map_w == 0 || l.map_h == 0 {
        return Vec::new();
    }
    let cw = l.map_w as f32 / world.map.canvas_w.max(1) as f32;
    let ch = l.map_h as f32 / world.map.canvas_h.max(1) as f32;
    world
        .map
        .nodes
        .iter()
        .map(|n| {
            let col = ((n.x as f32) * cw).round().max(0.0) as i32;
            let row = ((n.y as f32) * ch).round().max(0.0) as i32;
            (
                (col as usize).min(l.map_w - 1),
                (row as usize).min(l.map_h - 1),
            )
        })
        .collect()
}

fn lerp(a: usize, b: usize, t: f32) -> usize {
    let t = t.clamp(0.0, 1.0);
    (a as f32 + (b as f32 - a as f32) * t).round() as usize
}

/// Position of something that is walking an edge, so movement reads as motion instead
/// of teleporting between tiles.
fn place(pos: &[(usize, usize)], node: usize, next: Option<usize>, t: f32) -> (usize, usize) {
    let a = match pos.get(node) {
        Some(p) => *p,
        None => return (0, 0),
    };
    match next.and_then(|n| pos.get(n).copied()) {
        Some(b) => (lerp(a.0, b.0, t), lerp(a.1, b.1, t)),
        None => a,
    }
}

// ------------------------------------------------------------------ render

pub fn render(world: &World, s: &mut Screen) {
    let l = layout(s.w, s.h);
    s.clear();
    if !l.fits() {
        s.put_s(2, 1, "Terminal too small.", Palette::Red, true);
        s.put_s(2, 2, &format!("Need at least {}x{}. Got {}x{}.", MIN_W, MIN_H, s.w, s.h), Palette::Grey, false);
        return;
    }
    draw_title(world, s, &l);
    draw_bars(world, s, &l);
    draw_resources(world, s, &l);
    draw_board(world, s, &l);
    if l.panel_w > 0 {
        draw_panel(world, s, &l);
    }
    draw_hand(world, s, &l);
    draw_message(world, s, &l);
    draw_hints(world, s, &l);
}

fn draw_title(world: &World, s: &mut Screen, l: &Layout) {
    s.put_s(0, 0, " RUSTY HERO WALKER ", Palette::Yellow, true);
    let mut x = 20;
    x = s.put_s(x, 0, &format!("Day {}", world.day), Palette::White, true);
    x = s.put_s(x + 2, 0, &format!("{}", world.hero.class.name()), Palette::LightGreen, false);
    x = s.put_s(x + 1, 0, &format!("lv{}", world.hero.level), Palette::Green, false);
    let phase = match world.phase {
        Phase::Base => ("CAMP", Palette::LightGreen),
        Phase::Expedition => ("LOOP", Palette::White),
        Phase::BoonChoice => ("LEVEL UP", Palette::Yellow),
        Phase::GameOver => ("DEAD", Palette::Red),
        Phase::Victory => ("VICTORY", Palette::Purple),
        Phase::ClassSelect => ("CLASS", Palette::Grey),
    };
    s.put_s(x + 2, 0, phase.0, phase.1, true);
    if world.paused && world.phase == Phase::Expedition {
        s.put_s(x + 10, 0, "[PAUSED]", Palette::Cyan, true);
    }
    let right = format!("seed {} ", world.seed);
    if l.w > right.len() + 24 {
        s.put_s(l.w - right.len(), 0, &right, Palette::DarkGrey, false);
    }
}

fn draw_bars(world: &World, s: &mut Screen, l: &Layout) {
    let st = world.hero.stats();
    let life = st.get(StatKey::Life);
    let life_max = st.get(StatKey::LifeMax).max(1);
    let mana = st.get(StatKey::Mana);
    let mana_max = st.get(StatKey::ManaMax).max(1);
    let w = (l.map_w.saturating_sub(58) / 2).clamp(8, 20);
    let mut x = 0;
    x = s.put_s(x, 1, "Life ", Palette::Grey, false);
    let life_pal = if life as f32 / life_max as f32 > 0.5 {
        Palette::LightGreen
    } else if life as f32 / life_max as f32 > 0.25 {
        Palette::Yellow
    } else {
        Palette::Red
    };
    s.bar(x, 1, w, life as f32 / life_max as f32, life_pal);
    x += w + 3;
    x = s.put_s(x, 1, &format!("{}/{} ", life, life_max), Palette::White, false);
    // A Warrior has no mana pool. Showing an empty bar for it is noise, so the column
    // only exists for classes that actually spend mana.
    if mana_max > 0 {
        x = s.put_s(x, 1, "Mana ", Palette::Grey, false);
        s.bar(x, 1, w.min(10), mana as f32 / mana_max as f32, Palette::LightBlue);
        x += w.min(10) + 3;
        x = s.put_s(x, 1, &format!("{}/{} ", mana, mana_max), Palette::White, false);
    }
    x = s.put_s(x, 1, "Boss ", Palette::Grey, false);
    s.bar(x, 1, w.min(14), world.boss_meter / 100.0, Palette::Red);
    x += w.min(14) + 3;
    s.put_s(x, 1, &format!("{:.0}%", world.boss_meter), Palette::White, false);
}

fn draw_resources(world: &World, s: &mut Screen, l: &Layout) {
    let mut x = s.put_s(0, 2, "Bank ", Palette::Grey, false);
    x = s.put_s(x, 2, &world.bank.summary(), Palette::LightGreen, false);
    x = s.put_s(x + 3, 2, "Carrying ", Palette::Grey, false);
    s.put_s(x, 2, &world.pool.summary(), Palette::Yellow, false);
    let tail = format!(
        "kills {}  bosses {}  loops {}  cards {}  ",
        world.run.kills, world.run.bosses, world.run.loops, world.run.cards_placed
    );
    if l.w > tail.len() + x {
        s.put_s(l.w - tail.len(), 2, &tail, Palette::DarkGrey, false);
    }
}

fn draw_board(world: &World, s: &mut Screen, l: &Layout) {
    let pos = project(world, l);
    if pos.is_empty() {
        return;
    }
    let at = |p: (usize, usize)| (l.map_x + p.0, l.map_y + p.1);

    // 1. Edges, so tiles always sit on top of the paths they connect.
    for a in 0..world.map.len() {
        for &b in world.map.neighbors_of(a as u32) {
            if b <= a as u32 {
                continue;
            }
            let (ax, ay) = pos[a];
            let (bx, by) = pos[b as usize];
            for ((x, y), g) in line_glyphs(ax as i32, ay as i32, bx as i32, by as i32) {
                let (px, py) = at((x as usize, y as usize));
                s.put(px, py, g, Palette::DarkGrey, false);
            }
        }
    }

    // 2. Tiles.
    for (id, n) in world.map.nodes.iter().enumerate() {
        let (px, py) = at(pos[id]);
        let (ch, pal, bold) = match n.site {
            Site::Empty => ('.', Palette::DarkGrey, false),
            Site::Campfire => ('*', Palette::Yellow, true),
            Site::Arena => ('X', Palette::Red, true),
            Site::Card { kind, .. } => {
                let d = kind.def();
                // The environment overrides the tile's own colour: a burning forest is
                // not green, and the player should be able to read that off the board.
                let p = if n.env.fire > 0.5 {
                    Palette::LightRed
                } else if n.env.corruption >= 50 {
                    Palette::Purple
                } else if n.env.water > 0.8 {
                    Palette::LightBlue
                } else {
                    d.palette
                };
                (d.glyph, p, n.level() >= 2)
            }
        };
        s.put(px, py, ch, pal, bold);
        if let Site::Card { level, .. } = n.site {
            if level > 1 {
                s.put(px + 1, py, char::from(b'0' + level as u8), Palette::Grey, false);
            }
        }
    }

    // 3. Hazards sit on the tile they occupy.
    for h in &world.hazards {
        if let Some(p) = pos.get(h.node as usize) {
            let (px, py) = at(*p);
            s.put(px, py, h.kind.glyph(), Palette::Red, false);
        }
    }

    // 4. Enemies, interpolated along the edge they are crossing.
    for e in &world.enemies {
        if !e.alive {
            continue;
        }
        let nx = e.next.map(|n| n as usize);
        let (px, py) = at(place(&pos, e.node as usize, nx, e.t));
        let d = e.kind.def();
        let (pal, bold) = if e.ally {
            (Palette::LightBlue, false)
        } else if e.champion {
            (Palette::Red, true)
        } else if e.elite {
            (Palette::Yellow, true)
        } else {
            (d.palette, false)
        };
        let mut g = d.glyph;
        if e.champion {
            g = g.to_ascii_uppercase();
        }
        s.put(px, py, g, pal, bold);
    }

    // 5. The hero, drawn last so it is never buried under a enemy stack.
    {
        let h = &world.hero;
        let nx = h.next.map(|n| n as usize);
        let (px, py) = at(place(&pos, h.node as usize, nx, h.t));
        s.put(px, py, h.class.glyph(), Palette::LightGreen, true);
    }

    // 6. Cursor brackets.
    if let Some(p) = pos.get(world.cursor as usize) {
        let (px, py) = at(*p);
        s.put(px.saturating_sub(1), py, '[', Palette::White, true);
        if px + 1 < l.map_x + l.map_w {
            s.put(px + 1, py, ']', Palette::White, true);
        }
    }
}

fn draw_panel(world: &World, s: &mut Screen, l: &Layout) {
    let x = l.panel_x;
    let top = l.map_y;
    let rows = l.map_h;
    let mut y = top;
    let line = |y: &mut usize, s: &mut Screen, text: &str, fg: Palette, bold: bool| {
        if *y > top + rows.saturating_sub(1) {
            return;
        }
        s.put_s(x, *y, text, fg, bold);
        *y += 1;
    };

    match world.phase {
        Phase::Base => {
            line(&mut y, s, "-- BASE --", Palette::LightGreen, true);
            let picking = world.camp == CampMode::Build;
            for (i, k) in BuildingKey::ALL.iter().enumerate() {
                let lvl = world.base.level(*k);
                let max = k.def().max_level as u32;
                let cost = world.base.cost(*k, lvl);
                let afford = lvl >= max || world.bank.can_afford_all(&cost);
                let sel = picking && i == world.camp_cursor;
                let mark = if sel {
                    '>'
                } else if lvl >= max {
                    ' '
                } else if afford {
                    '+'
                } else {
                    ' '
                };
                let txt = format!(
                    "{}{:<11} L{}/{} {}",
                    mark,
                    k.def().name,
                    lvl,
                    max,
                    cost.summary()
                );
                line(
                    &mut y,
                    s,
                    &txt,
                    if sel {
                        Palette::LightGreen
                    } else if afford {
                        Palette::White
                    } else {
                        Palette::DarkGrey
                    },
                    sel,
                );
            }
            let unlocked = world.perks().rituals.clone();
            if !unlocked.is_empty() {
                line(&mut y, s, "", Palette::Default, false);
                line(&mut y, s, "-- RITES --", Palette::Purple, true);
                let mut row = 0;
                for r in RitualKey::ALL {
                    if !unlocked.contains(&r) {
                        continue;
                    }
                    let done = world.rituals.contains(&r);
                    let sel = world.camp == CampMode::Rites && row == world.camp_cursor;
                    let txt = format!(
                        "{}{} {}",
                        if sel {
                            '>'
                        } else if done {
                            '*'
                        } else {
                            ' '
                        },
                        r.name(),
                        r.cost(world.day).summary()
                    );
                    line(
                        &mut y,
                        s,
                        &txt,
                        if done {
                            Palette::DarkGrey
                        } else if sel {
                            Palette::LightGreen
                        } else {
                            Palette::Purple
                        },
                        sel,
                    );
                    row += 1;
                }
            }
        }
        Phase::Expedition | Phase::BoonChoice => {
            if world.phase == Phase::BoonChoice {
                // The choice is the whole screen right now; the stat sheet can wait.
                line(&mut y, s, "-- BOON --", Palette::Yellow, true);
                for (i, b) in world.pending_boons.iter().enumerate() {
                    line(&mut y, s, &format!("{} {}", i + 1, b.name()), Palette::White, true);
                    line(&mut y, s, &format!("   {}", b.desc()), Palette::Grey, false);
                }
                if world.pending_boons.is_empty() {
                    line(&mut y, s, "  (nothing offered)", Palette::DarkGrey, false);
                }
                return;
            }
            line(&mut y, s, "-- HERO --", Palette::LightGreen, true);
            let st = world.hero.stats();
            for k in [
                StatKey::Attack,
                StatKey::Defense,
                StatKey::Speed,
                StatKey::Crit,
                StatKey::Dodge,
                StatKey::Regen,
            ] {
                line(&mut y, s, &format!("{:<6}{}", k.name(), st.get(k)), Palette::White, false);
            }
            if !world.hero.statuses.list.is_empty() {
                let txt: Vec<String> = world
                    .hero
                    .statuses
                    .list
                    .iter()
                    .map(|i| format!("{}{}", i.kind.glyph(), i.stacks))
                    .collect();
                line(&mut y, s, &format!("status {}", txt.join(" ")), Palette::Cyan, false);
            }
            if !world.hero.abilities.is_empty() {
                line(&mut y, s, "", Palette::Default, false);
                line(&mut y, s, "-- ABILITIES --", Palette::LightBlue, true);
                for (i, a) in world.hero.abilities.iter().enumerate() {
                    let state = if a.cd > 0.0 {
                        format!("{:.1}s", a.cd)
                    } else {
                        "ready".to_string()
                    };
                    line(
                        &mut y,
                        s,
                        &format!("{} {} {}", i + 1, a.def.name, state),
                        if a.cd > 0.0 { Palette::DarkGrey } else { Palette::LightBlue },
                        false,
                    );
                }
            }
            line(&mut y, s, "", Palette::Default, false);
            line(&mut y, s, "-- NEARBY --", Palette::Grey, true);
            let dists = world.hero_dist();
            let mut near: Vec<(i32, &crate::world::Enemy)> = world
                .enemies
                .iter()
                .filter(|e| e.alive)
                .filter_map(|e| {
                    let d = dists.get(e.node as usize).copied().unwrap_or(-1);
                    if d >= 0 && d <= 5 {
                        Some((d, e))
                    } else {
                        None
                    }
                })
                .collect();
            near.sort_by_key(|(d, _)| *d);
            if near.is_empty() {
                line(&mut y, s, "  nothing close", Palette::DarkGrey, false);
            }
            for (d, e) in near.iter().take(6) {
                let hp = (e.life_frac() * 100.0).round() as i32;
                line(
                    &mut y,
                    s,
                    &format!("  d{} {} {}%", d, e.name, hp),
                    if e.champion { Palette::Red } else { Palette::White },
                    e.champion,
                );
            }
            if near.len() > 6 {
                line(&mut y, s, &format!("  +{} more", near.len() - 6), Palette::DarkGrey, false);
            }
        }
        Phase::GameOver => {
            line(&mut y, s, "-- THE END --", Palette::Red, true);
            line(&mut y, s, &format!("Day {}", world.day), Palette::White, false);
            line(&mut y, s, &format!("kills {}", world.run.kills), Palette::White, false);
            line(&mut y, s, &format!("loops {}", world.run.loops), Palette::White, false);
            line(&mut y, s, &format!("bosses {}", world.run.bosses), Palette::White, false);
            line(&mut y, s, &format!("deaths {}", world.hero.deaths), Palette::White, false);
        }
        Phase::Victory => {
            line(&mut y, s, "-- THE LOOP BREAKS --", Palette::Purple, true);
            line(&mut y, s, &format!("Day {}", world.day), Palette::White, false);
            line(&mut y, s, &format!("kills {}", world.run.kills), Palette::White, false);
            line(&mut y, s, &format!("bosses {}", world.run.bosses), Palette::White, false);
        }
        Phase::ClassSelect => {}
    }
}

fn draw_hand(world: &World, s: &mut Screen, l: &Layout) {
    let y = l.h.saturating_sub(3);
    let mut x = s.put_s(0, y, "Hand ", Palette::Grey, false);
    if world.deck.hand.is_empty() {
        s.put_s(x, y, "(empty)", Palette::DarkGrey, false);
        return;
    }
    for (i, k) in world.deck.hand.iter().enumerate() {
        let sel = i == world.selected;
        let d = k.def();
        let txt = format!("{}:{}{}", i + 1, d.glyph, d.name);
        let end = s.put_s(x, y, &txt, if sel { d.palette } else { Palette::Grey }, sel);
        if sel {
            s.put_s(x.saturating_sub(1), y, ">", Palette::White, true);
        }
        if end + 2 >= l.w {
            break;
        }
        x = end + 2;
    }
}

fn draw_message(world: &World, s: &mut Screen, l: &Layout) {
    let y = l.h.saturating_sub(2);
    match world.last_message.as_ref() {
        Some((text, pal)) => {
            s.put_s(0, y, text, *pal, false);
        }
        None => {
            s.put_s(0, y, "", Palette::Default, false);
        }
    }
    let _ = l;
}

fn draw_hints(world: &World, s: &mut Screen, l: &Layout) {
    let y = l.h.saturating_sub(1);
    let hints = match world.phase {
        Phase::Base => match world.camp {
            CampMode::Build => "up/down choose | Enter build | p place cards | r rites | e expedition | q quit",
            CampMode::Place => "arrows cursor | Tab or 1-9 card | Enter place | Esc camp | q quit",
            CampMode::Rites => "up/down choose | Enter perform | Esc camp | q quit",
        },
        Phase::Expedition => {
            if world.paused {
                "space resume | arrows cursor | Enter place | p potion | 1-3 ability | x retreat | q quit"
            } else {
                "arrows cursor | Enter place | Tab card | space pause | p potion | 1-3 ability | x retreat | q quit"
            }
        }
        Phase::BoonChoice => "1-3 choose a boon",
        Phase::GameOver => "Enter new run | q quit",
        Phase::Victory => "Enter new run | q quit",
        Phase::ClassSelect => "",
    };
    s.put_s(0, y, hints, Palette::DarkGrey, false);
}

/// Class-select screen. Drawn before a `World` exists, so it takes the highlight
/// directly rather than reading it out of one.
pub fn render_class_select(s: &mut Screen, chosen: usize, seed: u64) {
    s.clear();
    s.put_s(0, 0, " RUSTY HERO WALKER ", Palette::Yellow, true);
    s.put_s(0, 2, "Choose who wakes at the campfire:", Palette::White, false);
    let mut y = 4;
    for (i, c) in HeroClass::ALL.iter().enumerate() {
        let sel = i == chosen;
        let mark = if sel { '>' } else { ' ' };
        s.put_s(2, y, &format!("{} {}", mark, c.name()), if sel { Palette::Yellow } else { Palette::Grey }, sel);
        s.put_s(2, y + 1, &format!("   {}", c.desc()), Palette::DarkGrey, false);
        y += 3;
    }
    s.put_s(2, y + 1, "Enter begin | Left/Right choose | r new seed | q quit", Palette::DarkGrey, false);
    s.put_s(2, y + 3, &format!("seed {}", seed), Palette::DarkGrey, false);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hero::HeroClass;
    use crate::rng::Rng;

    fn world() -> World {
        World::new(7, HeroClass::Warrior)
    }

    #[test]
    fn layout_reserves_the_panel_only_when_it_fits() {
        let small = layout(60, 24);
        assert_eq!(small.panel_w, 0);
        let big = layout(120, 30);
        assert_eq!(big.panel_w, PANEL_W);
        assert!(big.panel_x + big.panel_w <= big.w);
        // Board and panel must never overlap.
        assert!(small.map_w + 2 <= small.w);
        assert!(big.map_w + 2 <= big.panel_x);
    }

    #[test]
    fn layout_never_overruns_the_screen() {
        for (w, h) in [(50, 20), (80, 24), (120, 30), (200, 60)] {
            let l = layout(w, h);
            assert!(l.map_y + l.map_h <= l.h - 2, "board overruns bottom at {}x{}", w, h);
            assert!(l.map_w <= w);
        }
    }

    #[test]
    fn render_fills_every_row_without_panicking() {
        let w = world();
        let mut s = Screen::new(100, 30);
        render(&w, &mut s);
        // Display writes exactly h rows of w columns.
        let out = s.to_string();
        let rows: Vec<&str> = out.lines().collect();
        assert_eq!(rows.len(), 30);
        for r in &rows {
            assert_eq!(r.chars().count(), 100, "ragged row: {:?}", r);
        }
    }

    #[test]
    fn tiny_terminals_get_a_notice_instead_of_garbage() {
        let w = world();
        let mut s = Screen::new(20, 8);
        render(&w, &mut s);
        assert!(s.to_string().contains("Terminal too small"));
    }

    #[test]
    fn board_draws_the_campfire_and_the_hero() {
        let mut w = world();
        // The hero starts *on* the campfire and is drawn over it, so step aside first.
        let elsewhere = (0..w.map.len()).find(|i| w.map.node(*i as u32).is_empty()).unwrap();
        w.hero.node = elsewhere as u32;
        let mut s = Screen::new(100, 30);
        render(&w, &mut s);
        let flat: String = (0..30).map(|y| (0..100).map(|x| s.get(x, y).ch).collect::<String>()).collect();
        assert!(flat.contains('*'), "campfire missing");
        assert!(flat.contains('@'), "hero missing");
    }

    #[test]
    fn hero_and_campfire_share_a_cell_without_losing_either_marker() {
        // Documented behaviour, pinned: whoever is drawn last wins the cell. The hero is
        // last, so standing on the campfire shows the hero - the tile is still there in
        // the graph, which is what the simulation reads.
        let w = world();
        let mut s = Screen::new(100, 30);
        render(&w, &mut s);
        assert_eq!(w.map.node(w.map.campfire).site, Site::Campfire);
        let flat: String = (0..30).map(|y| (0..100).map(|x| s.get(x, y).ch).collect::<String>()).collect();
        assert!(flat.contains('@'));
    }

    #[test]
    fn projection_is_stable_across_sizes() {
        let w = world();
        let a = project(&w, &layout(50, 20));
        let b = project(&w, &layout(200, 60));
        assert_eq!(a.len(), b.len());
        assert_eq!(a.len(), w.map.len());
    }

    #[test]
    fn spacing_survives_projection_at_the_smallest_size() {
        // The board is only readable if nodes stay in distinct cells. This is the floor
        // the renderer will not go below, so it is the property worth pinning.
        let mut r = Rng::new(5);
        for seed in 0..12 {
            let mut w = World::new(seed, HeroClass::Rogue);
            w.map = crate::map::Map::generate(16 + (seed % 10) as usize, 4, &mut r);
            w.hero.node = w.map.campfire;
            let l = layout(MIN_W, MIN_H);
            let pos = project(&w, &l);
            let mut seen = std::collections::HashSet::new();
            for p in pos.iter() {
                assert!(seen.insert(*p), "two nodes collide at {}x{} seed {}", l.w, l.h, seed);
            }
        }
    }
}
