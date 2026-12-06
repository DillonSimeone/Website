#![allow(dead_code)]
//! Deterministic pseudo-random numbers.
//!
//! Two deliberate design decisions:
//!
//! 1. **No external RNG crate.** The whole simulation is reproducible from a single
//!    seed, which is what lets us add `--replay` / `--seed` debugging and lets balance
//!    tests be meaningful.
//! 2. **Stream forking.** `Rng::fork(tag)` hands out an *independent* stream. Loot
//!    rolls, spawn rolls and damage rolls therefore do not perturb each other: adding
//!    a new terrain-growth system will not silently change every sword that dropped
//!    last night. This matters a lot in a game with a dozen interacting systems.

/// xoshiro256++**12 - fast, tiny, excellent statistical quality.
#[derive(Clone, Debug)]
pub struct Rng {
    s: [u64; 4],
    pub calls: u64,
}

fn splitmix64(x: &mut u64) -> u64 {
    *x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    let mut z = *x;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

impl Rng {
    pub fn new(seed: u64) -> Self {
        let mut x = seed ^ 0x243F_6A88_85A3_08D3;
        let mut s = [0xDEADBEEF_CAFE_F00Du64; 4];
        for v in s.iter_mut() {
            *v = splitmix64(&mut x);
        }
        // Guarantee a non-zero state.
        if s.iter().all(|&v| v == 0) {
            s[0] = 0x9E37_79B9_7F4A_7C15;
        }
        Rng { s, calls: 0 }
    }

    /// Derive an independent stream. `tag` is a stable content id, never a runtime
    /// counter, so the same tag always means the same kind of roll.
    pub const STREAM_LOOT: u64 = 1;
    pub const STREAM_SPAWN: u64 = 2;
    pub const STREAM_DAMAGE: u64 = 3;
    pub const STREAM_WORLD: u64 = 4;
    pub const STREAM_LOOTBOX: u64 = 5;
    pub const STREAM_AI: u64 = 6;

    pub fn fork(&mut self, tag: u64) -> Rng {
        Rng::new(self.next_u64() ^ tag.wrapping_mul(0x9E37_79B9_7F4A_7C15))
    }

    #[inline]
    pub fn next_u64(&mut self) -> u64 {
        let result = self
            .s[0]
            .wrapping_add(self.s[3])
            .rotate_left(23)
            .wrapping_add(self.s[0]);
        let t = self.s[1] << 17;
        self.s[2] ^= self.s[0];
        self.s[3] ^= self.s[1];
        self.s[1] ^= self.s[2];
        self.s[0] ^= self.s[3];
        self.s[2] ^= t;
        self.s[3] = self.s[3].rotate_left(45);
        self.calls += 1;
        result
    }

    /// 0.0 .. 1.0 with 24 bits of entropy.
    #[inline]
    pub fn f32(&mut self) -> f32 {
        (self.next_u64() >> 40) as f32 * (1.0 / 16_777_216.0)
    }

    /// Inclusive integer range.
    pub fn range(&mut self, lo: i64, hi: i64) -> i64 {
        if hi <= lo {
            return lo;
        }
        let span = (hi - lo + 1) as u64;
        lo + (self.next_u64() % span) as i64
    }

    pub fn urange(&mut self, lo: usize, hi: usize) -> usize {
        if hi <= lo {
            return lo;
        }
        lo + (self.next_u64() % (hi - lo) as u64) as usize
    }

    /// `pct` is a percentage (0..=100).
    #[inline]
    pub fn chance(&mut self, pct: i32) -> bool {
        if pct >= 100 {
            return true;
        }
        if pct <= 0 {
            return false;
        }
        // Extra parens: `x as i32 < y` parses `<` as the start of a generic
        // argument list on the type `i32`.
        ((self.next_u64() % 1000) as i32) < pct * 10
    }

    #[inline]
    pub fn prob(&mut self, p: f32) -> bool {
        if p >= 1.0 {
            return true;
        }
        if p <= 0.0 {
            return false;
        }
        self.f32() < p
    }

    pub fn pick<'a, T>(&mut self, slice: &'a [T]) -> Option<&'a T> {
        if slice.is_empty() {
            None
        } else {
            Some(&slice[self.urange(0, slice.len())])
        }
    }

    pub fn pick_idx(&mut self, len: usize) -> usize {
        if len == 0 {
            0
        } else {
            self.urange(0, len)
        }
    }

    /// Uniform float in `[lo, hi)`.
    #[inline]
    pub fn range_f(&mut self, lo: f32, hi: f32) -> f32 {
        if hi <= lo {
            return lo;
        }
        lo + self.f32() * (hi - lo)
    }

    /// Index into `weights`, choosing each entry in proportion to its weight.
    /// Negative weights are treated as zero; if the total is zero this yields 0.
    pub fn weighted_index(&mut self, weights: &[i32]) -> usize {
        let total: i64 = weights.iter().map(|&w| w.max(0) as i64).sum();
        if weights.is_empty() || total <= 0 {
            return 0;
        }
        let mut roll = (self.next_u64() % (total as u64)) as i64;
        for (i, &w) in weights.iter().enumerate() {
            roll -= w.max(0) as i64;
            if roll < 0 {
                return i;
            }
        }
        weights.len() - 1
    }

    pub fn shuffle<T>(&mut self, v: &mut [T]) {
        for i in (1..v.len()).rev() {
            let j = self.urange(0, i + 1);
            v.swap(i, j);
        }
    }

    /// Weighted pick. `weights` are relative (may be floats); zero-weight entries are
    /// skipped, and if everything is zero we fall back to uniform.
    pub fn weighted<'a, T>(&mut self, items: &'a [T], weights: &[f32]) -> Option<&'a T> {
        debug_assert_eq!(items.len(), weights.len());
        let total: f32 = weights.iter().sum();
        if total <= 0.0 {
            return self.pick(items);
        }
        let mut roll = self.f32() * total;
        for (i, w) in weights.iter().enumerate() {
            roll -= *w;
            if roll <= 0.0 {
                return Some(&items[i]);
            }
        }
        items.last()
    }

    /// Bell-ish distribution: average of two uniform rolls, normalized to 0..1.
    pub fn belly(&mut self) -> f32 {
        (self.f32() + self.f32()) * 0.5
    }
}

impl Default for Rng {
    fn default() -> Self {
        Rng::new(0x1234_5678_9ABC_DEF1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deterministic() {
        let a: Vec<i64> = (0..64).map(|_| Rng::new(42).range(-10, 10)).collect();
        let b: Vec<i64> = (0..64).map(|_| Rng::new(42).range(-10, 10)).collect();
        assert_eq!(a, b);
    }

    #[test]
    fn streams_are_independent() {
        let mut r = Rng::new(7);
        let l1: Vec<u64> = (0..8).map(|_| r.fork(Rng::STREAM_LOOT).next_u64()).collect();
        let l2: Vec<u64> = (0..8).map(|_| r.fork(Rng::STREAM_LOOT).next_u64()).collect();
        // Different parent state -> different children, which is intended.
        assert_ne!(l1, l2);
    }

    #[test]
    fn distribution_is_roughly_flat() {
        let mut r = Rng::new(1);
        let mut buckets = [0usize; 10];
        for _ in 0..100_000 {
            buckets[r.urange(0, 10)] += 1;
        }
        for b in buckets {
            assert!(b > 8000 && b < 12_000, "bad bucket {buckets:?}");
        }
    }
}
