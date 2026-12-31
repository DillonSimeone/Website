// Assemble the legacy analogWrite sketch locally, without publishing settings.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../PlatformIO/04_Communications');
const name = 'ESP32WebsiteControlledPWM';
const source = path.join(root, name + '_legacy', name + '.ino');
const folder = path.join(root, name, '.pio/arduino-export', name);
const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
fs.mkdirSync(folder, { recursive: true });
for (const header of ['PortalSession.h', 'StationStartup.h', 'PwmPortal.h', 'PwmPage.h']) {
  const base = header.startsWith('Pwm') ? 'shared' : '../00_SharedCode/PortalSession/src';
  fs.writeFileSync(path.join(folder, header), read(path.join(root, base, header)));
}
const sketch = read(source).replace('../../00_SharedCode/PortalSession/src/', '').replace('../shared/PwmPortal.h', 'PwmPortal.h');
fs.writeFileSync(path.join(folder, name + '.ino'), sketch);
console.log('Private sketch written to', folder);
