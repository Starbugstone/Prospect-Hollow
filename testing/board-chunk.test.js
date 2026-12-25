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
  const board = vi.fn(() => ({ default: { board: true } }));
  let pictures, loader;
  beforeEach(async () => {
    vi.resetModules();
    victory.mockClear();
    pictures = [];
    vi.stubGlobal(
      'Image',
      class {
        constructor() {
          pictures.push(this);
        }
      },
    );
    vi.doMock('../src/components/VictoryModal.vue', victory);
    vi.doMock('../src/components/BoardCanvas.vue', board);
    loader = await import('../src/game/phaser/loadBoard');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('brings the chest opening and the results, once', async () => {
    await loader.prefetchBoard();
    expect((await loader.loadBoard()).default.board).toBe(true);
    expect(victory).toHaveBeenCalledOnce();
  });

  it('stays closed without the results, and asks again for a script that failed on its own', async () => {
    victory.mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'));
    await expect(loader.loadBoard()).rejects.toThrow();
    expect(pictures).toEqual([]);
    expect((await loader.loadBoard()).default.board).toBe(true);
  });

  it('asks for every prize picture after the code, and again for one that failed', async () => {
    let arrive;
    victory.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
    const loading = loader.loadBoard();
    await vi.waitFor(() => expect(victory).toHaveBeenCalled());
    expect(pictures).toEqual([]);
    arrive({ default: {} });
    await loading;
    const { CHEST_DROPS, COIN_TIERS, rewardArt } = await import('../src/data/rewards');
    const art = new Set([...CHEST_DROPS, ...COIN_TIERS].map(rewardArt));
    expect(pictures.map(({ src }) => src).sort()).toEqual([...art].sort());
    expect(pictures.every(({ fetchPriority }) => fetchPriority === 'low')).toBe(true);
    for (const src of art) expect(existsSync(path.join(root, 'public', src))).toBe(true);
    const [failed] = pictures;
    failed.onerror();
    await loader.loadBoard();
    expect(pictures.slice(art.size).map(({ src }) => src)).toEqual([failed.src]);
  });

  it('keeps a failed stylesheet of the village or a dialog out of the mine, and the reverse', async () => {
    // Vitest wraps what a mocked module throws; a browser does not.
    vi.resetModules();
    vi.doMock('../src/services/loadCode', async (importOriginal) => {
      const original = await importOriginal();
      const unwrap = (importer) => () =>
        importer().catch((error) => {
          throw error.cause ?? error;
        });
      return {
        ...original,
        sharedLoader: (importer, ...group) => original.sharedLoader(unwrap(importer), ...group),
      };
    });
    loader = await import('../src/game/phaser/loadBoard');
    const { sharedLoader } = await import('../src/services/loadCode');
    const unstyled = async () => {
      throw new Error('Unable to preload CSS for /assets/one.css');
    };
    const other = () => sharedLoader(async () => 'another dialog')();
    victory.mockImplementationOnce(unstyled);
    await expect(loader.loadBoard()).rejects.toThrow('Unable to preload CSS');
    await expect(other()).resolves.toBe('another dialog');
    vi.resetModules();
    const { loadBoard } = await import('../src/game/phaser/loadBoard');
    const fresh = await import('../src/services/loadCode');
    await expect(fresh.sharedLoader(unstyled)()).rejects.toThrow('Unable to preload CSS');
    await expect(fresh.sharedLoader(async () => 'another dialog')()).rejects.toThrow('preload CSS');
    expect((await loadBoard()).default.board).toBe(true);
    vi.doUnmock('../src/services/loadCode');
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
    const { sharedLoader } = await import('../src/services/loadCode');
    const load = sharedLoader(results);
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
