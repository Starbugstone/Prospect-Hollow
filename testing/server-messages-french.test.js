import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ESLint } from 'eslint';
import { frenchText } from '../scripts/eslint-french-text.js';

const SERVER = 'backend/src';
// The admin panel, its sync log included, is English only.
const ADMIN_ONLY = /^(Admin|SyncRejections)/;
const STRING = /^\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|self::([A-Z_]+))\s*/;

// What hidden finds are called in messages, so a new find needs its French lines too.
const findNames = () => {
  const names = readFileSync(`${SERVER}/PublicTown.php`, 'utf8').match(
    /FIND_NAMES = \[(.*?)\]/s,
  )[1];
  return [...names.matchAll(/=> '([^']+)'/g)].map(([, name]) => name);
};
// A PHP string expression as the sentences a player can receive, or null when it holds
// something this check cannot follow.
function sentences(source, expression) {
  let text = '';
  for (let rest = expression; ;) {
    const part = rest.match(STRING);
    if (!part) return null;
    const constant = part[3] && source.match(new RegExp(`const ${part[3]} = (\\d+);`))?.[1];
    if (part[3] && !constant) return null;
    text += constant ?? (part[1] ?? part[2]).replace(/\\(['"])/g, '$1');
    rest = rest.slice(part[0].length);
    if (!rest.startsWith('.')) break;
    rest = rest.slice(1);
  }
  const all = text.includes('$name')
    ? findNames().map((name) => text.replace('$name', name))
    : [text];
  return all.some((sentence) => sentence.includes('$')) ? null : all;
}
function serverMessages(source) {
  const starts = [
    ...source.matchAll(/new ApiError\(\s*\d+,/g),
    ...source.matchAll(/\['error' =>(?=\s*')/g),
  ];
  return starts.map((match) => {
    const start = match.index + match[0].length;
    const line = source.slice(0, start).split('\n').length;
    return { line, texts: sentences(source, source.slice(start, start + 600)) };
  });
}
const untranslated = (file, source) =>
  serverMessages(source).flatMap(({ line, texts }) =>
    texts
      ? texts
          .filter((text) => !Object.hasOwn(frenchText, text))
          .map((text) => `${file}:${line} ${text}`)
      : [`${file}:${line} is composed from values: send one fixed sentence`],
  );

describe('Messages a French player can be shown', () => {
  it('have French text for everything the server answers', () => {
    const files = readdirSync(SERVER).filter((f) => f.endsWith('.php') && !ADMIN_ONLY.test(f));
    const found = files.map((file) => readFileSync(`${SERVER}/${file}`, 'utf8'));
    expect(found.flatMap(serverMessages).length).toBeGreaterThan(80);
    expect(
      files.flatMap((file, i) => untranslated(file, found[i])),
      'add the French text to src/i18n/problems.fr.json',
    ).toEqual([]);
  });
  it('reject a new server message without French text, or one with a value inside', () => {
    expect(untranslated('New.php', "throw new ApiError(409, 'The mine is closed.');")).toEqual([
      'New.php:1 The mine is closed.',
    ]);
    expect(untranslated('New.php', 'throw new ApiError(409, "Wait $minutes minutes.");')).toEqual([
      'New.php:1 is composed from values: send one fixed sentence',
    ]);
    expect(untranslated('New.php', "throw new ApiError(401, 'Please sign in again.');")).toEqual(
      [],
    );
  });
  it('are linted in the game: t() and errors that reach a screen', async () => {
    const lint = async (code, filePath) => {
      const [{ messages }] = await new ESLint().lintText(code, { filePath });
      return messages.filter((m) => m.ruleId === 'hollow/french-text').map((m) => m.messageId);
    };
    const service = 'src/services/syncService.js';
    expect(await lint("throw new Error('The mine is closed.');", service)).toEqual(['missing']);
    expect(await lint("throw new Error('Sign in to save this town.');", service)).toEqual([]);
    expect(await lint('throw new Error(`Failed (HTTP ${status}).`);', service)).toEqual([
      'composedError',
    ]);
    for (const message of ["ok ? 'Wait' : `${n} left`", "'Failed: ' + reason", "a || 'No ' + b"])
      expect(await lint(`throw new Error(${message});`, service)).toContain('composedError');
    expect(await lint('throw new Error(first + second);', service)).toEqual([]);
    expect(await lint("t(busy ? 'Saving' : 'The mine is closed.');", service)).toEqual(
      expect.arrayContaining(['missing']),
    );
    expect(await lint('t(`Wait ${minutes} minutes`);', service)).toEqual(['composed']);
    const view = '<template><p>{{ t("The mine is closed.") }}</p></template>';
    expect(await lint(view, 'src/components/HudPanel.vue')).toEqual(['missing']);
    expect(await lint(view, 'src/admin/AdminApp.vue')).toEqual([]);
  });
});
