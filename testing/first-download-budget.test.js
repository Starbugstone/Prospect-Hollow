import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const script = resolve(__dirname, '../scripts/check-bundle-budget.mjs');
const made = [];
afterAll(() => made.forEach((path) => rmSync(path, { recursive: true, force: true })));

const BOARD = 'src/components/BoardCanvas.vue';
const RESULTS = 'src/components/VictoryModal.vue';
// What Vite writes about a build: the page, and the views it loads on demand.
const MANIFEST = {
  'index.html': { isEntry: true, css: ['assets/main-aaaaaaaa.css'], imports: ['_shared.js'] },
  '_shared.js': { css: ['assets/shared-aaaaaaaa.css'] },
  '_gift.js': {},
  [BOARD]: { isDynamicEntry: true, imports: ['_shared.js'] },
  [RESULTS]: {
    isDynamicEntry: true,
    css: ['assets/results-aaaaaaaa.css'],
    imports: ['_shared.js', '_gift.js'],
  },
  'src/components/town/TownView.vue': { isDynamicEntry: true, imports: ['_shared.js', '_gift.js'] },
};
// Random bytes don't compress, so these sizes are close to the gzipped sizes.
function site(files, page, manifest = MANIFEST) {
  const root = mkdtempSync(join(tmpdir(), 'ph-budget-'));
  made.push(root);
  mkdirSync(join(root, 'assets'));
  mkdirSync(join(root, '.vite'));
  if (manifest) writeFileSync(join(root, '.vite', 'manifest.json'), JSON.stringify(manifest));
  writeFileSync(join(root, 'index.html'), page);
  for (const [name, size] of Object.entries(files))
    writeFileSync(join(root, 'assets', name), randomBytes(size));
  return root;
}
const check = (root) =>
  spawnSync(process.execPath, [script, root], {
    cwd: resolve(__dirname, '..'),
    encoding: 'utf8',
    env: {
      ...process.env,
      PH_FIRST_DOWNLOAD_BYTES: '100000',
      PH_FRENCH_FIRST_DOWNLOAD_BYTES: '130000',
    },
  });
const page = (...files) => files.map((file) => `<link href="/assets/${file}">`).join('');

describe('the first-download budget', () => {
  it('accepts a page under its ceiling, ignoring lazy chunks', () => {
    const run = check(
      site(
        { 'main-aaaaaaaa.js': 80_000, 'lazy-aaaaaaaa.js': 400_000, 'fr-aaaaaaaa.js': 40_000 },
        page('main-aaaaaaaa.js'),
      ),
    );
    expect(run.status, run.stderr).toBe(0);
  });
  it('rejects a first download over it, counting everything linked', () => {
    const run = check(
      site(
        {
          'main-aaaaaaaa.js': 60_000,
          'vendor-aaaaaaa.js': 30_000,
          'main-aaaaaaaa.css': 30_000,
          'fr-aaaaaaaa.js': 10,
        },
        page('main-aaaaaaaa.js', 'vendor-aaaaaaa.js', 'main-aaaaaaaa.css'),
      ),
    );
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('First download');
  });
  it('refuses a page it reads no script from, rather than passing it', () => {
    expect(
      check(site({ 'main-aaaaaaaa.js': 10, 'fr-aaaaaaaa.js': 10 }, '<p>nothing linked</p>')).status,
    ).not.toBe(0);
  });
  // French players wait for their text before the first screen.
  it('rejects a French first download over its own ceiling', () => {
    const run = check(
      site({ 'main-aaaaaaaa.js': 80_000, 'fr-aaaaaaaa.js': 60_000 }, page('main-aaaaaaaa.js')),
    );
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('French first download');
  });
  it('refuses a build without its French text chunk, rather than passing it', () => {
    const run = check(site({ 'main-aaaaaaaa.js': 10 }, page('main-aaaaaaaa.js')));
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('French text chunks');
  });
});

// The mine must never open without its styles (src/game/phaser/loadBoard.js).
describe('the stylesheets of the board and the results', () => {
  const build = (manifest) =>
    check(
      site(
        { 'main-aaaaaaaa.js': 10, 'fr-aaaaaaaa.js': 10 },
        page('main-aaaaaaaa.js'),
        manifest && { ...MANIFEST, ...manifest },
      ),
    );
  it('accepts styles of their own and styles the page has loaded at startup', () => {
    const run = build({});
    expect(run.status, run.stderr).toBe(0);
  });
  it.each([
    ['the village', { '_gift.js': { css: ['assets/gift-aaaaaaaa.css'] } }],
    ['the board', { [BOARD]: { isDynamicEntry: true, css: ['assets/results-aaaaaaaa.css'] } }],
  ])('rejects one that the results share with %s', (_view, manifest) => {
    const run = build(manifest);
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('is shared by');
  });
  it.each([
    ['without a manifest', null, 'Cannot read'],
    ['with a chunk missing from it', { '_gift.js': undefined }, 'Cannot read'],
    ['where the results load at startup', { [RESULTS]: {} }, 'no longer a view'],
  ])('refuses a build %s, rather than passing it', (_case, manifest, reason) => {
    const run = build(manifest);
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain(reason);
  });
});
