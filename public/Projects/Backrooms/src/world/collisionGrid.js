// World-space static boxes. Remove and re-add a collider if its bounds change.
export class CollisionGrid {
  constructor(size = 2) {
    this.size = size;
    this.revision = 0;
    this.columns = new Map();
    this.results = [];
    this.candidates = 0;
  }

  add(col) { this.change(col, true); }
  remove(col) { this.change(col, false); }

  change(col, insert) {
    const box = col.userData?.bbox;
    if (!box) return;
    this.revision++;
    const { min, max } = box;
    for (let x = Math.floor(min.x / this.size); x <= Math.floor(max.x / this.size); x++) {
      let column = this.columns.get(x);
      if (!column) {
        if (!insert) continue;
        this.columns.set(x, column = new Map());
      }
      for (let z = Math.floor(min.z / this.size); z <= Math.floor(max.z / this.size); z++) {
        let cell = column.get(z);
        if (insert) {
          if (!cell) column.set(z, cell = new Set());
          cell.add(col);
        } else if (cell) {
          cell.delete(col);
          if (!cell.size) column.delete(z);
        }
      }
      if (!column.size) this.columns.delete(x);
    }
  }

  // Borrowed until the next query. Only emit from the first shared cell.
  query({ min, max }) {
    const out = this.results;
    out.length = 0;
    const x0 = Math.floor(min.x / this.size), z0 = Math.floor(min.z / this.size);
    const x1 = Math.floor(max.x / this.size), z1 = Math.floor(max.z / this.size);
    for (let x = x0; x <= x1; x++) {
      const column = this.columns.get(x);
      if (!column) continue;
      for (let z = z0; z <= z1; z++) {
        const cell = column.get(z);
        if (!cell) continue;
        for (const col of cell) {
          const b = col.userData.bbox;
          if (b.max.y < min.y || b.min.y > max.y) continue;
          if (x > x0 && b.min.x < x * this.size) continue;
          if (z > z0 && b.min.z < z * this.size) continue;
          out.push(col);
        }
      }
    }
    this.candidates += out.length;
    return out;
  }
}
