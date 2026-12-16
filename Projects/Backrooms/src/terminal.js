const el = id => document.getElementById(id);
const fieldNotes = {
  stalk: 'It slows down when it sees you at a distance, then speeds up as it closes in. Keep a clear path to either side.',
  phase: 'It can follow you through walls. Watch for it to emerge before it strikes, then step sideways.',
  flank: 'It tries to approach from the side. Keep it in sight and leave room to turn.',
  pursue: 'It heads straight for you when it can. Put a corner between you and it to buy time.'
};
const records = {Dismantled: 'Objects mined', Salvage: 'Items collected', Fabricated: 'Crafts & upgrades',
  Criticals: 'Critical hits', Banished: 'Enemies defeated'};
const pages = ['Craft', 'Character', 'Bestiary', 'Settings', 'Help'];
const options = {
  scale: ['HUD scale', 75, 130, 5, 100],
  size: ['Reticle size', 60, 200, 10, 100],
  dot: ['Dot reticle', false],
  numbers: ['Damage numbers', true],
  bars: ['Enemy health', true],
  motion: ['Reduced motion', false],
  fov: ['Field of view', 60, 100, 1, 75],
  volume: ['Master volume', 0, 100, 5, 80],
  quality: ['Graphics', ['Low', 'Balanced', 'High']]
};

function read(key) {
  try { return JSON.parse(localStorage.getItem('backrooms.' + key)) || {}; }
  catch { return {}; }
}
function save(key, value) {
  try { localStorage.setItem('backrooms.' + key, JSON.stringify(value)); }
  catch { /* Private sessions retain in-memory values. */ }
}

export function bearing(forward, origin, source) {
  const x = source.x - origin.x, z = source.z - origin.z;
  return Math.atan2(forward.x * z - forward.z * x, forward.x * x + forward.z * z);
}

export class FieldTerminal {
  constructor(game) {
    this.game = game;
    this.perks = [];
    this.run = {Dismantled: 0, Salvage: 0, Fabricated: 0, Criticals: 0, Banished: 0};
    this.total = read('totals');
    this.seen = new Map();
    this.stop = 0;
    this.direction = game.camera.position.clone();
    const prefs = read('options');
    this.settings = {};
    for (const [key, [, min, max, , initial]] of Object.entries(options)) {
      const value = prefs[key];
      if (Array.isArray(min)) this.settings[key] = min.includes(value) ? value : 'Balanced';
      else if (max) this.settings[key] = Number.isFinite(value) ? Math.max(min, Math.min(value, max)) : initial;
      else this.settings[key] = typeof value === 'boolean' ? value :
        (key === 'motion' ? matchMedia('(prefers-reduced-motion: reduce)').matches : min);
    }
    this.apply();
    pages.forEach((label, i) => {
      const button = document.createElement('button');
      button.textContent = (i + 1) + ' / ' + label;
      button.onclick = () => this.page(i);
      el('terminal-tabs').append(button);
    });
    el('pin').onclick = () => {
      const c = game.crafting;
      const recipe = c.getFolderRecipes()[c.selectedIndex];
      this.pin = recipe?.key === this.pin?.key ? null : recipe;
      this.resources();
    };
    game.crafting.onResources = () => this.resources();
    window.addEventListener('pagehide', () => save('totals', this.total));
  }

  apply() {
    const s = this.settings, g = this.game;
    const style = document.documentElement.style;
    style.setProperty('--hud', s.scale / 100);
    style.setProperty('--reticle', s.size / 100);
    document.body.classList.toggle('reduced', s.motion);
    document.body.classList.toggle('dot', s.dot);
    if (s.motion || g.player.reducedMotion !== s.motion) this.stop = g.cameraTrauma = 0;
    g.player.reducedMotion = s.motion;
    g.audio.volume = s.volume / 100;
    if (g.audio.master) g.audio.master.gain.value = g.audio.volume;
    if (g.camera.fov !== s.fov) {
      g.camera.fov = s.fov;
      g.camera.updateProjectionMatrix();
      g.renderDirty = true;
    }
    if (this.quality !== s.quality) {
      this.quality = s.quality;
      const ratio = Math.min(window.devicePixelRatio, {Low: 1, Balanced: 1.5, High: 2}[s.quality]);
      g.renderer.setPixelRatio(ratio);
      g.composer.setPixelRatio(ratio);
      g.bloomEnabled = s.quality !== 'Low';
      g.renderDirty = true;
    }
  }

  step(dt) {
    const pause = Math.min(dt, this.stop);
    this.stop -= pause;
    return dt - pause;
  }

  count(key, n = 1) {
    this.run[key] += n;
    this.total[key] = (this.total[key] || 0) + n;
    if (!this.saveTimer) this.saveTimer = setTimeout(() => {
      save('totals', this.total);
      this.saveTimer = null;
    }, 750);
  }

  observe(ent) {
    if (!this.seen.has(ent.id)) this.seen.set(ent.id, {
      name: ent.name, style: ent.style, kills: 0
    });
    return this.seen.get(ent.id);
  }

  aim(ent, action, pickup, melee, mining) {
    if (ent) this.observe(ent);
    const kind = ent ? 'combat' : pickup ? 'pickup' : action === 'MINE' ? 'mine' : action ? 'use' : '';
    const text = ent ? (melee ? 'STRIKE' : 'FIRE') : pickup ? 'AUTO / ' + pickup.type :
      action === 'MINE' ? 'LMB / MINE' : action;
    if (this.lastPrompt !== text) {
      el('prompt').textContent = text;
      this.lastPrompt = text;
    }
    const state = mining && kind === 'mine' ? 'harvest' : kind;
    if (state !== this.state) {
      document.body.dataset.aim = state;
      this.state = state;
    }
  }

  impact(ent, amount, critical) {
    const killed = ent.hp <= 0;
    const record = this.observe(ent);
    if (critical) this.count('Criticals');
    if (killed) {
      record.kills++;
      this.count('Banished');
    }
    const now = performance.now();
    if (!this.settings.motion && now >= (this.nextStop || 0)) {
      this.stop = killed ? 0.045 : critical ? 0.032 : 0.018;
      this.nextStop = now + 160;
    }
    const rank = killed ? 3 : critical ? 2 : 1;
    if (rank < this.rank) return;
    this.rank = rank;
    const tag = el('confirmation');
    tag.hidden = false;
    tag.dataset.rank = rank;
    tag.textContent = (killed ? 'ELIMINATED' : critical ? 'CRITICAL' : 'HIT') +
      (this.settings.numbers ? ' / ' + Math.round(amount) : '');
    clearTimeout(this.hitTimer);
    this.hitTimer = setTimeout(() => { tag.hidden = true; this.rank = 0; }, killed ? 420 : 230);
  }

  hurt(source) {
    if (!source) return;
    const cam = this.game.camera;
    const angle = bearing(cam.getWorldDirection(this.direction), cam.position, source);
    const mark = el('bearing');
    mark.style.transform = 'rotate(' + angle + 'rad)';
    mark.hidden = false;
    clearTimeout(this.hurtTimer);
    this.hurtTimer = setTimeout(() => mark.hidden = true, 700);
  }

  transition() {
    if (!this.settings.motion) el('static').animate([
      {opacity: 0.65}, {opacity: 0.18, backgroundPosition: '11px 17px'},
      {opacity: 0.48, backgroundPosition: '3px -9px'}, {opacity: 0}
    ], 125);
  }

  resources() {
    const c = this.game.crafting;
    el('materials').textContent = Object.entries(c.inventory).filter(([, n]) => n)
      .map(([key, n]) => key + ' ' + n).join(' / ') || 'No salvage';
    if (this.pin) this.pin = c.recipe(this.pin.key);
    const pin = this.pin;
    const text = pin ? pin.name + ' · ' + pin.result + ' / ' + Object.entries(pin.baseCost)
      .map(([key, n]) => key + ' ' + c.inventory[key] + '/' + Math.ceil(n * c.costDiscount)).join(' · ') : '';
    el('pin-hud').textContent = text;
    el('pin').textContent = pin ? 'Tracking ' + pin.name + ' [P]' : 'Track materials [P]';
  }

  key(e) {
    if (e.code === 'Tab') return false;
    const index = Number(e.code.match(/^Digit([1-5])$/)?.[1]) - 1;
    if (index >= 0) this.page(index);
    else if (!this.index) {
      if (e.code !== 'KeyP') return false;
      if (!e.repeat) el('pin').click();
    } else if (['ArrowDown', 'ArrowUp'].includes(e.code)) {
      const controls = [...el('terminal-page').querySelectorAll('button,input,select')];
      if (!controls.length) return true;
      const i = controls.indexOf(document.activeElement);
      controls[(i + controls.length + (e.code === 'ArrowUp' ? -1 : 1)) % controls.length].focus();
    } else return true;
    e.preventDefault();
    return true;
  }

  page(i) {
    this.index = i;
    const panel = el('terminal-page');
    panel.parentElement.classList.toggle('reading', !!i);
    panel.parentElement.scrollTop = 0;
    panel.hidden = !i;
    panel.replaceChildren();
    panel.scrollTop = 0;
    [...el('terminal-tabs').children].forEach((button, j) => button.setAttribute('aria-pressed', i === j));
    const line = (text, type = 'p') => {
      const node = document.createElement(type);
      node.textContent = text;
      panel.append(node);
      return node;
    };
    if (!i) {
      el('terminal-tabs').children[0].focus({preventScroll: true});
      return;
    }
    line(pages[i] + '   //   [TAB] CLOSE', 'h2');
    if (i === 1) {
      const p = this.game.progression;
      line('Level ' + p.level + '   /   ' + p.xp + ' of ' + p.xpNext + ' XP   /   ' +
        this.game.radar.discovered.size + ' sectors charted');
      line('Record                  Run   All runs', 'pre');
      for (const [key, n] of Object.entries(this.run)) {
        line(records[key].padEnd(20) + String(n).padStart(7) + String(this.total[key] || 0).padStart(11), 'pre');
      }
      line('Your perks · Hover or use ↑ ↓ for details', 'h3');
      if (!this.perks.length) line('Mine objects and defeat enemies to earn XP. Each level lets you choose a perk for this run.');
      const tip = document.createElement('p');
      tip.setAttribute('role', 'tooltip');
      tip.id = 'perk-tip';
      for (const perk of this.perks) {
        const button = line(perk.name, 'button');
        button.setAttribute('aria-describedby', tip.id);
        button.onfocus = button.onmouseenter = () => tip.textContent = perk.desc;
      }
      panel.append(tip);
      const director = this.game.entityManager?.director;
      if (director) {
        line('Field notes · ' + director.visited.size + ' rooms surveyed', 'h3');
        line('Explore five new rooms on foot for a survey reward. Revisited rooms do not count.');
        for (const note of director.logs) line(note);
      }
    } else if (i === 2) {
      if (!this.seen.size) line('Aim at an enemy within reach or hit it to record it here. Each entry explains how it moves and how to escape.');
      for (const entry of this.seen.values()) {
        line(entry.name, 'h3');
        line(fieldNotes[entry.style] || fieldNotes.pursue);
        line('Defeated this run · ' + entry.kills);
      }
    } else if (i === 3) {
      line('↑ ↓ select   /   ← → adjust   /   Space toggle');
      for (const [key, [title, min, max, step]] of Object.entries(options)) {
        const label = line(title, 'label');
        const input = document.createElement(Array.isArray(min) ? 'select' : 'input');
        if (Array.isArray(min)) {
          min.forEach(v => input.add(new Option(v, v)));
          input.value = this.settings[key];
        } else if (max) {
          Object.assign(input, {type: 'range', min, max, step, value: this.settings[key]});
        } else {
          input.type = 'checkbox';
          input.checked = this.settings[key];
        }
        const output = document.createElement('output');
        label.append(input, output);
        if (max) output.value = input.value;
        input.oninput = () => {
          this.settings[key] = max ? Number(input.value) : Array.isArray(min) ? input.value : input.checked;
          if (max) output.value = input.value;
          this.apply();
          save('options', this.settings);
        };
      }
      panel.querySelector('select').onkeydown = e => {
        if (!['ArrowLeft', 'ArrowRight'].includes(e.code)) return;
        e.preventDefault();
        const s = e.target;
        s.selectedIndex = Math.max(0, Math.min(2, s.selectedIndex + (e.code === 'ArrowLeft' ? -1 : 1)));
        s.oninput();
      };
    } else {
      line('Start with a wall', 'h3');
      line('Move with W A S D and look around with the mouse. Aim your prybar at a wall and hold left click until it breaks. Walk near the pieces to collect them automatically.');
      line('Try your first upgrade', 'h3');
      line('Break four yellow wall panels for drywall and wood. Under Craft → Upgrades, select Reinforced Prybar Edge. Press P to track materials or Enter to install it. Prybar mods improve mining and melee damage. Weapon levels improve combat.');
      line('Need copper or ballasts? Break a ceiling light. Look for scrap in furniture and equipment, and fiber in the carpet.');
      line('Survive a chase', 'h3');
      line('Hold Shift to sprint. If an enemy crouches and glows amber, move sideways. Turn and hit it as it recovers for extra damage. The red arc shows where you were hit from.');
      line('You start with a prybar in slot 1, three charges in slot 2 and two drinks in slot 3. Press 3 to drink one and recover up to 35 health. Press E to check your current slots or drag gear to a different number.');
      line('Find another floor', 'h3');
      line('Each staircase connects two floors. Search beyond the landing for the next flight, or throw a charge at a reinforced floor with left click and back away. Check the drop first. Space jumps. Craft scaffolding and press L to place a ladder for the climb back.');
      line('Read the radar', 'h3');
      line('Forward is up. Green marks mapped walls, red dots mark enemies, purple dots mark bosses and blue squares mark rovers. Arrows point to other floors.');
      line('Gear you can unlock', 'h3');
      line('Craft a lantern to light dark rooms with F. Place a trail beacon with G to mark your route, a barricade with right click to slow a chase or a jump pad with V to reach a ledge. R spends materials to send out a mining rover. If a perk unlocks phasing, press Q to slip forward through a wall.');
    }
    panel.querySelector('input,button')?.focus({preventScroll: true});
  }
}
