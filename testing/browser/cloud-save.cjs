// Account and cloud-save journey against the real local stack: the packaged game and API
// from the backend image, its PostgreSQL database and a mailbox inside this process.
// Run it through scripts/verify-gameplay.sh, which points the API's mailer at port 2525.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const {
  chromium,
  closeTownPanel,
  openNextStep,
  pageErrors,
  preparePage,
} = require('./helpers.cjs');
const { request } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

// The cloud-restore journey: the same two devices, then Save history instead of the rest.
const RESTORE = process.env.PH_CLOUD_RESTORE === '1';
const OUTPUT = `output/playwright/cloud-${RESTORE ? 'restore' : 'save'}`;
const ORIGIN = process.env.PH_BACKEND_ORIGIN;
const TOWN = 'Juniper Bend';
// A new account each time: journeys share one database until the stack is cleaned up.
const EMAIL = `mayor-${Date.now()}@example.test`;

// The API accepts only its own published origin, which is not reachable from this
// container. Forward that address to the app, so host, cookie and origin checks all apply.
function forwardOrigin() {
  const server = net.createServer((socket) => {
    const upstream = net.connect(80, 'app');
    for (const [from, to] of [
      [socket, upstream],
      [upstream, socket],
    ]) {
      from.on('error', () => to.destroy());
      from.pipe(to);
    }
  });
  return listen(server, Number(new URL(ORIGIN).port), '127.0.0.1');
}
const listen = (server, port, host) =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });

// Accepts mail from the API and hands out each sign-in link once. Nothing leaves the stack.
async function openMailbox() {
  const mails = [];
  const server = net.createServer((socket) => {
    let buffer = '';
    let reading = false;
    socket.on('error', () => {});
    socket.setEncoding('utf8');
    socket.write('220 mailbox\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk;
      for (;;) {
        const end = buffer.indexOf(reading ? '\r\n.\r\n' : '\r\n');
        if (end < 0) return;
        const text = buffer.slice(0, end);
        buffer = buffer.slice(end + (reading ? 5 : 2));
        if (reading) {
          mails.push(text.replace(/=\r\n/g, '').replace(/=3D/g, '='));
          reading = false;
          socket.write('250 stored\r\n');
        } else if (/^DATA/i.test(text)) {
          reading = true;
          socket.write('354 go ahead\r\n');
        } else if (/^QUIT/i.test(text)) socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  await listen(server, 2525);
  return {
    close: () => server.close(),
    async nextLink() {
      const mail = await until('a sign-in email', () => mails.shift());
      assert.match(mail, new RegExp(`^To: ${EMAIL}`, 'm'));
      const link = mail.match(/https?:\/\/\S+#login=[a-f0-9]{64}/)?.[0];
      assert.ok(link?.startsWith(`${ORIGIN}/#login=`), 'The email links to this site');
      return link;
    },
  };
}
async function until(what, read, timeout = 90000) {
  for (const deadline = Date.now() + timeout; Date.now() < deadline;) {
    const value = await read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

(async () => {
  fs.mkdirSync(OUTPUT, { recursive: true });
  const forward = await forwardOrigin();
  const mailbox = await openMailbox();
  const browser = await chromium.launch();
  const problems = [];
  const devices = [];
  async function device(name) {
    const context = await browser.newContext({
      locale: 'en-US',
      viewport: { width: 1280, height: 900 },
    });
    context.setDefaultTimeout(60000);
    // Never seeds a save or an account: every device starts empty.
    await context.addInitScript(preparePage, { webgl: false });
    if (process.env.PH_CLOUD_SAVE_DROP_UPLOADS === '1')
      await context.route('**/api/v1/towns/*', (route) =>
        route.request().method() === 'PUT' ? route.abort() : route.fallback(),
      );
    const page = await context.newPage();
    const errors = pageErrors(page, { consoleErrors: false });
    // `asked` also holds requests that never get an answer.
    const asked = [];
    page.on('request', (sent) => {
      const { pathname } = new URL(sent.url());
      if (pathname.startsWith('/api/')) asked.push(`${sent.method()} ${pathname}`);
    });
    const api = [];
    page.on('response', (response) => {
      const { pathname } = new URL(response.url());
      if (!pathname.startsWith('/api/')) return;
      api.push(`${response.request().method()} ${pathname} ${response.status()}`);
      if (response.status() >= 500) problems.push(`${name}: ${api.at(-1)}`);
    });
    devices.push({ name, context, page, errors, asked, api });
    return devices.at(-1);
  }
  // The town as the server returns it to this device's own session.
  const account = async ({ page }) => {
    const response = await page.request.get(`${ORIGIN}/api/v1/account`);
    assert.equal(response.status(), 200, 'The device is signed in');
    return response.json();
  };
  const cloudTown = async (owner) => {
    const [town] = (await account(owner)).towns;
    assert.ok(town, 'The account must own a town');
    return (await owner.page.request.get(`${ORIGIN}/api/v1/towns/${town.townId}`)).json();
  };
  const well = (town) => town.profile.town.buildings.well ?? 0;
  const cloudWell = (owner, level) =>
    until(`the cloud save to hold a level ${level} well`, async () => {
      const town = await cloudTown(owner);
      return well(town) === level && town;
    });
  const townMenu = async ({ page }) => {
    await page.locator('.save-pill').click();
    return page.getByRole('dialog', { name: 'Town & saves', exact: true });
  };
  const requestLink = async (owner) => {
    await (
      await townMenu(owner)
    )
      .getByRole('button', { name: 'Save online · Sign in', exact: true })
      .click();
    await owner.page.getByLabel('Email address', { exact: true }).fill(EMAIL);
    await owner.page.getByRole('button', { name: 'Email me a sign-in link', exact: true }).click();
    await owner.page.getByRole('heading', { name: 'Check your inbox' }).waitFor();
    return mailbox.nextLink();
  };
  const manage = async (owner, item) => {
    await (await townMenu(owner)).getByRole('button', { name: /^My towns/ }).click();
    await owner.page.getByRole('button', { name: `More for ${TOWN}`, exact: true }).click();
    await owner.page.getByRole('menuitem', { name: item, exact: true }).click();
  };
  const closeAccount = ({ page }) =>
    page.getByRole('button', { name: 'Close account settings', exact: true }).click();
  const freeBuild = ({ page }) => page.getByRole('button', { name: 'Build for free', exact: true });
  const play = async (owner, builds) => {
    await openNextStep(owner.page, 1);
    assert.equal(await freeBuild(owner).count(), builds, `${owner.name}: free well offered`);
  };
  // Leaves Build open. A tab may show its older town until a save has arrived, which opens
  // the town anew and closes the Build panel this may just have opened.
  const offersFreeWell = (owner) =>
    until(`the ${owner.name} to offer the free well`, async () => {
      await owner.page.locator('.town-tab-build').click({ timeout: 120000 });
      const step = owner.page.locator('.town-build-next');
      if (
        !(await step.waitFor({ timeout: 5000 }).then(
          () => true,
          () => false,
        ))
      )
        return false;
      const offered = await freeBuild(owner).count();
      if (!offered) await closeTownPanel(owner.page);
      return offered;
    });
  const saved = ({ page }) =>
    page.getByRole('button', { name: `${TOWN}, save status: Saved`, exact: true }).waitFor();

  try {
    console.log('Phone: play signed out, then register through the emailed link');
    const phone = await device('phone');
    await phone.page.goto(`${ORIGIN}/play`);
    await play(phone, 1);
    await closeTownPanel(phone.page);
    assert.deepEqual(phone.asked, [], 'Signed-out play must not call the API');
    const link = await requestLink(phone);
    await phone.page.goto(link);
    await phone.page.getByRole('heading', { name: 'Finish signing in' }).waitFor();
    await phone.page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await phone.page.getByRole('button', { name: /^Back up/ }).click();
    await phone.page.getByLabel('Town name', { exact: true }).fill(TOWN);
    await phone.page.getByRole('button', { name: 'Back it up', exact: true }).click();
    await phone.page.getByText('Playing now', { exact: true }).waitFor();
    const first = await cloudTown(phone);
    assert.equal(first.name, TOWN);
    assert.equal(well(first), 0);
    const reused = await phone.page.request.post(`${ORIGIN}/api/v1/auth/confirm`, {
      headers: { Origin: ORIGIN },
      data: { token: link.split('#login=')[1] },
    });
    assert.equal(reused.status(), 401, 'A sign-in link works once');

    console.log('Phone: build the well and let the game upload it');
    await phone.page.goto(`${ORIGIN}/play`);
    await play(phone, 1);
    await freeBuild(phone).click();
    await closeTownPanel(phone.page);
    const built = await cloudWell(phone, 1);
    const revisions = { first: first.revision, built: built.revision };
    assert.ok(built.revision > first.revision, 'The upload creates a new revision');
    await saved(phone);
    await phone.page.screenshot({ path: `${OUTPUT}/phone-saved.png` });

    console.log('Laptop: sign in by pasting a link and continue the town');
    const laptop = await device('laptop');
    await laptop.page.goto(`${ORIGIN}/play`);
    await play(laptop, 1);
    await closeTownPanel(laptop.page);
    const pasted = await requestLink(laptop);
    await laptop.page.getByText('Opened the email on another device?').click();
    await laptop.page.locator('.account-fold input').fill(pasted);
    await laptop.page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await laptop.page.getByRole('button', { name: 'Open', exact: true }).click();
    await saved(laptop);
    await laptop.page.reload();
    await saved(laptop);
    await play(laptop, 0);
    await closeTownPanel(laptop.page);
    await laptop.page.screenshot({ path: `${OUTPUT}/laptop-reloaded.png` });

    if (RESTORE) {
      console.log(
        'Laptop: restore the earlier save; it plays on from it, and so does the phone after a reload',
      );
      await manage(laptop, 'Save history');
      await laptop.page.getByRole('button', { name: 'Restore', exact: true }).last().click();
      await laptop.page.getByRole('button', { name: 'Restore this save', exact: true }).click();
      revisions.restored = (await cloudWell(laptop, 0)).revision;
      assert.ok(revisions.restored > built.revision, 'A restore is a new revision');
      await closeAccount(laptop);
      await saved(laptop);
      await offersFreeWell(laptop);
      // Without the server, a reload shows what this device itself has stored.
      await laptop.page.route('**/api/**', (route) => route.abort());
      await laptop.page.reload();
      // A device that lost the town would offer a free well too.
      await laptop.page.locator('.save-pill-town', { hasText: TOWN }).waitFor();
      await offersFreeWell(laptop);
      await phone.page.reload();
      await saved(phone);
      await offersFreeWell(phone);
      await freeBuild(phone).click();
      await closeTownPanel(phone.page);
      await cloudWell(phone, 1);
      await saved(phone);
    } else {
      console.log('Phone: save a backup file and share the town');
      await manage(phone, 'Share & rename');
      const download = phone.page.waitForEvent('download');
      await phone.page.getByRole('button', { name: 'Save a backup file', exact: true }).click();
      const file = await download;
      assert.match(file.suggestedFilename(), /^prospect-hollow-Juniper-Bend-.+\.json$/);
      const backup = `${OUTPUT}/backup.json`;
      await file.saveAs(backup);
      await phone.page.getByRole('switch', { name: /Let other players visit/ }).click();
      const shareUrl = await phone.page.locator('.account-share code').innerText();
      assert.ok(shareUrl.startsWith(`${ORIGIN}/visit#town=`), shareUrl);

      console.log('Visitor: open the share link without an account');
      const visitor = await device('visitor');
      const reply = visitor.page.waitForResponse(/\/api\/v1\/villages\/[a-f0-9]{32}$/);
      await visitor.page.goto(shareUrl);
      await visitor.page.getByRole('heading', { name: TOWN, exact: true }).waitFor();
      const village = await (await reply).text();
      assert.equal(JSON.parse(village).appearance.buildings.well, 1);
      for (const secret of [EMAIL, built.townId])
        assert.ok(!village.includes(secret), 'A public town must not expose its owner');
      await visitor.page.screenshot({ path: `${OUTPUT}/visitor.png` });
      await phone.page.getByRole('switch', { name: /Let other players visit/ }).click();
      await phone.page.locator('.account-share').waitFor({ state: 'detached' });
      await visitor.page.reload();
      await visitor.page.getByText('This town is no longer shared.').waitFor();
      await closeAccount(phone);

      console.log('Tablet: load the backup file signed out');
      const tablet = await device('tablet');
      await tablet.page.goto(`${ORIGIN}/play`);
      await play(tablet, 1);
      await closeTownPanel(tablet.page);
      await tablet.page.locator('.town-tab-more').click();
      await tablet.page.getByRole('button', { name: 'Settings', exact: true }).last().click();
      const settings = tablet.page.locator('dialog[open].settings-drawer');
      await settings.locator('.settings-more > summary').click();
      const input = settings.locator('.save-transfer input[type="file"]');
      await input.setInputFiles({
        name: 'broken.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{"format":"something-else"}'),
      });
      await settings.getByText('That file is not a Prospect Hollow backup.').waitFor();
      await input.setInputFiles(backup);
      await settings.getByRole('button', { name: 'Replace and continue', exact: true }).click();
      await tablet.page.locator('.save-pill-town', { hasText: TOWN }).waitFor();
      await tablet.page.reload();
      await play(tablet, 0);
      assert.deepEqual(tablet.asked, [], 'Loading a backup signed out must stay local');

      console.log('Phone: sign out');
      // The browser drops its cookie; whoever kept a copy must be signed out as well.
      const kept = await request.newContext({ storageState: await phone.context.storageState() });
      const keptSession = async () => (await kept.get(`${ORIGIN}/api/v1/account`)).status();
      assert.equal(await keptSession(), 200, 'The copied session works before the sign-out');
      await (await townMenu(phone)).getByRole('button', { name: /^My towns/ }).click();
      await phone.page.getByRole('button', { name: 'Mayor’s Office', exact: true }).click();
      await phone.page.getByRole('tab', { name: 'Devices', exact: true }).click();
      await phone.page.getByRole('button', { name: 'Sign out', exact: true }).click();
      await phone.page.getByRole('heading', { name: 'Create an account / Sign in' }).waitFor();
      assert.equal(await keptSession(), 401, 'Signing out ends the server session');
      await kept.dispose();
      // Signing out one device keeps the other.
      await account(laptop);
    }

    for (const { name, errors } of devices) problems.push(...errors.map((e) => `${name}: ${e}`));
    assert.deepEqual(problems, []);
    fs.writeFileSync(
      `${OUTPUT}/result.json`,
      JSON.stringify(
        {
          revisions,
          api: Object.fromEntries(devices.map(({ name, api }) => [name, api])),
        },
        null,
        2,
      ),
    );
    console.log(
      RESTORE
        ? 'PASS: an earlier save from Save history became the current town on both devices.'
        : 'PASS: register, upload, second device, backup file, share link and sign-out on the real local API.',
    );
  } catch (error) {
    for (const context of browser.contexts())
      for (const page of context.pages())
        await page
          .screenshot({ path: `${OUTPUT}/failure-${browser.contexts().indexOf(context)}.png` })
          .catch(() => {});
    throw error;
  } finally {
    await browser.close();
    mailbox.close();
    forward.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
