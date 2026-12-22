// Shared by swarm, needles and page economy. Separate dispatches publish each phase.
struct Meal {
    bites: atomic<u32>,
    eaten: u32,
    delay: f32,
    base: u32,
    impact: atomic<u32>,
    death: f32,
    status: atomic<u32>,
    thread: f32,
};
struct Ledger {
    heart: atomic<u32>,
    tail: u32,
    head: u32,
    tickets: atomic<u32>,
    cursor: atomic<u32>,
    free_count: atomic<u32>,
    used: atomic<u32>,
    owners: array<atomic<u32>,65536>,
    piles: array<atomic<u32>,65536>,
    additions: array<atomic<u32>,65536>,
    free: array<u32,65536>,
    meals: array<Meal,131072>,
    page_heads: array<atomic<u32>,65536>,
    page_next: array<u32,65536>,
    deaths: array<atomic<u32>,16384>,
};
