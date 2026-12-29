const regressionButton = document.getElementById('regression-run');
const affectedButton = document.getElementById('regression-affected');
regressionButton.addEventListener('click', () => runRegression(false));
affectedButton.addEventListener('click', () => runRegression(true));

async function runRegression(changed) {
  const status = document.getElementById('regression-status');
  const details = document.getElementById('regression-details');
  const output = document.getElementById('regression-output');
  affectedButton.disabled = true;
  regressionButton.disabled = true;
  document.getElementById('regression-result').hidden = false;
  status.textContent = changed ? 'Checking changed files and their dependencies...' : 'Running workspace regression tests...';
  details.hidden = true;
  try {
    const response = await fetch('/api/regression', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: changed ? 'changed' : 'full' })
    });
    const result = await response.json();
    const scope = result.output?.startsWith('Affected tests.') ? 'Affected' : 'Full';
    status.textContent = response.ok ? scope + ' regression tests passed.' : result.error || 'Regression failed.';
    output.textContent = result.output || '';
    details.hidden = !result.output;
    details.open = changed || !response.ok;
  } catch (error) {
    status.textContent = 'Could not retrieve test results. Check the uploader server. ' + error.message;
  } finally {
    affectedButton.disabled = false;
    regressionButton.disabled = false;
  }
}
