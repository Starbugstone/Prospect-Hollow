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
// PH_SHOTS=<folder> also saves the ring, the opening light, the bridge and the crossing.
// PH_LEVEL picks another level, PH_LOCALE=fr-FR the French copy and PH_REDUCED=1 less motion.
const origin = testOrigin();
const shots = process.env.PH_SHOTS;
const level = Number(process.env.PH_LEVEL || 607);
const reduced = process.env.PH_REDUCED === '1';
const SIZES = (process.env.PH_SIZES || '390x844,844x390').split(',');
const store = `window.stores?.()?.get('game')`;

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
      await context.addInitScript(preparePage, { profile: playedProfile(level) });
      const page = await context.newPage();
      const errors = pageErrors(page, { consoleErrors: false });
      const shot = async (name) =>
        shots && page.screenshot({ path: `${shots}/${level}-${size}-${name}.png` });
      await page.goto(`${origin}/play`, { timeout: 180000 });
      await page.waitForFunction(`!!${store}`, null, { timeout: 180000 });
      if (!(await page.evaluate(`${store}.startLevel(${level}, 'normal', { seed: 607 })`)))
        throw new Error(`${level}: the seeded profile cannot open this level`);
      await page.waitForFunction(
        `(() => { const g = ${store}; return g.renderer?.animator && !g.animationInProgress; })()`,
      );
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
      let ends = null;
      for (let move = 0; move < 90 && !ends; move++) {
        const before = await openCount();
        const opening = await page.evaluate(`(() => {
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
      const after = await page.evaluate(({ from: a, to: b }) => {
        const g = window.stores().get('game');
        return { left: g.board[a]?.type, arrived: g.board[b]?.type, moves: g.moves };
      }, ends);
      if (after.left === 'relic') failures.push(`${size}: two taps left the pearl where it was`);
      if (errors.length) failures.push(`${size}: page errors ${errors.join(' | ')}`);
      console.log(`${level} at ${size}: crossed ${ends.from} → ${ends.to}`, after);
      await context.close();
    }
  } finally {
    await browser.close();
  }
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
  console.log('Starbridge: opened, crossed with two taps.');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
