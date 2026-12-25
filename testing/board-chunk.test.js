import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { resolveConfig } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The puzzle board draws with Phaser and loads with it (game/phaser/loadBoard.js). Whatever
// the page imports statically downloads before the first screen, so the board's animation
// code must only be reachable through that dynamic import.
const root = path.resolve(import.meta.dirname, '..');
const STATIC =
  /(?:^|[\n;])\s*(?:import|export)\s+(?:[^'";]*?\sfrom\s*)?['"]([^'"]+)['"]|(?:^|[\n;])\s*import\s*['"]([^'"]+)['"]/g;
function resolve(from, request) {
  if (!request.startsWith('.')) return null;
  const base = path.resolve(path.dirname(from), request);
  for (const file of [base, `${base}.js`, `${base}.vue`, path.join(base, 'index.js')])
    if (existsSync(file) && statSync(file).isFile()) return file;
  return null;
}
function staticGraph(entry) {
  const seen = new Set();
  const queue = [path.join(root, entry)];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file) || !/\.(?:js|vue)$/.test(file)) continue;
    seen.add(file);
    for (const [, from, bare] of readFileSync(file, 'utf8').matchAll(STATIC)) {
      const next = resolve(file, from ?? bare);
      if (next) queue.push(next);
    }
  }
  return [...seen].map((file) => path.relative(root, file));
}
const BOARD_ONLY = /^src\/game\/phaser\/(?!BoardReadiness\.js$|loadBoard\.js$)/;

it('keeps the board renderer out of what the page loads at startup', () => {
  const startup = staticGraph('src/main.js');
  expect(startup).toContain('src/stores/gameStore.js');
  expect(startup.filter((file) => BOARD_ONLY.test(file))).toEqual([]);
});

it('keeps the chest opening and results out of what the page loads at startup', () => {
  const startup = staticGraph('src/main.js');
  for (const name of ['VictoryModal', 'RewardChest'])
    expect(startup).not.toContain(`src/components/${name}.vue`);
});

describe('opening the board', () => {
  const victory = vi.fn(async () => ({ default: {} }));
  const pictures = [];
  let loader;
  beforeEach(async () => {
    vi.resetModules();
    victory.mockClear();
    pictures.length = 0;
    vi.stubGlobal(
      'Image',
      class {
        set src(src) {
          pictures.push(src);
        }
      },
    );
    vi.doMock('../src/components/VictoryModal.vue', victory);
    vi.doMock('../src/components/BoardCanvas.vue', () => ({ default: { board: true } }));
    loader = await import('../src/game/phaser/loadBoard');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('brings the chest opening, the results and every prize picture, once', async () => {
    await loader.prefetchBoard();
    expect((await loader.loadBoard()).default.board).toBe(true);
    expect(victory).toHaveBeenCalledOnce();
    const { CHEST_DROPS, COIN_TIERS, rewardArt } = await import('../src/data/rewards');
    const art = [...CHEST_DROPS, ...COIN_TIERS].map(rewardArt);
    expect([...pictures].sort()).toEqual([...new Set(art)].sort());
    for (const src of pictures) expect(existsSync(path.join(root, 'public', src))).toBe(true);
  });

  it('stays closed when the results did not load, also after a failed prefetch', async () => {
    victory.mockRejectedValueOnce(new Error('offline'));
    await loader.prefetchBoard();
    await expect(loader.loadBoard()).rejects.toThrow();
  });

  // The helper Vite puts around every lazy import of a build, taken from the installed Vite.
  async function vitePreload() {
    const { plugins } = await resolveConfig({ configFile: false, logLevel: 'silent' }, 'build');
    const { load } = plugins.find(({ name }) => name === 'vite:build-import-analysis');
    const environment = { config: { base: '/', build: { modulePreload: { polyfill: true } } } };
    const { code } = load.handler.call({ environment }, '\0vite/preload-helper.js');
    const source = code.replaceAll('__VITE_IS_MODERN__', 'true');
    return (await import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(source)}`))
      .__vitePreload;
  }
  it('stays closed after a stylesheet failed, which Vite reports as loaded the next time', async () => {
    const links = [];
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', {
      getElementsByTagName: () => links,
      querySelector: () => null,
      createElement: () => new EventTarget(),
      head: {
        appendChild(link) {
          links.push(link);
          queueMicrotask(() => link.dispatchEvent(new Event('error')));
        },
      },
    });
    const preload = await vitePreload();
    const results = () => preload(async () => 'results', ['assets/results.css']);
    const load = loader.sharedLoader(results);
    await expect(load()).rejects.toThrow('Unable to preload CSS');
    await expect(results()).resolves.toBe('results');
    await expect(load()).rejects.toThrow('Unable to preload CSS');
    expect(links).toHaveLength(1);
  });
});

it('reaches the board renderer through the board chunk', () => {
  const board = staticGraph('src/components/BoardCanvas.vue');
  for (const file of ['BoardAnimator.js', 'BoardInput.js', 'BonusEffects.js'])
    expect(board).toContain(`src/game/phaser/${file}`);
});

it('would notice a store importing the animator again', () => {
  // The walker follows a plain static import: the lazy chunk's own graph proves it.
  expect(staticGraph('src/game/phaser/boardPresenters.js')).toContain(
    'src/game/phaser/BoardAnimator.js',
  );
});
