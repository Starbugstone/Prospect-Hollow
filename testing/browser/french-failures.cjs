// What a French player reads when something fails, on the packaged game.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium, pageErrors, preparePage } = require('./helpers.cjs');
const { ORIGIN, forwardOrigin } = require('./account-stack.cjs');
const OUTPUT = 'output/playwright/french-failures';
const TOO_MANY = 'Too many requests. Please wait and try again.';
const FR = {
  offline: 'Impossible de joindre le serveur. Vérifiez votre connexion, puis réessayez.',
  tooMany: 'Trop de demandes. Patientez un peu, puis réessayez.',
  worker:
    'La sauvegarde en ligne est temporairement indisponible. Votre progression locale est conservée.',
  newer: 'Cette sauvegarde nécessite une version plus récente du jeu.',
  newerKept:
    'Cette sauvegarde nécessite une version plus récente du jeu. Votre copie enregistrée est préservée.',
};
(async () => {
  fs.mkdirSync(OUTPUT, { recursive: true });
  const forward = await forwardOrigin();
  const browser = await chromium.launch();
  const results = {};
  let failed = 0;
  async function check(name, options, run) {
    const context = await browser.newContext({
      locale: 'fr-FR',
      viewport: { width: 390, height: 844 },
    });
    context.setDefaultTimeout(30000);
    await context.addInitScript(preparePage, { webgl: false, ...options });
    const page = await context.newPage();
    const errors = pageErrors(page, { consoleErrors: false });
    const chunk = [];
    page.on('response', (r) => /problems\.fr/.test(r.url()) && chunk.push(r.status()));
    try {
      await run({ context, page, chunk });
      assert.deepEqual(errors, []);
      results[name] = 'PASS';
    } catch (error) {
      failed++;
      results[name] = `FAIL ${error.message}`;
      console.error(name, error);
    }
    await page.screenshot({ path: `${OUTPUT}/${name}.png` });
    console.log(name, results[name]);
    await context.close();
  }
  const signInForm = async (page) => {
    await page.goto(`${ORIGIN}/play`);
    await page.locator('.save-pill').click();
    await page
      .getByRole('button', { name: 'Sauvegarder en ligne · Se connecter', exact: true })
      .click();
    await page.getByLabel('Adresse e-mail', { exact: true }).fill('maire@example.test');
  };
  const send = (page) =>
    page.getByRole('button', { name: 'M’envoyer un lien de connexion', exact: true }).click();
  const reads = (page, text) =>
    page.locator('.account-panel').getByText(text, { exact: true }).first().waitFor();
  const loginLink = '**/api/v1/auth/login-link';
  const refuse = (route) => route.fulfill({ status: 429, json: { error: TOO_MANY } });
  const accept = (route) => route.fulfill({ json: { message: 'Check your email.' } });
  try {
    await check('offline-after-messages-loaded', {}, async ({ context, page, chunk }) => {
      await signInForm(page);
      await page.waitForFunction(() =>
        performance.getEntriesByType('resource').some((r) => /problems\.fr/.test(r.name)),
      );
      assert.ok(chunk.length, 'The failure messages load by themselves');
      await context.setOffline(true);
      await send(page);
      await reads(page, FR.offline);
      await context.setOffline(false);
    });
    await check('offline-before-messages-loaded', {}, async ({ context, page, chunk }) => {
      await context.route('**/problems.fr*', (route) => route.abort());
      await signInForm(page);
      await context.setOffline(true);
      await send(page);
      await reads(page, FR.offline);
      assert.deepEqual(chunk, [], 'The failure messages must be missing here');
      await context.setOffline(false);
    });
    await check('server-refusal', {}, async ({ context, page }) => {
      await context.route(loginLink, refuse);
      await signInForm(page);
      await send(page);
      await reads(page, FR.tooMany);
    });
    await check(
      'server-refusal-turns-french-when-messages-arrive',
      {},
      async ({ context, page }) => {
        let blocked = true;
        await context.route('**/problems.fr*', (route) =>
          blocked ? route.abort() : route.continue(),
        );
        await context.route(loginLink, refuse);
        await signInForm(page);
        await send(page);
        await reads(page, TOO_MANY);
        blocked = false;
        await context.setOffline(true);
        await context.setOffline(false);
        await reads(page, FR.tooMany);
      },
    );
    // A worker that never loads is not a failure for the player: the page does the work itself.
    await check('worker-blocked', {}, async ({ context, page }) => {
      let asked = 0;
      await context.route('**/*backgroundJson.worker*', (route) => (asked++, route.abort()));
      await context.route(loginLink, accept);
      await signInForm(page);
      await send(page);
      await page.getByRole('heading', { name: 'Consultez votre boîte de réception' }).waitFor();
      assert.ok(asked, 'The worker must have been stopped');
    });
    // One that stops while a request is out: the message, then a second try that works.
    await check('worker-crash', {}, async ({ context, page }) => {
      await context.addInitScript(() => {
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (data, ...rest) {
          if (data?.type !== 'fetchText' || window.crashed) return post.call(this, data, ...rest);
          window.crashed = true;
          setTimeout(() => this.dispatchEvent(new Event('error')));
        };
      });
      await context.route(loginLink, accept);
      await signInForm(page);
      await send(page);
      await reads(page, FR.worker);
      assert.ok(await page.evaluate(() => window.crashed));
      await send(page);
      await page.getByRole('heading', { name: 'Consultez votre boîte de réception' }).waitFor();
    });
    const newer = { schemaVersion: 999, records: {}, town: {} };
    await check('newer-save-is-kept', { profile: newer }, async ({ page }) => {
      await page.goto(`${ORIGIN}/play`);
      await page.getByText(FR.newerKept).first().waitFor();
      const kept = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('crystal-cascade-profile-v3')),
      );
      assert.equal(kept.schemaVersion, 999, 'The newer save must stay untouched');
    });
    const cannotOpen = (message) => {
      navigator.locks.request = () => Promise.reject(new Error(message));
    };
    const NEWER = 'This save needs a newer version of the game.';
    await check('startup-error', {}, async ({ context, page }) => {
      await context.addInitScript(cannotOpen, NEWER);
      await page.goto(`${ORIGIN}/play`);
      await page.getByRole('heading', { name: 'Impossible d’ouvrir cette ville' }).waitFor();
      await page.getByText(FR.newer).first().waitFor();
      await page.getByRole('button', { name: 'Réessayer', exact: true }).waitFor();
    });
    await check('startup-error-without-messages', {}, async ({ context, page }) => {
      await context.route('**/problems.fr*', (route) => route.abort());
      await context.addInitScript(cannotOpen, NEWER);
      await page.goto(`${ORIGIN}/play`);
      await page.getByRole('heading', { name: 'Impossible d’ouvrir cette ville' }).waitFor();
      await page.getByRole('button', { name: 'Réessayer', exact: true }).waitFor();
    });
  } finally {
    fs.writeFileSync(`${OUTPUT}/results.json`, JSON.stringify(results, null, 2));
    await browser.close();
    forward.close();
  }
  if (failed) throw new Error(`${failed} French failure checks failed`);
  console.log('PASS: failure messages are French.');
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
