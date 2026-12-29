// Shared by the journeys that play the packaged game against the real API of
// scripts/verify-gameplay.sh: its published address, a mailbox for sign-in links, and the
// free first building that tells one save from another.
const assert = require('node:assert/strict');
const net = require('node:net');
const { closeTownPanel } = require('./helpers.cjs');

const ORIGIN = process.env.PH_BACKEND_ORIGIN;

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
    async nextLink(email) {
      const mail = await until('a sign-in email', () => mails.shift());
      assert.match(mail, new RegExp(`^To: ${email}`, 'm'));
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

// A device is `{ name, page }`.
const freeBuild = ({ page }) => page.getByRole('button', { name: 'Build for free', exact: true });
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

module.exports = { ORIGIN, forwardOrigin, freeBuild, offersFreeWell, openMailbox, until };
