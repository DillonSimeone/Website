import test from 'node:test';
import assert from 'node:assert/strict';
import { CollisionGrid } from '../src/world/collisionGrid.js';
import { Navigation, firstHit, distance } from '../src/navigation.js';
import { advance, personality, separation, attackPose, backpedalSpeed } from '../src/encounter.js';

const point = (x,z,y=0) => ({x,y,z});
function arena() {
  const collisions = new CollisionGrid();
  const world = { collisions, chunkWidth:12, chunkDepth:12, layerHeight:20, voxelSize:1.5,
    loadedChunks:new Map(), extraCollidables:[],
    removeObject(col) { collisions.remove(col); this.extraCollidables.splice(this.extraCollidables.indexOf(col),1); }
  };
  for (const y of [0,-20]) {
    const objects = [];
    for (let x=0.75;x<12;x+=1.5) for (let z=0.75;z<12;z+=1.5)
      objects.push({instancedMesh:{},type:'floor',position:point(x,z,y)});
    world.loadedChunks.set([0,y/20,0].join(),{objects});
  }
  world.navigation = new Navigation(world);
  world.wall = (x,z,X,Z,isBarricade=false) => {
    const c = {userData:{bbox:{min:point(x,z),max:point(X,Z,3)},isBarricade,hp:10}};
    collisions.add(c);
    if (isBarricade) world.extraCollidables.push(c);
    return c;
  };
  return world;
}
const actor = (x,z,order=1) => ({
  mesh:{position:point(x,z),rotation:{y:0}}, order, name:'test', height:2,navHalfW:0.38,
  navHeight:1.7, speed:3, knockX:0, knockZ:0, attackAnim:0, attackCd:0, damage:10
});
const human = (x,z) => ({camera:{position:point(x,z,1.6)},hp:100,takeDamage(n){this.hp-=n;}});
function step(w,e,h,t,group=[e]) { advance(e,group,w,h,0.05,t,()=>{}); }

test('width, clearance, stacked occupancy and streaming invalidation',()=>{
  const w=arena(), nav=w.navigation, p=point(1,5.25), q=point(10,5.25);
  w.wall(5,0,6,4.75);
  const wall=w.wall(5,5.75,6,12);
  const small=nav.layer(p,0.38,1.7), wide=nav.layer(p,0.55,2);
  assert.ok(small.path(p,q,0.5));
  assert.ok(small.cell(10,10).cost>small.cell(2,2).cost);
  assert.equal(wide.path(p,q,0.5),null);
  assert.ok(nav.layer(point(1,5,-20),0.55,2).clear(p,q));
  w.collisions.remove(wall);
  const opened=nav.layer(p,0.55,2);
  assert.equal(opened.clear(p,q),false);
  assert.ok(opened.clear(point(1,6),point(10,6)));
  assert.ok(opened.path(p,q,0.5));
  w.loadedChunks.delete('0,0,0');
  nav.invalidate();
  assert.equal(nav.layer(p,0.38,1.7).anchor(p),null);
});

test('shared flow rounds a corner and separates a doorway crowd',()=>{
  const w=arena(), h=human(10,2);
  w.wall(5,0,6,6);
  w.wall(5,8,6,12);
  const group=[actor(2,2,1),actor(2,2,2),actor(2,3,3)];
  assert.ok(separation(group[0],group,1,0).x<0);
  for (let t=0;t<190;t++) for (const e of group) {
    const p={...e.mesh.position};
    step(w,e,h,t,group);
    assert.ok(w.navigation.layer(p,0.38,1.7).clear(p,e.mesh.position));
  }
  for (const e of group) assert.ok(e.mesh.position.x>6,JSON.stringify(e.mesh.position));
});

test('contact checks new wall, range and facing, then recovers',()=>{
  for (const change of ['wall','range','behind','none']) {
    const w=arena(), e=actor(2,2), h=human(3,2);
    step(w,e,h,0);
    assert.equal(h.hp,100);
    if (change==='wall') w.wall(2.5,0,2.6,12);
    if (change==='range') h.camera.position.x=8;
    if (change==='behind') h.camera.position.x=1;
    for(let t=1;t<=18;t++) step(w,e,h,t);
    assert.equal(h.hp,change==='none'?90:100);
  }
});

test('probes are pure, committed barricade swing cannot transfer to player',()=>{
  const w=arena(), e=actor(2,2), h=human(3.5,2);
  const b=w.wall(2.7,0,2.8,12,true);
  const layer=w.navigation.layer(e.mesh.position,0.38,1.7);
  for(let i=0;i<10;i++) assert.equal(layer.clear(e.mesh.position,h.camera.position),false);
  step(w,e,h,0);
  assert.equal(b.userData.hp,10);
  for(let t=1;t<=9;t++) step(w,e,h,t);
  assert.equal(h.hp,100);
  assert.equal(w.extraCollidables.length,0);
  assert.equal(firstHit(w.collisions,e.mesh.position,h.camera.position),null);
});

test('floor changes require a directed link with clear endpoints',()=>{
  const w=arena(), e=actor(2,2), h=human(2,2);
  h.camera.position.y=-18.4;
  step(w,e,h,0);
  assert.equal(e.mesh.position.y,0);
  const link={from:point(5,5),to:point(4,4,-20)};
  w.navigation.links.add(link);
  for (let t=1;t<=80 && e.mesh.position.y===0;t++) step(w,e,h,t*0.05);
  assert.equal(e.mesh.position.y,-20);
  assert.equal(distance(e.mesh.position,link.to),0);
  assert.equal(w.navigation.traversal(w.navigation.layer(link.to,0.3,1),link.to,link.from),null);
});

test('blueprint roles, last sighting and phasing through solids without blind hits',()=>{
  assert.deepEqual(['shadow_stalker','drywall_brute','phase_wraith','strata_warden'].map(id=>personality({id},{})),
    ['stalk','pursue','phase','flank']);
  assert.equal(personality({id:'strata_warden'},{canPhase:true}),'flank');
  const w=arena(), e=actor(2,2), h=human(10,2);
  e.style='stalk';
  step(w,e,h,0);
  assert.ok(e.mesh.position.x<2.1);
  h.camera.position.z=10;
  w.wall(0,5,12,6);
  step(w,e,h,1);
  assert.equal(e.mesh.position.z,2);
  e.style='phase';
  e.search=0;
  for(let t=2;t<80;t++) step(w,e,h,t);
  assert.ok(e.mesh.position.z>6);
});

test('rover skips sealed salvage, rechecks drill visibility and cannot deliver across floors',async()=>{
  const {registerHooks}=await import('node:module');
  const hooks=registerHooks({
    resolve(name,context,next) {
      return name==='three' ? {url:'data:text/javascript,export{}',shortCircuit:true} : next(name,context);
    }
  });
  const {Rover}=await import('../src/rover.js');
  hooks.deregister();
  const w=arena(), player=human(3,3);
  const rover=Object.assign(Object.create(Rover.prototype),{
    worldManager:w,player,mesh:{position:point(3,3,0.05)},cursor:0,searchTimer:0,replan:0
  });
  const prop=(x,z)=>({parent:{},position:point(x,z,1),userData:{hp:10}});
  const sealed=prop(4.2,3), open=prop(2,7);
  w.wall(3.6,0,3.8,12);
  w.getNearbyDestructibles=()=>[sealed,open];
  rover.updateSearch(1);
  assert.equal(rover.currentTarget,open);
  assert.ok(rover.route.path.length);
  Object.assign(rover.mesh.position,point(2,6,0.05));
  assert.ok(rover.canMine());
  w.wall(0,6.5,3.6,6.6);
  assert.equal(rover.canMine(),false);
  player.camera.position=point(2,6,-18.4);
  assert.equal(rover.approachPlayer(0.05,2.2),false);
  assert.equal(rover.mesh.position.y,0.05);
});

test('removing the last supporting surface breaks a shortcut',()=>{
  const w=arena(), p=point(1,2), q=point(5,2);
  const chunk=w.loadedChunks.get('0,0,0');
  assert.ok(w.navigation.layer(p,0.32,0.55).clear(p,q));
  chunk.objects.splice(9,1);
  w.navigation.invalidate(chunk);
  const layer=w.navigation.layer(p,0.32,0.55);
  assert.equal(layer.clear(p,q),false);
  assert.ok(layer.path(p,q,0.5));
});
test('lunge locks heading, warns, sweeps once and holds recovery even on a miss',()=>{
  for (const dodge of ['none','side','wall','floor']) {
    const w=arena(), e=actor(2,2), h=human(6,2);
    e.damage=20;
    step(w,e,h,0);
    assert.ok(e.lungeCd>=5 && e.lungeCd<=8);
    for(let i=1;i<=13;i++) step(w,e,h,i);
    assert.ok(attackPose(e).charge>0.99);
    assert.ok(Math.abs(e.mesh.position.x-2)<1e-8);
    assert.equal(h.hp,100);
    if(dodge==='side') h.camera.position.z=5;
    if(dodge==='wall') {
      e.canPhase=true;
      w.wall(3.5,0,3.6,12,true);
    }
    if(dodge==='floor') h.camera.position.y=-18.4;
    for(let i=14;i<=16;i++) step(w,e,h,i);
    const end=e.mesh.position.x;
    assert.ok(dodge==='wall' ? end<3.5 : Math.abs(end-4.5)<1e-8);
    assert.equal(h.hp,dodge==='none'?89:100);
    for(let i=17;i<=34;i++) step(w,e,h,i);
    assert.equal(e.mesh.position.x,end);
    assert.equal(h.hp,dodge==='none'?89:100);
    if(dodge==='wall') assert.equal(w.extraCollidables[0].userData.hp,10);
  }
});

test('short backward dodges keep full speed, prolonged retreat can be caught',()=>{
  for(const seconds of [0.1,2]) {
    const w=arena(), e=actor(2,2), h=human(4.2,2);
    h.backpedalTime=seconds;
    step(w,e,h,0);
    for(let i=1;i<=16;i++) {
      h.camera.position.x+=backpedalSpeed(seconds+i*0.05,3.8)*1.2*0.05;
      step(w,e,h,i);
    }
    assert.equal(h.hp,seconds===2?94:100);
  }
});
