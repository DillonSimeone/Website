/**
 * hud.js — Polished Responsive HUD, Display Popover, Onboarding Checklist,
 *          Click-Slot Story Picker, Live 3D Range Preview & Zero-Thrash Dynamic Updates
 */
import { TOWER_ORDER, TOWER_SPECS, TARGET_MODES } from './towers.js';
import { CHUNK_CELLS, BIOMES } from './world.js';
import { isStoryCompatible, MAX_STORY_BAG } from './stories.js';

export class HudController {
    constructor(callbacks) {
        this.cb = callbacks;

        this.elPages = document.getElementById('hud-pages');
        this.elMaxPages = document.getElementById('hud-max-pages');
        this.elStory = document.getElementById('hud-story');
        this.elGbUpDot = document.getElementById('hud-gb-up');
        this.elGreatBookBtn = document.getElementById('btn-great-book');
        this.elGold = document.getElementById('hud-gold');
        this.elBagBtn = document.getElementById('btn-story-bag');
        this.elBagCount = document.getElementById('hud-bag');
        this.elSeedLabel = document.getElementById('seed-label');
        const bagMaxEl = this.elBagBtn.querySelector('.stat-lbl');
        if (bagMaxEl) bagMaxEl.textContent = `/ ${MAX_STORY_BAG}`;
        this.elWave = document.getElementById('hud-wave');
        this.elRem = document.getElementById('hud-remaining');
        this.elNextIntel = document.getElementById('hud-next-intel');

        this.elPauseBtn = document.getElementById('btn-pause');
        this.elSpeedBox = this.elPauseBtn.parentElement;
        this.elSpeedSlider = document.getElementById('speed-slider');
        this.elSpeedVal = document.getElementById('speed-value');
        this.elEarlyBtn = document.getElementById('btn-early-wave');
        this.elEarlyLbl = document.getElementById('early-wave-label');
        this.elEarlyBonus = document.getElementById('early-wave-bonus');

        this.elDisplayBtn = document.getElementById('btn-display-menu');
        this.elDisplayPop = document.getElementById('display-popover');
        this.elVisualBtn = document.getElementById('btn-visual');
        this.elVisualLbl = document.getElementById('visual-label');
        this.elBgBtn = document.getElementById('btn-bg');
        this.elBgLbl = document.getElementById('bg-label');
        this.elMoodBtn = document.getElementById('btn-mood');
        this.elMoodLbl = document.getElementById('mood-label');
        this.elPerfBtn = document.getElementById('btn-perf');
        this.elPerfFps = document.getElementById('perf-fps');
        this.elPerfMeta = document.getElementById('perf-meta');
        this.elMuteBtn = document.getElementById('btn-mute');

        this.elObCard = document.getElementById('onboarding-card');
        this.elObSteps = [
            document.getElementById('ob-step-1'),
            document.getElementById('ob-step-2'),
            document.getElementById('ob-step-3'),
        ];
        this.obDone = [false, false, false];

        this.elDock = document.getElementById('tower-buttons');
        this.elTooltip = document.getElementById('placement-tooltip');
        this.elToast = document.getElementById('toast-banner');
        this.elPopupLayer = document.getElementById('popup-layer');

        this.elInsp = document.getElementById('tower-inspector');
        this.elInspName = document.getElementById('insp-name');
        this.elInspBiome = document.getElementById('insp-biome-badge');
        this.elInspHeight = document.getElementById('insp-height-badge');
        this.elInspDesc = document.getElementById('insp-desc');
        this.elInspStats = document.getElementById('insp-stats');
        this.elInspTargetRow = document.getElementById('insp-target-row');
        this.elInspTarget = document.getElementById('insp-target');
        this.elInspBookwriting = document.getElementById('insp-bookwriting');
        this.elInspStoryBag = document.getElementById('insp-story-bag');
        this.elInspStorySlots = document.getElementById('insp-story-slots');
        this.elInspSell = document.getElementById('insp-sell');

        this.elPicker = document.getElementById('story-picker-popover');
        this.elPickerTitle = document.getElementById('picker-title');
        this.elPickerSub = document.getElementById('picker-sub');
        this.elPickerList = document.getElementById('picker-list');

        this.elDiff = document.getElementById('story-diff-popover');
        this.elDiffTitle = document.getElementById('diff-story-title');
        this.elDiffRows = document.getElementById('diff-rows');
        this.elDiffNotes = document.getElementById('diff-notes');

        this.elGbInsp = document.getElementById('great-book-inspector');
        this.elGbStoryLbl = document.getElementById('gb-story-label');
        this.elGbStats = document.getElementById('gb-stats');
        this.elGbUnlockNote = document.getElementById('gb-unlock-note');
        this.elGbUpgradeBtn = document.getElementById('gb-upgrade-btn');

        this.elDraftOverlay = document.getElementById('tile-draft-overlay');
        this.elTileChoices = document.getElementById('tile-choices');
        this.elTileBanner = document.getElementById('tile-place-banner');
        this.elTilePlaceTitle = document.getElementById('tile-place-title');
        this.elRotateBtn = document.getElementById('btn-rotate-tile');

        this.elEndOverlay = document.getElementById('end-overlay');
        this.elEndKicker = document.getElementById('end-kicker');
        this.elEndTitle = document.getElementById('end-title');
        this.elEndDesc = document.getElementById('end-desc');
        this.elEndStats = document.getElementById('end-stats');
        this.elEndlessBtn = document.getElementById('btn-continue-endless');
        this.elRestartBtn = document.getElementById('btn-restart');

        this.toastTimer = null;
        this.towerCards = new Map();
        this.popups = [];
        this.activeSlotIdx = null;
        this.ammoValueEl = null;

        this._buildTowerDock();
        this._bindEvents();
    }

    _buildTowerDock() {
        this.elDock.innerHTML = '';
        TOWER_ORDER.forEach((id, idx) => {
            const spec = TOWER_SPECS[id];
            const btn = document.createElement('button');
            btn.className = 'tower-card';
            btn.innerHTML = `
                <div class="tc-top">
                    <span class="tc-icon">${spec.icon}</span>
                    <span class="tc-key">${idx + 1}</span>
                </div>
                <div class="tc-name">${spec.name}</div>
                <div class="tc-role">${spec.role}</div>
                <div class="tc-cost">🔖 ${spec.cost}</div>
            `;
            btn.addEventListener('click', () => this.cb.onSelectBuild(id));
            this.elDock.appendChild(btn);
            this.towerCards.set(id, btn);
        });
    }

    _bindEvents() {
        this.elGreatBookBtn.addEventListener('click', () => this.cb.onOpenGreatBook());
        this.elBagBtn.addEventListener('click', () => this.cb.onOpenStoryBag());
        this.elPauseBtn.addEventListener('click', () => this.cb.onTogglePause());

        this.elSpeedSlider.addEventListener('input', () => {
            const v = parseFloat(this.elSpeedSlider.value);
            this.elSpeedVal.textContent = `${v.toFixed(1)}×`;
            this.cb.onSpeedChange(v);
        });
        this.elEarlyBtn.addEventListener('click', () => this.cb.onEarlyWave());

        this.elDisplayBtn.addEventListener('click', () => this.elDisplayPop.classList.toggle('hidden'));
        document.getElementById('display-close').addEventListener('click', () => this.elDisplayPop.classList.add('hidden'));
        this.elVisualBtn.addEventListener('click', () => this.cb.onCycleVisual());
        this.elBgBtn.addEventListener('click', () => this.cb.onCycleBg());
        this.elMoodBtn.addEventListener('click', () => this.cb.onCycleMood());
        this.elPerfBtn.addEventListener('click', () => this.cb.onCyclePerf());
        this.elMuteBtn.addEventListener('click', () => {
            const muted = this.cb.onToggleMute();
            this.elMuteBtn.textContent = muted ? '🔇' : '🔊';
        });

        document.getElementById('ob-dismiss').addEventListener('click', () => this.elObCard.classList.add('hidden'));

        document.getElementById('insp-close').addEventListener('click', () => {
            this.closeStoryPicker();
            this.cb.onCloseInspector();
        });
        document.getElementById('picker-close').addEventListener('click', () => {
            this.closeStoryPicker();
            this.cb.onPreviewEnd();
        });

        this.elInspTarget.addEventListener('click', () => this.cb.onCycleTargetMode());
        this.elInspSell.addEventListener('click', () => {
            this.closeStoryPicker();
            this.cb.onSellTower();
        });

        document.getElementById('gb-close').addEventListener('click', () => this.cb.onCloseGreatBook());
        this.elGbUpgradeBtn.addEventListener('click', () => this.cb.onUpgradeGreatBook());

        this.elRotateBtn.addEventListener('click', () => this.cb.onRotateTile());
        this.elEndlessBtn.addEventListener('click', () => {
            this.elEndOverlay.classList.add('hidden');
            this.cb.onContinueEndless();
        });
        this.elRestartBtn.addEventListener('click', () => location.reload());
    }

    completeOnboardingStep(idx) {
        if (this.obDone[idx]) return;
        this.obDone[idx] = true;
        const el = this.elObSteps[idx];
        if (el) {
            el.classList.add('done');
            el.innerHTML = el.innerHTML.replace('☐', '☑');
        }
        if (this.obDone.every(Boolean)) {
            setTimeout(() => this.elObCard.classList.add('hidden'), 1800);
        }
    }

    setPausedUI(paused) {
        this.elPauseBtn.textContent = paused ? '▶' : '⏸';
        this.elSpeedBox.classList.toggle('paused', paused);
    }

    closeStoryPicker() {
        this.activeSlotIdx = null;
        this.elPicker.classList.add('hidden');
        this.elDiff.classList.add('hidden');
    }

    /**
     * Opens the Story Picker for a tower slot, OR as a read-only Bag Viewer when tower is null!
     */
    openStoryPicker(tower, slotIdx, stories, gold) {
        this.activeSlotIdx = tower ? slotIdx : null;
        this.elPickerTitle.textContent = tower
            ? `Inscribe Page ${slotIdx + 1} · ${tower.spec.name}`
            : `Great Book Shelf Stories (${stories.length}/${MAX_STORY_BAG})`;
        this.elPickerSub.textContent = tower
            ? `${stories.length} on shelves · Hover to compare stats & 3D range`
            : 'Click any tower to fly a shelved Story out and fuse it';
        this.elPickerList.innerHTML = '';
        this.elDiff.classList.add('hidden');

        if (stories.length === 0) {
            this.elPickerList.innerHTML = `<div class="muted" style="text-align:center;padding:12px 0;">Defeat monster books — dropped Stories fly straight to The Great Book's shelves!</div>`;
        } else {
            const sorted = tower
                ? [...stories].sort((a, b) => (isStoryCompatible(a, tower.typeId) ? 0 : 1) - (isStoryCompatible(b, tower.typeId) ? 0 : 1))
                : stories;

            for (const st of sorted) {
                const compat = !tower || isStoryCompatible(st, tower.typeId);
                const card = document.createElement('div');
                card.className = 'story-chip' + (compat ? '' : ' incompatible');
                card.innerHTML = `
                    <div class="story-chip-head">
                        <span class="story-title-wrap">
                            <span class="wax-seal" style="background:${st.color}33;border-color:${st.color}">${st.icon}</span>
                            <span>${st.title}</span>
                        </span>
                        <span class="story-chip-cost" style="color:${gold < st.cost ? '#ff8880' : '#f2cf83'}">🔖${st.cost}</span>
                    </div>
                    <div class="slot-snippet">${st.snippet}</div>
                    <div class="slot-summary">${st.summary}</div>
                    <span class="compat-pill ${compat ? '' : 'bad'}">${compat ? `✓ ${st.compatLabel}` : `✕ ${st.compatLabel}`}</span>
                `;

                if (tower && compat) {
                    card.addEventListener('mouseenter', () => {
                        const after = this.cb.onPreviewStory(tower, slotIdx, st);
                        this._showStatDiff(tower, after, st);
                    });
                    card.addEventListener('mouseleave', () => {
                        this.elDiff.classList.add('hidden');
                        this.cb.onPreviewEnd();
                    });
                    card.addEventListener('click', () => {
                        this.cb.onPreviewEnd();
                        this.cb.onInscribeStory(slotIdx, st.uid);
                    });
                }
                this.elPickerList.appendChild(card);
            }
        }
        this.elPicker.classList.remove('hidden');
    }

    _showStatDiff(before, after, story) {
        if (!after) return;
        this.elDiffTitle.textContent = `${story.icon} ${story.title}`;
        this.elDiffTitle.style.color = story.color;

        const row = (label, bVal, aVal, fmt = (v) => v.toFixed(1), suffix = '') => {
            const diff = aVal - bVal;
            const cls = Math.abs(diff) < 0.01 ? 'diff-same' : (diff > 0 ? 'diff-up' : 'diff-down');
            const arrow = Math.abs(diff) < 0.01 ? '' : (diff > 0 ? '▲' : '▼');
            return `
                <div class="diff-row">
                    <span class="diff-label">${label}</span>
                    <span class="diff-vals">
                        <span class="muted">${fmt(bVal)}${suffix}</span>
                        <span>→</span>
                        <span class="${cls}">${fmt(aVal)}${suffix} ${arrow}</span>
                    </span>
                </div>
            `;
        };

        this.elDiffRows.innerHTML = [
            row('Damage', before.damage, after.damage, (v) => Math.round(v)),
            row('Range', before.range, after.range, (v) => v.toFixed(1)),
            row('Fire Rate', before.fireRate, after.fireRate, (v) => v.toFixed(2), '/s'),
            row('Knockback', before.knockback, after.knockback, (v) => v.toFixed(1)),
            row('Magazine', before.maxAmmo, after.maxAmmo, (v) => Math.round(v)),
        ].join('');

        const specials = [];
        if (story.mods.swellExplode) specials.push('🔥 Shots swell & explode');
        if (story.mods.extraShots) specials.push(`📑 +${story.mods.extraShots} Extra Shots`);
        if (story.mods.dartWeightMult > 1) specials.push(`⚓ ${story.mods.dartWeightMult.toFixed(1)}× Bookmark Weight`);
        if (story.mods.splashWater) specials.push('💧 Splashes Flowing Water');
        if (story.mods.applyGlue) specials.push('🍯 Glues Books');
        if (story.mods.grantAntiAir && !before.antiAir) specials.push('🔭 Gains Anti-Air');

        this.elDiffNotes.innerHTML = specials.length
            ? `<span class="diff-up">${specials.join(' · ')}</span>`
            : story.summary;

        this.elDiff.classList.remove('hidden');
    }

    spawnWorldPopup(wx, wy, wz, text, color = '#f2cf83') {
        if (this.popups.length > 26) {
            const old = this.popups.shift();
            old.el.remove();
        }
        const el = document.createElement('div');
        el.className = 'world-popup';
        el.textContent = text;
        el.style.color = color;
        this.elPopupLayer.appendChild(el);
        this.popups.push({ el, wx, wy, wz, life: 1.05, maxLife: 1.05 });
    }

    updatePopups(dt, camera, scratchVec) {
        const w = window.innerWidth;
        const h = window.innerHeight;
        for (let i = this.popups.length - 1; i >= 0; i--) {
            const p = this.popups[i];
            p.life -= dt;
            if (p.life <= 0) {
                p.el.remove();
                this.popups.splice(i, 1);
                continue;
            }
            p.wy += dt * 1.9;
            scratchVec.set(p.wx, p.wy, p.wz).project(camera);
            if (scratchVec.z > 1) { p.el.style.opacity = '0'; continue; }
            p.el.style.left = `${(scratchVec.x * 0.5 + 0.5) * w}px`;
            p.el.style.top = `${(-scratchVec.y * 0.5 + 0.5) * h}px`;
            p.el.style.opacity = `${Math.min(1, p.life * 2.0)}`;
        }
    }

    updateStats({ pages, maxPages, storyTier, gbUpgradeCost, gold, storyCount, wave, remaining, nextIntel, canEarly, earlyBonus, waveActive, waitingForTile, selectedBuild }) {
        this.elPages.textContent = Math.max(0, pages);
        this.elMaxPages.textContent = `/ ${maxPages}`;
        this.elStory.textContent = `S${storyTier}`;

        const canUpGb = gold >= gbUpgradeCost;
        this.elGreatBookBtn.classList.toggle('can-upgrade', canUpGb);
        this.elGbUpDot.classList.toggle('hidden', !canUpGb);

        this.elGold.textContent = Math.floor(gold);
        this.elBagCount.textContent = storyCount;
        this.elBagBtn.classList.toggle('bag-full', storyCount >= MAX_STORY_BAG);

        this.elWave.textContent = Math.max(1, wave);
        this.elRem.textContent = waveActive ? `· ${remaining} books` : (waitingForTile ? '· place tile' : '· ready');

        if (nextIntel) {
            const flags = [
                `${nextIntel.total}`,
                nextIntel.hasFlying ? '🪽' : '',
                nextIntel.hasBoss ? '📕Boss' : '',
            ].filter(Boolean).join(' ');
            this.elNextIntel.textContent = `Next: ${flags}`;
        }

        this.elEarlyBtn.disabled = !canEarly;
        if (wave === 0) {
            this.elEarlyLbl.textContent = 'START WAVE 1';
            this.elEarlyBonus.classList.add('hidden');
        } else if (canEarly) {
            this.elEarlyLbl.textContent = `SEND WAVE ${wave + 1}`;
            if (earlyBonus > 0) {
                this.elEarlyBonus.textContent = `+${earlyBonus}🔖`;
                this.elEarlyBonus.classList.remove('hidden');
            } else {
                this.elEarlyBonus.classList.add('hidden');
            }
        } else {
            this.elEarlyLbl.textContent = waitingForTile ? 'DRAFT MAZE' : `WAVE ${wave} LIVE`;
            this.elEarlyBonus.classList.add('hidden');
        }

        for (const [id, btn] of this.towerCards) {
            const spec = TOWER_SPECS[id];
            const locked = spec.unlockTier && storyTier < spec.unlockTier;
            btn.classList.toggle('selected', selectedBuild === id);
            btn.classList.toggle('locked', !!locked);
            btn.classList.toggle('unaffordable', !locked && gold < spec.cost);
            const roleEl = btn.querySelector('.tc-role');
            if (roleEl) roleEl.textContent = locked ? `Req Story ${spec.unlockTier}` : spec.role;
        }
    }

    /**
     * Zero-thrash lightweight live update for open Tower Inspector (updates ONLY text nodes!)
     */
    refreshInspectorDynamic(tower, storyCount) {
        if (!tower || this.elInsp.classList.contains('hidden')) return;
        if (this.ammoValueEl && !tower.spec.isRelay) {
            this.ammoValueEl.textContent = `${Math.ceil(tower.ammo)} / ${tower.maxAmmo}`;
        }
        this.elInspStoryBag.textContent = `${storyCount} harvested`;
    }

    updateVisualLabel(name) { this.elVisualLbl.textContent = name; }
    updateBgLabel(name) { this.elBgLbl.textContent = name; }
    updateMoodLabel(name) { this.elMoodLbl.textContent = name; }
    setSeedLabel(text) { if (this.elSeedLabel) this.elSeedLabel.textContent = text; }
    setMutedUI(muted) { this.elMuteBtn.textContent = muted ? '🔇' : '🔊'; }
    closeDisplayPopover() { this.elDisplayPop.classList.add('hidden'); }

    updatePerfStatus(st) {
        this.elPerfFps.textContent = `${st.fps} FPS`;
        this.elPerfMeta.textContent = `${st.mode.toUpperCase()} · ${st.densityPercent}%`;
    }

    showTooltip(x, y, html) {
        this.elTooltip.innerHTML = html;
        this.elTooltip.classList.remove('hidden');
        const rect = this.elTooltip.getBoundingClientRect();
        const lx = Math.min(window.innerWidth - rect.width - 12, Math.max(12, x + 16));
        const ly = Math.min(window.innerHeight - rect.height - 12, Math.max(12, y - 14));
        this.elTooltip.style.left = `${lx}px`;
        this.elTooltip.style.top = `${ly}px`;
    }

    hideTooltip() { this.elTooltip.classList.add('hidden'); }

    showToast(msg, ms = 2400) {
        this.elToast.textContent = msg;
        this.elToast.classList.remove('hidden');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => this.elToast.classList.add('hidden'), ms);
    }

    showInspector(tower, gold, stories = []) {
        if (!tower) {
            this.elInsp.classList.add('hidden');
            this.ammoValueEl = null;
            this.closeStoryPicker();
            return;
        }
        this.elGbInsp.classList.add('hidden');
        this.elInsp.classList.remove('hidden');
        this.elInspName.textContent = `${tower.spec.icon} ${tower.spec.name}`;
        this.elInspBiome.textContent = tower.biome ? tower.biome.name : 'Plains';
        this.elInspHeight.textContent = `Height +${tower.tier}`;
        this.elInspDesc.textContent = tower.spec.desc;
        this.elInspTargetRow.classList.toggle('hidden', !!tower.spec.isRelay);
        this.elInspBookwriting.classList.toggle('hidden', !!tower.spec.isRelay);
        this.elInspTarget.textContent = TARGET_MODES[tower.targetMode];
        this.elInspStoryBag.textContent = `${stories.length} harvested`;

        if (tower.spec.isRelay) {
            this.ammoValueEl = null;
            this.elInspStats.innerHTML = `
                <div class="insp-stat-box"><div class="insp-stat-k">Function</div><div class="insp-stat-v">Instant Warp</div></div>
                <div class="insp-stat-box"><div class="insp-stat-k">Coverage</div><div class="insp-stat-v">All Nearby</div></div>
            `;
        } else {
            const dmgPct = Math.round((tower.boost.dmgMult - 1) * 100);
            const rngPct = Math.round((tower.boost.rangeMult - 1) * 100);
            this.elInspStats.innerHTML = `
                <div class="insp-stat-box">
                    <div class="insp-stat-k">Damage</div>
                    <div class="insp-stat-v">${Math.round(tower.damage)}${dmgPct ? `<span class="insp-stat-boost">+${dmgPct}%</span>` : ''}</div>
                </div>
                <div class="insp-stat-box">
                    <div class="insp-stat-k">Range</div>
                    <div class="insp-stat-v">${tower.range.toFixed(1)}${rngPct ? `<span class="insp-stat-boost">+${rngPct}%</span>` : ''}</div>
                </div>
                <div class="insp-stat-box">
                    <div class="insp-stat-k">Magazine</div>
                    <div class="insp-stat-v" id="insp-ammo-live">${Math.ceil(tower.ammo)} / ${tower.maxAmmo}</div>
                </div>
                <div class="insp-stat-box">
                    <div class="insp-stat-k">Rate / Air</div>
                    <div class="insp-stat-v">${tower.fireRate.toFixed(2)}/s · ${tower.antiAir ? 'Air' : 'Gnd'}</div>
                </div>
            `;
            this.ammoValueEl = document.getElementById('insp-ammo-live');

            this.elInspStorySlots.innerHTML = '';
            for (let sIdx = 0; sIdx < 3; sIdx++) {
                const st = tower.storySlots[sIdx];
                const slotEl = document.createElement('div');
                slotEl.className = 'story-slot' + (st ? ' filled' : '') + (this.activeSlotIdx === sIdx ? ' active-slot' : '');

                if (st) {
                    slotEl.innerHTML = `
                        <div class="slot-top">
                            <span class="story-title-wrap">
                                <span class="wax-seal" style="background:${st.color}33;border-color:${st.color}">${st.icon}</span>
                                <span class="slot-title" style="color:${st.color}">${st.title}</span>
                            </span>
                            <button class="btn-icon-sm" title="Return Story to Great Book Shelf">✕</button>
                        </div>
                        <div class="slot-snippet">${st.snippet}</div>
                        <div class="slot-summary">${st.summary}</div>
                    `;
                    slotEl.querySelector('button').addEventListener('click', (e) => {
                        e.stopPropagation();
                        this.cb.onEraseStory(sIdx);
                    });
                } else {
                    slotEl.innerHTML = `<div class="slot-empty-hint">Page ${sIdx + 1}: Click to choose a shelved Story (${stories.length} on shelves)</div>`;
                }

                slotEl.addEventListener('click', () => {
                    this.openStoryPicker(tower, sIdx, stories, gold);
                    this.showInspector(tower, gold, stories);
                });

                this.elInspStorySlots.appendChild(slotEl);
            }
        }

        this.elInspSell.textContent = `Sell · 🔖 ${tower.sellValue}`;
    }

    showGreatBookInspector(gb, pages, gold) {
        if (!gb) {
            this.elGbInsp.classList.add('hidden');
            return;
        }
        this.closeStoryPicker();
        this.elInsp.classList.add('hidden');
        this.elGbInsp.classList.remove('hidden');
        this.elGbStoryLbl.textContent = `Story ${gb.tier} · Infinite Ascent`;
        this.elGbStats.innerHTML = `
            <div class="insp-stat-box"><div class="insp-stat-k">Pages</div><div class="insp-stat-v">${pages} / ${gb.maxPages}</div></div>
            <div class="insp-stat-box"><div class="insp-stat-k">Shelf Books</div><div class="insp-stat-v">${gb.shelfBooks.length} Vol.</div></div>
            <div class="insp-stat-box"><div class="insp-stat-k">Courier Speed</div><div class="insp-stat-v">${Math.round(gb.courierSpeedMult * 100)}%</div></div>
            <div class="insp-stat-box"><div class="insp-stat-k">Max Couriers</div><div class="insp-stat-v">${gb.maxCouriers} Books</div></div>
        `;
        this.elGbUnlockNote.textContent = gb.tier < 2
            ? 'Next Story unlocks: 🌀 Archival Relay Portals + 96 new atlas-textured shelf books + 10 Pages!'
            : 'Next Story adds: +1 Packed Bookshelf Gallery, +10 Pages (heals +10), +20% Courier Speed, +2 Couriers!';

        this.elGbUpgradeBtn.textContent = `Stack Story ${gb.tier + 1} · 🔖 ${gb.upgradeCost}`;
        this.elGbUpgradeBtn.disabled = gold < gb.upgradeCost;
    }

    showTileDraft(choices, onPick) {
        this.elTileChoices.innerHTML = '';
        for (const ch of choices) {
            const card = document.createElement('button');
            card.className = 'tile-choice-card';

            const cvs = document.createElement('canvas');
            cvs.width = 108;
            cvs.height = 108;
            this._drawTilePreview(cvs, ch);

            const biomeTag = `<span class="tile-tag ${ch.biome === 'ocean' ? 'water' : 'high'}">${ch.biomeName} · ${ch.biomeTag}</span>`;
            const tagsHtml = biomeTag + ch.tags.map(t => `<span class="tile-tag">${t}</span>`).join('');

            card.appendChild(cvs);
            const info = document.createElement('div');
            info.innerHTML = `
                <div class="tile-choice-name">${ch.name}</div>
                <div class="muted" style="margin:4px 0 6px;">${ch.desc}</div>
                <div class="tile-choice-tags">${tagsHtml}</div>
            `;
            card.appendChild(info);
            card.addEventListener('click', () => {
                this.elDraftOverlay.classList.add('hidden');
                onPick(ch);
            });
            this.elTileChoices.appendChild(card);
        }
        this.elDraftOverlay.classList.remove('hidden');
    }

    _drawTilePreview(canvas, tpl) {
        const ctx = canvas.getContext('2d');
        const cell = canvas.width / CHUNK_CELLS;
        const biome = BIOMES[tpl.biome || 'plains'] || BIOMES.plains;
        const pathSet = new Set(tpl.path.map(([x, z]) => `${x},${z}`));
        const waterSet = new Set((tpl.water || []).map(([x, z]) => `${x},${z}`));

        const rgb = (arr, mult = 1) => `rgb(${Math.min(255, Math.round(arr[0] * 255 * mult))},${Math.min(255, Math.round(arr[1] * 255 * mult))},${Math.min(255, Math.round(arr[2] * 255 * mult))})`;

        for (let z = 0; z < CHUNK_CELLS; z++) {
            for (let x = 0; x < CHUNK_CELLS; x++) {
                const key = `${x},${z}`;
                const tier = Math.min(4, tpl.tiers[z][x] + (tpl.tierBoost || 0));
                if (pathSet.has(key)) ctx.fillStyle = rgb(biome.pathCol);
                else if (waterSet.has(key)) ctx.fillStyle = tpl.biome === 'lava' ? '#ff5722' : '#3d98d6';
                else ctx.fillStyle = rgb(tier >= 2 ? biome.grassHigh : biome.grassLow, 0.85 + tier * 0.12);

                ctx.fillRect(x * cell, z * cell, cell - 1, cell - 1);

                if (tpl.spring && tpl.spring[0] === x && tpl.spring[1] === z && tpl.biome !== 'lava') {
                    ctx.fillStyle = '#a8ebff';
                    ctx.beginPath();
                    ctx.arc(x * cell + cell * 0.5, z * cell + cell * 0.5, 4, 0, Math.PI * 2);
                    ctx.fill();
                } else if (!pathSet.has(key) && tier >= 2) {
                    ctx.fillStyle = 'rgba(255,255,255,0.85)';
                    ctx.font = 'bold 9px monospace';
                    ctx.fillText(`+${tier}`, x * cell + 3, z * cell + 12);
                }
            }
        }
    }

    showTilePlaceBanner(template) {
        if (!template) {
            this.elTileBanner.classList.add('hidden');
            return;
        }
        this.elTilePlaceTitle.textContent = `Placing: ${template.name} (${template.biomeName})`;
        this.elTileBanner.classList.remove('hidden');
    }

    showEndModal({ victory, wave, killed, chunks, storyTier }) {
        this.elEndKicker.textContent = victory ? 'BABEL MILESTONE ACHIEVED' : 'THE GREAT BOOK HAS FALLEN';
        this.elEndTitle.textContent = victory ? `Wave ${wave} Conquered!` : `Unbound on Wave ${wave}`;
        this.elEndDesc.textContent = victory
            ? `The Great Book rises ${storyTier} stories above the clouds. Continue endlessly to surpass the gods!`
            : 'The rogue volumes have torn the last page from The Great Book.';
        this.elEndStats.innerHTML = `
            <div class="insp-stat-box"><div class="insp-stat-k">Waves</div><div class="insp-stat-v">${wave}</div></div>
            <div class="insp-stat-box"><div class="insp-stat-k">Books Shelved</div><div class="insp-stat-v">${killed}</div></div>
            <div class="insp-stat-box"><div class="insp-stat-k">Babel Stories</div><div class="insp-stat-v">${storyTier}</div></div>
        `;
        this.elEndlessBtn.classList.toggle('hidden', !victory);
        this.elEndOverlay.classList.remove('hidden');
    }
}
