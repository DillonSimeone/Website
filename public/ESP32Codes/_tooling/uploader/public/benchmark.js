const benchmarkPanel = (() => {
  const element = name => document.getElementById('benchmark-' + name);
  const panel = element('panel');
  const run = element('run');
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
      budgetStatus.textContent = (budget.passed ? 'Within budget' : 'Over budget') + ' (' + budget.source +
        '). Negative values show bytes over budget. Saving a reference leaves budgets unchanged.';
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
    for (const key of ['Flash', 'RAM']) {
      const size = current?.sizes[key];
      const delta = comparison?.sizes[key].deltaBytes;
      const row = body.insertRow();
      const values = [key === 'RAM' ? 'Static RAM' : key, reference?.sizes[key].usedBytes,
        size?.usedBytes, delta > 0 ? '+' + delta.toLocaleString() : delta,
        size && size.limitBytes - size.usedBytes, budget?.[key].budgetBytes, budget?.[key].remainingBytes];
      if (budget?.[key].remainingBytes < 0) {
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
      selection = null;
      return;
    }
    const key = 'baseline.v2.' + JSON.stringify([project.name, env]);
    if (selection?.key === key) {
      return;
    }
    selection = { key, projectDir: project.path, env };
    element('target').textContent = project.title + ' / ' + env;
    render();
  }

  run.onclick = async () => {
    if (running || !selection || isFlashing) {
      return;
    }
    const { key, projectDir, env } = selection;
    busy(true);
    budgetStatus.hidden = true;
    table.hidden = true;
    status.textContent = 'Compiling ' + env + '. Progress appears in the build log.';
    logBuildOutputEl.textContent = '';
    document.querySelector('[data-tab="build"]').click();
    try {
      const response = await fetch('/api/benchmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir, env })
      });
      const report = await response.json();
      if (!response.ok) {
        throw Error(report.error);
      }
      reports.set(key, report);
      busy(false);
      if (selection?.key === key) {
        render();
      }
    } catch (error) {
      busy(false);
      if (selection?.key === key) {
        status.textContent = error.message;
      }
    }
  };

  save.onclick = () => {
    const current = reports.get(selection.key);
    if (current && !running) {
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
