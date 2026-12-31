const acceptancePanel = (() => {
  const element = id => document.getElementById('acceptance-' + id);
  const panel = element('panel');
  const status = element('status');
  const buttons = [...panel.querySelectorAll('[data-mode]')];
  let selection;
  let controller;
  let report;
  let fixture;
  let ember;
  let serial;
  let interrupted = false;

  function evidence() {
    const port = selection?.port;
    const recent = item => item?.port === port && Math.abs(Date.now() - Date.parse(item?.finished)) <= 3600000;
    return {
      interrupted,
      fixture: recent(fixture) ? fixture : undefined,
      ember: recent(ember) ? ember : undefined
    };
  }

  function busy(value) {
    for (const button of buttons) {
      button.disabled = value;
    }
    element('cancel').hidden = !value;
  }

  function clear() {
    controller?.abort();
    controller = null;
    busy(false);
    report = null;
    element('download').hidden = true;
    status.textContent = '';
    element('cycles').replaceChildren();
  }

  function select(project, env) {
    panel.hidden = project?.envMeta?.[env]?.chip !== 'esp32c3' || !project.envMeta[env].flashable;
    const port = portSelectEl.value;
    if (selection && port !== selection.port) {
      promotionPanel.clear();
      interrupted = false;
      serial = undefined;
      ember = undefined;
      fixture = undefined;
    }
    if (panel.hidden || selection?.projectDir !== project?.path || selection?.env !== env || selection?.port !== port) {
      clear();
      selection = panel.hidden ? null : { projectDir: project.path, env, port };
    }
    element('ember').hidden = !selection || env !== 'audio' ||
      !project.path.replaceAll('\\', '/').endsWith('/03_Visuals_Art/Ember/firmware');
    element('fixture').hidden = !selection || !project.path.replaceAll('\\', '/').endsWith('/01_Starters_Tests/C3Bench');
    element('target').textContent = selection ? [project.title, env, port || 'Select a USB port'].join(' / ') : '';
  }

  async function start({ mode, count }) {
    const cycles = Number(count);
    if (!selection?.port) {
      status.textContent = 'Select a USB port first. Auto-detect is disabled for testing.';
      return;
    }
    if (mode === 'reset' && !confirm('Restart ' + selection.port + ' for ' + cycles +
        ' boot test(s)? Motors and lights may start. Secure the hardware first.')) {
      return;
    }
    const testEmber = mode === 'ember-phone';
    if (testEmber && !confirm('Restart ' + selection.port +
        ' and play two signals through desktop audio? Watch for two green pulses on the offline Ember Audio fixture.')) {
      return;
    }
    const physical = ['inspect', 'phone', 'tones'].includes(mode);
    if (physical && !confirm('Watch the LED on ' + selection.port + '. ' +
        (mode === 'inspect' ? 'Quiet baseline only.' : 'Two tones will play on the uploader PC at its current volume.'))) {
      return;
    }
    if (testEmber) {
      interrupted = true;
      ember = undefined;
      promotionPanel.attach({ mode: 'interrupted-response' });
    }
    clear();
    const request = new AbortController();
    controller = request;
    busy(true);
    status.textContent = testEmber ? 'Watch the LED for two green pulses and a return to dim blue…' : physical ? 'Watch the LED, then keep quiet while the fixture measures…' : mode === 'reset' ? 'Probing and capturing 18 seconds per boot…' :
      'Listening for 18 seconds. Press RESET once now.';
    try {
      const response = await fetch('/api/acceptance', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...selection, mode, cycles }), signal: request.signal
      });
      const data = await response.json();
      if (controller !== request) {
        return;
      }
      if (!response.ok) {
        status.textContent = data.error || 'Test unavailable.';
        return;
      }
      report = data;
      if (testEmber) {
        const answer = prompt('Did the LED turn green twice and return to dim blue after each pulse? Y, N or cancel to skip.')?.trim().toLowerCase();
        data.visual = answer === 'y' ? 'pass' : answer === 'n' ? 'fail' : 'pending';
        interrupted = false;
        ember = data;
        status.textContent = 'Driver ' + data.status + ' · Visual ' + data.visual + ' · ' + data.detail;
        for (const [phase, values] of Object.entries(data.windows)) {
          const item = document.createElement('li');
          item.textContent = phase + ' · MAD ' + values.medianMad + ' · Green ' + values.medianGreen +
            ' · Paired hits ' + values.hits + '/' + values.samples;
          element('cycles').append(item);
        }
        element('download').hidden = false;
        promotionPanel.attach(data);
        return;
      }
      if (physical) {
        const visual = prompt('Did the LED show red, green, blue, white, then off? Type Y or N, or cancel to leave pending.');
        const answer = visual?.trim().toLowerCase();
        data.led.visual = answer === 'y' ? 'pass' : answer === 'n' ? 'fail' : 'pending';
        const checks = [data.led.sequence, data.led.visual, data.mic.status];
        data.status = checks.includes('fail') ? 'fail' : checks.includes('pending') ? 'pending' : 'pass';
        fixture = fixtureSummary(data);
        promotionPanel.attach(data);
        const quiet = data.mic.quiet;
        status.textContent = data.status.toUpperCase() + ' · LED sequence ' + data.led.sequence +
          ' · Visual ' + data.led.visual + ' · Mic ' + data.mic.status + ' · ' + data.mic.detail +
          ' · ADC ' + quiet.min + ' to ' + quiet.max + ' · Clipped ' + quiet.clipped + '/' + quiet.samples;
        element('download').hidden = false;
        return;
      }
      status.textContent = data.status.toUpperCase() + ' · ' + data.detail + ' · ' +
        (data.chip || 'Chip unverified') + ' · ' + data.cycles.length + '/' + cycles + ' captured';
      if (data.localMatches) {
        status.textContent += data.localMatches.length ? ' · ELF matches ' + data.localMatches.join(', ') :
          ' · No matching local upload or promotion image';
      }
      if (mode === 'reset') {
        serial = data;
      }
      for (const cycle of data.cycles) {
        const item = document.createElement('li');
        const work = cycle.work;
        item.textContent = [cycle.variant, cycle.reset, cycle.detail, cycle.samples + ' samples',
          cycle.stableMs + ' ms', work && work.unit + ' ' + work.start + ' → ' + work.end,
          cycle.elf && 'ELF ' + cycle.elf.slice(0, 12)].filter(Boolean).join(' · ');
        element('cycles').append(item);
      }
      element('download').hidden = false;
      promotionPanel.attach(data);
    } catch {
      if (controller === request) {
        status.textContent = 'Connection lost. Check the uploader and retry.';
      }
    } finally {
      if (controller === request) {
        controller = null;
        busy(false);
      }
    }
  }

  for (const button of buttons) {
    button.onclick = () => start(button.dataset);
  }
  element('cancel').onclick = () => {
    clear();
    status.textContent = 'Cancelled. An active chip probe may take up to 15 seconds to finish.';
  };
  element('download').onclick = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' }));
    link.download = report.project + '-' + report.env + '-acceptance.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  return { select, evidence, latest: () => serial?.port === selection?.port ? serial : undefined };
})();
