import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(path, 'utf8');
const WORKFLOW = '.github/workflows/quality.yml';
// Shared by the suites, not one itself.
const HELPERS = ['support.php'];

const files = (folder) =>
  readdirSync(folder)
    .filter((file) => /\.(php|sh)$/.test(file) && !HELPERS.includes(file))
    .map((file) => `${folder}/${file}`);
const missingFrom = (workflow, suites) => suites.filter((suite) => !workflow.includes(suite));
// Every generated file has a `check:*` script that fails when the committed copy is stale.
const uncheckedLocally = (scripts) =>
  Object.keys(scripts).filter(
    (name) => name.startsWith('check:') && !scripts.verify.includes(`npm run ${name}`),
  );

describe('Every check runs where it can stop a mistake', () => {
  it('runs each backend and deployment suite in CI', () => {
    const suites = [...files('backend/tests'), ...files('tests/o2switch')];
    expect(suites.length).toBeGreaterThan(20);
    const missing = missingFrom(read(WORKFLOW), suites);
    expect(missing, `add to ${WORKFLOW}: ${missing.join(', ')}`).toEqual([]);
    expect(missingFrom('php backend/tests/saves.php', ['backend/tests/deadlocks.php'])).toEqual([
      'backend/tests/deadlocks.php',
    ]);
  });
  it('runs each generated-file check in npm run verify, and verify in CI', () => {
    const { scripts } = JSON.parse(read('package.json'));
    const unchecked = uncheckedLocally(scripts);
    expect(unchecked, `add to the verify script: ${unchecked.join(', ')}`).toEqual([]);
    expect(read(WORKFLOW)).toContain('npm run verify');
    expect(
      uncheckedLocally({ verify: 'npm test', 'check:save-rules': 'node export.mjs --check' }),
    ).toEqual(['check:save-rules']);
  });
});
