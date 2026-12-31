// Local walkthrough using published measurements. No server or serial access.
const results = byId('results');
const env = byId('env');
const hint = byId('hint');
let current;
let pair;
let step;

function renderBuild(next) {
  step = next;
  const panel = byId('reading');
  panel.replaceChildren();
  byId('build').disabled = !pair || ![0, 2].includes(step);
  byId('save').disabled = step !== 1;
  byId('ready').disabled = step !== 3;
  byId('build').textContent = step >= 2 ? 'Build & measure change' : 'Build & measure';
  if (!pair) {
    hint.textContent = !current ? 'Try a different name, tag or stage.' :
      (current.reason || 'No recorded practice pair for this target.') +
      (current.related ? ' Related project: ' + current.related + '.' : '') +
      ' Choose Haxel or Ember for a guided comparison.';
    return;
  }
  if (step > 0) {
    const body = table(panel, 'Bytes', 'Reference', 'Current', 'Change');
    for (const [i, label] of ['Flash', 'Static RAM'].entries()) {
      const first = pair[0][i];
      const next = pair[1][i];
      row(body, label, step >= 2 ? number(first) : '·', step >= 3 ? number(next) : number(first),
        step >= 3 ? '+' + number(next - first) : '·');
    }
  }
  hint.textContent = [
    '1 / Measure the original firmware before adding the boot reporter.',
    '2 / Save this reading as the reference for this environment.',
    '3 / The reference is locked for practice. Measure the build with serial boot reporting enabled.',
    '4 / Review the added cost. Check readiness to see what the numbers leave open.',
    'These recorded builds met their budgets. To promote today, rerun the automated gates, verify boot progress and exercise the actual peripherals. This rehearsal grants no clearance.'
  ][step];
}

function switchEnv() {
  pair = current && snapshot.builds[current.title + '/' + env.value];
  renderBuild(0);
}

function pick(project) {
  current = project;
  choose(results, project?.id);
  byId('project').textContent = project?.title || 'No matching projects';
  byId('tags').textContent = project ? [project.stage, ...project.tags].join(' · ') : '';
  env.replaceChildren();
  for (const target of project?.c3 || []) {
    add(env, 'option', target);
  }
  env.disabled = !project?.c3.length;
  if (env.disabled) {
    add(env, 'option', 'No C3 target');
  }
  if (project?.id === 'haxel') {
    env.value = 'c3BLU';
  }
  switchEnv();
}

for (const stage of new Set(projects.map(p => p.stage))) {
  add(byId('stage'), 'option', stage);
}

function filterProjects() {
  const query = byId('search').value.toLowerCase().trim();
  const stage = byId('stage').value;
  const matches = projects.filter(p => (!stage || p.stage === stage) &&
    [p.title, p.id, ...p.tags].join(' ').toLowerCase().includes(query))
    .sort((a, b) => Number(b.tags.includes('FLAGSHIP')) - Number(a.tags.includes('FLAGSHIP')) ||
      a.title.localeCompare(b.title));
  results.replaceChildren();
  for (const project of matches) {
    button(results, project.title, () => pick(project)).value = project.id;
  }
  results.scrollTop = 0;
  pick(matches.find(p => p.id === 'haxel') || matches[0]);
}

env.onchange = switchEnv;
byId('search').oninput = filterProjects;
byId('stage').onchange = filterProjects;
byId('build').onclick = () => renderBuild(step + 1);
byId('save').onclick = () => renderBuild(2);
byId('ready').onclick = () => renderBuild(4);
byId('reset').onclick = () => renderBuild(0);
byId('affected').onclick = () => {
  hint.textContent = 'Test affected uses uncommitted paths across the workspace. The selected board does not limit it. Unmapped changes trigger the full suite. Try a specific header in the library explorer.';
};
byId('full').onclick = () => {
  hint.textContent = 'Run regression tests checks tooling, native behavior and recorded replay. The documented run passed ' +
    tests.node + ' Node tests and ' + tests.native + ' native fixtures. Run it locally to check your changes.';
};
filterProjects();
