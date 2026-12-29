import { expect, it } from 'vitest';
import { listedTests, reportedTests, shardProblems } from '../scripts/check-test-shards.mjs';

const suite = [
  'a.test.js > one',
  'a.test.js > same title',
  'a.test.js > same title',
  'b.test.js > two',
];
const [first, second] = [suite.slice(0, 3), suite.slice(3)];

it('accepts shards that hold every test once', () => {
  expect(shardProblems(suite, [first, second])).toEqual([]);
});
it.each([
  ['a shard that never ran', [first], ['not run: b.test.js > two']],
  ['no reports at all', [], suite.length - 1],
  ['a test lost inside a file', [first.slice(1), second], ['not run: a.test.js > one']],
  [
    'one of two tests with the same title lost',
    [first.slice(0, 2), second],
    ['not run: a.test.js > same title'],
  ],
  ['a shard that ran twice', [first, second, second], 2],
  ['a test the suite does not have', [first, [...second, 'c.test.js > three']], 1],
])('rejects %s', (_, reports, problems) => {
  const found = shardProblems(suite, reports);
  if (Array.isArray(problems)) expect(found).toEqual(problems);
  else expect(found).toHaveLength(problems);
});
it('rejects an empty list of tests', () => {
  expect(shardProblems([], [])).toHaveLength(1);
});
it('reads the same names from the list and from a report', () => {
  const name = `suite > keeps "quotes" & <tags>, l'été`;
  const list = JSON.stringify([{ name, file: '/repo/testing/a.test.js' }]);
  const xml = `<testsuite name="testing/a.test.js"><testcase classname="testing/a.test.js" name="suite &gt; keeps &quot;quotes&quot; &amp; &lt;tags&gt;, l&apos;été" time="0.1"></testcase></testsuite>`;
  expect(reportedTests(xml)).toEqual(listedTests(list, '/repo'));
});
it('does not count a test that skipped itself while running', () => {
  const run = (name, result = '') =>
    `<testcase classname="a.test.js" name="${name}" time="0">${result}</testcase>`;
  const xml =
    run('one') +
    run('two', '<system-out>&lt;log</system-out>\n<skipped/>') +
    run('three', '<failure>no</failure>');
  expect(reportedTests(xml)).toEqual(['a.test.js > one', 'a.test.js > three']);
});
