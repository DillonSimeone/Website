//! RustyHeroWalker — a systems-driven loop-crawler.
//!
//! Architecture note: every source of power (card auras, item affixes, base
//! perks, boss phases, statuses) funnels into one `Mods` bag over one `StatKey`
//! space, so nothing downstream needs to know where a bonus came from.
//!
//! Everything below is the entry point: flags in, front-end out.

use std::process::ExitCode;

use crate::hero::HeroClass;
use crate::tui::In;

mod atlas;
mod base;
mod cards;
mod enemies;
mod gui;
mod hero;
mod items;
mod map;
mod palette;
mod res;
mod rng;
mod screen;
mod stats;
mod tui;
mod world;

/// A run with no seed given starts here, so the same first day is always the first day.
const DEFAULT_SEED: u64 = 20_261_204;
const DEFAULT_TICKS: u32 = 60_000;

const HELP: &str = "\
rustyhero — walk the loop, place the world, survive the night.

Usage:
  rustyhero                     play, in the terminal
  rustyhero --gui               play in a window: drag cards onto the map
  rustyhero --screenshot <png>  render one GUI frame (Warrior, loop loaded) to a PNG and exit
  rustyhero --headless [opts]   run without a terminal and print the result
  rustyhero --help              this text

Options:
  --seed <n>        world seed (default 20261204)
  --class <name>    warrior | necromancer | rogue (default warrior)
  --ticks <n>       headless step budget (default 60000, ~10 in-game minutes)
  --script <s>      headless input: e@0,space@120,1@400  (key@tick; no tick means 0)
  --trace <n>       headless: print a summary line every n ticks

Keys:
  camp    arrows choose | Enter build | p place cards | r rites | e begin the loop | q quit
  loop    arrows cursor | Tab card | Enter place | space pause | 1-3 abilities | p potion | x return to camp
  level   1-3 take a boon

Window:
  drag a card onto a tile to place it | click a tile to move the cursor
  C character sheet | H how-to-play | the NEXT panel always says what to do now
";

fn main() -> ExitCode {
    match run(std::env::args().skip(1).collect()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(msg) => {
            eprintln!("{msg}");
            ExitCode::from(2)
        }
    }
}

fn run(args: Vec<String>) -> Result<(), String> {
    let mut seed = DEFAULT_SEED;
    let mut class = HeroClass::Warrior;
    let mut ticks = DEFAULT_TICKS;
    let mut script: Vec<(u32, In)> = Vec::new();
    let mut trace_every = 0;
    let mut headless = false;
    let mut gui = false;
    let mut screenshot: Option<String> = None;

    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "-h" | "--help" => {
                print!("{HELP}");
                return Ok(());
            }
            "--headless" => headless = true,
            "--gui" => gui = true,
            "--screenshot" => screenshot = Some(value(&args, &mut i, "--screenshot")?),
            "--trace" => trace_every = value(&args, &mut i, "--trace")?.parse().map_err(bad)?,
            "--seed" => seed = value(&args, &mut i, "--seed")?.parse().map_err(bad)?,
            "--ticks" => ticks = value(&args, &mut i, "--ticks")?.parse().map_err(bad)?,
            "--class" => {
                let name = value(&args, &mut i, "--class")?;
                class = HeroClass::ALL
                    .iter()
                    .copied()
                    .find(|c| c.name().eq_ignore_ascii_case(&name))
                    .ok_or_else(|| {
                        format!(
                            "unknown class '{name}'; try {}",
                            HeroClass::ALL
                                .iter()
                                .map(|c| c.name())
                                .collect::<Vec<_>>()
                                .join(", ")
                        )
                    })?;
            }
            "--script" => script = parse_script(&value(&args, &mut i, "--script")?)?,
            other => return Err(format!("unknown flag '{other}' (try --help)")),
        }
        i += 1;
    }

    if headless {
        if trace_every > 0 {
            tui::trace(seed, class, ticks, trace_every, &script);
            return Ok(());
        }
        // A script drives an exact run; without one, the front-end plays its own.
        let world = if script.is_empty() {
            tui::auto(seed, class, ticks)
        } else {
            tui::play(seed, class, ticks, &script)
        };
        println!("{}", tui::digest(&world));
        return Ok(());
    }

    if let Some(path) = screenshot {
        gui::screenshot(seed, class, path);
        return Ok(());
    }

    // The window blocks for the whole session, so there is nothing left to report and no
    // error to carry back to `main`.
    if gui {
        gui::launch(seed);
        return Ok(());
    }

    tui::run(seed).map_err(|e| format!("terminal: {e}"))
}

/// The argument following a flag, or an error that says which flag wanted it.
fn value(args: &[String], i: &mut usize, name: &str) -> Result<String, String> {
    let v = args
        .get(*i + 1)
        .cloned()
        .ok_or_else(|| format!("{name} needs a value"))?;
    *i += 1;
    Ok(v)
}

fn bad<E: std::fmt::Display>(e: E) -> String {
    format!("{e}")
}

/// `e@10,space@20,1` — a key, optionally on a tick.
fn parse_script(s: &str) -> Result<Vec<(u32, In)>, String> {
    let mut out = Vec::new();
    for token in s.split(',').map(str::trim).filter(|t| !t.is_empty()) {
        let (key, tick) = match token.split_once('@') {
            Some((k, t)) => (k.trim(), t.trim().parse::<u32>().map_err(|e| bad(e))?),
            None => (token, 0),
        };
        out.push((tick, parse_key(key)?));
    }
    Ok(out)
}

fn parse_key(key: &str) -> Result<In, String> {
    let k = match key.to_ascii_lowercase().as_str() {
        "up" => In::Up,
        "down" => In::Down,
        "left" => In::Left,
        "right" => In::Right,
        "enter" => In::Enter,
        "esc" | "escape" => In::Esc,
        "tab" => In::Tab,
        "space" => In::Space,
        other => {
            let mut chars = other.chars();
            match (chars.next(), chars.next()) {
                (Some(c), None) => In::Char(c),
                _ => return Err(format!("unknown script key '{key}'")),
            }
        }
    };
    Ok(k)
}
