// The chest opening and results download with the board (src/game/phaser/loadBoard.js). This
// check wins a puzzle on a slow connection and after the connection is lost, opens the
// chests and reads the results, in English and French, with and without reduced motion. It
// fails when a script, style, font or picture is requested after the win, when a prize has no
// picture, when a frame after the win shows a loading state or an unstyled screen, or when the
// game does not ask for a chest sound (nothing here listens to one). It follows the focus and the chapter gift's styles, and returns to
// the village, where an honour earned in the puzzle must be announced.
// It also blocks the results download while the village loads the board early. Once the
// connection is back, the mine must open after a failed script, or offer the reload in a
// browser that does not ask for a failed script twice; it must offer "Reload the game"
// after a failed stylesheet; without a connection it offers the reload too. Last, a puzzle
// that arrives from another window already won must show one notice until its results load, and
// offer the reload when they cannot.
// On a phone held sideways, the chests and the results must stay clear of the notch, and each
// chest shows its heading and its prize without scrolling.
// A connection lost before the pictures arrive is not covered.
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
const sideways = { width: 568, height: 320 };
const NOTCH = { top: 0, right: 47, bottom: 21, left: 47 };
const french = { locale: 'fr-FR' };
const still = { reducedMotion: 'reduce' };
const SCRIPT = /\/assets\/VictoryModal-[^/]+\.js$/;
const STYLE = /\/assets\/VictoryModal-[^/]+\.css$/;
const CASES = [
  { name: 'slow-desktop', viewport: desktop, connection: 'slow' },
  { name: 'slow-phone-fr-reduced', viewport: phone, connection: 'slow', ...french, ...still },
  { name: 'lost-phone-fr', viewport: phone, connection: 'lost', ...french },
  { name: 'lost-desktop-reduced', viewport: desktop, connection: 'lost', ...still },
  { name: 'notch-reduced', viewport: sideways, insets: NOTCH, ...still },
  { name: 'notch-fr-reduced', viewport: sideways, insets: NOTCH, ...french, ...still },
  {
    name: 'notch-812-fr',
    viewport: { width: 812, height: 375 },
    insets: NOTCH,
    ...french,
    ...still,
  },
  { name: 'notch-wide-fr', viewport: { width: 844, height: 390 }, insets: NOTCH, ...french },
  { name: 'dropout-script', viewport: phone, block: SCRIPT, back: true, opens: true },
  { name: 'blocked-script', viewport: phone, block: SCRIPT },
  { name: 'dropout-style-fr', viewport: phone, block: STYLE, back: true, ...french },
  { name: 'arrives-won-fr', viewport: phone, arrives: true, ...french },
  { name: 'arrives-won-blocked-fr', viewport: phone, arrives: true, block: SCRIPT, ...french },
].filter(({ name }) => !process.env.ONLY || process.env.ONLY.split(',').includes(name));

// The village behind the mine keeps a hidden notice of its own while its map is not drawn yet.
const NOTICE = '.game-view-status:visible';
const boardReady = (page, level = LEVEL) =>
  page.waitForFunction(
    (id) => {
      const game = window.stores?.()?.get('game');
      return game?.currentLevelId === id && game.renderer?.animator && !game.animationInProgress;
    },
    level,
    { timeout: 60000 },
  );

async function enterMine(page) {
  await page.locator('.town-tab-mine').click({ timeout: 90000 });
}

// Until the player can act: a guide or a tip pauses the puzzle.
async function closeGuides(page) {
  for (let i = 0; i < 20; i++) {
    if (!(await page.evaluate(() => window.stores().get('game').inputPaused))) break;
    const close = page
      .locator('dialog[open].obstacle-guide button.mine-play-button, .guidance-tip:visible button')
      .first();
    if (await close.isVisible().catch(() => false)) await close.click();
    await page.waitForTimeout(150);
  }
}

async function blocked(page, { name, block, locale, back, opens }) {
  let refused = 0;
  await page.route(block, (route) => {
    refused++;
    return route.abort();
  });
  await page.goto(`${testOrigin()}/play`, { timeout: 90000 });
  // The village loads the board early; for a dropout the connection then comes back.
  await page.locator('.town-tab-mine').waitFor({ timeout: 90000 });
  for (let i = 0; i < 300 && !refused; i++) await page.waitForTimeout(200);
  assert(refused > 0, `${name}: nothing was blocked`);
  await page.waitForTimeout(500);
  if (back) await page.unroute(block);
  await enterMine(page);
  const status = page.locator('.board-frame .game-view-status[role=alert]');
  if (opens) {
    // Chromium before 155 remembers the failed address and refuses the second try at once.
    const reloads = status.waitFor({ timeout: 60000 }).then(() => true);
    reloads.catch(() => {});
    if (!(await Promise.race([boardReady(page).then(() => false), reloads]))) {
      assert.equal(await page.locator(NOTICE).count(), 0);
      return { name, refused, second: 'opened' };
    }
  }
  await status.waitFor({ timeout: 30000 });
  const puzzle = await page.evaluate(() => {
    const { renderer, moves, levelCleared, runId } = window.stores().get('game');
    return { runId, begun: { board: !!renderer, moves, levelCleared } };
  });
  assert.deepEqual(
    puzzle.begun,
    { board: false, moves: 0, levelCleared: false },
    `${name}: play began`,
  );
  await page.screenshot({ path: `${OUTPUT}/${name}.png` });
  if (!back) await page.unroute(block);
  await status
    .getByRole('button', { name: locale ? 'Recharger le jeu' : 'Reload the game' })
    .click();
  await page.locator(NOTICE).first().waitFor({ state: 'hidden' });
  // The reload keeps the unfinished puzzle (puzzleKeeper.js), so the mine opens by itself.
  await boardReady(page);
  assert.equal(await page.evaluate(() => window.stores().get('game').runId), puzzle.runId, name);
  return { name, refused, second: 'offered the reload' };
}

// Every computed style in the dialog, so two builds can be compared element by element.
const computedStyles = (page, root = 'dialog[open]') =>
  page.evaluate(
    (root) =>
      [...document.querySelectorAll(`${root}, ${root} *`)].map((node) => {
        const style = getComputedStyle(node);
        return [
          `${node.tagName}.${node.getAttribute('class') ?? ''}`,
          Object.fromEntries([...style].map((key) => [key, style.getPropertyValue(key)])),
        ];
      }),
    root,
  );
// The chapter gift's stamps are small bars in a row; unstyled they collapse into text.
async function journeyStyled(page, name, place) {
  const trail = page.locator(`${place} .journey-trail`);
  await trail.waitFor();
  const found = await trail.evaluate((node) => ({
    row: getComputedStyle(node).display,
    stamp: getComputedStyle(node.querySelector('.journey-stamps i')).borderRadius,
  }));
  assert.deepEqual(found, { row: 'flex', stamp: '5px' }, `${name}: chapter gift in ${place}`);
}

// Everything the player reads or taps in `root` lies between the insets, scrolled to or, in
// the chest opening's `stage`, already in view.
async function clearOfNotch(page, name, insets, root, stage = null) {
  const { count, hidden } = await page.evaluate(
    ({ insets, root, stage }) => {
      const view = stage && document.querySelector(stage).getBoundingClientRect();
      const parts = [...document.querySelectorAll(`${root} *`)].filter(
        (node) =>
          node.checkVisibility() &&
          (node.matches('button, summary, img') ||
            [...node.childNodes].some((child) => child.nodeType === 3 && child.data.trim())),
      );
      const hidden = parts.flatMap((node) => {
        if (!view) node.scrollIntoView({ block: 'end' });
        const { left, right, top, bottom } = node.getBoundingClientRect();
        const inView = !view || (top >= view.top - 1 && bottom <= view.bottom + 1);
        return inView && left >= insets.left && right <= innerWidth - insets.right
          ? []
          : [`${node.tagName}.${node.className}: ${left}–${right}, ${top}–${bottom}`];
      });
      return { count: parts.length, hidden };
    },
    { insets, root, stage },
  );
  assert(count > 0, `${name}: nothing in ${root}`);
  assert.deepEqual(hidden, [], `${name}: hidden in ${root}`);
}

async function won(page, { name, connection, reducedMotion, insets }) {
  const context = page.context();
  const network = await context.newCDPSession(page);
  await network.send('Network.enable');
  if (insets) await network.send('Emulation.setSafeAreaInsetsOverride', { insets });
  const waiting = new Set();
  page.on('request', (request) => waiting.add(request));
  for (const end of ['requestfinished', 'requestfailed'])
    page.on(end, (request) => waiting.delete(request));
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
  await closeGuides(page);
  // The prize pictures download beside the board, which does not wait for them.
  for (let quiet = 0, i = 0; quiet < 10 && i < 300; i++) {
    await page.waitForTimeout(100);
    quiet = waiting.size ? 0 : quiet + 1;
  }
  if (connection === 'lost') await context.setOffline(true);
  const late = [];
  page.on('request', (request) => {
    if (['script', 'stylesheet', 'font', 'image'].includes(request.resourceType()))
      late.push(request.url());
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
        // Enough for the first ruby honour, which the village announces afterwards.
        game.honourTally.gems = { ...game.honourTally.gems, ruby: 500 };
        const frames = [];
        const start = performance.now();
        game.completeLevel();
        const look = () => {
          const chest = document.querySelector('dialog[open] .arcade-chest');
          frames.push({
            ms: Math.round(performance.now() - start),
            status: [...document.querySelectorAll('.game-view-status')].some((node) =>
              node.checkVisibility(),
            ),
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

  const focused = (selector) =>
    page.waitForFunction((selector) => document.activeElement?.matches(selector), selector, {
      timeout: 5000,
    });
  await focused('.chest-trigger');
  const chestInView = async (...parts) => {
    if (!insets) return;
    await clearOfNotch(page, name, insets, '.chest-topbar');
    await clearOfNotch(page, name, insets, '.chest-controls');
    for (const part of parts) await clearOfNotch(page, name, insets, part, '.chest-stage');
  };
  const chests = await page.evaluate(() => window.stores().get('game').levelRewards.length);
  assert(chests > 0, `${name}: no chest was won`);
  for (let index = 0; index < chests; index++) {
    await page.locator('.chest-trigger').waitFor();
    if (insets && index) await page.screenshot({ path: `${OUTPUT}/${name}-1-closed-next.png` });
    // The kinds of chest have captions of different lengths.
    const caption = (await page.locator('.chest-value').isVisible()) ? ['.chest-value'] : [];
    if (insets) assert.equal(caption.length > 0, page.viewportSize().width >= 800, name);
    await chestInView('.chest-announcement', '.chest-trigger', ...caption);
    await page.locator('.chest-trigger').click();
    if (!reducedMotion) await page.locator('.slot-strip.rolling').waitFor();
    else assert.equal(await page.locator('.slot-strip.rolling').count(), 0);
    await page.locator('.slot-machine.landed').waitFor();
    const pictures = await page
      .locator('.reward-art img')
      .evaluateAll((images) => images.map(({ src, naturalWidth }) => ({ src, naturalWidth })));
    assert(
      pictures.length > 0 && pictures.every(({ naturalWidth }) => naturalWidth),
      `${name}: prizes without a picture: ${JSON.stringify(pictures)}`,
    );
    if (!index) {
      await page.waitForTimeout(700);
      styles.opened = await computedStyles(page);
      await page.screenshot({ path: `${OUTPUT}/${name}-2-opened.png` });
      await chestInView('.chest-announcement', '.slot-result');
    }
    await focused('.slot-machine');
    await page.locator('.slot-machine').click();
  }
  await focused('#victory-title');
  await page.waitForTimeout(700);
  styles.results = await computedStyles(page);
  await page.screenshot({ path: `${OUTPUT}/${name}-3-results.png` });
  // A phone held sideways has no room for the chapter gift.
  if (!insets) await journeyStyled(page, name, 'dialog[open]');
  else {
    await clearOfNotch(page, name, insets, '.arcade-results');
    const foot = await page.locator('.arcade-results').evaluate((node) => {
      node.parentElement.scrollTop = node.parentElement.scrollHeight;
      return innerHeight - node.lastElementChild.getBoundingClientRect().bottom;
    });
    assert(foot >= insets.bottom, `${name}: ${foot} px under the results`);
    await page.screenshot({ path: `${OUTPUT}/${name}-3-results-end.png` });
  }
  const cues = await page.evaluate(() => [...window.cues]);
  const lateAfterWin = [...late];

  // Back in the village, over the restored connection.
  await context.setOffline(false);
  await page.locator('.result-destinations button').last().click();
  await page.locator('.honour-toast').first().waitFor({ timeout: 60000 });
  const announced = await page.evaluate(() =>
    Object.entries(window.stores().get('campaign').honours.earned)
      .filter(([, entry]) => entry.announced)
      .map(([id]) => id),
  );
  assert(announced.includes('gem-ruby-bronze'), `${name}: announced ${announced}`);
  await page.screenshot({ path: `${OUTPUT}/${name}-4-village.png` });
  await page.locator('.town-tab-build').click();
  if (!insets) await journeyStyled(page, name, '.town-build-next');
  styles.village = await computedStyles(page, '.town-build-next .journey-trail');
  fs.writeFileSync(`${OUTPUT}/${name}-styles.json`, JSON.stringify(styles));
  const expected = reducedMotion
    ? ['chest-charge', 'jackpot']
    : ['chest-charge', 'chest-open', 'reel-tick', 'jackpot'];
  assert.deepEqual(
    cues.filter((cue, index) => cue !== cues[index - 1]),
    Array.from({ length: chests }, () => expected).flat(),
    `${name}: chest sounds requested`,
  );
  assert.deepEqual(lateAfterWin, [], `${name}: requested after the win`);
  return { name, chests, firstFrameMs: frames[0].ms, cues: cues.length };
}

// What the puzzle paid: the supplies and coins the player owns, and the claim of each chest.
const rewards = (page) =>
  page.evaluate((id) => {
    const campaign = window.stores().get('campaign');
    return {
      won: !!campaign.records[id],
      run: campaign.settledRun,
      unopened: campaign.pendingChests.length,
      coins: campaign.town.coins,
      hammers: campaign.builderHammers,
      powers: campaign.powers.map(({ id, quantity }) => `${id} ${quantity}`),
      claims: campaign.integrity.actions
        .filter(({ kind }) => kind === 'chest-claim')
        .map(({ data }) => data.chestId)
        .sort(),
    };
  }, LEVEL);

// The notice becomes an alert over the mine with the focus on its button. The reload leads to
// the village, where the win and its chests are kept, and the mine opens again.
async function resultsBlocked(page, name) {
  const alert = page.locator('dialog.game-view-status[role=alertdialog]:modal');
  await alert.waitFor({ timeout: 90000 });
  const reload = alert.getByRole('button', { name: 'Recharger le jeu' });
  for (const key of [null, 'Escape', 'Escape', 'Tab', 'Shift+Tab']) {
    if (key) await page.keyboard.press(key);
    await page.waitForTimeout(100);
    const place = await page.evaluate(() => ({
      notices: [...document.querySelectorAll('.game-view-status')].filter((node) =>
        node.checkVisibility(),
      ).length,
      modal: !!document.querySelector('.game-view-status:modal'),
      mine: !!document.activeElement.closest('.app-shell > :not(.game-view-status)'),
    }));
    assert.deepEqual(place, { notices: 1, modal: true, mine: false }, `${name}: after ${key}`);
    if (!key?.includes('Tab'))
      assert(await reload.evaluate((node) => node === document.activeElement), `${name}: ${key}`);
  }
  await page.screenshot({ path: `${OUTPUT}/${name}.png` });
  // Opening the town claimed both chests of the win, each once.
  const paid = await rewards(page);
  assert(paid.won && !paid.unopened, `${name}: ${JSON.stringify(paid)}`);
  assert.deepEqual(paid.claims, [`${paid.run}-score`, `${paid.run}-speed`]);
  await page.unroute(SCRIPT);
  await reload.click();
  await page.locator('.town-tab-mine').waitFor({ timeout: 90000 });
  assert.deepEqual(await rewards(page), paid, `${name}: after the reload`);
  await page.reload({ timeout: 90000 });
  await page.locator('.town-tab-mine').waitFor({ timeout: 90000 });
  assert.deepEqual(await rewards(page), paid, `${name}: after another reload`);
  await enterMine(page);
  await boardReady(page, LEVEL + 1);
  return { name };
}

// A puzzle won in another window: this one restores it while its results still download.
async function arrivesWon(page, { name, block }) {
  await page.goto(`${testOrigin()}/play`, { timeout: 90000 });
  await enterMine(page);
  await boardReady(page);
  const snapshot = await page.evaluate(() => {
    const game = window.stores().get('game');
    game.board = game.board.map((gem) => (gem?.type === 'relic' ? null : gem));
    Object.assign(game, { remainingLayers: 0, oreOrders: [] });
    // Both chests: enough points, in time.
    game.score = game.objectives.find(({ type }) => type === 'score').target;
    game.playClock.elapsed = game.speedTargetMs * 0.8;
    game.playClock.started = true;
    game.syncRunClock(false);
    game.completeLevel();
    return game.captureHandoff();
  });
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(SCRIPT, (route) => (block ? route.abort() : held.then(() => route.continue())));
  // The other window left the puzzle in the save: the game restores it, then mounts the mine.
  await page.evaluate((snapshot) => {
    sessionStorage.setItem('handoff', JSON.stringify(snapshot));
  }, snapshot);
  await page.context().addInitScript(() => {
    const puzzle = sessionStorage.getItem('handoff');
    if (!puzzle) return;
    sessionStorage.removeItem('handoff');
    const key = 'crystal-cascade-profile-v3';
    const save = JSON.parse(localStorage.getItem(key));
    save._cloud.active.handoff = JSON.parse(puzzle);
    localStorage.setItem(key, JSON.stringify(save));
    window.noticeFrames = [];
    // Looks once each frame of the mine has been drawn.
    const look = (playing) => {
      if (playing)
        window.noticeFrames.push(
          [...document.querySelectorAll('.game-view-status')]
            .filter((node) => node.checkVisibility())
            .map((node) => {
              const { width, height } = node.getBoundingClientRect();
              return {
                covers: width === innerWidth && height === innerHeight && node.matches(':modal'),
                focused: node.contains(document.activeElement),
              };
            }),
        );
      if (window.noticeFrames.length < 40) afterFrame();
    };
    const afterFrame = () =>
      requestAnimationFrame(() =>
        setTimeout(look, 0, !!document.querySelector('.app-shell.is-playing')),
      );
    afterFrame();
  });
  await page.reload({ timeout: 90000 });
  if (block) return resultsBlocked(page, name);
  await page.waitForFunction(() => window.noticeFrames?.length >= 40, null, { timeout: 90000 });
  const frames = await page.evaluate(() => window.noticeFrames);
  assert(
    frames.every((notices) => notices.length === 1 && notices[0].covers && notices[0].focused),
    `${name}: ${JSON.stringify(frames)}`,
  );
  // Neither Tab nor Escape reaches the mine under the notice. With nothing to tab to, the
  // browser may leave the page itself focused.
  for (const key of ['Tab', 'Tab', 'Escape', 'Escape', 'Tab']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(50);
    const place = await page.evaluate(() => ({
      mine: !!document.activeElement.closest('.app-shell > :not(.game-view-status)'),
      modal: !!document.querySelector('.game-view-status:modal'),
    }));
    assert.deepEqual(place, { mine: false, modal: true }, `${name}: after ${key}`);
  }
  await page.screenshot({ path: `${OUTPUT}/${name}.png` });
  release();
  // Opening the town claimed the chests, so the results say what they gave.
  await page.locator('dialog[open] #victory-title').waitFor();
  assert.equal(await page.locator('.chest-trigger').count(), 0);
  assert.equal(await page.locator(NOTICE).count(), 0);
  await page.screenshot({ path: `${OUTPUT}/${name}-results.png` });
  // The next puzzle gets a board that can be played.
  await page.locator('.result-destinations button').first().click();
  await page.waitForFunction(
    (id) => {
      const game = window.stores().get('game');
      return game.currentLevelId === id && !game.levelCleared && game.renderer?.animator;
    },
    LEVEL + 1,
    { timeout: 60000 },
  );
  await closeGuides(page);
  await page.waitForFunction(() => {
    const game = window.stores().get('game');
    return !game.inputPaused && !game.animationInProgress;
  });
  const [from, to] = await page.evaluate(() => {
    const game = window.stores().get('game');
    game.computeHintMove();
    const { animator } = game.renderer;
    const box = document.querySelector('.board-frame canvas').getBoundingClientRect();
    const { width, height } = animator.scene.scale;
    return [game.hintMove.swap.aIndex, game.hintMove.swap.bIndex].map((index) => {
      const { x, y } = animator.position(index);
      return [box.x + (x * box.width) / width, box.y + (y * box.height) / height];
    });
  });
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 4 });
  await page.mouse.up();
  await page.waitForFunction(() => window.stores().get('game').moves === 1);
  return { name };
}

async function check(browser, entry) {
  const { viewport, locale = 'en-US', reducedMotion = 'no-preference' } = entry;
  const context = await browser.newContext({ viewport, locale, reducedMotion });
  try {
    context.setDefaultTimeout(30000);
    const profile = playedProfile(LEVEL);
    // The guide to a new obstacle would open over the mine and its notice.
    profile.seenObstacles = ['ice', 'double-ice', 'stone', 'reinforced', 'frozen', 'relic'];
    profile.town = { tourSeen: true, constructionTipSeen: true, coins: 100 };
    await context.addInitScript(preparePage, {});
    // Written once, so a reload finds the game's own save.
    await context.addInitScript((save) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('crystal-cascade-profile-v3', JSON.stringify(save));
    }, profile);
    const page = await context.newPage();
    // The API is absent on a bare server, so only page errors count.
    const errors = pageErrors(page, { consoleErrors: false });
    const result = await (entry.arrives ? arrivesWon : entry.block ? blocked : won)(page, entry);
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
