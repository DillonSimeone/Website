const path = require('node:path');
const fs = require('node:fs');

// ESP-IDF app descriptor follows the 24-byte image and 8-byte first segment headers.
function appElf(bytes) {
  if (bytes.length >= 208 && bytes[0] === 0xe9 && bytes.readUInt32LE(32) === 0xabcd5432) {
    return bytes.toString('hex', 176, 208);
  }
}

function localMatches(dir, env, elf) {
  return ['uploader', 'uploader-uart', 'promotion'].filter(folder => {
    let file;
    try {
      file = fs.openSync(path.join(dir, '.pio', folder, env, 'firmware.bin'), 'r');
      const header = Buffer.alloc(208);
      return fs.readSync(file, header) === header.length && appElf(header) === elf;
    } catch {
      return false;
    } finally {
      if (file !== undefined) {
        fs.closeSync(file);
      }
    }
  });
}

module.exports = { appElf, localMatches };
