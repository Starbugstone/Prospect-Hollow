import { accountRequest, request } from './cloudProfile';
import { recoveryStore } from './recoveryStore';
import { downloadSaveFile } from './saveTransfer';
import { privacyUrl } from './appRoute';
import { userAgentParts } from './userAgent';
import { t } from '../i18n';

// The contact address an admin set for privacy requests, or null; no account needed.
export const loadPrivacyContact = async () =>
  (await request('privacy', undefined, 'GET', true)).contact ?? null;
// The account overview: counts and the latest connection the server keeps.
// The email and IP addresses stay out of it: no screen shows them (players stream), only
// the data download.
export async function loadDataSummary(account) {
  const { email, pendingEmail, lastIp, ...summary } = await accountRequest(account, 'account/data');
  return { ...summary, emailChangePending: !!pendingEmail, lastIpKept: !!lastIp };
}
// Mails a link to the new address; the account keeps its email until the link is opened.
export const requestEmailChange = (account, email) =>
  accountRequest(account, 'account/email', { email });
// The link proves the new address, so it is confirmed with or without a session here.
export const confirmEmailChange = (token) =>
  request('account/email/confirm', { token }, 'POST', true);

// "Firefox on Windows" for the last connection, so players recognise their own device.
export function describeBrowser(agent) {
  if (!agent) return '';
  const { browser, system } = userAgentParts(agent);
  if (browser && system) return t('{browser} on {system}', { browser, system });
  return browser ?? system ?? agent.slice(0, 60);
}

export const dataFileName = (kind, now = new Date()) =>
  `prospect-hollow-${kind}-${now.toISOString().slice(0, 10)}.json`;

// A readable header for every downloaded data file.
const about = (scope) => ({
  game: 'Prospect Hollow',
  contents: t(scope),
  privacyNotice: privacyUrl(),
});

// Everything the server keeps about the signed-in account.
export async function downloadAccountData(account, now = new Date()) {
  const data = await accountRequest(account, 'account/export');
  downloadSaveFile(
    JSON.stringify(
      {
        about: about(
          'Everything Prospect Hollow keeps about your account: your email address, your towns, their earlier saves and the cloud saves the game refused, your public profile, your last connection, the towns you visited and your distinctions.',
        ),
        ...data,
      },
      null,
      2,
    ),
    dataFileName('account-data', now),
  );
}

const readable = (value) => {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

// The game's browser storage and local backups, which never leave the device.
export async function collectDeviceData({
  storage = globalThis.localStorage,
  recoveries = recoveryStore,
  now = new Date(),
} = {}) {
  const browserStorage = {};
  for (let index = 0; index < (storage?.length ?? 0); index++) {
    const key = storage.key(index);
    browserStorage[key] = readable(storage.getItem(key));
  }
  let localBackups;
  try {
    localBackups = await recoveries.all();
  } catch {
    localBackups = { unavailable: true };
  }
  return {
    about: about(
      'What Prospect Hollow keeps in this browser: your saved towns, settings and local backups. It never leaves this device unless you sign in.',
    ),
    exportedAt: now.toISOString(),
    browserStorage,
    localBackups,
  };
}

export async function downloadDeviceData(options = {}) {
  const data = await collectDeviceData(options);
  downloadSaveFile(
    JSON.stringify(data, null, 2),
    dataFileName('device-data', new Date(data.exportedAt)),
  );
}
