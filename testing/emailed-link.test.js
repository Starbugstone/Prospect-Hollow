import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { clientComponent, findNode, mountComponent, nodeText } from './helpers/componentMount';

// A link from an email opens the account panel, whose code downloads on demand. A reload is
// the only way to fetch a missing file, so it takes the link along. Until then the address
// must not show it: it signs in whoever has it.
const panel = vi.hoisted(() => ({ missing: false }));
vi.mock('../src/components/account/AccountPanel.vue', async (importOriginal) => {
  if (panel.missing) throw new TypeError('Failed to fetch dynamically imported module');
  const { clientComponent } = await import('./helpers/componentMount');
  const path = 'src/components/account/AccountPanel.vue';
  return { __esModule: true, default: clientComponent((await importOriginal()).default, path) };
});
vi.mock('../src/components/LazyDialogStatus.vue', async (importOriginal) => {
  const { clientComponent } = await import('./helpers/componentMount');
  const path = 'src/components/LazyDialogStatus.vue';
  return { default: clientComponent((await importOriginal()).default, path) };
});

let unmount;
async function openLink(hash) {
  vi.resetModules();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const saves = new Map();
  vi.stubGlobal('localStorage', {
    get length() {
      return saves.size;
    },
    key: (index) => [...saves.keys()][index] ?? null,
    getItem: (key) => saves.get(key) ?? null,
    setItem: (key, value) => saves.set(key, value),
    removeItem: (key) => saves.delete(key),
  });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), { hidden: false, title: '', body: { nodeName: 'BODY' } }),
  );
  const address = new URL(`https://hollow.test/play${hash}`);
  vi.stubGlobal('location', Object.assign(address, { reload: vi.fn() }));
  vi.stubGlobal('history', {
    replaceState: (state, title, url) => (location.href = new URL(url, location.href).href),
  });
  vi.stubGlobal('navigator', {
    locks: { request: async (name, options, callback) => callback({ name }) },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ account: null, towns: [], csrf: 'test' }),
      text: async () => readFileSync('index.html', 'utf8'),
    })),
  );
  const { default: CloudRoot } = await import('../src/components/CloudRoot.vue');
  const { sfc } = await import('./helpers/componentFragments');
  const { createPinia, setActivePinia } = await import('pinia');
  const [dialog] = sfc('src/components/CloudRoot.vue').template.content.match(
    /<AccountPanel[\s\S]*?\/>/,
  );
  const pinia = createPinia();
  setActivePinia(pinia);
  const mounted = mountComponent(
    clientComponent(CloudRoot, 'src/components/CloudRoot.vue', dialog),
    {},
    { pinia },
  );
  unmount = mounted.unmount;
  return mounted.root;
}
afterEach(() => {
  unmount?.();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const press = (root, label) =>
  findNode(
    root,
    (node) => node.type === 'button' && nodeText(node).trim() === label,
  ).props.onClick();

it.each(['#login=abc', '#email=abc'])(
  'takes %s out of the address at once, and along in a reload for its missing panel',
  async (hash) => {
    panel.missing = true;
    const root = await openLink(hash);
    expect(location.hash).toBe('');
    await vi.waitFor(() => expect(nodeText(root)).toContain('This view could not load'), 5000);
    expect(location.hash).toBe('');
    await press(root, 'Reload the game');
    expect(location.reload).toHaveBeenCalledOnce();
    expect(location.hash).toBe(hash);
  },
  60000,
);

it.each(['#login=abc', '#email=abc'])(
  'hands %s to its panel',
  async (hash) => {
    panel.missing = false;
    const root = await openLink(hash);
    expect(location.hash).toBe('');
    const used = () =>
      hash.startsWith('#login')
        ? nodeText(root).includes('You opened a sign-in link.')
        : fetch.mock.calls.some(([, options]) => options?.body?.includes('abc'));
    await vi.waitFor(() => expect(used()).toBe(true), 5000);
  },
  60000,
);
