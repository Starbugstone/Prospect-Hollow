// Two builds on one save: a build that writes a newer save format, an older one after it (a
// rollback, a stale tab, a device that has not updated) and the newer one again. The older
// build must open the save read-only, store nothing and upload nothing; the newer one must
// then save and upload again with every record still there.
// Run it before releasing a new save format, with the two production builds it is about:
//   PH_OLD_DIST=<dist of the released build> PH_NEW_DIST=<dist of this branch>
// It serves both from one address, as a deployment does, with a small stand-in for the API
// (backend/tests/save-integrity.php checks the real server's refusals). All towns are made up.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium, pageErrors, playedProfile, preparePage } = require('./helpers.cjs');

const DIST = { old: process.env.PH_OLD_DIST, new: process.env.PH_NEW_DIST };
const PORT = Number(process.env.PH_PORT || 8291);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const OWNER = 'mayor',
  TOWN = '11111111-1111-4111-8111-111111111111';
const GUEST_KEY = 'crystal-cascade-profile-v3',
  TOWN_KEY = `prospect-town-v2:${OWNER}:${TOWN}`;
const NEWER = 'This save needs a newer version of the game. Your saved copy is safe.';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

// `live` is the deployed build; the API refuses the formats that build does not know.
const host = { live: 'new', formats: {}, town: null, puts: [] };
const reply = (response, status, body) =>
  response
    .writeHead(status, { 'Content-Type': 'application/json' })
    .end(JSON.stringify({ csrf: 'test', ...body }));
async function api(request, response, pathname) {
  if (pathname === '/api/v1/account')
    return reply(response, 200, {
      account: { id: OWNER, email: 'mayor@example.test' },
      towns: host.town ? [{ ...host.town, profile: undefined }] : [],
    });
  if (pathname !== `/api/v1/towns/${TOWN}`) return reply(response, 404, { error: 'Not here.' });
  if (request.method !== 'PUT') return reply(response, 200, host.town);
  let text = '';
  for await (const chunk of request) text += chunk;
  const body = JSON.parse(text);
  const format = body.profile.schemaVersion;
  const accepted = format <= host.formats[host.live];
  host.puts.push({ live: host.live, format, accepted });
  if (!accepted)
    return reply(response, 422, {
      code: 'save_format_unsupported',
      error: 'This save uses an unsupported format. Your local progress is kept.',
    });
  if (body.baseRevision !== host.town.revision)
    return reply(response, 409, { code: 'conflict', error: 'Changed.', cloud: host.town });
  host.town = {
    ...host.town,
    revision: host.town.revision + 1,
    updatedAt: Math.floor(Date.now() / 1000),
    profile: body.profile,
  };
  return reply(response, 200, host.town);
}
const server = http.createServer((request, response) => {
  const { pathname } = new URL(request.url, ORIGIN);
  if (pathname.startsWith('/api/')) return void api(request, response, pathname);
  const root = path.resolve(DIST[host.live]);
  const file = path.join(root, path.normalize(pathname));
  const found = file.startsWith(root) && fs.existsSync(file) && fs.statSync(file).isFile();
  // A chunk of the build that is no longer live is gone, as on the real host.
  if (!found && path.extname(pathname)) return void response.writeHead(404).end();
  const served = found ? file : path.join(root, 'index.html');
  response.writeHead(200, {
    'Content-Type': TYPES[path.extname(served)] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(served).pipe(response);
});

const until = async (what, read, timeout = 60000) => {
  for (const deadline = Date.now() + timeout; Date.now() < deadline;) {
    const value = await read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Timed out waiting for ${what}`);
};
const campaign = `window.stores().get('campaign')`;
const ready = (page) =>
  page.waitForFunction(
    `!!window.stores?.()?.get('campaign') && !!document.querySelector('.save-pill')`,
  );
async function open(context, errors) {
  const page = await context.newPage();
  errors.push(pageErrors(page, { consoleErrors: false }));
  await page.goto(`${ORIGIN}/play`);
  return page;
}
const stored = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);
// The save without its bookkeeping, which a sync may move without touching progress.
const progress = (raw) => {
  const { _cloud, integrity, ...profile } = JSON.parse(raw);
  return profile;
};
// One small piece of progress a player makes in the village, and whether it was stored.
const progressMade = (page, tip) =>
  page.evaluate(`(() => { const c = ${campaign}; c.markTipSeen('${tip}'); return c.save(); })()`);
const takeOver = async (page) => {
  await page.getByRole('button', { name: 'Play here instead', exact: true }).click();
  await ready(page);
};
// Moves the town from `holder` to `page`. Builds up to format 5 try to save a town they opened
// read-only and then keep it until their tab closes; only that known refusal is worked around
// here, by closing the tab. Whether that was needed. (`testing/cloud-schedule.test.js` checks
// how this build gives up a read-only town.)
const LEGACY_REFUSAL = 'Your progress could not be saved. Keep playing in the original window.';
async function movesHere(page, holder) {
  await page.getByRole('button', { name: 'Play here instead', exact: true }).click();
  await page.locator('.save-pill, .town-tab-notice [role="alert"]').first().waitFor();
  const refused = (await page.locator('.town-tab-notice [role="alert"]').count()) > 0;
  if (!refused) return false;
  assert.equal(await page.locator('.town-tab-notice [role="alert"]').innerText(), LEGACY_REFUSAL);
  assert.equal(await holder.evaluate(`${campaign}.readOnly`), true, 'Only a read-only town stays');
  await holder.close();
  await takeOver(page);
  return true;
}
const seen = (profile, tips) => tips.every((tip) => profile.seenTips.includes(tip));
const boardOf = (page) =>
  page.evaluate(`(() => {
    const g = window.stores().get('game');
    return { level: g.currentLevelId, runId: g.runId, moves: g.moves, score: g.score };
  })()`);
// The unfinished puzzle stored beside the town.
const puzzle = (raw) => JSON.parse(raw)._cloud?.active.handoff ?? null;
// Every save this device keeps as a backup, read as the "Download this device's data" does.
const backups = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('prospect-recovery-v1');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const all = request.result.transaction('copies').objectStore('copies').getAll();
          all.onsuccess = () => resolve(all.result.map(({ profile }) => profile));
          all.onerror = () => reject(all.error);
        };
      }),
  );
// Everything a player or the page could do that might write: none of it may.
async function staysReadOnly(page, key, name) {
  assert.equal(await page.evaluate(`${campaign}.readOnly`), true, `${name}: opens read-only`);
  assert.equal(await page.evaluate(`${campaign}.saveWarning`), NEWER, `${name}: says why`);
  const before = await stored(page, key);
  const puts = host.puts.length;
  assert.equal(await progressMade(page, 'orders'), false, `${name}: nothing is saved`);
  await page.evaluate(() => {
    for (const type of ['focus', 'online', 'pagehide']) window.dispatchEvent(new Event(type));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(6000);
  assert.equal(await stored(page, key), before, `${name}: the stored save keeps its bytes`);
  assert.equal(host.puts.length, puts, `${name}: nothing is uploaded`);
}

async function rehearse(browser, { level, account }) {
  const name = `${account ? 'account' : 'guest'} below ${level}`;
  const key = account ? TOWN_KEY : GUEST_KEY;
  const errors = [];
  const profile = { ...playedProfile(level), schemaVersion: host.formats.old };
  // Progress the old build does not know was made by the new one; it cannot write it itself.
  const newer = level > 607;
  if (newer) profile.schemaVersion = host.formats.new;
  host.puts = [];
  host.town = {
    townId: TOWN,
    name: 'Juniper Bend',
    revision: 1,
    updatedAt: 1,
    isPublic: false,
    publicId: 'juniper',
    profile,
  };
  const device = async () => {
    const context = await browser.newContext({ locale: 'en-US' });
    context.setDefaultTimeout(60000);
    await context.addInitScript(preparePage, {
      webgl: false,
      account: account && {
        id: OWNER,
        email: 'mayor@example.test',
        towns: [{ id: TOWN, name: 'Juniper Bend', revision: 1, profile }],
      },
    });
    await context.addInitScript(
      ([k, value]) => value && (localStorage.getItem(k) ?? localStorage.setItem(k, value)),
      [GUEST_KEY, account ? null : JSON.stringify(profile)],
    );
    return context;
  };
  const uploaded = (after, tips, what = 'the upload') =>
    until(
      `${name}: ${what}`,
      () =>
        host.town.revision > after &&
        host.town.profile.schemaVersion === host.formats.new &&
        seen(host.town.profile, tips),
    );
  const records = (raw) => Object.keys(JSON.parse(raw).records).length;

  // A tab of the old build is open when the new one is deployed.
  host.live = 'old';
  const context = await device();
  let stale = await open(context, errors);
  await ready(stale);
  if (!newer) {
    assert.equal(await progressMade(stale, 'mine'), true, `${name}: the old build saves`);
    assert.equal(progress(await stored(stale, key)).schemaVersion, host.formats.old);
  }
  // A second device that will not update until later, with progress it could not upload yet.
  const elsewhere = account && !newer ? await device() : null;
  let other;
  if (elsewhere) {
    other = await open(elsewhere, errors);
    await ready(other);
    await elsewhere.setOffline(true);
    assert.equal(await progressMade(other, 'supplies'), true);
  }

  host.live = 'new';
  const page = await open(context, errors);
  const reopened = await movesHere(page, stale);
  const arrived = host.town.revision;
  assert.equal(await page.evaluate(`${campaign}.readOnly`), false);
  assert.equal(await progressMade(page, 'bonus'), true, `${name}: the new build saves`);
  const upgraded = await stored(page, key);
  assert.equal(
    progress(upgraded).schemaVersion,
    host.formats.new,
    `${name}: any save by the new build writes the new format`,
  );
  assert.equal(records(upgraded), level - 1);
  if (account) await uploaded(arrived, ['bonus']);

  // The stale tab takes the town back with the old code it still runs.
  if (reopened) {
    host.live = 'old';
    stale = await open(context, errors);
  }
  await takeOver(stale);
  host.live = 'new';
  await staysReadOnly(stale, key, `${name}, stale tab`);
  if (elsewhere) {
    await elsewhere.setOffline(false);
    await other.evaluate(() => window.dispatchEvent(new Event('online')));
    await until(
      `${name}: the other device to receive the newer save`,
      async () => JSON.parse(await stored(other, key)).schemaVersion === host.formats.new,
    );
    const kept = JSON.parse(await stored(other, key))._cloud.active.recovery;
    assert.ok(kept, `${name}: the other device points at a backup`);
    assert.ok(
      (await backups(other)).some((profile) => seen(profile, ['supplies'])),
      `${name}: that backup holds the progress the other device could not upload`,
    );
    await staysReadOnly(other, key, `${name}, other device`);
  }

  const closed = await movesHere(page, stale);
  if (!closed) await stale.close();
  console.log(`${name}: the stale tab ${closed ? 'had to be closed' : 'gave the town back'}`);

  // The code is rolled back. The new build may still be open somewhere: its upload is refused.
  // A puzzle is under way in it.
  const game = `window.stores().get('game')`;
  assert.equal(await page.evaluate(`${game}.startLevel(${level})`), true);
  for (let n = 0; n < 60; n++) {
    if (await page.evaluate(`!${game}.animationInProgress && !${game}.inputPaused`)) break;
    await page.keyboard.press('Escape');
    const play = page.locator('button.mine-play-button').first();
    if (await play.isVisible().catch(() => false)) await play.click().catch(() => {});
    await page.waitForTimeout(500);
  }
  await page.evaluate(`(async () => {
    const g = ${game};
    g.computeHintMove();
    const { swap } = g.hintMove;
    await g.resolveSwap(swap.aIndex, swap.bIndex);
  })()`);
  await page.waitForFunction(`${game}.moves > 0 && !${game}.animationInProgress`);
  const board = await boardOf(page);
  assert.ok(board.moves > 0, `${name}: a move is played`);
  const boardKept = (raw) => {
    const { state } = puzzle(raw) ?? {};
    return state?.runId === board.runId && state.moves === board.moves;
  };
  host.live = 'old';
  assert.equal(await progressMade(page, 'fusion'), true, `${name}: the open new tab still saves`);
  const refusedAt = host.town.revision;
  if (account)
    // The refusal is stored with the town, so nothing but the player's retry sends it again.
    await until(
      `${name}: the refused upload to be recorded`,
      async () =>
        host.puts.some(({ live, accepted }) => live === 'old' && !accepted) &&
        JSON.parse(await stored(page, key))._cloud.active.uploadError?.code ===
          'save_format_unsupported',
    );
  // Leaving the page is what stores the board; any later save would clear it again.
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await until(`${name}: the unfinished puzzle to be stored`, async () =>
    boardKept(await stored(page, key)),
  );
  const last = await stored(page, key);
  await page.close();
  stale = await open(context, errors);
  await ready(stale);
  const shown = await stale.locator('body').innerText();
  assert.ok(shown.includes(NEWER), `${name}: the player reads why nothing is saved`);
  if (process.env.PH_SHOTS)
    await stale.screenshot({
      path: `${process.env.PH_SHOTS}/${account ? 'account' : 'guest'}-${level}-old-build.png`,
    });
  await staysReadOnly(stale, key, `${name}, rolled back`);
  assert.deepEqual(progress(await stored(stale, key)), progress(last));
  // Closing the page stores the board once more, so only its clock may have moved.
  assert.deepEqual(
    puzzle(await stored(stale, key)).state,
    puzzle(last).state,
    `${name}: the unfinished puzzle is untouched`,
  );
  if (other) {
    await other.reload();
    await ready(other);
    await staysReadOnly(other, key, `${name}, other device after the rollback`);
  }

  // Rolling forward again gives the town back.
  host.live = 'new';
  await stale.reload();
  await ready(stale);
  assert.equal(await stale.evaluate(`${campaign}.readOnly`), false, `${name}: writable again`);
  assert.deepEqual(
    await boardOf(stale),
    board,
    `${name}: the unfinished puzzle is back on the board`,
  );
  await stale.evaluate(`window.stores().get('game').exitLevel()`);
  assert.equal(await progressMade(stale, 'powers'), true, `${name}: saving resumes`);
  const final = progress(await stored(stale, key));
  assert.deepEqual(final.records, progress(upgraded).records, `${name}: every record is kept`);
  const made = [...(newer ? [] : ['mine']), 'bonus', 'fusion', 'powers'];
  assert.ok(seen(final, made), `${name}: this device has everything played: ${final.seenTips}`);
  assert.equal(await stale.evaluate(`${campaign}.nextLevel`), level);
  if (account) {
    await stale.waitForTimeout(6000);
    assert.equal(host.town.revision, refusedAt, `${name}: a refused upload waits for the player`);
    await stale.getByRole('button', { name: 'Retry cloud saving', exact: true }).click();
    await uploaded(refusedAt, made, 'uploads to resume with everything played');
    assert.equal(Object.keys(host.town.profile.records).length, level - 1);
    console.log(`${name}: uploads resume with Retry cloud saving, nothing missing`);
  }
  for (const list of errors) assert.deepEqual(list, [], `${name}: page errors`);
  await context.close();
  await elsewhere?.close();
  console.log(`${name}: read-only in the old build, writable again in the new one`);
}

// The format a build writes, read from its own save.
async function formatOf(browser, build) {
  host.live = build;
  const context = await browser.newContext();
  context.setDefaultTimeout(120000);
  await context.addInitScript(preparePage, { webgl: false });
  const page = await context.newPage();
  await page.goto(`${ORIGIN}/play`);
  await ready(page);
  const { schemaVersion } = JSON.parse(await stored(page, GUEST_KEY));
  await context.close();
  return schemaVersion;
}

(async () => {
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
  const browser = await chromium.launch();
  try {
    host.formats = { old: await formatOf(browser, 'old'), new: await formatOf(browser, 'new') };
    assert.ok(host.formats.new > host.formats.old, 'The new build must write a newer format');
    console.log(`Old build writes format ${host.formats.old}, new build ${host.formats.new}`);
    for (const level of (process.env.PH_LEVELS || '300,640').split(',').map(Number))
      for (const account of [false, true]) await rehearse(browser, { level, account });
  } finally {
    await browser.close();
    server.close();
  }
  console.log('PASS: the older build changed and uploaded nothing; the newer one resumed.');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
