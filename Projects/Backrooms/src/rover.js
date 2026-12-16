import { distance, firstHit } from './navigation.js';
import * as THREE from 'three';

/**
 * Autonomous Salvage Mining Rover
 * A small tracked drone bot that scouts nearby harvestable structures,
 * mines them with an integrated rotary drill, and navigates back to the player
 * to deliver the collected resources.
 */
export class Rover {
  constructor(position, scene, worldManager, player, audio) {
    this.scene = scene;
    this.worldManager = worldManager;
    this.player = player;
    this.audio = audio;

    this.position = position.clone();
    this.velocity = new THREE.Vector3();
    this.currentTarget = null;
    this.currentTargetObj = null;

    this.cargo = {};
    this.state = 'SEARCH'; // 'SEARCH' | 'NAVIGATE' | 'MINING' | 'RETURN' | 'FOLLOW'
    this.searchTimer = 0;
    this.beaconTimer = 0;
    this.miningTimer = 0;
    this.replan = 0;
    this.route = null;
    this.cursor = 0;

    this.speed = 2.6; // Movement speed in m/s
    this.harvestRate = 9.0; // Damage per second

    this._scratchVec = new THREE.Vector3();
    this._scratchTargetPos = new THREE.Vector3();
    this._scratchTipPos = new THREE.Vector3();

    this.mesh = this.buildMesh();
    this.mesh.position.copy(this.position);
    this.scene.add(this.mesh);
  }

  buildMesh() {
    const group = new THREE.Group();
    group.name = 'SalvageRover';

    // Materials
    const chassisMat = new THREE.MeshStandardMaterial({
      color: 0xe6a100, // Hazard yellow
      roughness: 0.45,
      metalness: 0.65
    });

    const treadMat = new THREE.MeshStandardMaterial({
      color: 0x1a1a1a,
      roughness: 0.85,
      metalness: 0.2
    });

    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xcccccc,
      roughness: 0.2,
      metalness: 0.9
    });

    const opticMat = new THREE.MeshStandardMaterial({
      color: 0x00ffff,
      emissive: 0x00ffff,
      emissiveIntensity: 1.6
    });

    this.beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff3300,
      emissive: 0xff3300,
      emissiveIntensity: 1.0
    });

    // 1. Main Chassis Box
    const bodyGeo = new THREE.BoxGeometry(0.52, 0.18, 0.58);
    const bodyMesh = new THREE.Mesh(bodyGeo, chassisMat);
    bodyMesh.position.y = 0.16;
    group.add(bodyMesh);

    // Hazard stripe accents on body sides
    const stripeGeo = new THREE.BoxGeometry(0.54, 0.05, 0.40);
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.8 });
    const stripeMesh = new THREE.Mesh(stripeGeo, stripeMat);
    stripeMesh.position.y = 0.16;
    group.add(stripeMesh);

    // 2. Four Tread Wheels
    this.wheels = [];
    const wheelGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.08, 12);
    wheelGeo.rotateZ(Math.PI / 2);

    const wheelOffsets = [
      [-0.28, 0.12, 0.20],
      [0.28, 0.12, 0.20],
      [-0.28, 0.12, -0.20],
      [0.28, 0.12, -0.20]
    ];

    for (const [ox, oy, oz] of wheelOffsets) {
      const wMesh = new THREE.Mesh(wheelGeo, treadMat);
      wMesh.position.set(ox, oy, oz);
      group.add(wMesh);
      this.wheels.push(wMesh);
    }

    // 3. Swiveling Turret / Head Dome
    this.turret = new THREE.Group();
    this.turret.position.set(0, 0.26, 0.06);

    const domeGeo = new THREE.SphereGeometry(0.12, 8, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const domeMesh = new THREE.Mesh(domeGeo, chromeMat);
    this.turret.add(domeMesh);

    // Sensor Eye Optic Lens (emissive bloom, no extra PointLight to avoid shader recompile)
    const opticGeo = new THREE.SphereGeometry(0.045, 8, 8);
    const opticMesh = new THREE.Mesh(opticGeo, opticMat);
    opticMesh.position.set(0, 0.06, 0.11);
    this.turret.add(opticMesh);

    // Antenna & Blinking Beacon
    const antGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.22, 4);
    const antMesh = new THREE.Mesh(antGeo, chromeMat);
    antMesh.position.set(0.08, 0.18, -0.06);
    this.turret.add(antMesh);

    this.beaconMesh = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 6), this.beaconMat);
    this.beaconMesh.position.set(0.08, 0.29, -0.06);
    this.turret.add(this.beaconMesh);

    group.add(this.turret);

    // 4. Front Rotary Mining Drill Assembly
    this.drillArm = new THREE.Group();
    this.drillArm.position.set(0, 0.14, 0.32);

    const mountGeo = new THREE.BoxGeometry(0.12, 0.08, 0.12);
    const mountMesh = new THREE.Mesh(mountGeo, chromeMat);
    this.drillArm.add(mountMesh);

    const bitGeo = new THREE.ConeGeometry(0.07, 0.22, 8);
    bitGeo.rotateX(Math.PI / 2);
    this.drillBit = new THREE.Mesh(bitGeo, chromeMat);
    this.drillBit.position.set(0, 0, 0.14);
    this.drillArm.add(this.drillBit);

    group.add(this.drillArm);

    return group;
  }

  update(dt, player, particleEmitter, debrisSystem) {
    if (!this.mesh) return;

    // Blink beacon light
    this.beaconTimer += dt;
    const isLit = (Math.floor(this.beaconTimer * 4) % 2 === 0);
    this.beaconMat.emissiveIntensity = isLit ? 1.4 : 0.1;

    this.replan -= dt;
    switch (this.state) {
      case 'SEARCH':
        this.updateSearch(dt);
        break;
      case 'NAVIGATE':
        this.updateNavigate(dt);
        break;
      case 'MINING':
        this.updateMining(dt, particleEmitter, debrisSystem);
        break;
      case 'RETURN':
        this.updateReturn(dt, particleEmitter);
        break;
      case 'FOLLOW':
        this.updateFollow(dt);
        break;
    }
  }

  layer() {
    return this.worldManager.navigation.layer(this.mesh.position, 0.32, 0.55);
  }

  visible(p, goal, ignore) {
    const y = this.layer().y;
    return !firstHit(this.worldManager.collisions, {x:p.x,y:y+0.25,z:p.z},
      {x:goal.x,y:Math.min(y+1,goal.y),z:goal.z}, 0, 0, ignore);
  }

  updateSearch(dt) {
    this.searchTimer += dt;
    if (this.searchTimer < 0.6) return;
    this.searchTimer = 0;
    const p = this.mesh.position, layer = this.layer();
    if (!layer.clear(p,p)) {
      this.state = 'FOLLOW';
      return;
    }
    const candidates = new Map();
    for (const mesh of this.worldManager.getNearbyDestructibles(p,1,0)) {
      const root = mesh.userData.rootMesh || mesh;
      if (root.userData.isBarricade || root.userData.isScaffolding || root.userData.isJumpPad) continue;
      const objects = mesh.userData.instances || [mesh.userData.worldObject || root.userData.worldObject || root.userData];
      for (const obj of objects) {
        if (!obj || obj.destroyed || !(obj.hp>0) || candidates.has(obj)) continue;
        if (['floor','subfloor','ceiling','subceiling','fixture','stair'].includes(obj.type)) continue;
        const goal = obj.position || root.position;
        const d = distance(p,goal);
        if (d < 14 && Math.abs(goal.y-p.y)<3.5)
          candidates.set(obj,{root,obj,goal,d});
      }
    }
    const sorted = [...candidates.values()].sort((a,b)=>a.d-b.d);
    // Bound work on a sealed room and rotate past failed selections next scan.
    for (let i=0; i<Math.min(4,sorted.length); i++) {
      const {root,obj,goal} = sorted[(this.cursor+i)%sorted.length];
      const path = layer.path(p,goal,1.4,q=>this.visible(q,goal,obj),450);
      if (!path) continue;
      this.currentTarget = root;
      this.currentTargetObj = obj;
      this.route = { layer,path };
      this.cursor = 0;
      this.state = 'NAVIGATE';
      return;
    }
    this.cursor += 4;
    this.state = 'FOLLOW';
  }

  _getTargetPosition() {
    if (this.currentTargetObj && this.currentTargetObj.position) {
      return this.currentTargetObj.position;
    }
    return this.currentTarget ? this.currentTarget.position : this.mesh.position;
  }

  _isTargetValid() {
    if (!this.currentTargetObj) return false;
    if (this.currentTargetObj.destroyed || this.currentTargetObj.hp <= 0) return false;
    if (this.currentTarget && !this.currentTarget.parent) return false;
    return true;
  }

  walk(dt) {
    const {layer,path} = this.route;
    const p = this.mesh.position;
    while (path.length && distance(p,path[0])<0.01) path.shift();
    if (!path.length) return false;
    for (let i=Math.min(8,path.length-1); i>0; i--) {
      if (layer.clear(p,path[i])) { path.splice(0,i); break; }
    }
    const next = path[0];
    if (!layer.clear(p,next)) return false;
    this._scratchTargetPos.set(next.x,p.y,next.z);
    this.mesh.lookAt(this._scratchTargetPos);
    this._scratchVec.subVectors(this._scratchTargetPos,p).normalize();
    p.addScaledVector(this._scratchVec,Math.min(distance(p,next),this.speed*(this.player.roverSpeedBonus || 1)*dt));
    for (const wheel of this.wheels) wheel.rotation.x += dt*8;
    return true;
  }

  canMine() {
    const p = this.mesh.position, goal = this._getTargetPosition();
    return this._isTargetValid() && distance(p,goal)<=1.4 && this.visible(p,goal,this.currentTargetObj);
  }

  updateNavigate(dt) {
    if (this.canMine()) {
      this.state = 'MINING';
      this.miningTimer = 0;
    } else if (!this._isTargetValid() || this.layer() !== this.route?.layer || !this.walk(dt)) {
      this.currentTarget = this.currentTargetObj = this.route = null;
      this.state = 'SEARCH';
    }
  }

  updateMining(dt, particleEmitter, debrisSystem) {
    if (!this.canMine()) {
      this.currentTarget = null;
      this.currentTargetObj = null;
      this.route = null;
      this.state = Object.keys(this.cargo).length > 0 ? 'RETURN' : 'SEARCH';
      return;
    }

    const rawTarget = this._getTargetPosition();
    this._scratchTargetPos.set(rawTarget.x, this.mesh.position.y, rawTarget.z);
    this.mesh.lookAt(this._scratchTargetPos);

    if (this.drillBit) {
      this.drillBit.rotation.z += dt * 32.0;
    }

    const boost = this.player.entityManager?.director?.drillMultiplier(this.player) ?? 1;
    const dmg = boost * this.harvestRate * (this.player.roverHarvestBonus || 1.0) * dt;
    let isDepleted = false;

    if (this.currentTargetObj && this.currentTargetObj.damage) {
      isDepleted = this.currentTargetObj.damage(dmg);
    } else if (this.currentTarget) {
      this.currentTarget.userData.hp = (this.currentTarget.userData.hp || 20) - dmg;
      isDepleted = (this.currentTarget.userData.hp <= 0);
    }

    this.miningTimer += dt;
    if (particleEmitter && Math.random() < 0.45) {
      this.drillBit.getWorldPosition(this._scratchTipPos);
      particleEmitter(this._scratchTipPos, 2, 0x00f0ff);
    }
    if (debrisSystem && Math.random() < 0.12) {
      this.drillBit.getWorldPosition(this._scratchTipPos);
      debrisSystem.spawnShatter(this._scratchTipPos, this.currentTargetObj.type || 'wall', 1);
    }

    if (Math.random() < 0.12 && this.audio) {
      this.audio.playHitSound('metal');
    }

    if (isDepleted) {
      const drops = (this.currentTargetObj.getDrops ? this.currentTargetObj.getDrops() : this.currentTargetObj.drops) || {};
      for (const [k, v] of Object.entries(drops)) {
        this.cargo[k] = (this.cargo[k] || 0) + (v || 1);
      }

      if (particleEmitter) {
        particleEmitter(rawTarget, 16, 0xffd700);
      }
      if (debrisSystem) {
        debrisSystem.spawnShatter(rawTarget, this.currentTargetObj.type || 'wall', 16);
      }

      const objToRemove = this.currentTargetObj.instancedMesh ? this.currentTargetObj : this.currentTarget;
      this.worldManager.removeObject(objToRemove);
      if (this.currentTargetObj.destroy) {
        this.currentTargetObj.destroy(this.scene);
      }

      this.currentTarget = null;
      this.currentTargetObj = null;

      if (this.audio) this.audio.playHitSound('ballast');
      this.route = null;
      this.state = 'RETURN';
    }
  }

  approachPlayer(dt, reach) {
    const goal = this.player.camera.position, p = this.mesh.position;
    const layer = this.layer(), nav = layer.nav;
    const same = nav.floor(goal) === layer.y;
    if (same && distance(p,goal)<=reach && this.visible(p,goal)) {
      this.route = null;
      return true;
    }
    if (this.replan<=0 || this.route?.layer !== layer) {
      this.replan = 0.65;
      const link = same ? null : nav.traversal(layer,p,goal);
      if (link?.exit) {
        p.set(link.exit.x,nav.floor(link.exit)+0.05,link.exit.z);
        this.route = null;
        return false;
      }
      const path = same ? layer.path(p,goal,reach,q=>this.visible(q,goal)) : link?.path;
      this.route = { layer,path };
    }
    if (this.route.path) this.walk(dt);
    return false;
  }

  updateReturn(dt, particleEmitter) {
    if (this.approachPlayer(dt,2.2)) {
      this.depositCargo(particleEmitter);
      this.state = 'SEARCH';
    }
  }

  depositCargo(particleEmitter) {
    let summaryParts = [];
    let totalItems = 0;

    for (const [type, qty] of Object.entries(this.cargo)) {
      if (qty > 0) {
        this.player.crafting.addResource(type, qty);
        summaryParts.push(`+${qty} ${type.toUpperCase()}`);
        totalItems += qty;
      }
    }

    if (totalItems > 0) {
      // Award XP for autonomous drone harvesting
      const xpEarned = totalItems * 2 + 8;
      this.player.progression.addXp(xpEarned);

      if (this.player.onNotification) {
        this.player.onNotification(`🤖 ROVER DELIVERED: ${summaryParts.join(', ')} (+${xpEarned} XP)`, 'cyan');
      }

      if (this.audio) {
        this.audio.playHitSound('ballast');
      }

      // Delivery sparkle particles
      if (particleEmitter) {
        particleEmitter(this.mesh.position, 20, 0x00ffff);
      }
    }

    this.cargo = {};
  }

  updateFollow(dt) {
    this.approachPlayer(dt,3.5);

    // Periodically re-check for harvestable objects
    this.searchTimer += dt;
    if (this.searchTimer > 1.8) {
      this.searchTimer = 0;
      this.state = 'SEARCH';
    }
  }

  destroy() {
    if (this.mesh && this.mesh.parent) {
      this.mesh.parent.remove(this.mesh);
    }
  }
}

/**
 * RoverManager: Coordinates active rovers in the scene.
 */
export class RoverManager {
  constructor(scene, worldManager) {
    this.scene = scene;
    this.worldManager = worldManager;
    this.rovers = [];
  }

  spawnRover(position, player, audio) {
    const spawnPos = position.clone();
    const layer = this.worldManager.navigation.layer(position,0.32,0.55);
    spawnPos.y = layer.y + 0.05;
    const start = layer.anchor(spawnPos);
    if (start) spawnPos.set(start.x,spawnPos.y,start.z);

    const rover = new Rover(spawnPos, this.scene, this.worldManager, player, audio);
    this.rovers.push(rover);
    return rover;
  }

  update(dt, player, particleEmitter, debrisSystem) {
    for (let i = 0; i < this.rovers.length; i++) {
      this.rovers[i].update(dt, player, particleEmitter, debrisSystem);
    }
  }

  clear() {
    for (const r of this.rovers) {
      r.destroy();
    }
    this.rovers = [];
  }
}
