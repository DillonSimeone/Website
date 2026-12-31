// Structural candidates for review. Never print source, credentials or device settings.
const { current, measure } = require('./footprint');
const items = current();
const pairs = new Map();
const totals = measure(items, (from, to, line) => {
  const key = from + '\0' + to;
  if (!pairs.has(key)) {
    pairs.set(key, { from, to, firstNormalizedLine: line, repeated: 0 });
  }
  pairs.get(key).repeated++;
});

const signatures = {
  station: /\bWiFi\.begin\s*\(|portalSession::startStation|shared_wifi::StaMonitor/,
  accessPoint: /\bWiFi\.softAP\s*\(/,
  captiveDns: /\bDNSServer\b|portalSession::captive/,
  bleNotify: /bleNotifications::publish|\.notify\s*\(|->notify\s*\(/,
  bleLifecycle: /onDisconnect\s*\(|onSubscribe\s*\(/,
  storage: /storageSchema::|settingsPublish::|\bPreferences\s+\w+/,
  replacement: /[.]rename\s*\(|settingsPublish::save/,
  radio: /esp_now_(?:send|init|register_recv_cb)\s*\(|espNowReceive::listen/
};
const candidates = {};
for (const [key, pattern] of Object.entries(signatures)) {
  candidates[key] = items.filter(([name, data]) =>
    /^PlatformIO\/.*\.(cpp|ino|h|hpp|c)$/.test(name) && !/\/tests?\//.test(name) &&
    pattern.test(data.toString().replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')))
    .map(([name]) => name).sort();
}
console.log(JSON.stringify({
  repeated: totals.repeated,
  matches: [...pairs.values()].sort((a, b) => b.repeated - a.repeated),
  candidates
}, null, 2));
