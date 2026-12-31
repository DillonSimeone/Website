const { StringDecoder } = require('node:string_decoder');

const faults = [
  [/guru meditation|panic(?:'ed|ed| abort| handler)|^panic:|abort\(\) was called|assert(?:ion)? failed|stack canary|stack overflow/i, 'panic'],
  [/watchdog (?:got triggered|timeout|timer expired)|(?:task|int)_wdt:|WDT.*RESET|previous boot reset was caused by watchdog/i, 'watchdog'],
  [/brownout (?:detected|detector|lockout active)|BROWN_OUT_RESET/i, 'brownout'],
  [/invalid header:|no bootable app|flash read err|invalid partition table|checksum failed/i, 'flash-error'],
  [/littlefs (?:mount failed|unavailable)|settings unreadable|storage unavailable or unsupported|config.json invalid|runtime.json invalid|failed to mount filesystem/i, 'storage-error'],
  [/driver init failed|engine begin failed|render task allocation failed|startup mutex allocation failed|ESP-NOW setup failed|I2S microphone setup failed/i, 'initialization-error']
];

const variants = {
  'doorbell-leader': 'service cycles',
  'doorbell-follower': 'service cycles',
  'doorbell-repeater': 'service cycles',
  'restart-bench': 'test cycles',
  bench: 'ADC windows',
  'haxel-wifi': 'motor engine ticks',
  'haxel-ble': 'motor engine ticks',
  ember: 'rendered frames',
  'ember-audio': 'rendered frames',
  'wireless-leader': 'queued ESP-NOW packets'
};

const signature = /^@C3BOOT 1 ([a-z-]+) ([0-9a-f]{64}) ([0-9a-f]{8}) (\d{1,2}) (\d{1,5}) (\d{1,10}) (ok|boot-failed|engine-fault|brownout-lockout)( HYGIENE_REBOOT)?$/;
const reasons = ['unknown', 'power-on', 'external', 'software', 'panic', 'interrupt watchdog',
  'task watchdog', 'watchdog', 'deep sleep', 'brownout', 'SDIO', 'USB', 'JTAG', 'eFuse', 'power glitch', 'CPU lockup'];

// Never store or return arbitrary log lines. They can contain network settings.
function diagnostics(expected, notify = () => {}, monitor = false, clock = Date.now) {
  const decoder = new StringDecoder('utf8');
  const errors = new Set();
  let partial = '';
  let bytes = 0;
  let boots = 0;
  let first;
  let last;
  let receivedAt;
  let samples = 0;
  let advances = 0;
  let lastAdvance = 0;
  function fault(code) {
    if (!errors.has(code)) {
      errors.add(code);
      notify(code);
    }
  }
  function line(raw) {
    const text = raw.replace(/\x1b\[[0-9;]*m/g, '').trim();
    if (/^rst:0x/i.test(text)) {
      if (!monitor && (++boots > 1 || last)) {
        fault('reboot-loop');
      }
    }
    for (const [match, code] of faults) {
      if (match.test(text)) {
        fault(code);
      }
    }
    if (!text.startsWith('@C3BOOT')) {
      return;
    }
    const match = signature.exec(text);
    if (!match || !Object.hasOwn(variants, match[1]) || /^0+$/.test(match[2])) {
      fault('invalid-boot-record');
      return;
    }
    const [, variant, elf, boot, reset, uptime, count, status] = match;
    const ms = Number(uptime);
    const work = Number(count);
    const cause = Number(reset);
    const hygiene = Boolean(match[8]);
    if (hygiene && cause !== 3) {
      fault('invalid-boot-record');
    }
    if (ms > 40000 || work > 0xffffffff || cause >= reasons.length) {
      fault('invalid-boot-record');
      return;
    }
    if (expected && variant !== expected) {
      fault('wrong-variant');
    }
    if (status !== 'ok') {
      fault(status);
    }
    if ([4, 5, 6, 7, 9, 14, 15].includes(cause)) {
      fault(reasons[cause]);
    }
    if (monitor && last && last.boot !== boot) {
      last = first = undefined;
      advances = 0;
      errors.clear();
    }
    receivedAt = clock();
    if (last && (last.boot !== boot || ms < last.ms || cause !== last.cause)) {
      fault('reboot-loop');
    }
    if (last && (last.elf !== elf || last.variant !== variant)) {
      fault('firmware-changed');
    }
    if (last && (ms <= last.ms || work < last.work)) {
      fault('non-monotonic-sample');
    }
    if (!first) {
      lastAdvance = ms;
      notify(variant + ' boot, reset ' + (hygiene ? 'HYGIENE_REBOOT' : reasons[cause]));
    } else if (work > last.work) {
      advances++;
      lastAdvance = ms;
      if (advances === 2) {
        notify(variants[variant] + ' advancing');
      }
    }
    last = { variant, elf, boot, cause, hygiene, ms, work };
    first ??= last;
    samples++;
  }
  function push(data) {
    bytes += data.length;
    const lines = (partial + decoder.write(Buffer.from(data))).split(/[\r\n]+/);
    partial = lines.pop().slice(-2048);
    lines.forEach(line);
  }
  function finish() {
    line(partial + decoder.end());
    if (last && last.ms - lastAdvance >= 4000) {
      fault('stalled');
    }
    if (last && clock() - receivedAt >= 4000) {
      fault('heartbeat-lost');
    }
    const stableMs = last ? last.ms - first.ms : 0;
    const missing = !bytes ? 'No serial output' : !last ? 'No supported boot record' :
      !expected ? 'No acceptance profile for this target' : !last.cause ? 'Unknown reset reason' :
        samples < 3 || stableMs < 2000 ? 'Need at least three samples across two seconds' :
          advances < 2 ? 'Insufficient progress' : '';
    return {
      status: errors.size ? 'fail' : missing ? 'inconclusive' : 'pass',
      detail: errors.size ? [...errors].join(', ') : missing || 'Startup and progress checks passed',
      faults: [...errors], bytes, samples, stableMs,
      variant: last?.variant, elf: last?.elf, boot: last?.boot, reset: last?.hygiene ? 'HYGIENE_REBOOT' : reasons[last?.cause],
      work: last && { unit: variants[last.variant], start: first.work, end: last.work }
    };
  }
  return { push, finish };
}

module.exports = { diagnostics };
