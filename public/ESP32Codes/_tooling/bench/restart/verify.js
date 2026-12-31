const fs = require('node:fs');
const { diagnostics } = require('../../uploader/boot-diagnostics');

function verify(text) {
  const boots = new Set();
  const groups = [];
  let image;
  let group;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('@C3BOOT ')) {
      if (line.endsWith(' HYGIENE_REBOOT') !== Boolean(groups.length && line.split(' ')[4] !== groups[0].id)) {
        throw Error('Unexpected or missing reboot intent');
      }
      const id = line.split(' ')[4];
      if (id !== group?.id) {
        if (boots.has(id)) {
          throw Error('Repeated boot identity');
        }
        boots.add(id);
        group = { id, parser: diagnostics('restart-bench'), count: 0 };
        groups.push(group);
      }
    }
    if (line.startsWith('@RESTART')) {
      const match = /^@RESTART (\d+) 20 (RUN|DONE)$/.exec(line);
      const cycle = groups.length - 1;
      if (!group || !match || Number(match[1]) !== cycle || match[2] !== (cycle === 20 ? 'DONE' : 'RUN')) {
        throw Error('Failed RTC checkpoint or missing cycle');
      }
      group.count++;
    }
    if (line.startsWith('@C3BOOT') || !/^rst:0x/i.test(line)) {
      group?.parser.push(line + '\n');
    }
  }
  if (groups.length !== 21) {
    throw Error('Expected cold boot plus 20 unique software resets');
  }
  for (const [index, entry] of groups.entries()) {
    const result = entry.parser.finish();
    image ??= result.elf;
    if (entry.count < 3 || result.status !== 'pass' || result.elf !== image ||
        result.reset !== (index ? 'HYGIENE_REBOOT' : 'power-on')) {
      throw Error('Incomplete or unhealthy restart cycle ' + index);
    }
  }
  return { cycles: groups.length - 1, image };
}

module.exports = { verify };
if (require.main === module) {
  console.log(verify(fs.readFileSync(process.argv[2], 'utf8')));
}
