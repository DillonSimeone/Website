const path = require('node:path');
const fs = require('node:fs');

const ember = path.resolve(__dirname, '../../PlatformIO/03_Visuals_Art/Ember/firmware');

function nativeEmber(project, env, found) {
  return path.resolve(project) === ember && ['esp32c3', 'audio'].includes(env) &&
    found.chip === 'esp32c3' && /\b303a:1001\b/i.test(found.hwid || '') && !!found.port;
}

// Only the known C3 min_spiffs layout is supported. Refuse a changed table
// or an unexpected image size instead of guessing a flash offset.
function finalImage(buildDir, table) {
  const image = path.join(buildDir, 'littlefs.bin');
  const data = fs.readFileSync(path.join(buildDir, 'partitions.bin'));
  if (!data.equals(table)) {
    throw Error('Partition table changed while building LittleFS.');
  }
  let found = false;
  for (let i = 0; i + 32 <= data.length && data.readUInt16LE(i) === 0x50aa; i += 32) {
    const start = data.readUInt32LE(i + 4);
    const end = start + data.readUInt32LE(i + 8);
    if (start >= 0x3f0000 || end <= 0x3d0000) {
      continue;
    }
    if (found || data[i + 2] !== 1 || data[i + 3] !== 0x82 ||
        start !== 0x3d0000 || end !== 0x3f0000 || data.readUInt32LE(i + 28) !== 0) {
      throw Error('Unexpected Ember C3 filesystem layout.');
    }
    found = true;
  }
  if (!found || fs.statSync(image).size !== 0x20000) {
    throw Error('Expected the Ember C3 128 KiB LittleFS partition and image.');
  }
  return { offset: '0x3d0000', path: image };
}

function plan(project, env, found, tool, runId) {
  if (!nativeEmber(project, env, found) || !(tool?.major >= 5)) {
    return null;
  }
  return { runId, port: found.port, hwid: found.hwid, tool: { ...tool, hwid: found.hwid, watchdog: true } };
}

function verifyPort(session, ports) {
  if (!ports.some(item => item.port === session.port && item.hwid === session.hwid)) {
    throw Error('Ember USB port changed during upload. Reconnect the selected C3 and retry.');
  }
}

// Write the same five artifacts as Quick Flash in a single connection.
// Explicitly match the entire partition map before using the boot offsets.
function images(dir, table, bootApp) {
  const filesystem = finalImage(dir, table);
  const layout = [
    [1, 2, 0x9000, 0x5000], [1, 0, 0xe000, 0x2000],
    [0, 16, 0x10000, 0x1e0000], [0, 17, 0x1f0000, 0x1e0000],
    [1, 130, 0x3d0000, 0x20000], [1, 3, 0x3f0000, 0x10000]
  ];
  if (table.length !== 3072 || !layout.every(([type, subtype, offset, size], i) => {
    const pos = i * 32;
    return table.readUInt16LE(pos) === 0x50aa && table[pos + 2] === type && table[pos + 3] === subtype &&
      table.readUInt32LE(pos + 4) === offset && table.readUInt32LE(pos + 8) === size &&
      table.readUInt32LE(pos + 28) === 0;
  }) || table.readUInt16LE(layout.length * 32) === 0x50aa) {
    throw Error('Expected the Ember C3 min_spiffs partition table.');
  }
  function checked(offset, file, capacity) {
    const size = file && fs.statSync(file).size;
    if (!size || size > capacity) {
      throw Error('Missing or oversized Ember image at ' + offset);
    }
    return { offset, path: file };
  }
  return [
    checked('0x0000', path.join(dir, 'bootloader.bin'), 0x8000),
    checked('0x8000', path.join(dir, 'partitions.bin'), 0x1000),
    checked('0xe000', bootApp, 0x2000),
    checked('0x10000', path.join(dir, 'firmware.bin'), 0x1e0000),
    filesystem
  ];
}

module.exports = { nativeEmber, plan, finalImage, verifyPort, images };
