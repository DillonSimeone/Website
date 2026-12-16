import { ITEM_DEFS, getUpgradeCost, getWeaponStats, statChange, upgradePreview } from './weapons.js';

/**
 * CraftingSystem: Manages raw material inventory, recipe requirements,
 * discount multipliers, and dynamic workbench UI updates.
 */
export class CraftingSystem {
  constructor(onNotification) {
    this.onNotification = onNotification || (() => {});

    this.inventory = {
      drywall: 0,
      wood: 0,
      copper: 0,
      ballast: 0,
      fiber: 0,
      ceramic: 0,
      scrap: 0,
      pvc: 0,
      rebar: 0,
      plastic: 0,
      caster: 0,
      piston: 0,
      fitting: 0,
      barricades: 0,
      scaffolding: 0,
      beacons: 0,
      jumppads: 0,
      core: 0
    };

    this.inventoryManager = null;
    this.lanternUnlocked = false;
    this.costDiscount = 1.0;
    this.folders = ['Weapons', 'Upgrades', 'Supplies', 'Placeables'];
    this.installed = new Set();
    this.activeFolderIndex = 0;
    this.selectedIndex = 0;
    this.isBuildMenuOpen = false;
    this.recipes = [
      { key: 'nailgun', folder: 'Weapons', name: 'Scrap Nailgun', xp: 45,
        baseCost: { wood: 8, scrap: 6, copper: 4 },
        desc: 'Hold left click for a steady stream of nails.' },
      { key: 'arc_rifle', folder: 'Weapons', name: 'Conduit Arc-Rifle', xp: 65,
        baseCost: { copper: 12, ballast: 6, scrap: 6 },
        desc: 'Trades the nailgun’s speed for a harder hit.' },

      { key: 'prybar', folder: 'Upgrades', name: 'Reinforced Prybar Edge', xp: 25, once: true, power: 22,
        baseCost: { drywall: 15, wood: 8 },
        desc: 'A hardened lip bites through plaster and splinters the studs behind it.' },
      { key: 'pneumatic_ram', folder: 'Upgrades', name: 'Pneumatic Breaching Ram', xp: 60, once: true, power: 65,
        baseCost: { piston: 2, caster: 3, scrap: 5 },
        desc: 'A piston drives each swing deeper. Reinforced slabs still need a charge.' },
      { key: 'lantern', folder: 'Upgrades', name: 'Conduit Lantern', xp: 35, once: true,
        baseCost: { copper: 8, ballast: 2 },
        desc: 'Light the path ahead. Press F to toggle your shoulder lamp.',
        apply: player => { this.lanternUnlocked = true; player.enableLantern(); } },
      { key: 'thruster_boots', folder: 'Upgrades', name: 'Pneumatic Thruster Boots', xp: 50, once: true,
        baseCost: { scrap: 6, copper: 4, plastic: 4 },
        desc: 'Press Space again in midair to jump a second time.',
        apply: player => { player.hasDoubleJump = true; } },
      { key: 'filter', folder: 'Upgrades', name: 'Fiber Condensate Filter', xp: 40,
        baseCost: { fiber: 14, drywall: 6 },
        desc: 'Breathe easier on long runs through stale air.',
        apply: player => { player.speedMultiplier += 0.12; } },

      { key: 'almond_water', folder: 'Supplies', name: 'Almond Water', count: 2, xp: 15,
        baseCost: { fiber: 4, plastic: 2 },
        desc: 'Restores up to 35 health.' },
      { key: 'ration', folder: 'Supplies', name: 'Condensate Ration', count: 2, xp: 15,
        baseCost: { fiber: 6, drywall: 4 },
        desc: 'Restores up to 20 health and adds 5% of base movement speed.' },
      { key: 'breaching_charge', folder: 'Supplies', name: 'Breaching Charge', count: 3, xp: 30,
        baseCost: { copper: 4, ballast: 2, scrap: 3 },
        desc: 'Opens reinforced surfaces. Select its hotbar slot, left-click to throw one and move clear.' },

      { key: 'beacon', folder: 'Placeables', name: 'Trail Beacon', count: 5, stock: 'beacons', xp: 20,
        baseCost: { copper: 4, ballast: 1 }, desc: 'Press G to place a blue light. Mark a turn so you can find the way back.' },
      { key: 'scaffolding', folder: 'Placeables', name: 'Scaffolding', count: 4, stock: 'scaffolding', xp: 25,
        baseCost: { wood: 8, scrap: 2 }, desc: 'Press L to place a ladder. Walk forward against it to climb.' },
      { key: 'jumppad', folder: 'Placeables', name: 'Jump Pad', count: 2, stock: 'jumppads', xp: 30,
        baseCost: { scrap: 4, wood: 6, copper: 2 }, desc: 'Press V to place a pad. Step on it to launch upward.' },
      { key: 'barricade', folder: 'Placeables', name: 'Drywall Barricade', count: 3, stock: 'barricades', xp: 20,
        baseCost: { drywall: 18, wood: 6 }, desc: 'Right-click or press B to block a doorway. Enemies can break through.' },
      { key: 'rover', folder: 'Placeables', name: 'Salvage Rover', xp: 50,
        baseCost: { copper: 6, ballast: 2, scrap: 4, plastic: 4 },
        desc: 'Mines nearby rooms and returns with salvage. Press R or 7 to build another in the field.',
        apply: player => player.spawnRover() }
    ];

    this.initUI();
  }

  addResource(type, amount) {
    if (this.inventory[type] === undefined) {
      this.inventory[type] = 0;
    }
    this.inventory[type] += amount;
    this.updateInventoryUI();
    this.updateCraftingUI();
  }

  hasResources(costMap) {
    for (const [res, required] of Object.entries(costMap)) {
      const discountedReq = Math.ceil(required * this.costDiscount);
      if ((this.inventory[res] || 0) < discountedReq) {
        return false;
      }
    }
    return true;
  }

  consumeResources(costMap) {
    for (const [res, required] of Object.entries(costMap)) {
      const discountedReq = Math.ceil(required * this.costDiscount);
      this.inventory[res] = Math.max(0, (this.inventory[res] || 0) - discountedReq);
    }
    this.updateInventoryUI();
    this.updateCraftingUI();
  }

  // Both menus resolve the current item and cost again at purchase time.
  recipe(key) {
    const bag = this.inventoryManager;
    if (key.startsWith('level_')) {
      const item = bag?.findItem(key.slice(6));
      if (!item || ITEM_DEFS[item.id]?.kind !== 'weapon') return;
      return {
        key, folder: 'Upgrades', name: ITEM_DEFS[item.id].name,
        result: 'Level ' + item.level + ' → ' + (item.level + 1),
        desc: upgradePreview(item, bag.playerRef), baseCost: getUpgradeCost(item),
        apply: () => { item.level++; bag.render(); }
      };
    }
    const r = this.recipes.find(r => r.key === key);
    if (!r || this.installed.has(key)) return;
    if (r.folder === 'Weapons' && bag?.findItem(key)) return;
    if (r.folder === 'Weapons' || r.folder === 'Supplies') {
      const slot = bag?.destination(key);
      const result = r.count ? 'Add ' + r.count : 'New weapon';
      return {...r, result, slot, blocked: !slot};
    }
    if (r.stock) return {...r, result: 'Make ' + r.count + ' · ' + this.inventory[r.stock] + ' stored'};
    const player = bag?.playerRef;
    if (r.power) {
      const power = player?.harvestPower ?? 26;
      const bar = bag?.findItem('prybar') ?? {id:'prybar', level:1};
      const damage = harvestPower => Math.round(getWeaponStats(bar, {
        harvestPower, weaponDamageBonus: player?.weaponDamageBonus
      }).damage);
      return {...r, result: 'Prybar mod',
        desc: statChange('Mining power', Math.round(power), Math.round(power + r.power)) +
          statChange('Damage per hit', damage(power), damage(power + r.power)) + r.desc,
        apply: target => { target.harvestPower += r.power; }};
    }
    if (key === 'filter') {
      const speed = Math.round((player?.speedMultiplier ?? 1) * 100);
      return {...r, result: '+12% base speed',
        desc: statChange('Move speed', speed + '%', (speed + 12) + '%') + r.desc};
    }
    return {...r, result: key === 'rover' ? 'Deploy' : 'Equipment'};
  }

  craft(key, player, progression) {
    const r = this.recipe(key);
    if (!r || r.blocked || !this.hasResources(r.baseCost)) {
      this.onNotification(!r ? 'Already equipped or unavailable.' : r.blocked ?
        'Make room in your loadout first.' : 'Missing materials for ' + r.name, 'red');
      return false;
    }
    if (r.slot && !this.inventoryManager.addItem(r.key, r.count || 1)) return false;
    if (r.stock) this.inventory[r.stock] += r.count;
    if (r.once) this.installed.add(key);
    r.apply?.(player);
    this.consumeResources(r.baseCost);
    const outcome = r.once ? 'Installed' : r.stock ? 'Made ' + r.count + ' · ' + this.inventory[r.stock] + ' stored' : r.result;
    const result = r.name + ' · ' + outcome + (r.slot ? ' → ' + r.slot : '');
    this.onNotification(result, 'green');
    if (this._buildFeedbackEl) this._buildFeedbackEl.innerText = result;
    player?.feedback?.count('Fabricated');
    if (r.xp) progression.addXp(r.xp);
    return true;
  }

  initUI() {
    this._invEls = {
      drywall: document.getElementById('res-drywall'),
      wood: document.getElementById('res-wood'),
      copper: document.getElementById('res-copper'),
      ballast: document.getElementById('res-ballast'),
      fiber: document.getElementById('res-fiber'),
      plastic: document.getElementById('res-plastic'),
      scaffolding: document.getElementById('res-scaffolding'),
      core: document.getElementById('res-core')
    };

    this._buildModalEl = document.getElementById('build-menu-modal');
    this._buildFoldersEl = document.getElementById('build-folders-el');
    this._buildGridEl = document.getElementById('build-grid-el');
    this._buildInspectorEl = document.getElementById('build-inspector-el');
    this._buildFeedbackEl = document.getElementById('build-feedback-el');

    this.updateInventoryUI();
    this.updateCraftingUI();
  }

  getFolderRecipes(folderName) {
    const target = folderName || this.folders[this.activeFolderIndex];
    const keys = this.recipes.filter(r => r.folder === target).map(r => r.key);
    if (target === 'Upgrades') {
      const bag = this.inventoryManager;
      if (bag) for (const item of [...bag.hotbar, ...bag.backpack]) {
        if (item && ITEM_DEFS[item.id]?.kind === 'weapon') keys.unshift('level_' + item.id);
      }
    }
    return keys.map(key => this.recipe(key)).filter(Boolean);
  }

  updateInventoryUI() {
    this.onResources?.();
    if (!this._invEls) return;
    for (const [key, el] of Object.entries(this._invEls)) {
      if (el) el.innerText = this.inventory[key] || 0;
    }
  }

  updateCraftingUI() {
    if (this.isBuildMenuOpen) {
      this.renderBuildMenu();
    }
  }

  openBuildMenu() {
    this.isBuildMenuOpen = true;
    if (this._buildModalEl) {
      this._buildModalEl.classList.add('visible');
    }
    if (this._buildFeedbackEl) {
      this._buildFeedbackEl.innerText = 'Choose a recipe to see what you get. A/D changes category. W/S selects a recipe.';
      this._buildFeedbackEl.style.color = 'var(--term-cyan)';
    }
    if (!this.getFolderRecipes().length) {
      this.activeFolderIndex = this.folders.indexOf('Upgrades');
      this.selectedIndex = 0;
    }
    this.renderBuildMenu();
  }

  closeBuildMenu() {
    this.isBuildMenuOpen = false;
    if (this._buildModalEl) {
      this._buildModalEl.classList.remove('visible');
    }
  }

  moveSelection(dx, dy) {
    if (dx !== 0) {
      this.activeFolderIndex = (this.activeFolderIndex + dx + this.folders.length) % this.folders.length;
      this.selectedIndex = 0;
    }

    const list = this.getFolderRecipes();
    if (dy !== 0 && list.length > 0) {
      this.selectedIndex = (this.selectedIndex + dy + list.length) % list.length;
    }

    this.renderBuildMenu();
    this._buildGridEl?.children[this.selectedIndex]?.scrollIntoView({block: 'nearest'});
  }

  craftSelected(player, progression) {
    const list = this.getFolderRecipes();
    const recipe = list[this.selectedIndex];
    if (!recipe) return false;
    return this.craft(recipe.key, player, progression);
  }

  renderBuildMenu() {
    if (this._buildFoldersEl) {
      this._buildFoldersEl.innerHTML = '';
      this.folders.forEach((folder, fIdx) => {
        const tab = document.createElement('button');
        tab.className = `build-folder-tab ${fIdx === this.activeFolderIndex ? 'active' : ''}`;
        tab.innerText = `${folder} (${this.getFolderRecipes(folder).length})`;
        tab.onclick = () => {
          this.activeFolderIndex = fIdx;
          this.selectedIndex = 0;
          this.renderBuildMenu();
        };
        this._buildFoldersEl.appendChild(tab);
      });
    }

    const list = this.getFolderRecipes();
    if (this.selectedIndex >= list.length) this.selectedIndex = Math.max(0, list.length - 1);

    if (this._buildGridEl) {
      const scroll = this._buildGridEl.scrollTop;
      this._buildGridEl.innerHTML = '';
      this._buildGridEl.style.gridTemplateColumns = '1fr';
      list.forEach((r, idx) => {
        const canCraft = !r.blocked && this.hasResources(r.baseCost);
        const card = document.createElement('div');
        card.className = `build-card ${idx === this.selectedIndex ? 'selected' : ''} ${canCraft ? 'craftable' : 'locked'}`;
        card.style.minHeight = '54px';
        card.style.flexDirection = 'row';
        card.style.alignItems = 'center';
        const costSummary = Object.entries(r.baseCost)
          .map(([res, req]) => `${Math.ceil(req * this.costDiscount)} ${res.toUpperCase()}`)
          .join(' · ');
        card.innerHTML = `
          <div>
            <div class="build-card-name">${r.name}</div>
            <div class="build-card-cat" style="margin-top:2px;">${costSummary}</div>
          </div>
          <div class="build-card-key">${r.result}</div>
        `;
        card.onclick = () => {
          this.selectedIndex = idx;
          this.renderBuildMenu();
        };
        this._buildGridEl.appendChild(card);
      });
      this._buildGridEl.scrollTop = scroll;
    }

    if (this._buildInspectorEl) {
      this._buildInspectorEl.scrollTop = 0;
      const recipe = list[this.selectedIndex];
      if (!recipe) {
        this._buildInspectorEl.innerText = 'You own both weapons. Choose Upgrades to improve them.';
        return;
      }
      const canCraft = !recipe.blocked && this.hasResources(recipe.baseCost);
      const destination = recipe.slot === 'backpack' ? 'Goes to your backpack. Press E to move it to a numbered slot.' :
        recipe.slot ? 'Goes to your ' + recipe.slot + '.' :
        '';
      const costRows = Object.entries(recipe.baseCost).map(([res, req]) => {
        const needed = Math.ceil(req * this.costDiscount);
        const owned = this.inventory[res] || 0;
        const ok = owned >= needed;
        return `<div class="insp-cost-row ${ok ? 'ok' : 'short'}">
          <span>${res.toUpperCase()}</span>
          <span>${owned} / ${needed}</span>
        </div>`;
      }).join('');

      this._buildInspectorEl.innerHTML = `
        <div class="insp-cat">${recipe.result}</div>
        <div class="insp-title">${recipe.name}</div>
        <div class="insp-desc">${recipe.desc} ${destination}</div>
        <div class="insp-costs-header">MATERIALS · HAVE / NEED</div>
        <div class="insp-costs-list">${costRows}</div>
        <button class="insp-action ${canCraft ? 'ready' : 'blocked'}" ${canCraft ? '' : 'disabled'}>
          ${canCraft ? (recipe.once ? 'Install' : recipe.folder === 'Upgrades' ? 'Upgrade' : recipe.key === 'rover' ? 'Deploy' : 'Craft') + ' [Enter]' :
            recipe.blocked ? 'Inventory full' : 'Missing materials'}
        </button>
      `;
      this._buildInspectorEl.querySelector('button').onclick = () => this.onCraftRequest?.(recipe.key);
    }
  }
}
