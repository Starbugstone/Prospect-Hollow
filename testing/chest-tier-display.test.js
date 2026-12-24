import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import HudPanel from '../src/components/HudPanel.vue';
import MineScoreMeter from '../src/components/MineScoreMeter.vue';
import RewardChest from '../src/components/RewardChest.vue';
import VictoryModal from '../src/components/VictoryModal.vue';
import { CHEST_TIER_START_LEVEL } from '../src/data/chestTiers';
import { setLocale } from '../src/i18n';
import { useCampaignStore } from '../src/stores/campaignStore';
import { useGameStore } from '../src/stores/gameStore';

beforeEach(() => vi.stubGlobal('document', { activeElement: null }));
afterEach(() => {
  setLocale('en');
  vi.unstubAllGlobals();
});

// Rendered text without tags, as a player reads it.
async function text(component, props = {}, state = {}, campaign = {}) {
  const pinia = createPinia();
  setActivePinia(pinia);
  Object.assign(useGameStore(), {
    playMode: 'normal',
    currentLevelId: CHEST_TIER_START_LEVEL,
    score: 0,
    elapsedMs: 0,
    speedTargetMs: 150000,
    objectives: [{ type: 'score', target: 4000 }],
    ...state,
  });
  Object.assign(useCampaignStore(), campaign);
  const html = await renderToString(createSSRApp({ render: () => h(component, props) }).use(pinia));
  const read = html
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
  return { html, read };
}
const meter = (state) => text(MineScoreMeter, {}, state);

it.each([
  // score, elapsed, what the score earns now and next, time left in the speed tier
  [0, 1000, ' Crystal 4,000 ', '0:29 Celestial'],
  [4000, 30001, ' Crystal Radiant 6,000 ', '0:19 Radiant'],
  [6000, 50001, ' Radiant Celestial 8,000 ', '1:39 Crystal'],
  [8000, 150000, ' Celestial ', '0:00 Crystal'],
])('shows what finishing now earns at %i points after %i ms', async (score, elapsed, now, time) => {
  const { read } = await meter({ score, elapsedMs: elapsed });
  expect(read).toContain(now);
  if (elapsed < 150000) expect(read).toContain(time);
  // A missed optional bonus just leaves the meter; nothing says the run failed.
  expect(read).not.toMatch(/fail|lost|miss/i);
});

it('reads the current chests and the next goal to screen readers', async () => {
  const { html } = await meter({ score: 6000, elapsedMs: 40000 });
  expect(html).toContain(
    'Two chests if you finish now (Score chest · Radiant + Speed chest · Radiant)',
  );
  expect(html).toContain('Next score tier: Celestial at 8,000');
});

it('keeps the meter of the opening levels free of tiers they cannot give', async () => {
  const state = { currentLevelId: CHEST_TIER_START_LEVEL - 1, score: 90000, elapsedMs: 1000 };
  const { html } = await meter(state);
  expect(html).not.toMatch(/Crystal|Radiant|Celestial/);
  expect((await text(HudPanel, {}, state)).read).not.toMatch(/Chest tiers/);
});

it('lists every goal and what each tier pays in the paused panel', async () => {
  // Level 37 chests hold 2,500 coins.
  const { read } = await text(HudPanel);
  expect(read).toMatch(/Crystal 4,000 2:30/);
  expect(read).toMatch(/Radiant \+500 coins with any prize 6,000 0:50/);
  expect(read).toMatch(
    /Celestial \+1,000 coins with any prize, and mine powers come in pairs 8,000 0:30/,
  );
});

const chest = (tier) => ({
  id: '1-score',
  runId: 1,
  source: 'score',
  label: 'Score chest',
  levelId: CHEST_TIER_START_LEVEL,
  economyVersion: tier ? 4 : 3,
  era: 'frontier',
  ...(tier ? { tier } : {}),
  items: [{ id: 'coins', kind: 'coins', label: 'Coins', quantity: 2500 }],
});
const opening = (tier) => text(RewardChest, { reward: chest(tier), chestIndex: 0, totalChests: 1 });

it('names the tier and what it adds on the chest, and nothing extra for a plain one', async () => {
  expect((await opening('radiant')).read).toMatch(
    /Score chest · Radiant .*Radiant \+500 coins with any prize /,
  );
  expect((await opening('celestial')).read).toMatch(/Celestial \+1,000 coins with any prize, and/);
  const crystal = await opening('crystal');
  expect(crystal.read).toContain('Score chest · Crystal');
  expect(crystal.html).not.toMatch(/chest-perk|chest-engraving/);
  // A chest saved before tiers keeps its single name.
  expect((await opening()).read).not.toMatch(/Crystal|Radiant|Celestial/);
});

it('says the same in French', async () => {
  setLocale('fr');
  expect((await opening('celestial')).read).toMatch(/Coffre de score · Céleste .*par deux/);
  expect((await text(HudPanel)).read).toContain('Rangs des coffres');
});

it('goes on at the first chest still closed when another window takes the results over', async () => {
  const rewards = ['score', 'speed'].map((source) => ({
    ...chest('radiant'),
    id: `1-${source}`,
    source,
    label: `${source === 'score' ? 'Score' : 'Speed'} chest`,
  }));
  const results = (pendingChests) =>
    text(VictoryModal, { rewards, scoreTarget: 4000 }, {}, { pendingChests });
  expect((await results(rewards)).read).toContain('1 / 2 · Score chest');
  expect((await results([rewards[1]])).read).toContain('2 / 2 · Speed chest');
  const { html } = await results([]);
  expect(html).not.toContain('chest-trigger');
  expect(html).toContain('victory-title');
});
