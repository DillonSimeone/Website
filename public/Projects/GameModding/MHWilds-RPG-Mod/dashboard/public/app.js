let latestData = null;
let initializedDom = false;

const STAT_META = {
  STR:  { label: 'Strength',     desc: 'Boosts True Raw, Partbreak, KO Stun, Grab Escape, Guard Power, Tremor Resist & Egg Carry.' },
  DEX:  { label: 'Dexterity',    desc: 'Boosts Affinity, Crit Damage, Attack/Reload/Charge/Morph Speed, Razor Sharp & Whetstone.' },
  INT:  { label: 'Intelligence', desc: 'Boosts Element/Status, Item/Gauge/Mantle Duration, Mantle CD, Wide-Range & Palico Power.' },
  VIT:  { label: 'Vitality',     desc: 'Boosts Max HP, Defense, Guard Chip, Heal/Regen, Roar/Stun/Flinch/Wind/Status Resist.' },
  AGI:  { label: 'Agility',      desc: 'Boosts Move/Sheathe/Rope/Sneak Speed, Potion Drink Speed & Stamina efficiency.' },
  LUCK: { label: 'Luck',         desc: 'Boosts Bonus Loot, Free Meal, Spare Shot & Palico Power.' },
};

const DERIVED_KEYS = [
  ['true_raw_pct',         'True Raw Bonus',    (v) => `+${v ?? 0}%`],
  ['partbreak_pct',        'Partbreak / Wound', (v) => `+${v ?? 0}%`],
  ['ko_stun_pct',          'KO / Stun Power',   (v) => `+${v ?? 0}%`],
  ['grab_escape_pct',      'Grab Escape Speed', (v) => `+${v ?? 0}%`],
  ['guard_power_add',      'Guard Power',       (v) => `+${v ?? 0}`],
  ['tremor_resist_lv',     'Tremor Resistance', (v) => `Lv. ${v ?? 0} / 3`],
  ['egg_carry_pct',        'Egg Carry Speed',   (v) => `+${v ?? 0}%`],
  ['affinity_pct',         'Affinity',          (v) => `+${v ?? 0}%`],
  ['crit_damage_pct',      'Crit Damage',       (v) => `+${v ?? 0}%`],
  ['attack_speed_pct',     'Attack Speed',      (v) => `+${v ?? 0}%`],
  ['reload_speed_pct',     'Bowgun Reload',     (v) => `+${v ?? 0}%`],
  ['charge_speed_pct',     'Charge Speed',      (v) => `+${v ?? 0}%`],
  ['morph_speed_pct',      'SA / CB Morph',     (v) => `+${v ?? 0}%`],
  ['razor_sharp_pct',      'Razor Sharp Save',  (v) => `${v ?? 0}%`],
  ['sharpen_skip',         'Whetstone Speed',   (v) => `-${v ?? 0} strokes`],
  ['element_pct',          'Element / Status',  (v) => `+${v ?? 0}%`],
  ['item_duration_pct',    'Item Buff Duration',(v) => `+${v ?? 0}%`],
  ['gauge_duration_pct',   'Power Prolonger',   (v) => `+${v ?? 0}%`],
  ['mantle_duration_pct',  'Mantle Duration',   (v) => `+${v ?? 0}%`],
  ['mantle_cd_save_pct',   'Mantle CD Saved',   (v) => `${v ?? 0}%`],
  ['wide_range_pct',       'Wide-Range Share',  (v) => `${v ?? 0}%`],
  ['palico_power_pct',     'Palico Atk / Def',  (v) => `+${v ?? 0}%`],
  ['max_hp_bonus',         'Max HP Bonus',      (v) => `+${v ?? 0}`],
  ['defense_bonus_pct',    'Defense Bonus',     (v) => `+${v ?? 0}%`],
  ['guard_chip_save_pct',  'Guard Chip Saved',  (v) => `${v ?? 0}%`],
  ['heal_speed_pct',       'Heal / Red HP Spd', (v) => `+${v ?? 0}%`],
  ['passive_regen',        'Passive HP Regen',  (v) => `+${v ?? 0} / tick`],
  ['roar_resist_lv',       'Roar Resistance',   (v) => `Lv. ${v ?? 0} / 3`],
  ['stun_resist_lv',       'Stun Resistance',   (v) => `Lv. ${v ?? 0} / 3`],
  ['flinch_free_lv',       'Flinch Free',       (v) => `Lv. ${v ?? 0} / 3`],
  ['wind_resist_lv',       'Windproof',         (v) => `Lv. ${v ?? 0} / 3`],
  ['status_immune_lv',     'Status Immunity',   (v) => `Tier ${v ?? 0} / 3`],
  ['move_speed_pct',       'Move Speed',        (v) => `+${v ?? 0}%`],
  ['sheathe_speed_pct',    'Sheathe Speed',     (v) => `+${v ?? 0}%`],
  ['traversal_speed_pct',  'Rope / Climb Speed',(v) => `+${v ?? 0}%`],
  ['sneak_speed_pct',      'Sneak Speed',       (v) => `+${v ?? 0}%`],
  ['fast_eating_lv',       'Potion / Eat Speed',(v) => `Lv. ${v ?? 0} / 3`],
  ['stamina_save_pct',     'Stamina Saved',     (v) => `${v ?? 0}%`],
  ['bonus_loot_pct',       'Bonus Loot Chance', (v) => `+${v ?? 0}%`],
  ['free_meal_pct',        'Free Meal Chance',  (v) => `${v ?? 0}%`],
  ['spare_shot_pct',       'Spare Shot Chance', (v) => `${v ?? 0}%`],
];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const tooltipEl = document.getElementById('tooltip');

function showTooltip(e, html) {
  tooltipEl.innerHTML = html;
  tooltipEl.hidden = false;
  moveTooltip(e);
}

function moveTooltip(e) {
  const pad = 14;
  const rect = tooltipEl.getBoundingClientRect();
  let x = e.clientX + pad;
  let y = e.clientY + pad;
  if (x + rect.width > window.innerWidth - 8) x = e.clientX - rect.width - pad;
  if (y + rect.height > window.innerHeight - 8) y = e.clientY - rect.height - pad;
  tooltipEl.style.left = `${Math.max(8, x)}px`;
  tooltipEl.style.top = `${Math.max(8, y)}px`;
}

function hideTooltip() {
  tooltipEl.hidden = true;
}

function attachTooltip(el, buildHtml) {
  el.addEventListener('mouseenter', (e) => showTooltip(e, buildHtml()));
  el.addEventListener('mousemove', moveTooltip);
  el.addEventListener('mouseleave', hideTooltip);
}

function initDomOnce(data) {
  if (initializedDom) return;
  initializedDom = true;
  const { profile, definitions } = data;

  // Core Stats
  const statsGrid = document.getElementById('stats-grid');
  statsGrid.innerHTML = '';
  for (const stat of Object.keys(profile.stats)) {
    const card = document.createElement('div');
    card.className = 'stat-card';
    card.innerHTML = `<div class="stat-name">${stat}</div><div class="stat-val mono" id="stat-val-${stat}">0</div>`;
    attachTooltip(card, () => {
      const p = latestData.profile;
      const val = p.stats[stat];
      const meta = STAT_META[stat] || { label: stat, desc: '' };
      return `
        <div class="tt-title">${meta.label} (${val})</div>
        <div class="tt-sub">${meta.desc}</div>
        ${stat === 'STR' ? `<div class="tt-line"><span>True Raw</span><span class="tt-pos">+${p.derived.true_raw_pct ?? 0}%</span></div>
                            <div class="tt-line"><span>Partbreak / KO</span><span class="tt-pos">+${p.derived.partbreak_pct ?? 0}% / +${p.derived.ko_stun_pct ?? 0}%</span></div>
                            <div class="tt-line"><span>Grab Escape / Egg Carry</span><span class="tt-pos">+${p.derived.grab_escape_pct ?? 0}% / +${p.derived.egg_carry_pct ?? 0}%</span></div>
                            <div class="tt-line"><span>Guard Power / Tremor</span><span class="tt-pos">+${p.derived.guard_power_add ?? 0} / Lv.${p.derived.tremor_resist_lv ?? 0}</span></div>` : ''}
        ${stat === 'DEX' ? `<div class="tt-line"><span>Affinity / Crit Dmg</span><span class="tt-pos">+${p.derived.affinity_pct ?? 0}% / +${p.derived.crit_damage_pct ?? 0}%</span></div>
                            <div class="tt-line"><span>Attack / Reload / Charge</span><span class="tt-pos">+${p.derived.attack_speed_pct ?? 0}% / +${p.derived.reload_speed_pct ?? 0}% / +${p.derived.charge_speed_pct ?? 0}%</span></div>
                            <div class="tt-line"><span>Morph Speed / Razor Sharp</span><span class="tt-pos">+${p.derived.morph_speed_pct ?? 0}% / ${p.derived.razor_sharp_pct ?? 0}%</span></div>
                            <div class="tt-line"><span>Whetstone Speed</span><span class="tt-pos">-${p.derived.sharpen_skip ?? 0} strokes</span></div>` : ''}
        ${stat === 'INT' ? `<div class="tt-line"><span>Element / Status</span><span class="tt-pos">+${p.derived.element_pct ?? 0}%</span></div>
                            <div class="tt-line"><span>Item / Gauge Duration</span><span class="tt-pos">+${p.derived.item_duration_pct ?? 0}% / +${p.derived.gauge_duration_pct ?? 0}%</span></div>
                            <div class="tt-line"><span>Mantle Dur / CD Saved</span><span class="tt-pos">+${p.derived.mantle_duration_pct ?? 0}% / ${p.derived.mantle_cd_save_pct ?? 0}%</span></div>
                            <div class="tt-line"><span>Wide-Range / Palico</span><span class="tt-pos">${p.derived.wide_range_pct ?? 0}% / +${p.derived.palico_power_pct ?? 0}%</span></div>` : ''}
        ${stat === 'VIT' ? `<div class="tt-line"><span>Max HP / Defense</span><span class="tt-pos">+${p.derived.max_hp_bonus ?? 0} / +${p.derived.defense_bonus_pct ?? 0}%</span></div>
                            <div class="tt-line"><span>Heal Spd / Regen</span><span class="tt-pos">+${p.derived.heal_speed_pct ?? 0}% / +${p.derived.passive_regen ?? 0}</span></div>
                            <div class="tt-line"><span>Guard Chip Saved</span><span class="tt-pos">${p.derived.guard_chip_save_pct ?? 0}%</span></div>
                            <div class="tt-line"><span>Roar / Stun / Flinch / Wind</span><span class="tt-pos">Lv.${p.derived.roar_resist_lv ?? 0}/${p.derived.stun_resist_lv ?? 0}/${p.derived.flinch_free_lv ?? 0}/${p.derived.wind_resist_lv ?? 0}</span></div>
                            <div class="tt-line"><span>Status Immunity</span><span class="tt-pos">Tier ${p.derived.status_immune_lv ?? 0} / 3</span></div>` : ''}
        ${stat === 'AGI' ? `<div class="tt-line"><span>Move / Sheathe</span><span class="tt-pos">+${p.derived.move_speed_pct ?? 0}% / +${p.derived.sheathe_speed_pct ?? 0}%</span></div>
                            <div class="tt-line"><span>Rope / Sneak Speed</span><span class="tt-pos">+${p.derived.traversal_speed_pct ?? 0}% / +${p.derived.sneak_speed_pct ?? 0}%</span></div>
                            <div class="tt-line"><span>Potion / Eat Speed</span><span class="tt-pos">Lv. ${p.derived.fast_eating_lv ?? 0} / 3</span></div>
                            <div class="tt-line"><span>Stamina Saved</span><span class="tt-pos">${p.derived.stamina_save_pct ?? 0}%</span></div>` : ''}
        ${stat === 'LUCK' ? `<div class="tt-line"><span>Bonus Loot Roll</span><span class="tt-pos">+${p.derived.bonus_loot_pct ?? 0}%</span></div>
                             <div class="tt-line"><span>Free Meal / Spare Shot</span><span class="tt-pos">${p.derived.free_meal_pct ?? 0}% / ${p.derived.spare_shot_pct ?? 0}%</span></div>
                             <div class="tt-line"><span>Palico Power</span><span class="tt-pos">+${p.derived.palico_power_pct ?? 0}%</span></div>` : ''}
      `;
    });
    statsGrid.appendChild(card);
  }

  // Live Weapon Before -> After
  const wlGrid = document.getElementById('weapon-live-grid');
  if (wlGrid) {
    wlGrid.innerHTML = [
      ['raw',  'Weapon True Raw'],
      ['aff',  'Weapon Affinity'],
      ['elem', 'Weapon Element'],
      ['hp',   'Hunter Max HP'],
    ].map(([k, label]) => `
      <div class="weapon-live-row">
        <span>${label}</span>
        <span class="mono"><span class="before" id="wl-b-${k}">--</span><span class="arrow">→</span><span class="after" id="wl-a-${k}">--</span></span>
      </div>
    `).join('');
  }

  // Derived Combat Summary
  const derivedGrid = document.getElementById('derived-grid');
  derivedGrid.innerHTML = DERIVED_KEYS
    .map(([key, label]) => `<div class="derived-row"><span>${label}</span><span class="val mono" id="derived-${key}">0</span></div>`)
    .join('');

  // Weapons
  const weaponsList = document.getElementById('weapons-list');
  weaponsList.innerHTML = '';
  for (const wDef of definitions.weapons) {
    const card = document.createElement('div');
    card.className = 'skill-card';
    card.id = `weapon-card-${wDef.id}`;
    card.innerHTML = `
      <div class="skill-top">
        <span class="skill-name">${wDef.name}</span>
        <span class="skill-lvl mono" id="w-lvl-${wDef.id}">Lv. 1</span>
      </div>
      <div class="xp-bar"><div class="xp-fill" id="w-fill-${wDef.id}" style="width:0%"></div></div>
      <div class="skill-sub mono"><span id="w-xp-${wDef.id}">0 / 75 XP</span><span id="w-kills-${wDef.id}">0 kills</span></div>
    `;
    attachTooltip(card, () => {
      const w = latestData.profile.weapons[wDef.id];
      const bonusLvls = Math.max(0, w.level - 1);
      const lines = Object.entries(wDef.grants)
        .filter(([, per]) => per > 0)
        .map(([st, per]) => `<div class="tt-line"><span>${st} (+${per}/lvl)</span><span class="tt-pos">+${(bonusLvls * per).toFixed(1)} ${st}</span></div>`)
        .join('');
      return `
        <div class="tt-title">${wDef.name} — Lv. ${w.level}</div>
        <div class="tt-sub">Total Grants (${bonusLvls} bonus levels)</div>
        ${lines}
      `;
    });
    weaponsList.appendChild(card);
  }

  // Utility Skills
  const utilList = document.getElementById('utility-list');
  utilList.innerHTML = '';
  for (const sDef of definitions.skills) {
    const card = document.createElement('div');
    card.className = 'skill-card';
    card.innerHTML = `
      <div class="skill-top">
        <span class="skill-name">${sDef.name}</span>
        <span class="skill-lvl mono" id="s-lvl-${sDef.id}">Lv. 1</span>
      </div>
      <div class="xp-bar"><div class="xp-fill" id="s-fill-${sDef.id}" style="width:0%"></div></div>
      <div class="skill-sub mono"><span id="s-xp-${sDef.id}">0 / 80 XP</span><span id="s-acts-${sDef.id}">0 acts</span></div>
    `;
    attachTooltip(card, () => {
      const s = latestData.profile.skills[sDef.id];
      const bonusLvls = Math.max(0, s.level - 1);
      const lines = Object.entries(sDef.grants)
        .map(([st, per]) => `<div class="tt-line"><span>${st} (+${per}/lvl)</span><span class="tt-pos">+${(bonusLvls * per).toFixed(1)} ${st}</span></div>`)
        .join('');
      return `
        <div class="tt-title">${sDef.name} — Lv. ${s.level}</div>
        <div class="tt-sub">${sDef.desc}</div>
        ${lines}
      `;
    });
    utilList.appendChild(card);
  }
}

let lastLogSig = '';
let lastLootSig = '';

function render(data) {
  latestData = data;
  initDomOnce(data);

  const { connected, profile, config, telemetry, loot_log, loot_totals, definitions } = data;

  const pill = document.getElementById('conn-pill');
  const connText = document.getElementById('conn-text');
  pill.classList.toggle('online', Boolean(connected));
  pill.classList.toggle('offline', !connected);
  connText.textContent = connected ? 'LIVE IN-GAME' : 'STANDBY';
  document.getElementById('total-level').textContent = profile.total_level;

  const eqDef = definitions.weapons.find((w) => w.id === profile.equipped_weapon);
  document.getElementById('equipped-badge').textContent = `Equipped: ${eqDef ? eqDef.name : profile.equipped_weapon}`;

  for (const [stat, val] of Object.entries(profile.stats)) {
    const el = document.getElementById(`stat-val-${stat}`);
    if (el) el.textContent = val;
  }

  for (const [key, , fmt] of DERIVED_KEYS) {
    const el = document.getElementById(`derived-${key}`);
    if (el) el.textContent = fmt(profile.derived[key]);
  }

  if (profile.live_weapon) {
    const lw = profile.live_weapon;
    const setPair = (k, b, a) => {
      const be = document.getElementById(`wl-b-${k}`);
      const ae = document.getElementById(`wl-a-${k}`);
      if (be) be.textContent = b;
      if (ae) ae.textContent = a;
    };
    setPair('raw',  lw.base_raw,  lw.after_raw);
    setPair('aff',  `${lw.base_aff}%`, `${lw.after_aff}%`);
    setPair('elem', lw.base_elem, lw.after_elem);
    setPair('hp',   lw.base_hp,   lw.after_hp);
  }

  for (const wDef of definitions.weapons) {
    const w = profile.weapons[wDef.id];
    const pct = Math.min(100, Math.round((w.xp / Math.max(1, w.xp_next)) * 100));
    const card = document.getElementById(`weapon-card-${wDef.id}`);
    if (card) card.classList.toggle('equipped', profile.equipped_weapon === wDef.id);
    document.getElementById(`w-lvl-${wDef.id}`).textContent = `Lv. ${w.level}`;
    document.getElementById(`w-fill-${wDef.id}`).style.width = `${pct}%`;
    document.getElementById(`w-xp-${wDef.id}`).textContent = `${w.xp} / ${w.xp_next} XP`;
    document.getElementById(`w-kills-${wDef.id}`).textContent = `${w.kills} kills`;
  }

  for (const sDef of definitions.skills) {
    const s = profile.skills[sDef.id];
    const pct = Math.min(100, Math.round((s.xp / Math.max(1, s.xp_next)) * 100));
    document.getElementById(`s-lvl-${sDef.id}`).textContent = `Lv. ${s.level}`;
    document.getElementById(`s-fill-${sDef.id}`).style.width = `${pct}%`;
    document.getElementById(`s-xp-${sDef.id}`).textContent = `${s.xp} / ${s.xp_next} XP`;
    document.getElementById(`s-acts-${sDef.id}`).textContent = `${s.actions} acts`;
  }

  syncConfigUI(config);

  const lastTel = telemetry && telemetry.length > 0 ? telemetry[telemetry.length - 1] : null;
  const logSig = telemetry ? `${telemetry.length}:${lastTel ? lastTel.time + lastTel.msg : ''}` : '';
  if (telemetry && logSig !== lastLogSig) {
    lastLogSig = logSig;
    const logEl = document.getElementById('telemetry-log');
    if (telemetry.length > 0) {
      logEl.innerHTML = telemetry
        .slice(-60)
        .reverse()
        .map((item) => `<div class="log-item"><span class="log-time">[${escapeHtml(item.time || '--:--')}]</span>${escapeHtml(item.msg)}</div>`)
        .join('');
    } else {
      logEl.innerHTML = '<div class="log-empty">Waiting for in-game events...</div>';
    }
  }

  const lastLt = loot_log && loot_log.length > 0 ? loot_log[loot_log.length - 1] : null;
  const lootSig = loot_log ? `${loot_log.length}:${lastLt ? lastLt.time + lastLt.name + lastLt.qty : ''}` : '';
  if (loot_log && lootSig !== lastLootSig) {
    lastLootSig = lootSig;
    const totalsEl = document.getElementById('loot-totals-grid');
    const feedEl = document.getElementById('loot-feed-log');
    const countEl = document.getElementById('loot-total-count');
    const entries = Object.entries(loot_totals || {}).sort((a, b) => b[1] - a[1]);
    const sumQty = entries.reduce((acc, [, q]) => acc + q, 0);
    if (countEl) countEl.textContent = `${sumQty} items (${entries.length} unique)`;

    if (totalsEl) {
      totalsEl.innerHTML = entries.length > 0
        ? entries.map(([name, qty]) => `<div class="loot-pill"><span>${escapeHtml(name)}</span><span class="qty mono">x${escapeHtml(qty)}</span></div>`).join('')
        : '<div class="log-empty">No items looted yet this session...</div>';
    }
    if (feedEl) {
      feedEl.innerHTML = loot_log.length > 0
        ? loot_log.slice(-80).reverse().map((it) => `<div class="log-item"><span class="log-time">[${escapeHtml(it.time || '--:--')}]</span><span class="loot-badge">${escapeHtml(it.source || 'Pickup')}</span>${escapeHtml(it.name)} <span class="accent mono">x${escapeHtml(it.qty)}</span></div>`).join('')
        : '<div class="log-empty">Waiting for picked up loots...</div>';
    }
  }
}

function syncConfigUI(cfg) {
  document.getElementById('cfg-version').textContent = `v${cfg.version || 1}`;
  for (const key of ['run_speed_mult', 'xp_rate_mult', 'power_scale_mult', 'gather_radius_m']) {
    const input = document.getElementById(`cfg-${key}`);
    const valEl = document.getElementById(`val-${key}`);
    if (input && document.activeElement !== input) input.value = cfg[key];
    if (valEl) valEl.textContent = key === 'gather_radius_m' ? `${Number(cfg[key]).toFixed(0)}m` : `${Number(cfg[key]).toFixed(2)}x`;
  }
  for (const key of ['instant_carve', 'auto_gather', 'skip_fishing', 'dev_logging']) {
    const chk = document.getElementById(`cfg-${key}`);
    if (chk) chk.checked = Boolean(cfg[key]);
  }
}

async function postConfig(patch) {
  try {
    await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  } catch (err) {
    console.error('postConfig failed:', err);
  }
}

async function postAction(type, payload = {}) {
  try {
    await fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, payload }),
    });
  } catch (err) {
    console.error('postAction failed:', err);
  }
}

// Tabs
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
  });
});

// Sliders
for (const key of ['run_speed_mult', 'xp_rate_mult', 'power_scale_mult', 'gather_radius_m']) {
  const input = document.getElementById(`cfg-${key}`);
  input.addEventListener('input', () => {
    const valEl = document.getElementById(`val-${key}`);
    valEl.textContent = key === 'gather_radius_m' ? `${Number(input.value).toFixed(0)}m` : `${Number(input.value).toFixed(2)}x`;
  });
  input.addEventListener('change', () => postConfig({ [key]: Number(input.value) }));
}

// Toggles
for (const key of ['instant_carve', 'auto_gather', 'skip_fishing', 'dev_logging']) {
  const chk = document.getElementById(`cfg-${key}`);
  chk.addEventListener('change', () => postConfig({ [key]: chk.checked }));
}

document.getElementById('btn-dump-types').addEventListener('click', () => postAction('dump_types'));
document.getElementById('btn-reset-profile').addEventListener('click', () => {
  if (confirm('Reset all RPG weapon & skill levels to Lv. 1?')) {
    postAction('reset_profile');
  }
});

// SSE Live Stream
const evtSource = new EventSource('/api/stream');
evtSource.onmessage = (ev) => {
  try {
    render(JSON.parse(ev.data));
  } catch (err) {
    console.error('SSE parse error:', err);
  }
};
evtSource.onerror = () => {
  const pill = document.getElementById('conn-pill');
  const connText = document.getElementById('conn-text');
  if (pill) { pill.classList.remove('online'); pill.classList.add('offline'); }
  if (connText) connText.textContent = 'STANDBY';
};
