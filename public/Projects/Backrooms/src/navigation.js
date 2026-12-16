import { baseline, stratum } from './world/layout.js';
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const axes = ['x', 'y', 'z'];
const directions = [[1,0], [-1,0], [0,1], [0,-1]];

// Sweep an upright box by intersecting the segment with expanded collider slabs.
// A zero-size sweep is also the visibility ray. Never retain the borrowed query.
export function firstHit(grid, a, b, radius = 0, height = 0, ignore = null) {
  const min = {}, max = {};
  for (const k of axes) {
    min[k] = Math.min(a[k], b[k]) - (k === 'y' ? 0 : radius);
    max[k] = Math.max(a[k], b[k]) + (k === 'y' ? height : radius);
  }
  let hit = null, nearest = Infinity;
  for (const col of grid.query({ min, max })) {
    if (ignore && (col === ignore || col.userData === ignore || col.worldObject === ignore ||
        col.userData.worldObject === ignore || col.userData.rootMesh === ignore)) continue;
    const box = col.userData.bbox;
    let enter = 0, exit = 1;
    for (const k of axes) {
      const lo = box.min[k] - (k === 'y' ? height : radius) - a[k];
      const hi = box.max[k] + (k === 'y' ? 0 : radius) - a[k];
      const d = b[k] - a[k];
      if (!d) {
        if (lo > 0 || hi < 0) { exit = -1; break; }
      } else {
        enter = Math.max(enter, (d > 0 ? lo : hi) / d);
        exit = Math.min(exit, (d > 0 ? hi : lo) / d);
      }
    }
    if (enter <= exit && enter < nearest) { nearest = enter; hit = col; }
  }
  return hit;
}

class Frontier {
  heap = [];
  push(node) {
    const h = this.heap;
    let i = h.length;
    while (i && h[(i-1)>>1].priority > node.priority) {
      h[i] = h[(i-1)>>1];
      i = (i-1)>>1;
    }
    h[i] = node;
  }
  pop() {
    const h = this.heap, top = h[0], last = h.pop();
    if (h.length) {
      let i = 0;
      while (2*i+1 < h.length) {
        let j = 2*i+1;
        if (h[j+1]?.priority < h[j].priority) j++;
        if (last.priority <= h[j].priority) break;
        h[i] = h[j];
        i = j;
      }
      h[i] = last;
    }
    return top;
  }
}

export class Navigation {
  constructor(world) {
    this.world = world;
    this.layers = new Map();
    this.support = new WeakMap();
    this.links = new Set();
    this.invalidate();
  }

  invalidate(chunk) {
    if (chunk) this.support.delete(chunk);
    this.layers.clear();
    this.version = this.world.collisions.revision;
  }

  floor(p) {
    const h = this.world.layerHeight;
    return h ? Math.floor(p.y / h) * h : baseline(p.y);
  }

  layer(p, radius, height) {
    if (this.version !== this.world.collisions.revision) this.invalidate();
    const y = this.floor(p);
    const key = [y, radius, height].join();
    if (!this.layers.has(key)) this.layers.set(key, new Layer(this, y, radius, height));
    return this.layers.get(key);
  }

  supported(x, y, z) {
    const w = this.world, s = w.voxelSize;
    const chunk = w.loadedChunks.get([Math.floor(x/w.chunkWidth), w.layerHeight ? y/w.layerHeight : stratum(y), Math.floor(z/w.chunkDepth)].join());
    if (!chunk) return false;
    let tiles = this.support.get(chunk);
    if (!tiles) {
      tiles = new Set();
      for (const o of chunk.objects) {
        if (o.instancedMesh && !o.destroyed && ['floor','subfloor','water'].includes(o.type))
          tiles.add([Math.floor(o.position.x/s), Math.floor(o.position.z/s)].join());
      }
      for (const n of chunk.backing??[])
        tiles.add([chunk.cx*8+n%8,chunk.cz*8+(n>>3)].join());
      // Stair lanes use directed transfers, never a flat shortcut.
      if (chunk.plan?.up != null) for(let j=2;j<=5;j++)
        tiles.delete([chunk.cx*8+chunk.plan.up,chunk.cz*8+j].join());
      this.support.set(chunk, tiles);
    }
    return tiles.has([Math.floor(x/s), Math.floor(z/s)].join());
  }

  // Directed, world-space foot positions. Only cross at a validated entrance.
  traversal(layer, p, goal) {
    const candidates = [...this.links].filter(l=>this.floor(l.from)===layer.y && this.floor(l.to)===this.floor(goal));
    candidates.sort((a,b)=>distance(p,a.from)-distance(p,b.from));
    for (const { from, to, via, kind } of candidates) {
      if (kind) {
        const clear = (a,b)=>!firstHit(this.world.collisions,layer.point(a),
          {...b,y:b.y+0.1},layer.radius,layer.height);
        if (!clear(from,via??to) || (via && !clear(via,to))) continue;
      }
      const exit = this.layer(to, layer.radius, layer.height);
      if (!exit.clear(to, to) || !layer.clear(from, from)) continue;
      if (distance(p, from) <= 0.3 && layer.clear(p, from)) return { exit: to };
      // A grid corner is 0.354 m from the closest center. Finish the last
      // fraction off-grid so arbitrary entrance coordinates remain reachable.
      const path = layer.path(p, from, 0.5, q => layer.clear(q, from));
      if (path) path.push(from);
      if (path) return { path };
    }
    return null;
  }
}

class Layer {
  constructor(nav, y, radius, height) {
    Object.assign(this, { nav, y, radius, height, cells: new Map() });
    this.grid = nav.world.collisions;
  }

  point(p) { return { x: p.x, z: p.z, y: this.y + 0.1 }; }

  clear(a, b, phase = false) {
    if (!phase && firstHit(this.grid, this.point(a), this.point(b), this.radius, this.height)) return false;
    const steps = Math.max(1, Math.ceil(distance(a,b) / 0.4));
    for (let i = 1; i <= steps; i++) {
      if (!this.nav.supported(a.x+(b.x-a.x)*i/steps, this.y, a.z+(b.z-a.z)*i/steps)) return false;
    }
    return true;
  }

  cell(i,j) {
    const key = i + ',' + j;
    if (!this.cells.has(key)) {
      const p = { x: i/2 + 0.25, y: this.y + 0.1, z: j/2 + 0.25, i, j };
      if (!this.clear(p,p)) this.cells.set(key, null);
      else {
        p.cost = firstHit(this.grid, p, p, this.radius+0.3, this.height) ? 1.6 : 1;
        this.cells.set(key,p);
      }
    }
    return this.cells.get(key);
  }

  anchor(p) {
    let best = null, d = Infinity;
    for (let i=-1; i<=1; i++) for (let j=-1; j<=1; j++) {
      const c = this.cell(Math.floor(p.x*2)+i, Math.floor(p.z*2)+j);
      if (c && distance(p,c) < d && this.clear(p,c)) {
        best = c;
        d = distance(p,c);
      }
    }
    return best;
  }

  // Both reverse Dijkstra and forward A* use the same swept edges.
  search(start, heuristic = () => 0) {
    const open = new Frontier(), seen = new Map();
    open.push({ cell:start, cost:0, priority:0, prev:null });
    return { open, seen, heuristic };
  }

  expand({open,seen,heuristic}) {
    while (open.heap.length) {
      const n = open.pop(), c = n.cell;
      if (seen.has(c)) continue;
      seen.set(c,n);
      if (!c.edges) {
        c.edges = directions.map(([i,j]) => this.cell(c.i+i,c.j+j))
          .filter(next => next && this.clear(c,next));
      }
      for (const next of c.edges) {
        if (seen.has(next)) continue;
        const cost = n.cost + (c.cost + next.cost)/4;
        open.push({ cell:next, prev:n, cost, priority:cost+heuristic(next) });
      }
      return n;
    }
    return null;
  }

  flow(p, goal, time) {
    const start = this.anchor(p);
    if (!start) return null;
    // Give distant pursuers time to settle while the player sprints.
    if (!this.goal || (distance(this.goal,goal) > 0.6 && time-this.started >= 0.35)) {
      // The player can hug a wall more closely than a wide actor.
      const end = this.anchor(goal) || this.nearGoal(goal);
      if (!end) return null;
      this.goal = { x:goal.x,z:goal.z };
      this.started = time;
      this.field = this.search(end);
    }
    if (this.frame !== time) {
      this.frame = time;
      this.remaining = 320;
    }
    const f = this.field;
    while (!f.seen.has(start) && this.remaining > 0 && f.open.heap.length) {
      this.remaining--;
      this.expand(f);
    }
    let n = f.seen.get(start);
    if (!n) return null;
    for (let i=0; i<8 && n.prev && this.clear(p,n.prev.cell); i++) n = n.prev;
    return n.cell;
  }

  nearGoal(goal) {
    let best = null;
    for (let i=-2;i<=2;i++) for (let j=-2;j<=2;j++) {
      const c = this.cell(Math.floor(goal.x*2)+i,Math.floor(goal.z*2)+j);
      if (c && (!best || distance(c,goal)<distance(best,goal)) &&
          !firstHit(this.grid,c,this.point(goal))) best = c;
    }
    return best;
  }

  path(p, goal, reach, visible = () => true, budget = 1200) {
    if (distance(p,goal)<=reach && visible(p)) return [];
    const start = this.anchor(p);
    if (!start) return null;
    const search = this.search(start, c => Math.max(0,distance(c,goal)-reach));
    while (budget-- > 0) {
      let n = this.expand(search);
      if (!n) break;
      if (distance(n.cell,goal)>reach || !visible(n.cell)) continue;
      const route = [];
      for (; n; n=n.prev) route.push(n.cell);
      return route.reverse();
    }
    return null;
  }
}
