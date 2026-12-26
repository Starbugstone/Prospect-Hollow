import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(path, 'utf8');
const WORKFLOW = '.github/workflows/quality.yml';
// Shared by the suites, not one itself.
const HELPERS = ['support.php'];

// The commands of a workflow or an npm script as lists of words, without comments and
// leading variables. A name inside a comment or another word is not a run, and neither is a
// command before `||`: its failure is swallowed. Known limits: a step with `if: false` and a
// reduced shard matrix are not noticed.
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
// One command renews every generated catalog, so none is forgotten after a content change.
const EXPORT = 'npm run export:all';
const exportsLeftOut = (scripts) => {
  const run = scriptsRun(EXPORT, scripts);
  return Object.keys(scripts).filter((name) => name.startsWith('export:') && !run.has(name));
};
// Each has a `check:*` script of the same name. A file a test writes is checked by that test.
const exportsNotChecked = (scripts) =>
  Object.keys(scripts).filter(
    (name) =>
      name.startsWith('export:') &&
      name !== 'export:all' &&
      !/^vitest run testing\/[\w-]+\.test\.js --update$/.test(scripts[name]) &&
      !Object.hasOwn(scripts, name.replace('export:', 'check:')),
  );
// A generator that can check its own output has a `check:*` script that does.
const generatorsNotChecked = (generators, scripts) => {
  const checks = Object.entries(scripts)
    .filter(([name]) => name.startsWith('check:'))
    .map(([, command]) => command);
  return generators.filter((path) => !checks.includes(`node ${path} --check`));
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
  it('renews every generated catalog with one command, and checks each one', () => {
    const left = exportsLeftOut(scripts);
    expect(left, `add to the export:all script: ${left.join(', ')}`).toEqual([]);
    const unchecked = exportsNotChecked(scripts);
    expect(unchecked, `add a check:* script for: ${unchecked.join(', ')}`).toEqual([]);
    const generators = readdirSync('scripts')
      .map((file) => `scripts/${file}`)
      .filter((path) => path.endsWith('.mjs') && read(path).includes("includes('--check')"));
    expect(generators.length).toBeGreaterThan(4);
    const idle = generatorsNotChecked(generators, scripts);
    expect(idle, `add a check:* script for: ${idle.join(', ')}`).toEqual([]);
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
  it('notices a generated catalog left out of the one command, or never checked', () => {
    const own = {
      'export:all': 'npm run export:save-rules && npm run export:measures',
      'export:save-rules': 'node scripts/rules.mjs',
      'check:save-rules': 'node scripts/rules.mjs --check',
      'export:measures': 'vitest run testing/measures.test.js --update',
    };
    expect(exportsLeftOut(own)).toEqual([]);
    expect(exportsNotChecked(own)).toEqual([]);
    expect(generatorsNotChecked(['scripts/rules.mjs'], own)).toEqual([]);
    const more = { ...own, 'export:levels': 'node scripts/levels.mjs' };
    expect(exportsLeftOut(more)).toEqual(['export:levels']);
    expect(exportsNotChecked(more)).toEqual(['export:levels']);
    expect(generatorsNotChecked(['scripts/levels.mjs'], more)).toEqual(['scripts/levels.mjs']);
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
