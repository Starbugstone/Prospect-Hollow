const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const {
  chromium,
  SOFTWARE_WEBGL,
  playedProfile,
  preparePage,
  pageErrors,
} = require('./helpers.cjs');

// The ad break journeys of docs/ad-breaks.md, on the packaged app with its real security
// headers. PH_BREAKS_PORT is a local port serving that package. The two public addresses
// are mapped to it through a local https front, since the game needs a secure page, and
// every other name fails to resolve, so no journey can leave the machine. PH_BREAKS_MAIL
// is the local Mailpit address for the signed-in journey. Journeys run three at a time,
// each in its own browser profile.
const PORT = process.env.PH_BREAKS_PORT || '8193';
const MAIL = process.env.PH_BREAKS_MAIL;
const PUBLIC = 'https://prospecthollow.starbugstone.com';
const PREPROD = 'https://preprod.prospecthollow.starbugstone.com';
// The address the public journey asks for, to see the page policy refuse it.
const REFUSED = 'https://ads.example.invalid';
const OUTPUT = 'output/playwright/puzzle-breaks';
const PHONE = { width: 360, height: 740 };

const FR = {
  allow: 'Autoriser',
  refuse: 'Ne pas autoriser',
  notice: /Pause publicitaire dans \d s/,
  skip: 'Passer',
  close: 'Fermer',
  accept: 'Accepter',
};
const EN = {
  allow: 'Allow ads',
  refuse: 'Keep ads off',
  notice: /Ad break in \d s/,
  skip: 'Skip',
  close: 'Close',
  accept: 'Accept',
};

async function journey(
  browser,
  name,
  { origin = PREPROD, locale = 'en-US', viewport = PHONE, buildings = {} },
  run,
) {
  const context = await browser.newContext({
    locale,
    viewport,
    hasTouch: viewport === PHONE,
    ignoreHTTPSErrors: true,
  });
  context.setDefaultTimeout(10000);
  await context.addInitScript(preparePage, { webgl: false });
  await context.addInitScript(
    (profile) => {
      if (!localStorage.getItem('crystal-cascade-profile-v3') && !sessionStorage.getItem('seeded'))
        localStorage.setItem('crystal-cascade-profile-v3', JSON.stringify(profile));
      sessionStorage.setItem('seeded', '1');
    },
    { ...playedProfile(20), town: { buildings } },
  );
  const outside = [];
  const scripts = [];
  context.on('request', (request) => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && url.origin !== origin && url.origin !== REFUSED)
      outside.push(request.url());
    if (request.resourceType() === 'script') scripts.push(request.url());
  });
  const page = await context.newPage();
  const errors = pageErrors(page);
  const text = locale.startsWith('fr') ? FR : EN;
  const shot = (label) => page.screenshot({ path: `${OUTPUT}/${name}-${label}.png` });
  try {
    await page.goto(`${origin}/play`);
    // The first visit is slow while several browsers start at once.
    await page.waitForFunction(() => !!window.stores()?.get('campaign'), null, { timeout: 30000 });
    await run({ page, context, text, shot, scripts, origin });
    assert.deepEqual(outside, [], 'No request leaves the game');
    // These profiles have no 3D, which the village reports before its simple view.
    assert.deepEqual(
      errors.filter((message) => !/WebGL|sdk\.js/.test(message)),
      [],
    );
    return `PASS ${name}`;
  } catch (error) {
    await shot('failure').catch(() => {});
    error.message = `${name}: ${error.message}`;
    throw error;
  } finally {
    await context.close();
  }
}

// From the village: More → Settings.
async function openSettings(page) {
  await page.locator('.town-tab-more').click();
  await page
    .locator('.town-more-menu')
    .getByRole('button', { name: /^(Settings|Réglages)$/ })
    .click();
  await page.locator('.settings-drawer[open]').waitFor();
}
// Settings → More options → the preview, as a tester turns it on.
async function turnPreviewOn(page, { outcome = 'fill', every = true } = {}) {
  await openSettings(page);
  const drawer = page.locator('.settings-drawer[open]');
  if (!(await drawer.locator('.settings-more[open]').count()))
    await drawer.locator('.settings-more summary').click();
  await drawer.locator('.break-preview select').selectOption(outcome);
  await drawer.locator('.break-preview-every input').setChecked(every);
  await drawer.locator('header .icon-button').click();
}
async function chooseInSettings(page, option) {
  await openSettings(page);
  const drawer = page.locator('.settings-drawer[open]');
  const choice = drawer.locator('.choice-options label', {
    has: page.locator(`input[name="puzzle-breaks"][value="${option}"]`),
  });
  await choice.click();
  // A new yes is confirmed in the consent window; an earlier one still stands.
  await page.waitForTimeout(150);
  const accept = page.locator('#pretend-consent').getByRole('button', { name: /^Accept/ });
  if (await accept.count()) await accept.click();
  assert(await choice.locator('input').isChecked());
  await drawer.locator('header .icon-button').click();
}
// Enters the next level from the village and wins it with one real swap: the objectives
// are set to their last step, then the swap the game itself suggests finishes the puzzle.
async function win(page) {
  if (await page.evaluate(() => !window.stores().get('game').sessionActive))
    await page.locator('.town-tab-mine').click();
  await lastSwap(page);
}
async function lastSwap(page) {
  await page.waitForFunction(() => {
    const game = window.stores().get('game');
    return game.sessionActive && !game.levelCleared && game.renderer && !game.animationInProgress;
  });
  const guide = page.locator('dialog[open].obstacle-guide');
  await page.waitForTimeout(150);
  if (await guide.count()) await guide.locator('.icon-button').first().click();
  await page.evaluate(() => {
    const game = window.stores().get('game');
    game.$patch({ remainingLayers: 0, remainingRelics: 0, remainingOre: 0 });
    game.computeHintMove();
    game.resolveSwap(...game.hintMove.indices);
  });
  await page.locator('dialog[open].arcade-victory').waitFor();
  // Skips the reward chests, if any, to the results.
  if (await page.locator('.arcade-victory.showing-chest').count())
    await page.keyboard.press('Escape');
  await page.locator('.arcade-results').waitFor();
}
const session = (page) =>
  page.evaluate(() => {
    const game = window.stores().get('game');
    return { active: game.sessionActive, cleared: game.levelCleared, level: game.currentLevelId };
  });
// Everything saved, except the clock of the town's hourly income, which always runs.
const progress = (page) =>
  page.evaluate(() => {
    const { records, town, powers } = JSON.parse(
      JSON.stringify(window.stores().get('campaign').profile()),
    );
    if (town.income) delete town.income.at;
    return JSON.stringify({ records, coins: town.coins, runs: town.completedRuns, town, powers });
  });
// The notice covers no part of either destination button, as the screen first appears.
const clearOfNotice = async (page, label) => {
  const bar = await page.locator('.break-notice').boundingBox();
  for (const button of [next(page), toTown(page)]) {
    const { y, height } = await button.boundingBox();
    assert(y + height <= bar.y, `The notice is clear of the buttons (${label})`);
  }
};
const next = (page) => page.locator('.result-destinations .result-next').first();
const toTown = (page) => page.locator('.result-destinations .result-next').last();

const journeys = {
  // Players of the public site: no preview, no choice, no download, unchanged flow.
  public: [
    { origin: PUBLIC },
    async ({ page, scripts, shot }) => {
      await win(page);
      await page.waitForTimeout(2500);
      assert.equal(
        await page.locator('.break-card, .break-notice, #pretend-break, #pretend-consent').count(),
        0,
      );
      await shot('results');
      await toTown(page).click();
      await openSettings(page);
      await page.locator('.settings-more summary').click();
      assert.equal(await page.locator('.break-preview, [name="puzzle-breaks"]').count(), 0);
      // Read inside the page: only the browser maps these addresses to the local package.
      const read = (url) =>
        page.evaluate(async (from) => {
          const answer = await fetch(from);
          return { type: answer.headers.get('content-type'), body: await answer.text() };
        }, url);
      assert(scripts.length > 0);
      for (const url of scripts) {
        const source = (await read(url)).body;
        assert(
          !/break-card|playgama|pretend-(break|consent)/i.test(source),
          `Public player downloaded ${url}`,
        );
      }
      // The page policy refuses a third-party script even if one were added.
      const blocked = await page.evaluate(
        (address) =>
          new Promise((resolve) => {
            document.addEventListener('securitypolicyviolation', (event) =>
              resolve(event.effectiveDirective),
            );
            const script = document.createElement('script');
            script.src = `${address}/sdk.js`;
            document.head.append(script);
            setTimeout(() => resolve('allowed'), 3000);
          }),
        REFUSED,
      );
      assert.equal(blocked, 'script-src-elem');
      const seller = await read('/ads.txt');
      assert.match(seller.type, /^text\/plain/);
      assert.match(seller.body, /^playgama\.com, p_ec3f24d8-[\w-]+, DIRECT$/m);
      return 'policy';
    },
  ],
  // Refusing: asked once, equal buttons, and nothing after it.
  refuse: [
    {},
    async ({ page, text, shot }) => {
      await turnPreviewOn(page);
      await win(page);
      const card = page.locator('.break-card');
      await card.scrollIntoViewIfNeeded();
      await shot('choice');
      const [refuse, allow] = await Promise.all(
        [text.refuse, text.allow].map((name) =>
          card.getByRole('button', { name }).evaluate((button) => {
            const { width, height } = button.getBoundingClientRect();
            const { backgroundColor, color, fontWeight } = getComputedStyle(button);
            return { width: Math.round(width), height, backgroundColor, color, fontWeight };
          }),
        ),
      );
      assert.deepEqual(refuse, allow, 'Refusing looks and weighs the same as allowing');
      await card.getByRole('button', { name: text.refuse }).click();
      await next(page).click();
      await lastSwap(page);
      await page.waitForTimeout(2500);
      assert.equal(await page.locator('.break-card, .break-notice').count(), 0);
      await toTown(page).click();
      assert.equal((await session(page)).active, false);
    },
  ],
  // A yes in the game is only a preference: the consent window decides, and a no there, or
  // leaving it, is Off in the game too.
  consent: [
    {},
    async ({ page, context, text, shot, origin }) => {
      await turnPreviewOn(page);
      await win(page);
      const consent = page.locator('#pretend-consent');
      const card = page.locator('.break-card');
      await card.getByRole('button', { name: text.allow }).click();
      await consent.waitFor();
      await shot('window');
      await consent.getByRole('button', { name: 'Refuse' }).click();
      await card.getByText('Ads stay off.').waitFor();
      const kept = () => page.evaluate(() => localStorage['prospect-break-consent-preview']);
      assert.equal(await kept(), undefined, 'A refusal leaves nothing with the platform');
      await next(page).click();
      await lastSwap(page);
      await page.waitForTimeout(2500);
      assert.equal(await page.locator('.break-card, .break-notice').count(), 0);
      await toTown(page).click();
      await openSettings(page);
      const on = page.locator('input[name="puzzle-breaks"][value="timed"]');
      const off = page.locator('input[name="puzzle-breaks"][value="off"]');
      assert(await off.isChecked(), 'Settings show the refusal');
      const drawer = page.locator('.settings-drawer[open]');
      await drawer.locator('.choice-options label', { has: on }).click();
      await consent.waitFor();
      await page.keyboard.press('Escape');
      await consent.waitFor({ state: 'detached' });
      await page.waitForFunction((input) => input.checked, await off.elementHandle());
      assert.equal(await drawer.count(), 1, 'Escape closed only the window');
      // One tab plays a town at a time, so another tab can only answer from another town.
      const other = await context.newPage();
      await other.goto(`${origin}/privacy`);
      const answer = (value) =>
        other.evaluate((next) => {
          localStorage['prospect-break-choice-preview'] = JSON.stringify(next);
        }, value);
      const asked = () =>
        page.evaluate(() => JSON.parse(localStorage['prospect-break-choice-preview']));
      await drawer.locator('.choice-options label', { has: on }).click();
      await consent.waitFor();
      const waiting = await asked();
      assert(waiting.waiting, 'Off until the window has said yes');
      await answer({ choice: 'off' });
      await consent.waitFor({ state: 'detached' });
      await page.waitForFunction((input) => input.checked, await off.elementHandle());
      // Off refuses a question open there although it already shows here, by tap or by key.
      for (const press of [() => off.click({ force: true }), () => off.press('Space')]) {
        await answer(waiting);
        await press();
        assert.deepEqual(await asked(), { choice: 'off' });
      }
      // An answer from there replaces the message of the refusal here.
      const hint = drawer.locator('#break-choice-hint');
      await drawer.locator('.choice-options label', { has: on }).click();
      await page.keyboard.press('Escape');
      await hint.getByText('Ads stay off').waitFor();
      await answer({ ...waiting, waiting: undefined });
      await hint.getByText('A short notice comes first').waitFor();
      await answer({ choice: 'off' });
      await page.waitForFunction((input) => input.checked, await off.elementHandle());
      await other.close();
      await drawer.locator('.choice-options label', { has: on }).click();
      await consent.getByRole('button', { name: text.accept }).click();
      // The window answers once it has closed; the press alone already marks the option.
      await page.waitForFunction(() => localStorage['prospect-break-consent-preview']);
      assert(await on.isChecked());
      assert.match(await kept(), / granted$/);
      await drawer.locator('.choice-options label', { has: off }).click();
      assert.equal(await kept(), undefined, 'Turning ads off clears the consent');
      // Taking the town over in a new tab closes the window here, unanswered: Off.
      await drawer.locator('.choice-options label', { has: on }).click();
      await consent.waitFor();
      const taking = await context.newPage();
      await taking.goto(`${origin}/play`);
      await taking.getByRole('button', { name: 'Play here instead' }).click();
      await consent.waitFor({ state: 'detached' });
      await taking.locator('.town-tab-more').waitFor();
      assert.deepEqual(await asked(), { choice: 'off' });
    },
  ],
  // The timed notice never holds back the next puzzle, a tap skips it, then an ad is
  // closed by the player and the save is untouched. In French, on a phone.
  allowed: [
    { locale: 'fr-FR' },
    async ({ page, text, shot }) => {
      await turnPreviewOn(page);
      await chooseInSettings(page, 'timed');
      await win(page);
      const before = await next(page).boundingBox();
      const notice = page.locator('.break-notice');
      await notice.getByText(text.notice).waitFor();
      await shot('notice');
      assert.deepEqual(await next(page).boundingBox(), before, 'The notice moves no button');
      const bar = await notice.boundingBox();
      assert(before.y + before.height <= bar.y, 'The notice covers no destination button');
      const level = (await session(page)).level;
      await next(page).tap();
      await page.waitForFunction((id) => {
        const game = window.stores().get('game');
        return game.sessionActive && !game.levelCleared && game.currentLevelId !== id;
      }, level);
      await page.waitForTimeout(6000);
      assert.equal(await page.locator('#pretend-break').count(), 0, 'No late ad in a puzzle');
      await lastSwap(page);
      const saved = await progress(page);
      const stage = page.locator('#pretend-break');
      await stage.waitFor();
      await shot('ad');
      await stage.getByRole('button', { name: text.close }).tap();
      await stage.waitFor({ state: 'hidden' });
      assert.equal(await progress(page), saved, 'An ad changes nothing in the save');
      assert.equal(
        await page.evaluate(() =>
          document.querySelector('.arcade-victory').contains(document.activeElement),
        ),
        true,
      );
      await toTown(page).tap();
      await page.reload();
      await page.waitForFunction(() => !!window.stores()?.get('campaign'));
      const [then, now] = [saved, await progress(page)].map((value) => JSON.parse(value));
      assert.deepEqual(now.records, then.records, 'Progress survives a reload');
      assert.equal(now.coins, then.coins);
    },
  ],
  // Asking each time, by keyboard: Escape closes the ad, then skips a notice, then leaves.
  keyboard: [
    { viewport: { width: 1280, height: 800 } },
    async ({ page, text, shot }) => {
      await turnPreviewOn(page);
      await chooseInSettings(page, 'ask');
      await win(page);
      const go = page.getByRole('button', { name: 'Continue to the ad' });
      await go.waitFor();
      await page.waitForTimeout(6000);
      assert.equal(await page.locator('#pretend-break').count(), 0, 'It waits to be asked');
      await shot('ask');
      for (const [width, height] of [
        [320, 568],
        [740, 360],
      ]) {
        await page.setViewportSize({ width, height });
        for (const button of [next(page), toTown(page)]) {
          await button.scrollIntoViewIfNeeded();
          const reached = await button.evaluate((element) => {
            const { x, y, width: w, height: h } = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(x + w / 2, y + h / 2));
          });
          assert(reached, `The notice leaves the buttons free at ${width}x${height}`);
        }
        await shot(`notice-${width}`);
      }
      await page.setViewportSize({ width: 1280, height: 800 });
      await go.focus();
      await page.keyboard.press('Enter');
      const stage = page.locator('#pretend-break');
      await stage.waitFor();
      await page.keyboard.press('Escape');
      await stage.waitFor({ state: 'hidden' });
      assert.equal((await session(page)).cleared, true, 'Escape closed only the ad');
      await next(page).click();
      await lastSwap(page);
      await go.waitFor();
      await go.focus();
      await page.keyboard.press('Escape');
      await page.getByText('Ad break skipped.').waitFor();
      assert.equal((await session(page)).cleared, true, 'Escape skipped only the notice');
      assert.equal(
        await page.evaluate(() => document.activeElement.id),
        'victory-title',
        'Focus stays on the results when the notice buttons go',
      );
      await next(page).click();
      await lastSwap(page);
      await go.waitFor();
      // A browser closes the dialog itself when the player did nothing since the last
      // Escape. Then the results are left, instead of vanishing over a finished board.
      await page
        .locator('.arcade-victory')
        .evaluate((dialog) => dialog.dispatchEvent(new Event('cancel', { cancelable: false })));
      await page.waitForFunction(() => !window.stores().get('game').sessionActive);
    },
  ],
  // French has the longest buttons: all of the notice fits the narrowest phones.
  narrow: [
    { locale: 'fr-FR' },
    async ({ page, text, shot }) => {
      await turnPreviewOn(page);
      await chooseInSettings(page, 'ask');
      await win(page);
      const skip = page.locator('.break-notice').getByRole('button', { name: text.skip });
      await skip.waitFor();
      for (const width of [360, 320]) {
        await page.setViewportSize({ width, height: 568 });
        await shot(`${width}`);
        const inside = await page.locator('.break-notice').evaluate((bar) => {
          const box = bar.getBoundingClientRect();
          return [...bar.querySelectorAll('button')].every((button) => {
            const { left, right, top, bottom } = button.getBoundingClientRect();
            return left >= box.left && right <= box.right && top >= box.top && bottom <= box.bottom;
          });
        });
        assert(inside, `The notice holds its buttons at ${width}px`);
        await clearOfNotice(page, width);
      }
      await skip.tap();
      await page.getByText('Pause publicitaire passée.').waitFor();
      await toTown(page).tap();
      await chooseInSettings(page, 'timed');
      await win(page);
      await page.locator('.break-notice').getByText(text.notice).waitFor();
      await clearOfNotice(page, 'timed');
    },
  ],
  // Reading or scrolling at once drops the break, and a replay never has one.
  // The Museum is what lets a player replay a level.
  calm: [
    { buildings: { museum: 1 } },
    async ({ page }) => {
      await turnPreviewOn(page);
      await chooseInSettings(page, 'timed');
      await win(page);
      await page.locator('.arcade-results summary').first().tap();
      await page.waitForTimeout(3000);
      const notice = page.locator('.break-notice');
      assert.equal(await notice.getByText(EN.notice).count(), 0, 'No countdown while reading');
      await page.waitForTimeout(4000);
      assert.equal(await page.locator('#pretend-break').count(), 0, 'And no ad after it');
      await page.locator('.victory-actions button').tap();
      await lastSwap(page);
      await page.waitForTimeout(3000);
      assert.equal(await notice.count(), 0, 'No break after a replay');
      await next(page).tap();
      await lastSwap(page);
      await notice.getByText(EN.notice).waitFor();
    },
  ],
  // The ordinary pace: the third quiet result, then a rest once the player has skipped.
  paced: [
    {},
    async ({ page, text }) => {
      await turnPreviewOn(page, { every: false });
      await chooseInSettings(page, 'timed');
      await win(page);
      for (const result of [1, 2, 3, 4, 5, 6, 7]) {
        const notice = page.locator('.break-notice');
        if (result === 3) await notice.getByRole('button', { name: text.skip }).tap();
        else {
          await page.waitForTimeout(1800);
          assert.equal(await notice.count(), 0, `Result ${result} is quiet`);
        }
        if (result < 7) {
          await next(page).tap();
          await lastSwap(page);
        }
      }
    },
  ],
  // An ad that is missing or slow leaves the results as they were.
  failures: [
    {},
    async ({ page, shot }) => {
      for (const outcome of ['none', 'slow']) {
        await turnPreviewOn(page, { outcome });
        await chooseInSettings(page, 'ask');
        await win(page);
        await page.getByRole('button', { name: 'Continue to the ad' }).focus();
        await page.keyboard.press('Enter');
        await page.locator('.break-notice.is-idle').waitFor({ state: 'attached', timeout: 5000 });
        assert.equal(await page.locator('#pretend-break').count(), 0, outcome);
        assert.equal(
          await page.evaluate(() => document.activeElement.id),
          'victory-title',
          `Focus returns to the results: ${outcome}`,
        );
        if (outcome === 'slow') await shot('after-slow');
        await toTown(page).click();
        await page.waitForFunction(() => !window.stores().get('game').sessionActive);
      }
    },
  ],
  // Withdrawing in another tab closes an open ad; a hidden tab never opens one.
  withdrawal: [
    {},
    async ({ page, context, origin }) => {
      await turnPreviewOn(page);
      await chooseInSettings(page, 'timed');
      await win(page);
      const stage = page.locator('#pretend-break');
      await stage.waitFor();
      const other = await context.newPage();
      await other.goto(`${origin}/privacy`);
      await other.evaluate(() => {
        const key = 'prospect-break-choice-preview';
        const saved = JSON.parse(localStorage.getItem(key));
        localStorage.setItem(key, JSON.stringify({ ...saved, choice: 'off' }));
      });
      await stage.waitFor({ state: 'hidden' });
      await other.close();
      await next(page).click();
      await lastSwap(page);
      await page.waitForTimeout(2000);
      assert.equal(await page.locator('.break-notice').count(), 0, 'Withdrawn means no notice');
      await toTown(page).click();
      await chooseInSettings(page, 'timed');
      await win(page);
      await page.locator('.break-notice').getByText(EN.notice).waitFor();
      await page.evaluate(() => {
        let hidden = true;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        document.dispatchEvent(new Event('visibilitychange'));
        hidden = false;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.waitForTimeout(6500);
      assert.equal(await page.locator('#pretend-break').count(), 0, 'Coming back opens no ad');
    },
  ],
};

// A signed-in town: the progress made around an ad reaches the server unchanged.
if (MAIL)
  journeys.account = [
    {},
    async ({ page, text }) => {
      // One win first, so the town to back up is a complete save the game wrote itself.
      await win(page);
      await toTown(page).click();
      const email = `breaks-${Date.now()}@example.test`;
      await openSettings(page);
      await page.locator('.account-open').first().click();
      await page.locator('input[type="email"]').fill(email);
      await page.locator('.account-stack button.account-primary').first().click();
      await page.locator('.account-envelope').waitFor();
      let link;
      for (let attempt = 0; attempt < 40 && !link; attempt++) {
        const inbox = await (await fetch(`${MAIL}/api/v1/search?query=to:${email}`)).json();
        if (inbox.messages?.length) {
          const mail = await (await fetch(`${MAIL}/api/v1/message/${inbox.messages[0].ID}`)).json();
          link = mail.Text.match(/https?:\/\/\S+#login=\w+/)?.[0];
        } else await page.waitForTimeout(250);
      }
      assert(link, 'The sign-in email arrived');
      await page.evaluate((hash) => (location.hash = hash), new URL(link).hash);
      await page.locator('.account-sent button.account-primary').click();
      await page.waitForFunction(() =>
        /"account":\{"id"/.test(localStorage['prospect-account-v2'] ?? ''),
      );
      await page
        .getByRole('button', { name: /Back up/ })
        .first()
        .click();
      await page.getByRole('button', { name: 'Back it up' }).click();
      const cloudTown = () =>
        page.evaluate(async () => {
          const { account } = JSON.parse(localStorage['prospect-account-v2']);
          const key = Object.keys(localStorage).find((k) =>
            k.startsWith(`prospect-town-v2:${account.id}:`),
          );
          if (!key) return null;
          const town = JSON.parse(localStorage[key]);
          const { active } = town._cloud;
          return {
            id: active.id,
            dirty: active.dirty,
            pending: !!active.pending,
            revision: active.baseRevision,
          };
        });
      await page.waitForFunction(() =>
        Object.keys(localStorage).some((key) => /^prospect-town-v2:.+:/.test(key)),
      );
      await page.goto(`${PREPROD}/play`);
      await page.waitForFunction(() => !!window.stores()?.get('campaign'));
      await turnPreviewOn(page);
      await chooseInSettings(page, 'timed');
      const revision = (await cloudTown()).revision;
      await win(page);
      const stage = page.locator('#pretend-break');
      await stage.waitFor();
      await stage.getByRole('button', { name: text.close }).click();
      const saved = JSON.parse(await progress(page));
      await toTown(page).click();
      let town;
      for (let attempt = 0; attempt < 60; attempt++) {
        town = await cloudTown();
        if (town && !town.dirty && !town.pending && town.revision > revision) break;
        await page.waitForTimeout(500);
      }
      assert(town.revision > revision && !town.dirty, 'The victory synced');
      const cloud = await page.evaluate(
        async (id) => (await fetch(`/api/v1/towns/${id}`, { credentials: 'same-origin' })).json(),
        town.id,
      );
      const profile = cloud.profile ?? cloud.town?.profile ?? cloud.save;
      assert.deepEqual(Object.keys(profile.records), Object.keys(saved.records));
      assert(!JSON.stringify(cloud).includes('prospect-break'), 'No ad choice reaches the server');
    },
  ];

// A throwaway certificate and a front that passes every request to the package.
function secureFront() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'puzzle-breaks-'));
  const [key, cert] = ['key.pem', 'cert.pem'].map((name) => path.join(folder, name));
  const request = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1'];
  execFileSync('openssl', [...request, '-subj', '/CN=local', '-keyout', key, '-out', cert], {
    stdio: 'ignore',
  });
  const front = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) });
  fs.rmSync(folder, { recursive: true });
  front.on('request', (incoming, response) => {
    const { url, method } = incoming;
    // What a hosting proxy adds; the package lists this front in TRUSTED_PROXIES.
    const headers = {
      ...incoming.headers,
      'x-forwarded-for': '127.0.0.1',
      'x-forwarded-proto': 'https',
      'x-forwarded-port': '443',
    };
    const passed = http.request({ host: '127.0.0.1', port: PORT, path: url, method, headers });
    passed.on('response', (answer) => {
      response.writeHead(answer.statusCode, answer.headers);
      answer.pipe(response);
    });
    passed.on('error', () => response.destroy());
    incoming.pipe(passed);
  });
  return new Promise((resolve) => front.listen(0, '127.0.0.1', () => resolve(front)));
}

(async () => {
  fs.mkdirSync(OUTPUT, { recursive: true });
  const front = await secureFront();
  const local = `127.0.0.1:${front.address().port}`;
  const browser = await chromium.launch({
    args: [
      ...SOFTWARE_WEBGL,
      `--host-resolver-rules=MAP ${new URL(PUBLIC).host} ${local}, MAP ${new URL(PREPROD).host} ${local}, MAP * ~NOTFOUND`,
    ],
  });
  const wanted = process.argv.slice(2);
  const queue = Object.entries(journeys).filter(
    ([name]) => !wanted.length || wanted.includes(name),
  );
  let failed = 0;
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const [name, [options, run]] = item;
      try {
        console.log(await journey(browser, name, options, run));
      } catch (error) {
        failed++;
        console.error(`FAIL ${error.message}`);
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  await browser.close();
  front.close();
  front.closeAllConnections();
  process.exitCode = failed ? 1 : 0;
})();
