// Two devices play the same town offline, and the player picks one save, against the real
// local stack: the packaged game, its API and PostgreSQL, and a mailbox in this process.
// Run it through scripts/verify-gameplay.sh, which points the API's mailer at port 2525.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {
  chromium,
  closeTownPanel,
  openNextStep,
  pageErrors,
  preparePage,
} = require('./helpers.cjs');
const {
  ORIGIN,
  forwardOrigin,
  freeBuild,
  offersFreeWell,
  openMailbox,
  until,
} = require('./account-stack.cjs');

const OUTPUT = 'output/playwright/cloud-conflict';
const TOWN = 'Copper Ford';
// A new account each time: journeys share one database until the stack is cleaned up.
const EMAIL = `mayor-${Date.now()}@example.test`;

(async () => {
  fs.mkdirSync(OUTPUT, { recursive: true });
  const forward = await forwardOrigin();
  const mailbox = await openMailbox();
  const browser = await chromium.launch();
  const problems = [];
  const devices = [];
  const steps = [];
  const step = (text, data) => {
    steps.push(data === undefined ? text : { [text]: data });
    console.log(text, data === undefined ? '' : JSON.stringify(data));
  };
  async function device(name) {
    const context = await browser.newContext({
      locale: 'en-US',
      viewport: { width: 1280, height: 900 },
    });
    context.setDefaultTimeout(45000);
    await context.addInitScript(preparePage, { webgl: false });
    const page = await context.newPage();
    const errors = pageErrors(page, { consoleErrors: false });
    page.on('response', (response) => {
      const { pathname } = new URL(response.url());
      if (pathname.startsWith('/api/') && response.status() >= 500)
        problems.push(`${name}: ${response.request().method()} ${pathname} ${response.status()}`);
    });
    devices.push({ name, context, page, errors });
    return devices.at(-1);
  }
  const shot = ({ page }, name) => page.screenshot({ path: `${OUTPUT}/${name}.png` });
  const account = async ({ page }) => {
    const response = await page.request.get(`${ORIGIN}/api/v1/account`);
    return response.ok() ? response.json() : null;
  };
  const cloudTown = async (owner) => {
    const [town] = (await account(owner))?.towns ?? [];
    assert.ok(town, 'The account must own a town');
    return (await owner.page.request.get(`${ORIGIN}/api/v1/towns/${town.townId}`)).json();
  };
  const well = (town) => town.profile.town.buildings.well ?? 0;
  const townMenu = async ({ page }) => {
    await page.locator('.save-pill').click();
    return page.getByRole('dialog', { name: 'Town & saves', exact: true });
  };
  const signIn = async (owner) => {
    const { page } = owner;
    await (
      await townMenu(owner)
    )
      .getByRole('button', { name: 'Save online · Sign in', exact: true })
      .click();
    await page.getByLabel('Email address', { exact: true }).fill(EMAIL);
    await page.getByRole('button', { name: 'Email me a sign-in link', exact: true }).click();
    await page.getByRole('heading', { name: 'Check your inbox' }).waitFor();
    await page.goto(await mailbox.nextLink(EMAIL));
    await page.getByRole('heading', { name: 'Finish signing in' }).waitFor();
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await until(`${owner.name} to be signed in`, () => account(owner));
  };
  const backUp = async ({ page }) => {
    await page.getByRole('button', { name: /^Back up/ }).click();
    await page.getByLabel('Town name', { exact: true }).fill(TOWN);
    await page.getByRole('button', { name: 'Back it up', exact: true }).click();
    await page.getByText('Playing now', { exact: true }).waitFor();
  };
  // An emailed link lands on the home page, which has no save badge; the village has.
  const openTown = async ({ page }) => {
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await page.locator('.account-panel').waitFor({ state: 'hidden' });
    await page.getByText(TOWN, { exact: true }).first().waitFor();
    await page.goto(`${ORIGIN}/play`);
  };
  const pill = ({ page }) => page.locator('.save-pill').getAttribute('aria-label');
  const shows = (owner, status) =>
    until(
      `${owner.name} to show ${status}`,
      async () => (await pill(owner)) === `${TOWN}, save status: ${status}`,
    );
  const saved = (owner) => shows(owner, 'Saved');

  try {
    const phone = await device('phone');
    await phone.page.goto(`${ORIGIN}/play`);
    await openNextStep(phone.page, 1);
    await closeTownPanel(phone.page);
    await signIn(phone);
    await backUp(phone);
    await phone.page.goto(`${ORIGIN}/play`);
    await saved(phone);
    const first = await cloudTown(phone);
    assert.equal(well(first), 0);
    step('phone: signed in and backed up', { revision: first.revision });

    const laptop = await device('laptop');
    await laptop.page.goto(`${ORIGIN}/play`);
    await openNextStep(laptop.page, 1);
    await closeTownPanel(laptop.page);
    await signIn(laptop);
    await openTown(laptop);
    await saved(laptop);
    step('laptop: signed in and pulled the town');

    // Only the phone builds the well, so the well tells the two saves apart.
    await phone.context.setOffline(true);
    await openNextStep(phone.page, 1);
    await freeBuild(phone).click();
    await closeTownPanel(phone.page);
    await laptop.context.setOffline(true);
    await laptop.page.getByRole('button', { name: 'Skip tutorial', exact: true }).click();
    for (const owner of [phone, laptop]) {
      await shows(owner, 'Offline');
      await shot(owner, `offline-${owner.name}`);
    }
    step('both: played offline');
    await phone.context.setOffline(false);
    const uploaded = await until('the phone to upload its offline play', async () => {
      const town = await cloudTown(phone);
      return well(town) === 1 && town;
    });
    assert.ok(uploaded.revision > first.revision);
    await saved(phone);
    step('phone: offline play uploaded after the connection returned', {
      revision: uploaded.revision,
    });

    await laptop.context.setOffline(false);
    const compare = laptop.page.getByRole('button', { name: 'Compare saves', exact: true });
    await compare.first().waitFor({ timeout: 90000 });
    assert.equal(
      (await cloudTown(laptop)).revision,
      uploaded.revision,
      'A conflict never overwrites the cloud',
    );
    step('laptop: conflict found', await pill(laptop));
    await shot(laptop, 'conflict-toast');
    await compare.first().click();
    await laptop.page.getByRole('button', { name: 'Switch to this save', exact: true }).waitFor();
    await shot(laptop, 'conflict-compare');
    await laptop.page.getByRole('button', { name: 'Switch to this save', exact: true }).click();
    await laptop.page.getByRole('button', { name: 'Switch save', exact: true }).click();
    const chosen = await until('the chosen save to be stored', async () => {
      const town = await cloudTown(laptop);
      return town.revision > uploaded.revision && town;
    });
    assert.equal(well(chosen), 0, 'The laptop’s save has no well');
    const history = await laptop.page.request.get(
      `${ORIGIN}/api/v1/towns/${chosen.townId}/history`,
    );
    const { revisions } = await history.json();
    assert.ok(
      revisions.some(({ revision }) => revision === uploaded.revision),
      'The replaced save stays in the history',
    );
    step('laptop: chose its own save', {
      revision: chosen.revision,
      history: revisions.map(({ revision }) => revision),
    });
    for (const owner of [laptop, phone]) {
      await owner.page.reload();
      await saved(owner);
      await offersFreeWell(owner);
      await shot(owner, `chosen-${owner.name}`);
    }
    assert.equal((await cloudTown(phone)).revision, chosen.revision, 'Neither uploads again');
    step('both: play the chosen save');

    for (const { name, errors } of devices) problems.push(...errors.map((e) => `${name}: ${e}`));
    assert.deepEqual(problems, []);
    console.log(
      'PASS: offline play on two devices, the conflict and the chosen save on the real local API.',
    );
  } catch (error) {
    for (const owner of devices) await shot(owner, `failure-${owner.name}`).catch(() => {});
    console.error(
      JSON.stringify({ problems, errors: devices.map(({ name, errors }) => ({ name, errors })) }),
    );
    throw error;
  } finally {
    fs.writeFileSync(`${OUTPUT}/steps.json`, JSON.stringify(steps, null, 2));
    await browser.close();
    mailbox.close();
    forward.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
