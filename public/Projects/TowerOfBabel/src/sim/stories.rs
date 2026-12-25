//! Story-programming system — Single Source of Truth for Story Fragments & compilation.

use crate::sim::book_specs::BookTypeId;
use crate::sim::rng::Mulberry32;
use crate::sim::towers::TowerTypeId;

pub const MAX_STORY_BAG: usize = 16;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum StoryArchId {
    SwellingEmber,
    TwinFootnote,
    LeadBookmark,
    FeverishScribe,
    AbyssalMargin,
    MonolithVerse,
    DelugePsalm,
    StickyAppendix,
}

#[derive(Debug, Clone, Copy)]
pub struct StoryMods {
    pub dmg_mult: f32,
    pub range_mult: f32,
    pub rate_mult: f32,
    pub kb_mult: f32,
    pub dart_weight_mult: f32,
    pub extra_shots: u32,
    pub ammo_delta: i32,
    pub force_mag: Option<u32>,
    pub upward_boost: f32,
    pub aoe_radius: f32,
    pub swell_explode: bool,
    pub ignite: bool,
    pub splash_water: bool,
    pub apply_glue: bool,
    pub grant_anti_air: bool,
}

impl Default for StoryMods {
    fn default() -> Self {
        Self {
            dmg_mult: 1.0,
            range_mult: 1.0,
            rate_mult: 1.0,
            kb_mult: 1.0,
            dart_weight_mult: 1.0,
            extra_shots: 0,
            ammo_delta: 0,
            force_mag: None,
            upward_boost: 0.0,
            aoe_radius: 0.0,
            swell_explode: false,
            ignite: false,
            splash_water: false,
            apply_glue: false,
            grant_anti_air: false,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct StoryFragment {
    pub uid: u32,
    pub arch_id: StoryArchId,
    pub title: &'static str,
    pub snippet: &'static str,
    pub color_hex: u32,
    pub cost: u32,
    pub compat_label: &'static str,
    pub mods: StoryMods,
}

pub const ALL_ARCHETYPES: [StoryArchId; 8] = [
    StoryArchId::SwellingEmber,
    StoryArchId::TwinFootnote,
    StoryArchId::LeadBookmark,
    StoryArchId::FeverishScribe,
    StoryArchId::AbyssalMargin,
    StoryArchId::MonolithVerse,
    StoryArchId::DelugePsalm,
    StoryArchId::StickyAppendix,
];

pub fn is_story_compatible(arch_id: StoryArchId, tower: TowerTypeId) -> bool {
    if tower == TowerTypeId::Relay {
        return false;
    }
    match arch_id {
        StoryArchId::SwellingEmber => matches!(
            tower,
            TowerTypeId::Catalog
                | TowerTypeId::Bookshelf
                | TowerTypeId::Press
                | TowerTypeId::Inkwell
                | TowerTypeId::Glue
        ),
        StoryArchId::TwinFootnote => {
            matches!(
                tower,
                TowerTypeId::Catalog | TowerTypeId::Inkwell | TowerTypeId::Glue
            )
        }
        StoryArchId::LeadBookmark => tower == TowerTypeId::Catalog,
        StoryArchId::FeverishScribe | StoryArchId::MonolithVerse | StoryArchId::StickyAppendix => {
            true
        }
        StoryArchId::AbyssalMargin => matches!(
            tower,
            TowerTypeId::Catalog
                | TowerTypeId::Bookshelf
                | TowerTypeId::Press
                | TowerTypeId::Inkwell
        ),
        StoryArchId::DelugePsalm => tower != TowerTypeId::Lamp,
    }
}

pub fn generate_story_fragment(
    next_uid: &mut u32,
    rng: &mut Mulberry32,
    source_book: Option<BookTypeId>,
) -> StoryFragment {
    let arch_id = if let Some(b) = source_book.filter(|_| rng.next_f32() < 0.55) {
        let pool: &[StoryArchId] = match b {
            BookTypeId::Crimson => &[StoryArchId::SwellingEmber, StoryArchId::FeverishScribe],
            BookTypeId::Cobalt => &[StoryArchId::LeadBookmark, StoryArchId::MonolithVerse],
            BookTypeId::Emerald => &[StoryArchId::DelugePsalm, StoryArchId::StickyAppendix],
            BookTypeId::Violet => &[StoryArchId::MonolithVerse, StoryArchId::AbyssalMargin],
            BookTypeId::Amber => &[StoryArchId::TwinFootnote, StoryArchId::SwellingEmber],
            BookTypeId::Obsidian => &[
                StoryArchId::SwellingEmber,
                StoryArchId::AbyssalMargin,
                StoryArchId::LeadBookmark,
            ],
            BookTypeId::Chapbook => &ALL_ARCHETYPES,
        };
        pool[rng.range_usize(pool.len())]
    } else {
        ALL_ARCHETYPES[rng.range_usize(ALL_ARCHETYPES.len())]
    };

    roll_verse(next_uid, rng, arch_id)
}

pub fn roll_verse(next_uid: &mut u32, rng: &mut Mulberry32, arch_id: StoryArchId) -> StoryFragment {
    let uid = *next_uid;
    *next_uid += 1;
    let cost_scale = 0.88 + rng.next_f32() * 0.28;

    match arch_id {
        StoryArchId::SwellingEmber => {
            let dmg = 1.45 + rng.next_f32() * 0.45;
            let rate = 0.42 + rng.next_f32() * 0.14;
            StoryFragment {
                uid,
                arch_id,
                title: "The Ember That Swelled",
                snippet:
                    "\"...and the bookmark ballooned into a sun, scorching every spine nearby...\"",
                color_hex: 0xff7b3b,
                cost: (55.0 * cost_scale).round() as u32,
                compat_label: "Projectile & Slam Towers",
                mods: StoryMods {
                    dmg_mult: dmg,
                    rate_mult: rate,
                    kb_mult: 1.55,
                    force_mag: Some(1),
                    swell_explode: true,
                    ignite: true,
                    aoe_radius: 2.7,
                    ..StoryMods::default()
                },
            }
        }
        StoryArchId::TwinFootnote => {
            let extra = if rng.next_f32() < 0.35 { 2 } else { 1 };
            let dmg = 0.68 + rng.next_f32() * 0.14;
            StoryFragment {
                uid,
                arch_id,
                title: "The Twin Footnote",
                snippet: "\"...each sentence forked into two unruly clauses...\"",
                color_hex: 0x6ec4ff,
                cost: (65.0 * cost_scale).round() as u32,
                compat_label: "Bookmark, Inkwell & Glue",
                mods: StoryMods {
                    extra_shots: extra,
                    dmg_mult: dmg,
                    range_mult: 1.15,
                    ammo_delta: 2,
                    ..StoryMods::default()
                },
            }
        }
        StoryArchId::LeadBookmark => {
            let kb = 1.6 + rng.next_f32() * 0.55;
            let wt = 2.0 + rng.next_f32();
            StoryFragment {
                uid,
                arch_id,
                title: "Heavy Lead Bookmark",
                snippet: "\"...cast in foundry lead, every spinning bookmark pinned its prey to the cobbles...\"",
                color_hex: 0xa8b5c7,
                cost: (50.0 * cost_scale).round() as u32,
                compat_label: "Bookmark Tower Only",
                mods: StoryMods {
                    kb_mult: kb,
                    dart_weight_mult: wt,
                    rate_mult: 0.78,
                    dmg_mult: 1.18,
                    ..StoryMods::default()
                },
            }
        }
        StoryArchId::FeverishScribe => {
            let rate = 1.55 + rng.next_f32() * 0.45;
            let mag = 3 + rng.range_usize(4) as i32;
            StoryFragment {
                uid,
                arch_id,
                title: "The Feverish Scribe",
                snippet:
                    "\"...ink flew faster than thought, emptying the shelf in a heartbeat...\"",
                color_hex: 0xf7d154,
                cost: (60.0 * cost_scale).round() as u32,
                compat_label: "All Combat Towers",
                mods: StoryMods {
                    rate_mult: rate,
                    ammo_delta: mag,
                    dmg_mult: 0.76,
                    range_mult: 0.88,
                    ..StoryMods::default()
                },
            }
        }
        StoryArchId::AbyssalMargin => {
            let kb = 1.9 + rng.next_f32() * 0.6;
            StoryFragment {
                uid,
                arch_id,
                title: "Hymn of the Abyss",
                snippet:
                    "\"...and the wind caught their covers, hurling them past the earth's rim...\"",
                color_hex: 0x6ff2d1,
                cost: (70.0 * cost_scale).round() as u32,
                compat_label: "Knockback & Impact Towers",
                mods: StoryMods {
                    kb_mult: kb,
                    upward_boost: 2.2,
                    dmg_mult: 0.80,
                    ammo_delta: -2,
                    ..StoryMods::default()
                },
            }
        }
        StoryArchId::MonolithVerse => {
            let rng_m = 1.32 + rng.next_f32() * 0.28;
            let dmg = 1.35 + rng.next_f32() * 0.3;
            StoryFragment {
                uid,
                arch_id,
                title: "Verse of the Spire",
                snippet: "\"...from the highest gallery, no runaway pamphlet could hide...\"",
                color_hex: 0xc98aff,
                cost: (65.0 * cost_scale).round() as u32,
                compat_label: "All Combat Towers",
                mods: StoryMods {
                    range_mult: rng_m,
                    dmg_mult: dmg,
                    rate_mult: 0.72,
                    grant_anti_air: true,
                    ..StoryMods::default()
                },
            }
        }
        StoryArchId::DelugePsalm => StoryFragment {
            uid,
            arch_id,
            title: "Psalm of the Deluge",
            snippet: "\"...every strike burst a hidden spring, drenching the road in ink...\"",
            color_hex: 0x4ea8ff,
            cost: (55.0 * cost_scale).round() as u32,
            compat_label: "Non-Lamp Towers",
            mods: StoryMods {
                splash_water: true,
                range_mult: 0.90,
                ammo_delta: 2,
                kb_mult: 1.2,
                ..StoryMods::default()
            },
        },
        StoryArchId::StickyAppendix => StoryFragment {
            uid,
            arch_id,
            title: "The Sticky Appendix",
            snippet: "\"...amber glue seeped from the spine, fusing rivals together...\"",
            color_hex: 0xe5d963,
            cost: (50.0 * cost_scale).round() as u32,
            compat_label: "All Combat Towers",
            mods: StoryMods {
                apply_glue: true,
                dmg_mult: 0.88,
                range_mult: 1.15,
                ..StoryMods::default()
            },
        },
    }
}

pub const VERSE_PARTS: [&str; 5] = ["Base", "Mechanism", "Crown", "Margin", "Seal"];
pub const SOCKET_EFFECT: [&str; 5] = [
    "+12% push",
    "+10% rate",
    "+8% range",
    "+9% damage",
    "+12% rate",
];
pub const INK_LIMIT: u32 = 7;
pub type Verses = [Option<StoryFragment>; 5];

pub fn effect(v: StoryFragment) -> String {
    use StoryArchId::*;
    let m = v.mods;
    match v.arch_id {
        SwellingEmber => "Burst · single shot".into(),
        TwinFootnote => format!("+{} shots", m.extra_shots),
        LeadBookmark => format!("+{:.0}% push", (m.kb_mult - 1.) * 100.),
        FeverishScribe => format!("+{:.0}% rate", (m.rate_mult - 1.) * 100.),
        AbyssalMargin => format!("+{:.0}% push", (m.kb_mult - 1.) * 100.),
        MonolithVerse => format!("Air · +{:.0}% range", (m.range_mult - 1.) * 100.),
        DelugePsalm => "Drench on hit".into(),
        StickyAppendix => "Glue on hit".into(),
    }
}

pub fn fitting(slot: usize, id: StoryArchId) -> String {
    let family = [
        "Cinder", "Forked", "Iron", "Sun", "Void", "Jade", "Tide", "Resin",
    ][id as usize];
    let socket = ["feet", "drive", "crown", "wings", "star"][slot];
    format!("{family} {socket}")
}

pub fn siphon(slots: &Verses) -> bool {
    slots[0].is_some_and(|v| v.arch_id == StoryArchId::DelugePsalm)
}

// The first three verses form a chassis. Margin and seal can still extend its links.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Blueprint {
    Furnace,
    Watchtower,
    Volley,
}

pub fn blueprint(slots: &Verses) -> Option<Blueprint> {
    use StoryArchId::*;
    match slots.map(|v| v.map(|s| s.arch_id)) {
        [Some(DelugePsalm), Some(StickyAppendix), Some(SwellingEmber), ..] => {
            Some(Blueprint::Furnace)
        }
        [Some(MonolithVerse), Some(FeverishScribe), Some(AbyssalMargin), ..] => {
            Some(Blueprint::Watchtower)
        }
        [Some(LeadBookmark), Some(TwinFootnote), Some(StickyAppendix), ..] => {
            Some(Blueprint::Volley)
        }
        _ => None,
    }
}

pub fn chassis(slots: &Verses) -> Option<&'static str> {
    Some(match blueprint(slots)? {
        Blueprint::Furnace => "Black furnace · double siphon damage bonus",
        Blueprint::Watchtower => "Watchtower · +25% range, siphon within 10 m",
        Blueprint::Volley => "Barbed volley · one more projectile",
    })
}

pub fn ink(id: StoryArchId) -> u32 {
    use StoryArchId::*;
    match id {
        SwellingEmber | TwinFootnote | MonolithVerse => 3,
        FeverishScribe | LeadBookmark => 2,
        _ => 1,
    }
}
pub fn ink_used(slots: &Verses) -> u32 {
    slots.iter().flatten().map(|s| ink(s.arch_id)).sum()
}
pub fn fits(slots: &Verses, i: usize, st: StoryFragment) -> bool {
    let mut next = *slots;
    if i >= slots.len() {
        return false;
    }
    next[i] = Some(st);
    ink_used(&next) <= INK_LIMIT
        && next
            .iter()
            .flatten()
            .filter(|s| s.arch_id == st.arch_id)
            .count()
            == 1
}
pub fn refrain(a: StoryArchId, b: StoryArchId) -> Option<&'static str> {
    use StoryArchId::*;
    match (a, b) {
        (DelugePsalm, StickyAppendix) => Some("Paper pulp · +45% knockback"),
        (AbyssalMargin, SwellingEmber) => Some("Falling star · +30% damage"),
        (LeadBookmark, TwinFootnote) => Some("Iron twins · +20% range"),
        (FeverishScribe, MonolithVerse) => Some("Quickstone · +25% rate"),
        _ => None,
    }
}
pub fn compile_tower_stories(slots: &Verses) -> StoryMods {
    let mut out = StoryMods::default();
    match blueprint(slots) {
        Some(Blueprint::Watchtower) => out.range_mult *= 1.25,
        Some(Blueprint::Volley) => out.extra_shots += 1,
        _ => {}
    }
    for (i, st) in slots.iter().enumerate() {
        if st.is_none() {
            continue;
        }
        match i {
            0 => out.kb_mult *= 1.12,
            1 => out.rate_mult *= 1.10,
            2 => out.range_mult *= 1.08,
            3 => out.dmg_mult *= 1.09,
            _ => out.rate_mult *= 1.12,
        }
    }
    for pair in slots.windows(2) {
        if let [Some(a), Some(b)] = pair {
            if refrain(a.arch_id, b.arch_id).is_some() {
                match a.arch_id {
                    StoryArchId::DelugePsalm => out.kb_mult *= 1.45,
                    StoryArchId::AbyssalMargin => out.dmg_mult *= 1.30,
                    StoryArchId::LeadBookmark => out.range_mult *= 1.20,
                    _ => out.rate_mult *= 1.25,
                }
            }
        }
    }
    for slot in slots {
        let Some(story) = slot else { continue };
        let m = story.mods;
        out.dmg_mult *= m.dmg_mult;
        out.range_mult *= m.range_mult;
        out.rate_mult *= m.rate_mult;
        out.kb_mult *= m.kb_mult;
        out.dart_weight_mult *= m.dart_weight_mult;
        out.extra_shots += m.extra_shots;
        out.ammo_delta += m.ammo_delta;
        if let Some(fm) = m.force_mag {
            out.force_mag = Some(match out.force_mag {
                Some(prev) => prev.min(fm),
                None => fm,
            });
        }
        out.upward_boost += m.upward_boost;
        out.aoe_radius = out.aoe_radius.max(m.aoe_radius);
        out.swell_explode |= m.swell_explode;
        out.ignite |= m.ignite;
        out.splash_water |= m.splash_water;
        out.apply_glue |= m.apply_glue;
        out.grant_anti_air |= m.grant_anti_air;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use StoryArchId::*;
    fn verse(arch_id: StoryArchId) -> StoryFragment {
        StoryFragment {
            arch_id,
            mods: StoryMods::default(),
            ..generate_story_fragment(&mut 0, &mut Mulberry32::new(1), None)
        }
    }
    #[test]
    fn blueprints_depend_on_order_and_allow_extensions() {
        let mut slots = [
            Some(verse(LeadBookmark)),
            Some(verse(TwinFootnote)),
            Some(verse(StickyAppendix)),
            Some(verse(AbyssalMargin)),
            None,
        ];
        assert_eq!(ink_used(&slots), INK_LIMIT);
        assert_eq!(compile_tower_stories(&slots).extra_shots, 1);
        slots.swap(1, 2);
        assert_eq!(compile_tower_stories(&slots).extra_shots, 0);
        let watch = [
            Some(verse(MonolithVerse)),
            Some(verse(FeverishScribe)),
            Some(verse(AbyssalMargin)),
            None,
            None,
        ];
        assert_eq!(blueprint(&watch), Some(Blueprint::Watchtower));
        assert!((compile_tower_stories(&watch).range_mult - 1.35).abs() < 0.001);
    }
    #[test]
    fn ink_and_order_matter() {
        let mut slots = [
            Some(verse(DelugePsalm)),
            Some(verse(StickyAppendix)),
            None,
            None,
            None,
        ];
        assert_eq!(compile_tower_stories(&slots).kb_mult, 1.12 * 1.45);
        slots.swap(0, 1);
        assert_eq!(compile_tower_stories(&slots).kb_mult, 1.12);
        assert!(!fits(&slots, 2, verse(DelugePsalm)));
        slots[2] = Some(verse(TwinFootnote));
        assert!(!fits(&slots, 3, verse(SwellingEmber)));
        assert!(fits(&slots, 3, verse(LeadBookmark)));
    }
}
