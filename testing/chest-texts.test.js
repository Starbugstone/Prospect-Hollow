import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import RewardChest from '../src/components/RewardChest.vue';
import VictoryModal from '../src/components/VictoryModal.vue';
import { CHEST_LABELS } from '../src/data/campaign';
import { CHEST_TEXTS } from '../src/data/chestTexts';
import { setLocale } from '../src/i18n';
import { frenchText as fr } from '../scripts/eslint-french-text.js';
import { clientComponent, findNode, mountComponent, nodeText } from './helpers/componentMount';

const KINDS = Object.keys(CHEST_LABELS);
const chest = (source) => ({
  id: `1-${source}`,
  source,
  label: CHEST_LABELS[source],
  items: [{ id: 'coins', kind: 'coins', label: 'Town coins', quantity: 100 }],
});

let unmount;
beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  setLocale('fr');
});
afterEach(() => {
  unmount?.();
  unmount = null;
  setLocale('en');
  vi.unstubAllGlobals();
});
function mount(component, file, props) {
  const pinia = createPinia();
  setActivePinia(pinia);
  const mounted = mountComponent(clientComponent(component, file), props, { pinia });
  unmount = mounted.unmount;
  return mounted.root;
}
const byClass = (root, name) =>
  findNode(root, ({ props }) => String(props.class).split(' ').includes(name));
const words = (node) => nodeText(node).replace(/\s+/g, ' ').trim();

it('has its own texts for every kind of chest', () => {
  expect(Object.keys(CHEST_TEXTS)).toEqual(KINDS);
  for (const kind of KINDS)
    expect(Object.keys(CHEST_TEXTS[kind])).toEqual(Object.keys(CHEST_TEXTS.score));
});

it.each(KINDS)('opens the %s chest in French', (source) => {
  const root = mount(RewardChest, 'src/components/RewardChest.vue', {
    reward: chest(source),
    chestIndex: 0,
    totalChests: 1,
  });
  const texts = CHEST_TEXTS[source];
  expect(words(byClass(root, 'chest-value'))).toBe(`1${fr['SURPRISE']} ${fr[texts.reward]}`);
  expect(words(byClass(root, 'chest-announcement'))).toContain(
    `${fr[texts.cheer]}${fr[texts.reason]}`,
  );
  expect(byClass(root, 'chest-trigger').props['aria-label']).toBe(fr[texts.open]);
});

it('opens a chest of a kind this version does not know', () => {
  const root = mount(RewardChest, 'src/components/RewardChest.vue', {
    reward: { ...chest('score'), source: 'daily', label: 'Daily chest' },
    chestIndex: 0,
    totalChests: 1,
  });
  expect(byClass(root, 'chest-trigger').props['aria-label']).toBe(fr['Open score chest']);
});

it.each([
  [[], 'CONTINUEZ LA CASCADE'],
  [['speed'], '1 COFFRE GAGNÉ'],
  [['score', 'speed'], '2 COFFRES GAGNÉS'],
])('counts the chests %j in French', (sources, text) => {
  const root = mount(VictoryModal, 'src/components/VictoryModal.vue', {
    rewards: sources.map(chest),
  });
  expect(words(byClass(root, 'arcade-kicker'))).toBe(`PARTIE TERMINÉE · ${text}`);
  for (const source of sources)
    expect(words(byClass(root, 'result-goals'))).toContain(fr[CHEST_TEXTS[source].result]);
});
