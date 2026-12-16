import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {elevation,roomHeight,stratum,layout,connected} from '../src/world/layout.js';
import {openings} from '../src/world/seed.js';
import {advance} from '../src/encounter.js';

test('all slab boundaries meet and invert on either side of zero',()=>{
  for(let i=-500;i<=500;i++) {
    const h=elevation(i);
    assert.equal(stratum(h),i);
    assert.equal(stratum(h-1e-7),i-1);
    assert.equal(stratum(h+1e-7),i);
    assert.ok(Math.abs(h+roomHeight(i)+0.04-(elevation(i+1)-0.19))<1e-9);
  }
});

test('each regional flight ends at a matching landing without another flight',()=>{
  for(let y=-10;y<=10;y++) {
    let flights=0;
    for(let x=-4;x<0;x++) for(let z=0;z<4;z++) {
      const p=layout('office',x,y,z), above=layout('office',x,y+1,z);
      assert.equal(p.up,above.down);
      if(p.up!==null) {
        flights++;
        assert.equal(p.down,null);
        assert.equal(above.up,null);
      }
    }
    assert.equal(flights,1);
  }
});

test('regional routes, shared gates, reserved galleries and deterministic furniture',()=>{
  for(let rx=-4;rx<4;rx++) for(let rz=-4;rz<4;rz++) for(const y of [-12,0,1]) {
    const queue=[[0,0]], seen=new Set();
    let east=false,south=false;
    for(const [i,j] of queue) {
      if(i<0||j<0||i>3||j>3||seen.has(i+4*j)) continue;
      seen.add(i+4*j);
      const x=4*rx+i,z=4*rz+j,args=['office',x,y,z,'level0_monoyellow'];
      const p=layout(...args), d=openings('office',x,y,z);
      assert.deepEqual(p,layout(...args));
      assert.deepEqual(p.openings,d);
      if(j===2 && i===2) assert.ok(p.wideWest && d.west);
      const blocked=new Set();
      for(const {i,j,w,d} of p.pieces) for(let a=i;a<i+w;a++)
        for(let b=j;b<j+d;b++) blocked.add(a+8*b);
      if(p.up!==null || p.down!==null) for(const a of [1,6]) for(let b=2;b<=5;b++) blocked.add(a+8*b);
      assert.ok(connected(blocked,d));
      if(d.east) { queue.push([i+1,j]); if(i===3) east=true; }
      if(d.south) { queue.push([i,j+1]); if(j===3) south=true; }
      if(d.west) queue.push([i-1,j]);
      if(d.north) queue.push([i,j-1]);
    }
    assert.ok(east && south);
    assert.equal(seen.size,16);
  }
});

// Exercise real chunk assembly, object ownership and AI with inert render resources.
const three=`
export class Vector3 {
  constructor(x=0,y=0,z=0){this.set(x,y,z)}
  set(x,y,z){Object.assign(this,{x,y,z});return this}
  copy(p){return Object.assign(this,p)}
  clone(){return new Vector3().copy(this)}
}
export class Object3D {
  position=new Vector3(); scale=new Vector3(); rotation={}; children=[]; userData={};
  updateMatrix(){}
  add(c){this.children.push(c);c.parent=this}
  remove(c){this.children=this.children.filter(x=>x!==c);c.parent=null}
  traverse(f){f(this);this.children.forEach(c=>c.traverse(f))}
}
export class Group extends Object3D {isGroup=true}
export class Mesh extends Object3D {isMesh=true;constructor(g){super();this.geometry=g}}
export class InstancedMesh extends Mesh {instanceMatrix={};setMatrixAt(){} computeBoundingSphere(){}}
export class BoxGeometry {userData={};dispose(){}}
export class Box3 {
  constructor(min,max){Object.assign(this,{min,max})}
  setFromObject(m){this.min=this.max=m.position;return this}
}
export class Matrix4 {compose(){return this}}
export class Quaternion {}
export class MeshStandardMaterial {}
export class CanvasTexture {}
export {BoxGeometry as CylinderGeometry}
`;
const hooks=registerHooks({resolve(name,context,next){
  let code;
  if(name==='three') code=three;
  if(name.includes('/biomes/')) code=`
    class Biome {
      id='level0_monoyellow';
      getWallMaterial(){} getFloorMaterial(){} getSubFloorMaterial(){}
      getCeilingMaterial(){} getFixtureMaterial(){} getLightingStyle(){return {}}
      getDropTable(){return {}}
    }
    export {Biome as Level0MonoYellowBiome,Biome as Level1IndustrialBiome,
      Biome as Level37PoolroomsBiome,Biome as CrawlspacesBiome,Biome as SubbasementBiome}
  `;
  return code?{url:'data:text/javascript,'+encodeURIComponent(code),shortCircuit:true}:next(name,context);
}});
globalThis.document={createElement:()=>({getContext:()=>new Proxy({},{get:()=>()=>{}})})};
const {WorldManager}=await import('../src/world/worldManager.js');
const {Rover}=await import('../src/rover.js');
const {Vector3,Group}=await import('three');
hooks.deregister();
const make=()=>new WorldManager(new Group(),{radiusH:0,radiusV:1,buildBudgetMs:1000,seed:'office'});

function cross(w,link) {
  const {from,to}=link;
  const player={camera:{position:{...to,y:to.y+1.6}}};
  const actor={mesh:{position:{...from},rotation:{}},navHalfW:0.55,navHeight:2.2,
    speed:3,attackAnim:0,attackCd:0,knockX:0,knockZ:0};
  advance(actor,[actor],w,player,0.05,0,()=>{});
  assert.deepEqual(actor.mesh.position,to);
  const rover=Object.assign(Object.create(Rover.prototype),{
    mesh:{position:new Vector3().copy(from)},player,worldManager:w,replan:0
  });
  rover.approachPlayer(0.05,2);
  assert.deepEqual({...rover.mesh.position},{...to,y:to.y+0.05});
}

test('stair transfers both ways, obstruction, broken tread and unload',()=>{
  const w=make();
  w.update({x:-6,y:1,z:18});
  const nav=w.navigation;
  assert.equal(nav.links.size,2);
  for(const link of nav.links) cross(w,link);
  const link=[...nav.links][0], {x,y}=link.from;
  const box={userData:{bbox:{min:{x:x-1,y:y-6,z:17},max:{x:x+1,y:y+6,z:19}}}};
  w.collisions.add(box);
  assert.equal(nav.traversal(nav.layer(link.from,0.38,1.7),link.from,link.to),null);
  w.collisions.remove(box);
  const step=w.loadedChunks.get('-1,0,1').objects.find(o=>o.type==='stair');
  w.removeObject(step.mesh);
  assert.equal(nav.links.size,0);
  w.update({x:6,y:1,z:6});
  assert.equal(nav.links.size,0);
});

test('mining from either side requires all three skins, survives revisit and permits drops only',()=>{
  for(const reverse of [false,true]) {
    const w=make(), p={x:6,y:1,z:6};
    w.update(p);
    const upper=w.loadedChunks.get('0,0,0'),lower=w.loadedChunks.get('0,-1,0');
    const tiles=[upper,lower].flatMap(c=>c.objects.filter(o=>o.position.x===5.25 && o.position.z===5.25 &&
      (c===upper?['floor','subfloor']:['ceiling','fixture']).includes(o.type)));
    assert.equal(tiles.length,3);
    if(reverse) tiles.reverse();
    for(const tile of tiles) {
      assert.equal(w.navigation.links.size,0);
      w.removeObject(tile);
      tile.destroy();
    }
    assert.equal(w.navigation.links.size,4);
    w.update({...p,x:60});
    assert.equal(w.navigation.links.size,0);
    w.update(p);
    assert.equal(w.navigation.links.size,4);
    const link=[...w.navigation.links][0];
    assert.ok([...w.navigation.links].every(l=>l.from.y>l.to.y));
    cross(w,link);
  }
});

test('timed edits wait for a vacant reload and restore colliders',()=>{
  const w=make(), p={x:6,y:1,z:6};
  w.biomes.level0.id='level37_poolrooms';
  w.update(p);
  const chunk=()=>w.loadedChunks.get('0,0,0');
  const wall=chunk().collidables[0].worldObject;
  w.removeObject(wall);
  const edits=w.journal.edits.get(chunk().editKey);
  edits.set(wall.editId,0);
  const revisit=()=>{w.update({...p,x:60});w.update(p)};
  revisit();
  assert.ok(!chunk().objects.some(o=>o.editId===wall.editId));
  w.radiusH=1;
  w.update({...p,x:60});
  w.update({...p,x:18});
  assert.ok(chunk().collidables.some(c=>c.worldObject?.editId===wall.editId));
});

test('reversing vertical build order preserves object identities, slabs and links',()=>{
  for (const x of [-1,0]) {
    function snapshot(order) {
      const w=make();
      for (const b of Object.values(w.biomes)) b.id='level37_poolrooms';
      for(const y of order) w._buildAndRegisterChunk(x,y,1,[x,y,1].join());
      const objects=[];
      for(const chunk of w.loadedChunks.values()) {
        const ids=chunk.objects.map(o=>o.editId);
        assert.equal(new Set(ids).size,ids.length);
        objects.push(...ids.map(id=>chunk.key+'/'+id));
        const base=elevation(chunk.cy);
        for(const o of chunk.objects) {
          if(o.type==='ceiling'||o.type==='fixture')
            assert.ok(Math.abs(o.position.y+0.04-(elevation(chunk.cy+1)-0.19))<1e-9);
          if(o.type==='subfloor') assert.equal(o.position.y,base-0.12);
        }
      }
      return {objects:objects.sort(),links:[...w.navigation.links].map(l=>JSON.stringify(l)).sort()};
    }
    const order=[-4,-3,-2,-1,0,1,2];
    assert.deepEqual(snapshot(order),snapshot(order.reverse()));
  }
});
