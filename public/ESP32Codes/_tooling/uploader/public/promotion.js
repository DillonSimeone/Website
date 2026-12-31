const promotionPanel = (() => {
  const element = id => document.getElementById('promotion-' + id);
  const panel = element('report');
  const checks = element('bench');
  let current;
  let refresh;

  function clear() {
    panel.hidden = true;
    current = null;
    element('field').hidden = true;
    element('field').onclick = null;
    element('field-status').textContent = '';
    refresh = null;
    element('import').onchange = null;
    element('import').value = '';
    element('import-status').textContent = '';
    checks.replaceChildren();
  }

  function show(report, stored) {
    clear();
    panel.hidden = false;
    const confirmations = [];
    let fieldSha256;
    let evidence = acceptancePanel.latest();
    const physical = acceptancePanel.evidence();
    element('fixture').hidden = !(report.project === 'C3Bench' ||
      (report.project === 'Ember' && report.env === 'audio'));
    const update = () => {
      current = assessReadiness(report, stored, confirmations, evidence, physical);
      if (fieldSha256) {
        current.fieldSha256 = fieldSha256;
      }
      element('field').hidden = !report.fieldToken || current.decision !== 'Ready for promotion';
      element('decision').textContent = current.decision;
      element('decision').classList.toggle('ready', current.decision === 'Ready for promotion');
      const rows = element('gates');
      rows.replaceChildren();
      for (const gate of current.gates) {
        const row = rows.insertRow();
        row.className = 'gate-' + gate.status;
        for (const text of [gate.name, gate.status.toUpperCase(), gate.detail]) {
          row.insertCell().textContent = text;
        }
      }
      checks.disabled = !current.reference || current.decision === 'Blocked';
    };
    element('import').onchange = async event => {
      const file = event.target.files[0];
      if (!file) {
        return;
      }
      const active = refresh;
      try {
        if (file.size > 32768) {
          throw Error('Oversized report');
        }
        const input = JSON.parse(await file.text());
        if (active !== refresh) {
          return;
        }
        const summary = fixtureSummary(input);
        if (summary.port !== portSelectEl.value || Math.abs(Date.now() - Date.parse(summary.finished)) > 3600000) {
          throw Error('Select the matching port and a recent run.');
        }
        physical.fixture = summary;
        element('import-status').textContent = 'Attached ' + summary.port + ' control. Review the fixture gate.';
        update();
      } catch {
        if (active === refresh) {
          element('import-status').textContent = 'Choose a valid C3Bench JSON from the selected port within the last hour.';
        }
      }
    };
    const field = element('field');
    const status = element('field-status');
    field.disabled = false;
    field.onclick = async () => {
      const active = refresh;
      field.disabled = true;
      status.textContent = 'Building a separate application image with serial diagnostics compiled out.';
      try {
        const response = await fetch('/api/deployment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: report.fieldToken, confirmations, reference: stored, serial: evidence, physical })
        });
        if (!response.ok) {
          throw Error((await response.json()).error);
        }
        const blob = await response.blob();
        if (active !== refresh || field.hidden) {
          return;
        }
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = report.project + '-' + report.env + '-field.bin';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        fieldSha256 = response.headers.get('X-Field-SHA256');
        current.fieldSha256 = fieldSha256;
        status.textContent = 'Application only. Test this distinct image on a spare board. SHA-256 ' + current.fieldSha256;
      } catch (error) {
        if (active === refresh) {
          status.textContent = error.message;
        }
      } finally {
        if (active === refresh) {
          field.disabled = false;
        }
      }
    };
    refresh = data => {
      if (data.mode === 'interrupted-response') {
        physical.interrupted = true;
        physical.ember = undefined;
        update();
        return;
      }
      if (data.mode === 'ember-phone' || data.led) {
        if (data.mode === 'ember-phone') {
          physical.interrupted = false;
          physical.ember = data;
        } else {
          physical.fixture = fixtureSummary(data);
        }
        confirmations.length = 0;
        for (const checkbox of checks.querySelectorAll('input')) {
          checkbox.checked = false;
        }
        update();
        return;
      }
      if (data.mode === 'reset' && (!current.serialAcceptance || data.cycles.some(c => c.elf === report.firmware?.elfSha256))) {
        evidence = data;
        update();
      }
    };
    update();
    element('identity').textContent = report.project + ' / ' + report.env + ' · ' +
      new Date(report.finishedAt).toLocaleString() + ' · Build ' + (report.firmware?.sha256.slice(0, 12) || 'unavailable');
    report.bench.forEach((text, i) => {
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.onchange = () => {
        confirmations[i] = checkbox.checked ? new Date().toISOString() : null;
        update();
      };
      label.append(checkbox, ' ' + text);
      checks.append(label);
    });
  }

  element('download').onclick = () => {
    if (!current) {
      return;
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(current, null, 2) + '\n'], { type: 'application/json' }));
    link.download = current.project + '-' + current.env + '-readiness.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  return { clear, show, attach: data => refresh?.(data) };
})();
