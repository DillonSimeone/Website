#![allow(dead_code)]
//! The loop, as a graph.
//!
//! Loop Hero's board is a single ring. We use a graph from day one: a main loop plus
//! *spurs* that either dead-end or reconnect further along, creating shortcuts. That
//! one change makes enemy routing, retreat planning and card placement meaningfully
//! spatial instead of purely sequential.

use std::collections::HashMap;

use crate::base::BuildingKey;
use crate::cards::CardKind;

pub type NodeId = u32;

/// What occupies a cell on the unbounded `(gx, gy)` 2D tile grid.
#[derive(Clone, Copy, Debug)]
pub enum GridCell {
    Road(NodeId),
    Terrain {
        kind: CardKind,
        level: u8,
        day: u32,
        env: Env,
        spawn_timer: f32,
        spawn_interval: f32,
    },
    Building {
        key: BuildingKey,
        level: u8,
        env: Env,
    },
}

impl GridCell {
    pub fn card(&self) -> Option<(CardKind, u8)> {
        match *self {
            GridCell::Terrain { kind, level, .. } => Some((kind, level)),
            _ => None,
        }
    }

    pub fn building(&self) -> Option<(BuildingKey, u8)> {
        match *self {
            GridCell::Building { key, level, .. } => Some((key, level)),
            _ => None,
        }
    }
}

/// Default spawn cadence in seconds for an enemy-spawning card at a given level.
pub fn hub_spawn_interval(kind: CardKind, level: u8) -> f32 {
    let def = kind.def();
    if def.spawn.is_empty() {
        return 0.0;
    }
    let rate: f32 = def.spawn.iter().map(|s| s.rate).sum();
    let base = (24.0 / rate.max(0.35)).clamp(10.0, 32.0);
    (base / (1.0 + 0.25 * (level.saturating_sub(1) as f32))).clamp(7.0, 32.0)
}

/// What occupies a void slot outside the road graph (legacy compatibility).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VoidOccupant {
    Empty,
    Card {
        kind: CardKind,
        level: u8,
        day: u32,
    },
    Building {
        key: BuildingKey,
        level: u8,
    },
}

/// A buildable slot in the void (outside or inside the road loop) for terrain cards
/// and camp buildings.
#[derive(Clone, Debug)]
pub struct VoidSlot {
    pub id: u32,
    pub x: i32,
    pub y: i32,
    pub near_roads: Vec<NodeId>,
    pub near_voids: Vec<u32>,
    pub occupant: VoidOccupant,
    pub env: Env,
    /// True if this slot sits inside the loop near the campfire.
    pub inner: bool,
}

impl VoidSlot {
    pub fn is_empty(&self) -> bool {
        matches!(self.occupant, VoidOccupant::Empty)
    }

    pub fn card(&self) -> Option<(CardKind, u8)> {
        match self.occupant {
            VoidOccupant::Card { kind, level, .. } => Some((kind, level)),
            _ => None,
        }
    }

    pub fn building(&self) -> Option<(BuildingKey, u8)> {
        match self.occupant {
            VoidOccupant::Building { key, level } => Some((key, level)),
            _ => None,
        }
    }
}

/// Per-node environmental state. These numbers are what terrain systems argue over:
/// fire dries water, water kills fire, corruption eats everything.
#[derive(Clone, Copy, Debug, Default)]
pub struct Env {
    /// 0..1 - how much this tile is on fire.
    pub fire: f32,
    /// 0..1 - saturation. High water puts out fire and enables swamps/glaciers.
    pub water: f32,
    /// 0..100 - necrotic saturation. Spreads from burial grounds, empowers undead.
    pub corruption: i32,
}

impl Env {
    pub fn new() -> Self {
        Env::default()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Site {
    Empty,
    Campfire,
    Card {
        kind: CardKind,
        level: u8,
        /// Day the card was planted, for age-based effects.
        day: u32,
    },
    /// The boss arena - reserved so nothing can be built on it mid-fight.
    Arena,
}

#[derive(Clone, Debug)]
pub struct Node {
    pub id: NodeId,
    /// Unbounded 2D grid coordinates.
    pub gx: i32,
    pub gy: i32,
    /// Character-canvas coordinates (derived from grid for TUI compatibility).
    pub x: i32,
    pub y: i32,
    pub neighbors: Vec<NodeId>,
    pub site: Site,
    pub env: Env,
    /// Structural integrity for cards that can be destroyed (burned, razed).
    pub hp: i32,
    /// Countdown timer (seconds) until this road hub spawns its next enemy.
    pub spawn_timer: f32,
    /// Base interval (seconds) between spawns on this road hub.
    pub spawn_interval: f32,
}

impl Node {
    pub fn is_empty(&self) -> bool {
        matches!(self.site, Site::Empty)
    }
    pub fn card(&self) -> Option<(CardKind, u8)> {
        match self.site {
            Site::Card { kind, level, .. } => Some((kind, level)),
            _ => None,
        }
    }
    pub fn kind(&self) -> Option<CardKind> {
        self.card().map(|(k, _)| k)
    }
    pub fn level(&self) -> u8 {
        match self.site {
            Site::Card { level, .. } => level,
            _ => 0,
        }
    }
    pub fn is_campfire(&self) -> bool {
        matches!(self.site, Site::Campfire)
    }

    /// Plant or replace the card on this node.
    pub fn set_card(&mut self, kind: CardKind, level: u8, day: u32) {
        self.site = Site::Card { kind, level, day };
    }

    pub fn clear_card(&mut self) {
        self.site = Site::Empty;
    }

    /// No-op on a node that holds no card.
    pub fn set_level(&mut self, level: u8) {
        if let Site::Card { level: ref mut l, .. } = self.site {
            *l = level;
        }
    }

    /// Level down; a card that reaches 0 is removed entirely.
    pub fn bump_level(&mut self, delta: i32) {
        if let Site::Card { level, .. } = &mut self.site {
            let v = ((*level as i32) + delta).max(0) as u8;
            *level = v;
            if v == 0 {
                self.site = Site::Empty;
            }
        }
    }
}

/// Closest two nodes may sit, in Manhattan cells. Under this the canvas turns to
/// mush: two tiles stop being tellable apart at a glance.
pub const MIN_SEP: i32 = 3;

/// Angles for `count` points spaced evenly by *arc length* around an ellipse.
///
/// Sweeping the angle uniformly is the obvious way to do this, and it is wrong: the
/// arc covered per radian runs from `ry` at the ends of the major axis to `rx` at the
/// ends of the minor, so on a wide, flat ellipse the nodes pile up at the left and
/// right extremes. Sampling by arc length spreads them evenly, which is what a board
/// actually wants.
fn ellipse_angles(rx: f32, ry: f32, count: usize, phase: f32) -> Vec<f32> {
    const RES: usize = 1024;
    if count == 0 {
        return Vec::new();
    }
    let step = std::f32::consts::TAU / RES as f32;
    // Cumulative arc length at each sampled angle.
    let mut cum = vec![0.0f32; RES + 1];
    for i in 0..RES {
        let a0 = phase + i as f32 * step;
        let a1 = phase + (i + 1) as f32 * step;
        let dx = rx * (a1.cos() - a0.cos());
        let dy = ry * (a1.sin() - a0.sin());
        cum[i + 1] = cum[i] + (dx * dx + dy * dy).sqrt();
    }
    let total = cum[RES];
    (0..count)
        .map(|k| {
            let target = (k as f32) * total / count as f32;
            let mut i = 0;
            while i < RES && cum[i + 1] < target {
                i += 1;
            }
            let span = cum[i + 1] - cum[i];
            let t = if span > 0.0 { (target - cum[i]) / span } else { 0.0 };
            phase + (i as f32 + t) * step
        })
        .collect()
}

/// Push apart any pair of nodes sitting closer than `MIN_SEP`.
///
/// Jitter is what makes a generated loop read as hand-drawn instead of machined, but
/// it can squeeze two neighbours together. Rather than thinning the jitter -- which
/// costs the character -- keep it generous and repair the handful of collisions it
/// causes. Only coordinates move, so the graph (edges, adjacency, distances) is
/// untouched.
fn relax_separation(m: &mut Map, iters: usize) {
    let (lo, hi_x, hi_y) = (1, m.canvas_w - 2, m.canvas_h - 2);
    for _ in 0..iters {
        let mut moved = false;
        for i in 0..m.nodes.len() {
            for j in i + 1..m.nodes.len() {
                let gap =
                    (m.nodes[i].x - m.nodes[j].x).abs() + (m.nodes[i].y - m.nodes[j].y).abs();
                if gap >= MIN_SEP {
                    continue;
                }
                moved = true;
                let dx = m.nodes[j].x - m.nodes[i].x;
                let dy = m.nodes[j].y - m.nodes[i].y;
                // Separate along the more open axis; that is where a cell of slack
                // is cheapest to find.
                let vertical = dx.abs() < dy.abs();
                let d = if vertical { dy } else { dx };
                let s = if d >= 0 { 1 } else { -1 };
                let (na, nb) = if vertical {
                    (m.nodes[i].y - s, m.nodes[j].y + s)
                } else {
                    (m.nodes[i].x - s, m.nodes[j].x + s)
                };
                let fits = |v: i32| {
                    if vertical { v >= lo && v <= hi_y } else { v >= lo && v <= hi_x }
                };
                if fits(na) && fits(nb) {
                    if vertical {
                        m.nodes[i].y = na;
                        m.nodes[j].y = nb;
                    } else {
                        m.nodes[i].x = na;
                        m.nodes[j].x = nb;
                    }
                } else if fits(nb) {
                    // One node is pinned by the canvas edge, so push the other clear.
                    if vertical {
                        m.nodes[j].y = nb;
                    } else {
                        m.nodes[j].x = nb;
                    }
                } else if fits(na) {
                    if vertical {
                        m.nodes[i].y = na;
                    } else {
                        m.nodes[i].x = na;
                    }
                }
            }
        }
        if !moved {
            break;
        }
    }
}

#[derive(Clone, Debug)]
pub struct Map {
    pub nodes: Vec<Node>,
    pub campfire: NodeId,
    pub canvas_w: i32,
    pub canvas_h: i32,
    /// How many leading nodes form the main ring.
    pub ring: usize,
    /// Exact clockwise traversal order of road nodes forming the loop.
    pub loop_order: Vec<NodeId>,
    /// Unbounded 2D grid storing roads, outward terrain cards, and camp buildings.
    pub grid: HashMap<(i32, i32), GridCell>,
    /// Legacy void slots (kept empty on grid maps for compatibility).
    pub void_slots: Vec<VoidSlot>,
    /// Player-toggled signpost at fork junctions: maps junction NodeId -> chosen next NodeId.
    pub fork_switch: HashMap<NodeId, NodeId>,
    /// Human-readable record of how this particular loop was drawn.
    pub generation: Vec<String>,
}

impl Map {
    pub fn new() -> Self {
        Map {
            nodes: Vec::new(),
            campfire: 0,
            canvas_w: 62,
            canvas_h: 19,
            ring: 0,
            loop_order: Vec::new(),
            grid: HashMap::new(),
            void_slots: Vec::new(),
            fork_switch: HashMap::new(),
            generation: Vec::new(),
        }
    }

    /// Next road node in guaranteed clockwise order along the loop.
    pub fn next_clockwise(&self, id: NodeId) -> Option<NodeId> {
        let idx = self.loop_order.iter().position(|&n| n == id)?;
        Some(self.loop_order[(idx + 1) % self.loop_order.len()])
    }

    /// Remove an undirected edge between `a` and `b`.
    pub fn remove_edge(&mut self, a: NodeId, b: NodeId) {
        if let Some(na) = self.nodes.get_mut(a as usize) {
            na.neighbors.retain(|&x| x != b);
        }
        if let Some(nb) = self.nodes.get_mut(b as usize) {
            nb.neighbors.retain(|&x| x != a);
        }
    }

    /// Orthogonal 4-neighbors on the 2D grid.
    pub fn ortho_neighbors(gx: i32, gy: i32) -> [(i32, i32); 4] {
        [(gx + 1, gy), (gx - 1, gy), (gx, gy + 1), (gx, gy - 1)]
    }

    /// Nearest road node to grid cell `(gx, gy)` (prefers orthogonal neighbors, then closest Manhattan).
    pub fn nearest_road_to_grid(&self, gx: i32, gy: i32) -> Option<NodeId> {
        for (nx, ny) in Self::ortho_neighbors(gx, gy) {
            if let Some(GridCell::Road(id)) = self.grid.get(&(nx, ny)) {
                return Some(*id);
            }
        }
        self.nodes
            .iter()
            .min_by_key(|n| (n.gx - gx).abs() + (n.gy - gy).abs())
            .map(|n| n.id)
    }

    /// Every empty grid cell orthogonally adjacent to an existing Road or Terrain cell.
    /// Lets players build the world outward in any direction on the infinite grid.
    pub fn valid_terrain_cells(&self) -> Vec<(i32, i32)> {
        let mut out = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for (&(gx, gy), cell) in &self.grid {
            if matches!(cell, GridCell::Road(_) | GridCell::Terrain { .. }) {
                for nb in Self::ortho_neighbors(gx, gy) {
                    if !self.grid.contains_key(&nb) && seen.insert(nb) {
                        out.push(nb);
                    }
                }
            }
        }
        out.sort();
        out
    }

    /// Every empty grid cell near the Campfire (or adjacent to an existing camp building)
    /// where a permanent Camp building can be placed.
    pub fn valid_building_cells(&self) -> Vec<(i32, i32)> {
        let camp = self.nodes.get(self.campfire as usize);
        let (cx, cy) = camp.map_or((0, 0), |n| (n.gx, n.gy));
        let mut out = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for dy in -3i32..=3 {
            for dx in -3i32..=3 {
                if dx.abs() + dy.abs() <= 3 {
                    let pos = (cx + dx, cy + dy);
                    if !self.grid.contains_key(&pos) && seen.insert(pos) {
                        out.push(pos);
                    }
                }
            }
        }
        for (&(gx, gy), cell) in &self.grid {
            if matches!(cell, GridCell::Building { .. }) {
                for nb in Self::ortho_neighbors(gx, gy) {
                    if !self.grid.contains_key(&nb) && seen.insert(nb) {
                        out.push(nb);
                    }
                }
            }
        }
        out.sort();
        out
    }

    /// Preview the 2 new road cell coordinates `(p1, p2)` and normal `(nx, ny)` if expanding
    /// `node_id -> next_clockwise(node_id)` outward. Allows pushing Terrain 1 cell outward if
    /// the cell behind it is empty; never overwrites Road, Building, or blocked Terrain.
    pub fn preview_road_expand(&self, node_id: NodeId) -> Option<((i32, i32), (i32, i32), (i32, i32))> {
        let pos_idx = self.loop_order.iter().position(|&n| n == node_id)?;
        let next_id = self.loop_order[(pos_idx + 1) % self.loop_order.len()];
        let a = &self.nodes[node_id as usize];
        let b = &self.nodes[next_id as usize];
        let dx = b.gx - a.gx;
        let dy = b.gy - a.gy;
        if dx.abs() + dy.abs() != 1 {
            return None;
        }
        let candidates = [(dy, -dx), (-dy, dx)];
        let (ax, ay) = (a.gx, a.gy);
        let (bx, by) = (b.gx, b.gy);
        for (nx, ny) in candidates {
            let p1 = (ax + nx, ay + ny);
            let p2 = (bx + nx, by + ny);
            let can_use = |p: (i32, i32)| -> bool {
                match self.grid.get(&p) {
                    None => true,
                    Some(GridCell::Terrain { .. }) => {
                        let behind = (p.0 + nx, p.1 + ny);
                        !self.grid.contains_key(&behind)
                    }
                    Some(GridCell::Road(_) | GridCell::Building { .. }) => false,
                }
            };
            if can_use(p1) && can_use(p2) {
                return Some((p1, p2, (nx, ny)));
            }
        }
        None
    }

    /// Push the clockwise road segment `node_id -> next_clockwise(node_id)` outward by 1 grid cell,
    /// shifting any occupied Terrain tiles 1 cell further outward if space behind them is free.
    pub fn expand_road_outward(&mut self, node_id: NodeId) -> Result<(NodeId, NodeId), String> {
        let pos_idx = self
            .loop_order
            .iter()
            .position(|&n| n == node_id)
            .ok_or_else(|| "Select a road tile on the loop.".to_string())?;
        let next_id = self.loop_order[(pos_idx + 1) % self.loop_order.len()];
        let Some((p1, p2, (nx, ny))) = self.preview_road_expand(node_id) else {
            return Err("Blocked - no open space to push the road outward here.".into());
        };

        // Push any occupied terrain tiles 1 cell further outward along (nx, ny).
        if let Some(cell1 @ GridCell::Terrain { .. }) = self.grid.remove(&p1) {
            self.grid.insert((p1.0 + nx, p1.1 + ny), cell1);
        }
        if let Some(cell2 @ GridCell::Terrain { .. }) = self.grid.remove(&p2) {
            self.grid.insert((p2.0 + nx, p2.1 + ny), cell2);
        }

        let id1 = self.nodes.len() as NodeId;
        let id2 = id1 + 1;
        self.nodes.push(Node {
            id: id1,
            gx: p1.0,
            gy: p1.1,
            x: 0,
            y: 0,
            neighbors: Vec::new(),
            site: Site::Empty,
            env: Env::new(),
            hp: 0,
            spawn_timer: 0.0,
            spawn_interval: 0.0,
        });
        self.nodes.push(Node {
            id: id2,
            gx: p2.0,
            gy: p2.1,
            x: 0,
            y: 0,
            neighbors: Vec::new(),
            site: Site::Empty,
            env: Env::new(),
            hp: 0,
            spawn_timer: 0.0,
            spawn_interval: 0.0,
        });
        self.grid.insert(p1, GridCell::Road(id1));
        self.grid.insert(p2, GridCell::Road(id2));

        self.remove_edge(node_id, next_id);
        self.add_edge(node_id, id1);
        self.add_edge(id1, id2);
        self.add_edge(id2, next_id);

        self.loop_order.insert(pos_idx + 1, id2);
        self.loop_order.insert(pos_idx + 1, id1);
        self.ring = self.loop_order.len();
        self.sync_tui_coords();
        Ok((id1, id2))
    }

    /// Project `(gx, gy)` into TUI character-canvas `(x, y)` with >= 3 Manhattan separation.
    pub fn sync_tui_coords(&mut self) {
        if self.nodes.is_empty() {
            return;
        }
        let min_x = self.nodes.iter().map(|n| n.gx).min().unwrap_or(0);
        let max_x = self.nodes.iter().map(|n| n.gx).max().unwrap_or(0);
        let min_y = self.nodes.iter().map(|n| n.gy).min().unwrap_or(0);
        let max_y = self.nodes.iter().map(|n| n.gy).max().unwrap_or(0);
        let span_x = (max_x - min_x).max(1);
        let span_y = (max_y - min_y).max(1);
        let step_x = ((self.canvas_w - 6) / span_x).clamp(3, 8);
        let step_y = ((self.canvas_h - 4) / span_y).clamp(3, 5);
        let ox = (self.canvas_w - span_x * step_x) / 2;
        let oy = (self.canvas_h - span_y * step_y) / 2;
        for n in &mut self.nodes {
            n.x = ox + (n.gx - min_x) * step_x;
            n.y = oy + (n.gy - min_y) * step_y;
        }
    }

    /// True if `id` is a dead-end (degree <= 1).
    pub fn is_dead_end(&self, id: NodeId) -> bool {
        self.nodes
            .get(id as usize)
            .map(|n| n.neighbors.len() <= 1)
            .unwrap_or(false)
    }

    /// Cycle the active signpost branch at a fork junction.
    pub fn toggle_fork(&mut self, node: NodeId) -> Option<NodeId> {
        let nb = self.nodes.get(node as usize)?.neighbors.clone();
        if nb.len() <= 2 {
            return None;
        }
        let cur = self.fork_switch.get(&node).copied();
        let next_idx = match cur.and_then(|c| nb.iter().position(|&x| x == c)) {
            Some(i) => (i + 1) % nb.len(),
            None => 0,
        };
        let chosen = nb[next_idx];
        self.fork_switch.insert(node, chosen);
        Some(chosen)
    }

    /// True when `id` is part of the main ring - the path the hero walks.
    #[inline]
    pub fn on_ring(&self, id: NodeId) -> bool {
        self.loop_order.contains(&id)
    }

    #[inline]
    pub fn node(&self, id: NodeId) -> &Node {
        &self.nodes[id as usize]
    }
    #[inline]
    pub fn node_mut(&mut self, id: NodeId) -> &mut Node {
        &mut self.nodes[id as usize]
    }
    pub fn len(&self) -> usize {
        self.nodes.len()
    }
    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }

    pub fn neighbors(&self, id: NodeId) -> Vec<NodeId> {
        self.nodes[id as usize].neighbors.clone()
    }

    pub fn neighbors_of(&self, id: NodeId) -> &[NodeId] {
        &self.nodes[id as usize].neighbors
    }

    pub fn add_edge(&mut self, a: NodeId, b: NodeId) {
        if a == b {
            return;
        }
        if !self.nodes[a as usize].neighbors.contains(&b) {
            self.nodes[a as usize].neighbors.push(b);
        }
        if !self.nodes[b as usize].neighbors.contains(&a) {
            self.nodes[b as usize].neighbors.push(a);
        }
    }

    pub fn has_edge(&self, a: NodeId, b: NodeId) -> bool {
        self.nodes[a as usize].neighbors.contains(&b)
    }

    /// Breadth-first distances over the graph; unreachable nodes get `u32::MAX`.
    pub fn distances(&self, from: NodeId) -> Vec<u32> {
        let mut dist = vec![u32::MAX; self.nodes.len()];
        let mut q = vec![from];
        dist[from as usize] = 0;
        let mut head = 0;
        while head < q.len() {
            let cur = q[head];
            head += 1;
            let d = dist[cur as usize] + 1;
            for &n in self.nodes[cur as usize].neighbors.iter() {
                if dist[n as usize] == u32::MAX {
                    dist[n as usize] = d;
                    q.push(n);
                }
            }
        }
        dist
    }

    /// Distance from a node to the nearest node satisfying `pred`.
    /// Hop distance between two nodes. Graph has no Euclidean metric, so this
    /// is a BFS hop count; unreachable pairs report `u32::MAX`.
    pub fn dist(&self, a: NodeId, b: NodeId) -> u32 {
        let d = self.distances(a);
        let i = b as usize;
        if i < d.len() { d[i] } else { u32::MAX }
    }

    pub fn nearest(&self, from: NodeId, pred: &dyn Fn(&Node) -> bool) -> (NodeId, u32) {
        let dist = self.distances(from);
        let mut best = from;
        let mut bd = u32::MAX;
        for (i, n) in self.nodes.iter().enumerate() {
            if dist[i] < bd && pred(n) {
                bd = dist[i];
                best = i as NodeId;
            }
        }
        (best, bd)
    }

    /// Shortest path as a list of node ids, excluding the start node.
    pub fn path(&self, from: NodeId, to: NodeId) -> Vec<NodeId> {
        if from == to {
            return Vec::new();
        }
        let mut prev: Vec<Option<NodeId>> = vec![None; self.nodes.len()];
        let mut seen = vec![false; self.nodes.len()];
        let mut q = vec![from];
        seen[from as usize] = true;
        let mut head = 0;
        let mut found = false;
        while head < q.len() && !found {
            let cur = q[head];
            head += 1;
            for &n in self.nodes[cur as usize].neighbors.iter() {
                if seen[n as usize] {
                    continue;
                }
                seen[n as usize] = true;
                prev[n as usize] = Some(cur);
                if n == to {
                    found = true;
                    break;
                }
                q.push(n);
            }
        }
        if !seen[to as usize] {
            return Vec::new();
        }
        let mut out = Vec::new();
        let mut cur = to;
        while cur != from {
            out.push(cur);
            match prev[cur as usize] {
                Some(p) => cur = p,
                None => break,
            }
        }
        out.reverse();
        out
    }

    pub fn site_at(&self, id: NodeId) -> Site {
        self.nodes[id as usize].site
    }

    pub fn cards(&self) -> Vec<(NodeId, CardKind, u8)> {
        self.nodes
            .iter()
            .filter_map(|n| n.card().map(|(k, l)| (n.id, k, l)))
            .collect()
    }

    pub fn card_count(&self) -> usize {
        self.nodes.iter().filter(|n| n.card().is_some()).count()
    }

    pub fn placed_kinds(&self) -> Vec<CardKind> {
        self.nodes.iter().filter_map(|n| n.kind()).collect()
    }

    // ------------------------------------------------------------------
    // Generation
    // ------------------------------------------------------------------

    /// Build a compact clockwise orthogonal grid loop centered around the Campfire `(0, 0)`.
    /// Starter terrain tiles are placed directly adjacent to the road (never floating/unconnected),
    /// and the grid extends infinitely outward as cards and Road detours are placed.
    pub fn generate(ring: usize, _spurs: usize, rng: &mut crate::rng::Rng) -> Map {
        let mut m = Map::new();
        // Choose compact rectangle dimensions (width_cells x height_cells) matching `ring`.
        // Perimeter = 2 * (w + h). For default ring=14 -> 5x4 rectangle (perimeter 14).
        let target_half = (ring / 2).clamp(6, 12) as i32;
        let h_cells = (target_half / 2).clamp(3, 5);
        let w_cells = (target_half - h_cells).max(4);

        // Build exact clockwise orthogonal perimeter starting at top-left (0, 0) [Campfire]:
        // Top: (0,0) -> (w_cells, 0)
        // Right: (w_cells, 1) -> (w_cells, h_cells)
        // Bottom: (w_cells-1, h_cells) -> (0, h_cells)
        // Left: (0, h_cells-1) -> (0, 1)
        let mut coords: Vec<(i32, i32)> = Vec::new();
        for x in 0..=w_cells {
            coords.push((x, 0));
        }
        for y in 1..=h_cells {
            coords.push((w_cells, y));
        }
        for x in (0..w_cells).rev() {
            coords.push((x, h_cells));
        }
        for y in (1..h_cells).rev() {
            coords.push((0, y));
        }

        let n = coords.len();
        for (i, &(gx, gy)) in coords.iter().enumerate() {
            let id = i as NodeId;
            m.nodes.push(Node {
                id,
                gx,
                gy,
                x: 0,
                y: 0,
                neighbors: Vec::new(),
                site: if i == 0 { Site::Campfire } else { Site::Empty },
                env: Env::new(),
                hp: 0,
                spawn_timer: 0.0,
                spawn_interval: 0.0,
            });
            m.loop_order.push(id);
            m.grid.insert((gx, gy), GridCell::Road(id));
        }
        for i in 0..n {
            m.add_edge(i as NodeId, ((i + 1) % n) as NodeId);
        }
        m.campfire = 0;
        m.ring = n;
        m.sync_tui_coords();
        m.generation
            .push(format!("clockwise grid loop of {n} tiles ({w_cells}x{h_cells}), campfire at (0,0)"));

        // Place 3 starter terrain tiles strictly orthogonally adjacent to the outer road
        // (zero floating unconnected tiles).
        let outer_candidates: Vec<(i32, i32)> = m
            .valid_terrain_cells()
            .into_iter()
            .filter(|&(gx, gy)| gx < 0 || gx > w_cells || gy < 0 || gy > h_cells)
            .collect();
        let starter_kinds = [CardKind::Forest, CardKind::Meadow, CardKind::Mountain];
        let mut placed = 0;
        let mut used_idx = Vec::new();
        for &kind in &starter_kinds {
            if outer_candidates.is_empty() {
                break;
            }
            for _ in 0..20 {
                let pick = rng.urange(0, outer_candidates.len());
                if used_idx.contains(&pick) {
                    continue;
                }
                let pos = outer_candidates[pick];
                // Spread them out slightly so they frame the loop nicely.
                if used_idx.iter().any(|&ui| {
                    let prev = outer_candidates[ui];
                    (prev.0 - pos.0).abs() + (prev.1 - pos.1).abs() < 3
                }) {
                    continue;
                }
                used_idx.push(pick);
                let interval = hub_spawn_interval(kind, 1);
                m.grid.insert(
                    pos,
                    GridCell::Terrain {
                        kind,
                        level: 1,
                        day: 0,
                        env: Env::new(),
                        spawn_timer: if interval > 0.0 { interval * 0.65 } else { 0.0 },
                        spawn_interval: interval,
                    },
                );
                placed += 1;
                break;
            }
        }
        m.generation.push(format!("{placed} adjacent starter terrain tiles"));
        m
    }
}

impl Default for Map {
    fn default() -> Self {
        Map::new()
    }
}

/// Rasterise an edge between two node coordinates into canvas points + glyphs.
///
/// Plain Bresenham, in *cell* space. The 2:1 character aspect is already encoded in
/// the coordinates: a cell is taller than it is wide, so a line that looks 45 degrees
/// on screen is `dy = dx / 2` in cells and rasterises to a shallow run of `-`. An
/// earlier revision scaled the vertical delta here to "correct" for the aspect, which
/// only fights the coordinates -- it made the walk overshoot `b` and never terminate,
/// so the 300-step guard silently swallowed the runaway.
pub fn line_glyphs(ax: i32, ay: i32, bx: i32, by: i32) -> Vec<((i32, i32), char)> {
    let dx = bx - ax;
    let dy = by - ay;
    let adx = dx.abs();
    let ady = dy.abs();
    let sx = if dx >= 0 { 1 } else { -1 };
    let sy = if dy >= 0 { 1 } else { -1 };
    let glyph = if adx >= ady { '-' } else { '|' };
    let mut pts = Vec::with_capacity((adx.max(ady) + 1) as usize);
    let mut err = adx - ady;
    let mut x = ax;
    let mut y = ay;
    // Both axes may advance on the same step, and the walk stops the moment it lands
    // on `b`, so `adx + ady + 2` is a hard ceiling rather than a fudge factor.
    for _ in 0..(adx + ady + 2) {
        let e2 = err * 2;
        if e2 > -ady {
            x += sx;
            err -= ady;
        }
        if e2 < adx {
            y += sy;
            err += adx;
        }
        pts.push(((x, y), glyph));
        if x == bx && y == by {
            break;
        }
    }
    pts
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rng::Rng;

    #[test]
    fn generated_loop_is_connected_and_has_campfire() {
        let mut r = Rng::new(9);
        let m = Map::generate(20, 3, &mut r);
        let d = m.distances(0);
        assert!(d.iter().all(|&x| x != u32::MAX), "disconnected graph");
        assert!(m.node(m.campfire).is_campfire());
        assert!(m.node(0).neighbors.len() >= 2);
    }

    #[test]
    fn nodes_are_spaced_out() {
        let mut r = Rng::new(3);
        for seed in 0..15 {
            let m = Map::generate(16 + (seed % 10) as usize, 4, &mut r);
            for i in 0..m.len() {
                for j in i + 1..m.len() {
                    let (a, b) = (m.node(i as u32), m.node(j as u32));
                    assert!(
                        (a.x - b.x).abs() + (a.y - b.y).abs() >= 3,
                        "nodes too close: ({},{}) ({},{})",
                        a.x,
                        a.y,
                        b.x,
                        b.y
                    );
                }
            }
        }
    }

    #[test]
    fn path_finds_route() {
        let mut r = Rng::new(11);
        let m = Map::generate(16, 2, &mut r);
        let p = m.path(1, 9);
        assert!(!p.is_empty());
        assert_eq!(*p.last().unwrap(), 9);
    }

    #[test]
    fn lines_terminate() {
        let pts = line_glyphs(2, 2, 40, 14);
        assert!(!pts.is_empty());
        assert!(pts.len() < 200);
    }

    #[test]
    fn loop_walks_clockwise_and_expands_outward() {
        let mut r = Rng::new(42);
        let mut m = Map::generate(14, 0, &mut r);
        assert_eq!(m.node(0).gx, 0);
        assert_eq!(m.node(0).gy, 0);
        let n1 = m.next_clockwise(0).unwrap();
        assert_eq!((m.node(n1).gx, m.node(n1).gy), (1, 0), "first step from campfire must go right (clockwise)");
        let before = m.ring;
        let (a, b) = m.expand_road_outward(1).expect("road should expand outward");
        assert_eq!(m.ring, before + 2);
        assert_eq!(m.next_clockwise(1), Some(a));
        assert_eq!(m.next_clockwise(a), Some(b));
    }
}
