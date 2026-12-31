let ws;
let projects = [];
let selectedProject = null;
let currentTab = 'build';
let isFlashing = false;

// DOM Elements
const projectListEl = document.getElementById('project-list');
const portSelectEl = document.getElementById('port-select');
const baudSelectEl = document.getElementById('baud-select');
const portDetailsEl = document.getElementById('port-details');
const workspaceCardEl = document.getElementById('workspace-card');
const activeProjectNameEl = document.getElementById('active-project-name');
const envSelectEl = document.getElementById('env-select');
const addEnvSelectEl = document.getElementById('add-env-select');
const libraryTagsEl = document.getElementById('library-tags');

// README Elements
const readmeContainerEl = document.getElementById('readme-container');
const readmeTitleEl = document.getElementById('readme-title');
const readmeBodyEl = document.getElementById('readme-body');
const btnEditReadme = document.getElementById('btn-edit-readme');
const btnOpenExplorer = document.getElementById('btn-open-explorer');

// Logs & Console Elements
const logBuildOutputEl = document.getElementById('log-build-output');
const logMonitorOutputEl = document.getElementById('log-monitor-output');
const consoleBuildEl = document.getElementById('console-build');
const consoleMonitorEl = document.getElementById('console-monitor');
const tabButtons = document.querySelectorAll('.tab-buttons .tab-btn');

// Buttons
const btnRefreshProjects = document.getElementById('btn-refresh-projects');
const btnRefreshPorts = document.getElementById('btn-refresh-ports');
const btnBuildFlash = document.getElementById('btn-build-flash');
let flashRequested=false;
const btnClearConsole = document.getElementById('btn-clear-console');

let isEditingReadme = false;
let readmeCache = '';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Connect to WebSockets
function connectWS() {
  const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${wsProto}//${window.location.host}`);

  ws.onopen = () => {
    console.log('[WS] Connected to backend');
    if (!logBuildOutputEl.textContent || logBuildOutputEl.textContent.startsWith('No logs yet.')) {
      logBuildOutputEl.textContent = '[System] WebSocket connection established.\n';
    } else {
      logBuildOutputEl.textContent += '[System] WebSocket connection established.\n';
    }
  };

  ws.onmessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }

    if (msg.type === 'benchmark') {
      benchmarkPanel.busy(msg.active);
      btnBuildFlash.disabled = msg.active || !selectedProject?.isPlatformIO;
      return;
    }
    if (msg.type === 'identified' && selectedProject?.path===msg.projectDir) {
      detectedChip=msg.chip;
      if (msg.auto && msg.env!==envSelectEl.value) {
        const submitted=boardSetup.payload();
        envSelectEl.value=msg.env;
        onEnvChanged();
        boardSetup.adopt(submitted);
      } else if (msg.matching.length && !msg.matching.includes(envSelectEl.value)) {
        envSelectEl.value = msg.matching[0];
        onEnvChanged();
      }
      portSelectEl.value = msg.port;
      acceptancePanel.select(selectedProject, envSelectEl.value);
      targetResult.textContent = msg.port+' · '+msg.chip.toUpperCase().replace('ESP32','ESP32-').replace(/-$/,'')+
        (msg.matching.length ? ' detected' : ' · no matching target in this project');
      if (msg.inspectOnly || !msg.matching.includes(msg.env)) {
        if (msg.matching.length) document.querySelector('[data-tab="setup"]:not([hidden])')?.click();
      }
    } else if (msg.type === 'log') {
      if (msg.stream === 'build') {
        if (/Setup rejected|Check environment/.test(msg.text)) {
          flashRequested=false;
          document.querySelector('[data-tab="build"]').click();
        }
        const failure=msg.text.split(/\r?\n/).find(line=>/\[ERROR\]|error:|FAILED|aborted|Setup rejected|Check environment|No matching environment/i.test(line));
        if (failure) {
          const alert=document.getElementById('flash-error');
          if (targetResult.textContent==='Identifying board…') targetResult.textContent='Detection failed · check the port and USB connection';
          alert.hidden=false;
          if (!alert.textContent || !/FAILED/i.test(failure)) alert.textContent=failure.slice(0,450);
        }
        logBuildOutputEl.textContent += msg.text;
        logBuildOutputEl.scrollTop = logBuildOutputEl.scrollHeight;
      } else if (msg.stream === 'monitor') {
        logMonitorOutputEl.textContent += msg.text;
        const tail=logMonitorOutputEl.textContent.slice(-1500);
        const stats=[...tail.matchAll(/cpu=(\d+)MHz heap=(\d+) minHeap=(\d+) uptime=(\d+)s/g)].at(-1);
        const fps=[...tail.matchAll(/fps=([\d.]+)\s/g)].at(-1);
        const rates=[...tail.matchAll(/ledFPS=([\d.]+) activeFPS=([\d.]+)\s/g)].at(-1);
        if (stats) {
          const el=document.getElementById('telemetry');
          el.hidden=false;
          el.textContent='CPU '+stats[1]+' MHz   •   Free heap '+Math.round(stats[2]/1024)+' KiB   •   Minimum '+Math.round(stats[3]/1024)+' KiB   •   Uptime '+stats[4]+' s'+(fps?'   •   '+fps[1]+' render FPS':'')+(rates?'   •   '+rates[1]+' LED FPS   •   '+rates[2]+' active FPS':'');
        }
        logMonitorOutputEl.scrollTop = logMonitorOutputEl.scrollHeight;
      }
    } else if (msg.type === 'status') {
      updateProcessStatus(msg.stream, msg.active);
      if (msg.stream==='build' && !msg.active && flashRequested) {
        flashRequested=false;
        if (msg.flashed) {
          const port = msg.flashedPort || portSelectEl.value;
          if (currentTab === 'monitor') {
            startMonitor(port);
          } else {
            const tab = document.querySelector('[data-tab="monitor"]');
            tab.dataset.flashPort = port;
            tab.click();
            delete tab.dataset.flashPort;
          }
        }
      }
    }
  };

  ws.onclose = () => {
    console.warn('[WS] Connection lost. Reconnecting in 3s...');
    flashRequested=false;
    if (isFlashing) {
      btnRefreshPorts.disabled=false;
      finishFlash();
      btnBuildFlash.textContent = 'FLASH';

      logBuildOutputEl.textContent += '\n[System] WebSocket disconnected — UI unlocked. Reconnecting...\n';
    }
    setTimeout(connectWS, 3000);
  };
}

// Prepare UI for flashing (lock serial logs tab)
function prepareForFlash() {
  btnBuildFlash.classList.add('stop');
  isFlashing = true;
  stopMonitor();

  const buildTabBtn = document.querySelector('[data-tab="build"]');
  const monitorTabBtn = document.querySelector('[data-tab="monitor"]');

  if (buildTabBtn) buildTabBtn.click();
  if (monitorTabBtn) {
    monitorTabBtn.classList.add('disabled');
    monitorTabBtn.title = "Serial monitor locked during flashing";
  }
}

// Unlock UI after flashing is done
function finishFlash() {
  btnBuildFlash.classList.remove('stop');
  isFlashing = false;
  const monitorTabBtn = document.querySelector('[data-tab="monitor"]');
  if (monitorTabBtn) {
    monitorTabBtn.classList.remove('disabled');
    monitorTabBtn.title = "";
  }
}

// Update UI depending on active processes
function updateProcessStatus(type, isActive) {
  if (type === 'monitor') {
    // Monitor status tracking
  } else if (type === 'build') {
    btnRefreshPorts.disabled = isActive;
    btnBuildFlash.disabled = (!isActive && selectedProject && !selectedProject.isPlatformIO);
    if (isActive) {

      btnBuildFlash.textContent = 'STOP';
      prepareForFlash();
      if (flashRequested) document.querySelector('.console-card').scrollIntoView({behavior:'smooth',block:'center'});
    } else {
      btnBuildFlash.textContent = 'FLASH';
      finishFlash();
      loadProjects({ silent: true });
    }
  }
}

// Load project catalog (preserving active selection & refreshing staleness state)
async function loadProjects(options = {}) {
  const { silent = false } = options;
  try {
    const res = await fetch('/api/projects', { cache: 'no-store' });
    projects = await res.json();
    const previousTag = projectTag.value;
    const tags = [...new Set(projects.flatMap(project => project.tags))].sort();
    projectTag.replaceChildren(new Option('All tags', ''), ...tags.map(tag => new Option(tag, tag)));
    if (tags.includes(previousTag)) {
      projectTag.value = previousTag;
    }

    if (selectedProject) {
      const updated = projects.find(p => p.path === selectedProject.path);
      if (updated) {
        const prevEnv = envSelectEl.value;
        selectedProject = updated;
        syncWorkspaceFromSelectedProject(prevEnv, { refreshReadme: !silent && !isEditingReadme });
      }
    }

    renderProjects();
  } catch (err) {
    if (!silent) {
      projectListEl.innerHTML = `<p class="loading-text" style="color: var(--primary-pink);">Error: ${escapeHtml(err.message)}</p>`;
    }
  }
}

const projectSearch = document.getElementById('project-search');
const projectTag = document.getElementById('project-tag');
const projectStage = document.getElementById('project-stage');
projectStage.addEventListener('change', renderProjects);
projectSearch.addEventListener('input', renderProjects);
projectTag.addEventListener('change', renderProjects);

function renderProjects() {
  projectListEl.innerHTML = '';
  if (projects.length === 0) {
    projectListEl.innerHTML = '<p class="loading-text">No PlatformIO projects found.</p>';
    return;
  }

  // Direct entry points for the two projects with hardware profiles.
  const shortcuts = document.createElement('div');
  shortcuts.className = 'board-shortcuts';
  for (const name of ['Ember','Haxel']) {
    const project = projects.find(p => p.name.endsWith('/'+name+'/firmware') && p.isPlatformIO);
    if (!project) continue;
    const button = document.createElement('button');
    button.className = 'neo-btn neo-btn-cyan';
    button.textContent = name;
    button.onclick = () => {
      if (isFlashing) return;
      selectProject(project);
      renderProjects();
      document.querySelector('[data-tab="setup"]:not([hidden])')?.click();
    };
    shortcuts.append(button);
  }
  if (shortcuts.childElementCount) projectListEl.append(shortcuts);

  const terms = projectSearch.value.toLowerCase().trim().split(/\s+/);
  const matches = projects.filter(project => {
    const text = [project.title, project.lifecycle?.id, project.lifecycle?.stage, ...project.tags, ...project.envs].join(' ').toLowerCase();
    return (!projectStage.value || project.lifecycle?.stage === projectStage.value) &&
      (!projectTag.value || project.tags.includes(projectTag.value)) &&
      terms.every(term => text.includes(term));
  }).sort((a, b) => a.title.localeCompare(b.title));
  if (!matches.length) {
    const empty = document.createElement('p');
    empty.textContent = 'No matching projects. Try another name or tag.';
    projectListEl.append(empty);
  }
  for (const project of matches) {
    const card = document.createElement('div');
    card.className = 'project-card';
    card.title = [project.name, project.lifecycle?.reason, project.lifecycle?.related].filter(Boolean).join(' · ');
    card.classList.toggle('active', selectedProject?.path === project.path);
    const displayName = project.title;

    const allEnvs = project.envs || [];
    const visibleEnvs = allEnvs.slice(0, 3).map(e => {
      const m = project.envMeta && project.envMeta[e];
      return m && m.flagLabels && m.flagLabels.length
        ? `${e} (${m.flagLabels.join('+')})`
        : e;
    });
    const extraCount = allEnvs.length - 3;
    const envsDisplay = visibleEnvs.join(', ') + (extraCount > 0 ? `, ... (${extraCount} more envs)` : '');

    const boardLabel = BoardProfiles.board(project.path,"c6") || BoardProfiles.board(project.path,"c6WIFI") ? "Multi-board · USB scan" : project.board;
    card.innerHTML = `
      <h3>${escapeHtml(displayName)}</h3>
      ${project.lifecycle ? '<small>' + escapeHtml(project.lifecycle.stage) +
        (project.lifecycle.related ? ' · See ' + escapeHtml(project.lifecycle.related) : '') + '</small>' : ''}
      <p class="project-tags">${escapeHtml(project.tags.join(" "))}</p>
      <span class="board-tag">${escapeHtml(boardLabel)}</span>
      <p style="margin-top: 8px; opacity: 0.8; font-size: 0.8rem;">Envs: ${escapeHtml(envsDisplay)}</p>
    `;

    card.addEventListener('click', (e) => {
      e.stopPropagation();
      selectProject(project);
      document.querySelectorAll('.project-card').forEach(c => c.classList.remove('active'));
      card.classList.add('active');
    });

    projectListEl.appendChild(card);
  }
}

function syncWorkspaceFromSelectedProject(preferredEnv, { refreshReadme = true } = {}) {
  if (!selectedProject) return;
  workspaceCardEl.style.display = 'block';
  const parts = selectedProject.name.split('/');
  const shortTitle = (parts.at(-1)==='firmware' ? parts.at(-2) : parts.at(-1)).toUpperCase();
  activeProjectNameEl.innerHTML = `<span class="title-text">${escapeHtml(shortTitle)}</span>`;
  activeProjectNameEl.title=selectedProject.name;

  envSelectEl.innerHTML = '';
  (selectedProject.envs || []).forEach(env => {
    const opt = document.createElement('option');
    opt.value = env;
    const meta = selectedProject.envMeta && selectedProject.envMeta[env];
    opt.textContent = selectedProject.name.endsWith('/Ember/firmware') && meta?.chip
      ? meta.chip.toUpperCase().replace('ESP32','ESP32-') + (env === 'audio' ? ' · Audio' : '') : meta?.label || env;
    envSelectEl.appendChild(opt);
  });
  if (preferredEnv && (selectedProject.envs || []).includes(preferredEnv)) {
    envSelectEl.value = preferredEnv;
  }

  btnBuildFlash.disabled = benchmarkPanel.running() || (!isFlashing && !selectedProject.isPlatformIO);
  if (!selectedProject.isPlatformIO) {
    btnBuildFlash.title = 'Not a PlatformIO project (missing platformio.ini)';
  } else {
    btnBuildFlash.title = '';
  }


  updateEnvFlags();
  boardSetup.select(selectedProject.path, envSelectEl.value);
  renderLibraries();

  if (refreshReadme) {
    loadReadme(selectedProject);
  }
}

// Select active project
function selectProject(project, preferredEnv = null) {
  selectedProject = project;
  addEnvSelectEl.value = "";
  targetResult.textContent = '';
  const remembered = localStorage.getItem('env.'+project.path);
  const matched = project.envs?.find(e=>detectedChip && project.envMeta?.[e]?.chip===detectedChip);
  syncWorkspaceFromSelectedProject(preferredEnv || (detectedChip && project.envMeta?.[remembered]?.chip===detectedChip ? remembered : matched) || remembered, { refreshReadme: true });
}
envSelectEl.addEventListener('change', onEnvChanged);

// Render resolved library tags for the active env
function renderLibraries() {
  libraryTagsEl.innerHTML = '';
  if (!selectedProject) return;
  const env = envSelectEl.value;
  const meta = selectedProject.envMeta && selectedProject.envMeta[env];
  const rawLibs = (meta && meta.libs && meta.libs.length > 0) ? meta.libs : (selectedProject.libs || []);
  const validLibs = rawLibs.filter(l => l && !l.includes('${'));

  for (const name of meta?.modules || []) {
    const tag = document.createElement('span');
    tag.className = 'lib-tag';
    tag.textContent = 'Local / ' + name;
    libraryTagsEl.appendChild(tag);
  }
  if (validLibs.length > 0) {
    validLibs.forEach(lib => {
      const cleanName = lib.split('@')[0].trim();
      const tag = document.createElement('a');
      tag.className = 'lib-tag';
      tag.href = `https://registry.platformio.org/search?q=${encodeURIComponent(cleanName)}`;
      tag.target = '_blank';
      tag.textContent = lib;
      libraryTagsEl.appendChild(tag);
    });
  } else {
    libraryTagsEl.innerHTML = '<span style="opacity: 0.6; font-size: 0.9rem;">No external libraries listed in platformio.ini</span>';
  }
}

// Check if pre-compiled bin exists for the active project env
const targetResult = document.getElementById('target-result');
let detectedChip = '';

portSelectEl.addEventListener('change', () => acceptancePanel.select(selectedProject, envSelectEl.value));
portSelectEl.addEventListener('change',()=>{ detectedChip=''; targetResult.textContent=''; });
function onEnvChanged() {
  targetResult.textContent='';
  localStorage.setItem('env.'+selectedProject.path,envSelectEl.value);

  updateEnvFlags();
  boardSetup.select(selectedProject.path, envSelectEl.value);
  renderLibraries();
}

function updateEnvFlags() {
  acceptancePanel.select(selectedProject, envSelectEl.value);
  benchmarkPanel.select(selectedProject, envSelectEl.value);
  const transport=document.getElementById('transport');
  const variant=envSelectEl.value.replace(/(WIFI|BLU)$/,'');
  addEnvSelectEl.hidden=/\/(Ember|Haxel)\/firmware$/.test(selectedProject.name);
  transport.hidden=!selectedProject.name.endsWith('/Haxel/firmware') || !selectedProject.envs.includes(variant+'BLU');
  envSelectEl.hidden = selectedProject.name.endsWith('/Haxel/firmware') || (selectedProject.envs || []).length < 2;
  document.querySelector('[for="env-select"]').hidden=envSelectEl.hidden;
  if (!transport.hidden) {
    const mode=envSelectEl.value.slice(variant.length);
    transport.querySelector('small').textContent=mode==='BLU'?'Configure devices over Bluetooth after flashing.':'';
    for(const b of transport.querySelectorAll('button')) {
      b.setAttribute('aria-pressed',mode===b.dataset.mode);
      b.onclick=()=>{envSelectEl.value=variant+b.dataset.mode;onEnvChanged();
        document.querySelector('[data-tab="setup"]:not([hidden])')?.click();};
    }
  }

  const flagsEl = document.getElementById('env-flags');
  if (!flagsEl || !selectedProject) return;
  const env = envSelectEl.value;
  const meta = selectedProject.envMeta && selectedProject.envMeta[env];
  if (!transport.hidden || !meta || !meta.flagLabels || meta.flagLabels.length === 0) {
    flagsEl.style.display = 'none';
    flagsEl.innerHTML = '';
    return;
  }
  flagsEl.style.display = 'flex';
  const fsHint = meta.needsUploadFs
    ? '<span class="env-flag env-flag-fs">uploadfs</span>'
    : '<span class="env-flag env-flag-muted">no uploadfs</span>';
  flagsEl.innerHTML = meta.flagLabels
    .map(l => `<span class="env-flag">${l}</span>`)
    .join('') + fsHint;
}

// Fetch and render README.md
async function loadReadme(project) {
  readmeBodyEl.innerHTML = '<p style="opacity: 0.6;">Loading README...</p>';
  btnEditReadme.style.display = 'none';
  btnOpenExplorer.style.display = 'none';
  isEditingReadme = false;

  try {
    const res = await fetch(`/api/project/readme?projectPath=${encodeURIComponent(project.path)}`);
    const data = await res.json();

    if (data.exists) {
      readmeCache = data.content;
      renderReadmeHtml(data.content);
      btnEditReadme.style.display = 'block';
      btnEditReadme.textContent = 'EDIT';
      btnOpenExplorer.style.display = 'block';
    } else {
      readmeCache = '';
      renderReadmeEditor(project.path);
      btnOpenExplorer.style.display = 'block';
    }
  } catch (err) {
    readmeBodyEl.innerHTML = `<p style="color: var(--primary-pink);">Error loading README: ${err.message}</p>`;
  }
}

// Format Markdown content to HTML
function renderReadmeHtml(markdown) {
  if (!markdown.trim()) {
    readmeBodyEl.innerHTML = '<p style="opacity: 0.6;">Empty README.md file.</p>';
    return;
  }

  let html = markdown
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    // Headers
    .replace(/^### (.*$)/gim, '<h3>$1</h3>')
    .replace(/^## (.*$)/gim, '<h2>$1</h2>')
    .replace(/^# (.*$)/gim, '<h1>$1</h1>')
    // Fenced Code blocks
    .replace(/```([\s\S]*?)```/g, '<pre><code>$1</code></pre>')
    // Inline code
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    // Bold
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    // Task lists / Checklist
    .replace(/- \[\ \]/g, '<input type="checkbox" disabled> ')
    .replace(/- \[x\]/g, '<input type="checkbox" checked disabled> ')
    // Paragraph lists
    .split(/\n\n+/)
    .map(p => {
      const trimmed = p.trim();
      if (trimmed.startsWith('<h') || trimmed.startsWith('<pre') || trimmed.startsWith('<input') || trimmed.startsWith('<ul>')) {
        return trimmed;
      }
      return `<p>${trimmed.replace(/\n/g, '<br>')}</p>`;
    })
    .join('\n');

  readmeBodyEl.innerHTML = html;
}

// Display README edit text area
function renderReadmeEditor(projectPath, existingContent = '') {
  btnEditReadme.style.display = 'none';
  btnOpenExplorer.style.display = 'none';
  readmeBodyEl.innerHTML = `
    <div class="readme-status-empty">NO README.md FOUND FOR THIS PROJECT.</div>
    <textarea id="readme-input" class="readme-textarea" placeholder="Type project description, pin assignments, notes...">${existingContent}</textarea>
    <div class="readme-actions">
      ${existingContent ? `<button class="neo-btn neo-btn-pink btn-small" id="btn-cancel-readme-edit">CANCEL</button>` : ''}
      <button class="neo-btn neo-btn-green btn-small" id="btn-save-readme">SAVE README</button>
    </div>
  `;

  const saveBtn = document.getElementById('btn-save-readme');
  const inputEl = document.getElementById('readme-input');
  const cancelBtn = document.getElementById('btn-cancel-readme-edit');

  saveBtn.addEventListener('click', async () => {
    const content = inputEl.value;
    saveBtn.disabled = true;
    saveBtn.textContent = 'SAVING...';

    try {
      const res = await fetch('/api/project/readme', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          projectPath,
          content
        })
      });
      const result = await res.json();
      if (result.success) {
        loadReadme(selectedProject);
      } else {
        alert('Failed to save README');
        saveBtn.disabled = false;
        saveBtn.textContent = 'SAVE README';
      }
    } catch (err) {
      alert('Error saving README: ' + err.message);
      saveBtn.disabled = false;
      saveBtn.textContent = 'SAVE README';
    }
  });

  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      isEditingReadme = false;
      btnEditReadme.style.display = 'block';
      btnEditReadme.textContent = 'EDIT';
      btnOpenExplorer.style.display = 'block';
      renderReadmeHtml(readmeCache);
    });
  }
}

// Toggle Edit Readme
btnEditReadme.addEventListener('click', () => {
  if (!selectedProject) return;
  if (isEditingReadme) {
    isEditingReadme = false;
    btnEditReadme.textContent = 'EDIT';
    btnOpenExplorer.style.display = 'block';
    renderReadmeHtml(readmeCache);
  } else {
    isEditingReadme = true;
    btnEditReadme.textContent = 'CANCEL';
    btnOpenExplorer.style.display = 'none';
    renderReadmeEditor(selectedProject.path, readmeCache);
  }
});

btnOpenExplorer.addEventListener('click', async () => {
  if (!selectedProject) return;
  try {
    const res = await fetch('/api/project/open-explorer', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        projectPath: selectedProject.path
      })
    });
    const result = await res.json();
    if (!result.success) {
      alert('Failed to open explorer: ' + (result.error || 'Unknown error'));
    }
  } catch (err) {
    alert('Error opening explorer: ' + err.message);
  }
});

// Load COM Ports list
let isLoadingPorts = false;
async function loadPorts() {
  if (isLoadingPorts) return;
  isLoadingPorts = true;
  const originalBtnText = btnRefreshPorts ? btnRefreshPorts.textContent : 'Scan Ports';
  if (btnRefreshPorts) {
    btnRefreshPorts.textContent = 'Scanning...';
    btnRefreshPorts.disabled = true;
  }

  try {
    const res = await fetch('/api/ports');
    const ports = await res.json();

    const currentVal = portSelectEl.value;
    portSelectEl.innerHTML = '<option value="">Auto-Detect Port</option>';

    const seenPorts = new Set();
    if (Array.isArray(ports)) {
      ports.forEach(port => {
        if (!port || !port.port || seenPorts.has(port.port)) return;
        seenPorts.add(port.port);
        const opt = document.createElement('option');
        opt.value = port.port;
        opt.textContent = `${port.port} - ${port.description || 'Unknown Device'}`;
        portSelectEl.appendChild(opt);
      });
    }

    if (currentVal && seenPorts.has(currentVal)) {
      portSelectEl.value = currentVal;
    }
    acceptancePanel.select(selectedProject, envSelectEl.value);
  } catch (err) {
    console.error('Failed to load ports:', err);
  } finally {
    isLoadingPorts = false;
    if (btnRefreshPorts) {
      btnRefreshPorts.textContent = originalBtnText;
      btnRefreshPorts.disabled = false;
    }
  }
}

// Start and Stop Serial Monitor WebSocket helper
function startMonitor(port = portSelectEl.value) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    document.getElementById('telemetry').hidden=true;
    logMonitorOutputEl.textContent = '[System] Connecting serial monitor...\n';
    ws.send(JSON.stringify({
      type: 'start-monitor',
      payload: {
        projectDir: selectedProject ? selectedProject.path : null,
        port,
        baud: parseInt(baudSelectEl.value, 10)
      }
    }));
  }
}

// Stop serial monitor
function stopMonitor() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'stop-monitor'
    }));
  }
}

// Tabs Logic
tabButtons.forEach(btn => {
  btn.addEventListener('click', (e) => {
    if (btn.classList.contains('disabled')) {
      e.preventDefault();
      return;
    }

    tabButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    const newTab = btn.getAttribute('data-tab');
    if (newTab !== currentTab) {
      currentTab = newTab;
      if (currentTab!=='setup') EmberPreview.stopMic();
      document.getElementById('console-setup').classList.toggle('active', currentTab === 'setup');
      btnClearConsole.hidden = currentTab === 'setup';
      if (currentTab === 'setup') {
        consoleBuildEl.classList.remove('active');
        consoleMonitorEl.classList.remove('active');
        stopMonitor();
      } else if (currentTab === 'build') {
        consoleBuildEl.classList.add('active');
        consoleMonitorEl.classList.remove('active');
        stopMonitor();
      } else {
        consoleBuildEl.classList.remove('active');
        consoleMonitorEl.classList.add('active');
        startMonitor(btn.dataset.flashPort);
      }
    }
  });
});


// Add environment listener
addEnvSelectEl.addEventListener('change', async () => {
  const selectedEnv = addEnvSelectEl.value;
  if (!selectedEnv || !selectedProject) return;

  if (!confirm(`Are you sure you want to add the [env:${selectedEnv}] configuration to this project's platformio.ini?`)) {
    addEnvSelectEl.value = "";
    return;
  }

  addEnvSelectEl.disabled = true;

  try {
    const res = await fetch('/api/project/env', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        projectPath: selectedProject.path,
        envName: selectedEnv
      })
    });
    const result = await res.json();

    if (result.success) {
      const currentPath = selectedProject.path;
      const currentEnv = selectedEnv;

      await loadProjects();

      const updatedProj = projects.find(p => p.path === currentPath);
      if (updatedProj) {
        selectProject(updatedProj);
        envSelectEl.value = currentEnv;
        onEnvChanged();
      }
    } else {
      alert('Failed to add environment: ' + (result.error || 'Unknown error'));
    }
  } catch (err) {
    alert('Error adding environment: ' + err.message);
  } finally {
    addEnvSelectEl.disabled = false;
    addEnvSelectEl.value = "";
  }
});

// Event Listeners
btnRefreshProjects.addEventListener('click', loadProjects);
btnRefreshPorts.addEventListener('click',loadPorts);

btnBuildFlash.addEventListener('click', () => {
  if (isFlashing) {
    ws.send(JSON.stringify({type:'kill-build'}));
    return;
  }

  if (!selectedProject || !selectedProject.isPlatformIO) return;
  if (ws && ws.readyState === WebSocket.OPEN) {
    if (flashRequested) return;
    flashRequested=true;
    document.getElementById('flash-error').hidden=true;
    document.getElementById('flash-error').textContent='';
    targetResult.textContent='Identifying board…';
    logBuildOutputEl.textContent='Checking board before flashing…\n';
    document.querySelector('[data-tab="build"]').click();
    ws.send(JSON.stringify({
      type: 'run-upload',
      payload: {
        projectDir: selectedProject.path,
        env: envSelectEl.value,
        port: portSelectEl.value,
        setup: boardSetup.payload(),
        auto:true
      }
    }));
  } else {
    logBuildOutputEl.textContent += '\n[System] WebSocket not connected.\n';
  }
});

btnClearConsole.addEventListener('click', () => {
  if (currentTab === 'build') {
    logBuildOutputEl.textContent = '';
  } else {
    logMonitorOutputEl.textContent = '';
  }
});

// Auto-refresh project build freshness when returning to this browser tab or periodically while idle
window.addEventListener('focus', () => {
  if (!isFlashing) loadProjects({ silent: true });
});
setInterval(() => {
  if (!isFlashing && document.visibilityState === 'visible') {
    loadProjects({ silent: true });
  }
}, 5000);

// Initialization
connectWS();
loadProjects();
loadPorts();

// Measure both states so native details can animate to content height.
document.addEventListener('click',event=>{
  const summary=event.target.closest('summary');
  const box=summary?.parentElement;
  if (box?.tagName!=='DETAILS' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  event.preventDefault();
  if (box.dataset.animating) return;
  box.dataset.animating='true';
  const start=box.offsetHeight;
  const expand=!box.open;
  box.open=expand;
  const end=box.offsetHeight;
  box.open=true;
  const anim=box.animate([{height:start+'px',overflow:'hidden'},{height:end+'px',overflow:'hidden'}],
    {duration:250,easing:'ease-in-out'});
  anim.onfinish=()=>{box.open=expand;delete box.dataset.animating;};
});
