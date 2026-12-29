// CI splits the tests into shards. Each test of the unsplit suite has to be in exactly one of
// their reports; a shard that never ran leaves no failure behind, only missing tests.
// Usage: node scripts/check-test-shards.mjs <vitest list --json file> <JUnit report>...
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const decode = (text) =>
  text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, decimal, name) =>
    hex || decimal
      ? String.fromCodePoint(parseInt(hex ?? decimal, hex ? 16 : 10))
      : (ENTITIES[name] ?? all),
  );
export const listedTests = (json, root = process.cwd()) =>
  JSON.parse(json).map(({ file, name }) => `${relative(root, file)} > ${name}`);
/** The tests a JUnit report says it ran. One that skipped itself did not run. */
export const reportedTests = (xml) =>
  [...xml.matchAll(/<testcase\s((?:[^>"]|"[^"]*")*?)(?:\/>|>(.*?)<\/testcase>)/gs)]
    .filter(([, , result]) => !/<skipped\b/.test(result ?? ''))
    .map(([, attributes]) => {
      const read = (key) => decode(attributes.match(new RegExp(`(?:^|\\s)${key}="([^"]*)"`))[1]);
      return `${read('classname')} > ${read('name')}`;
    });

// Titles can repeat within a file, so tests are counted, not only looked up.
const count = (tests) => {
  const counts = new Map();
  for (const test of tests) counts.set(test, (counts.get(test) ?? 0) + 1);
  return counts;
};
/** What keeps the reports from being the listed tests, each once. Empty when they are. */
export function shardProblems(listed, reports) {
  const expected = count(listed);
  const ran = count(reports.flat());
  const files = reports.map((tests) => new Set(tests.map((test) => test.split(' > ')[0])));
  const problems = files.flatMap((own, i) =>
    [...own]
      .filter((file) => files.slice(i + 1).some((other) => other.has(file)))
      .map((file) => `in two shards: ${file}`),
  );
  if (!listed.length) problems.push('the list of all tests is empty');
  for (const [test, times] of expected)
    if ((ran.get(test) ?? 0) < times) problems.push(`not run: ${test}`);
  for (const [test, times] of ran)
    if (times > (expected.get(test) ?? 0)) problems.push(`not in the suite, or run twice: ${test}`);
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [list, ...paths] = process.argv.slice(2);
  const listed = listedTests(readFileSync(list, 'utf8'));
  const reports = paths.map((path) => reportedTests(readFileSync(path, 'utf8')));
  const problems = shardProblems(listed, reports);
  const sizes = reports.map((tests) => tests.length).join(' + ') || 0;
  console.log(`${listed.length} tests in the suite, ${sizes} in ${reports.length} reports.`);
  if (problems.length) {
    console.error([...problems.slice(0, 20), `${problems.length} problems`].join('\n'));
    process.exitCode = 1;
  }
}
