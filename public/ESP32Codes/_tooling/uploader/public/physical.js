// A C3Bench run verifies the rig. Only Ember's own telemetry can verify its application.
function fixtureSummary(data) {
  const invalid = () => {
    throw Error('Choose a C3Bench v1 JSON report from this fixture.');
  };
  const { port, started, finished, mic, led } = data || {};
  const duration = Date.parse(finished) - Date.parse(started);
  if (data?.version !== 1 || !/^COM[1-9]\d*$/i.test(port) || !(duration > 0) ||
      !['voice', 'phone', 'inspect', 'tones'].includes(mic?.mode) ||
      !['pass', 'fail'].includes(led?.sequence) || !['pass', 'fail', 'pending'].includes(led.visual) ||
      !['pass', 'fail', 'pending'].includes(mic.status)) {
    invalid();
  }
  const quiet = mic.quiet;
  if (![quiet?.min, quiet?.max, quiet?.samples, quiet?.clipped, quiet?.medianRms].every(Number.isFinite) ||
      quiet.min < 0 || quiet.max > 4095 || quiet.min > quiet.max || quiet.samples <= 0 || quiet.clipped < 0) {
    invalid();
  }
  const hits = Array.isArray(mic.bursts) ? mic.bursts.map(item => item.hits) : [];
  if (mic.status === 'pass' && (mic.mode === 'inspect' || quiet.clipped > quiet.samples * 0.01 ||
      quiet.max - quiet.min < 3 || hits.length !== 2 || !hits.every(n => Number.isInteger(n) && n >= 2 && n <= 9))) {
    invalid();
  }
  if (led.sequence === 'pass' && led.steps?.map(step => step.color).join(',') !== 'red,green,blue,white,off') {
    invalid();
  }
  return { port, started, finished, sequence: led.sequence, visual: led.visual, mic: mic.status,
    mode: mic.mode, quietRms: quiet.medianRms, hits };
}

function physicalGates(report, evidence, gates) {
  const isEmber = report.project === 'Ember' && report.env === 'audio';
  const isFixture = report.project === 'C3Bench' && report.env === 'esp32c3';
  if (!isEmber && !isFixture) {
    return {};
  }
  const result = {};
  const device = isEmber && evidence?.ember;
  const rig = evidence?.fixture;
  if (rig) {
    const age = Date.parse(device?.started || report.finishedAt) - Date.parse(rig.finished);
    const paired = !device || (device.port === rig.port && age >= 0 && age <= 3600000);
    if (paired) {
      result.fixture = rig;
      const values = [rig.sequence, rig.visual, rig.mic];
      const status = values.includes('fail') ? 'fail' : values.includes('pending') ? 'pending' : 'pass';
      if (isFixture && status === 'pending') {
        result.awaiting = true;
      }
      gates.push({ name: 'C3Bench control', status, detail: rig.port + ' · ' + rig.finished +
        ' · LED timing ' + rig.sequence + ' · Visual ' + rig.visual + ' · Mic (' + rig.mode + ') ' + rig.mic +
        ' · Fixture evidence only' });
    } else {
      gates.push({ name: 'C3Bench control', status: 'pending', detail: 'Excluded. Use the same port within one hour before the Ember run.' });
    }
  }
  if (isEmber && evidence?.interrupted) {
    gates.push({ name: 'Ember response', status: 'pending', detail: 'Awaiting a completed test on this build.' });
    result.awaiting = true;
  }
  if (device) {
    const matches = device.project === 'Ember' && device.env === 'audio' && device.mode === 'ember-phone' &&
      /^[a-f0-9]{64}$/.test(device.elf) && device.elf === report.firmware?.elfSha256;
    if (!matches) {
      gates.push({ name: 'Ember response', status: 'pending', detail: 'Different application ELF. Hardware run excluded.' });
      result.awaiting = true;
    } else {
      result.ember = device;
      const samples = device.windows;
      const valid = device.rmtErrors === 0 && device.blue === 5 &&
        ['quiet', 'first', 'gap', 'second', 'recovery'].every(name => {
          const sample = samples?.[name];
          return sample && sample.firstWrite < sample.lastWrite && sample.firstMs < sample.lastMs &&
            Number.isInteger(sample.hits) && sample.hits >= 0 && sample.hits <= sample.samples &&
            (['first', 'second'].includes(name) ? sample.hits >= 4 : sample.hits < 4);
        });
      const status = !valid && device.status === 'pass' ? 'fail' : device.status === 'pass' ? 'pass' : device.status === 'fail' ? 'fail' : 'pending';
      const visual = ['pass', 'fail'].includes(device.visual) ? device.visual : 'pending';
      gates.push({ name: 'Ember response', status, detail: device.port + ' · ' + device.detail +
        ' · Offline one-pixel filesystem · ' + device.finished });
      gates.push({ name: 'Ember visible output', status: visual, detail: 'Operator observation during the two pulses' });
      result.awaiting = status === 'pending' || visual === 'pending';
    }
  }
  return result;
}

if (typeof module !== 'undefined') {
  module.exports = { fixtureSummary, physicalGates };
}
