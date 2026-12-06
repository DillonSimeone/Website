import { createTetherGraph } from '../kit/tether-graph.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const statusEl = document.getElementById('graph-status');
const zoomOutBtn = document.getElementById('zoom-out-btn');

const graph = createTetherGraph({
  container: document.getElementById('tether-stage'),
  edgeStiffness: 28,
  anchorStiffness: 7,
  damping: 5.2,
  nodes: [
    {
      id: 'core',
      code: 'HUB',
      title: 'Kernel Router',
      summary: 'Central topology anchor distributing Hooke tension to peripheral modules.',
      x: 0,
      y: 0,
      accent: '#38bdf8',
      workspaceHtml: `<button type="button" class="ws-btn" id="ws-ping">Dispatch Ping (0)</button>`,
    },
    {
      id: 'synth',
      code: 'N01',
      title: 'Signal Lab',
      summary: 'Oscillator routing and real-time modulation curves.',
      x: -290,
      y: -140,
      accent: '#818cf8',
      workspaceHtml: `<input type="range" min="0" max="100" value="64" aria-label="Modulation depth" />`,
    },
    {
      id: 'optics',
      code: 'N02',
      title: 'Optics Bay',
      summary: 'Depth projection planes and shader uniforms.',
      x: 290,
      y: -135,
      accent: '#c084fc',
      workspaceHtml: `<input type="text" class="ws-input" value="Uniform lock: active" aria-label="Optics status" />`,
    },
    {
      id: 'archive',
      code: 'N03',
      title: 'Data Vault',
      summary: 'Indexed spatial blueprints and telemetry snapshots.',
      x: -260,
      y: 165,
      accent: '#34d399',
      workspaceHtml: `<button type="button" class="ws-btn" id="ws-snap">Capture Snapshot</button>`,
    },
    {
      id: 'relay',
      code: 'N04',
      title: 'Edge Relay',
      summary: 'Low-latency broadcast endpoints and spring sync.',
      x: 270,
      y: 160,
      accent: '#f472b6',
      workspaceHtml: `<input type="text" class="ws-input" value="Relay channel 04" aria-label="Relay channel" />`,
    },
  ],
  edges: [
    { from: 'core', to: 'synth' },
    { from: 'core', to: 'optics' },
    { from: 'core', to: 'archive' },
    { from: 'core', to: 'relay' },
    { from: 'synth', to: 'archive' },
    { from: 'optics', to: 'relay' },
    { from: 'synth', to: 'optics' },
  ],
  onFocusChange(node) {
    if (node) {
      statusEl.textContent = `Workspace: ${node.title}`;
      zoomOutBtn.hidden = false;
    } else {
      statusEl.textContent = 'Drag any node to tug spring cables - click a node to zoom into its workspace';
      zoomOutBtn.hidden = true;
    }
  },
});

zoomOutBtn.addEventListener('click', () => graph.zoomOut());

let pings = 0;
document.addEventListener('click', (e) => {
  if (e.target && e.target.id === 'ws-ping') {
    pings += 1;
    e.target.textContent = `Dispatch Ping (${pings})`;
    graph.pulseGraph(260);
  }
  if (e.target && e.target.id === 'ws-snap') {
    e.target.textContent = 'Snapshot Saved';
    setTimeout(() => {
      e.target.textContent = 'Capture Snapshot';
    }, 1200);
  }
});

initKineticDemoUI({
  title: '09 - Elastic Tether Graph',
  controls: [
    { id: 'edgeStiffness', type: 'range', label: 'Cable Stiffness', min: 6, max: 70, step: 2, value: 28 },
    { id: 'anchorStiffness', type: 'range', label: 'Home Anchor', min: 1, max: 24, step: 1, value: 7 },
    { id: 'damping', type: 'range', label: 'Damping', min: 1.5, max: 14, step: 0.5, value: 5.2 },
    { id: 'pulse', type: 'button', label: 'Impulse Shake' },
    { id: 'zoomOut', type: 'button', label: 'Reset Camera Zoom' },
  ],
  onControlChange(id, val) {
    if (id === 'edgeStiffness') graph.setConfig({ edgeStiffness: val });
    if (id === 'anchorStiffness') graph.setConfig({ anchorStiffness: val });
    if (id === 'damping') graph.setConfig({ damping: val });
    if (id === 'pulse') graph.pulseGraph(460);
    if (id === 'zoomOut') graph.zoomOut();
  },
  snippet: `import { createTetherGraph } from './kit/tether-graph.js';

const graph = createTetherGraph({
  container: document.querySelector('#tether-stage'),
  nodes: [{ id: 'core', title: 'Hub', x: 0, y: 0 }],
  edges: [{ from: 'core', to: 'n1' }],
});`,
});
