import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { firstEnemy, firstNearby, surfaceAction } from '../src/targeting.js';
import { bearing, FieldTerminal } from '../src/terminal.js';
import { elevation } from '../src/world/layout.js';

registerHooks({resolve(specifier, context, next) {
  const stub = specifier.endsWith('PointerLockControls.js') ?
    'export class PointerLockControls extends EventTarget { unlock(){ this.isLocked=false; this.dispatchEvent(new Event("unlock")); } }' :
    specifier === 'three' ? 'export class Vector3 {}' :
    specifier.endsWith('sharedAssets.js') ? 'export const PICKUP_GEOMETRY={},getPickupMaterial={},SHARED_BUILDABLE_ASSETS={}' :
    specifier.endsWith('entityRigs.js') ? 'export const buildOrganEntityRig={},animateOrganEntity={},computeEntityStats={}' : null;
  return stub ? {shortCircuit:true, url:'data:text/javascript,' + encodeURIComponent(stub)} : next(specifier, context);
}});
const { InputManager } = await import('../src/input.js');

test('unlock, blur and hidden tabs pause until a successful lock', t => {
  const screen = Object.assign(new EventTarget(), {style:{}, querySelector:()=>({})});
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), {
    getElementById: id => id === 'start-screen' ? screen : null
  });
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  let paused = true;
  const input = new InputManager(null,null,{
    onLock:()=>{ paused=false; }, onUnlock:()=>{ paused=true; }
  });
  for (const event of ['unlock','blur','visibilitychange']) {
    document.hidden = false;
    input.controls.isLocked = true;
    input.controls.dispatchEvent(new Event('lock'));
    assert.equal(paused,false);
    input.moveForward = input.isMining = true;
    if (event === 'unlock') input.unlock();
    else if (event === 'blur') window.dispatchEvent(new Event(event));
    else {
      document.hidden = true;
      document.dispatchEvent(new Event(event));
    }
    window.dispatchEvent(new Event('focus'));
    assert.equal(paused,true);
    assert.equal(screen.style.display,'flex');
    assert.equal(input.moveForward,false);
    assert.equal(input.isMining,false);
  }
});

const { Player } = await import('../src/player.js');
const { EntityManager } = await import('../src/entities.js');
const { RadarMinimap } = await import('../src/minimap.js');

const pos = (x,y,z) => ({x,y,z,distanceTo(p) { return Math.hypot(x-p.x,y-p.y,z-p.z); }});
const actor = (z,y=0) => ({halfW:0.4,height:2,hp:100,mesh:{position:pos(0,y,z)}});
const eye = pos(0,1.6,0), forward = pos(0,0,-1);

test('nearest live rig wins within reach and cover wins ties', () => {
  const a = actor(-3), b = actor(-5);
  assert.equal(firstEnemy(eye,forward,[b,a],3.2).ent,a);
  assert.equal(firstEnemy(eye,forward,[a],2.59),null);
  assert.equal(firstEnemy(eye,forward,[a],3.2,2.6),null);
  assert.equal(firstEnemy(eye,forward,[a,b],8,Infinity,new Set([a])).ent,b);
  a.dying = true;
  assert.equal(firstEnemy(eye,forward,[a,b],3.2),null);
});

test('pickup range, cover and selected action gate hints', () => {
  const p = actor(-3,1.6);
  assert.equal(firstNearby(eye,forward,[p],3),undefined);
  assert.equal(firstNearby(eye,forward,[p],4,2),undefined);
  assert.equal(firstNearby(eye,forward,[p],4).item,p);
  const slab = {hp:10,requiresExplosive:true};
  assert.equal(surfaceAction(slab,3.8),'');
  assert.equal(surfaceAction(slab,3),'CHARGE REQUIRED');
  assert.equal(surfaceAction(slab,3,{id:'breaching_charge'}),'THROW CHARGE');
  assert.equal(surfaceAction(slab,3,{id:'nailgun'}),'');
  assert.equal(surfaceAction({hp:10,isJumpPad:true},2),'STEP ON PAD');
  assert.equal(surfaceAction({hp:10,isScaffolding:true},2),'W / CLIMB');
});

test('player selects instanced stair, then one melee target through an open breach', () => {
  const ent = actor(0,elevation(-1));
  const stair = {type:'stair',hp:40,maxHp:40,requiresExplosive:false};
  let hits = [{distance:1,instanceId:0,object:{userData:{instances:[stair]}}}];
  let hud, strikes = 0;
  const p = Object.assign(Object.create(Player.prototype), {
    camera:{position:eye,updateMatrixWorld(){}},
    raycaster:{ray:{origin:pos(0,0.6,0),direction:pos(0,-1,0)},setFromCamera(){},intersectObjects:()=>hits},
    worldManager:{getNearbyDestructibles:()=>[]},
    entityManager:{entities:[ent],portals:[],damageEntity(){ strikes++; }},
    feedback:{settings:{bars:true},aim(){}},floatingPickups:[],magnetRange:4.5,
    fireCooldown:0,harvestPower:30,weaponDamageBonus:1,
    updateTargetHUD(o){hud=o;},hideTargetHUD(){hud=null;}
  });
  p.updateHarvesting(0.01,{});
  assert.equal(hud,stair);
  hits = [];
  p.updateHarvesting(0.01,{isMining:true});
  assert.equal(hud,ent);
  assert.equal(strikes,1);
  p.feedback.settings.bars = false;
  p.updateHarvesting(0.01,{isMining:true});
  assert.equal(hud,null);
  assert.equal(strikes,1);
});

test('stagger has a cooldown and recovery alone grants critical damage', () => {
  const ent = actor(-2), manager = {_flash(){}};
  const hit = () => EntityManager.prototype.damageEntity.call(manager,ent,10);
  hit();
  assert.equal(ent.stagger,0.14);
  ent.stagger = 0;
  hit();
  assert.equal(ent.stagger,0);
  ent.attack = {recovery:0.3};
  ent.attackAnim = 0.7;
  hit();
  assert.equal(ent.attackAnim,0.7);
  assert.equal(ent.hp,70);
  ent.attackAnim = 0.2;
  hit();
  assert.equal(ent.hp,55);
});

test('direction is camera relative, hitstop cannot stack and reduced motion bypasses it', () => {
  assert.equal(bearing(forward,eye,pos(3,1,0)),Math.PI/2);
  assert.equal(bearing(pos(1,0,0),eye,pos(0,1,-3)),-Math.PI/2);
  const tag = {dataset:{}};
  globalThis.document = {getElementById:()=>tag};
  const ui = Object.assign(Object.create(FieldTerminal.prototype), {
    settings:{numbers:false},count(){},seen:new Map(),stop:0
  });
  const ent = actor(-2);
  ent.hp = 0;
  ui.impact(ent,30,false);
  ui.impact(ent,30,false);
  assert.equal(ui.stop,0.045);
  assert.equal(tag.textContent,'ELIMINATED');
  assert.equal(ui.step(0.02),0);
  assert.ok(Math.abs(ui.step(0.05)-0.025)<1e-8);
  ui.settings.motion = true;
  ui.nextStop = 0;
  ui.impact(ent,30,false);
  assert.equal(ui.stop,0);
  clearTimeout(ui.hitTimer);
  delete globalThis.document;
});

test('radar discovery is per stratum and adjacent threats have elevation marks', () => {
  const labels = [];
  const ctx = new Proxy({fillText:t=>labels.push(t)}, {get:(o,k)=>o[k] || (()=>{})});
  const canvas = {width:160,height:160,getContext:()=>ctx};
  globalThis.document = {getElementById:()=>canvas,body:{classList:{toggle(){}}}};
  const radar = new RadarMinimap();
  const camera = {position:eye,getWorldDirection:v=>Object.assign(v,forward)};
  const tick = () => radar.update(0.1,{camera},null,null,{getEntitiesForRadar:()=>[actor(-1,elevation(1))]});
  tick();
  assert.ok(labels.includes('▲'));
  camera.position = pos(0,elevation(1)+1.6,0);
  tick();
  assert.ok(labels.includes('FL 1 / CLOSE'));
  assert.equal(radar.discovered.size,2);
  delete globalThis.document;
});

test('terminal keys preserve fabrication, expose perks and apply stored settings', t => {
  class Node {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.dataset = {};
      this.style = {setProperty(){}};
      this.classList = {toggle(){}};
    }
    setAttribute() {}
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren() { this.children = []; }
    add(option) { this.append(option); }
    focus() { document.activeElement = this; this.onfocus?.(); }
    click() { this.onclick(); }
    querySelectorAll(selector) {
      return this.children.flatMap(n => [
        ...(selector.split(',').includes(n.tag) ? [n] : []), ...n.querySelectorAll(selector)
      ]);
    }
    querySelector(s) { return this.querySelectorAll(s)[0]; }
  }
  const nodes = new Map();
  const get = id => {
    if (!nodes.has(id)) nodes.set(id,new Node('div'));
    return nodes.get(id);
  };
  get('terminal-page').parentElement = new Node('div');
  const globals = {
    document:{documentElement:new Node('html'),body:new Node('body'),getElementById:get,createElement:tag=>new Node(tag)},
    localStorage:{getItem:()=> '{"volume":20,"motion":true,"quality":"Low"}',setItem(){}},
    window:{devicePixelRatio:2,addEventListener(){}},Option:Node
  };
  Object.assign(globalThis,globals);
  t.after(()=>{for (const key in globals) delete globalThis[key];});
  const recipe = {key:'test',name:'Test',result:'Make 1',baseCost:{wood:5}};
  const game = {
    player:{},audio:{},camera:{position:{clone(){}},fov:75},renderer:{setPixelRatio(){}},
    composer:{setPixelRatio(){}},progression:{level:2,xp:2,xpNext:100},radar:{discovered:new Set()},
    crafting:{inventory:{wood:2},costDiscount:0.5,recipe:()=>({...recipe}),getFolderRecipes:()=>[recipe],selectedIndex:0}
  };
  const ui = new FieldTerminal(game);
  const key = code => ui.key({code,preventDefault(){}});
  assert.equal(game.audio.volume,0.2);
  assert.equal(game.player.reducedMotion,true);
  assert.equal(game.bloomEnabled,false);
  for (const [quality, ratio] of [['Balanced',1.5], ['High',2], ['Low',1]]) {
    const applied = [];
    game.renderer.setPixelRatio = game.composer.setPixelRatio = n => applied.push(n);
    ui.settings.quality = quality;
    ui.apply();
    assert.deepEqual(applied, [ratio, ratio]);
    assert.equal(game.bloomEnabled, quality !== 'Low');
  }
  ui.page(0);
  assert.equal(key('Enter'),false);
  key('KeyP');
  assert.match(get('pin-hud').textContent,/wood 2\/3/);
  ui.perks.push({name:'A',desc:'First'},{name:'B',desc:'Second'});
  key('KeyP');
  assert.equal(get('pin-hud').textContent,'');
  ui.observe({name:'Visitor',id:'visitor',style:'stalk',danger:24});
  key('Digit3');
  const notes = get('terminal-page').children.map(n=>n.textContent).join(' ');
  assert.match(notes,/speeds up/);
  assert.doesNotMatch(notes,/danger|banished|stalk/i);
  key('Digit2');
  key('ArrowDown');
  assert.equal(get('terminal-page').children.at(-1).textContent,'Second');
  key('Digit4');
  assert.equal(document.activeElement.type,'range');
  assert.equal(key('Enter'),true);
  assert.equal(key('Tab'),false);
  key('Digit1');
  assert.equal(get('terminal-page').hidden,true);
});

const { CraftingSystem } = await import('../src/crafting.js');
const { InventoryManager, getUpgradeCost, upgradePreview } = await import('../src/weapons.js');

function workbench(t) {
  globalThis.document = {getElementById:()=>null};
  t.after(()=>delete globalThis.document);
  const c = new CraftingSystem();
  const bag = c.inventoryManager = new InventoryManager(c);
  const player = bag.playerRef = {harvestPower:26, enableLantern(){}, spawnRover(){this.rovers++;}, rovers:0};
  Object.assign(c.inventory,{wood:80,scrap:80,copper:80,ballast:80,drywall:80,core:10,plastic:80,fiber:80});
  const progress = {xp:0,addXp(n){this.xp+=n;}};
  return {c,bag,player,progress,buy:key=>c.craft(key,player,progress)};
}

test('new weapons become upgrades even when moved to the backpack', t=>{
  const {c,bag,buy,progress} = workbench(t);
  assert.deepEqual(c.getFolderRecipes('Weapons').map(r=>r.key),['nailgun','arc_rifle']);
  assert.equal(c.recipe('level_nailgun'),undefined);
  assert.equal(c.recipe('nailgun').slot,'hotbar slot 4');
  assert.ok(buy('nailgun'));
  const nailgun = bag.hotbar[3];
  bag.swapSlots('hotbar',3,'backpack',7);
  const before = {...c.inventory};
  assert.equal(buy('nailgun'),false);
  assert.equal(bag.addItem('nailgun'),false);
  assert.deepEqual(c.inventory,before);
  assert.equal(progress.xp,45);
  assert.equal(c.getFolderRecipes('Weapons').length,1);
  const next = c.getFolderRecipes('Upgrades').find(r=>r.key==='level_nailgun');
  assert.deepEqual(next.baseCost,getUpgradeCost(nailgun));
  assert.equal(next.desc,upgradePreview(nailgun,bag.playerRef));
  assert.match(next.desc,/Level 3/);
  c.costDiscount=0.5;
  assert.ok(buy(next.key));
  assert.equal(bag.backpack[7],nailgun);
  assert.equal(nailgun.level,2);
  assert.equal(c.inventory.scrap,before.scrap-2);
  assert.equal(c.recipe(next.key).baseCost.core,1);
  assert.equal(progress.xp,45);
  assert.ok(buy('arc_rifle'));
  assert.equal(c.getFolderRecipes('Weapons').length,0);
  assert.ok(c.recipe('level_arc_rifle'));
  assert.equal(buy('arc_rifle'),false);
});

test('a full bag blocks new items without spending materials but still accepts existing stacks',t=>{
  const {c,bag,buy,progress} = workbench(t);
  bag.hotbar.fill({id:'ration',count:1},3);
  bag.backpack.fill({id:'ration',count:1});
  const before = {...c.inventory};
  assert.equal(c.recipe('nailgun').blocked,true);
  assert.equal(buy('nailgun'),false);
  assert.deepEqual(c.inventory,before);
  assert.equal(progress.xp,0);
  assert.ok(buy('almond_water'));
  assert.equal(bag.hotbar[2].count,4);
  assert.equal(progress.xp,15);
});

test('upgrades, placeables and immediate deployment have distinct effects without adding gear', t=>{
  const {c,bag,buy,player} = workbench(t);
  const slots = structuredClone(bag.hotbar);
  assert.equal(c.recipe('prybar').folder,'Upgrades');
  assert.equal(c.recipe('pneumatic_ram').folder,'Upgrades');
  assert.match(c.recipe('level_prybar').desc,/22 → 30/);
  assert.doesNotMatch(c.recipe('level_prybar').desc,/speed/i);
  assert.match(c.recipe('prybar').desc,/26 → 48/);
  assert.ok(buy('prybar'));
  assert.equal(buy('prybar'),false);
  assert.match(c.recipe('pneumatic_ram').desc,/48 → 113/);
  assert.equal(player.harvestPower,48);
  assert.match(c.recipe('level_prybar').desc,/41 → 49/);
  for (const key of ['lantern','thruster_boots']) {
    assert.ok(buy(key));
    assert.equal(c.recipe(key),undefined);
    assert.equal(buy(key),false);
  }
  assert.ok(buy('barricade'));
  assert.equal(c.inventory.barricades,3);
  assert.ok(buy('rover'));
  assert.equal(player.rovers,1);
  assert.deepEqual(bag.hotbar,slots);
  assert.ok(bag.backpack.every(item=>item===null));
});

test('depth milestones wait for recovery and never replace an active wave', async () => {
  const { Director } = await import('../src/director.js');
  const manager = Object.assign(Object.create(EntityManager.prototype), {
    director: new Director('office', () => {}), animTime: 0, wave: 1, waveActive: false,
    portals: [], entities: [], toSpawn: 0, startNextWave(p, boss) {
      assert.equal(boss, true);
      this.waveActive = true;
    }
  });
  const player = { camera: { position: pos(0, elevation(-3) + 1, 0) }, hp: 40, maxHp: 100 };
  manager.update(47, player);
  assert.equal(manager.waveActive, false);
  manager.update(1, player);
  assert.equal(manager.waveActive, true);
  player.camera.position.y = elevation(-6) + 1;
  manager.update(0.1, player);
  assert.equal(manager.wave, 2);
  assert.ok(manager.director.remaining >= 51 && manager.director.pendingBoss);
});
