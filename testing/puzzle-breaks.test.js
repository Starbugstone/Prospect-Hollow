import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { createPinia, setActivePinia } from 'pinia';
import { previewAllowed, previewSettings, setPreview } from '../src/services/puzzleBreaks';
import {
  BREAK_LIMITS,
  NOTICE_VERSION,
  createBreakRules,
  quietResult,
} from '../src/services/breakRules';
import { LOAD_LIMIT, NOTICE_SECONDS, createBreakSession } from '../src/services/breakSession';
import { ScriptedBreaks } from 'playgama-consent/pretend';
import { answerOnce, permit, refuse, requestBreak } from '../src/services/breakConsent';
import { previewBreaks } from '../src/services/breakPreview';
import { BREAK_NOTICE, breakMessages } from '../src/data/breakNotice';
import { PRIVACY_SECTIONS, PRIVACY_SUMMARY } from '../src/data/privacy';
import { BANDIT_EVENT } from '../src/data/town';
import { useCampaignStore } from '../src/stores/campaignStore';
import { createSaveFile } from '../src/services/saveTransfer';
import { addFrench, setLocale, t } from '../src/i18n';
import fr from '../src/components/breaks/fr.json';
import shared from '../src/i18n/fr.json';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const memory = (values = {}) => ({
  values,
  getItem: (key) => values[key] ?? null,
  setItem: (key, value) => (values[key] = String(value)),
  removeItem: (key) => delete values[key],
});
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

describe('Where ad breaks can run', () => {
  const production = {};
  it('allows only the pretend preview, on the exact preprod host or in development', () => {
    expect(previewAllowed(production, 'preprod.prospecthollow.starbugstone.com', false)).toBe(true);
    expect(previewAllowed({ DEV: true }, 'localhost', false)).toBe(true);
    for (const host of [
      'prospecthollow.starbugstone.com',
      'preprod.example.com',
      'preprod.prospecthollow.starbugstone.com.example.com',
      'localhost',
      '',
    ])
      expect(previewAllowed(production, host, false), host).toBe(false);
    expect(previewAllowed(production, 'preprod.prospecthollow.starbugstone.com', true)).toBe(false);
    expect(previewAllowed({ DEV: true }, 'localhost', true)).toBe(false);
  });

  it('is off until a tester turns the preview on, and off where it is not allowed', () => {
    const storage = memory();
    expect(previewSettings(storage, true)).toBe(null);
    setPreview({ outcome: 'none', everyPuzzle: true }, storage);
    expect(previewSettings(storage, true)).toEqual({ outcome: 'none', everyPuzzle: true });
    expect(previewSettings(storage, false)).toBe(null);
    expect(previewSettings(memory({ 'prospect-break-preview': '{"outcome":"live"}' }), true)).toBe(
      null,
    );
    expect(previewSettings(memory({ 'prospect-break-preview': 'not json' }), true)).toBe(null);
    setPreview(null, storage);
    expect(storage.values).toEqual({});
  });

  it('ships no advertising address, keeps the page policy closed and the notice truthful', () => {
    const sources = readdirSync(new URL('../src', import.meta.url), { recursive: true })
      .map(String)
      .filter((file) => /\.(js|vue)$/.test(file));
    for (const file of sources)
      expect(read(`src/${file}`), file).not.toMatch(/playgama\.com|pgAds|p_ec3f24d8/i);
    const policy = read('backend/public/.htaccess');
    expect(policy).toContain("default-src 'self'; script-src 'self';");
    expect(policy).toContain("connect-src 'self';");
    expect(policy).not.toContain('frame-src');
    // All must change in the release that turns real ads on (docs/ad-privacy.md).
    expect(PRIVACY_SUMMARY.join(' ')).toContain('No ads');
    const ads = PRIVACY_SECTIONS.find((section) => section.id === 'ads');
    expect(ads.paragraphs[0]).toContain('no real ads today');
  });

  it('prepares an ad host that runs nothing and that only the preprod game may frame', () => {
    const folder = 'deploy/ad-host-preprod';
    expect(readdirSync(new URL(`../${folder}`, import.meta.url)).sort()).toEqual([
      '.htaccess',
      'ads.txt',
      'index.html',
    ]);
    const rules = read(`${folder}/.htaccess`);
    expect(rules).toContain("default-src 'none';");
    expect(rules).toContain('frame-ancestors https://preprod.prospecthollow.starbugstone.com"');
    expect(rules).not.toMatch(/script-src|X-Frame-Options/);
    expect(read(`${folder}/index.html`)).not.toMatch(/<script|src=|href=/);
  });

  it('declares exactly the reviewed seller', () => {
    const lines = read('public/ads.txt')
      .split('\n')
      .filter((line) => line && !line.startsWith('#'));
    expect(lines).toEqual(['playgama.com, p_ec3f24d8-b7b1-4f3d-940e-56b2b819d71d, DIRECT']);
    expect(read('deploy/ad-host-preprod/ads.txt')).toBe(read('public/ads.txt'));
  });

  it('is written in both languages, without asking anyone to watch', () => {
    const files = readdirSync(new URL('../src/components/breaks', import.meta.url))
      .filter((file) => file.endsWith('.vue'))
      .map((file) => `src/components/breaks/${file}`);
    const literals = files.flatMap((file) =>
      [...read(file).matchAll(/'((?:[^'\\]|\\.)*)'/g)]
        .map((match) => match[1])
        .filter((text) => /^[A-Z].*[ .a-z]/.test(text) && !/^(Escape)$/.test(text)),
    );
    const messages = [...breakMessages(), ...literals];
    const french = { ...shared, ...fr };
    expect(messages.length).toBeGreaterThan(20);
    expect(messages.filter((message) => !french[message])).toEqual([]);
    // Google's publisher policies ban asking for views, "support us" included.
    const asks = /support|watch|soutenir|soutenez|regarde/i;
    for (const message of messages) {
      expect(message).not.toMatch(asks);
      expect(french[message]).not.toMatch(asks);
    }
    expect(BREAK_NOTICE.join(' ')).toContain('Playgama and its partners');
  });

  it('brings its French text along instead of adding it to every first download', () => {
    expect(Object.keys(fr).filter((message) => Object.hasOwn(shared, message))).toEqual([]);
    setLocale('fr');
    try {
      addFrench(fr);
      expect(t('Ad break in {seconds} s', { seconds: 5 })).toBe('Pause publicitaire dans 5 s');
      expect(t('Settings')).toBe(shared.Settings);
      expect(t('Not translated')).toBe('Not translated');
    } finally {
      setLocale('en');
    }
  });
});

describe('Which results screens are quiet', () => {
  let campaign;
  beforeEach(() => {
    vi.stubGlobal('localStorage', memory());
    setActivePinia(createPinia());
    campaign = useCampaignStore();
    campaign.records = Object.fromEntries(
      Array.from({ length: 13 }, (_, index) => [index + 1, { score: 1, stars: 1 }]),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('starts after the tutorial levels', () => {
    expect(quietResult(campaign)).toBe(true);
    delete campaign.records[13];
    expect(quietResult(campaign)).toBe(false);
  });

  it('gives way to everything that waits for the player', () => {
    const { town } = campaign;
    const busy = [
      () => (campaign.readOnly = true),
      () => (campaign.lastChapterReward = { chapter: 3, gift: {} }),
      () => (campaign.town = { ...town, transition: { pending: true } }),
      () => (campaign.town = { ...town, presentations: { 'railway-opening': 'pending' } }),
      () => (campaign.town = { ...town, events: { [BANDIT_EVENT]: { id: 1, seen: false } } }),
      () =>
        (campaign.town = {
          ...town,
          projects: { saloon: { id: 'saloon', stage: 1, wins: 99 } },
        }),
      // A bandit raid due on this win starts when the player returns to the village.
      () =>
        (campaign.town = {
          ...town,
          buildings: { ...town.buildings, home: 1, well: 1, farm: 1 },
          completedRuns: 40,
          nextRaidRun: 40,
        }),
    ];
    for (const [index, apply] of busy.entries()) {
      campaign.$patch((state) => {
        state.readOnly = false;
        state.lastChapterReward = null;
        state.town = town;
      });
      expect(quietResult(campaign)).toBe(true);
      apply();
      expect(quietResult(campaign), `case ${index}`).toBe(false);
    }
  });

  it('keeps every choice and count out of the save and the backup file', () => {
    const before = createSaveFile(campaign.profile());
    const rules = createBreakRules({ scope: 'preview' });
    rules.choose('timed');
    rules.countResult();
    rules.recordShown();
    rules.snooze();
    const after = createSaveFile(campaign.profile());
    expect(JSON.parse(after).profile ?? after).toEqual(JSON.parse(before).profile ?? before);
    expect(JSON.stringify(campaign.profile())).not.toContain('prospect-break');
  });
});

describe('Choice and pacing', () => {
  let at, storage;
  const rules = (options) =>
    createBreakRules({ scope: 'test', storage: () => storage, now: () => at, ...options });
  beforeEach(() => {
    at = Date.parse('2026-12-23T12:00:00Z');
    storage = memory();
  });

  it('starts unanswered, keeps a choice for six months and never asks again after a refusal', () => {
    const first = rules();
    expect(first.choice.value).toBe('unset');
    expect(first.choose('timed')).toBe(true);
    at += 180 * DAY - 1;
    expect(rules().choice.value).toBe('timed');
    at += 1;
    expect(rules().choice.value).toBe('unset');
    rules().choose('off');
    at += 1000 * DAY;
    expect(rules().choice.value).toBe('off');
  });

  it('drops agreement to an older notice or from a clock set ahead', () => {
    const save = (value) => (storage.values['prospect-break-choice-test'] = JSON.stringify(value));
    save({ choice: 'timed', at, notice: NOTICE_VERSION - 1 });
    expect(rules().choice.value).toBe('unset');
    save({ choice: 'timed', at: at + DAY, notice: NOTICE_VERSION });
    expect(rules().choice.value).toBe('unset');
    save({ choice: 'yes', at, notice: NOTICE_VERSION });
    expect(rules().choice.value).toBe('unset');
  });

  it('never reads agreement to the preview as agreement to anything else', () => {
    rules({ scope: 'preview' }).choose('timed');
    expect(rules({ scope: 'live' }).choice.value).toBe('unset');
  });

  it('stays off when the browser cannot keep the choice or the count', () => {
    storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('full');
      },
    };
    const blocked = rules();
    expect(blocked.choose('timed')).toBe(false);
    expect(blocked.choice.value).toBe('off');
    expect(blocked.recordShown()).toBe(false);
  });

  it('never lets an old agreement return when a withdrawal cannot be saved', () => {
    rules().choose('timed');
    const save = storage.setItem;
    storage.setItem = () => {
      throw new Error('full');
    };
    storage.removeItem = (key) => delete storage.values[key];
    const cleared = rules();
    expect(cleared.choose('off')).toBe(false);
    expect(cleared.refresh()).toBe('off');
    expect(rules().choice.value).toBe('unset');

    // A browser that refuses even to remove it: this page still holds the refusal.
    storage.setItem = save;
    rules().choose('timed');
    storage.setItem = storage.removeItem = () => {
      throw new Error('read only');
    };
    const held = rules();
    expect(held.choice.value).toBe('timed');
    expect(held.choose('off')).toBe(false);
    expect(held.refresh()).toBe('off');
    storage.setItem = save;
    expect(held.choose('ask')).toBe(true);
    expect(held.refresh()).toBe('ask');
  });

  it('follows a withdrawal or cleared site data from another tab', () => {
    const target = new EventTarget();
    const event = (key) => Object.assign(new Event('storage'), { key });
    const here = rules(),
      there = rules();
    here.choose('timed');
    there.refresh();
    const stop = here.watchOtherTabs(target);
    there.choose('off');
    // Counting here after the withdrawal there must not bring the agreement back.
    here.recordShown();
    target.dispatchEvent(event('prospect-break-choice-test'));
    expect(here.choice.value).toBe('off');
    here.choose('ask');
    storage.values = {};
    storage.getItem = () => null;
    target.dispatchEvent(event(null));
    expect(here.choice.value).toBe('unset');
    stop();
  });

  it('takes every third quiet result, counted from the start of each visit', () => {
    const visit = rules();
    expect(Array.from({ length: 7 }, () => visit.countResult())).toEqual([
      false,
      false,
      true,
      false,
      false,
      true,
      false,
    ]);
    expect(rules().countResult()).toBe(false);
  });

  it('spaces ads by 12 minutes, two a visit, four a day, and rests after a skip', () => {
    let visit = rules();
    expect(visit.paceAllows()).toBe(true);
    visit.recordShown();
    at += BREAK_LIMITS.gap - 1;
    expect(visit.paceAllows()).toBe(false);
    at += 1;
    expect(visit.paceAllows()).toBe(true);
    visit.recordShown();
    at += DAY / 24;
    expect(visit.paceAllows()).toBe(false);
    visit = rules();
    expect(visit.paceAllows()).toBe(true);
    visit.recordShown();
    at += BREAK_LIMITS.gap;
    visit.recordShown();
    at += BREAK_LIMITS.gap;
    expect(rules().paceAllows()).toBe(false);
    at += DAY;
    visit = rules();
    expect(visit.paceAllows()).toBe(true);
    visit.snooze();
    at += BREAK_LIMITS.snooze - 1;
    expect(rules().paceAllows()).toBe(false);
    at += 1;
    expect(rules().paceAllows()).toBe(true);
  });

  it('recovers when the clock was ahead and moved back', () => {
    at += 400 * DAY;
    rules().recordShown();
    rules().snooze();
    at -= 400 * DAY;
    expect(rules().paceAllows()).toBe(false);
    at += BREAK_LIMITS.snooze;
    expect(rules().paceAllows()).toBe(true);
    storage.values['prospect-break-pace-test'] = 'broken';
    expect(rules().paceAllows()).toBe(true);
  });
});

describe('The choice and the consent window', () => {
  let storage, rules, breaks;
  beforeEach(() => {
    storage = memory();
    rules = createBreakRules({ scope: 'test', storage: () => storage });
    breaks = new ScriptedBreaks();
  });

  it('names one permission: the same for On and Ask each time, new after every refusal', () => {
    expect(rules.yes()).toBe(null);
    rules.choose('timed');
    const first = rules.yes();
    rules.choose('ask');
    expect(rules.yes()).toBe(first);
    rules.choose('off');
    expect(rules.yes()).toBe(null);
    rules.choose('timed');
    expect(rules.yes()).not.toBe(first);
    storage.values['prospect-break-choice-test'] = JSON.stringify({
      ...JSON.parse(storage.values['prospect-break-choice-test']),
      yes: undefined,
    });
    expect(rules.refresh()).toBe('unset');
  });

  it('asks the platform only after a yes, and never contacts it for a first refusal', () => {
    refuse(rules, breaks);
    expect([breaks.confirms, breaks.forgets]).toEqual([0, 0]);
    expect(rules.choice.value).toBe('off');
  });

  it('allows ads only on a clear grant, and clears the platform after anything else', async () => {
    expect(await permit(rules, breaks, 'timed')).toBe(true);
    expect(rules.choice.value).toBe('timed');
    refuse(rules, breaks);
    expect(breaks.forgets).toBe(1);
    for (const reply of ['refused', 'none', 'asking', 'pending']) {
      breaks.reply = reply;
      expect(await permit(rules, breaks, 'ask'), reply).toBe(false);
      expect(rules.choice.value, reply).toBe('off');
    }
    expect(breaks.forgets).toBe(5);
  });

  it('leaves the answer of another tab alone, and is Off when the screen goes', async () => {
    breaks.reply = null;
    const other = createBreakRules({ scope: 'test', storage: () => storage });
    const asked = permit(rules, breaks, 'timed');
    other.choose('off');
    other.choose('ask');
    breaks.answer('refused');
    expect(await asked).toBe(false);
    expect(rules.refresh()).toBe('ask');
    const leaving = new AbortController();
    const left = permit(rules, breaks, 'timed', leaving.signal);
    leaving.abort();
    expect(await left).toBe(false);
    expect(rules.refresh()).toBe('off');
  });

  it('closes the window as soon as another tab answers', async () => {
    breaks.reply = null;
    const asked = permit(rules, breaks, 'timed');
    createBreakRules({ scope: 'test', storage: () => storage }).choose('off');
    rules.refresh();
    expect(breaks.consent).toBe('none');
    expect(await asked).toBe(false);
    expect(rules.choice.value).toBe('off');
  });

  it('is Off while the window is open, and after a reload there', async () => {
    breaks.reply = null;
    const asked = permit(rules, breaks, 'timed');
    const waiting = rules.yes();
    expect(rules.choice.value).toBe('off');
    const reloaded = createBreakRules({ scope: 'test', storage: () => storage });
    expect(reloaded.choice.value).toBe('off');
    breaks.answer('granted');
    expect(await asked).toBe(true);
    expect([rules.choice.value, rules.yes()]).toEqual(['timed', waiting]);
    // One left unanswered is never continued: the next yes is a new one.
    const first = rules.propose('ask');
    expect(first).toBe(waiting);
    expect(rules.propose('ask')).not.toBe(first);
  });

  it('never asks again after a question left open, whatever the clock says', () => {
    let time = 1e12;
    rules = createBreakRules({ scope: 'test', storage: () => storage, now: () => time });
    rules.propose('timed');
    for (const moved of [-1000, 200 * 24 * 60 * 60 * 1000]) {
      time = 1e12 + moved;
      expect(rules.refresh()).toBe('off');
    }
  });

  it('asks once, in whichever tab answers first', async () => {
    const other = createBreakRules({ scope: 'test', storage: () => storage });
    expect(await answerOnce(other, breaks, 'off')).toBe(false);
    expect(await answerOnce(rules, breaks, 'timed')).toBe(false);
    expect([breaks.confirms, rules.choice.value]).toEqual([0, 'off']);
    await permit(other, breaks, 'ask');
    expect(await answerOnce(rules, breaks, 'timed')).toBe(true);
    expect([breaks.confirms, rules.choice.value]).toEqual([1, 'ask']);
    expect(await answerOnce(rules, breaks, 'off')).toBe(false);
    expect(other.refresh()).toBe('off');
  });

  it('lasts 180 days from the first yes, whatever is changed in between', async () => {
    const day = 24 * 60 * 60 * 1000;
    let time = 1e12;
    rules = createBreakRules({ scope: 'test', storage: () => storage, now: () => time });
    await permit(rules, breaks, 'timed');
    time += 179 * day;
    expect(await permit(rules, breaks, 'ask')).toBe(true);
    expect(rules.refresh()).toBe('ask');
    time += day;
    expect(rules.refresh()).toBe('unset');
  });

  it('asks nobody when the browser cannot keep the yes', async () => {
    storage.setItem = () => {
      throw new Error('full');
    };
    expect(await permit(rules, breaks, 'timed')).toBe(false);
    expect(breaks.confirms).toBe(0);
  });

  it('turns itself off when the platform no longer holds the consent, not for lack of an ad', async () => {
    const ask = async (consent, end = 'none', signal = new AbortController().signal) => {
      const answer = requestBreak(rules, breaks, { signal });
      breaks.consent = consent;
      breaks.requests.at(-1)[end]();
      return answer;
    };
    await permit(rules, breaks, 'timed');
    expect(await ask('granted')).toBe(null);
    expect(await ask('granted', 'fill')).toHaveProperty('show');
    expect(await ask('asking', 'none', AbortSignal.abort())).toBe(null);
    expect(rules.choice.value).toBe('timed');
    expect(await ask('asking')).toBe(null);
    expect(rules.choice.value).toBe('off');
  });

  it('stays Off when the browser keeps the choice but not the consent', async () => {
    const { setItem } = storage;
    storage.setItem = (key, value) => {
      if (key.includes('consent')) throw new Error('full');
      setItem.call(storage, key, value);
    };
    vi.stubGlobal('localStorage', storage);
    // Only as much of a page as the pretend window needs, where Accept is always pressed.
    const element = () => {
      const heard = {};
      return {
        style: {},
        setAttribute() {},
        append() {},
        remove() {},
        addEventListener: (type, listener) => (heard[type] = listener),
        close: () => heard.close(),
        press: () => heard.click(),
      };
    };
    const made = [];
    vi.stubGlobal('document', {
      createElement: () => made[made.push(element()) - 1],
      body: { append: (dialog) => (dialog.showModal = () => made.at(-1).press()) },
    });
    try {
      expect(await permit(rules, previewBreaks('fill', rules), 'timed')).toBe(false);
      expect(rules.choice.value).toBe('off');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('gives the preview no ad without its own consent', async () => {
    vi.stubGlobal('localStorage', storage);
    try {
      rules.choose('timed');
      const pretend = previewBreaks('fill', rules);
      const { signal } = new AbortController();
      expect(await pretend.request({ signal })).toBe(null);
      expect(pretend.consent).toBe('asking');
      storage.setItem('prospect-break-consent-preview', `${rules.yes()} granted`);
      expect(await pretend.request({ signal })).toHaveProperty('show');
      refuse(rules, pretend);
      expect(storage.getItem('prospect-break-consent-preview')).toBe(null);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// Ends of a request: an ad that stays until aborted, none, a failure, and one far too late.
const DELAYS = { shown: 400, slow: 60_000, empty: 400, error: 400 };
const provider =
  (outcome) =>
  ({ signal }) =>
    new Promise((resolve, reject) => {
      const aborted = new Promise((done) => signal.addEventListener('abort', () => done(null)));
      aborted.then(resolve);
      setTimeout(() => {
        if (outcome === 'error') reject(new Error('Failed'));
        else resolve(outcome === 'empty' ? null : { show: () => aborted });
      }, DELAYS[outcome]);
    });

describe('One break', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup({ timed = true, allowed = () => true, outcome = 'shown', opens = true } = {}) {
    const log = [];
    let signal;
    const request = provider(outcome);
    const session = createBreakSession({
      timed,
      request: (options) => {
        log.push('request');
        signal = options.signal;
        return request(options);
      },
      mayOpen: allowed,
      onState: (state) => log.push(state),
      onSkip: () => log.push('skip'),
      onOpen: () => {
        log.push('open');
        return opens;
      },
    });
    return { log, session, aborted: () => signal?.aborted };
  }

  it('gives notice, asks for one ad and shows it until it is closed', async () => {
    const { log, session, aborted } = setup();
    session.start();
    await vi.advanceTimersByTimeAsync(NOTICE_SECONDS * 1000 - 1);
    expect(log).toEqual(['notice']);
    await vi.advanceTimersByTimeAsync(1 + 400);
    expect(log).toEqual(['notice', 'loading', 'request', 'open', 'showing']);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(session.state()).toBe('showing');
    session.end();
    expect(session.state()).toBe('done');
    expect(aborted()).toBe(true);
    await vi.runAllTimersAsync();
    expect(log.filter((entry) => entry === 'done')).toHaveLength(1);
  });

  it('waits for the player for as long as it takes when it asks each time', async () => {
    const { log, session } = setup({ timed: false });
    session.start();
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(log).toEqual(['notice']);
    session.proceed();
    await vi.advanceTimersByTimeAsync(400);
    expect(session.state()).toBe('showing');
  });

  it.each(['empty', 'error', 'slow'])('returns quietly to the results: %s', async (outcome) => {
    const { log, session, aborted } = setup({ outcome });
    session.start();
    await vi.advanceTimersByTimeAsync(NOTICE_SECONDS * 1000 + LOAD_LIMIT);
    expect(log).toEqual(['notice', 'loading', 'request', 'done']);
    expect(aborted()).toBe(true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(log).toHaveLength(4);
  });

  it('never opens an ad it cannot count', async () => {
    const { log, session } = setup({ opens: false });
    session.start();
    await vi.advanceTimersByTimeAsync(NOTICE_SECONDS * 1000 + LOAD_LIMIT);
    expect(log).toEqual(['notice', 'loading', 'request', 'open', 'done']);
  });

  // Every order of six events, four deep, with time passing between them.
  it('holds its invariants in every order of events', async () => {
    const EVENTS = ['proceed', 'skip', 'end', 'forbid', 'second', 'long'];
    const orders = EVENTS.flatMap((a) =>
      EVENTS.flatMap((b) => EVENTS.flatMap((c) => EVENTS.map((d) => [a, b, c, d]))),
    );
    for (const outcome of ['shown', 'empty', 'error', 'slow'])
      for (const timed of [true, false])
        for (const order of orders) {
          let allowed = true;
          const { log, session, aborted } = setup({ outcome, timed, allowed: () => allowed });
          const name = `${outcome} ${timed} ${order}`;
          session.start();
          for (const event of order) {
            const before = session.state();
            const opened = log.includes('open');
            if (event === 'forbid') allowed = false;
            else if (event === 'second') await vi.advanceTimersByTimeAsync(1000);
            else if (event === 'long') await vi.advanceTimersByTimeAsync(9000);
            else {
              session[event]();
              await vi.advanceTimersByTimeAsync(0);
            }
            if (!opened && log.includes('open')) expect(allowed, name).toBe(true);
            if (before === 'done') expect(session.state(), name).toBe('done');
          }
          session.end();
          await vi.advanceTimersByTimeAsync(120_000);
          expect(log.at(-1), name).toBe('done');
          for (const once of ['request', 'open', 'showing', 'skip', 'done'])
            expect(log.filter((entry) => entry === once).length, name).toBeLessThanOrEqual(1);
          if (log.includes('request')) expect(aborted(), name).toBe(true);
          if (log.includes('skip')) expect(log, name).not.toContain('open');
        }
  });
});
