import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const CHARSET = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:-';

const FEEDS = {
  departures: {
    label: 'TRANSIT DEPARTURES',
    rows: [
      { time: '08:45', title: 'TOKYO EXPRESS ', bay: 'A04', status: 'BOARDING', tone: 'mint' },
      { time: '09:10', title: 'ZURICH DIRECT ', bay: 'B12', status: 'ON TIME ', tone: 'amber' },
      { time: '09:35', title: 'OSLO NORTH    ', bay: 'C07', status: 'DELAYED ', tone: 'coral' },
      { time: '10:05', title: 'KYOTO BULLET  ', bay: 'A01', status: 'ON TIME ', tone: 'mint' },
    ],
  },
  studio: {
    label: 'STUDIO SCHEDULE',
    rows: [
      { time: '11:00', title: 'MOTION REVIEW ', bay: 'S02', status: 'LIVE NOW', tone: 'mint' },
      { time: '12:30', title: 'TYPE SPECIMEN ', bay: 'S04', status: 'QUEUED  ', tone: 'amber' },
      { time: '14:15', title: 'SPRING AUDIT  ', bay: 'S01', status: 'LOCKED  ', tone: 'coral' },
      { time: '16:00', title: 'SHIP RELEASE  ', bay: 'S09', status: 'READY   ', tone: 'mint' },
    ],
  },
  telemetry: {
    label: 'SYSTEM TELEMETRY',
    rows: [
      { time: '00:01', title: 'CORE CLUSTER  ', bay: 'N01', status: 'NOMINAL ', tone: 'mint' },
      { time: '00:14', title: 'EDGE GATEWAY  ', bay: 'N06', status: 'SYNCING ', tone: 'amber' },
      { time: '01:02', title: 'CACHE MIRROR  ', bay: 'N03', status: 'WARMING ', tone: 'amber' },
      { time: '02:40', title: 'FAILOVER BUS  ', bay: 'N08', status: 'STANDBY ', tone: 'mint' },
    ],
  },
};

const state = {
  flipMs: 210,
  staggerMs: 28,
  feed: 'departures',
  sound: false,
};

let audioCtx = null;

function playMechanicalClick() {
  if (!state.sound) return;
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = new Ctx();
    }
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190 + Math.random() * 80, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(55, audioCtx.currentTime + 0.025);
    gain.gain.setValueAtTime(0.035, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.028);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.03);
  } catch {
    // Ignore audio errors if blocked before user gesture
  }
}

class FlapCell {
  constructor({ isClock = false, tone = '' } = {}) {
    this.current = ' ';
    this.queue = [];
    this.busy = false;
    this.el = document.createElement('div');
    this.el.className = 'flap-cell' + (isClock ? ' is-clock' : '') + (tone ? ` is-${tone}` : '');
    this.el.innerHTML = `
      <div class="flap-half flap-top-static"><span> </span></div>
      <div class="flap-half flap-bot-static"><span> </span></div>
      <div class="flap-half flap-top-anim"><span> </span></div>
      <div class="flap-half flap-bot-anim"><span> </span></div>
    `;
    this.topStatic = this.el.querySelector('.flap-top-static span');
    this.botStatic = this.el.querySelector('.flap-bot-static span');
    this.topAnim = this.el.querySelector('.flap-top-anim span');
    this.botAnim = this.el.querySelector('.flap-bot-anim span');
  }

  setTone(tone) {
    this.el.classList.remove('is-amber', 'is-mint', 'is-coral');
    if (tone) this.el.classList.add(`is-${tone}`);
  }

  flipTo(targetChar, hops = 2) {
    const ch = (targetChar || ' ').toUpperCase();
    if (ch === this.current && this.queue.length === 0) return;

    this.queue = [];
    if (hops > 0) {
      const startIdx = Math.max(0, CHARSET.indexOf(this.current));
      for (let i = 1; i <= hops; i++) {
        const midChar = CHARSET[(startIdx + i * 5) % CHARSET.length];
        if (midChar !== ch) this.queue.push(midChar);
      }
    }
    this.queue.push(ch);
    if (!this.busy) this._next();
  }

  _next() {
    if (this.queue.length === 0) {
      this.busy = false;
      return;
    }
    this.busy = true;
    const nextChar = this.queue.shift();
    const prevChar = this.current;

    this.topStatic.textContent = nextChar;
    this.botStatic.textContent = prevChar;
    this.topAnim.textContent = prevChar;
    this.botAnim.textContent = nextChar;

    this.el.classList.remove('is-flipping');
    void this.el.offsetWidth;
    this.el.classList.add('is-flipping');
    playMechanicalClick();

    setTimeout(() => {
      this.current = nextChar;
      this.botStatic.textContent = nextChar;
      this.topAnim.textContent = nextChar;
      this.el.classList.remove('is-flipping');
      this._next();
    }, state.flipMs + 12);
  }
}

// Build live clock strip (HH:MM:SS)
const clockStrip = document.getElementById('clockStrip');
const clockCells = [];
for (let i = 0; i < 6; i++) {
  if (i === 2 || i === 4) {
    const colon = document.createElement('span');
    colon.className = 'clock-colon';
    colon.textContent = ':';
    clockStrip.appendChild(colon);
  }
  const cell = new FlapCell({ isClock: true, tone: 'amber' });
  clockStrip.appendChild(cell.el);
  clockCells.push(cell);
}

function updateClock() {
  const now = new Date();
  const str =
    String(now.getHours()).padStart(2, '0') +
    String(now.getMinutes()).padStart(2, '0') +
    String(now.getSeconds()).padStart(2, '0');
  for (let i = 0; i < 6; i++) {
    clockCells[i].flipTo(str[i], 0);
  }
}

// Build 4 departure board rows
const boardRowsEl = document.getElementById('boardRows');
const boardModeLabel = document.getElementById('boardModeLabel');
const feedButtons = Array.from(document.querySelectorAll('.feed-btn'));

const FIELD_LENGTHS = { time: 5, title: 14, bay: 3, status: 8 };
const rowModels = [];

for (let r = 0; r < 4; r++) {
  const rowEl = document.createElement('div');
  rowEl.className = 'board-row';
  const model = { el: rowEl, fields: {} };

  for (const [field, len] of Object.entries(FIELD_LENGTHS)) {
    const wrap = document.createElement('div');
    wrap.className = 'flap-word';
    const cells = [];
    for (let i = 0; i < len; i++) {
      const cell = new FlapCell({ tone: field === 'time' ? 'amber' : '' });
      wrap.appendChild(cell.el);
      cells.push(cell);
    }
    rowEl.appendChild(wrap);
    model.fields[field] = cells;
  }

  rowEl.addEventListener('click', () => {
    const feedKeys = Object.keys(FEEDS);
    const nextFeed = feedKeys[(feedKeys.indexOf(state.feed) + 1) % feedKeys.length];
    const rowData = FEEDS[nextFeed].rows[r];
    writeRow(model, rowData, 3);
  });

  boardRowsEl.appendChild(rowEl);
  rowModels.push(model);
}

function writeRow(model, rowData, hops = 2) {
  let delayIndex = 0;
  for (const [field, cells] of Object.entries(model.fields)) {
    const text = (rowData[field] || '').padEnd(cells.length, ' ').slice(0, cells.length);
    cells.forEach((cell, i) => {
      if (field === 'status') cell.setTone(rowData.tone);
      const delay = delayIndex * state.staggerMs;
      delayIndex++;
      setTimeout(() => {
        cell.flipTo(text[i], hops);
      }, delay);
    });
  }
}

function applyFeed(feedKey) {
  state.feed = feedKey;
  const data = FEEDS[feedKey];
  boardModeLabel.textContent = data.label;
  feedButtons.forEach((b) => b.classList.toggle('is-active', b.dataset.feed === feedKey));

  data.rows.forEach((rowData, idx) => {
    setTimeout(() => {
      writeRow(rowModels[idx], rowData, 2);
    }, idx * 90);
  });
}

feedButtons.forEach((btn) => {
  btn.addEventListener('click', () => applyFeed(btn.dataset.feed));
});

document.documentElement.style.setProperty('--flip-ms', `${state.flipMs}ms`);
updateClock();
setInterval(updateClock, 1000);
applyFeed('departures');

initKineticDemoUI({
  title: 'Hinged Flip Clock',
  controls: [
    { id: 'flipMs', type: 'range', label: 'Flap Duration', min: 110, max: 360, step: 10, value: state.flipMs, unit: 'ms' },
    { id: 'staggerMs', type: 'range', label: 'Cascade Stagger', min: 8, max: 60, step: 2, value: state.staggerMs, unit: 'ms' },
    {
      id: 'feed',
      type: 'select',
      label: 'Board Preset',
      value: state.feed,
      options: [
        { value: 'departures', label: 'Transit Departures' },
        { value: 'studio', label: 'Studio Schedule' },
        { value: 'telemetry', label: 'System Telemetry' },
      ],
    },
    { id: 'sound', type: 'toggle', label: 'Mechanical Click Audio', value: state.sound },
    { id: 'cycle', type: 'button', label: 'Flip Next Board' },
  ],
  onControlChange(id, value) {
    if (id === 'flipMs') {
      state.flipMs = value;
      document.documentElement.style.setProperty('--flip-ms', `${value}ms`);
    }
    if (id === 'staggerMs') state.staggerMs = value;
    if (id === 'feed') applyFeed(value);
    if (id === 'sound') state.sound = value;
    if (id === 'cycle') {
      const keys = Object.keys(FEEDS);
      applyFeed(keys[(keys.indexOf(state.feed) + 1) % keys.length]);
    }
  },
  snippet: `/* 3D split-flap hinge keyframes */
@keyframes flapTopFold {
  to { transform: rotateX(-90deg); filter: brightness(0.45); }
}
@keyframes flapBotUnfold {
  from { transform: rotateX(90deg); }
  to { transform: rotateX(0deg); }
}`,
});
