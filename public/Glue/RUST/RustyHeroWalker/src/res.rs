#![allow(dead_code)]
//! Resources: the currencies that tie killing, building and the boss together.

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum ResourceKind {
    Blood,
    Earth,
    Wood,
    Water,
    Fire,
    Gold,
    Mana,
    Trophies,
}

pub const RES_N: usize = 8;

impl ResourceKind {
    pub const ALL: [ResourceKind; RES_N] = [
        ResourceKind::Blood,
        ResourceKind::Earth,
        ResourceKind::Wood,
        ResourceKind::Water,
        ResourceKind::Fire,
        ResourceKind::Gold,
        ResourceKind::Mana,
        ResourceKind::Trophies,
    ];
    pub fn name(self) -> &'static str {
        use ResourceKind::*;
        match self {
            Blood => "Blood",
            Earth => "Earth",
            Wood => "Wood",
            Water => "Water",
            Fire => "Fire",
            Gold => "Gold",
            Mana => "Mana",
            Trophies => "Trophies",
        }
    }
    pub fn glyph(self) -> char {
        use ResourceKind::*;
        match self {
            Blood => 'B',
            Earth => 'E',
            Wood => 'W',
            Water => 'A',
            Fire => 'F',
            Gold => 'G',
            Mana => 'M',
            Trophies => 'T',
        }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Resources {
    pub v: [i32; RES_N],
}

impl Resources {
    pub fn new() -> Self {
        Resources::default()
    }

    pub fn get(&self, k: ResourceKind) -> i32 {
        self.v[k as usize]
    }
    pub fn add(&mut self, k: ResourceKind, n: i32) {
        self.v[k as usize] = (self.v[k as usize] + n).max(0);
    }
    pub fn set(&mut self, k: ResourceKind, n: i32) {
        self.v[k as usize] = n.max(0);
    }
    pub fn can_afford(&self, k: ResourceKind, n: i32) -> bool {
        self.get(k) >= n
    }
    /// Whether every resource in `o` is covered. Used for whole baskets of
    /// costs (buildings, rituals), where `can_afford` on a single kind is not enough.
    pub fn can_afford_all(&self, o: &Resources) -> bool {
        o.non_zero().iter().all(|(k, n)| self.get(*k) >= *n)
    }
    pub fn spend(&mut self, k: ResourceKind, n: i32) -> bool {
        if self.can_afford(k, n) {
            self.v[k as usize] -= n;
            true
        } else {
            false
        }
    }
    /// Take a fraction (0..1) of everything, used by the defeat penalty.
    pub fn lose_fraction(&mut self, f: f32) -> Resources {
        let mut lost = Resources::new();
        for i in 0..RES_N {
            let l = (self.v[i] as f32 * f).round() as i32;
            lost.v[i] = l;
            self.v[i] -= l;
        }
        lost
    }
    pub fn total(&self) -> i32 {
        self.v.iter().sum()
    }
    pub fn merge(&mut self, o: &Resources) {
        for i in 0..RES_N {
            self.v[i] += o.v[i];
        }
    }
    pub fn non_zero(&self) -> Vec<(ResourceKind, i32)> {
        ResourceKind::ALL
            .iter()
            .filter(|k| self.get(**k) != 0)
            .map(|k| (*k, self.get(*k)))
            .collect()
    }
    pub fn is_zero(&self) -> bool {
        self.v.iter().all(|&x| x == 0)
    }

    /// Take up to `n` without going negative. Returns whether anything was taken, so
    /// callers can report a partial theft instead of silently failing.
    pub fn sub(&mut self, k: ResourceKind, n: i32) -> bool {
        let have = self.get(k);
        if have <= 0 || n <= 0 {
            return false;
        }
        let take = n.min(have);
        self.v[k as usize] = have - take;
        true
    }

    /// Pay a whole cost. Either every line is affordable and all are taken, or nothing
    /// is touched at all - a half-paid bill is never a real thing.
    pub fn pay_all(&mut self, o: &Resources) -> bool {
        if !self.can_afford_all(o) {
            return false;
        }
        for (k, n) in o.items() {
            self.v[k as usize] -= n;
        }
        true
    }

    /// Multiply every balance. Used by rituals and the defeat penalty.
    pub fn scale(&mut self, f: f32) {
        for v in self.v.iter_mut() {
            if *v > 0 {
                *v = ((*v as f32) * f).round().max(0.0) as i32;
            }
        }
    }

    /// Every held resource with a non-zero balance, for tooltips and the ledger.
    pub fn items(&self) -> Vec<(ResourceKind, i32)> {
        self.non_zero()
    }

    /// One line for the status bar, e.g. `12B 40G`.
    pub fn summary(&self) -> String {
        let parts: Vec<String> = ResourceKind::ALL
            .iter()
            .filter(|k| self.get(**k) > 0)
            .map(|k| format!("{}{}", self.get(*k), k.glyph()))
            .collect();
        if parts.is_empty() {
            "empty".to_string()
        } else {
            parts.join(" ")
        }
    }
}

impl std::ops::Add for Resources {
    type Output = Resources;
    fn add(self, rhs: Resources) -> Resources {
        let mut r = self;
        r.merge(&rhs);
        r
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spend_and_lose() {
        let mut r = Resources::new();
        r.add(ResourceKind::Gold, 100);
        assert!(r.spend(ResourceKind::Gold, 60));
        assert!(!r.spend(ResourceKind::Gold, 60));
        let lost = r.lose_fraction(0.7);
        assert_eq!(lost.get(ResourceKind::Gold), 28);
        assert_eq!(r.get(ResourceKind::Gold), 12);
    }
}
