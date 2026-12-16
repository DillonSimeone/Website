#![allow(dead_code)]
//! Stats, status effects and the damage pipeline.
//!
//! Every system in the game ultimately talks through this file: a card, a building,
//! a boss phase and an enemy's fire resistance all reduce to the same thing - a bag of
//! [`Mods`] applied to a [`Stats`] block. That is what makes the interactions
//! compositional instead of a pile of special cases.

// ---------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum StatKey {
    Str,
    Agi,
    Int,
    Attack,
    Defense,
    Armor,
    Block,
    Crit,
    CritMult,
    Dodge,
    Haste,
    Life,
    LifeMax,
    Regen,
    Mana,
    ManaMax,
    ManaRegen,
    Speed,
    Lifesteal,
    Thorns,
    Reduction,
    Healing,
    Range,
    Accuracy,
    FireRes,
    ColdRes,
    PoisonRes,
    MagicRes,
}

pub const STAT_N: usize = 28;

impl StatKey {
    pub const ALL: [StatKey; STAT_N] = [
        StatKey::Str,
        StatKey::Agi,
        StatKey::Int,
        StatKey::Attack,
        StatKey::Defense,
        StatKey::Armor,
        StatKey::Block,
        StatKey::Crit,
        StatKey::CritMult,
        StatKey::Dodge,
        StatKey::Haste,
        StatKey::Life,
        StatKey::LifeMax,
        StatKey::Regen,
        StatKey::Mana,
        StatKey::ManaMax,
        StatKey::ManaRegen,
        StatKey::Speed,
        StatKey::Lifesteal,
        StatKey::Thorns,
        StatKey::Reduction,
        StatKey::Healing,
        StatKey::Range,
        StatKey::Accuracy,
        StatKey::FireRes,
        StatKey::ColdRes,
        StatKey::PoisonRes,
        StatKey::MagicRes,
    ];

    #[inline]
    pub fn idx(self) -> usize {
        self as usize
    }

    pub fn name(self) -> &'static str {
        use StatKey::*;
        match self {
            Str => "STR",
            Agi => "AGI",
            Int => "INT",
            Attack => "ATK",
            Defense => "DEF",
            Armor => "ARM",
            Block => "BLK",
            Crit => "CRT",
            CritMult => "CRMD",
            Dodge => "DGE",
            Haste => "HST",
            Life => "HP",
            LifeMax => "HPMAX",
            Regen => "REGEN",
            Mana => "MANA",
            ManaMax => "MANAMAX",
            ManaRegen => "MANAREGEN",
            Speed => "SPD",
            Lifesteal => "LEECH",
            Thorns => "THORN",
            Reduction => "RED",
            Healing => "HEAL",
            Range => "RNG",
            Accuracy => "ACC",
            FireRes => "FRES",
            ColdRes => "CRES",
            PoisonRes => "PRES",
            MagicRes => "MRES",
        }
    }

    /// Stats expressed as percentages get clamped to sane bands after all mods.
    pub fn clamp(self, v: i32) -> i32 {
        use StatKey::*;
        match self {
            Crit => v.clamp(0, 100),
            CritMult => v.clamp(0, 400),
            Dodge => v.clamp(-50, 85),
            Block => v.clamp(0, 85),
            Haste => v.clamp(-90, 400),
            Speed => v.clamp(-90, 400),
            Reduction => v.clamp(-50, 90),
            Lifesteal => v.clamp(0, 100),
            Accuracy => v.clamp(-100, 100),
            FireRes | ColdRes | PoisonRes | MagicRes => v.clamp(-100, 90),
            _ => v,
        }
    }

    /// Stats that are naturally per-second rates rather than integers.
    pub fn is_rate(self) -> bool {
        matches!(self, StatKey::Regen | StatKey::ManaRegen)
    }
}

/// A flat integer stat block. Percent-like stats are stored as whole percents so the
/// whole game stays integer except for a few deliberate floats.
#[derive(Clone, Copy, Debug)]
pub struct Stats(pub [i32; STAT_N]);

impl Default for Stats {
    fn default() -> Self {
        Stats([0; STAT_N])
    }
}

impl Stats {
    pub fn new() -> Self {
        Stats::default()
    }

    #[inline]
    pub fn get(&self, k: StatKey) -> i32 {
        self.0[k.idx()]
    }

    #[inline]
    pub fn set(&mut self, k: StatKey, v: i32) {
        self.0[k.idx()] = k.clamp(v);
    }

    #[inline]
    pub fn add(&mut self, k: StatKey, v: i32) {
        self.set(k, self.get(k) + v);
    }

    pub fn clamp_all(&mut self) {
        for k in StatKey::ALL {
            self.0[k.idx()] = k.clamp(self.0[k.idx()]);
        }
    }

    /// Clamp *current* resources to their maximums (called after any LifeMax change).
    pub fn reconcile(&mut self) {
        let mx = self.get(StatKey::LifeMax);
        if self.get(StatKey::Life) > mx {
            self.set(StatKey::Life, mx);
        }
        let mm = self.get(StatKey::ManaMax);
        if self.get(StatKey::Mana) > mm {
            self.set(StatKey::Mana, mm);
        }
    }

    pub fn life_frac(&self) -> f32 {
        let mx = self.get(StatKey::LifeMax).max(1);
        (self.get(StatKey::Life) as f32 / mx as f32).clamp(0.0, 1.0)
    }

    /// Fold a [`Statuses`] bag into this block. Called after `apply_mods` so that
    /// status effects are the last word on what a stat currently is, before clamping.
    pub fn merge_statuses(&mut self, s: &Statuses) {
        let m = s.mods();
        if m.is_empty() {
            return;
        }
        for (i, k) in StatKey::ALL.iter().enumerate() {
            let v = (self.0[i] as f32 + m.add[i] as f32) * m.mul[i];
            self.0[i] = k.clamp(v.round() as i32);
        }
    }

    pub fn is_alive(&self) -> bool {
        self.get(StatKey::Life) > 0
    }

    pub fn scale(&mut self, f: f32) {
        for v in self.0.iter_mut() {
            if *v > 0 {
                *v = ((*v as f32) * f).round() as i32;
            }
        }
    }
}

/// Additive + multiplicative modifiers, keyed by stat. This is the universal
/// "something is buffing you" object.
#[derive(Clone, Copy, Debug, Default)]
pub struct Mods {
    pub add: [i32; STAT_N],
    pub mul: [f32; STAT_N],
}

impl Mods {
    pub fn new() -> Self {
        Mods::default()
    }

    pub fn add(&mut self, k: StatKey, v: i32) {
        self.add[k.idx()] += v;
    }

    /// `v` is a *fractional* bonus: `0.25` means +25%.
    pub fn mul(&mut self, k: StatKey, v: f32) {
        self.mul[k.idx()] += v;
    }

    pub fn merge(&mut self, o: &Mods) {
        for i in 0..STAT_N {
            self.add[i] += o.add[i];
            self.mul[i] += o.mul[i];
        }
    }

    pub fn is_empty(&self) -> bool {
        self.add.iter().all(|&v| v == 0) && self.mul.iter().all(|&v| v == 0.0)
    }

    pub fn scale(&mut self, f: f32) {
        for v in self.add.iter_mut() {
            *v = ((*v as f32) * f).round() as i32;
        }
        for v in self.mul.iter_mut() {
            *v *= f;
        }
    }

    /// Only the non-zero entries, for tooltips and the debug inspector.
    pub fn changes(&self) -> Vec<(StatKey, i32, f32)> {
        StatKey::ALL
            .iter()
            .filter(|k| self.add[k.idx()] != 0 || self.mul[k.idx()] != 0.0)
            .map(|k| (*k, self.add[k.idx()], self.mul[k.idx()]))
            .collect()
    }
}

/// Fold a [`Mods`] bag into a [`Stats`] block.
pub fn apply_mods(base: &Stats, mods: &Mods) -> Stats {
    let mut out = *base;
    for k in StatKey::ALL {
        let i = k.idx();
        let v = (base.get(k) as f32 + mods.add[i] as f32) * (1.0 + mods.mul[i]);
        out.0[i] = k.clamp(v.round() as i32);
    }
    out.reconcile();
    out
}

// ---------------------------------------------------------------------------
// Status effects
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum StatusKind {
    Bleed,
    Burn,
    Poison,
    Chill,
    Stun,
    Root,
    Might,
    Swift,
    Ward,
    Weak,
    Frail,
    Regrowth,
    Rage,
    Marked,
    Taunt,
    Slow,
    Shielded,
    Rally,
}

pub const STATUS_N: usize = 18;

impl StatusKind {
    pub const ALL: [StatusKind; STATUS_N] = [
        StatusKind::Bleed,
        StatusKind::Burn,
        StatusKind::Poison,
        StatusKind::Chill,
        StatusKind::Stun,
        StatusKind::Root,
        StatusKind::Might,
        StatusKind::Swift,
        StatusKind::Ward,
        StatusKind::Weak,
        StatusKind::Frail,
        StatusKind::Regrowth,
        StatusKind::Rage,
        StatusKind::Marked,
        StatusKind::Taunt,
        StatusKind::Slow,
        StatusKind::Shielded,
        StatusKind::Rally,
    ];

    pub fn glyph(self) -> char {
        use StatusKind::*;
        match self {
            Bleed => 'b',
            Burn => '"',
            Poison => 'p',
            Chill => '~',
            Stun => '!',
            Root => 'R',
            Might => '+',
            Swift => '>',
            Ward => 'W',
            Weak => '-',
            Frail => 'f',
            Regrowth => 'r',
            Rage => 'X',
            Marked => 'M',
            Taunt => 'T',
            Slow => 's',
            Shielded => 'S',
            Rally => 'A',
        }
    }

    pub fn name(self) -> &'static str {
        use StatusKind::*;
        match self {
            Bleed => "Bleed",
            Burn => "Burn",
            Poison => "Poison",
            Chill => "Chill",
            Stun => "Stun",
            Root => "Rooted",
            Might => "Might",
            Swift => "Swift",
            Ward => "Ward",
            Weak => "Weakened",
            Frail => "Frail",
            Regrowth => "Regrowth",
            Rage => "Rage",
            Marked => "Marked",
            Taunt => "Taunted",
            Slow => "Slowed",
            Shielded => "Shielded",
            Rally => "Rallied",
        }
    }

    pub fn is_dot(self) -> bool {
        matches!(
            self,
            StatusKind::Bleed | StatusKind::Burn | StatusKind::Poison | StatusKind::Chill
        )
    }

    pub fn is_debuff(self) -> bool {
        matches!(
            self,
            StatusKind::Bleed
                | StatusKind::Burn
                | StatusKind::Poison
                | StatusKind::Chill
                | StatusKind::Stun
                | StatusKind::Root
                | StatusKind::Weak
                | StatusKind::Frail
                | StatusKind::Marked
                | StatusKind::Slow
        )
    }
}

/// How a status changes the numbers. Everything is expressed as mods plus a
/// per-second damage-over-time, so the combat resolver needs no special cases.
#[derive(Clone, Copy, Debug)]
pub struct StatusDef {
    pub max_stacks: i32,
    /// Seconds between damage ticks (DoT statuses only).
    pub dot_period: f32,
    /// DoT damage *per stack per second*, scaled by the applier's `power`.
    pub dot_per_stack: f32,
    pub dot_kind: DamageKind,
    /// Whether the DoT respects the target's defense/armor.
    pub dot_pierces: bool,
    pub mods: Mods,
    /// Blocks all movement (Root/Stun/Chill-at-max).
    pub prevents_move: bool,
    /// Blocks all actions (Stun).
    pub prevents_act: bool,
    /// Stacking this status transforms into something else (e.g. Chill -> Frozen).
    pub transform: Option<StatusKind>,
}

pub fn status_def(k: StatusKind) -> StatusDef {
    use StatusKind::*;
    let mut d = StatusDef {
        max_stacks: 10,
        dot_period: 1.0,
        dot_per_stack: 0.0,
        dot_kind: DamageKind::Physical,
        dot_pierces: false,
        mods: Mods::new(),
        prevents_move: false,
        prevents_act: false,
        transform: None,
    };
    match k {
        Bleed => {
            d.max_stacks = 25;
            d.dot_period = 0.5;
            d.dot_per_stack = 0.9;
            d.dot_kind = DamageKind::Physical;
        }
        Burn => {
            d.max_stacks = 20;
            d.dot_period = 0.5;
            d.dot_per_stack = 1.3;
            d.dot_kind = DamageKind::Fire;
            d.dot_pierces = true;
        }
        Poison => {
            d.max_stacks = 40;
            d.dot_period = 0.5;
            d.dot_per_stack = 0.55;
            d.dot_kind = DamageKind::Poison;
            d.dot_pierces = true;
        }
        Chill => {
            d.max_stacks = 6;
            d.mods.add(StatKey::Haste, -8);
            d.mods.add(StatKey::Speed, -10);
            d.mods.add(StatKey::Dodge, -3);
            d.transform = Some(StatusKind::Stun);
        }
        Stun => {
            d.max_stacks = 1;
            d.prevents_move = true;
            d.prevents_act = true;
        }
        Root => {
            d.max_stacks = 1;
            d.prevents_move = true;
        }
        Might => {
            d.max_stacks = 12;
            d.mods.add(StatKey::Attack, 3);
            d.mods.add(StatKey::Str, 2);
        }
        Swift => {
            d.max_stacks = 12;
            d.mods.add(StatKey::Haste, 12);
            d.mods.add(StatKey::Speed, 15);
            d.mods.add(StatKey::Dodge, 3);
        }
        Ward => {
            d.max_stacks = 12;
            d.mods.add(StatKey::Defense, 4);
            d.mods.add(StatKey::Armor, 4);
        }
        Weak => {
            d.max_stacks = 12;
            d.mods.mul(StatKey::Attack, -0.08);
        }
        Frail => {
            d.max_stacks = 12;
            d.mods.mul(StatKey::Defense, -0.10);
            d.mods.add(StatKey::Armor, -3);
        }
        Regrowth => {
            d.max_stacks = 20;
            d.mods.add(StatKey::Regen, 3);
            d.mods.mul(StatKey::Healing, 0.06);
        }
        Rage => {
            d.max_stacks = 10;
            d.mods.add(StatKey::Crit, 6);
            d.mods.mul(StatKey::CritMult, 0.10);
            d.mods.add(StatKey::Reduction, -4);
        }
        Marked => {
            d.max_stacks = 1;
            // The single most important synergy enabler: everything hits harder.
            d.mods.add(StatKey::Reduction, -20);
        }
        Taunt => {
            d.max_stacks = 1;
        }
        Slow => {
            d.max_stacks = 8;
            d.mods.add(StatKey::Speed, -20);
            d.mods.add(StatKey::Haste, -10);
        }
        Shielded => {
            d.max_stacks = 1;
            d.mods.add(StatKey::Reduction, 10);
        }
        Rally => {
            d.max_stacks = 1;
            d.mods.add(StatKey::Crit, 15);
            d.mods.add(StatKey::Haste, 25);
            d.mods.add(StatKey::Str, 10);
        }
    }
    d
}

#[derive(Clone, Copy, Debug)]
pub struct StatusInstance {
    pub kind: StatusKind,
    pub stacks: i32,
    /// Seconds remaining.
    pub time: f32,
    /// Strength of the applier, scales DoTs. 1.0 = baseline attacker power.
    pub power: f32,
    /// Time accumulator for DoT ticking.
    pub acc: f32,
}

impl StatusInstance {
    pub fn new(kind: StatusKind, stacks: i32, dur: f32, power: f32) -> Self {
        let def = status_def(kind);
        StatusInstance {
            kind,
            stacks: stacks.clamp(1, def.max_stacks),
            time: dur,
            power: power.max(0.1),
            acc: 0.0,
        }
    }
}

/// A living thing's status list.
#[derive(Clone, Debug, Default)]
pub struct Statuses {
    pub list: Vec<StatusInstance>,
}

impl Statuses {
    pub fn has(&self, k: StatusKind) -> bool {
        self.list.iter().any(|s| s.kind == k)
    }

    pub fn stacks(&self, k: StatusKind) -> i32 {
        self.list.iter().filter(|s| s.kind == k).map(|s| s.stacks).sum()
    }

    /// Add or refresh a status. Stacking is additive up to `max_stacks`; duration is
    /// refreshed and never shortened by re-application.
    pub fn add(&mut self, kind: StatusKind, stacks: i32, dur: f32, power: f32) {
        let def = status_def(kind);
        let max = def.max_stacks;
        if let Some(s) = self.list.iter_mut().find(|s| s.kind == kind) {
            s.stacks = (s.stacks + stacks).clamp(1, max);
            s.time = s.time.max(dur);
            s.power = s.power.max(power);
        } else {
            self.list.push(StatusInstance::new(kind, stacks, dur, power));
        }
    }

    /// Sum of all status modifiers.
    pub fn mods(&self) -> Mods {
        let mut m = Mods::new();
        for s in &self.list {
            let def = status_def(s.kind);
            if def.mods.is_empty() {
                continue;
            }
            // Debuffs scale with stacks, buffs scale sub-linearly so that a 12-stack
            // Might is strong but not 12x a single stack.
            let n = if def.mods.add.iter().any(|&v| v < 0) {
                s.stacks as f32
            } else {
                (s.stacks as f32).sqrt()
            };
            let mut scaled = def.mods;
            scaled.scale(n);
            m.merge(&scaled);
        }
        m
    }

    pub fn prevents_move(&self) -> bool {
        self.list.iter().any(|s| status_def(s.kind).prevents_move)
    }

    pub fn prevents_act(&self) -> bool {
        self.list.iter().any(|s| status_def(s.kind).prevents_act)
    }

    /// Advance timers, tick DoTs, handle stack transforms and expiry.
    /// Returns the damage dealt (already resolved to final numbers by the caller).
    pub fn tick(&mut self, dt: f32) -> Vec<(StatusKind, i32, DamageKind)> {
        let mut out = Vec::new();
        for s in &mut self.list {
            let def = status_def(s.kind);
            s.time -= dt;
            if def.dot_per_stack > 0.0 && def.dot_period > 0.0 {
                s.acc += dt;
                while s.acc >= def.dot_period {
                    s.acc -= def.dot_period;
                    out.push((s.kind, s.stacks, def.dot_kind));
                    // Bleeds and burns burn down naturally.
                    if matches!(s.kind, StatusKind::Bleed | StatusKind::Burn | StatusKind::Poison) {
                        s.stacks -= 1;
                        if s.stacks <= 0 {
                            s.time = 0.0;
                        }
                    }
                }
            }
            if s.time <= 0.0 && s.stacks > 0 && def.dot_per_stack == 0.0 {
                s.stacks = 0;
            }
        }
        // Transform at max stacks (Chill -> Frozen stun).
        for i in 0..self.list.len() {
            let kind = self.list[i].kind;
            let stacks = self.list[i].stacks;
            if let Some(t) = status_def(kind).transform {
                if stacks >= status_def(kind).max_stacks {
                    self.list.remove(i);
                    self.add(t, 1, 1.5, 1.0);
                    break;
                }
            }
        }
        self.list.retain(|s| s.stacks > 0 && s.time > -1.0);
        out
    }

    pub fn clear_debuffs(&mut self) {
        self.list.retain(|s| !s.kind.is_debuff());
    }

    pub fn new() -> Self {
        Statuses::default()
    }

    /// Add or refresh a status at baseline power. Use [`Statuses::add`] when the
    /// applier's strength should scale the DoT.
    pub fn apply(&mut self, kind: StatusKind, stacks: i32, dur: f32) {
        self.add(kind, stacks, dur, 1.0);
    }

    pub fn remove(&mut self, kind: StatusKind) {
        self.list.retain(|s| s.kind != kind);
    }

    pub fn clear(&mut self) {
        self.list.clear();
    }

    /// Stacks across *every* status - a coarse "how affected am I" gauge for the UI.
    pub fn total_stacks(&self) -> i32 {
        self.list.iter().map(|s| s.stacks).sum()
    }

    /// [`Statuses::tick`] with the DoT events turned into real hit points. `power` is
    /// the applier's strength; the returned damage is what the caller should subtract.
    pub fn tick_with_power(&mut self, dt: f32, power: f32) -> Vec<(StatusKind, i32, DamageKind)> {
        let power = power.max(0.1);
        self.tick(dt)
            .into_iter()
            .map(|(kind, stacks, dmg_kind)| {
                let def = status_def(kind);
                let dmg = (stacks as f32 * def.dot_per_stack * power).round() as i32;
                (kind, dmg, dmg_kind)
            })
            .collect()
    }
}

// ---------------------------------------------------------------------------
// Damage
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum DamageKind {
    Physical,
    Fire,
    Cold,
    Poison,
    Magic,
    /// Physical damage over time; no resistance applies.
    Bleed,
    /// Ignores everything, including immunity.
    True,
}

impl DamageKind {
    pub fn resist(self) -> Option<StatKey> {
        match self {
            DamageKind::Fire => Some(StatKey::FireRes),
            DamageKind::Cold => Some(StatKey::ColdRes),
            DamageKind::Poison => Some(StatKey::PoisonRes),
            DamageKind::Magic => Some(StatKey::MagicRes),
            _ => None,
        }
    }
}

/// Everything the resolver needs about a participant, without holding references to
/// the owner (which keeps the borrow checker happy in the world systems).
#[derive(Clone, Copy, Debug)]
pub struct CombatView<'a> {
    pub stats: &'a Stats,
    pub statuses: &'a Statuses,
    /// External buffs (auras, banners, boss phases) folded on top of `stats`.
    pub mods: Mods,
    pub shield: i32,
}

impl<'a> CombatView<'a> {
    /// The common case: a participant's own stats and status list, no extra buffs.
    pub fn new(stats: &'a Stats, statuses: &'a Statuses, shield: i32) -> Self {
        CombatView {
            stats,
            statuses,
            mods: Mods::new(),
            shield,
        }
    }

    /// Final stats with mods folded in.
    pub fn eff(&self) -> Stats {
        apply_mods(self.stats, &self.mods)
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Hit {
    pub dmg: i32,
    pub crit: bool,
    pub dodged: bool,
    pub blocked: bool,
    pub absorbed: i32,
    pub kind: DamageKind,
}

impl Hit {
    pub fn missed(&self) -> bool {
        self.dodged || self.blocked
    }
}

/// The single damage pipeline. Physical goes through dodge -> block -> defense/armor
/// -> reduction; elemental goes through resistance and ignores armor, which is why
/// "burn the forest" and "freeze the river" are different problems to solve.
pub fn resolve_hit(
    rng: &mut crate::rng::Rng,
    atk: &CombatView,
    def: &CombatView,
    power: f32,
    kind: DamageKind,
    can_crit: bool,
) -> Hit {
    let a = atk.eff();
    let d = def.eff();
    let mut h = Hit {
        dmg: 0,
        crit: false,
        dodged: false,
        blocked: false,
        absorbed: 0,
        kind,
    };

    if kind != DamageKind::True && rng.chance(d.get(StatKey::Dodge) - a.get(StatKey::Accuracy)) {
        h.dodged = true;
        return h;
    }

    let mut raw = match kind {
        DamageKind::Physical => {
            let base = a.get(StatKey::Attack) as f32 * (1.0 + a.get(StatKey::Str) as f32 / 100.0);
            base * power
        }
        _ => {
            let scale = match kind {
                DamageKind::Magic | DamageKind::Fire | DamageKind::Cold => {
                    a.get(StatKey::Int) as f32 / 2.0 + a.get(StatKey::Attack) as f32 * 0.35
                }
                _ => a.get(StatKey::Attack) as f32 * 0.5,
            };
            scale * power
        }
    };

    if can_crit && rng.chance(a.get(StatKey::Crit)) {
        h.crit = true;
        raw *= 1.0 + a.get(StatKey::CritMult) as f32 / 100.0;
    }

    if kind == DamageKind::Physical && rng.chance(d.get(StatKey::Block)) {
        h.blocked = true;
        h.absorbed = 1;
        return h;
    }

    if let Some(k) = kind.resist() {
        let res = d.get(k) as f32 / 100.0;
        raw *= 1.0 - res.clamp(-1.0, 0.9);
    } else {
        let mitigation = d.get(StatKey::Defense) as f32 + d.get(StatKey::Armor) as f32 * 0.5;
        raw -= mitigation;
    }

    raw *= 1.0 - (d.get(StatKey::Reduction) as f32 / 100.0).clamp(-0.5, 0.9);

    // Marked amplifies everything - this is the hook combo cards hang their bursts on.
    let marked = def.statuses.stacks(StatusKind::Marked);
    if marked > 0 {
        raw *= 1.0 + 0.25 * marked as f32;
    }
    // Burning targets take more physical damage (open wounds cauterise badly).
    let burning = def.statuses.stacks(StatusKind::Burn);
    if burning > 0 && kind == DamageKind::Physical {
        raw *= 1.0 + 0.05 * burning as f32;
    }

    let mut dmg = raw.max(1.0).round() as i32;

    if def.shield > 0 {
        let absorbed = def.shield.min(dmg);
        h.absorbed = absorbed;
        dmg -= absorbed;
    }

    h.dmg = dmg.max(if kind == DamageKind::True { 1 } else { 0 });
    h
}

/// Spend a hit against a target: shields soak first, then life. Returns the number of
/// life points actually lost.
pub fn apply_hit(target: &mut Stats, shield: &mut i32, dmg: i32) -> i32 {
    let mut to_life = dmg;
    if *shield > 0 {
        let absorbed = (*shield).min(to_life);
        *shield -= absorbed;
        to_life -= absorbed;
    }
    if to_life > 0 {
        target.add(StatKey::Life, -to_life);
    }
    to_life
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rng::Rng;

    #[test]
    fn physical_respects_defense() {
        let mut atk = Stats::new();
        atk.set(StatKey::Attack, 20);
        let mut def = Stats::new();
        def.set(StatKey::Defense, 10);
        let am = Mods::new();
        let dm = Mods::new();
        let ast = Statuses::default();
        let dst = Statuses::default();
        let av = CombatView { stats: &atk, statuses: &ast, mods: am, shield: 0 };
        let dv = CombatView { stats: &def, statuses: &dst, mods: dm, shield: 0 };
        let mut r = Rng::new(1);
        let h = resolve_hit(&mut r, &av, &dv, 1.0, DamageKind::Physical, false);
        assert_eq!(h.dmg, 10);
    }

    #[test]
    fn mods_compose() {
        let mut base = Stats::new();
        base.set(StatKey::Attack, 100);
        let mut m = Mods::new();
        m.add(StatKey::Attack, 20);
        m.mul(StatKey::Attack, 0.5);
        let out = apply_mods(&base, &m);
        assert_eq!(out.get(StatKey::Attack), 180);
    }

    #[test]
    fn statuses_expire_and_dot() {
        let mut s = Statuses::default();
        s.add(StatusKind::Bleed, 5, 1.0, 1.0);
        let hits = s.tick(1.1);
        assert!(!hits.is_empty());
        s.tick(10.0);
        assert_eq!(s.stacks(StatusKind::Bleed), 0);
    }
}
