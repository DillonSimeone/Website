// Deterministic, silent cartoon. All timestamps use visible animation time.
function resuscitation(t) {
  const clamp = x => Math.max(0, Math.min(1, x));
  const first = clamp(1 - Math.abs(t - 25.7) / 0.14);
  const second = clamp(1 - Math.abs(t - 27.55) / 0.21);
  const rise = clamp((t - 25.78) / 1.62);
  const pull = clamp((t - 27.55) / 0.46);
  return {
    pads: clamp((t - 25.05) / 0.52) * clamp((28.53 - t) / 0.42),
    shock: Math.max(first, second),
    dead: t >= 25.7 && t < 28.01,
    soul: (1 - (1 - rise) ** 2) * (1 - pull ** 3),
    pull
  };
}

function soakFrame(t) {
  const days = Math.min(400, t * 16);
  const wraps = days * 86400000 / 4294967296;
  return {
    day: Math.floor(days),
    wraps: Math.floor(wraps),
    phase: wraps % 1,
    offline: days >= 96 && days < 126,
    fragmented: days >= 160 && days < 204,
    leak: days >= 204 && days < 232,
    clean: days >= 232
  };
}

function chamberClock(request, cancel, draw, speed = () => 1) {
  let elapsed = 0;
  let last = null;
  let frame = null;
  function tick(now) {
    if (last !== null) {
      // Keep a sample after the broom reaches the far wall even at 4x.
      const delta = Math.min(now - last, 80) * speed() / 1000;
      elapsed = (elapsed + Math.min(delta, 0.125)) % 30;
    }
    last = now;
    draw(elapsed);
    frame = request(tick);
  }
  return (visible, hidden, paused) => {
    if (frame !== null) {
      cancel(frame);
      frame = null;
    }
    last = null;
    if (visible && !hidden && !paused) {
      frame = request(tick);
    }
  };
}

function chamberTimeline(tests, round = 1) {
  const { labels, fixtures, campaigns, samples } = tests;
  const totalCuts = Object.values(campaigns).reduce((a, b) => a + b);
  const rows = [];
  function log(at, type, prefix, message) {
    rows.push({ at, type, prefix, message });
  }
  log(0, '', '$', 'node _tooling/regression.js');
  labels.forEach((label, i) => log(0.3 + 7.8 * i / labels.length, '', 'PASS', label));
  fixtures.forEach((name, i) => log(8.2 + 6.2 * i / fixtures.length, 'inject', 'C++', name));
  ['default haptics', 'split haptics', 'Ember RGB', 'Cymatic Cube', 'Bass Sun'].forEach((name, i) => {
    log(9 + i * 1.35, 'inject', 'INJECT', name + ' / ' + samples + ' samples');
  });
  log(0.15, 'serial', 'WARP', '16 virtual days per playback second');
  for (let i = 1; i <= tests.uptime.wraps; i++) {
    log(i * 4294967296 / 86400000 / 16, 'serial', 'WRAP', 'millis() back to zero / ' + i);
  }
  log(6, 'cut', 'DROP', 'no radio for 30 days / motors idle');
  log(7.875, 'serial', 'LINK', 'fresh frame / resubscribe / sync');
  log(10, 'cut', 'HEAP', 'inject holes / 16 KiB free');
  log(11, 'cut', 'OOM', '8 KiB rejected / largest 4 KiB');
  log(12.75, 'cut', 'LEAK', 'retained test block detected');
  log(14.5, 'serial', 'FREE', '32 KiB contiguous / zero retained');
  log(24.8, 'serial', 'SOAK', tests.uptime.maintained + ' firmwares / 400 days');
  let cut = 0;
  for (const [name, count] of Object.entries(campaigns)) {
    for (let i = 1; i <= count; i++) {
      log(15 + 5 * cut++ / totalCuts, 'cut', 'CUT', name + ' ' + i + '/' + count);
    }
  }
  log(20, '', 'PASS', totalCuts + ' simulated interruptions');
  log(20.35, 'serial', 'UART', 'attach serial probes');
  log(21.25, 'serial', 'READ', 'boot-report / reset identity');
  log(22, 'serial', 'READ', 'sample 1 / checking progress');
  log(22.7, 'serial', 'READ', 'sample 2 / gulp');
  log(23.35, 'serial', 'READ', 'sample 3 / GULP');
  log(24, 'serial', 'UART', 'WHIP!');
  log(25, '', 'PASS', labels.length + ' Node / ' + fixtures.length + ' native');
  log(25.12, 'serial', 'ARM', 'heap low / quiet window confirmed');
  log(25.5, 'serial', 'RTC', 'save state / no flash write');
  log(25.7, 'cut', 'AED', 'CLEAR! esp_restart()');
  log(26.45, 'cut', 'WARN', 'unexpected cloud migration');
  log(27.55, 'inject', 'AED', 'retrieving soul from cloud...');
  log(28.01, 'serial', 'BOOT', 'HYGIENE_REBOOT / state restored');
  log(28.25, '', 'RTC', tests.uptime.handoffs + ' simulated handoffs');
  log(28.58, 'finish', 'TEST ' + round + ' / INFINITY', 'completed');
  rows.sort((a, b) => a.at - b.at);
  return rows;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { chamberTimeline, chamberClock, soakFrame, resuscitation };
} else {
  const rig = document.getElementById('rig');
  const c = rig.getContext('2d');
  const motion = document.getElementById('motion');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const stream = document.createElement('div');
  document.getElementById('stream').append(stream);
  let rows = chamberTimeline(snapshot.tests);
  const sim = new ChamberPhysics(rows);
  let cursor = -1;
  function terminal(t) {
    let next = cursor;
    if (cursor >= 0 && t < rows[cursor].at) {
      next = -1;
    }
    while (next + 1 < rows.length && rows[next + 1].at <= t) {
      next++;
    }
    if (next !== cursor) {
      cursor = next;
      const visible = rows.slice(Math.max(0, cursor - 15), cursor + 1);
      stream.replaceChildren(...visible.map(row => {
        const line = document.createElement('p');
        const prefix = document.createElement('b');
        prefix.textContent = row.prefix;
        prefix.className = row.type;
        line.append(prefix, ' ' + row.message);
        if (row.type === 'finish') {
          line.className = 'finish';
        }
        return line;
      }));
      document.getElementById('counter').textContent = 'TEST ' + sim.round + ' / INFINITY  ·  ' + (t >= 28.58 ? 'NEXT SPECIMEN   /   SAME SPECIMEN' :
        t >= 25 ? 'RTC   /   SOFTWARE RESTART' : t >= 20 ? 'SERIAL   /   READ BOOT LOG' : t >= 15 ? 'FAULT   /   POWER CUTS' :
        t >= 8.2 ? 'INPUT   /   SIGNAL INJECTION' : 'HOST   /   TOOLING CHECKS');
    }
    document.getElementById('runner').style.transform = 'scaleX(' + Math.min(1, t / 28.58) + ')';
  }

  const tau = Math.PI * 2;
  const { sin, cos, abs } = Math;
  const clip = x => Math.max(0, Math.min(1, x));
  const lerp = (a, b, u) => a + (b - a) * clip(u);
  const ink = '#07121e';
  const mint = '#72ffce';
  const gold = '#ffbf51';
  function box(x, y, w, h, r, fill, stroke, width = 2) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fillStyle = fill;
    c.fill();
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.stroke();
    }
  }
  function oval(x, y, rx, ry, fill) {
    c.fillStyle = fill;
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, tau);
    c.fill();
  }
  function path(color, width, ...xy) {
    c.beginPath();
    c.moveTo(xy[0], xy[1]);
    for (let j = 2; j < xy.length; j += 2) {
      c.lineTo(xy[j], xy[j + 1]);
    }
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
  function type(text, x, y, size, color) {
    c.textAlign = 'center';
    c.font = 'bold ' + size + 'px Consolas,monospace';
    c.fillStyle = color;
    c.fillText(text, x, y);
  }
  function lamp(x, y, color, radius) {
    c.save();
    c.shadowBlur = 28;
    c.shadowColor = color;
    oval(x, y, radius, radius, color);
    c.restore();
  }
  function room(t, dark) {
    box(0, 0, 660, 410, 0, '#253547');
    const wall = c.createRadialGradient(330, 180, 35, 330, 210, 340);
    wall.addColorStop(0, '#395766');
    wall.addColorStop(1, '#0d1929');
    box(24, 26, 612, 355, 18, wall, '#071323', 9);
    for (let x = 60; x < 630; x += 45) {
      path('#95e4ee13', 1, x, 39, x, 366);
    }
    for (let y = 50; y < 360; y += 45) {
      path('#95e4ee13', 1, 34, y, 626, y);
    }
    for (const x of [92, 568]) {
      for (const y of [98, 297]) {
        oval(x, y, 32, 32, '#101f2e');
        for (let j = 0; j < 6; j++) {
          const a = (t + (sim.round - 1) * 30) * 2 + j * tau / 6;
          path('#293d4c', 10, x, y, x + 23 * cos(a), y + 23 * sin(a));
        }
        oval(x, y, 9, 9, '#0c1621');
        for (let dy = -20; dy <= 20; dy += 10) {
          path('#081320', 3, x - 26, y + dy, x + 26, y + dy);
        }
      }
    }
    type('C3', 330, 240, 118, '#91dbdf14');
    for (let x = 46; x < 610; x += 24) {
      path('#edac47', 10, x, 389, x + 10, 376);
    }
    for (const x of [122, 407]) {
      box(x, 24, 129, 15, 6, ink);
      c.save();
      c.shadowBlur = 26;
      c.shadowColor = '#99fbff';
      box(x + 6, 27, 117, 7, 3, '#d5fcfc');
      c.restore();
    }
    for (const x of [15, 645]) {
      for (let y = 19; y < 407; y += 62) {
        oval(x, y, 6, 6, '#617584');
        path(ink, 2, x - 2, y + 2, x + 2, y - 2);
      }
    }
    if (dark) {
      box(0, 0, 660, 410, 0, '#01051188');
    }
    box(263, 10, 134, 35, 6, '#0d1b27', '#51677c');
    const color = dark ? '#ff795d' : mint;
    lamp(279, 27, color, 4);
    type(dark ? 'NO POWER' : t >= 29 ? 'SWEEP' : 'RUN ' + sim.round, 339, 33, 17, color);
  }

  function board(t, x, y, angle, sleep, scared, wake) {
    const tired = t >= 24.65 && t <= 25.75 && !sim.free && sim.hand?.target !== sim.body;
    c.save();
    const slump = clip((t - 24.46) * 6) * (1 - clip((t - 25.7) * 5));
    c.translate(x, y + 10 * slump);
    c.rotate(angle);
    if (scared) {
      c.translate(2 * sin(90 * t), 1.7 * sin(73 * t));
    }
    c.scale(1 + sim.squash, 1 - sim.squash);
    c.globalAlpha = 1 - sleep * 0.82;
    {
      // Little leads clinging to the solder mask.
      for (const side of [-1, 1]) {
        const energy = sim.armEnergy;
        const tuck = scared ? clip((30 - t) * 2) : 0;
        const reach = lerp(lerp(45, 65, energy), 31, tuck);
        const handY = lerp(lerp(49, 18 * sin(sim.armPhase), energy), -1, tuck);
        path(ink, 8, side * 32, 9, side * lerp(42, 52, energy), 21, side * reach, handY);
        oval(side * reach, handY, 8, 7, '#f3e4c0');
        path(ink, 7, side * 13, 39, side * 19, 54, side * 29, 54);
      }
      box(-38, -46, 76, 96, 9, '#062d32', ink, 4);
      box(-37, -49, 74, 94, 8, '#087c70', '#55dfb4');
      box(-17, -56, 34, 19, 4, '#b8ceda', ink);
      box(-11, -53, 22, 6, 3, ink);
      for (let i = 0; i < 8; ++i) {
        for (const side of [-1, 1]) {
          oval(side * 31, -38 + i * 10.7, 4.3, 4.3, gold);
          oval(side * 31, -38 + i * 10.7, 2.2, 2.2, ink);
        }
      }
      for (const side of [-1, 1]) {
        box(side * 18 - 5, -33, 10, 9, 2, '#cbdad9', ink, 1);
        oval(side * 18, -29, 3, 3, ink);
      }
      box(-24, -21, 48, 43, 5, '#102331', '#6ba39d');
      box(-14, 30, 28, 8, 1, '#ebb260', ink);
      lamp(0, -29, '#78eaff', 3);
    }
    const dead = resuscitation(t).dead;
    const blink = tired || (!scared && t % 2.8 < 0.09);
    const lid = blink ? 1 : Math.max(1, 10 + wake * 4 - 11 * sleep);
    c.globalAlpha = 1 - sleep * 0.45;
    for (const side of [-1, 1]) {
      const ex = side * 10;
      if (dead) {
        path('#ff9982', 4, ex - 5, -12, ex + 5, 0);
        path('#ff9982', 4, ex + 5, -12, ex - 5, 0);
        continue;
      }
      oval(ex, -6, 8 + wake * 2, lid, '#fff9df');
      if (lid > 3) {
        oval(ex + (scared ? -3 : 2 * cos(t * 5)), -6 + sin(t * 4), scared || wake > 0.1 ? 2 : 3, Math.min(lid - 1, 4), ink);
      }
      if (scared || sleep > 0.2 || wake > 0.1) {
        path('#eff8ee', 2, ex - side * 5, -20, ex + side * 6, -16);
      }
    }
    if (scared) {
      path('#fff', 2, -12, 13, -8, 10, -4, 13, 0, 10, 4, 13, 8, 10, 12, 13);
      for (let i = 0; i < 4; ++i) {
        const u = (t * 1.7 + i * 0.25) % 1;
        const sx = -40 - 36 * u;
        const sy = -26 - sin(u * 3.5) * 35 + 40 * u;
        path('#6bd4ff', 4, sx - 3, sy - 7, sx, sy);
        oval(sx, sy, 4, 6, '#9be7ff');
      }
    } else if (dead) {
      path('#ffcfaf', 2, -9, 10, 9, 10);
      oval(5, 14, 4, 5, '#ff7691');
    } else if (tired || sleep > 0.4) {
      oval(0, 11, 5, 3 + 2 * sin(8 * t), "#ff9892");
      oval(0, 10, 3, 2, ink);
    } else {
      oval(0, 12, 5 + 2 * sin(17 * t), 6, '#ff9892');
      oval(0, 11, 3, 4, '#3a1524');
    }
    // Age a few centuries in solder years, then shed the beard at cleanup.
    const age = clip((t - 7) / 16) * clip((29.9 - t) * 2);
    if (age > 0) {
      for (let i = -3; i <= 3; i++) {
        const length = age * (49 - 8 * abs(i));
        path(i % 2 ? '#bfced7' : '#f3f3ed', 5, i * 5, 20,
          i * 5 + age * sin(t * 9 + i) * 4, 20 + length * 0.6, i * 4, 20 + length);
      }
    }
    c.restore();
  }

  function shout(text, x, y, tilt = -0.09) {
    c.save();
    c.translate(x, y);
    c.rotate(tilt);
    const width = text.length * 13 + 30;
    box(-width / 2, -19, width, 38, 6, '#ffe285', ink, 3);
    type(text, 0, 7, 21, ink);
    c.restore();
  }

  function fragments() {
    c.save();
    c.beginPath();
    c.rect(29, 39, 602, 330);
    c.clip();
    for (const p of sim.parts) {
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.a);
      if (p.kind < 2) {
        path('#d0dce1', 2, -18, -4, -14, 0, 13, 0, 18, 3);
        box(-10, -4, 20, 8, 3, p.kind ? '#ffdb9b' : '#9bdaff', ink, 1);
        for (const [j, color] of ['#b33620', '#332b2a', '#18a171'].entries()) {
          path(color, 2, j * 5 - 6, -3, j * 5 - 6, 3);
        }
      } else if (p.kind === 2) {
        for (let i = -4; i <= 4; i += 4) {
          path('#d0dce1', 2, i, -10, i, 10);
        }
        box(-7, -6, 14, 12, 2, '#141c2e', '#768798', 1);
        oval(-4, -3, 1.5, 1.5, '#d0dce1');
      } else {
        path('#c0d7ee', 2, -3, 12, -3, 1, 3, 1, 3, 12);
        box(-6, -9, 12, 13, 3, '#e05f49', ink, 1);
        path('#ffdb8a', 2, -3, -6, -3, 0);
        path('#c9e2e8', 2, -7, 3, 7, 3);
      }
      c.restore();
    }
    for (const p of sim.sparks) {
      c.globalAlpha = clip(p.life * 7);
      path(p.life > 0.17 ? '#fffdae' : gold, 2.5, p.x, p.y, p.x - p.vx * 0.035, p.y - p.vy * 0.035);
    }
    c.restore();
  }

  function turret(t) {
    if (t < 8 || t > 15) {
      return;
    }
    const extension = clip(Math.min(t - 8, 15 - t) * 3);
    const b = sim.body;
    const next = rows.find(row => row.prefix === 'INJECT' && row.at > t);
    const charge = next ? clip(1 - (next.at - t) / 0.52) : 0;
    c.save();
    c.translate(47 - 124 * (1 - extension), 196);
    box(-23, -52, 42, 104, 8, '#8b3f32', ink, 4);
    for (let j = -2; j <= 2; j++) {
      box(-13, j * 17 - 4, 14, 8, 2, j + 2 < charge * 5 ? mint : '#422532');
    }
    c.rotate(sim.aim);
    const length = sim.barrelLength();
    if (charge > 0) {
      c.save();
      c.globalAlpha = charge * 0.86;
      c.setLineDash([6, 6]);
      path('#ff847a', 2, length, 0, Math.hypot(b.x - 47, b.y - 196), 0);
      c.restore();
    }
    c.translate(-sim.recoil * 17, 0);
    box(0, -14, length, 28, 5, '#7494a4', ink, 4);
    box(length - 18, -21, 20, 42, 4, '#ffb946', ink, 4);
    path('#fff2b9', 3, length - 13, -15, length - 13, 14);
    for (let i = 0; i < 3 && 35 + i * 7 < length; i++) {
      path(ink, 3, 25 + i * 7, -7, 25 + i * 7, 7);
    }
    if (sim.recoil > 0.25) {
      lamp(length + 5, 0, '#b7faff', 22 * sim.recoil);
    }
    c.restore();
    oval(47, 196, 24, 24, ink);
    oval(47, 196, 19, 19, '#465d70');
    lamp(47, 196, charge > 0.6 ? '#ff745a' : '#72efff', 6 + charge * 5);
    if (charge > 0) {
      c.save();
      c.translate(b.x, b.y);
      c.rotate(charge * 1.3);
      const r = 56 + 30 * (1 - charge);
      for (let i = 0; i < 4; i++) {
        path('#ff8676', 3, r - 14, r, r, r, r, r - 14);
        c.rotate(Math.PI / 2);
      }
      c.restore();
    }
    for (const p of sim.shots) {
      const color = p.hit ? gold : '#72f2ff';
      path(color, 5, p.x, p.y, p.x - p.vx * 0.043, p.y - p.vy * 0.043);
      lamp(p.x, p.y, color, 13);
      path(ink, 2, p.x - 10, p.y, p.x - 4, p.y, p.x, p.y - 7, p.x + 4, p.y + 7, p.x + 8, p.y);
    }
  }

  function cables(t, b) {
    const reach = clip((t - 20.35) / 0.43) * (1 - clip((t - 24) * 6));
    const colors = ['#ff7777', '#69dfff', '#ffc954'];
    for (let j = 0; j < 3; j++) {
      const sy = 105 + j * 49;
      const offset = -38 + (j + 2) * 10.7;
      const px = lerp(47, b.x - 31 * cos(b.a) - offset * sin(b.a), reach);
      const py = lerp(sy, b.y - 31 * sin(b.a) + offset * cos(b.a), reach);
      const slack = reach * (38 + 19 * j + 13 * sin(11 * t + j)) + (t >= 24 ? 70 * reach : 0);
      box(25, sy - 10, 25, 20, 5, '#657280', ink);
      // Draw the swollen insulation along the same curve as the wire.
      const points = [];
      for (let k = 0; k <= 48; k++) {
        const u = k / 48;
        const wave = sin(Math.PI * u);
        const x = lerp(43, px, u) + 9 * wave * sin(t * 8 + j);
        const y = lerp(sy, py, u) + slack * wave;
        let swelling = 0;
        for (const start of [21.42, 22.12, 22.83]) {
          const distance = (t - start - j * 0.036) / 0.58 - (1 - u);
          swelling += Math.exp(-distance * distance * 54);
        }
        points.push({ x, y, width: 5 + 19 * swelling });
      }
      for (const border of [true, false]) {
        for (let i = 1; i < points.length; i++) {
          const p = points[i];
          const prev = points[i - 1];
          path(border ? ink : colors[j], p.width + (border ? 5 : 0), prev.x, prev.y, p.x, p.y);
        }
      }
      for (const p of points) {
        if (p.width > 13) {
          oval(p.x, p.y - p.width * 0.24, 1.6, 1.5, '#ffffff99');
        }
      }
      box(px - 11, py - 4, 15, 8, 2, gold, ink, 1);
    }
  }

  function floodlight(wake) {
    if (wake <= 0.01) {
      return;
    }
    c.save();
    c.globalAlpha = wake;
    for (const x of [180, 466]) {
      const light = c.createLinearGradient(0, 36, 0, 370);
      light.addColorStop(0, '#ffffff');
      light.addColorStop(1, '#cbfaff22');
      c.fillStyle = light;
      c.beginPath();
      c.moveTo(x - 54, 36);
      c.lineTo(x + 54, 36);
      c.lineTo(x + 169, 365);
      c.lineTo(x - 169, 365);
      c.fill();
    }
    box(25, 35, 610, 335, 10, '#edfeff55');
    c.restore();
  }

  const speed = document.getElementById('warp');
  const meters = ['dayCount', 'wrapCount', 'linkState', 'heapState', 'dayRail', 'heapMap']
    .map(id => document.getElementById(id));
  const [days, wraps, radio, heap, rail, map] = meters;
  const blocks = Array.from({ length: 8 }, () => map.appendChild(document.createElement('i')));
  let lastDay = -1;
  function telemetry(t, state) {
    if (lastDay === state.day) {
      return;
    }
    lastDay = state.day;
    const { day, offline, fragmented, leak, clean } = state;
    days.textContent = 'Day ' + String(day).padStart(3, '0') + ' / 400';
    rail.style.transform = 'scaleX(' + day / 400 + ')';
    wraps.textContent = state.wraps + ' / 8 wraps';
    radio.textContent = offline ? 'Lost ' + (day - 96) + 'd' : day >= 126 ? 'Rejoined' : 'Online';
    radio.classList.toggle('alarm', offline);
    heap.textContent = fragmented ? '4 KiB holes' : leak ? 'Leak caught' : clean ? '32 KiB free' : 'Allocating';
    heap.classList.toggle('alarm', fragmented || leak);
    blocks.forEach((block, i) => {
      block.className = fragmented ? (i % 2 ? 'hole' : '') : leak ? (i === 7 ? 'hole' : '') :
        clean || (i + Math.floor(t * 5)) % 8 >= 3 ? '' : 'used';
    });
  }

  function timeMachine(t, state, b) {
    c.save();
    c.globalAlpha = 0.55 * clip((15 - t) * 2) * clip(t * 2);
    c.translate(330, 202);
    for (let j = 0; j < 60; j++) {
      const a = j * tau / 60;
      const r = j % 5 ? 119 : 108;
      path('#80e6ed', j % 5 ? 1 : 4, r * cos(a), r * sin(a), 124 * cos(a), 124 * sin(a));
    }
    for (const [angle, size, color] of [[state.phase * tau, 68, mint], [t * 5, 102, gold]]) {
      path(color, 5, 0, 0, size * sin(angle), -size * cos(angle));
    }
    oval(0, 0, 7, 7, ink);
    c.restore();
    if (state.offline) {
      // Radio packets break up before they can reach the board.
      for (let i = 0; i < 5; ++i) {
        const u = (t * 1.5 + i / 5) % 1;
        const x = lerp(b.x > 330 ? 36 : 624, b.x, u * 0.72);
        const y = lerp(200, b.y, u * 0.72) - 42 * sin(u * Math.PI);
        if (u < 0.8) {
          box(x - 9, y - 5, 18, 10, 2, gold, ink);
          path(ink, 1, x - 8, y - 4, x, y + 1, x + 8, y - 4);
        } else {
          type('X', x, y + 6, 18, '#ff8568');
        }
      }
    }
  }

  function defibrillator(t, b, phase) {
    if (!phase.pads) {
      return;
    }
    c.save();
    const { pads, shock, soul, pull } = phase;
    const x = b.x;
    const y = b.y;
    const ax = x + soul * ((330 - x) * 0.45 + 19 * sin(6 * t));
    const ay = y - soul * Math.min(186, y - 86);
    function arc(x1, y1, x2, y2) {
      const points = [x1, y1];
      for (let i = 1; i < 11; ++i) {
        points.push(lerp(x1, x2, i / 11) + sin(i * 17 + t * 82) * 10,
          lerp(y1, y2, i / 11) + cos(i * 12 + t * 43) * 10);
      }
      path('#42cbff', 8, ...points, x2, y2);
      path('#fffade', 3, ...points, x2, y2);
    }
    for (const side of [-1, 1]) {
      const px = x + side * (40 + 25 * (1 - pads));
      const py = lerp(-52, y + side * 9, pads ** 2);
      const root = 330 + side * 158;
      const wire = side < 0 ? '#ff6866' : '#66dafa';
      for (const [color, width] of [[ink, 10], [wire, 5]]) {
        c.beginPath();
        c.moveTo(root, -16);
        c.bezierCurveTo(root + side * 67, py * 0.87, px + side * 56, py - 125, px, py);
        c.lineWidth = width;
        c.strokeStyle = color;
        c.stroke();
      }
      c.save();
      c.translate(px, py);
      c.rotate(side * 0.22);
      box(-17, -31, 34, 52, 7, '#e5ece9', ink, 3);
      box(-10, -23, 20, 36, 5, wire, ink, 2);
      type(side < 0 ? '+' : '-', 0, 1, 19, ink);
      box(-21, 18, 42, 8, 3, '#87a4b4', ink);
      c.restore();
      if (shock > 0) {
        arc(px, py, soul > 0.55 ? ax : x, soul > 0.55 ? ay : y);
      }
    }
    if (soul > 0) {
      c.save();
      c.globalAlpha = Math.min(0.95, soul * 4);
      c.translate(ax + 6 * shock * sin(t * 180), ay);
      c.rotate(0.13 * sin(t * 5) + pull * tau);
      c.scale(0.65 + soul * 0.2, 0.66 + pull * 0.45);
      c.shadowColor = '#a6efff';
      c.shadowBlur = 14;
      for (const side of [-1, 1]) {
        c.save();
        c.scale(side, 1);
        c.rotate(0.32 * sin(t * 17));
        for (let feather = 0; feather < 4; ++feather) {
          c.rotate(-0.23);
          oval(50, 25, 34 + feather * 4, 9, '#eefcff');
        }
        c.restore();
      }
      box(-24, -32, 48, 64, 7, '#81e5db', '#efffff', 3);
      box(-11, -38, 22, 10, 2, '#fffdea');
      for (const side of [-1, 1]) {
        for (let i = 0; i < 6; ++i) {
          oval(side * 20, -22 + 9 * i, 2, 2, gold);
        }
        oval(side * 8, -6, 4, pull ? 8 : 2, ink);
      }
      if (pull) {
        oval(0, 9, 6, 8, ink);
      } else {
        path(ink, 3, -6, 6, 0, 10, 6, 6);
      }
      c.beginPath();
      c.ellipse(0, -51 - 3 * cos(t * 6), 24, 6, 0.1, 0, tau);
      c.lineWidth = 4;
      c.strokeStyle = '#ffe480';
      c.stroke();
      c.restore();
    }
    if (shock > 0) {
      for (let i = 0; i < 14; ++i) {
        const a = i * tau / 14;
        path(i % 2 ? gold : '#a2faff', 3, x + 65 * cos(a), y + 65 * sin(a),
          x + (65 + 41 * shock) * cos(a), y + (65 + 41 * shock) * sin(a));
      }
    }
    c.restore();
  }

  function draw(t) {
    const state = soakFrame(t);
    telemetry(t, state);
    const round = sim.round;
    sim.advance(t);
    if (sim.round !== round) {
      rows = chamberTimeline(snapshot.tests, sim.round);
      sim.rows = rows;
      cursor = -1;
    }
    const b = sim.body;
    const dark = !sim.power;
    const sleep = dark ? clip(((t - 15) % 2.5) / 1.48) : 0;
    const wake = Math.min(1, sim.flash * 2);
    const phase = resuscitation(t);
    const fear = t > 28.12 && !sim.free && sim.hand?.target !== b;
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    box(0, 0, 660, 410, 0, ink);
    c.save();
    c.translate(330 + sim.shake * sin(t * 114), 205 + sim.shake * cos(t * 157));
    c.rotate(sim.shake * sin(t * 87) * 0.0011);
    c.translate(-330, -205);
    inverseView = c.getTransform().inverse();
    room(t, dark);
    const speed = Math.hypot(b.vx, b.vy);
    if (speed > 490 && !dark) {
      for (const side of [-1, 0, 1]) {
        const trail = sim.history.map(p => [p.x + side * 13, p.y + side * 19]).flat();
        if (trail.length >= 4) {
          path('#b1f3ff66', 3, ...trail);
        }
      }
    }
    if (sim.skid > 0) {
      c.save();
      c.globalAlpha = clip((30 - t) * 1.3);
      for (let j = 0; j < 3; j++) {
        path('#101a29', 3, sim.skidEnd - sim.skid, 354 + 4 * j, sim.skidEnd, 354 + 4 * j);
      }
      c.restore();
      for (let j = 0; j < 18; j++) {
        const age = t - 24.25 - j * 0.033;
        if (age > 0 && age < 0.6) {
          c.save();
          c.globalAlpha = (1 - age / 0.6) * 0.55;
          oval(b.x - 38 - age * 285, 350 - age * (55 + 60 * sin(j)), 6 + age * 30, 5 + age * 20, '#c4dadb');
          c.restore();
        }
      }
    }
    timeMachine(t, state, b);
    fragments();
    turret(t);
    if (dark) {
      box(0, 0, 660, 410, 0, '#010511bb');
      type('POWER CUT', 330, 88, 18, '#ffad91');
    }
    floodlight(wake);
    oval(b.x, 363, 22 + b.y / 10, 6, '#050c1899');
    board(t, b.x + 5 * phase.shock * sin(t * 115), b.y, b.a, sleep, fear, wake);
    defibrillator(t, b, phase);
    if (t >= 20.35 && t < 24.17) {
      cables(t, b);
    }
    if (sleep > 0.45) {
      for (let i = 0; i < 3; i++) {
        const u = (sleep * 1.4 + i / 3) % 1;
        type('Z', b.x + (b.x < 470 ? 1 : -1) * (40 + 38 * u), b.y - 50 - 75 * u, 14 + u * 14, '#a5dcfc');
      }
    } else if (wake > 0.15) {
      shout('WAKE UP!', b.x < 330 ? 470 : 183, 136);
    } else if (state.offline) {
      shout('HELLO...?', b.x > 330 ? 165 : 490, 110);
    } else if (state.leak && t < 13.52) {
      shout('WHO LEFT THIS?', b.x > 330 ? 165 : 490, 110);
    } else if (t < 15 && t - sim.lastHit < 0.32) {
      shout('FFT!', b.x > 330 ? 180 : 470, 110);
    } else if (t < 8 && t - sim.lastBurst < 0.19) {
      shout(['BONK', 'CLANG', '404!', 'BOING'][sim.scores.impacts % 4], b.x > 330 ? 210 : 450, 118);
    } else if (t >= 21 && t < 24) {
      shout(t < 21.45 ? 'SNAP!' : t < 22.4 ? 'gulp...' : t < 23.2 ? 'GULP!' : 'GLLLRP!', 420, 122);
    } else if (t >= 24 && t < 24.65) {
      shout('WHIP!', 240, 112);
    } else if (phase.pads && !fear) {
      const line = t < 25.8 ? 'CLEAR!' : t < 27.47 ? '...finally.' : 'NOPE!';
      shout(line, b.x > 330 ? 145 : 510, 164);
    } else if (fear) {
      c.save();
      c.globalAlpha = clip((29.55 - t) * 2);
      shout('...A-again!?', b.x > 330 ? b.x - 169 : b.x + 169, 223, 0.055);
      c.restore();
    }
    if (t >= 29) {
      c.save();
      c.globalAlpha = clip((t - 29) * 10) * clip((30 - t) * 6);
      const blade = (t - 29) * 740;
      box(blade - 29, 305, 26, 63, 3, gold, ink, 3);
      path('#aab6bb', 9, blade - 15, 305, blade - 96, 257);
      for (let i = 0; i < 4; i++) {
        path(ink, 5, blade - 24, 320 + 12 * i, blade - 5, 310 + 12 * i);
      }
      c.restore();
    }
    interactionOverlay();
    c.restore();
    terminal(t);
  }

  let pointer = null;
  let hover = null;
  let inverseView;
  function point(event) {
    const rect = rig.getBoundingClientRect();
    const screen = new DOMPoint(
      (event.clientX - rect.left) * rig.width / rect.width,
      (event.clientY - rect.top) * rig.height / rect.height
    );
    return screen.matrixTransform(inverseView);
  }

  function releasePointer(cancelled) {
    if (pointer !== null) {
      const id = pointer;
      pointer = null;
      sim.release(cancelled);
      if (rig.hasPointerCapture(id)) {
        rig.releasePointerCapture(id);
      }
    }
    hover = null;
    rig.style.cursor = paused ? 'default' : 'crosshair';
  }

  rig.addEventListener('pointerdown', event => {
    if (paused || pointer !== null || event.button !== 0 || !event.isPrimary) {
      return;
    }
    const { x, y } = point(event);
    if (sim.grab(x, y, event.timeStamp, event.pointerType === 'touch' ? 29 : 18)) {
      pointer = event.pointerId;
      rig.setPointerCapture(pointer);
      rig.style.cursor = 'grabbing';
    } else {
      sim.pulse(x, y);
    }
    hover = null;
  });
  rig.addEventListener('pointermove', event => {
    if (paused || !event.isPrimary) {
      return;
    }
    const { x, y } = point(event);
    if (event.pointerId === pointer) {
      sim.drag(x, y, event.timeStamp);
    } else if (pointer === null && event.pointerType !== 'touch') {
      hover = { x, y };
    }
  });
  rig.addEventListener('pointerup', event => {
    if (event.pointerId === pointer) {
      const { x, y } = point(event);
      sim.drag(x, y, event.timeStamp);
      releasePointer(false);
    }
  });
  for (const name of ['lostpointercapture', 'pointercancel']) {
    rig.addEventListener(name, event => {
      if (event.pointerId === pointer) {
        releasePointer(true);
      }
    });
  }
  rig.addEventListener('pointerleave', () => {
    hover = null;
  });
  window.addEventListener('blur', () => releasePointer(true));

  function interactionOverlay() {
    const target = sim.hand?.target || (hover && sim.pick(hover.x, hover.y, 18));
    if (!sim.hand) {
      rig.style.cursor = paused ? 'default' : target ? 'grab' : 'crosshair';
    }
    c.save();
    if (target) {
      c.strokeStyle = sim.hand ? gold : mint;
      c.lineWidth = 2;
      c.setLineDash([8, 6]);
      c.beginPath();
      c.arc(target.x, target.y, target === sim.body ? 60 : 21, 0, tau);
      c.stroke();
      c.setLineDash([]);
    }
    if (sim.ripple) {
      const { x, y, life } = sim.ripple;
      c.globalAlpha = life;
      c.strokeStyle = mint;
      c.lineWidth = 5 * life;
      c.beginPath();
      c.arc(x, y, (1 - life) * 190, 0, tau);
      c.stroke();
    }
    c.restore();
  }

  let visible = false;
  let paused = reduced.matches;
  const clock = chamberClock(callback => requestAnimationFrame(callback), id => cancelAnimationFrame(id), draw, () => Number(speed.value));
  function sync() {
    motion.textContent = paused ? 'Play' : 'Pause';
    if (paused || !visible || document.hidden) {
      releasePointer(true);
    }
    rig.style.touchAction = paused ? 'auto' : 'none';
    clock(visible, document.hidden, paused);
  }
  motion.onclick = () => {
    paused = !paused;
    sync();
  };
  reduced.addEventListener('change', event => {
    paused = event.matches;
    sync();
  });
  document.addEventListener('visibilitychange', sync);
  new IntersectionObserver(entries => {
    visible = entries[entries.length - 1].isIntersecting;
    sync();
  }).observe(rig);
  draw(0);
}
