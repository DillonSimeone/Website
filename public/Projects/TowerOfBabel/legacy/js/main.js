/**
 * main.js — Tower of Babel Bootstrap, Pause, Left-Drag Pan, Live Range Preview & Bug Fixes
 */
import * as THREE from 'three';
import { World, CHUNK_SIZE } from './world.js';
import { EnvironmentSystem } from './environment.js';
import { WaterSystem } from './water.js';
import { GrassMeadow } from './grass.js';
import { PerformanceGovernor, detectHardwareProfile } from './perf_governor.js';
import { CourierSystem } from './couriers.js';
import { BookSwarm } from './books.js';
import { TowerManager, TOWER_SPECS, TOWER_ORDER, TARGET_MODES, computeHeightBoost } from './towers.js';
import { WaveDirector } from './waves.js';
import { PostFxPipeline } from './postfx.js';
import { SoundEngine } from './audio.js';
import { HudController } from './hud.js';
import { generateStoryFragment, MAX_STORY_BAG } from './stories.js';

const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'high-performance',
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.16;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.5, 420);

const env = new EnvironmentSystem(scene, renderer);
const seed = Math.floor(Math.random() * 900000 + 100000);

const audio = new SoundEngine();

let water = null;
let grass = null;
let swarm = null;

const world = new World(scene, seed, {
    onCraterPop: (wx, wz, radius) => {
        if (water) water.splashOutward(wx, wz, radius);
        if (swarm) swarm.launchFromCrater(wx, wz, radius);
        audio.playSplash();
        addShake(0.18);
    },
    onChunkAdded: (chunk) => {
        if (grass) grass.registerChunk(chunk);
    },
});

water = new WaterSystem(scene, world);
const hwProfile = detectHardwareProfile(renderer);
grass = new GrassMeadow(scene, world, hwProfile);
const couriers = new CourierSystem(scene, world, audio);
const postFx = new PostFxPipeline(renderer);

// Game State
const state = {
    pages: 20,
    gold: 260,
    speed: 1.0,
    paused: false,
    stories: [generateStoryFragment(), generateStoryFragment()],
    selectedBuild: null,
    selectedTower: null,
    inspectingGreatBook: false,
    pendingTile: null,
    tileRotOffset: 0,
    hoveredSlot: null,
    tileGhostMesh: null,
    frontierMeshes: [],
    shakeTrauma: 0,
    victoryShown: false,
    gameOver: false,
};

// Reserve physical shelf slots on The Great Book for starter Stories
for (const st of state.stories) {
    const sl = world.reserveStoryShelfSlot(st);
    world.commitStoryOnShelf(sl, st.color);
}

function addShake(amount) {
    state.shakeTrauma = Math.min(1.0, state.shakeTrauma + amount);
}

swarm = new BookSwarm(scene, world, water, audio, {
    onHeartHit: (dmg) => {
        state.pages = Math.max(0, state.pages - dmg);
        if (state.inspectingGreatBook) hud.showGreatBookInspector(world.greatBook, state.pages, state.gold);
        if (state.pages <= 0 && !state.gameOver) {
            state.gameOver = true;
            hud.showEndModal({
                victory: false,
                wave: waves.wave,
                killed: waves.totalKilled,
                chunks: world.chunks.size,
                storyTier: world.greatBook.tier,
            });
        }
    },
    onBookKilled: (book) => {
        state.gold += book.spec.reward;
        waves.totalKilled++;

        const dropChance = book.spec.id === 'obsidian' ? 1.0 : 0.14;
        if (state.stories.length < MAX_STORY_BAG && Math.random() < dropChance) {
            const st = generateStoryFragment(book.spec);
            state.stories.push(st);
            // Physical Story Book flies from the defeated monster straight to The Great Book's shelves!
            couriers.sendStoryDropToShelf(book.x, book.y, book.z, st);
            hud.spawnWorldPopup(book.x, book.y + 1.4, book.z, `${st.icon} ${st.title} → Shelf!`, st.color);
        }

        // Lightweight text-node update (no DOM thrashing on kills!)
        if (state.inspectingGreatBook) hud.showGreatBookInspector(world.greatBook, state.pages, state.gold);
    },
    onPopup: (wx, wy, wz, text, color) => hud.spawnWorldPopup(wx, wy, wz, text, color),
    onShake: addShake,
});

const towers = new TowerManager(scene, world, water, swarm, couriers, audio, {
    onShake: addShake,
});

const waves = new WaveDirector({
    world,
    swarm,
    audio,
    onEarlyBonus: (bonus) => {
        state.gold += bonus;
        hud.showToast(`Early Wave Bonus: +${bonus} Bookmarks!`, 2000);
    },
    onWaveCleared: (clearedWave) => {
        const waveBonus = 30 + clearedWave * 7;
        state.gold += waveBonus;
        if (state.stories.length < MAX_STORY_BAG) {
            const st = generateStoryFragment();
            state.stories.push(st);
            const sl = world.reserveStoryShelfSlot(st);
            world.commitStoryOnShelf(sl, st.color);
        }
        hud.showToast(`Wave ${clearedWave} Cleared! +${waveBonus} Bookmarks & +1 Story`, 2600);

        if (clearedWave === 20 && !state.victoryShown) {
            state.victoryShown = true;
            hud.showEndModal({
                victory: true,
                wave: clearedWave,
                killed: waves.totalKilled,
                chunks: world.chunks.size,
                storyTier: world.greatBook.tier,
            });
            return;
        }
        openTileDraft(clearedWave);
    },
});

function selectBuild(id) {
    audio.unlock();
    if (state.pendingTile) return;
    const spec = TOWER_SPECS[id];
    if (spec.unlockTier && world.greatBook.tier < spec.unlockTier) {
        hud.showToast(`Upgrade The Great Book to Story ${spec.unlockTier} to unlock Relay Portals!`, 2200);
        openGreatBookPanel();
        return;
    }
    state.selectedTower = null;
    state.inspectingGreatBook = false;
    hud.showInspector(null, state.gold, state.stories);
    hud.showGreatBookInspector(null, state.pages, state.gold);
    state.selectedBuild = state.selectedBuild === id ? null : id;
    canvas.classList.toggle('placing', !!state.selectedBuild);
    if (!state.selectedBuild) {
        ghostTile.visible = false;
        towers.hideRangeRing();
        hud.hideTooltip();
    }
}

const hud = new HudController({
    onSelectBuild: selectBuild,
    onOpenStoryBag: () => {
        if (state.selectedTower && !state.selectedTower.spec.isRelay) {
            hud.openStoryPicker(state.selectedTower, 0, state.stories, state.gold);
        } else {
            state.inspectingGreatBook = false;
            hud.showGreatBookInspector(null, state.pages, state.gold);
            hud.openStoryPicker(null, 0, state.stories, state.gold);
        }
    },
    onTogglePause: () => {
        state.paused = !state.paused;
        hud.setPausedUI(state.paused);
        hud.showToast(state.paused ? 'Paused' : 'Resumed', 900);
    },
    onPreviewStory: (tower, slotIdx, story) => {
        const after = towers.previewTowerStats(tower, slotIdx, story);
        // Live 3D range ring preview!
        if (after && tower) {
            towers.showRangeRing(tower.wx, tower.wy, tower.wz, after.range, after.range >= tower.range);
        }
        return after;
    },
    onPreviewEnd: () => {
        if (state.selectedTower) {
            const t = state.selectedTower;
            towers.showRangeRing(t.wx, t.wy, t.wz, t.range, true);
        }
    },
    onInscribeStory: (slotIdx, uid) => {
        const t = state.selectedTower;
        if (!t || t.spec.isRelay) return;
        const idx = state.stories.findIndex(s => s.uid === uid);
        if (idx === -1) return;
        const st = state.stories[idx];
        if (state.gold < st.cost) {
            hud.showToast(`Need ${st.cost} Bookmarks to inscribe "${st.title}"!`, 1800);
            return;
        }
        state.gold -= st.cost;
        state.stories.splice(idx, 1);
        hud.closeStoryPicker();
        hud.completeOnboardingStep(2);

        // Pop the Story Book right off The Great Book's shelf, fly it to the tower & fuse!
        couriers.sendStoryFusionToTower(st, t, () => {
            if (t.sold) return;
            const res = towers.inscribeStory(t, slotIdx, st);
            if (res.replaced) {
                state.stories.push(res.replaced);
                const sl = world.reserveStoryShelfSlot(res.replaced);
                world.commitStoryOnShelf(sl, res.replaced.color);
            }
            if (state.selectedTower === t) {
                towers.showRangeRing(t.wx, t.wy, t.wz, t.range, true);
                hud.showInspector(t, state.gold, state.stories);
            }
            hud.spawnWorldPopup(t.wx, t.wy + 2.6, t.wz, `✒️ ${st.title} Fused!`, st.color);
        });
        hud.showToast(`Flying "${st.title}" from Great Book shelf to ${t.spec.name}...`, 1600);
    },
    onEraseStory: (slotIdx) => {
        const t = state.selectedTower;
        if (!t) return;
        if (state.stories.length >= MAX_STORY_BAG) {
            hud.showToast(`Great Book Story shelves are full (${MAX_STORY_BAG}/${MAX_STORY_BAG})!`, 2000);
            return;
        }
        const removed = towers.eraseStory(t, slotIdx);
        if (removed) {
            state.stories.push(removed);
            couriers.sendStoryDropToShelf(t.wx, t.wy + 1.5, t.wz, removed);
            towers.showRangeRing(t.wx, t.wy, t.wz, t.range, true);
            hud.closeStoryPicker();
            hud.showInspector(t, state.gold, state.stories);
        }
    },
    onOpenGreatBook: () => openGreatBookPanel(),
    onCloseGreatBook: () => {
        state.inspectingGreatBook = false;
        hud.showGreatBookInspector(null, state.pages, state.gold);
    },
    onUpgradeGreatBook: () => {
        audio.unlock();
        const gb = world.greatBook;
        if (state.gold < gb.upgradeCost) return;
        state.gold -= gb.upgradeCost;
        const res = world.upgradeGreatBook();
        state.pages = Math.min(gb.maxPages, state.pages + res.pagesAdded);
        audio.playTileSnap();
        addShake(0.24);
        hud.spawnWorldPopup(0, gb.summitY + 1.0, 0, `STORY ${res.tier}! +10 PAGES`, '#ffe285');
        hud.showGreatBookInspector(gb, state.pages, state.gold);
        if (res.unlockedPortals) {
            hud.showToast('Archival Relay Portals Unlocked! Place near frontiers for instant shelf reloads!', 3400);
        } else {
            hud.showToast(`The Great Book rises to Story ${res.tier}!`, 2000);
        }
    },
    onSpeedChange: (v) => { state.speed = v; },
    onEarlyWave: () => {
        audio.unlock();
        if (waves.canSendEarly()) {
            state.paused = false;
            hud.setPausedUI(false);
            waves.startNextWave(true);
            hud.completeOnboardingStep(1);
        }
    },
    onCycleVisual: () => cycleVisualPreset(),
    onCycleBg: () => cycleWorldBg(),
    onCycleMood: () => cycleLightMood(),
    onCyclePerf: () => cyclePerfMode(),
    onToggleMute: () => toggleAudioMute(),
    onCloseInspector: () => {
        state.selectedTower = null;
        towers.hideRangeRing();
        hud.showInspector(null, state.gold, state.stories);
    },
    onCycleTargetMode: () => {
        if (!state.selectedTower) return;
        state.selectedTower.targetMode = (state.selectedTower.targetMode + 1) % TARGET_MODES.length;
        hud.showInspector(state.selectedTower, state.gold, state.stories);
    },
    onSellTower: () => {
        const t = state.selectedTower;
        if (!t) return;
        state.gold += towers.sellTower(t);
        state.selectedTower = null;
        towers.hideRangeRing();
        hud.showInspector(null, state.gold, state.stories);
    },
    onRotateTile: () => rotatePendingTile(),
    onContinueEndless: () => openTileDraft(waves.wave),
});
hud.setSeedLabel(`VALLEY #${seed}`);

function cycleVisualPreset() {
    const p = postFx.cyclePreset();
    hud.updateVisualLabel(p.name);
    hud.showToast(`Visual Preset: ${p.name}`, 1400);
}

function cycleWorldBg() {
    const bg = env.cycleBackground();
    hud.updateBgLabel(bg.name);
    hud.showToast(`World Background: ${bg.name}`, 1400);
}

function cycleLightMood() {
    const m = env.cycleMood();
    hud.updateMoodLabel(m.name);
    hud.showToast(`Lighting Mood: ${m.name}`, 1400);
}

function cyclePerfMode() {
    const m = perfGov.cycleMode();
    hud.showToast(`60 FPS Governor: ${m.toUpperCase()}`, 1400);
}

function toggleAudioMute() {
    const muted = audio.toggleMute();
    hud.setMutedUI(muted);
    return muted;
}

function openGreatBookPanel() {
    state.selectedBuild = null;
    state.selectedTower = null;
    state.inspectingGreatBook = true;
    canvas.classList.remove('placing');
    ghostTile.visible = false;
    towers.hideRangeRing();
    hud.hideTooltip();
    hud.showGreatBookInspector(world.greatBook, state.pages, state.gold);
}

const perfGov = new PerformanceGovernor({
    renderer,
    grassMeadow: grass,
    postFx,
    hardwareProfile: hwProfile,
    onStatus: (st) => {
        swarm.particleScale = st.particleScale;
        hud.updatePerfStatus(st);
    },
});

// ---- 3D Frontier Tile Ghost & Smart Valid-Rotation Snapping ----
function clearFrontierHighlights() {
    for (const m of state.frontierMeshes) {
        world.frontierGroup.remove(m);
        if (m.material) m.material.dispose();
        m.traverse((child) => {
            if (child !== m && child.geometry) child.geometry.dispose();
        });
    }
    if (state.frontierMeshes.length > 0 && state.frontierMeshes[0].geometry) {
        state.frontierMeshes[0].geometry.dispose();
    }
    state.frontierMeshes = [];
    if (state.tileGhostMesh) {
        world.frontierGroup.remove(state.tileGhostMesh);
        state.tileGhostMesh.traverse((child) => {
            if (child.geometry) child.geometry.dispose();
            if (child.material) child.material.dispose();
        });
        state.tileGhostMesh = null;
    }
    state.hoveredSlot = null;
}

function computeTileRotForSlot(slot) {
    const baseRot = (slot.entryDir - 2 + 4) & 3;
    return (baseRot + state.tileRotOffset) & 3;
}

function rebuildTileGhost() {
    if (state.tileGhostMesh) {
        world.frontierGroup.remove(state.tileGhostMesh);
        state.tileGhostMesh = null;
    }
    if (!state.pendingTile || !state.hoveredSlot) return;
    const rot = computeTileRotForSlot(state.hoveredSlot);
    const check = world.validateTilePlacement(state.hoveredSlot, state.pendingTile, rot);
    const ghost = world.buildTileGhost(state.pendingTile, rot, check.valid);
    ghost.position.set(state.hoveredSlot.wx, 0.15, state.hoveredSlot.wz);
    world.frontierGroup.add(ghost);
    state.tileGhostMesh = ghost;
}

function rotatePendingTile() {
    if (!state.pendingTile) return;
    if (state.hoveredSlot) {
        const valids = world.getValidRotations(state.hoveredSlot, state.pendingTile);
        if (valids.length > 0) {
            const baseRot = (state.hoveredSlot.entryDir - 2 + 4) & 3;
            const curRot = (baseRot + state.tileRotOffset) & 3;
            const curIdx = valids.indexOf(curRot);
            const nextRot = valids[(curIdx + 1) % valids.length];
            state.tileRotOffset = (nextRot - baseRot + 4) & 3;
            rebuildTileGhost();
            hud.showToast(`Rotated chunk (${state.tileRotOffset * 90}°)`, 900);
            return;
        }
    }
    state.tileRotOffset = (state.tileRotOffset + 1) & 3;
    rebuildTileGhost();
    hud.showToast(`Rotated chunk (${state.tileRotOffset * 90}°)`, 900);
}

function autoSelectValidRot(slot) {
    if (!slot || !state.pendingTile) return;
    const valids = world.getValidRotations(slot, state.pendingTile);
    if (valids.length > 0) {
        const baseRot = (slot.entryDir - 2 + 4) & 3;
        const curRot = (baseRot + state.tileRotOffset) & 3;
        if (!valids.includes(curRot)) {
            state.tileRotOffset = (valids[0] - baseRot + 4) & 3;
        }
    }
}

function showFrontierSlots() {
    clearFrontierHighlights();
    const allSlots = world.getFrontierSlots();
    // Filter out any slot where placing the drafted tile would smash portals together!
    const validSlots = allSlots.filter(s => world.getValidRotations(s, state.pendingTile).length > 0);
    const slots = validSlots.length > 0 ? validSlots : allSlots;

    if (slots.length === 0) {
        state.pendingTile = null;
        hud.showTilePlaceBanner(null);
        waves.resumeAfterTileSnap();
        return;
    }

    const boxGeo = new THREE.BoxGeometry(CHUNK_SIZE - 0.35, 0.36, CHUNK_SIZE - 0.35);
    const mat = new THREE.MeshBasicMaterial({ color: 0xf2cf83, transparent: true, opacity: 0.34 });
    const edgeGeo = new THREE.EdgesGeometry(boxGeo);
    const lineMat = new THREE.LineBasicMaterial({ color: 0xffe6a6 });

    for (const slot of slots) {
        const mesh = new THREE.Mesh(boxGeo, mat.clone());
        mesh.position.set(slot.wx, 0.28, slot.wz);
        mesh.userData = { isFrontierSlot: true, slot };
        mesh.add(new THREE.LineSegments(edgeGeo, lineMat));
        world.frontierGroup.add(mesh);
        state.frontierMeshes.push(mesh);
    }

    state.hoveredSlot = slots[0];
    autoSelectValidRot(state.hoveredSlot);
    rebuildTileGhost();
}

function openTileDraft(waveNum) {
    state.selectedBuild = null;
    state.selectedTower = null;
    state.inspectingGreatBook = false;
    canvas.classList.remove('placing');
    ghostTile.visible = false;
    towers.hideRangeRing();
    hud.hideTooltip();
    hud.showInspector(null, state.gold, state.stories);
    hud.showGreatBookInspector(null, state.pages, state.gold);

    const choices = world.generateTileDraft(waveNum);
    hud.showTileDraft(choices, (picked) => {
        state.pendingTile = picked;
        state.tileRotOffset = 0;
        hud.showTilePlaceBanner(picked);
        showFrontierSlots();
    });
}

function snapPendingTile(slot) {
    if (!state.pendingTile) return;
    const finalRot = computeTileRotForSlot(slot);
    const check = world.validateTilePlacement(slot, state.pendingTile, finalRot);
    if (!check.valid) {
        hud.showToast(`Invalid placement: ${check.reason}`, 2000);
        return;
    }
    world.placeTemplateChunk(slot.cx, slot.cz, state.pendingTile, finalRot, state.pendingTile.biome);
    audio.playTileSnap();
    addShake(0.2);

    state.pendingTile = null;
    clearFrontierHighlights();
    hud.showTilePlaceBanner(null);
    waves.resumeAfterTileSnap();
    hud.showToast('Valley expanded! Spawn portal pushed further back.', 2200);
}

// ---- Tilt-Camera Rig + Micro-Shake + Left-Drag Pan ----
const camRig = {
    target: new THREE.Vector3(2, 1.0, -2),
    yaw: Math.PI * 0.25,
    pitch: 0.65,
    dist: 34,
    keys: new Set(),
    dragging: false,
    leftDown: false,
    leftMoved: false,
    downX: 0,
    downY: 0,
    lastX: 0,
    lastY: 0,
};

function updateCamera(dt) {
    const panSpeed = (18 + camRig.dist * 0.45) * dt;
    const forward = new THREE.Vector3(-Math.sin(camRig.yaw), 0, -Math.cos(camRig.yaw));
    const right = new THREE.Vector3(Math.cos(camRig.yaw), 0, -Math.sin(camRig.yaw));

    if (camRig.keys.has('KeyW') || camRig.keys.has('ArrowUp')) camRig.target.addScaledVector(forward, panSpeed);
    if (camRig.keys.has('KeyS') || camRig.keys.has('ArrowDown')) camRig.target.addScaledVector(forward, -panSpeed);
    if (camRig.keys.has('KeyA') || camRig.keys.has('ArrowLeft')) camRig.target.addScaledVector(right, -panSpeed);
    if (camRig.keys.has('KeyD') || camRig.keys.has('ArrowRight')) camRig.target.addScaledVector(right, panSpeed);
    if (camRig.keys.has('KeyQ')) camRig.yaw -= 1.45 * dt;
    if (camRig.keys.has('KeyE')) camRig.yaw += 1.45 * dt;

    camRig.target.x = THREE.MathUtils.clamp(camRig.target.x, world.bounds.minX, world.bounds.maxX);
    camRig.target.z = THREE.MathUtils.clamp(camRig.target.z, world.bounds.minZ, world.bounds.maxZ);

    let shakeX = 0, shakeY = 0;
    if (state.shakeTrauma > 0.005) {
        const mag = state.shakeTrauma * state.shakeTrauma * 0.65;
        shakeX = (Math.random() - 0.5) * mag;
        shakeY = (Math.random() - 0.5) * mag;
        state.shakeTrauma = Math.max(0, state.shakeTrauma - dt * 2.8);
    }

    const hDist = Math.cos(camRig.pitch) * camRig.dist;
    const vDist = Math.sin(camRig.pitch) * camRig.dist;
    camera.position.set(
        camRig.target.x + Math.sin(camRig.yaw) * hDist + shakeX,
        camRig.target.y + vDist + shakeY,
        camRig.target.z + Math.cos(camRig.yaw) * hDist
    );
    camera.lookAt(camRig.target.x + shakeX * 0.4, camRig.target.y + shakeY * 0.4, camRig.target.z);
}

// ---- Pointer Raycasting & Placement Ghost ----
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const ghostTile = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.22, 1.75),
    new THREE.MeshBasicMaterial({ color: 0x5ac489, transparent: true, opacity: 0.55 })
);
ghostTile.visible = false;
scene.add(ghostTile);

function updatePointer(e) {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
}

function handleCanvasLeftClick(e) {
    updatePointer(e);
    raycaster.setFromCamera(pointer, camera);

    if (state.pendingTile) {
        const hits = raycaster.intersectObjects(state.frontierMeshes, false);
        if (hits.length > 0) snapPendingTile(hits[0].object.userData.slot);
        return;
    }

    if (!state.selectedBuild && world.greatBook.hitMesh) {
        const gbHits = raycaster.intersectObject(world.greatBook.hitMesh, false);
        if (gbHits.length > 0) {
            openGreatBookPanel();
            return;
        }
    }

    const terrainMeshes = Array.from(world.chunks.values()).map(c => c.mesh);
    const hits = raycaster.intersectObjects(terrainMeshes, false);
    if (hits.length === 0) return;

    const pt = hits[0].point;
    const { gx, gz } = world.worldToCell(pt.x, pt.z);

    if (state.selectedBuild) {
        const effCost = towers.getEffectiveBuildCost(state.selectedBuild, gx, gz);
        if (!world.canBuildAtCell(gx, gz)) {
            hud.showToast('Cannot build on road, water, lava, or occupied cell.', 1300);
            return;
        }
        if (state.gold < effCost) {
            hud.showToast(`Need ${effCost} Bookmarks!`, 1300);
            return;
        }
        state.gold -= effCost;
        const placed = towers.placeTower(state.selectedBuild, gx, gz, effCost);
        if (placed) {
            hud.completeOnboardingStep(0);
            state.selectedTower = placed;
            towers.showRangeRing(placed.wx, placed.wy, placed.wz, placed.range, true);
            hud.showInspector(placed, state.gold, state.stories);
        }
        return;
    }

    const existing = towers.getTowerAtCell(gx, gz);
    if (existing) {
        state.selectedTower = existing;
        state.inspectingGreatBook = false;
        towers.showRangeRing(existing.wx, existing.wy, existing.wz, existing.range, true);
        hud.showInspector(existing, state.gold, state.stories);
    } else {
        state.selectedTower = null;
        state.inspectingGreatBook = false;
        towers.hideRangeRing();
        hud.showInspector(null, state.gold, state.stories);
        hud.showGreatBookInspector(null, state.pages, state.gold);
    }
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
    audio.unlock();
    updatePointer(e);

    if (e.button === 2 || e.button === 1) {
        camRig.dragging = true;
        camRig.lastX = e.clientX;
        camRig.lastY = e.clientY;
        canvas.classList.add('dragging');
        return;
    }
    if (e.button === 0) {
        // If in build or tile-placement mode, click immediately; otherwise allow left-drag pan (>5px)
        if (state.selectedBuild || state.pendingTile) {
            handleCanvasLeftClick(e);
        } else {
            camRig.leftDown = true;
            camRig.leftMoved = false;
            camRig.downX = camRig.lastX = e.clientX;
            camRig.downY = camRig.lastY = e.clientY;
        }
    }
});

window.addEventListener('pointermove', (e) => {
    // Handle Right/Middle drag OR Left-click drag pan (>5px threshold)
    if (camRig.leftDown && !camRig.dragging) {
        if (Math.hypot(e.clientX - camRig.downX, e.clientY - camRig.downY) > 5) {
            camRig.dragging = true;
            camRig.leftMoved = true;
            canvas.classList.add('dragging');
        }
    }

    if (camRig.dragging) {
        const dx = e.clientX - camRig.lastX;
        const dy = e.clientY - camRig.lastY;
        camRig.lastX = e.clientX;
        camRig.lastY = e.clientY;

        const scale = camRig.dist * 0.0018;
        const right = new THREE.Vector3(Math.cos(camRig.yaw), 0, -Math.sin(camRig.yaw));
        const forward = new THREE.Vector3(-Math.sin(camRig.yaw), 0, -Math.cos(camRig.yaw));
        camRig.target.addScaledVector(right, -dx * scale);
        camRig.target.addScaledVector(forward, dy * scale);
        return;
    }

    // Guard: never leak HUD button hovers into 3D placement raycasting!
    if (e.target !== canvas) {
        if (state.selectedBuild) {
            ghostTile.visible = false;
            towers.hideRangeRing();
            hud.hideTooltip();
        }
        return;
    }

    updatePointer(e);
    raycaster.setFromCamera(pointer, camera);

    if (state.pendingTile) {
        ghostTile.visible = false;
        hud.hideTooltip();
        const hits = raycaster.intersectObjects(state.frontierMeshes, false);
        for (const m of state.frontierMeshes) {
            m.material.opacity = (hits.length && hits[0].object === m) ? 0.52 : 0.24;
        }
        if (hits.length > 0) {
            const slot = hits[0].object.userData.slot;
            if (state.hoveredSlot !== slot) {
                state.hoveredSlot = slot;
                autoSelectValidRot(slot);
                rebuildTileGhost();
            }
        }
        return;
    }

    if (!state.selectedBuild) {
        ghostTile.visible = false;
        hud.hideTooltip();
        return;
    }

    const terrainMeshes = Array.from(world.chunks.values()).map(c => c.mesh);
    const hits = raycaster.intersectObjects(terrainMeshes, false);
    if (hits.length === 0) {
        ghostTile.visible = false;
        towers.hideRangeRing();
        hud.hideTooltip();
        return;
    }

    const pt = hits[0].point;
    const { gx, gz } = world.worldToCell(pt.x, pt.z);
    const { wx, wz } = world.cellToWorld(gx, gz);
    const wy = world.getHeightAt(wx, wz);
    const canBuild = world.canBuildAtCell(gx, gz);
    const spec = TOWER_SPECS[state.selectedBuild];
    const effCost = towers.getEffectiveBuildCost(state.selectedBuild, gx, gz);
    const tier = world.getElevationTierAtCell(gx, gz);
    const biome = world.getBiomeAtCell(gx, gz);
    const boost = computeHeightBoost(tier);

    ghostTile.visible = true;
    ghostTile.position.set(wx, wy + 0.14, wz);
    ghostTile.material.color.setHex(canBuild ? 0x5ac489 : 0xe0524c);
    towers.showRangeRing(wx, wy, wz, spec.range * boost.rangeMult, canBuild);

    const dmgPct = Math.round((boost.dmgMult - 1) * 100);
    const rngPct = Math.round((boost.rangeMult - 1) * 100);
    const statusHtml = canBuild
        ? (spec.isRelay
            ? `<b>${spec.name}</b> (🔖${effCost}) · <span style="color:#d49eff">Instant Courier Warp Hub</span>`
            : `<b>${spec.name}</b> (🔖${effCost}) · ${biome.name} · Height +${tier} <span style="color:#5ac489">(+${dmgPct}% DMG, +${rngPct}% RNG)</span>`)
        : `<span style="color:#ff8a84">Invalid tile (road/water/lava/occupied)</span>`;
    hud.showTooltip(e.clientX, e.clientY, statusHtml);
});

window.addEventListener('pointerup', (e) => {
    if (camRig.leftDown && !camRig.leftMoved && e.target === canvas) {
        handleCanvasLeftClick(e);
    }
    camRig.leftDown = false;
    camRig.leftMoved = false;
    camRig.dragging = false;
    canvas.classList.remove('dragging');
});

canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    camRig.dist = THREE.MathUtils.clamp(camRig.dist + e.deltaY * 0.03, 14, 78);
}, { passive: false });

// ---- Keyboard Shortcuts (Synced with Dock & Blur-Safe!) ----
window.addEventListener('keydown', (e) => {
    camRig.keys.add(e.code);

    if (e.code >= 'Digit1' && e.code <= 'Digit7') {
        const idx = parseInt(e.code.slice(5), 10) - 1;
        if (TOWER_ORDER[idx]) selectBuild(TOWER_ORDER[idx]);
    } else if (e.code === 'KeyR' && state.pendingTile) {
        rotatePendingTile();
    } else if (e.code === 'KeyV') {
        cycleVisualPreset();
    } else if (e.code === 'KeyB') {
        cycleWorldBg();
    } else if (e.code === 'KeyL') {
        cycleLightMood();
    } else if (e.code === 'KeyG') {
        openGreatBookPanel();
    } else if (e.code === 'KeyP') {
        cyclePerfMode();
    } else if (e.code === 'KeyM') {
        toggleAudioMute();
    } else if (e.code === 'Space') {
        e.preventDefault();
        audio.unlock();
        if (waves.canSendEarly()) {
            state.paused = false;
            hud.setPausedUI(false);
            waves.startNextWave(true);
            hud.completeOnboardingStep(1);
        }
    } else if (e.code === 'Escape') {
        state.selectedBuild = null;
        state.selectedTower = null;
        state.inspectingGreatBook = false;
        canvas.classList.remove('placing');
        ghostTile.visible = false;
        towers.hideRangeRing();
        hud.hideTooltip();
        hud.closeStoryPicker();
        hud.showInspector(null, state.gold, state.stories);
        hud.showGreatBookInspector(null, state.pages, state.gold);
        hud.closeDisplayPopover();
    }
});

window.addEventListener('keyup', (e) => camRig.keys.delete(e.code));
window.addEventListener('blur', () => {
    camRig.keys.clear();
    camRig.dragging = false;
    camRig.leftDown = false;
});

window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    postFx.resize(w, h);
});

// ---- Main Frame Loop ----
let lastTime = performance.now();
let simTime = 0;
const popupScratch = new THREE.Vector3();

function animate(now) {
    requestAnimationFrame(animate);

    const realDt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    perfGov.update(realDt);
    updateCamera(realDt);

    if (!state.gameOver && !state.paused) {
        const scaledDt = realDt * state.speed;
        const maxStep = 1 / 45;
        const steps = Math.max(1, Math.min(8, Math.ceil(scaledDt / maxStep)));
        const subDt = scaledDt / steps;

        for (let s = 0; s < steps; s++) {
            simTime += subDt;
            world.update(subDt, simTime);
            water.update(subDt, simTime);
            waves.update(subDt);
            swarm.update(subDt, simTime);
            couriers.update(subDt);
            towers.update(subDt, camera);
        }
    }

    env.update(realDt, now * 0.001, world.getGreatBookSummitPos());
    grass.update(simTime);

    for (let i = 0; i < state.frontierMeshes.length; i++) {
        state.frontierMeshes[i].position.y = 0.28 + Math.sin(now * 0.005 + i) * 0.1;
    }

    postFx.render(scene, camera);
    hud.updatePopups(realDt, camera, popupScratch);
    hud.refreshInspectorDynamic(state.selectedTower, state.stories.length);

    hud.updateStats({
        pages: state.pages,
        maxPages: world.greatBook.maxPages,
        storyTier: world.greatBook.tier,
        gbUpgradeCost: world.greatBook.upgradeCost,
        gold: state.gold,
        storyCount: state.stories.length,
        wave: waves.wave,
        remaining: waves.getRemainingCount(),
        nextIntel: waves.getNextWaveIntel(),
        canEarly: waves.canSendEarly(),
        earlyBonus: waves.getEarlyBonus(),
        waveActive: waves.active,
        waitingForTile: waves.waitingForTile,
        selectedBuild: state.selectedBuild,
    });
}

requestAnimationFrame(animate);
