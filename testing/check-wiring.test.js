import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(path, 'utf8');
const WORKFLOW = '.github/workflows/quality.yml';
// Shared by the suites, not one itself.
const HELPERS = ['support.php'];

// The commands of a workflow or an npm script as lists of words, without comments and
// leading variables. A name inside a comment or another word is not a run, and neither is a
// command before `||`: its failure is swallowed. Known limits: a step with `if: false`, a
// reduced shard matrix and an `export:*` script without its `check:*` are not noticed.
const commandsOf = (text) =>
  text
    .split('\n')
    .map((line) => line.replace(/(^|\s)#.*$/, '').replace(/^\s*(- )?(run:)?/, ''))
    .flatMap((line) => line.split(';'))
    .flatMap((part) => part.split('||').at(-1).split('&&'))
    .map((command) => command.trim().replace(/^(\w+=("[^"]*"|\S*)\s+)+/, ''))
    .map((command) => command.split(/\s+/));
const suitesNotRun = (workflow, suites) => {
  const run = commandsOf(workflow).flatMap(([tool, ...args]) =>
    // `php -l` and `bash -n` only check the syntax.
    ['php', 'bash'].includes(tool) && !args.some((arg) => ['-l', '-n'].includes(arg)) ? args : [],
  );
  return suites.filter((suite) => !run.includes(suite));
};
// Every npm script these commands run, including the ones those scripts run.
function scriptsRun(text, scripts, found = new Set()) {
  for (const [tool, first, second] of commandsOf(text)) {
    const name = first === 'run' ? second : first;
    if (tool !== 'npm' || !Object.hasOwn(scripts, name) || found.has(name)) continue;
    found.add(name);
    scriptsRun(scripts[name], scripts, found);
  }
  return found;
}
const VERIFY = 'npm run verify';
// Every generated file has a `check:*` script that fails when the committed copy is stale.
const checksNotVerified = (scripts) => {
  const run = scriptsRun(VERIFY, scripts);
  return Object.keys(scripts).filter((name) => name.startsWith('check:') && !run.has(name));
};
// CI may run verify itself, or its parts in separate jobs. A script with a command of its own
// is a step, also when it runs other scripts too.
const verifiedNotInCi = (workflow, scripts) => {
  const run = scriptsRun(workflow, scripts);
  const steps = [...scriptsRun(VERIFY, scripts)].filter((name) =>
    commandsOf(scripts[name]).some(([tool]) => tool !== 'npm'),
  );
  return steps.filter((name) => !run.has(name));
};
const files = (folder) =>
  readdirSync(folder)
    .filter((file) => /\.(php|sh)$/.test(file) && !HELPERS.includes(file))
    .map((file) => `${folder}/${file}`);

describe('Every check runs where it can stop a mistake', () => {
  const workflow = read(WORKFLOW);
  const { scripts } = JSON.parse(read('package.json'));

  it('runs each backend and deployment suite in CI', () => {
    const suites = [...files('backend/tests'), ...files('tests/o2switch')];
    expect(suites.length).toBeGreaterThan(20);
    const missing = suitesNotRun(workflow, suites);
    expect(missing, `add to ${WORKFLOW}: ${missing.join(', ')}`).toEqual([]);
  });
  it('runs each generated-file check in npm run verify, and each step of verify in CI', () => {
    const unchecked = checksNotVerified(scripts);
    expect(unchecked, `add to the verify script: ${unchecked.join(', ')}`).toEqual([]);
    const missing = verifiedNotInCi(workflow, scripts);
    expect(missing, `add to ${WORKFLOW}: ${missing.join(', ')}`).toEqual([]);
  });
  it('counts only a suite that really runs', () => {
    const suite = 'backend/tests/deadlocks.php';
    const notRun = (text) => suitesNotRun(text, [suite]).length === 1;
    expect(notRun(`          TEST_DATABASE_URL="$DATABASE_URL" php -d a=1 ${suite}`)).toBe(false);
    expect(notRun(`      - run: php ${suite}`)).toBe(false);
    expect(notRun(`          # php ${suite}`)).toBe(true);
    expect(notRun(`          php backend/tests/saves.php # ${suite}`)).toBe(true);
    expect(notRun(`          echo php ${suite}`)).toBe(true);
    expect(notRun(`          php ${suite}.old`)).toBe(true);
    expect(notRun(`          php -l ${suite}`)).toBe(true);
    expect(notRun(`          bash -n ${suite}`)).toBe(true);
    expect(notRun(`          php ${suite} || true`)).toBe(true);
  });
  it('counts only an npm script that really runs, also through another script', () => {
    const own = {
      'check:save-rules': 'node export.mjs --check',
      'check:save-rules-extra': 'node extra.mjs --check',
      test: 'vitest run',
      'verify:static': 'npm run check:save-rules && npm run check:save-rules-extra',
      verify: 'npm run verify:static && npm test',
    };
    expect(checksNotVerified(own)).toEqual([]);
    expect(
      checksNotVerified({ ...own, 'verify:static': 'npm run check:save-rules-extra' }),
    ).toEqual(['check:save-rules']);
    expect(verifiedNotInCi('- run: npm run verify', own)).toEqual([]);
    const split = '- run: npm run verify:static\n- run: npm test -- --shard=1/2';
    expect(verifiedNotInCi(split, own)).toEqual([]);
    expect(verifiedNotInCi('- run: npm run verify:static', own)).toEqual(['test']);
    const mixed = { ...own, lint: 'eslint . && npm run unused', unused: 'knip' };
    mixed.verify += ' && npm run lint';
    expect(verifiedNotInCi(`${split}\n- run: npm run unused`, mixed)).toEqual(['lint']);
    expect(verifiedNotInCi(`${split}\n- run: npm run lint`, mixed)).toEqual([]);
    for (const idle of [
      'npm run verify || true',
      '# npm run verify',
      'echo npm run verify',
      '- name: npm run verify',
    ])
      expect(verifiedNotInCi(idle, own)).toHaveLength(3);
  });
});
