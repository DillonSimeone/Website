import { Director } from './director.js';
import { stratum } from './world/layout.js';
import { advance, personality, attackPose } from './encounter.js';
import * as THREE from 'three';
import { buildOrganEntityRig, animateOrganEntity, computeEntityStats } from './entityRigs.js';

const FALLBACK_BLUEPRINTS = [
  {
    id: 'shadow_stalker',
    name: 'Shadow Stalker',
    isBoss: false,
    nodes: [
      { id: 0, parentId: null, type: 'core', pos: [0, 1.35, 0], dir: [0, 1, 0], scale: 0.9 },
      { id: 1, parentId: 0, type: 'ocular', pos: [-0.16, 0.14, 0.34], dir: [0, 0, 1], scale: 0.9 },
      { id: 2, parentId: 0, type: 'ocular', pos: [0.16, 0.14, 0.34], dir: [0, 0, 1], scale: 0.9 },
      { id: 3, parentId: 0, type: 'limb', pos: [-0.26, -0.15, 0], dir: [-0.2, -1, 0.1], scale: 1.15 },
      { id: 4, parentId: 0, type: 'limb', pos: [0.26, -0.15, 0], dir: [0.2, -1, 0.1], scale: 1.15 }
    ]
  }
];

export class EntityManager {
  constructor(scene, worldManager, progression, crafting, inventoryManager, audio, onNotification) {
    this.scene = scene;
    this.worldManager = worldManager;
    this.progression = progression;
    this.crafting = crafting;
    this.inventoryManager = inventoryManager;
    this.audio = audio;
    this.onNotification = onNotification || (() => {});

    this.entities = [];
    this.portals = [];
    this.wave = 1;
    this.kills = 0;
    this.director = new Director(worldManager.seed, this.onNotification);
    this.waveActive = false;
    this.toSpawn = 0;
    this.spawnTimer = 0;
    this.animTime = 0;

    this.blueprints = FALLBACK_BLUEPRINTS.map(bp => ({ ...bp, stats: computeEntityStats(bp.nodes) }));
    this._loadEntitiesFromDisk();

    this._waveEl = document.getElementById('wave-info');
    this._scratchVec = new THREE.Vector3();
    this._scratchDir = new THREE.Vector3();
    this.spawnOrder = 0;

    this._portalGeo = new THREE.TorusGeometry(1.15, 0.12, 10, 28);
    this._portalMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
  }

  async _loadEntitiesFromDisk() {
    try {
      const res = await fetch('./entities/manifest.json', { cache: 'no-store' });
      if (!res.ok) return;
      const ids = await res.json();
      if (!Array.isArray(ids) || ids.length === 0) return;

      const loaded = [];
      for (const id of ids) {
        try {
          const r = await fetch(`./entities/${id}.json`, { cache: 'no-store' });
          if (!r.ok) continue;
          const bp = await r.json();
          bp.stats = computeEntityStats(bp.nodes);
          loaded.push(bp);
        } catch (_) {
          // Skip malformed entity JSON
        }
      }
      if (loaded.length > 0) {
        this.blueprints = loaded;
        console.log(`[ENTITIES] Loaded ${loaded.length} rigged blueprints from entities/`);
      }
    } catch (_) {
      // Fallback already active
    }
  }

  _pickBlueprintForDepth(depth, forceBoss = false) {
    if (forceBoss) {
      const bosses = this.blueprints.filter(b => b.isBoss || b.stats.danger >= 70);
      if (bosses.length > 0) return bosses[Math.floor(Math.random() * bosses.length)];
    }

    const normals = this.blueprints.filter(b => !b.isBoss);
    const pool = normals.length > 0 ? normals : this.blueprints;

    // Filter to entities whose spawn layer window covers current depth (startDepth .. stopDepth)
    let eligible = pool.filter(b => depth >= b.stats.startDepth && depth <= b.stats.stopDepth);
    if (eligible.length === 0) {
      // Fallback: pick highest-danger entities if player went past all non-abyssal bands
      eligible = [...pool].sort((a, b) => b.stats.danger - a.stats.danger).slice(0, 2);
    }

    // Weight toward higher danger as depth rises
    let totalWeight = 0;
    const weights = eligible.map(b => {
      const w = Math.max(1, 10 + (depth * 2) + (b.stats.danger * 0.4));
      totalWeight += w;
      return w;
    });
    let roll = Math.random() * totalWeight;
    for (let i = 0; i < eligible.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return eligible[i];
    }
    return eligible[0];
  }

  _updateWaveHUD() {
    if (!this._waveEl) return;
    if (!this.waveActive && this.director.remaining > 7) {
      this._waveEl.style.display = 'none';
      return;
    }
    this._waveEl.style.display = 'inline';
    if (this.waveActive) {
      this._waveEl.innerText = `WAVE ${this.wave} // HOSTILES: ${this.entities.length + this.toSpawn}`;
    } else {
      this._waveEl.innerText = `WAVE ${this.wave} IN ${Math.ceil(this.director.remaining)}s`;
    }
  }

  _spawnEntity(blueprint, playerPos, isBoss = false) {
    const rig = buildOrganEntityRig(blueprint, { uniqueMaterials: true });
    // Pitch into the strike along the actor's facing at every yaw.
    rig.root.rotation.order = 'YXZ';
    const nav = this.worldManager.navigation;
    // Quantize the torso footprint so similar rigs share a field.
    const navHalfW = rig.bounds.halfW > 0.85 ? 0.55 : 0.38;
    const navHeight = rig.bounds.height > 2 ? 2.2 : 1.7;
    const layer = nav.layer(playerPos, navHalfW, navHeight);
    const p = rig.root.position;
    for (let attempt = 0; attempt < 32; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 12 + Math.random() * 10;
      p.set(playerPos.x + Math.cos(angle)*dist, layer.y, playerPos.z + Math.sin(angle)*dist);
      if (layer.clear(p,p) && layer.anchor(p)) break;
      if (attempt === 31) return;
    }
    this.scene.add(rig.root);

    const s = blueprint.stats || computeEntityStats(blueprint.nodes);
    const hpScale = 1 + (this.wave - 1) * 0.20;
    const maxHp = Math.round(s.hp * hpScale);

    this.entities.push({
      id: blueprint.id,
      name: blueprint.name || 'Anomalous Entity',
      isBoss: isBoss || !!blueprint.isBoss,
      danger: s.danger,
      canPhase: s.canPhase,
      halfW: rig.bounds.halfW,
      navHalfW, navHeight,
      style: personality(blueprint,s),
      order: this.spawnOrder++,
      height: rig.bounds.height,
      rig,
      mesh: rig.root,
      hp: maxHp,
      maxHp,
      speed: s.speed + Math.min(1.6, (this.wave - 1) * 0.06),
      damage: Math.round(s.damage * (1 + (this.wave - 1) * 0.12)),
      xp: Math.max(18, Math.round(s.danger * 1.6)),
      attackCd: 0,
      lungeCd: 0,
      attackAnim: 0,
      hitTimer: 0,
      dying: false,
      deathTimer: 0,
      knockX: 0,
      knockZ: 0,
      search: 0
    });
  }

  _spawnPortal(pos) {
    const mesh = new THREE.Mesh(this._portalGeo, this._portalMat);
    mesh.position.set(pos.x, pos.y + 1.4, pos.z);
    this.scene.add(mesh);
    this.portals.push({ mesh, life: 45 });
    this.onNotification('REWARD VAULT PORTAL OPENED! Walk into the cyan ring!', 'cyan');
  }

  startNextWave(playerPos, forceBoss = false) {
    this.waveActive = true;
    const isBossWave = forceBoss || (this.wave % 5 === 0);
    this.toSpawn = 4 + this.wave * 2;
    this.spawnTimer = 0.2;
    if (isBossWave) {
      const depth = Math.abs(stratum(playerPos.y));
      const bossBp = this._pickBlueprintForDepth(depth, true);
      this._spawnEntity(bossBp, playerPos, true);
      this.onNotification(`⚠ MILESTONE BOSS: ${bossBp.name.toUpperCase()} [WAVE ${this.wave}]`, 'red');
    } else {
      this.onNotification(`⚠ HORDE WAVE ${this.wave} INCOMING!`, 'red');
    }
    this._updateWaveHUD();
  }

  _flash(ent, color, intensity) {
    for (const m of ent.rig.meshes) {
      if (!m.material?.emissive) continue;
      m.userData._baseEmissive ??= m.material.emissive.getHex();
      m.userData._baseEmissiveInt ??= m.material.emissiveIntensity;
      m.material.emissive.setHex(color ?? m.userData._baseEmissive);
      m.material.emissiveIntensity = intensity ?? m.userData._baseEmissiveInt;
    }
  }

  damageEntity(ent, amount, player, particleEmitter) {
    if (!ent || ent.dying || ent.hp <= 0) return false;
    this._lastKillerPlayer = player || this._lastKillerPlayer;
    const critical = ent.attackAnim > 0 && ent.attackAnim <= ent.attack.recovery;
    if (critical) amount *= 1.5;
    ent.hp -= amount;
    if (!ent.attackAnim && !(ent.staggerCd > 0)) {
      ent.stagger = ent.isBoss ? 0.06 : 0.14;
      ent.staggerCd = 0.85;
    }
    player?.feedback?.impact(ent, amount, critical);
    this.audio?.playHitSound('flesh', ent.mesh.position);
    ent.hitTimer = 0.22;

    // Knockback away from player
    if (player && player.camera) {
      const pp = player.camera.position;
      const ep = ent.mesh.position;
      const dx = ep.x - pp.x;
      const dz = ep.z - pp.z;
      const len = Math.hypot(dx, dz) || 1;
      ent.knockX = (dx / len) * 5.2;
      ent.knockZ = (dz / len) * 5.2;
    }

    // Emissive hit-flash on all meshes
    this._flash(ent,0xffffff,1.8);

    if (particleEmitter) {
      const p = ent.mesh.position;
      particleEmitter(this._scratchVec.set(p.x, p.y + ent.height * 0.55, p.z), 10, ent.isBoss ? 0xff44ff : 0xff3344);
    }
    if (ent.hp <= 0) {
      ent.dying = true;
      ent.deathTimer = 0.55;
      ent.hitTimer = 0;
      if (this.audio) this.audio.playBreakSound('fixture', ent.mesh.position);
      return true;
    }
    return false;
  }

  _finalizeEntityDeath(ent, particleEmitter) {
    const pos = ent.mesh.position.clone();
    this.scene.remove(ent.mesh);
    const idx = this.entities.indexOf(ent);
    if (idx !== -1) this.entities.splice(idx, 1);

    this.kills++;
    this.progression.addXp(ent.xp);
    if (this._lastKillerPlayer && this._lastKillerPlayer.lifestealOnKill > 0) {
      this._lastKillerPlayer.heal(this._lastKillerPlayer.lifestealOnKill);
    }

    if (particleEmitter) {
      particleEmitter(pos.clone().setY(pos.y + ent.height * 0.45), 28, ent.isBoss ? 0xff44ff : 0xff5555);
    }

    const coreDrop = ent.isBoss ? 3 : (Math.random() < Math.min(0.95, 0.45 + ent.danger * 0.008) ? 1 : 0);
    if (coreDrop > 0) {
      this.crafting.addResource('core', coreDrop);
      this.onNotification(`+${coreDrop} ANOMALOUS CORE`, 'cyan');
    }
    this.crafting.addResource('scrap', 1 + Math.floor(ent.danger / 25));
    if (Math.random() < 0.35 && this.inventoryManager) {
      this.inventoryManager.addItem('almond_water', 1);
      this.onNotification('+1 ALMOND WATER DROP', 'green');
    }

    if (ent.isBoss) {
      this._spawnPortal(pos);
      this.onNotification(`BOSS DEFEATED: ${ent.name}!`, 'amber');
    }
  }

  hitInSphere(center, radius, damage, player, particleEmitter) {
    let hitCount = 0;
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const ent = this.entities[i];
      if (ent.dying) continue;
      this._scratchVec.copy(ent.mesh.position);
      this._scratchVec.y += ent.height * 0.5;
      if (this._scratchVec.distanceTo(center) <= radius + ent.halfW) {
        this.damageEntity(ent, damage, player, particleEmitter);
        hitCount++;
      }
    }
    return hitCount;
  }

  getEntitiesForRadar() {
    return this.entities;
  }

  update(dt, player, particleEmitter) {
    this.animTime += dt;
    const playerPos = player.camera.position;
    const strataDepth = Math.abs(stratum(playerPos.y));

    const director = this.director;
    director.tick(dt, strataDepth);
    if (player.isOnGround) director.visit(playerPos, stratum(playerPos.y), player, this.progression);

    if (!this.waveActive) {
      if (director.remaining <= 0) {
        this.startNextWave(playerPos, director.pendingBoss);
        director.pendingBoss = false;
      }
    } else {
      if (this.toSpawn > 0) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this.spawnTimer = 0.85;
          this.toSpawn--;
          const bp = this._pickBlueprintForDepth(strataDepth, false);
          this._spawnEntity(bp, playerPos, false);
        }
      } else if (this.entities.length === 0) {
        this.waveActive = false;
        this.wave++;
        director.recover(this.wave, player);
      }
    }
    this._updateWaveHUD();

    for (let i = this.portals.length - 1; i >= 0; i--) {
      const p = this.portals[i];
      p.mesh.rotation.y += dt * 2.2;
      p.mesh.rotation.z += dt * 1.1;
      p.life -= dt;
      if (p.mesh.position.distanceTo(playerPos) < 1.8) {
        this.scene.remove(p.mesh);
        this.portals.splice(i, 1);
        player.heal(player.maxHp);
        this.progression.addXp(250);
        this.crafting.addResource('copper', 12);
        this.crafting.addResource('ballast', 6);
        this.crafting.addResource('core', 2);
        this.onNotification('SANCTUARY VAULT CLAIMED: FULL INTEGRITY + SALVAGE CACHE!', 'cyan');
        if (this.audio) this.audio.playLevelUpFanfare();
        continue;
      }
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.portals.splice(i, 1);
      }
    }

    for (let i = this.entities.length - 1; i >= 0; i--) {
      const ent = this.entities[i];
      const pos = ent.mesh.position;

      // Dying collapse animation
      if (ent.dying) {
        ent.deathTimer -= dt;
        const deathP = Math.min(1, 1 - ent.deathTimer / 0.55);
        animateOrganEntity(ent.rig, this.animTime + i * 0.7, 0, { deathProgress: deathP });
        if (ent.deathTimer <= 0) {
          this._finalizeEntityDeath(ent, particleEmitter);
        }
        continue;
      }

      if (ent.hitTimer > 0) {
        ent.hitTimer = Math.max(0, ent.hitTimer - dt);
        if (ent.hitTimer === 0) {
          this._flash(ent);
        }
      }

      this._scratchVec.set(playerPos.x - pos.x, 0, playerPos.z - pos.z);
      const distSq = this._scratchVec.lengthSq();

      if (ent.stranded > 12 || distSq > 2304 || Math.abs(stratum(pos.y)-stratum(playerPos.y)) > 1) {
        this.scene.remove(ent.mesh);
        this.entities.splice(i, 1);
        continue;
      }

      const wasCharging = ent.charging;
      const movingSpeed = advance(ent, this.entities, this.worldManager, player, dt, this.animTime, this.onNotification);
      const pose = attackPose(ent);
      if (!wasCharging && pose.charge > 0) this.audio?.playHitSound('warning', pos);
      if (!ent.hitTimer || pose.charge > 0) {
        if (pose.charge > 0) this._flash(ent,0xff7400,0.25+pose.charge);
        else if (ent.charging) this._flash(ent);
      }
      ent.charging = pose.charge > 0;
      animateOrganEntity(ent.rig, this.animTime + i * 0.7, movingSpeed, {
        ...pose,
        hitProgress: ent.hitTimer > 0 ? (ent.hitTimer / 0.22) : 0
      });
    }
  }
}
