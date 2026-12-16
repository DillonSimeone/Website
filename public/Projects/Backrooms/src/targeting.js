// Ray vs upright rig bounds. Distances are measured along a normalized ray.
function entry(o, d, p, radius, bottom, top, far) {
  let near = 0;
  for (const axis of ['x', 'y', 'z']) {
    const offset = p[axis] - o[axis];
    const lo = offset + (axis === 'y' ? bottom : -radius);
    const hi = offset + (axis === 'y' ? top : radius);
    if (!d[axis]) {
      if (lo > 0 || hi < 0) return Infinity;
      continue;
    }
    const a = lo / d[axis], b = hi / d[axis];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return Infinity;
  }
  return near;
}

export function firstEnemy(origin, dir, entities, reach, wall = Infinity, skip) {
  let best = null;
  for (const ent of entities) {
    if (ent.dying || skip?.has(ent)) continue;
    const distance = entry(origin, dir, ent.mesh.position, ent.halfW, 0, ent.height, reach);
    if (distance < wall && (!best || distance < best.distance)) {
      best = { ent, distance };
    }
  }
  return best;
}

export function firstNearby(origin, dir, pickups, range, limit = Infinity, radius = 0.18) {
  let best;
  for (const p of pickups) {
    const pos = p.mesh.position;
    if (pos.distanceTo(origin) >= range) continue;
    const distance = entry(origin, dir, pos, radius, -radius, radius, range);
    if (distance < limit) {
      best = {item: p, distance};
      limit = distance;
    }
  }
  return best;
}

export function surfaceAction(obj, distance, item) {
  if (distance >= 3.8 || !obj || !(obj.hp > 0) || obj.destroyed) return '';
  if (item?.id === 'breaching_charge') return 'THROW CHARGE';
  if (obj.isScaffolding) return 'W / CLIMB';
  if (obj.isJumpPad) return 'STEP ON PAD';
  if (item && item.id !== 'prybar') return '';
  return obj.requiresExplosive ? 'CHARGE REQUIRED' : 'MINE';
}
