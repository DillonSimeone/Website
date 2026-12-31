function compileGuard(seconds, health, progress) {
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 50 ||
      typeof health !== 'boolean' || typeof progress !== 'boolean') {
    throw Error('Invalid policy');
  }
  const bound = seconds * 1000;
  const terms = [`elapsedMs >= ${bound}u`];
  const conditions = [`elapsedMs ≥ ${bound}`];
  if (health) {
    terms.push('healthy');
    conditions.push('healthy = true');
  }
  if (progress) {
    terms.push('moving');
    conditions.push('moving = true');
  }
  const header = `#pragma once
#include <stdint.h>

// Demonstration predicate. Evaluate only for a pending image.
constexpr bool mayAccept(uint32_t elapsedMs, bool ${health ? 'healthy' : '/* healthy */'}, bool ${progress ? 'moving' : '/* moving */'}) {
    return ${bound === 0 ? ['true', ...terms.slice(1)].join(' && ') : terms.join(' && ')};
}
`;
  const proof = `import Std

def mayAccept (elapsedMs : Nat) (healthy moving : Bool) : Prop :=
  ${conditions.join(' ∧ ')}

theorem safeAcceptance (ms : Nat) (healthy moving : Bool)
    (accepted : mayAccept ms healthy moving) :
    ms ≥ 30000 ∧ healthy = true ∧ moving = true := by
  unfold mayAccept at accepted
  cases healthy <;> cases moving <;> simp_all <;> omega
`;
  let first = null;
  const tiles = [];
  for (let sec = 0; sec < 60; ++sec) {
    let tile = '';
    for (const ok of [true, false]) {
      for (const fresh of [true, false]) {
        if (sec < seconds || (health && !ok) || (progress && !fresh)) {
          continue;
        }
        if (sec < 30 || !ok || !fresh) {
          first ??= { elapsedMs: sec * 1000, healthy: ok, moving: fresh };
          tile = 'unsafe';
        } else if (!tile) {
          tile = 'ok';
        }
      }
    }
    tiles.push(tile);
  }
  return { proof, header, first, tiles };
}

function renderLab() {
  const get = id => document.getElementById(id);
  let proof = true;
  function show() {
    const seconds = Number(get('wait').value);
    const result = compileGuard(seconds, get('healthy').checked, get('progress').checked);
    const bad = result.first;
    get('seconds').textContent = seconds + ' s';
    get('cases').textContent = result.tiles.length * 4 + ' cases';
    get('verdict').textContent = bad ? 'UNSAFE' : '240 / 240';
    get('verdict').classList.toggle('failed', !!bad);
    get('counter').textContent = bad ? JSON.stringify({ ...bad, accepted: true, required: false }, null, 2)
      : 'No counterexample in this sample.\n\nLean verification is separate.';
    get('explain').classList.toggle('bad', !!bad);
    get('explain').textContent = !bad ? 'All sampled acceptances met the requirement. A longer wait also passes this safety test, but delays acceptance.'
      : bad.elapsedMs < 30000 ? 'This image could become permanent before the observation window ends.'
      : !bad.moving ? 'A frozen task could still be marked valid.' : 'The device could report a fault and still be marked valid.';
    get('trace').replaceChildren(...result.tiles.map(state => {
      const tile = document.createElement('i');
      tile.className = state;
      return tile;
    }));
    get('proofTab').setAttribute('aria-pressed', String(proof));
    get('cppTab').setAttribute('aria-pressed', String(!proof));
    get('file').textContent = proof ? 'Guard.lean' : 'Guard.h';
    get('generated').textContent = proof ? result.proof : result.header;
  }
  for (const id of ['wait', 'healthy', 'progress']) {
    get(id).oninput = show;
  }
  for (const button of document.querySelectorAll('[data-preset]')) {
    button.onclick = () => {
      const key = button.dataset.preset;
      get('wait').value = key === 'fast' ? 29 : 30;
      get('healthy').checked = true;
      get('progress').checked = key !== 'stuck';
      show();
    };
  }
  get('proofTab').onclick = () => {
    proof = true;
    show();
  };
  get('cppTab').onclick = () => {
    proof = false;
    show();
  };
  get('save').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([get('generated').textContent], { type: 'text/plain' }));
    a.download = get('file').textContent;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  show();
}
function lookup(group, indices) {
  const offset = indices.reduce((n, index, i) => n * group.inputs[i].length + index, 0);
  return group.actions[group.results[offset]];
}

function inspectPolicy(mode) {
  const get = id => document.getElementById(id);
  const poll = mode === 'poll';
  const group = startupVectors[mode];
  const labels = ['Pending image', 'Fallback available'].concat(poll
    ? ['Healthy', 'Fresh progress', 'Elapsed (ms)', 'Previous gap (ms)']
    : ['Forced repair', 'Early failures']);
  const indices = poll ? [1, 1, 1, 1, 5, 2] : [0, 0, 0, 2];
  function update() {
    const args = indices.map((index, i) => group.inputs[i][index]);
    get('decision').textContent = lookup(group, indices).toUpperCase();
    get('invocation').textContent = mode + 'Decision(\n    ' + args.join(',\n    ') + '\n)';
  }
  get('axes').replaceChildren(...group.inputs.map((values, i) => {
    const label = document.createElement('label');
    label.textContent = labels[i];
    const select = document.createElement('select');
    for (const value of values) {
      select.append(new Option(String(value)));
    }
    select.selectedIndex = indices[i];
    select.onchange = () => {
      indices[i] = select.selectedIndex;
      update();
    };
    label.append(select);
    return label;
  }));
  get('challenge').textContent = poll
    ? 'Move elapsed time to 30,000 ms. Now change the gap from 4,999 to 5,000 ms. A late frame cannot hide a stall.'
    : 'Raise the failure count from two to three. Then try a pending image with a fallback available.';
  for (const name of ['boot', 'poll']) {
    const button = get(name + 'Mode');
    button.setAttribute('aria-pressed', String(name === mode));
    button.onclick = () => inspectPolicy(name);
  }
  update();
}

if (typeof module !== 'undefined') {
  module.exports = { compileGuard, lookup };
} else {
  renderLab();
  inspectPolicy('poll');
}
