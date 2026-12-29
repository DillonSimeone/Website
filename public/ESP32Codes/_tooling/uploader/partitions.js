const fs = require('node:fs');

function parsePartitionsBin(binPath) {
  if (!fs.existsSync(binPath)) {
    return null;
  }
  try {
    const buf = fs.readFileSync(binPath);
    const out = { appOffset: null, otaOffset: null, fsOffset: null };
    for (let off = 0; off + 32 <= buf.length; off += 32) {
      if (buf.readUInt16LE(off) !== 0x50AA) {
        break;
      }
      const type = buf[off + 2];
      const subtype = buf[off + 3];
      const partOffset = buf.readUInt32LE(off + 4);
      const rawName = buf.subarray(off + 12, off + 28);
      const zeroIdx = rawName.indexOf(0);
      const name = (zeroIdx >= 0 ? rawName.subarray(0, zeroIdx) : rawName).toString('ascii').toLowerCase();
      const hex = '0x' + partOffset.toString(16);

      if (type === 0 && (subtype === 0 || (subtype >= 0x10 && subtype <= 0x1f)) && !out.appOffset) {
        out.appOffset = hex;
      } else if (type === 1 && (subtype === 0x00 || name === 'otadata') && !out.otaOffset) {
        out.otaOffset = hex;
      } else if (type === 1 && (subtype === 0x82 || subtype === 0x81 || name.includes('spiffs') || name.includes('littlefs') || name.includes('fat')) && !out.fsOffset) {
        out.fsOffset = hex;
      }
    }
    return out;
  } catch {
    return null;
  }
}

module.exports = { parsePartitionsBin };
