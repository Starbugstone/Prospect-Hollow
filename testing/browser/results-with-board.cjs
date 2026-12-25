// The chest opening and results download with the board (src/game/phaser/loadBoard.js). This
// check wins a puzzle on a slow connection and after the connection is lost, opens the
// chests and reads the results, in English and French, with and without reduced motion. It
// fails when anything the screen needs is requested after the win, when a frame after the win
// shows a loading state or an unstyled screen, or when a chest sound is missing. It also
// blocks the results download: the mine must offer "Reload the game" before play.
// Run it on a production build: serve `dist` with `vite preview` in place of the dev server in
// docs/deep-mine-levels.md#board-motion-check. ONLY=lost-phone-fr runs one case. Captures and
// each case's computed styles, for comparing two builds, go to CAPTURES.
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

const OUTPUT = process.env.CAPTURES || 'output/playwright/results-with-board';
const LEVEL = 37;
const desktop = { width: 1280, height: 800 };
const phone = { width: 412, height: 732 };
const french = { locale: 'fr-FR' };
const still = { reducedMotion: 'reduce' };
const CASES = [
  { name: 'slow-desktop', viewport: desktop, connection: 'slow' },
  { name: 'slow-phone-fr-reduced', viewport: phone, connection: 'slow', ...french, ...still },
  { name: 'lost-phone-fr', viewport: phone, connection: 'lost', ...french },
  { name: 'lost-desktop-reduced', viewport: desktop, connection: 'lost', ...still },
  { name: 'blocked-script', viewport: phone, block: /\/assets\/VictoryModal-[^/]+\.js$/ },
  {
    name: 'blocked-style-fr',
    viewport: phone,
    block: /\/assets\/VictoryModal-[^/]+\.css$/,
    ...french,
  },
].filter(({ name }) => !process.env.ONLY || process.env.ONLY.split(',').includes(name));

const boardReady = (page) =>
  page.waitForFunction(
    (id) => {
      const game = window.stores?.()?.get('game');
      return game?.currentLevelId === id && game.renderer?.animator && !game.animationInProgress;
    },
    LEVEL,
    { timeout: 60000 },
  );

async function enterMine(page) {
  await page.locator('.town-tab-mine').click({ timeout: 90000 });
}

async function blocked(page, { name, block, locale }) {
  let refused = 0;
  await page.route(block, (route) => {
    refused++;
    return route.abort();
  });
  await page.goto(`${testOrigin()}/play`, { timeout: 90000 });
  await enterMine(page);
  const status = page.locator('.board-frame .game-view-status[role=alert]');
  await status.waitFor({ timeout: 30000 });
  assert(refused > 0, `${name}: nothing was blocked`);
  const game = await page.evaluate(() => {
    const { renderer, moves, levelCleared } = window.stores().get('game');
    return { board: !!renderer, moves, levelCleared };
  });
  assert.deepEqual(game, { board: false, moves: 0, levelCleared: false }, `${name}: play began`);
  await page.screenshot({ path: `${OUTPUT}/${name}.png` });
  await page.unroute(block);
  await status
    .getByRole('button', { name: locale ? 'Recharger le jeu' : 'Reload the game' })
    .click();
  await page.waitForFunction(() => !document.querySelector('.game-view-status'));
  await enterMine(page);
  await boardReady(page);
  return { name, refused };
}

// Every computed style in the dialog, so two builds can be compared element by element.
const computedStyles = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('dialog[open], dialog[open] *')].map((node) => {
      const style = getComputedStyle(node);
      return [
        `${node.tagName}.${node.getAttribute('class') ?? ''}`,
        Object.fromEntries([...style].map((key) => [key, style.getPropertyValue(key)])),
      ];
    }),
  );

async function won(page, { name, connection, reducedMotion }) {
  const context = page.context();
  const network = await context.newCDPSession(page);
  await network.send('Network.enable');
  if (connection === 'slow')
    await network.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 400,
      downloadThroughput: 200_000,
      uploadThroughput: 50_000,
    });
  await page.goto(`${testOrigin()}/play`, { timeout: 90000 });
  await enterMine(page);
  await boardReady(page);
  for (let i = 0; i < 20; i++) {
    if (!(await page.evaluate(() => window.stores().get('game').inputPaused))) break;
    const close = page
      .locator('dialog[open].obstacle-guide button.mine-play-button, .guidance-tip:visible button')
      .first();
    if (await close.isVisible().catch(() => false)) await close.click();
    await page.waitForTimeout(150);
  }
  if (connection === 'lost') await context.setOffline(true);
  const late = [];
  page.on('request', (request) => {
    if (['script', 'stylesheet', 'font'].includes(request.resourceType())) late.push(request.url());
  });

  // The store settles the run as it does after the last move of a puzzle.
  const frames = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const game = window.stores().get('game');
        window.cues = [];
        const play = game.audioManager.playArcadeCue;
        game.audioManager.playArcadeCue = function (cue, ...rest) {
          window.cues.push(cue);
          return play.call(this, cue, ...rest);
        };
        // The same prizes in every run, so two builds show the same screens.
        Math.random = () => 0.4;
        game.score = game.objectives.find(({ type }) => type === 'score').target;
        game.playClock.elapsed = game.speedTargetMs * 0.8;
        game.syncRunClock(false);
        game.board = game.board.map((gem) => (gem?.type === 'relic' ? null : gem));
        Object.assign(game, { remainingLayers: 0, oreOrders: [] });
        const frames = [];
        const start = performance.now();
        game.completeLevel();
        const look = () => {
          const chest = document.querySelector('dialog[open] .arcade-chest');
          frames.push({
            ms: Math.round(performance.now() - start),
            status: !!document.querySelector('.game-view-status'),
            chest: !!chest?.querySelector('.chest-trigger'),
            styled: !!chest && getComputedStyle(chest).backgroundColor === 'rgb(22, 10, 43)',
          });
          if (frames.length < 40) requestAnimationFrame(look);
          else resolve(frames);
        };
        requestAnimationFrame(look);
      }),
  );
  // The very first frame after the win already shows the finished chest screen.
  assert(
    frames.every(({ status, chest, styled }) => !status && chest && styled),
    `${name}: ${JSON.stringify(frames.filter((frame) => !frame.chest || !frame.styled || frame.status))}`,
  );
  const styles = { closed: await computedStyles(page) };
  await page.screenshot({ path: `${OUTPUT}/${name}-1-closed.png` });

  const chests = await page.evaluate(() => window.stores().get('game').levelRewards.length);
  assert(chests > 0, `${name}: no chest was won`);
  for (let index = 0; index < chests; index++) {
    await page.locator('.chest-trigger').click();
    if (!reducedMotion) await page.locator('.slot-strip.rolling').waitFor();
    else assert.equal(await page.locator('.slot-strip.rolling').count(), 0);
    await page.locator('.slot-machine.landed').waitFor();
    if (!index) {
      await page.waitForTimeout(700);
      styles.opened = await computedStyles(page);
      await page.screenshot({ path: `${OUTPUT}/${name}-2-opened.png` });
    }
    await page.locator('.slot-machine').click();
  }
  await page.locator('#victory-title').waitFor();
  await page.waitForTimeout(700);
  styles.results = await computedStyles(page);
  await page.screenshot({ path: `${OUTPUT}/${name}-3-results.png` });
  const cues = await page.evaluate(() => window.cues);
  const expected = reducedMotion
    ? ['chest-charge', 'jackpot']
    : ['chest-charge', 'chest-open', 'reel-tick', 'jackpot'];
  assert.deepEqual(
    cues.filter((cue, index) => cue !== cues[index - 1]),
    Array.from({ length: chests }, () => expected).flat(),
    `${name}: chest sounds`,
  );
  assert.deepEqual(late, [], `${name}: requested after the win`);
  fs.writeFileSync(`${OUTPUT}/${name}-styles.json`, JSON.stringify(styles));
  return { name, chests, firstFrameMs: frames[0].ms, cues: cues.length };
}

async function check(browser, entry) {
  const { viewport, locale = 'en-US', reducedMotion = 'no-preference' } = entry;
  const context = await browser.newContext({ viewport, locale, reducedMotion });
  try {
    context.setDefaultTimeout(30000);
    const profile = playedProfile(LEVEL);
    profile.town = { tourSeen: true, constructionTipSeen: true, coins: 100 };
    await context.addInitScript(preparePage, { profile });
    const page = await context.newPage();
    // The API is absent on a bare server, so only page errors count.
    const errors = pageErrors(page, { consoleErrors: false });
    const result = await (entry.block ? blocked : won)(page, entry);
    if (!entry.block) assert.deepEqual(errors, [], `${entry.name}: page errors`);
    return result;
  } finally {
    await context.close();
  }
}

(async () => {
  fs.mkdirSync(OUTPUT, { recursive: true });
  const browser = await chromium.launch({ args: SOFTWARE_WEBGL });
  let failed = 0;
  for (const entry of CASES)
    try {
      console.log('PASS', JSON.stringify(await check(browser, entry)));
    } catch (error) {
      failed++;
      console.log('FAIL', entry.name, error.message);
    }
  await browser.close();
  if (failed || !CASES.length) process.exitCode = 1;
})();
