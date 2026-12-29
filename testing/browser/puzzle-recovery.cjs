// Plays level 1 with pointer swipes: the bug-report log replays, a dead board gets its
// free reshuffle, and play continues to a saved victory past move 150 and the speed target.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const {
  chromium,
  SOFTWARE_WEBGL,
  openNextStep,
  pageErrors,
  preparePage,
  testOrigin,
} = require('./helpers.cjs');

const OUTPUT = 'output/playwright/puzzle-recovery';
// Bounds this automation only; the game itself has no move or time limit.
const DIAGNOSTIC_TURNS = 200;

function replay(log, name) {
  const path = `${process.cwd()}/${OUTPUT}/${name}.json`;
  fs.writeFileSync(path, JSON.stringify(log));
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [
      'node_modules/vitest/vitest.mjs',
      'run',
      'testing/run-replay.test.js',
      '-t',
      'bug report',
      '--no-cache',
      // Dependencies are mounted read-only here, so Vite cannot bundle its config into them.
      '--configLoader=runner',
    ],
    { env: { ...process.env, REPLAY_LOG: path, NO_COLOR: '1' }, encoding: 'utf8' },
  );
  const output = stdout + stderr;
  fs.writeFileSync(`${process.cwd()}/${OUTPUT}/${name}.log`, output);
  return { status, output };
}

(async () => {
  fs.mkdirSync(OUTPUT, { recursive: true });
  const browser = await chromium.launch({ args: SOFTWARE_WEBGL });
  try {
    const context = await browser.newContext({
      locale: 'en-US',
      viewport: { width: 1280, height: 900 },
      reducedMotion: 'reduce',
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    context.setDefaultTimeout(60000);
    await context.addInitScript(preparePage);
    const page = await context.newPage();
    const errors = pageErrors(page);
    await page.goto(`${testOrigin()}/play`);
    await (await openNextStep(page, 1)).click();
    const guide = page.locator('dialog[open].obstacle-guide .icon-button');
    const settled = async () => {
      await page.waitForFunction(() => {
        const game = window.stores().get('game');
        return game.levelCleared || (game.renderer && !game.animationInProgress);
      });
      if (await guide.count()) await guide.click();
    };
    const state = () =>
      page.evaluate(() => {
        const game = window.stores().get('game');
        return {
          moves: game.moves,
          runId: game.runId,
          cleared: game.levelCleared,
          powers: window
            .stores()
            .get('campaign')
            .powers.map(({ id, quantity }) => [id, quantity]),
        };
      });
    const swipe = async (from, to) => {
      const box = await page.locator('.board-canvas canvas').boundingBox();
      const cols = await page.evaluate(() => window.stores().get('game').boardCols);
      const rows = await page.evaluate(() => window.stores().get('game').boardRows);
      const [start, end] = [from, to].map((index) => ({
        x: box.x + ((index % cols) + 0.5) * (box.width / cols),
        y: box.y + (Math.floor(index / cols) + 0.5) * (box.height / rows),
      }));
      // A bonus gem that fires where it stands takes a double tap.
      if (from === to) return page.mouse.dblclick(start.x, start.y);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 6 });
      await page.mouse.up();
    };
    const playMove = async () => {
      await settled();
      const before = await state();
      if (before.cleared) return before;
      const move = await page.evaluate(() => {
        const game = window.stores().get('game');
        game.computeHintMove();
        return { ...game.hintMove.swap };
      });
      await swipe(move.aIndex, move.bIndex);
      await page.waitForFunction(
        (moves) => window.stores().get('game').moves === moves + 1,
        before.moves,
        { timeout: 20000 },
      );
      await settled();
      return state();
    };
    await settled();

    console.log('Bug report: copy the running puzzle from Settings and replay it');
    for (let move = 1; move <= 3; move++) assert.equal((await playMove()).moves, move);
    const controls = page.locator('.mine-menu');
    await controls.locator('summary').click();
    await controls.getByRole('button', { name: 'Settings', exact: true }).click();
    const settings = page.locator('dialog[open].settings-drawer');
    await settings.locator('.settings-more > summary').click();
    await settings.getByRole('button', { name: 'Copy this puzzle for a bug report' }).click();
    await settings.getByText('Puzzle copied. Paste it into your bug report.').waitFor();
    const log = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
    await settings.getByRole('button', { name: 'Close settings', exact: true }).click();
    await controls.getByRole('button', { name: 'Resume', exact: true }).click();
    assert.equal(log.level, 1);
    assert.equal(log.actions.filter(({ type }) => type === 'swap').length, 3);
    const replayed = replay(log, 'replayed-log');
    assert.equal(replayed.status, 0, 'The copied log replays to the same board');
    assert.match(replayed.output, /1 passed/);
    // The replay itself must report another game: a refused move or another board.
    const reseeded = replay({ ...log, seed: (log.seed + 1) % 2 ** 32 }, 'other-seed-log');
    assert.equal(reseeded.status, 1, 'A log with another seed must not pass as a replay');
    assert.match(
      reseeded.output,
      /Replay diverged: .+ was refused|expected '[0-9a-f]{8}' to be '[0-9a-f]{8}'/,
    );

    console.log('Dead board: a refused swap triggers the free reshuffle');
    const before = await state();
    await page.evaluate(() => {
      const game = window.stores().get('game');
      const colours = [...new Set(game.currentBoardLayout.gemTypes)].slice(0, 3);
      game.board = game.board.map(
        (gem, index) =>
          gem && {
            ...gem,
            type: colours[((index % game.boardCols) + Math.floor(index / game.boardCols)) % 3],
          },
      );
      game.boardVersion += 1;
      game.refreshBoardVisuals(true);
      if (game._hasPlayableMove()) throw new Error('The prepared board is not dead');
    });
    await swipe(0, 1);
    await page
      .getByRole('status')
      .getByText('No moves left. A free shuffle to keep you going.')
      .waitFor();
    await page.screenshot({ path: `${OUTPUT}/reshuffle.png` });
    await page.waitForFunction(() => {
      const game = window.stores().get('game');
      return !game.animationInProgress && game._hasPlayableMove();
    });
    assert.deepEqual(await state(), before, 'The reshuffle is free and keeps the run');

    console.log('Unlimited moves: continue past move 150 and the speed target to victory');
    await page.evaluate((capped) => {
      const game = window.stores().get('game');
      game.moves = 150;
      game.playClock.elapsed = game.speedTargetMs + 3600000;
      if (!capped) return;
      const resolveSwap = game.resolveSwap.bind(game);
      game.resolveSwap = (...swap) => game.moves < 150 && resolveSwap(...swap);
    }, process.env.PH_PUZZLE_INJECT_MOVE_CAP === '1');
    let current = await state();
    for (let turn = 0; turn < DIAGNOSTIC_TURNS && !current.cleared; turn++)
      current = await playMove();
    assert.ok(current.cleared, 'The puzzle completes normally');
    assert.ok(current.moves > 150, `Completed at move ${current.moves}`);
    const results = page.locator('dialog[open].arcade-victory');
    await results.waitFor();
    if (await results.locator('.arcade-skip').count())
      await results.locator('.arcade-skip').click();
    await results.getByRole('heading', { name: 'YOU DID IT!' }).waitFor();
    await page.screenshot({ path: `${OUTPUT}/victory.png` });
    await results.locator('.result-village, .result-next').last().click();
    await page.locator('.town-tab-build').waitFor();
    const saved = () =>
      page.evaluate(() => {
        const campaign = window.stores().get('campaign');
        return {
          stars: campaign.records[1]?.stars,
          next: campaign.nextLevel,
          coins: campaign.town.coins,
        };
      });
    const earned = await saved();
    assert.ok(earned.stars >= 1 && earned.next === 2 && earned.coins > 0, JSON.stringify(earned));
    await page.reload();
    await openNextStep(page, 2);
    assert.deepEqual(await saved(), earned, 'The victory survives a reload');
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      `${OUTPUT}/result.json`,
      JSON.stringify({ log, moves: current.moves, earned }, null, 2),
    );
    console.log(
      `PASS: run log replayed, dead board reshuffled free, level 1 won at move ${current.moves} an hour past the speed target and saved.`,
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
