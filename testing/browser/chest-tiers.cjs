// Chest tiers check: enters the mine from the village, plays a puzzle, then opens chests
// of each tier through the reel and reads the results, at desktop and phone width, in
// English and French, with and without reduced motion. It fails when a tier's name or purse
// is missing from the text, when the coins paid differ from what the screen says, when text
// is cut off or covers the board, when a missed tier reads as a failure, when a reload pays
// unopened chests other than once, or on a page error.
// Run it with the Docker browser setup of the board motion check
// (docs/deep-mine-levels.md#board-motion-check). ONLY=desktop-celestial runs one case.
// Captures go to output/playwright/chest-tiers/ (or CAPTURES).
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {
  chromium,
  SOFTWARE_WEBGL,
  pageErrors,
  playedProfile,
  preparePage,
  testOrigin,
} = require('./helpers.cjs');

const OUTPUT = process.env.CAPTURES || 'output/playwright/chest-tiers';
const LEVEL = 151;
const desktop = { width: 1280, height: 800 };
const phone = { width: 412, height: 732 };
const smallPhone = { width: 360, height: 640 };
const sideways = { width: 732, height: 412 };
const still = { reducedMotion: 'reduce' };
const french = { locale: 'fr-FR' };
// `run`: score as a share of the target, and the time target divided by this.
const CASES = [
  { name: 'desktop-played', size: desktop, level: 37, play: true },
  { name: 'desktop-crystal', size: desktop, run: [1, 1], tiers: ['Crystal', 'Crystal'] },
  { name: 'desktop-radiant', size: desktop, run: [1.5, 3], tiers: ['Radiant', 'Radiant'] },
  { name: 'desktop-celestial', size: desktop, run: [2, 5], tiers: ['Celestial', 'Celestial'] },
  {
    name: 'desktop-fr-reduced',
    size: desktop,
    run: [2, 3],
    tiers: ['Céleste', 'Radieux'],
    ...french,
    ...still,
  },
  { name: 'phone-played', size: phone, level: 37, play: true, ...still },
  { name: 'phone-radiant', size: phone, run: [1.5, 5], tiers: ['Radiant', 'Celestial'] },
  { name: 'phone-fr', size: phone, run: [2, 3], tiers: ['Céleste', 'Radieux'], ...french },
  {
    name: 'phone-fr-reduced',
    size: phone,
    run: [1.5, 5],
    tiers: ['Radieux', 'Céleste'],
    ...french,
    ...still,
  },
  {
    name: 'phone-reduced',
    size: phone,
    run: [2, 5],
    tiers: ['Celestial', 'Celestial'],
    ...still,
  },
  {
    name: 'small-phone-fr',
    size: smallPhone,
    run: [2, 5],
    tiers: ['Céleste', 'Céleste'],
    ...french,
    ...still,
  },
  {
    name: 'sideways-fr',
    size: sideways,
    run: [2, 5],
    tiers: ['Céleste', 'Céleste'],
    ...french,
    ...still,
  },
  // Both optional targets missed: one plain completion chest, and no word of failure.
  { name: 'phone-missed', size: phone, run: [0.5, 0.5], tiers: [], ...still },
  { name: 'phone-fr-missed', size: phone, run: [0.5, 0.5], tiers: [], ...french, ...still },
  {
    name: 'phone-reload',
    size: phone,
    run: [2, 5],
    tiers: ['Celestial', 'Celestial'],
    reload: true,
  },
].filter(({ name }) => !process.env.ONLY || process.env.ONLY.split(',').includes(name));

async function check(browser, entry) {
  const { size, locale, reducedMotion } = entry;
  const context = await browser.newContext({
    viewport: size,
    locale: locale ?? 'en-US',
    ...(reducedMotion ? { reducedMotion } : {}),
  });
  // A page left open by a failed case would slow down every case after it.
  try {
    return await journey(context, entry);
  } finally {
    await context.close();
  }
}

async function journey(context, { name, level = LEVEL, run, tiers, play, reload, reducedMotion }) {
  context.setDefaultTimeout(30000);
  const profile = playedProfile(level);
  profile.town = { tourSeen: true, constructionTipSeen: true, coins: 100 };
  await context.addInitScript(preparePage, {});
  // Written once, so a reload finds the game's own save.
  await context.addInitScript((save) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('crystal-cascade-profile-v3', JSON.stringify(save));
  }, profile);
  const page = await context.newPage();
  // The API is absent on a bare Vite server, so only page errors count.
  const errors = pageErrors(page, { consoleErrors: false });
  const shot = (step) => page.screenshot({ path: `${OUTPUT}/${name}-${step}.png` });
  const game = (read) =>
    page.evaluate(`(() => { const game = window.stores().get('game'); return ${read}; })()`);
  await page.goto(`${testOrigin()}/play`, { timeout: 90000 });
  await page.waitForFunction(() => window.stores?.()?.get('game'), null, { timeout: 90000 });

  // The real entry: the village's Mine tab, then its button.
  await page.locator('.town-tab-mine').click();
  await page.waitForFunction(
    (id) => {
      const game = window.stores().get('game');
      return game.currentLevelId === id && game.renderer?.animator && !game.animationInProgress;
    },
    level,
    { timeout: 60000 },
  );
  for (let i = 0; i < 20 && (await game('game.inputPaused')); i++) {
    const guide = page.locator('dialog[open].obstacle-guide button.mine-play-button');
    if (await guide.isVisible().catch(() => false)) await guide.click();
    const tip = page.locator('.guidance-tip:visible button').first();
    if (await tip.isVisible().catch(() => false)) await tip.click();
    await page.waitForTimeout(150);
  }
  await shot('meter');
  const cutOff = (selector) =>
    page.locator(selector).evaluateAll((nodes) =>
      nodes
        .filter((node) => node.checkVisibility())
        .filter((node) => {
          const { left, right } = node.getBoundingClientRect();
          return left < -1 || right > innerWidth + 1 || node.scrollWidth > node.clientWidth + 1;
        })
        .map((node) => `${node.className}: ${node.textContent.trim()}`),
    );

  const readsKindly = async (selector) =>
    assert.doesNotMatch(
      await page.locator(selector).innerText(),
      /\b(fail|failed|failure|lost|lose|échec|échoué|perdu|raté)/i,
      `${name}: a missed tier reads as a failure`,
    );

  if (play) {
    // Real swipes on the board, following the game's own hint.
    for (let turn = 0; turn < 200 && !(await game('game.levelCleared')); turn++) {
      const move = await page.evaluate(() => {
        const game = window.stores().get('game');
        if (game.animationInProgress || game.levelCleared) return null;
        game.computeHintMove();
        if (!game.hintMove) return null;
        const { swap, activateInPlace } = game.hintMove;
        const animator = game.renderer.animator;
        const canvas = document.querySelector('.board-frame canvas');
        const box = canvas.getBoundingClientRect();
        const { width, height } = animator.scene.scale;
        const at = (index) => {
          const { x, y } = animator.position(index);
          return [box.x + (x * box.width) / width, box.y + (y * box.height) / height];
        };
        return { a: at(swap.aIndex), b: at(swap.bIndex), activateInPlace, moves: game.moves };
      });
      if (!move) {
        await page.waitForTimeout(80);
        continue;
      }
      if (move.activateInPlace) await page.mouse.dblclick(...move.a);
      else {
        await page.mouse.move(...move.a);
        await page.mouse.down();
        await page.mouse.move(...move.b, { steps: 4 });
        await page.mouse.up();
      }
      await page
        .waitForFunction(
          (moves) => {
            const game = window.stores().get('game');
            return game.levelCleared || (game.moves !== moves && !game.animationInProgress);
          },
          move.moves,
          { timeout: 20000 },
        )
        .catch(() => {});
      if (turn === 6) await shot('meter-played');
    }
    assert(await game('game.levelCleared'), `${name}: the puzzle was not finished`);
  } else {
    // Only the score and clock are set; the store settles the run as it does in play.
    // A fifth of the tier's time is left, so a slow browser stays in the tier.
    const setRun = () =>
      page.evaluate(([times, parts]) => {
        const game = window.stores().get('game');
        const target = game.objectives.find(({ type }) => type === 'score').target;
        game.score = Math.ceil(target * times);
        game.playClock.elapsed = (game.speedTargetMs / parts) * 0.8;
        game.syncRunClock(false);
      }, run);
    await setRun();
    // The score swells for 0.6 s when it earns a star.
    await page.waitForTimeout(1200);
    assert.deepEqual(await cutOff('.mine-score-meter *'), [], `${name}: meter text cut off`);
    // Nothing but the board itself is drawn where the board is.
    const covering = await page.evaluate(() => {
      const canvas = document.querySelector('.board-frame canvas');
      const box = canvas.getBoundingClientRect();
      const over = new Set();
      for (let x = 1; x < 12; x++)
        for (let y = 1; y < 12; y++) {
          const at = document.elementFromPoint(
            box.x + (box.width * x) / 12,
            box.y + (box.height * y) / 12,
          );
          if (at !== canvas && !canvas.contains(at)) over.add(at?.className || at?.tagName);
        }
      return [...over];
    });
    assert.deepEqual(covering, [], `${name}: something covers the board`);
    const label = await page.locator('.meter-chest').getAttribute('aria-label');
    for (const tier of tiers) assert(label.includes(tier), `${name}: the meter names ${tier}`);
    await shot('meter-tier');
    await page.locator('.mine-header summary').click();
    await page.locator('.chest-tiers').scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await shot('paused');
    assert.equal(await page.locator('.chest-tiers tbody tr').count(), 3);
    assert.deepEqual(await cutOff('.chest-tiers *'), [], `${name}: goal text cut off`);
    if (!tiers.length) await readsKindly('.hud-panel');
    await page.locator('.mine-menu-actions .mine-play-button').click();
    await setRun();
    await page.evaluate(() => {
      const game = window.stores().get('game');
      game.board = game.board.map((gem) => (gem?.type === 'relic' ? null : gem));
      game.remainingLayers = 0;
      game.oreOrders = [];
      game.completeLevel();
    });
  }

  const earned = await page.evaluate(() =>
    JSON.parse(JSON.stringify(window.stores().get('game').levelRewards)),
  );
  const coinsAt = () => page.evaluate(() => window.stores().get('campaign').town.coins);
  await page.locator('.chest-trigger').waitFor({ timeout: 30000 });
  if (tiers && !tiers.length)
    assert.deepEqual(
      earned.map(({ source, tier }) => [source, tier]),
      [['completion', undefined]],
    );
  if (reload) {
    const saved = () =>
      page.evaluate(() => {
        const { town, powers, builderHammers, pendingChests } = JSON.parse(
          localStorage.getItem('crystal-cascade-profile-v3'),
        );
        return {
          coins: town.coins,
          items: powers.reduce((sum, { quantity }) => sum + quantity, builderHammers),
          waiting: pendingChests.length,
        };
      });
    const before = await saved();
    assert.equal(before.waiting, 2, `${name}: both chests wait in the save`);
    const states = [];
    for (let n = 0; n < 2; n++) {
      await page.reload({ timeout: 90000 });
      await page.waitForFunction(() => window.stores?.()?.get('campaign'), null, {
        timeout: 90000,
      });
      await page.waitForTimeout(1500);
      states.push(await saved());
    }
    await shot('after-reload');
    // Each Celestial chest of this level holds a 4,000-coin prize or an item, plus its purse.
    const won = states[0].coins - before.coins;
    assert.equal(states[0].waiting, 0, `${name}: the reload settles the chests`);
    assert(won >= 2 * 1600 && won <= 2 * 5600, `${name}: the reload paid ${won} coins`);
    assert.deepEqual(states[1], states[0], `${name}: a second reload pays nothing more`);
    assert.deepEqual(errors, [], `${name}: page errors`);
    return { name, before, states };
  }
  const paid = [];
  for (const [index, chest] of earned.entries()) {
    await page.waitForTimeout(500);
    const purse = chest.tier === 'radiant' ? 0.2 : chest.tier === 'celestial' ? 0.4 : 0;
    const counter = await page.locator('.chest-counter').textContent();
    if (tiers?.length) assert(counter.includes(tiers[index]), `${name}: ${counter}`);
    assert.equal(await page.locator('.chest-perk').count(), purse ? 1 : 0);
    assert.deepEqual(
      await cutOff('.chest-announcement *, .chest-value *'),
      [],
      `${name}: chest text cut off`,
    );
    await shot(`chest-${index + 1}-closed`);
    const before = await coinsAt();
    await page.locator('.chest-trigger').click();
    if (!reducedMotion) {
      await page.locator('.slot-strip.rolling').waitFor();
      // Stop on a power, so a Celestial pair is seen.
      await page.waitForFunction(() => {
        const window_ = document.querySelector('.slot-window').getBoundingClientRect();
        const middle = (window_.top + window_.bottom) / 2;
        const symbol = [...document.querySelectorAll('.slot-symbol')].find((node) => {
          const { top, bottom } = node.getBoundingClientRect();
          return top < middle - 25 && bottom > middle + 25;
        });
        return /\/art\/powers\//.test(symbol?.querySelector('img')?.src ?? '');
      });
      if (index === 0) await shot('reel');
      // A reel that has already stopped by itself would take this tap as "continue".
      await page.evaluate(() => document.querySelector('.slot-machine:not(.landed)')?.click());
    }
    await page.locator('.slot-machine.landed').waitFor();
    await page.waitForTimeout(600);
    await shot(`chest-${index + 1}-opened`);
    assert.deepEqual(await cutOff('.slot-result *'), [], `${name}: prize text cut off`);
    const hidden = await page
      .locator('.chest-announcement > *, .slot-machine > *')
      .evaluateAll((nodes) => {
        const stage = document.querySelector('.chest-stage').getBoundingClientRect();
        return nodes
          .filter((node) => {
            const { top, bottom } = node.getBoundingClientRect();
            return top < stage.top - 1 || bottom > stage.bottom + 1;
          })
          .map((node) => node.className || node.tagName);
      });
    assert.deepEqual(hidden, [], `${name}: the open chest needs scrolling`);
    const prize = await page.evaluate(
      (index) =>
        JSON.parse(JSON.stringify(window.stores().get('game').levelRewards[index].items[0])),
      index,
    );
    const coins = (await coinsAt()) - before;
    const shown = (await page.locator('.slot-result .tier-coins').allTextContents()).join('');
    assert.equal(Number(shown.replace(/\D/g, '')), prize.tierCoins ?? 0, `${name}: ${shown}`);
    assert.equal(!!prize.tierCoins, purse > 0);
    if (prize.kind === 'power') {
      assert.equal(coins, (prize.tierCoins ?? 0) + (prize.overflowCoins ?? 0));
      if (chest.tier !== 'celestial') assert.equal(prize.quantity, 1);
    }
    paid.push({ tier: chest.tier, prize, coins });
    await page.locator('.slot-machine').click();
  }
  await page.locator('#victory-title').waitFor();
  await page.waitForTimeout(1200);
  await shot('results');
  await page.locator('.result-details summary').click();
  await page.locator('.result-goals').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot('results-details');
  if (tiers) {
    const goals = (await page.locator('.result-goals').textContent()).toLowerCase();
    for (const tier of tiers) assert(goals.includes(tier.toLowerCase()), `${name}: ${goals}`);
    if (!tiers.length) await readsKindly('.arcade-results');
  }
  assert.deepEqual(errors, [], `${name}: page errors`);
  return { name, tiers: earned.map(({ tier, source }) => `${source}:${tier}`), paid };
}

(async () => {
  fs.mkdirSync(OUTPUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, args: SOFTWARE_WEBGL });
  let failed = false;
  try {
    for (const entry of CASES)
      try {
        console.log(JSON.stringify(await check(browser, entry)));
      } catch (error) {
        failed = true;
        console.error(`FAIL ${entry.name}: ${error.stack}`);
      }
  } finally {
    await browser.close();
  }
  if (failed) process.exit(1);
})();
