const { target } = require('./uploader/toolchains');

function environments(content) {
  const sections = Object.create(null);
  let current;
  for (const line of content.split(/\r?\n/)) {
    const header = line.match(/^\s*\[([^\]]+)\]/);
    if (header) {
      current = sections[header[1]] = { lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  const envs = Object.create(null);
  for (const name of Object.keys(sections)) {
    if (name.startsWith('env:') && name !== 'env:native-test') {
      envs[name.slice(4)] = { options: target(sections, name) };
    }
  }
  return envs;
}

module.exports = { environments };
