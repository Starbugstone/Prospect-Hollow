const {
  chromium,
  SOFTWARE_WEBGL,
  pageErrors,
  playedProfile,
  preparePage,
  testOrigin,
} = require('./helpers.cjs');

// Starbridge journey: opens a starbridge level at phone sizes, plays hinted moves until its
// bridge opens and its pearl waits on a ring, then sends the pearl across with two real taps.
// The pearl must be delivered once or still be on the far side after gravity settles. The
// journey then finishes the level: every pearl is collected exactly once at an exit, the win is
// stored once, pays exactly the mining payout, and a reload adds exactly what its chests held.
// PH_SHOTS=<folder> also saves the ring, the opening light, the bridge and the crossing.
// PH_LEVEL picks another level, PH_LOCALE=fr-FR the French copy and PH_REDUCED=1 less motion.
const origin = testOrigin();
const shots = process.env.PH_SHOTS;
const level = Number(process.env.PH_LEVEL || 607);
const reduced = process.env.PH_REDUCED === '1';
const SIZES = (process.env.PH_SIZES || '390x844,844x390').split(',');
const store = `window.stores?.()?.get('game')`;
const SAVE_KEY = 'crystal-cascade-profile-v3';

(async () => {
  const browser = await chromium.launch({ headless: true, args: SOFTWARE_WEBGL });
  const failures = [];
  try {
    for (const size of SIZES) {
      const [width, height] = size.split('x').map(Number);
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
        locale: process.env.PH_LOCALE || 'en-US',
        reducedMotion: reduced ? 'reduce' : 'no-preference',
      });
      context.setDefaultTimeout(60000);
      await context.addInitScript(preparePage, {});
      // Seeded once, so the reload at the end reads what the game itself stored.
      await context.addInitScript(
        ([key, profile]) => localStorage.getItem(key) ?? localStorage.setItem(key, profile),
        [SAVE_KEY, JSON.stringify(playedProfile(level))],
      );
      const page = await context.newPage();
      const errors = pageErrors(page, { consoleErrors: false });
      const shot = async (name) =>
        shots && page.screenshot({ path: `${shots}/${level}-${size}-${name}.png` });
      await page.goto(`${origin}/play`, { timeout: 180000 });
      await page.waitForFunction(`!!${store}`, null, { timeout: 180000 });
      const runs = await page.evaluate(`window.stores().get('campaign').town.completedRuns`);
      if (!(await page.evaluate(`${store}.startLevel(${level}, 'normal', { seed: 607 })`)))
        throw new Error(`${level}: the seeded profile cannot open this level`);
      await page.waitForFunction(
        `(() => { const g = ${store}; return g.renderer?.animator && !g.animationInProgress; })()`,
      );
      // The collection steps the board plays, with the cell each pearl was collected on.
      await page.evaluate(() => {
        const { renderer } = window.stores().get('game');
        const { animator } = renderer;
        const play = animator.playSteps;
        window.collected = [];
        animator.playSteps = function (steps, ...rest) {
          for (const step of steps)
            for (const { gem, index } of step.collectedRelics ?? [])
              window.collected.push({ id: gem.id, index, exit: !!animator.tiles[index]?.exit });
          return play.call(this, steps, ...rest);
        };
      });
      const start = await page.evaluate(`({
        coins: window.stores().get('campaign').town.coins,
        pearls: ${store}.board.flatMap((gem) => (gem?.type === 'relic' ? [gem.id] : [])),
      })`);
      await page.waitForTimeout(600);
      await shot('guide');
      for (let i = 0; i < 12 && (await page.evaluate(`${store}.inputPaused`)); i++) {
        await page.keyboard.press('Escape');
        const play = page.locator('button.mine-play-button').first();
        if (await play.isVisible().catch(() => false)) await play.click().catch(() => {});
        await page.waitForTimeout(400);
      }
      await page.waitForFunction(`!${store}.inputPaused && !${store}.animationInProgress`);
      await shot('closed');

      // Slows the page's own animation loop down while pictures are taken of moving light.
      const pace = (scale) =>
        page.evaluate((to) => {
          window.stores().get('game').renderer.animator.scene.tweens.timeScale = to;
        }, scale);
      const settled = () => page.waitForFunction(`!${store}.animationInProgress`);
      const waiting = () =>
        page.evaluate(`(() => {
          const g = ${store};
          const at = g.board.findIndex((gem, i) => gem?.type === 'relic' &&
            Number.isInteger(g.tiles[i].bridgeTo) && !g.tiles[i].bridgeCharge &&
            g.board[g.tiles[i].bridgeTo]?.type !== 'relic');
          return at < 0 ? null : { from: at, to: g.tiles[at].bridgeTo };
        })()`);
      const openCount = () =>
        page.evaluate(
          `${store}.tiles.filter((t) => Number.isInteger(t.bridgeTo) && !t.bridgeCharge).length`,
        );
      // Plays the hinted move, slowly when it may be the one that opens a bridge. Null without
      // a hint; otherwise whether it was slowed.
      const playHint = () =>
        page.evaluate(`(() => {
          const g = ${store};
          g.computeHintMove();
          const { swap, activateInPlace } = g.hintMove ?? {};
          if (!swap) return null;
          const last = g.tiles.some((t) => t.bridgeCharge > 0 && t.bridgeCharge < 3);
          if (last && ${!!shots}) g.renderer.animator.scene.tweens.timeScale = 0.35;
          if (activateInPlace) g.activateBonusGem(swap.aIndex);
          else g.resolveSwap(swap.aIndex, swap.bIndex);
          return last;
        })()`);
      let ends = null;
      for (let move = 0; move < 90 && !ends; move++) {
        const before = await openCount();
        const opening = await playHint();
        if (opening === null) break;
        if (opening && shots)
          for (let beat = 0; beat < 9 && (beat || !(await openCount())); beat++) {
            await page.waitForTimeout(260);
            await shot(`opening-${beat}`);
          }
        await settled();
        await pace(1);
        if (move === 0) await shot('charging');
        if ((await openCount()) > before) await shot('open');
        ends = await waiting();
      }
      if (!ends) {
        failures.push(`${size}: no pearl reached an open ring`);
        continue;
      }
      await shot('waiting');
      const cell = (index) =>
        page.evaluate((at) => {
          const { animator } = window.stores().get('game').renderer;
          const box = animator.scene.game.canvas.getBoundingClientRect();
          const p = animator.position(at);
          const { x, y } = animator.boardContainer;
          const zoom = box.width / animator.scene.scale.width;
          return { x: box.left + (x + p.x) * zoom, y: box.top + (y + p.y) * zoom };
        }, index);
      const from = await cell(ends.from),
        to = await cell(ends.to);
      const cargo = () =>
        page.evaluate(() => {
          const g = window.stores().get('game');
          return {
            moves: g.moves,
            pearls: g.board.flatMap((gem, index) =>
              gem?.type === 'relic' ? [{ id: gem.id, index }] : [],
            ),
          };
        });
      const before = await cargo();
      const pearl = before.pearls.find(({ index }) => index === ends.from).id;
      await page.touchscreen.tap(from.x, from.y);
      await page.waitForTimeout(150);
      await shot('selected');
      if (shots) await pace(0.3);
      await page.touchscreen.tap(to.x, to.y);
      if (shots)
        for (let beat = 0; beat < 5; beat++) {
          await page.waitForTimeout(170);
          await shot(`crossing-${beat}`);
        }
      await settled();
      await pace(1);
      await shot('crossed');
      const after = await cargo();
      const gone = before.pearls.filter(({ id }) => !after.pearls.some((kept) => kept.id === id));
      const landed = after.pearls.find(({ id }) => id === pearl);
      const cols = await page.evaluate(`${store}.boardCols`);
      // Crossing puts the pearl on the far ring; gravity then takes it along that column.
      const collected = await page.evaluate(`window.collected.map(({ id }) => id)`);
      const delivered =
        gone.length === 1 &&
        gone[0].id === pearl &&
        collected.filter((id) => id === pearl).length === 1;
      const across = !gone.length && landed && landed.index % cols === ends.to % cols;
      if (!delivered && !across)
        failures.push(
          `${size}: the pearl left ${ends.from} for ${ends.to} but ` +
            `${gone.length} pearls were delivered and it is at ${landed?.index ?? 'no cell'}`,
        );
      if (after.pearls.length !== before.pearls.length - gone.length)
        failures.push(`${size}: the board gained a pearl`);
      if (after.moves !== before.moves + 1)
        failures.push(`${size}: one crossing counted ${after.moves - before.moves} moves`);
      console.log(
        `${level} at ${size}: crossed ${ends.from} → ${ends.to},`,
        delivered ? 'delivered once' : `now at ${landed?.index}`,
      );

      // Finish, then read the stored save before and after a reload: one win, paid once.
      const cleared = () => page.evaluate(`${store}.levelCleared`);
      for (let move = 0; move < 200 && !(await cleared()); move++) {
        if ((await playHint()) === null) await page.evaluate(`${store}.shuffleBoard()`);
        await settled();
        await pace(1);
      }
      const stored = () =>
        page.evaluate(
          ([key, id]) => {
            const save = JSON.parse(localStorage.getItem(key));
            return {
              record: save.records[id] ?? null,
              next: save.records[id + 1] ?? null,
              runs: save.town.completedRuns,
              issued: save.issuedRun,
              settled: save.settledRun,
              coins: save.town.coins,
              chests: (save.pendingChests ?? []).map((chest) => chest.id),
              payout: window.stores().get('game').coinReward,
              opened: window.stores().get('campaign').recoveredChests,
            };
          },
          [SAVE_KEY, level],
        );
      if (!(await cleared())) failures.push(`${size}: the level never finished`);
      else {
        const won = await stored();
        const taken = await page.evaluate(`window.collected`);
        const ids = taken.map(({ id }) => id).sort();
        if (JSON.stringify(ids) !== JSON.stringify([...start.pearls].sort()))
          failures.push(`${size}: pearls ${start.pearls} were collected as ${ids}`);
        if (!taken.every(({ exit }) => exit))
          failures.push(`${size}: a pearl was collected off an exit ${JSON.stringify(taken)}`);
        if (!(won.payout > 0) || won.coins !== start.coins + won.payout)
          failures.push(`${size}: ${start.coins} + ${won.payout} coins became ${won.coins}`);
        if (!won.chests.length) failures.push(`${size}: the win stored no chest`);
        await page.waitForTimeout(1500);
        await shot('finished');
        if (!won.record?.stars || won.next || won.runs !== runs + 1 || won.settled !== 1)
          failures.push(`${size}: the win was not stored once ${JSON.stringify(won)}`);
        if (new Set(won.chests).size !== won.chests.length)
          failures.push(`${size}: a chest was stored twice ${won.chests}`);
        await page.reload();
        await page.waitForFunction(`!!window.stores?.()?.get('campaign')`);
        await page.waitForTimeout(1500);
        const again = await stored();
        // A reload opens the unclaimed chests: each one once, and nothing else is paid.
        const held = Object.values(again.opened).reduce(
          (sum, { kind, quantity, overflowCoins = 0 }) =>
            sum + overflowCoins + (kind === 'coins' ? quantity : 0),
          0,
        );
        if (
          again.runs !== won.runs ||
          again.settled !== won.settled ||
          again.chests.length ||
          JSON.stringify(Object.keys(again.opened).sort()) !==
            JSON.stringify([...won.chests].sort()) ||
          again.coins !== won.coins + held ||
          JSON.stringify(again.record) !== JSON.stringify(won.record)
        )
          failures.push(
            `${size}: a reload changed the win ${JSON.stringify(won)} → ${JSON.stringify(again)}`,
          );
        const next = await page.evaluate(`window.stores().get('campaign').nextLevel`);
        if (next !== level + 1) failures.push(`${size}: level ${next} is next after ${level}`);
        console.log(`${level} at ${size}: finished once`, again);
      }
      if (errors.length) failures.push(`${size}: page errors ${errors.join(' | ')}`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
  console.log('Starbridge: opened, crossed with two taps, finished and stored once.');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
