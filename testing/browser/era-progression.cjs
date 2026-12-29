// Opens the next era and the railway from the Build tab, plays both cinematics on the
// normal game page, and checks that a reload keeps the result without replaying them.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {
  chromium,
  SOFTWARE_WEBGL,
  closeTownPanel,
  pageErrors,
  preparePage,
  testOrigin,
} = require('./helpers.cjs');

const OUTPUT = 'output/playwright/era-progression';

(async () => {
  fs.mkdirSync(OUTPUT, { recursive: true });
  const browser = await chromium.launch({ args: SOFTWARE_WEBGL });
  try {
    const context = await browser.newContext({
      locale: 'en-US',
      viewport: { width: 960, height: 640 },
    });
    context.setDefaultTimeout(180000);
    await context.addInitScript(preparePage);
    const page = await context.newPage();
    const errors = pageErrors(page);
    page.on('pageerror', (error) => console.error(error.stack));
    const town = () =>
      page.evaluate(() => {
        const { town, builderHammers } = window.stores().get('campaign');
        return JSON.parse(
          JSON.stringify({
            era: town.era,
            transition: town.transition,
            station: town.buildings.railDepot,
            railway: town.presentations?.['railway-opening'],
            hammers: builderHammers,
          }),
        );
      });
    const camera = () =>
      page.evaluate(() => {
        const { scene } = document.querySelector('.town-scene').__vueParentComponent.setupState;
        return {
          position: scene.camera.position.toArray(),
          free: scene.controls.enabled && !scene.eventCamera,
        };
      });
    const sceneReady = () =>
      page.waitForFunction(
        () =>
          document.querySelector('.town-scene')?.__vueParentComponent.setupState.scene?.lifeReady,
      );
    // Reported at the end with page errors, so one run shows every effect of a broken opening.
    const dragCamera = async (moment) => {
      const deadline = Date.now() + 30000;
      while (!(await camera()).free && Date.now() < deadline) await page.waitForTimeout(250);
      const start = await page.locator('.town-scene > canvas').evaluate((canvas) => {
        const box = canvas.getBoundingClientRect();
        for (let y = box.top + box.height * 0.4; y < box.bottom; y += 20)
          for (let x = box.left + box.width / 2; x < box.right - 40; x += 20)
            if (document.elementFromPoint(x, y) === canvas) return { x, y };
      });
      assert.ok(start, 'Part of the map must be free to drag');
      const before = await camera();
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x - 120, start.y, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(1000);
      const { position } = await camera();
      const moved = Math.hypot(...position.map((value, axis) => value - before.position[axis]));
      console.log(
        `Drag ${moment}: camera ${before.free ? 'free' : 'held'}, moved ${moved.toFixed(1)}`,
      );
      if (!before.free) errors.push(`A scene still holds the camera ${moment}`);
      if (moved < 1) errors.push(`Dragging does not turn the camera ${moment}`);
    };
    await page.goto(`${testOrigin()}/play`);
    await page.waitForFunction(() => !!window.stores()?.get('campaign'));
    // A finished Frontier town, imported the way a backup file is.
    await page.evaluate(async () => {
      const { BUILDINGS, BANDIT_EVENT } = await import('/src/data/town.js');
      const { createSaveFile } = await import('/src/services/saveTransfer.js');
      const campaign = window.stores().get('campaign');
      const profile = JSON.parse(JSON.stringify(campaign.profile()));
      const wins = 60;
      profile.records = Object.fromEntries(
        Array.from({ length: wins }, (_, index) => [index + 1, { score: 100, stars: 1 }]),
      );
      profile.builderHammers = 1;
      Object.assign(profile.town, {
        completedRuns: wins,
        tourSeen: true,
        constructionTipSeen: true,
        nextRaidRun: wins + 999,
      });
      for (const { id, introducedEra, upgrades } of BUILDINGS)
        if (introducedEra === 'frontier') profile.town.buildings[id] = upgrades.length;
      profile.town.events[BANDIT_EVENT] = {
        id: 1,
        atRun: wins,
        gangSize: 10,
        sheriffLevel: 5,
        bankLevel: 5,
        outcome: 'protected',
        loss: 0,
        seen: true,
        targets: ['mine'],
      };
      campaign.importSave(createSaveFile(profile));
    });
    await page.reload();
    assert.equal((await town()).era, 'frontier');
    await sceneReady();
    await dragCamera('before the era');

    console.log('Next era: play the whole cinematic');
    await page.locator('.town-tab-build').click();
    await page
      .locator('.town-build-next')
      .getByRole('button', { name: 'Next era', exact: true })
      .click();
    const era = page.getByRole('dialog', { name: 'A new era for Prospect Hollow' });
    await era.getByText('THE TOWN YOU BUILT').waitFor();
    assert.equal((await town()).transition.pending, true);
    await era.getByText('BUILDING THE NEXT CHAPTER').waitFor();
    await page.screenshot({ path: `${OUTPUT}/era-working.png` });
    await era.getByRole('button', { name: 'Explore the new era' }).click();
    await era.waitFor({ state: 'detached' });
    const opened = await town();
    assert.equal(opened.era, 'river-rail');
    assert.equal(opened.transition.pending, false);
    await page.screenshot({ path: `${OUTPUT}/river-rail.png` });
    await closeTownPanel(page);
    await dragCamera('after the era opens');

    console.log('Railway: build the station with a hammer and watch it open');
    await page.locator('.town-tab-build').click();
    await page
      .getByRole('button', { name: /^Railway station/ })
      .first()
      .click();
    const railway = page.getByRole('dialog', { name: 'The railway comes to Prospect Hollow' });
    await railway.waitFor();
    assert.equal((await town()).railway, 'pending');
    await railway.getByText('The first train is on its way.').waitFor();
    await page.screenshot({ path: `${OUTPUT}/railway.png` });
    await railway.getByRole('button', { name: 'Continue →' }).click();
    await railway.waitFor({ state: 'detached' });
    const built = await town();
    assert.equal(built.station, 1);
    assert.equal(built.railway, 'seen');
    assert.equal(built.hammers, opened.hammers - 1);
    await closeTownPanel(page);
    await dragCamera('after the railway opens');
    await page.screenshot({ path: `${OUTPUT}/after-railway.png` });

    await page.reload();
    await page.locator('.town-tab-build').click();
    await page.locator('.town-build-next').waitFor();
    await closeTownPanel(page);
    assert.deepEqual(await town(), built, 'The era and the railway survive a reload');
    assert.equal(await page.locator('dialog[open].town-cinematic').count(), 0);
    await sceneReady();
    await dragCamera('after a reload');
    assert.deepEqual(errors, []);
    fs.writeFileSync(`${OUTPUT}/result.json`, JSON.stringify({ opened, built }, null, 2));
    console.log('PASS: era advance and railway opening played, acknowledged and saved.');
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
