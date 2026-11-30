/**
 * app.js
 * Main UI controller coordinating the 3-stage excavation flow,
 * 3D Kinetic Sanctuary poses, WebGL procedural GPU material surfaces,
 * localStorage persistence, and Markdown/Print dossier exports.
 */

import {
  PILLARS,
  TRADEOFF_PROBES,
  PROTECTIVE_DRIVERS,
  createInitialDraft,
  analyzeCalibration,
  synthesizeDiagnosis,
  formatDiagnosisMarkdown,
  loadDraft,
  saveDraft,
  clearDraft,
  loadHistory,
  saveSessionToHistory,
  deleteHistoryItem,
} from './intake-engine.js';
import { createSanctuaryStage } from './sanctuary-3d.js';
import { createMaterialSurfaceLayer } from './materials-gpu.js';

const sanctuaryMount = document.getElementById('sanctuary-mount');
const materialCanvas = document.getElementById('material-canvas');
const stageRoot = document.getElementById('stage-root');
const stageRail = document.getElementById('stage-rail');
const historyBtn = document.getElementById('btn-history');
const historyCountEl = document.getElementById('history-count');
const resetBtn = document.getElementById('btn-reset');
const historyModal = document.getElementById('history-modal');
const closeHistoryBtn = document.getElementById('btn-close-history');
const historyListEl = document.getElementById('history-list');
const toastEl = document.getElementById('toast');

const sanctuary = createSanctuaryStage(sanctuaryMount);
const materials = createMaterialSurfaceLayer(materialCanvas);

let draft = loadDraft() || createInitialDraft();
let activeDiagnosis = null;
let viewingHistoryEntry = false;
let toastTimer = null;

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 2600);
}

function updateHistoryCount() {
  const history = loadHistory();
  historyCountEl.textContent = String(history.length);
}

function stageToRailKey(stage) {
  if (stage === 'threshold') return 'threshold';
  if (stage === 'calibration') return 'calibration';
  if (stage.startsWith('excavation')) return 'excavation';
  return 'synthesis';
}

function stageToPose(stage) {
  if (stage === 'threshold') return 'threshold';
  if (stage === 'calibration') return 'calibration';
  if (stage === 'excavation_tradeoff' || stage === 'excavation_driver') return 'excavation';
  if (stage === 'excavation_words') return 'reflection';
  return 'synthesis';
}

function updateRail(stage) {
  const order = ['threshold', 'calibration', 'excavation', 'synthesis'];
  const currentKey = stageToRailKey(stage);
  const currentIdx = order.indexOf(currentKey);

  stageRail.querySelectorAll('.rail-step').forEach((el) => {
    const idx = order.indexOf(el.dataset.rail);
    el.classList.toggle('is-active', idx === currentIdx);
    el.classList.toggle('is-done', idx < currentIdx);
  });
}

function persistAndSync() {
  saveDraft(draft);
  sanctuary.updatePillars(draft.pillars);
}

function goToStage(nextStage) {
  viewingHistoryEntry = false;
  draft.stage = nextStage;
  persistAndSync();
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderThreshold() {
  const saved = loadDraft();
  const hasProgress =
    saved && saved.stage && saved.stage !== 'threshold' && saved.stage !== 'synthesis';

  const resumeHtml = hasProgress
    ? `
      <div class="resume-banner">
        <p>You have an unfinished reflection saved locally. Pick up where you left off or begin fresh.</p>
        <button type="button" id="btn-resume" class="secondary-btn">Resume Session</button>
      </div>
    `
    : '';

  stageRoot.innerHTML = `
    <section class="stage-view">
      ${resumeHtml}
      <header class="stage-header">
        <span class="kicker">BEFORE WE BEGIN</span>
        <h1>Most people do not need more advice. They need an honest mirror.</h1>
        <p class="stage-lead">
          We will move slowly through three deliberate layers: measuring where your life actually stands against what matters to you, surfacing the quiet bargain keeping you stuck, and distilling a single root shift for the next seven days.
        </p>
      </header>

      <div class="threshold-grid">
        <article class="gpu-card" data-mat="0">
          <div class="card-meta">
            <span class="card-tag">STAGE I</span>
            <span class="card-chip">Calibration</span>
          </div>
          <h3>Five Pillars</h3>
          <p>Measure lived reality against personal weight across Vitality, Agency, Connection, Craft, and Stillness.</p>
        </article>

        <article class="gpu-card" data-mat="2">
          <div class="card-meta">
            <span class="card-tag">STAGE II</span>
            <span class="card-chip">Excavation</span>
          </div>
          <h3>The Hidden Bargain</h3>
          <p>Name the protective habit and unspoken cost operating beneath your widest tension.</p>
        </article>

        <article class="gpu-card" data-mat="1">
          <div class="card-meta">
            <span class="card-tag">STAGE III</span>
            <span class="card-chip">Synthesis</span>
          </div>
          <h3>One Root Shift</h3>
          <p>Receive a clear diagnosis, three concrete 7-day experiments, and a local exportable dossier.</p>
        </article>
      </div>

      <div class="stage-nav">
        <span class="brand-sub">Takes 4 to 6 unhurried minutes. Everything stays private in your browser.</span>
        <button type="button" id="btn-begin" class="primary-btn">Begin Calibration</button>
      </div>
    </section>
  `;

  const resumeBtn = document.getElementById('btn-resume');
  if (resumeBtn) {
    resumeBtn.addEventListener('click', () => {
      draft = loadDraft() || createInitialDraft();
      render();
    });
  }

  document.getElementById('btn-begin').addEventListener('click', () => {
    goToStage('calibration');
  });
}

function renderCalibration() {
  const cardsHtml = PILLARS.map((p) => {
    const val = draft.pillars[p.id] || { reality: 5, importance: 7 };
    return `
      <article class="gpu-card pillar-card" data-mat="${p.materialId}">
        <div class="card-meta">
          <span class="card-tag">${escapeHtml(p.subtitle)}</span>
          <span class="card-chip">${escapeHtml(p.materialLabel)}</span>
        </div>
        <h3>${escapeHtml(p.name)}</h3>
        <p class="pillar-prompt">${escapeHtml(p.prompt)}</p>
        <div class="slider-group">
          <div class="slider-row">
            <div class="slider-labels">
              <span>Current Lived Reality</span>
              <span class="slider-val" data-readout="${p.id}-reality">${val.reality} / 10</span>
            </div>
            <input
              type="range"
              min="1"
              max="10"
              step="1"
              value="${val.reality}"
              data-pillar="${p.id}"
              data-axis="reality"
              aria-label="${escapeHtml(p.name)} current lived reality"
            />
          </div>
          <div class="slider-row">
            <div class="slider-labels">
              <span>How Deeply This Matters Right Now</span>
              <span class="slider-val" data-readout="${p.id}-importance">${val.importance} / 10</span>
            </div>
            <input
              type="range"
              min="1"
              max="10"
              step="1"
              value="${val.importance}"
              data-pillar="${p.id}"
              data-axis="importance"
              aria-label="${escapeHtml(p.name)} personal importance"
            />
          </div>
        </div>
      </article>
    `;
  }).join('');

  stageRoot.innerHTML = `
    <section class="stage-view">
      <header class="stage-header">
        <span class="kicker">STAGE I - DOMAIN CALIBRATION</span>
        <h2>Where does your week contradict what you value?</h2>
        <p class="stage-lead">
          Answer for the last thirty days, not your best week last year. Watch the five monoliths behind you shift as you calibrate each pillar.
        </p>
      </header>

      <div class="pillars-grid">${cardsHtml}</div>

      <div class="stage-nav">
        <button type="button" id="btn-back" class="secondary-btn">Back</button>
        <button type="button" id="btn-next" class="primary-btn">Examine the Fracture</button>
      </div>
    </section>
  `;

  stageRoot.querySelectorAll('input[type="range"]').forEach((input) => {
    input.addEventListener('input', (e) => {
      const { pillar, axis } = e.target.dataset;
      const num = Number(e.target.value);
      draft.pillars[pillar][axis] = num;
      const readout = stageRoot.querySelector(`[data-readout="${pillar}-${axis}"]`);
      if (readout) readout.textContent = `${num} / 10`;
      persistAndSync();
    });
  });

  document.getElementById('btn-back').addEventListener('click', () => goToStage('threshold'));
  document.getElementById('btn-next').addEventListener('click', () => {
    // Reset prior tradeoff if primary pillar changed
    const analysis = analyzeCalibration(draft.pillars);
    const validIds = (TRADEOFF_PROBES[analysis.primary.id] || []).map((t) => t.id);
    if (!validIds.includes(draft.tradeoffId)) {
      draft.tradeoffId = null;
    }
    goToStage('excavation_tradeoff');
  });
}

function renderExcavationTradeoff() {
  const analysis = analyzeCalibration(draft.pillars);
  const primary = analysis.primary;
  const probes = TRADEOFF_PROBES[primary.id] || TRADEOFF_PROBES.agency;

  const cardsHtml = probes
    .map((probe) => {
      const selected = draft.tradeoffId === probe.id ? 'is-selected' : '';
      return `
        <button
          type="button"
          class="gpu-card is-clickable ${selected}"
          data-mat="${probe.materialId}"
          data-tradeoff="${probe.id}"
          aria-pressed="${draft.tradeoffId === probe.id}"
        >
          <div class="card-meta">
            <span class="card-tag">${escapeHtml(probe.tag)}</span>
            <span class="card-chip">${draft.tradeoffId === probe.id ? 'Selected' : 'Choose'}</span>
          </div>
          <h3>${escapeHtml(probe.title)}</h3>
          <p>${escapeHtml(probe.body)}</p>
        </button>
      `;
    })
    .join('');

  stageRoot.innerHTML = `
    <section class="stage-view">
      <header class="stage-header">
        <div class="fracture-callout">
          WIDEST TENSION: ${escapeHtml(primary.name.toUpperCase())} (REALITY ${primary.reality}/10 vs. WEIGHT ${primary.importance}/10)
        </div>
        <h2>Which quiet habit is keeping ${escapeHtml(primary.name)} starved?</h2>
        <p class="stage-lead">
          Surface answers blame the calendar. Look underneath and choose the pattern that feels uncomfortably accurate right now.
        </p>
      </header>

      <div class="choice-grid">${cardsHtml}</div>

      <div class="stage-nav">
        <button type="button" id="btn-back" class="secondary-btn">Back to Calibration</button>
        <button type="button" id="btn-next" class="primary-btn" ${draft.tradeoffId ? '' : 'disabled'}>
          Look Deeper
        </button>
      </div>
    </section>
  `;

  stageRoot.querySelectorAll('[data-tradeoff]').forEach((btn) => {
    btn.addEventListener('click', () => {
      draft.tradeoffId = btn.dataset.tradeoff;
      persistAndSync();
      stageRoot.querySelectorAll('[data-tradeoff]').forEach((el) => {
        const isMatch = el.dataset.tradeoff === draft.tradeoffId;
        el.classList.toggle('is-selected', isMatch);
        el.setAttribute('aria-pressed', String(isMatch));
        const chip = el.querySelector('.card-chip');
        if (chip) chip.textContent = isMatch ? 'Selected' : 'Choose';
      });
      document.getElementById('btn-next').disabled = false;
    });
  });

  document.getElementById('btn-back').addEventListener('click', () => goToStage('calibration'));
  document.getElementById('btn-next').addEventListener('click', () => {
    if (draft.tradeoffId) goToStage('excavation_driver');
  });
}

function renderExcavationDriver() {
  const cardsHtml = PROTECTIVE_DRIVERS.map((drv) => {
    const selected = draft.driverId === drv.id ? 'is-selected' : '';
    return `
      <button
        type="button"
        class="gpu-card is-clickable ${selected}"
        data-mat="${drv.materialId}"
        data-driver="${drv.id}"
        aria-pressed="${draft.driverId === drv.id}"
      >
        <div class="card-meta">
          <span class="card-tag">${escapeHtml(drv.tag)}</span>
          <span class="card-chip">${draft.driverId === drv.id ? 'Selected' : 'Choose'}</span>
        </div>
        <h3>${escapeHtml(drv.title)}</h3>
        <p>${escapeHtml(drv.summary)}</p>
      </button>
    `;
  }).join('');

  stageRoot.innerHTML = `
    <section class="stage-view">
      <header class="stage-header">
        <span class="kicker">STAGE II - THE PROTECTIVE BARGAIN</span>
        <h2>Every stubborn pattern protects something. What is yours guarding?</h2>
        <p class="stage-lead">
          We rarely keep a painful habit out of stupidity. We keep it because it shields us from a sharper short-term discomfort.
        </p>
      </header>

      <div class="choice-grid">${cardsHtml}</div>

      <div class="stage-nav">
        <button type="button" id="btn-back" class="secondary-btn">Back</button>
        <button type="button" id="btn-next" class="primary-btn" ${draft.driverId ? '' : 'disabled'}>
          Continue to Final Prompts
        </button>
      </div>
    </section>
  `;

  stageRoot.querySelectorAll('[data-driver]').forEach((btn) => {
    btn.addEventListener('click', () => {
      draft.driverId = btn.dataset.driver;
      persistAndSync();
      stageRoot.querySelectorAll('[data-driver]').forEach((el) => {
        const isMatch = el.dataset.driver === draft.driverId;
        el.classList.toggle('is-selected', isMatch);
        el.setAttribute('aria-pressed', String(isMatch));
        const chip = el.querySelector('.card-chip');
        if (chip) chip.textContent = isMatch ? 'Selected' : 'Choose';
      });
      document.getElementById('btn-next').disabled = false;
    });
  });

  document
    .getElementById('btn-back')
    .addEventListener('click', () => goToStage('excavation_tradeoff'));
  document.getElementById('btn-next').addEventListener('click', () => {
    if (draft.driverId) goToStage('excavation_words');
  });
}

function renderExcavationWords() {
  const ref = draft.reflections || { postponed: '', drain: '', regret: '' };

  stageRoot.innerHTML = `
    <section class="stage-view">
      <header class="stage-header">
        <span class="kicker">STAGE II - UNGUARDED WORDS (OPTIONAL)</span>
        <h2>Name it plainly, in one honest sentence.</h2>
        <p class="stage-lead">
          Leave any field blank if you prefer, or write the first unedited truth that comes to mind. Your words will be woven directly into your final reflection.
        </p>
      </header>

      <div class="prompts-stack">
        <div class="gpu-card prompt-field" data-mat="0">
          <label for="ref-postponed">1. What conversation, boundary, or decision have you postponed the longest?</label>
          <textarea id="ref-postponed" placeholder="Example: Telling my team I cannot carry the extra scope without burning out...">${escapeHtml(ref.postponed || '')}</textarea>
        </div>

        <div class="gpu-card prompt-field" data-mat="3">
          <label for="ref-drain">2. What drains you every week that you still treat as mandatory?</label>
          <textarea id="ref-drain" placeholder="Example: Checking work messages at 11pm out of habit...">${escapeHtml(ref.drain || '')}</textarea>
        </div>

        <div class="gpu-card prompt-field" data-mat="2">
          <label for="ref-regret">3. If nothing changed for the next two years, what would you quietly regret most?</label>
          <textarea id="ref-regret" placeholder="Example: Realizing I spent my best energy maintaining a life I outgrew...">${escapeHtml(ref.regret || '')}</textarea>
        </div>
      </div>

      <div class="stage-nav">
        <button type="button" id="btn-back" class="secondary-btn">Back</button>
        <button type="button" id="btn-synthesize" class="primary-btn">Reveal Synthesis</button>
      </div>
    </section>
  `;

  const bindTextarea = (id, key) => {
    const el = document.getElementById(id);
    el.addEventListener('input', () => {
      draft.reflections[key] = el.value;
      persistAndSync();
    });
  };
  bindTextarea('ref-postponed', 'postponed');
  bindTextarea('ref-drain', 'drain');
  bindTextarea('ref-regret', 'regret');

  document
    .getElementById('btn-back')
    .addEventListener('click', () => goToStage('excavation_driver'));

  document.getElementById('btn-synthesize').addEventListener('click', () => {
    draft.checkedExperiments = [false, false, false];
    activeDiagnosis = synthesizeDiagnosis(draft);
    saveSessionToHistory(activeDiagnosis);
    updateHistoryCount();
    goToStage('synthesis');
  });
}

function renderSynthesis() {
  if (!activeDiagnosis) {
    activeDiagnosis = synthesizeDiagnosis(draft);
  }
  const diag = activeDiagnosis;
  const dateStr = new Date(diag.createdAt).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const mirrorHtml = diag.mirrorParagraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('');

  const experimentsHtml = diag.experiments
    .map((exp, idx) => {
      const checked = Boolean(diag.checkedExperiments?.[idx]);
      return `
        <label class="experiment-item ${checked ? 'is-checked' : ''}" data-exp-label="${idx}">
          <input type="checkbox" data-exp-check="${idx}" ${checked ? 'checked' : ''} />
          <div>
            <h4>${idx + 1}. ${escapeHtml(exp.title)}</h4>
            <p>${escapeHtml(exp.detail)}</p>
          </div>
        </label>
      `;
    })
    .join('');

  const balanceHtml = diag.allPillars
    .map((p) => {
      const realityPct = (p.reality / 10) * 100;
      const impPct = (p.importance / 10) * 100;
      return `
        <div class="balance-row">
          <div class="balance-head">
            <span>${escapeHtml(p.name)}</span>
            <span class="balance-nums">Lived ${p.reality}/10 | Weight ${p.importance}/10</span>
          </div>
          <div class="balance-track" title="Bar = Lived Reality, White Marker = Personal Weight">
            <div class="balance-fill" style="width: ${realityPct}%"></div>
            <div class="balance-marker" style="left: calc(${impPct}% - 1.5px)"></div>
          </div>
        </div>
      `;
    })
    .join('');

  stageRoot.innerHTML = `
    <section class="stage-view synthesis-layout">
      <article class="gpu-card verdict-card" data-mat="0">
        <div class="card-meta">
          <span class="card-tag">STAGE III - ROOT BOTTLENECK SYNTHESIS</span>
          <span class="card-chip">${escapeHtml(dateStr)}${viewingHistoryEntry ? ' (Archived)' : ''}</span>
        </div>
        <h1 class="verdict-title">${escapeHtml(diag.archetypeName)}</h1>
        <p class="verdict-lead">${escapeHtml(diag.verdict)}</p>
        <p>${escapeHtml(diag.explanation)}</p>
      </article>

      <div class="synthesis-columns">
        <section class="glass-panel">
          <span class="kicker">THE SAGE'S MIRROR</span>
          <h3>What Your Answers Reveal</h3>
          <div class="mirror-copy">${mirrorHtml}</div>
        </section>

        <section class="glass-panel">
          <span class="kicker">THE HIDDEN TRADE-OFF</span>
          <h3>What It Protects vs. Costs</h3>
          <div class="tradeoff-box">
            <div class="tradeoff-item">
              <strong>Active Pattern</strong>
              <p>${escapeHtml(diag.tradeoff.title)} - ${escapeHtml(diag.tradeoff.body)}</p>
            </div>
            <div class="tradeoff-item">
              <strong>What It Guards</strong>
              <p>${escapeHtml(diag.driver.title)} - ${escapeHtml(diag.driver.summary)}</p>
            </div>
            <div class="tradeoff-item">
              <strong>Steadiest Ground to Lean On</strong>
              <p>${escapeHtml(diag.anchorPillar.name)} (${diag.anchorPillar.reality}/10) - build from this stability rather than self-criticism.</p>
            </div>
          </div>
        </section>
      </div>

      <section class="glass-panel">
        <span class="kicker">7-DAY MICRO-PROTOCOL</span>
        <h3>Three Concrete Experiments for This Week</h3>
        <div class="experiments-list">${experimentsHtml}</div>
      </section>

      <section class="glass-panel">
        <span class="kicker">PILLAR CALIBRATION SNAPSHOT</span>
        <h3>Lived Reality vs. Personal Weight</h3>
        <div class="balance-list">${balanceHtml}</div>
      </section>

      <div class="stage-nav export-bar">
        <div class="export-actions">
          <button type="button" id="btn-copy-md" class="secondary-btn">Copy Markdown</button>
          <button type="button" id="btn-download-md" class="secondary-btn">Download .md</button>
          <button type="button" id="btn-print" class="secondary-btn">Print / Save PDF</button>
        </div>
        <button type="button" id="btn-new-session" class="primary-btn">Start New Reflection</button>
      </div>
    </section>
  `;

  stageRoot.querySelectorAll('[data-exp-check]').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      const idx = Number(e.target.dataset.expCheck);
      if (!activeDiagnosis.checkedExperiments) {
        activeDiagnosis.checkedExperiments = [false, false, false];
      }
      activeDiagnosis.checkedExperiments[idx] = e.target.checked;
      draft.checkedExperiments = [...activeDiagnosis.checkedExperiments];
      const label = stageRoot.querySelector(`[data-exp-label="${idx}"]`);
      if (label) label.classList.toggle('is-checked', e.target.checked);
      saveDraft(draft);
      saveSessionToHistory(activeDiagnosis);
    });
  });

  document.getElementById('btn-copy-md').addEventListener('click', async () => {
    const md = formatDiagnosisMarkdown(activeDiagnosis);
    try {
      await navigator.clipboard.writeText(md);
      showToast('Markdown dossier copied to clipboard.');
    } catch {
      showToast('Clipboard access blocked. Use Download .md instead.');
    }
  });

  document.getElementById('btn-download-md').addEventListener('click', () => {
    const md = formatDiagnosisMarkdown(activeDiagnosis);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date(activeDiagnosis.createdAt).toISOString().slice(0, 10);
    a.href = url;
    a.download = `flourishing-reflection-${stamp}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Downloaded Markdown dossier.');
  });

  document.getElementById('btn-print').addEventListener('click', () => {
    window.print();
  });

  document.getElementById('btn-new-session').addEventListener('click', () => {
    clearDraft();
    draft = createInitialDraft();
    activeDiagnosis = null;
    viewingHistoryEntry = false;
    sanctuary.updatePillars(draft.pillars);
    goToStage('calibration');
  });
}

function renderHistoryList() {
  const list = loadHistory();
  updateHistoryCount();

  if (!list.length) {
    historyListEl.innerHTML =
      '<p class="modal-note">No completed reflections yet. Finish an intake to archive it here.</p>';
    return;
  }

  historyListEl.innerHTML = list
    .map((item) => {
      const dateStr = new Date(item.createdAt).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
      return `
        <div class="history-item">
          <div>
            <h4>${escapeHtml(item.archetypeName)}</h4>
            <div class="history-meta">
              ${escapeHtml(dateStr)} | Primary: ${escapeHtml(item.primaryPillar?.name || 'Unknown')} (${item.primaryPillar?.reality ?? '-'}/10)
            </div>
          </div>
          <div class="history-btns">
            <button type="button" class="secondary-btn" data-open-history="${escapeHtml(item.id)}">Open</button>
            <button type="button" class="ghost-btn" data-del-history="${escapeHtml(item.id)}">Delete</button>
          </div>
        </div>
      `;
    })
    .join('');

  historyListEl.querySelectorAll('[data-open-history]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = loadHistory().find((x) => x.id === btn.dataset.openHistory);
      if (!found) return;
      activeDiagnosis = found;
      viewingHistoryEntry = true;
      draft.stage = 'synthesis';
      if (found.allPillars) {
        const map = {};
        found.allPillars.forEach((p) => {
          map[p.id] = { reality: p.reality, importance: p.importance };
        });
        sanctuary.updatePillars(map);
      }
      historyModal.hidden = true;
      render();
    });
  });

  historyListEl.querySelectorAll('[data-del-history]').forEach((btn) => {
    btn.addEventListener('click', () => {
      deleteHistoryItem(btn.dataset.delHistory);
      renderHistoryList();
      showToast('Removed reflection from local archive.');
    });
  });
}

function render() {
  updateRail(draft.stage);
  sanctuary.setPose(stageToPose(draft.stage));

  switch (draft.stage) {
    case 'threshold':
      renderThreshold();
      break;
    case 'calibration':
      renderCalibration();
      break;
    case 'excavation_tradeoff':
      renderExcavationTradeoff();
      break;
    case 'excavation_driver':
      renderExcavationDriver();
      break;
    case 'excavation_words':
      renderExcavationWords();
      break;
    case 'synthesis':
      renderSynthesis();
      break;
    default:
      draft.stage = 'threshold';
      renderThreshold();
  }

  // Register newly rendered .gpu-card nodes with the WebGL BRDF shader layer
  requestAnimationFrame(() => {
    materials.syncCards();
  });
}

// Global header controls
historyBtn.addEventListener('click', () => {
  renderHistoryList();
  historyModal.hidden = false;
});

closeHistoryBtn.addEventListener('click', () => {
  historyModal.hidden = true;
});

historyModal.addEventListener('click', (e) => {
  if (e.target === historyModal) historyModal.hidden = true;
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !historyModal.hidden) {
    historyModal.hidden = true;
  }
});

resetBtn.addEventListener('click', () => {
  clearDraft();
  draft = createInitialDraft();
  activeDiagnosis = null;
  viewingHistoryEntry = false;
  sanctuary.updatePillars(draft.pillars);
  render();
  showToast('Current intake reset.');
});

// Boot
updateHistoryCount();
sanctuary.updatePillars(draft.pillars);
render();
