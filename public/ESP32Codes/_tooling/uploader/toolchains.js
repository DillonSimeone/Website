const fs = require('fs');
const path = require('path');
const {execFile} = require('child_process');

// Resolve scalar options in the same order as the environment's overrides.
// A child board= must win even if its parent occurs first in platformio.ini.
function target(sections, name) {
  function inherit(section, depth = 0) {
    if (depth > 10 || !Object.hasOwn(sections,section)) return {};
    const local = {};
    for (const raw of sections[section].lines) {
      const m = raw.match(/^\s*(platform|monitor_speed|board|board_build\.mcu|extends)\s*=\s*([^;#]+)/i);
      if (m) local[m[1].toLowerCase()] = m[2].trim();
    }
    const parents = (local.extends || '').split(',').map(s=>inherit(s.trim(),depth+1));
    return Object.assign({}, ...parents, local);
  }
  const options = {...inherit('env'), ...inherit(name)};
  const board = options.board || '';
  const id = (options['board_build.mcu'] || board).toLowerCase().replace(/[-_]/g,'');
  const chip = id.match(/esp32(c[236]|s[23]|h2|p4)/)?.[0] ||
    (/^(esp32dev|esp32doit|esp32wrover|nodemcu32)/.test(id) ? 'esp32' : '');
  return {chip, board, platform:options.platform || '', monitor_speed: options.monitor_speed};
}

function chipName(output) {
  const m = output.match(/(?:chip (?:is|type:)|detecting chip type\.{3}|connected to)\s*ESP32(?:-?(C[236]|S[23]|H2|P4))?/i);
  return m ? 'esp32'+(m[1]||'').toLowerCase() : '';
}

function usbEntry(tool, hwid) {
  return tool.major >= 5 && /\b303a:1001\b/i.test(hwid || '')
    ? ['--before', 'usb-reset', '--connect-attempts', '4'] : [];
}

function identify(tool, port, env, bench = false, hwid = '') {
  if (!tool) throw Error('No working esptool found. Install esptool to identify the board.');
  // esptool uses its ROM loader here. No firmware or filesystem write.
  // C3Bench native USB can stay in the loader after an RTS reset. On v5 use
  // a C3-only transient stub and its explicit reset. Other targets retain ROM-only probing.
  const reset = bench && tool.major >= 5 ? ['--chip', 'esp32c3', '--after', 'watchdog-reset'] : ['--no-stub'];
  const args = [...tool.baseArgs, '--port', port, ...usbEntry(tool, hwid), ...reset,
    tool.major >= 5 ? 'read-mac' : 'read_mac'];
  return new Promise((resolve,reject)=>{
    execFile(tool.cmd,args,{env,timeout:15000,windowsHide:true},(err,out,stderr)=>{
      const chip = chipName(out+'\n'+stderr);
      if (err || !chip) reject(Error('Cannot identify '+port+'. Check the port, close other monitors and retry.'));
      else resolve(chip);
    });
  });
}

function json(file) {
  try { return JSON.parse(fs.readFileSync(file,'utf8')); } catch { return {}; }
}

function packageDir(core, platform) {
  // pioarduino manages packages of its own and can remove same-named
  // registry tools. Keep its native layout and isolate official releases.
  return /^(?:platformio\/)?espressif32\s*@\s*[\^~]?\d/i.test(platform)
    ? path.join(core,'uploader','packages','espressif32')
    : path.join(core,'packages');
}

function satisfies(actual, requested) {
  if (!actual || !requested) return false;
  if (actual === requested) return true;
  const tilde = requested.match(/^~(\d+\.\d+\.)(\d+)$/);
  return !!tilde && actual.startsWith(tilde[1]) &&
    /^\d+$/.test(actual.slice(tilde[1].length)) && Number(actual.slice(tilde[1].length))>=Number(tilde[2]);
}

async function prepare(core, meta, env, log) {
  const dest = env.PLATFORMIO_PACKAGES_DIR || packageDir(core,meta.platform);
  env.PLATFORMIO_PACKAGES_DIR = dest;
  const source = path.join(core,'packages');
  log('Shared packages: ' + dest);
  if (dest===source || dest!==packageDir(core,meta.platform)) return;
  await fs.promises.mkdir(dest,{recursive:true});
  // Seed only compatible installed registry packages. Leave all fetching,
  // dependency resolution and project lib_deps to PlatformIO.
  const release = meta.platform.split('@')[1].trim();
  const manifest = [path.join(core,'platforms','espressif32@'+release),
                    path.join(core,'platforms','espressif32')]
    .map(d=>json(path.join(d,'platform.json'))).find(p=>p.version===release);
  if (!manifest?.packages) return;
  const compiler = /^esp32c/.test(meta.chip) ? 'riscv32-esp' : 'xtensa-'+meta.chip;
  const wanted = ['framework-arduinoespressif32','tool-esptoolpy','tool-mklittlefs','toolchain-'+compiler];
  const entries = fs.existsSync(source) ? fs.readdirSync(source) : [];
  for (const name of wanted) {
    const dep = manifest.packages[name];
    if (!dep) continue;
    const matches = dir=>{
      const info = json(path.join(dir,'.piopm'));
      return info.name===name && info.spec?.owner===dep.owner && satisfies(info.version,dep.version);
    };
    const dirs = list=>list.filter(s=>s===name || s.startsWith(name+'@'));
    if (dirs(fs.readdirSync(dest)).some(d=>matches(path.join(dest,d)))) {
      log('Cached '+name+' '+dep.version);
      continue;
    }
    const found = dirs(entries).find(d=>matches(path.join(source,d)));
    if (!found || fs.existsSync(path.join(dest,name))) continue;
    log('Reusing installed '+found+' without downloading');
    const tmp = await fs.promises.mkdtemp(path.join(dest,'.seed-'));
    try {
      await fs.promises.cp(path.join(source,found),tmp,{recursive:true,verbatimSymlinks:true});
      await fs.promises.rename(tmp,path.join(dest,name));
    } catch (err) {
      await fs.promises.rm(tmp,{recursive:true,force:true});
      throw err;
    }
  }
}
module.exports = {target,chipName,identify,packageDir,prepare,usbEntry};
