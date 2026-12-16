import { distance, firstHit } from './navigation.js';

const swing = { windup:0.35, travel:0, recovery:0.35, damage:1 };
const lunge = { windup:0.65, travel:0.15, recovery:0.9, damage:0.55 };
const reachExtension = 2.5;

export function backpedalSpeed(seconds, speed) {
  const fatigue = Math.min(1, Math.max(0, (seconds-1.2)/0.8));
  return speed + (Math.min(speed,1.65)-speed)*fatigue;
}

export function attackPose(ent) {
  if (!ent.attackAnim) return {attackProgress:0, charge:0};
  const a = ent.attack;
  const remaining = ent.attackAnim-a.recovery;
  if (remaining <= 0) return {attackProgress:1-ent.attackAnim/(2*a.recovery), charge:0};
  if (a === swing) return {attackProgress:0.5*(1-remaining/a.windup), charge:0};
  const launch = Math.max(0,1-remaining/a.travel);
  return {attackProgress:launch*0.5, charge:(1-launch)*Math.min(1,1-(remaining-a.travel)/a.windup)};
}

function dash(ent, layer, goal, same, dt) {
  const p = ent.mesh.position, yaw = ent.mesh.rotation.y;
  const x = Math.sin(yaw), z = Math.cos(yaw);
  let step = reachExtension*dt/lunge.travel;
  // Stop short of the player only if they are still in the committed lane.
  const dx = goal.x-p.x, dz = goal.z-p.z, forward = dx*x+dz*z;
  if (same && forward >= 0 && Math.abs(dx*z-dz*x) < ent.navHalfW+0.35) {
    step = Math.min(step,Math.max(0,forward-ent.navHalfW-0.35));
  }
  const end = {x:p.x+x*step,z:p.z+z*step};
  if (!layer.clear(p,end)) ent.blocked = true;
  else Object.assign(p,end);
}

export function personality(bp, stats) {
  if (bp.id === 'strata_warden') return 'flank';
  if (stats.canPhase || bp.id === 'phase_wraith') return 'phase';
  if (bp.id === 'shadow_stalker') return 'stalk';
  if (bp.isBoss) return 'flank';
  return 'pursue';
}

function sight(layer, ent, target, ignore) {
  const p = ent.mesh.position;
  return firstHit(layer.grid, { ...p, y:p.y + Math.min(1.3, ent.height*0.65) }, target, 0, 0, ignore);
}

function surface(p, col) {
  const {min,max} = col.userData.bbox;
  return { x:Math.max(min.x,Math.min(max.x,p.x)), y:p.y+1,
    z:Math.max(min.z,Math.min(max.z,p.z)) };
}

function contact(layer, ent, target, barrier) {
  const p = ent.mesh.position, yaw = ent.mesh.rotation.y;
  const d = distance(p,target);
  return d <= ent.navHalfW + 1.2 && target.y >= p.y && target.y <= p.y+ent.height+0.8 &&
    (target.x-p.x)*Math.sin(yaw)+(target.z-p.z)*Math.cos(yaw) >= d*0.55 &&
    !sight(layer,ent,target,barrier) && layer.clear(p,p);
}

export function separation(ent, crowd, dx, dz) {
  const p = ent.mesh.position;
  let x = 0, z = 0;
  for (const other of crowd) {
    if (other === ent || other.dying) continue;
    const q = other.mesh.position;
    if (Math.abs(p.y-q.y)>0.5) continue;
    const gap = ent.navHalfW + other.navHalfW + 0.15;
    const ax = p.x-q.x, az = p.z-q.z;
    const d = Math.hypot(ax,az);
    if (d > gap+0.65) continue;
    if (!d) { x += ent.order < other.order ? -1 : 1; continue; }
    const push = Math.max(0, gap-d)*3/d;
    x += ax*push;
    z += az*push;
    // Yield sideways before running into a slower actor in the doorway.
    if (ax*dx+az*dz < -0.8*d) {
      const side = ax*dz-az*dx >= 0 ? 1 : -1;
      x += dz*side*0.55;
      z -= dx*side*0.55;
    }
  }
  return {x,z};
}

function pursuit(ent, layer, goal, visible, dt, frame) {
  const p = ent.mesh.position;
  if (visible) {
    ent.memory = { ...goal };
    ent.search = 2.5;
  } else if (ent.search > 0) {
    ent.search -= dt;
    if (distance(p,ent.memory)>0.35 && layer.clear(p,ent.memory)) return ent.memory;
    ent.search = 0;
  }
  if ((ent.style === 'phase' || ent.canPhase) && (!visible || !layer.clear(p,p))) {
    // When the player hugs a wall, emerge in nearby free space.
    const exit = layer.clear(goal,goal) ? goal : layer.nearGoal(goal);
    if (exit && layer.clear(p,exit,true)) return exit;
  }
  if (visible && layer.clear(p,goal)) {
    const d = distance(p,goal);
    if (ent.style === 'flank' && d>3) {
      const side = ent.order%2 ? 2 : -2;
      const flank = { x:goal.x+side*(goal.z-p.z)/d, z:goal.z-side*(goal.x-p.x)/d };
      if (layer.clear(p,flank)) return flank;
    }
    return goal;
  }
  return layer.flow(p,goal,frame);
}

export function advance(ent, crowd, world, player, dt, frame, notify) {
  const p = ent.mesh.position, goal = player.camera.position;
  const nav = world.navigation, layer = nav.layer(p,ent.navHalfW,ent.navHeight);
  const same = layer.y === nav.floor(goal);
  const phase = ent.style === 'phase' || ent.canPhase;
  const obstruction = same ? sight(layer,ent,goal) : null;
  const barrier = !phase && obstruction?.userData?.isBarricade ? obstruction : null;
  const target = barrier ? surface(p,barrier) : goal;
  const d = distance(p,target);
  if (same || !nav.links.size) ent.link = null;
  const busy = ent.attackAnim > 0;
  ent.attackCd -= dt;
  ent.lungeCd = (ent.lungeCd ?? 0)-dt;
  if (busy) {
    const a = ent.attack;
    const before = ent.attackAnim;
    ent.attackAnim = Math.max(0,before-dt);
    const travel = Math.min(before,a.recovery+a.travel)-Math.max(ent.attackAnim,a.recovery);
    if (travel > 1e-9 && !ent.blocked) dash(ent,layer,goal,same,travel);
    if (before > a.recovery && ent.attackAnim <= a.recovery) {
      const b = ent.barrier;
      const victim = b ? surface(p,b) : goal;
      if (!ent.blocked && (b ? world.extraCollidables.includes(b) : same) && contact(layer,ent,victim,b)) {
        if (b) {
          b.userData.hp -= ent.damage;
          if (b.userData.hp <= 0) world.removeObject(b);
        } else {
          const damage = Math.round(ent.damage*a.damage);
          player.takeDamage(damage, p);
          notify(`${a === lunge ? 'LUNGE' : 'HIT'} BY ${ent.name.toUpperCase()} (-${damage} HP)`, 'red');
        }
      }
      ent.barrier = null;
    }
  }

  let dx = 0, dz = 0, speed = 0;
  ent.staggerCd = Math.max(0, (ent.staggerCd || 0) - dt);
  ent.stagger = Math.max(0, (ent.stagger || 0) - dt);
  if (!busy && !ent.stagger) {
    let waypoint;
    if (!same) {
      ent.search = 0;
      if (nav.links.size && (!ent.link || frame >= ent.link.retry || ent.link.layer !== layer)) {
        const route = nav.traversal(layer,p,goal);
        if (route?.exit) {
          Object.assign(p,route.exit);
          ent.link = null;
          return 0;
        }
        ent.link = {layer, path:route?.path, retry:frame+0.5};
      }
      const path = ent.link?.path;
      while (path?.length && distance(p,path[0])<0.06) path.shift();
      waypoint = path?.[0];
    } else if (!obstruction && ent.attackCd <= 0 && ent.lungeCd <= 0 &&
        d > ent.navHalfW+1.2 && d <= ent.navHalfW+1.2+(player.backpedalTime ? 0.75 : reachExtension) &&
        layer.clear(p,p) && layer.clear(p,goal)) {
      ent.mesh.rotation.y = Math.atan2(goal.x-p.x,goal.z-p.z);
      ent.attack = lunge;
      ent.attackAnim = lunge.windup+lunge.travel+lunge.recovery;
      ent.lungeCd = 5+Math.random()*3;
      ent.blocked = false;
      ent.barrier = null;
    } else if ((!obstruction || barrier) && d <= ent.navHalfW+1.2 && layer.clear(p,p)) {
      ent.mesh.rotation.y = Math.atan2(target.x-p.x,target.z-p.z);
      if (ent.attackCd <= 0 && contact(layer,ent,target,barrier)) {
        ent.attackCd = 1.1;
        ent.attack = swing;
        ent.attackAnim = swing.windup+swing.recovery;
        ent.blocked = false;
        ent.barrier = barrier;
      } else if (!barrier && d < ent.navHalfW+0.55) {
        waypoint = {x:2*p.x-goal.x,z:2*p.z-goal.z};
      }
    } else {
      waypoint = pursuit(ent,layer,goal,!obstruction,dt,frame);
      if (!waypoint && barrier && d > 0 && layer.clear(p,{
        x:p.x+(target.x-p.x)*0.1/d, z:p.z+(target.z-p.z)*0.1/d
      })) waypoint = target;
    }
    if (waypoint && distance(p,waypoint) > 0.001) {
      const length = distance(p,waypoint);
      dx = (waypoint.x-p.x)/length;
      dz = (waypoint.z-p.z)/length;
      speed = Math.min(length/dt,ent.speed*(ent.style==='stalk' && !obstruction && d>5 ? 0.45 : 1));
      if (d > ent.navHalfW+1.2 || obstruction) ent.mesh.rotation.y = Math.atan2(dx,dz);
    }
  }

  // Retire stranded actors without rewards so an isolated room cannot stall a wave.
  // Measure displacement over time, not requested velocity or tiny crowd nudges.
  if (busy || ent.attackAnim || !ent.checkpoint || distance(p,ent.checkpoint)>0.6) {
    ent.checkpoint = {x:p.x,z:p.z};
    ent.stranded = 0;
  } else {
    ent.stranded += dt;
  }
  const repel = ent.attackAnim ? {x:0,z:0} : separation(ent,crowd,dx,dz);
  const x = p.x + (ent.knockX + dx*speed + repel.x)*dt;
  const z = p.z + (ent.knockZ + dz*speed + repel.z)*dt;
  ent.knockX *= Math.max(0,1-dt*10);
  ent.knockZ *= Math.max(0,1-dt*10);
  if (x === p.x && z === p.z) return 0;
  if (layer.clear(p,{x,z},phase)) { p.x=x; p.z=z; }
  else if (layer.clear(p,{x,z:p.z},phase)) p.x=x;
  else if (layer.clear(p,{x:p.x,z},phase)) p.z=z;
  return speed;
}
