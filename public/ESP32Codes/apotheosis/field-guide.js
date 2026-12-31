(() => {
  const matrix = document.getElementById('matrix');
  const sound = document.getElementById('sound');
  const strength = document.getElementById('strength');
  const dots = [];
  for (let panel = 0; panel < 5; panel++) {
    for (let row = 0; row < 8; row++) {
      for (let column = 0; column < 8; column++) {
        const dot = document.createElementNS('http://www.w3.org/2000/svg','circle');
        dot.setAttribute('cx', 9 + panel * 90 + column * 10);
        dot.setAttribute('cy', 12 + row * 10);
        dot.setAttribute('r', 3.8);
        matrix.append(dot);
        dots.push({dot, radius: Math.hypot(column - 3.5,row - 3.5)});
      }
    }
  }
  function draw() {
    const value = Number(sound.value);
    strength.value = value + '%';
    for (const {dot, radius} of dots) {
      const level = Math.min(1, Math.max(0,value * .06 - radius));
      const color = level ? 'hsl(' + (14 + 33 * level) + ' 100% ' + (30 + level * 42) + '%)' : '#254841';
      dot.setAttribute('fill',color);
    }
  }
  sound.addEventListener('input',draw);
  draw();

  const stops = [...document.querySelectorAll('.stops button')];
  const written = document.getElementById('written');
  for (const stop of stops) {
    stop.addEventListener('click', () => {
      for (const button of stops) {
        button.setAttribute('aria-pressed', String(button === stop));
      }
      written.value = Number(stop.value);
      document.getElementById('bytes').textContent = written.value.toLocaleString('en-US') +
        ' of ' + written.max.toLocaleString('en-US') + ' bytes';
      document.getElementById('verdict').textContent = stop === stops[0]
        ? 'The sender disconnected. Ember cancelled the update and resumed rendering without a reboot.'
        : 'A USB reset interrupted the transfer. Slot 0 started again. The partial image stayed in slot 1.';
    });
  }

  const notes = [...document.querySelectorAll('details')];
  const depth = document.getElementById('depth');
  function sync() {
    const all = notes.every(note => note.open);
    depth.textContent = all ? 'Close technical notes' : 'Open technical notes';
  }
  for (const note of notes) {
    note.addEventListener('toggle',sync);
  }
  depth.addEventListener('click',() => {
    const expand = notes.some(note => !note.open);
    for (const note of notes) {
      note.open = expand;
    }
    sync();
  });
  depth.hidden = false;
  const stats = {
    old: snapshot.before.repeated,
    current: snapshot.now.repeated,
    js: snapshot.tests.node,
    native: snapshot.tests.native,
    cuts: Object.values(snapshot.tests.campaigns).reduce((sum, count) => sum + count, 0)
  };
  for (const item of document.querySelectorAll('[data-stat]')) {
    item.textContent = stats[item.dataset.stat].toLocaleString('en-US');
  }
})();
