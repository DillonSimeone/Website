//! The terminal front-end.
//!
//! The simulation and the renderer are both clean of crossterm; everything that touches a
//! real keyboard lives here. `App` owns the screen buffer, the world and the menus, and
//! every input - a keystroke or a script - funnels through the same `press`, so a headless
//! run drives exactly the code path a player would.
//!
//! The keyboard is deliberately thin: the hero walks the loop on their own, so the player
//! spends their attention on the two decisions that matter - what to build at camp, and
//! where to put the card in their hand.

use std::fmt::Write as _;
use std::io::{self, Write};
use std::time::{Duration, Instant};

use crossterm::event::{self, Event, KeyCode, KeyEvent, KeyEventKind, KeyModifiers};
use crossterm::{cursor, execute, terminal};

use crate::base::BuildingKey;
use crate::hero::HeroClass;
use crate::palette::Palette;
use crate::rng::Rng;
use crate::screen::{self, Screen};
use crate::stats::StatKey;
use crate::world::{CampMode, DT, Phase, World};

/// One unit of intent. The keyboard maps onto this, and so does the script runner, which
/// is why the headless tests can drive the same code a human does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum In {
    Up,
    Down,
    Left,
    Right,
    Enter,
    Esc,
    Tab,
    Space,
    Char(char),
    /// An event with no gameplay meaning: mouse motion, a modifier-only press.
    None,
}

pub struct App {
    pub screen: Screen,
    pub world: Option<World>,
    /// Highlighted class on the select screen; also the class a restart replays.
    pub chosen: usize,
    pub seed: u64,
    pub done: bool,
}

impl App {
    pub fn new(seed: u64, w: usize, h: usize) -> App {
        App {
            screen: Screen::new(w.max(1), h.max(1)),
            world: None,
            chosen: 0,
            seed,
            done: false,
        }
    }

    pub fn start_run(&mut self, class: HeroClass) {
        let mut w = World::new(self.seed, class);
        // Park the cursor on the campfire rather than node 0, which may be anywhere.
        w.cursor = w.map.campfire;
        self.world = Some(w);
    }

    /// A new seed, derived from the old one so a replay stays reproducible.
    pub fn restart(&mut self) {
        let mut r = Rng::new(self.seed ^ 0x9e37_79b9_7f4a_7c15);
        self.seed = r.next_u64();
        self.world = None;
    }

    fn layout(&self) -> screen::Layout {
        screen::layout(self.screen.w, self.screen.h)
    }

    fn project(&self) -> Vec<(usize, usize)> {
        match &self.world {
            Some(w) => screen::project(w, &self.layout()),
            None => Vec::new(),
        }
    }

    // ------------------------------------------------------------------ input

    pub fn press(&mut self, k: In) {
        if k == In::Char('q') {
            self.done = true;
            return;
        }
        if self.world.is_none() {
            self.class_press(k);
            return;
        }
        let phase = self.world.as_ref().expect("world checked above").phase;
        if matches!(phase, Phase::GameOver | Phase::Victory) {
            if k == In::Enter {
                self.restart();
            }
            return;
        }
        let pos = self.project();
        let w = self.world.as_mut().expect("world checked above");
        match phase {
            Phase::Base => camp_press(w, &pos, k),
            Phase::Expedition => expedition_press(w, &pos, k),
            Phase::BoonChoice => boon_press(w, k),
            _ => {}
        }
    }

    fn class_press(&mut self, k: In) {
        let n = HeroClass::ALL.len();
        match k {
            In::Up | In::Left => self.chosen = (self.chosen + n - 1) % n,
            In::Down | In::Right => self.chosen = (self.chosen + 1) % n,
            In::Char('r') => {
                let mut r = Rng::new(self.seed);
                self.seed = r.next_u64();
            }
            In::Enter => {
                let class = HeroClass::ALL[self.chosen.min(n - 1)];
                self.start_run(class);
            }
            _ => {}
        }
    }
}

// ------------------------------------------------------------------ key handling
//
// Free functions rather than methods: they all need the world, and none of them need the
// App, which keeps `press` the only place that borrows both.

fn camp_press(w: &mut World, pos: &[(usize, usize)], k: In) {
    if k == In::Char('e') {
        w.camp = CampMode::Build;
        w.start_expedition();
        return;
    }
    let n = BuildingKey::ALL.len();
    match w.camp {
        CampMode::Build => match k {
            In::Up => w.camp_cursor = (w.camp_cursor + n - 1) % n,
            In::Down => w.camp_cursor = (w.camp_cursor + 1) % n,
            In::Enter => {
                let key = BuildingKey::ALL[w.camp_cursor.min(n - 1)];
                w.build(key);
            }
            In::Char('p') if !w.deck.hand.is_empty() => w.camp = CampMode::Place,
            In::Char('r') => {
                w.camp = CampMode::Rites;
                w.camp_cursor = 0;
            }
            In::Char('e') => w.start_expedition(),
            _ => {}
        },
        CampMode::Place => match k {
            In::Up | In::Down | In::Left | In::Right => {
                let (dx, dy) = direction(k);
                w.cursor = step_cursor(w, pos, w.cursor as usize, dx, dy) as u32;
            }
            In::Tab => {
                let h = w.deck.hand.len();
                if h > 0 {
                    w.selected = (w.selected + 1) % h;
                }
            }
            In::Char(c) if c.is_ascii_digit() && c != '0' => {
                let i = digit(c);
                if i <= w.deck.hand.len() {
                    w.selected = i - 1;
                }
            }
            In::Enter => place_selected(w),
            In::Esc | In::Char('p') => {
                w.camp = CampMode::Build;
                w.camp_cursor = 0;
            }
            _ => {}
        },
        CampMode::Rites => {
            let rites: Vec<_> = w.perks().rituals.iter().copied().collect();
            let count = rites.len();
            match k {
                In::Up if count > 0 => w.camp_cursor = (w.camp_cursor + count - 1) % count,
                In::Down if count > 0 => w.camp_cursor = (w.camp_cursor + 1) % count,
                In::Enter if count > 0 => {
                    let key = rites[w.camp_cursor.min(count - 1)];
                    w.do_ritual(key);
                    w.camp_cursor = 0;
                    w.camp = CampMode::Build;
                }
                In::Esc | In::Char('p') => {
                    w.camp = CampMode::Build;
                    w.camp_cursor = 0;
                }
                _ => {}
            }
        }
    }
}

fn expedition_press(w: &mut World, pos: &[(usize, usize)], k: In) {
    match k {
        In::Up | In::Down | In::Left | In::Right => {
            let (dx, dy) = direction(k);
            w.cursor = step_cursor(w, pos, w.cursor as usize, dx, dy) as u32;
        }
        In::Tab => {
            let h = w.deck.hand.len();
            if h > 0 {
                w.selected = (w.selected + 1) % h;
            }
        }
        In::Char(c) if c.is_ascii_digit() => {
            // In the loop the numbered keys are the ability bar; cards cycle with Tab.
            let i = digit(c);
            if i >= 1 && i <= w.hero.abilities.len() && !w.use_ability(i - 1) {
                w.log("Not ready.", Palette::Grey);
            }
        }
        In::Enter => place_selected(w),
        In::Space => w.paused = !w.paused,
        In::Char('p') => {
            if !w.use_potion() {
                w.log("No potions left.", Palette::Red);
            }
        }
        In::Char('x') => w.end_expedition(false, true),
        _ => {}
    }
}

fn boon_press(w: &mut World, k: In) {
    let pick = match k {
        In::Char(c) if c.is_ascii_digit() => Some(digit(c)),
        In::Enter => Some(1),
        _ => None,
    };
    let Some(i) = pick else { return };
    if i >= 1 {
        if let Some(b) = w.pending_boons.get(i - 1).copied() {
            w.hero.take_boon(b);
            w.log(format!("Boon: {}.", b.name()), Palette::Yellow);
            w.pending_boons.clear();
        }
    }
    if w.pending_boons.is_empty() {
        w.phase = if w.hero.alive() { Phase::Expedition } else { Phase::GameOver };
    }
}

impl App {
    /// Advance the simulation one fixed step. Returns false when nothing moved, so the
    /// front-end can skip a frame that would be pixel-identical to the last one.
    pub fn tick(&mut self) -> bool {
        match self.world.as_mut() {
            Some(w) if w.phase == Phase::Expedition && !w.paused => {
                w.tick(DT);
                true
            }
            _ => false,
        }
    }

    pub fn draw(&mut self) {
        match &self.world {
            Some(w) => screen::render(w, &mut self.screen),
            None => screen::render_class_select(&mut self.screen, self.chosen, self.seed),
        }
    }

    /// The buffer as one ANSI frame: cursor home, then the grid, coloured in runs.
    pub fn frame(&self) -> String {
        let mut s = String::with_capacity(self.screen.w * self.screen.h * 4 + 64);
        s.push_str("\x1b[H");
        for y in 0..self.screen.h {
            let mut run: Option<(Palette, bool)> = None;
            for x in 0..self.screen.w {
                let c = self.screen.get(x, y);
                if run != Some((c.fg, c.bold)) {
                    s.push_str(c.fg.ansi());
                    if c.bold {
                        s.push_str("\x1b[1m");
                    }
                    run = Some((c.fg, c.bold));
                }
                s.push(c.ch);
            }
            if y + 1 < self.screen.h {
                s.push('\n');
            }
        }
        s.push_str("\x1b[0m");
        s
    }
}

// ------------------------------------------------------------------ helpers

fn digit(c: char) -> usize {
    c as usize - '0' as usize
}

fn direction(k: In) -> (i32, i32) {
    match k {
        In::Up => (0, -1),
        In::Down => (0, 1),
        In::Left => (-1, 0),
        In::Right => (1, 0),
        _ => (0, 0),
    }
}

/// Move the board cursor one tile in a direction.
///
/// The board is a graph, not a grid, so an edge is the honest answer -- but every node is
/// a candidate at a cost, which is what makes an arrow still do something at the edge of
/// the map or when the nearest node that way is two edges away.
fn step_cursor(w: &World, pos: &[(usize, usize)], cur: usize, dx: i32, dy: i32) -> usize {
    if dx == 0 && dy == 0 {
        return cur;
    }
    let Some(&(cx, cy)) = pos.get(cur) else {
        return cur;
    };
    let (cx, cy) = (cx as i32, cy as i32);
    let mut best: Option<(i32, usize)> = None;
    for (i, &(x, y)) in pos.iter().enumerate() {
        if i == cur {
            continue;
        }
        let (ex, ey) = (x as i32 - cx, y as i32 - cy);
        let along = if dx != 0 { ex * dx } else { ey * dy };
        if along <= 0 {
            continue;
        }
        let off = if dx != 0 { ey.abs() } else { ex.abs() };
        // Walking an edge is free. Cutting across the map costs, but never more than the
        // honest alternatives, so a cornered cursor still moves.
        let linked = if w.map.has_edge(cur as u32, i as u32) { 0 } else { 6 };
        let cost = along + off * 2 + linked;
        if best.map_or(true, |(b, _)| cost < b) {
            best = Some((cost, i));
        }
    }
    best.map(|(_, i)| i).unwrap_or(cur)
}

/// Place the selected card, then move the cursor somewhere it could go next.
fn place_selected(w: &mut World) {
    let node = w.cursor;
    if node as usize >= w.map.len() {
        w.log("Nothing there.", Palette::Red);
        return;
    }
    match w.place_card(w.selected, node) {
        Ok(()) => {
            let h = w.deck.hand.len();
            if w.selected >= h {
                w.selected = 0;
            }
            w.cursor = next_free_near(w, node);
        }
        Err(e) => w.log(e, Palette::Red),
    }
}

/// Nearest tile that could still take a card.
fn next_free_near(w: &World, from: u32) -> u32 {
    let d = w.dist_from(from);
    let mut best: Option<(i32, u32)> = None;
    for (i, &dist) in d.iter().enumerate() {
        if dist < 0 {
            continue;
        }
        let n = w.map.node(i as u32);
        if n.is_campfire() || n.card().is_some() {
            continue;
        }
        if best.map_or(true, |(b, _)| dist < b) {
            best = Some((dist, i as u32));
        }
    }
    best.map(|(_, n)| n).unwrap_or(from)
}

/// The numbers that say how a run is going. Everything the determinism check and the
/// pacing trace need, and nothing that varies with the shape of the board.
pub fn brief(w: &World) -> String {
    let st = w.hero.stats();
    format!(
        "seed={} phase={:?} day={} lv={} kills={} loops={} bosses={} meter={:.1} hero={} life={} enemies={} bank={} pool={} cards={}",
        w.seed,
        w.phase,
        w.day,
        w.hero.level,
        w.run.kills,
        w.run.loops,
        w.run.bosses,
        w.boss_meter,
        w.hero.node,
        st.get(StatKey::Life),
        w.enemies.iter().filter(|e| e.alive).count(),
        w.bank.summary(),
        w.pool.summary(),
        w.map.card_count(),
    )
}

/// `brief`, plus the board and every living enemy. Verbose on purpose: this is what you
/// read when a run went wrong and the summary is not enough.
pub fn digest(w: &World) -> String {
    let mut s = brief(w);
    for n in w.map.nodes.iter() {
        let _ = write!(s, "|{}{:?}", n.id, n.site);
    }
    for e in w.enemies.iter().filter(|e| e.alive) {
        let _ = write!(s, "|{}@{}{:.2}", e.name, e.node, e.life_frac());
    }
    s
}

// ------------------------------------------------------------------ headless

/// Run `ticks` steps with `keys` pressed on the given tick, then return the world.
pub fn play(seed: u64, class: HeroClass, ticks: u32, keys: &[(u32, In)]) -> World {
    let mut app = App::new(seed, screen::MIN_W, screen::MIN_H);
    app.start_run(class);
    let mut next = 0;
    for t in 0..ticks {
        while next < keys.len() && keys[next].0 <= t {
            app.press(keys[next].1);
            next += 1;
        }
        app.tick();
    }
    app.world.take().expect("a run was started")
}

/// How much life is left before the scripted player stops hunting and walks home.
const RETREAT_AT: f32 = 0.45;

/// The keys a patient player would press. Used by `--headless`, by `--trace`, and by the
/// smoke test, which needs a run to actually happen without a keyboard attached.
pub fn auto_key(w: &World) -> Option<In> {
    match w.phase {
        Phase::Base => match w.camp {
            CampMode::Place if !w.deck.hand.is_empty() => {
                let n = w.map.node(w.cursor);
                if n.is_campfire() || n.card().is_some() {
                    Some(In::Right)
                } else {
                    Some(In::Enter)
                }
            }
            CampMode::Place => Some(In::Esc),
            // Fill half the board before heading out, so the loop has something to give.
            CampMode::Build if !w.deck.hand.is_empty() && w.map.card_count() < w.map.len() / 2 => {
                Some(In::Char('p'))
            }
            CampMode::Build => Some(In::Char('e')),
            CampMode::Rites => Some(In::Esc),
        },
        Phase::Expedition => {
            if w.paused {
                Some(In::Space)
            } else if w.hero.life_frac() < RETREAT_AT {
                // Dying keeps nothing. A walk home from near the campfire keeps everything,
                // so a hero below this line stops hunting and leaves.
                Some(In::Char('x'))
            } else if w.pool.total() > 0 && w.hero.node == w.map.campfire {
                // The loop paid out and the hero is standing on the campfire: bank it.
                Some(In::Char('x'))
            } else {
                None
            }
        }
        Phase::BoonChoice => Some(In::Char('1')),
        Phase::GameOver | Phase::Victory => Some(In::Enter),
        Phase::ClassSelect => None,
    }
}

/// Step a run and print a line every `every` ticks, so pacing can be read instead of
/// guessed. Without a script the same patient player `auto` drives is used, including its
/// habit of restarting after a death, which is what a real session looks like.
pub fn trace(seed: u64, class: HeroClass, ticks: u32, every: u32, script: &[(u32, In)]) {
    let scripted = !script.is_empty();
    let mut app = App::new(seed, screen::MIN_W, screen::MIN_H);
    app.start_run(class);
    let mut next = 0;
    for t in 0..ticks {
        if scripted {
            while next < script.len() && script[next].0 <= t {
                app.press(script[next].1);
                next += 1;
            }
        } else if let Some(w) = app.world.as_ref().and_then(|w| auto_key(w)) {
            app.press(w);
        } else if app.world.is_none() {
            let c = HeroClass::ALL[app.chosen.min(HeroClass::ALL.len() - 1)];
            app.start_run(c);
        }
        if every > 0 && t % every == 0 {
            if let Some(w) = app.world.as_ref() {
                println!("t={t:>6} {}", brief(w));
            }
        }
        app.tick();
    }
    if let Some(w) = app.world.as_ref() {
        println!("{}", digest(w));
    }
}

pub fn auto(seed: u64, class: HeroClass, ticks: u32) -> World {
    let mut app = App::new(seed, screen::MIN_W, screen::MIN_H);
    app.start_run(class);
    for _ in 0..ticks {
        if let Some(w) = app.world.as_ref() {
            if let Some(k) = auto_key(w) {
                app.press(k);
            }
        } else {
            // A finished run restarts itself, so the smoke test keeps exercising the loop.
            let class = HeroClass::ALL[app.chosen.min(HeroClass::ALL.len() - 1)];
            app.start_run(class);
        }
        app.tick();
    }
    app.world.take().expect("a run was started")
}

// ------------------------------------------------------------------ terminal

pub fn run(seed: u64) -> io::Result<()> {
    terminal::enable_raw_mode()?;
    let mut out = io::stdout();
    let result = (|| -> io::Result<()> {
        execute!(out, terminal::EnterAlternateScreen, cursor::Hide)?;
        let r = loop_until_quit(&mut out, seed);
        execute!(out, cursor::Show, terminal::LeaveAlternateScreen)?;
        r
    })();
    terminal::disable_raw_mode()?;
    result
}

fn loop_until_quit(out: &mut impl Write, seed: u64) -> io::Result<()> {
    let (cw, ch) = terminal::size()?;
    let mut app = App::new(seed, cw as usize, ch as usize);
    let mut last = Instant::now();
    let mut acc = 0.0f32;
    let mut dirty = true;
    let mut probe = Instant::now();
    while !app.done {
        if event::poll(Duration::from_millis(4))? {
            match event::read()? {
                Event::Key(k) if k.kind == KeyEventKind::Press => {
                    app.press(map_key(&k));
                    dirty = true;
                }
                Event::Resize(w, h) => {
                    app.screen.resize(w as usize, h as usize);
                    dirty = true;
                }
                _ => {}
            }
        }
        // Fixed timestep, with a ceiling so a stall cannot turn into a death spiral of
        // catch-up ticks when the process gets its CPU back.
        let now = Instant::now();
        acc += now.duration_since(last).as_secs_f32();
        last = now;
        let mut stepped = false;
        while acc >= DT {
            acc -= DT;
            stepped |= app.tick();
            if acc > DT * 4.0 {
                acc = 0.0;
                break;
            }
        }
        if stepped {
            dirty = true;
        }
        // Terminals do not always deliver a resize event; check anyway, twice a second.
        if probe.elapsed() > Duration::from_millis(500) {
            probe = Instant::now();
            let (w, h) = terminal::size()?;
            if w as usize != app.screen.w || h as usize != app.screen.h {
                app.screen.resize(w as usize, h as usize);
                dirty = true;
            }
        }
        if dirty {
            app.draw();
            out.write_all(app.frame().as_bytes())?;
            out.flush()?;
            dirty = false;
        }
    }
    Ok(())
}

fn map_key(k: &KeyEvent) -> In {
    if k.modifiers.contains(KeyModifiers::CONTROL) || k.modifiers.contains(KeyModifiers::ALT) {
        return In::None;
    }
    match k.code {
        KeyCode::Up => In::Up,
        KeyCode::Down => In::Down,
        KeyCode::Left => In::Left,
        KeyCode::Right => In::Right,
        KeyCode::Enter => In::Enter,
        KeyCode::Esc => In::Esc,
        KeyCode::Tab | KeyCode::BackTab => In::Tab,
        KeyCode::Char(' ') => In::Space,
        KeyCode::Char(c) => In::Char(c.to_ascii_lowercase()),
        _ => In::None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn camp() -> World {
        let mut w = World::new(7, HeroClass::Warrior);
        w.cursor = w.map.campfire;
        w.deck.gain_many(&[crate::cards::CardKind::ALL[0], crate::cards::CardKind::ALL[1]]);
        w.deck.draw_to(3, &mut Rng::new(1));
        w
    }

    fn press_app(w: World, keys: &[In]) -> World {
        let mut app = App::new(7, 80, 24);
        app.world = Some(w);
        for k in keys {
            app.press(*k);
        }
        app.world.take().expect("a run")
    }

    fn first_free(w: &World) -> u32 {
        (0..w.map.len() as u32)
            .find(|n| {
                let node = w.map.node(*n);
                !node.is_campfire() && node.card().is_none()
            })
            .expect("an empty tile")
    }

    /// The arrow keys belong to the map cursor only in Place mode - at Build the same
    /// keys drive the building list - so this parks the world in Place and keeps walking
    /// until there is genuinely nothing further right.
    #[test]
    fn arrows_walk_the_cursor_along_edges() {
        let mut base = camp();
        base.camp = CampMode::Place;
        let mut app = App::new(7, 80, 24);
        app.world = Some(base);
        for _ in 0..64 {
            let cur = {
                let w = app.world.as_ref().expect("a run");
                w.cursor as usize
            };
            let pos = app.project();
            let col = pos[cur].0;
            let room = pos.iter().any(|&(_, c)| c > col);
            if !room {
                break; // the honest answer at the right-hand edge
            }
            app.press(In::Right);
            let w = app.world.as_ref().expect("a run");
            let next = w.cursor as usize;
            assert_ne!(cur, next, "the cursor stopped answering the arrow key");
            assert!(pos[next].0 > col, "Right walked the cursor backwards");
        }
    }

    /// At Build, up/down are the building list, and it has to wrap both ways.
    #[test]
    fn build_arrows_walk_the_building_list() {
        let mut app = App::new(7, 80, 24);
        app.world = Some(camp());
        let n = BuildingKey::ALL.len();
        for i in 0..n {
            assert_eq!(app.world.as_ref().unwrap().camp_cursor, i);
            app.press(In::Down);
        }
        assert_eq!(app.world.as_ref().unwrap().camp_cursor, 0, "the list did not wrap");
    }

    #[test]
    fn camp_modes_place_a_card_and_return() {
        let mut w = camp();
        let target = first_free(&w);
        // Park the cursor on the tile we mean to fill, then place onto it.
        w.cursor = target;
        let mut app = App::new(7, 80, 24);
        app.world = Some(w);
        app.press(In::Char('p'));
        assert_eq!(app.world.as_ref().unwrap().camp, CampMode::Place);
        app.press(In::Enter);
        let w = app.world.as_ref().unwrap();
        assert_eq!(w.map.node(target).kind().is_some(), true, "card did not land");
        assert_eq!(w.run.cards_placed, 1);
        app.press(In::Esc);
        assert_eq!(app.world.as_ref().unwrap().camp, CampMode::Build);
    }

    #[test]
    fn expedition_starts_from_camp_and_retreates() {
        let w = press_app(camp(), &[In::Char('e')]);
        assert_eq!(w.phase, Phase::Expedition);
        let w = press_app(w, &[In::Char('x')]);
        assert!(matches!(w.phase, Phase::Base | Phase::GameOver));
    }

    #[test]
    fn a_boon_resumes_the_loop() {
        let mut w = camp();
        w.phase = Phase::BoonChoice;
        w.pending_boons = crate::hero::roll_boons(&mut Rng::new(3), HeroClass::Warrior, &[]);
        assert!(!w.pending_boons.is_empty(), "no boons rolled");
        let before = w.hero.boons_taken().len();
        let w = press_app(w, &[In::Char('1')]);
        assert_eq!(w.hero.boons_taken().len(), before + 1);
        assert!(w.pending_boons.is_empty(), "boons left on the table");
        assert_eq!(w.phase, Phase::Expedition);
    }

    #[test]
    fn the_same_seed_plays_the_same_way() {
        let keys = [(0u32, In::Char('e')), (50, In::Enter), (400, In::Char('x'))];
        let a = play(1234, HeroClass::Warrior, 900, &keys);
        let b = play(1234, HeroClass::Warrior, 900, &keys);
        assert_eq!(digest(&a), digest(&b));
    }

    #[test]
    fn a_long_auto_run_survives() {
        let w = auto(4242, HeroClass::Rogue, 40_000);
        assert!(
            w.run.kills > 0 || w.run.loops > 0 || w.run.cards_placed > 0,
            "forty thousand ticks and nothing happened: {}",
            digest(&w)
        );
    }
}
