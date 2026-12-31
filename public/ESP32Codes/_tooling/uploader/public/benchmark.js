const benchmarkPanel = (() => {
  const element = name => document.getElementById('benchmark-' + name);
  const panel = element('panel');
  const run = element('run');
  const promote = element('promote');
  const save = element('save');
  const stop = element('stop');
  const status = element('status');
  const table = element('sizes');
  const budgetStatus = element('budget');
  const reports = new Map();
  let selection;
  let running = false;

  function busy(active) {
    running = active;
    run.disabled = active;
    promote.disabled = active;
    stop.hidden = !active;
    save.disabled = active || !reports.has(selection?.key) || localStorage.getItem(selection.key) === JSON.stringify(reports.get(selection.key));
  }

  function render() {
    table.hidden = true;
    budgetStatus.hidden = true;
    if (!selection) {
      return;
    }
    const current = reports.get(selection.key);
    const budget = current?.budget;
    if (budget) {
      budgetStatus.hidden = false;
      budgetStatus.classList.toggle('over-budget', !budget.passed);
      budgetStatus.textContent = (budget.passed ? 'Fits target capacity. ' : 'Target capacity exceeded. ') +
        'Use the .bin row for application space. Static RAM excludes heap and task stacks.';
    }
    const stored = localStorage.getItem(selection.key);
    let reference;
    try {
      reference = stored && JSON.parse(stored);
    } catch {
      status.textContent = 'Unreadable reference. Build and save a replacement.';
      return;
    }
    save.textContent = reference ? 'Replace reference' : 'Save reference';
    save.disabled = running || !current || current.measuredAt === reference?.measuredAt;
    const note = reference ? 'Reference from ' + new Date(reference.measuredAt).toLocaleString() :
      'Save a measured build here to compare later changes in this browser.';
    status.textContent = current ? (current.elapsedMs / 1000).toFixed(1) + ' s build. ' + note : note;
    if (!current && !reference) {
      return;
    }
    let comparison;
    if (current && reference) {
      try {
        comparison = compareBuilds(current, reference);
      } catch (error) {
        status.textContent = error.message;
      }
    }
    const body = table.querySelector('tbody');
    body.replaceChildren();
    for (const [key, label] of [['Flash', 'Linked flash'], ['image', 'App slot (.bin)'], ['RAM', 'Static RAM']]) {
      const size = current?.sizes[key];
      const prior = reference?.sizes[key];
      const delta = key === 'image' ? (comparison && prior?.limitBytes === size?.limitBytes && prior
        ? size.usedBytes - prior.usedBytes : undefined) : comparison?.sizes[key]?.deltaBytes;
      const row = body.insertRow();
      const values = [label, prior?.usedBytes,
        size?.usedBytes, delta > 0 ? '+' + delta.toLocaleString() : delta,
        size?.limitBytes, size && size.limitBytes - size.usedBytes, budget?.[key]?.budgetBytes];
      if (size && size.usedBytes > size.limitBytes) {
        row.classList.add('over-budget');
      }
      for (const value of values) {
        row.insertCell().textContent = value?.toLocaleString() ?? 'N/A';
      }
    }
    table.hidden = false;
  }

  function select(project, env) {
    panel.hidden = project?.envMeta?.[env]?.chip !== 'esp32c3';
    if (panel.hidden) {
      promotionPanel.clear();
      selection = null;
      return;
    }
    const key = 'baseline.v2.' + JSON.stringify([project.name, env]);
    if (selection?.key === key) {
      return;
    }
    promotionPanel.clear();
    selection = { key, projectDir: project.path, env };
    element('target').textContent = project.title + ' / ' + env;
    render();
  }

  run.onclick = () => measure(false);
  promote.onclick = () => measure(true);

  async function measure(promotion) {
    if (running || !selection || isFlashing) {
      return;
    }
    const { key, projectDir, env } = selection;
    promotionPanel.clear();
    const reference = localStorage.getItem(key);
    reports.delete(key);
    busy(true);
    budgetStatus.hidden = true;
    table.hidden = true;
    status.textContent = (promotion ? 'Checking readiness for ' : 'Compiling ') + env + '. Progress appears in the build log.';
    logBuildOutputEl.textContent = '';
    document.querySelector('[data-tab="build"]').click();
    try {
      const response = await fetch(promotion ? '/api/promotion' : '/api/benchmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir, env })
      });
      const report = await response.json();
      if (!response.ok) {
        throw Error(report.error);
      }
      const result = promotion ? report.measurement : report;
      if (result) {
        reports.set(key, result);
      }
      busy(false);
      if (selection?.key === key) {
        render();
        if (promotion) {
          promotionPanel.show(report, reference);
        }
      }
    } catch (error) {
      busy(false);
      if (selection?.key === key) {
        status.textContent = error.message;
      }
    }
  }

  save.onclick = () => {
    const current = reports.get(selection.key);
    if (current && !running) {
      promotionPanel.clear();
      localStorage.setItem(selection.key, JSON.stringify(current));
      render();
    }
  };
  stop.onclick = () => {
    if (running && ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'stop-benchmark' }));
    }
  };
  return { select, busy, running: () => running };
})();
