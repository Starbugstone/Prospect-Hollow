import { ref } from 'vue';
import { TUTORIAL_PUZZLE_LIMIT, villageTutorial } from '../data/guidance';
import { pendingPresentation } from '../data/townPresentations';
import { BANDIT_EVENT } from '../data/town';
import { AREA_BY_ID, monumentWork } from '../data/townLandmarks';
import { constructionReady, raidReady } from '../game/town/TownRules';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const BREAK_LIMITS = Object.freeze({
  resultsBetween: 3,
  gap: 12 * MINUTE,
  perVisit: 2,
  perDay: 4,
  snooze: 30 * MINUTE,
  choiceLasts: 180 * DAY,
});
// Raise this when the disclosure or its partners change: earlier agreement then lapses.
export const NOTICE_VERSION = 1;
export const BREAK_CHOICES = Object.freeze(['off', 'timed', 'ask']);

// Past the tutorial, with nothing waiting for the player in the village or on this screen.
export function quietResult(campaign) {
  const { town } = campaign;
  return (
    !campaign.readOnly &&
    campaign.completedCount > TUTORIAL_PUZZLE_LIMIT &&
    !villageTutorial(campaign) &&
    !campaign.lastChapterReward &&
    !Object.values(town.projects).some(constructionReady) &&
    !Object.keys(town.personalisation?.construction ?? {}).some(
      (id) => monumentWork(town, AREA_BY_ID[id])?.ready,
    ) &&
    !town.transition?.pending &&
    !pendingPresentation(town) &&
    !raidReady(town) &&
    (!town.events?.[BANDIT_EVENT] || !!town.events[BANDIT_EVENT].seen)
  );
}

const read = (storage, key) => {
  try {
    return JSON.parse(storage()?.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};
// Reports whether the value was really kept: without that, breaks stay off.
const write = (storage, key, value) => {
  try {
    const text = JSON.stringify(value);
    storage().setItem(key, text);
    return storage().getItem(key) === text;
  } catch {
    return false;
  }
};

/**
 * The player's choice and the pacing of breaks, on this device only: never in a save, its
 * backup file or cloud sync. `scope` keeps the preview apart, so agreeing to a pretend ad can
 * never count as agreeing to a real one. The choice and the pace have separate keys, so
 * a tab that updates the pace cannot restore a choice another tab withdrew.
 */
export function createBreakRules({
  scope,
  storage = () => globalThis.localStorage,
  now = Date.now,
  limits = BREAK_LIMITS,
}) {
  const choiceKey = `prospect-break-choice-${scope}`;
  const paceKey = `prospect-break-pace-${scope}`;
  // This visit's counters start again with the page, so a new visit always opens quietly.
  let results = 0;
  let shownHere = 0;
  // Set while the browser refuses to keep a choice: an older agreement still in storage
  // must not come back.
  let blocked = false;

  // 'unset' may be asked once; a refusal is never asked again. `yes` names a permission
  // still in force: the same for On and Ask each time, and new after every refusal. One that
  // still waits for the consent window has its name but counts as Off, even after a reload.
  function readAnswer() {
    if (blocked) return { choice: 'off', yes: null };
    const saved = read(storage, choiceKey);
    if (saved?.choice === 'off') return { choice: 'off', yes: null };
    const age = now() - saved?.at;
    return BREAK_CHOICES.includes(saved?.choice) &&
      typeof saved.yes === 'string' &&
      saved.notice === NOTICE_VERSION &&
      age >= 0 &&
      age < limits.choiceLasts
      ? { ...saved, choice: saved.waiting ? 'off' : saved.choice }
      : // A question left without an answer was asked all the same.
        { choice: saved?.waiting ? 'off' : 'unset', yes: null };
  }
  const yes = () => readAnswer().yes;
  const choice = ref('unset');
  // The permission as last read here, to follow a withdrawal made in another tab.
  const standing = ref(null);
  function refresh() {
    const answer = readAnswer();
    standing.value = answer.yes;
    return (choice.value = answer.choice);
  }
  refresh();

  function save(answer) {
    blocked = !write(storage, choiceKey, answer);
    if (blocked)
      try {
        storage().removeItem(choiceKey);
      } catch {
        // Then only this page can hold the refusal, and the caller says so.
      }
    refresh();
    return !blocked;
  }
  // A permission keeps its first date, so changing between On and Ask each time never
  // makes it last longer.
  const allowed = (next, { yes: id, at } = {}) => ({
    choice: next,
    at: id ? at : now(),
    notice: NOTICE_VERSION,
    yes: id ?? crypto.randomUUID(),
  });

  // Times from a clock set ahead are stored again as now, so they always run out.
  function readPace() {
    const saved = read(storage, paceKey);
    const at = now();
    const times = Array.isArray(saved?.shown) ? saved.shown.filter(Number.isFinite) : [];
    const until = Number(saved?.quietUntil) || 0;
    const pace = {
      shown: times.map((time) => Math.min(time, at)).filter((time) => at - time < DAY),
      quietUntil: Math.min(until, at + limits.snooze),
    };
    if (pace.quietUntil < until || times.some((time) => time > at)) write(storage, paceKey, pace);
    return pace;
  }

  return {
    choice,
    refresh,
    yes,
    standing,
    // Reports whether the choice will last. One that cannot be kept means no ads, and
    // takes any earlier agreement with it.
    choose(next) {
      if (!BREAK_CHOICES.includes(next)) return false;
      return save(next === 'off' ? { choice: next } : allowed(next, readAnswer()));
    },
    // Names the permission the consent window is about to be asked for, or null when it
    // cannot be kept. It counts as Off until `choose` confirms it.
    propose(next) {
      const answer = readAnswer();
      const inForce = answer.waiting ? undefined : answer;
      return save({ ...allowed(next, inForce), waiting: true }) ? yes() : null;
    },
    // Counts a quiet result and says whether it is this one's turn.
    countResult() {
      results++;
      return results % limits.resultsBetween === 0;
    },
    paceAllows() {
      const { shown, quietUntil } = readPace();
      const last = Math.max(0, ...shown);
      return (
        shownHere < limits.perVisit &&
        shown.length < limits.perDay &&
        now() - last >= limits.gap &&
        now() >= quietUntil
      );
    },
    // Both report whether the pace was kept; a break that cannot be counted never opens.
    recordShown() {
      shownHere++;
      const pace = readPace();
      return write(storage, paceKey, { ...pace, shown: [...pace.shown, now()] });
    },
    snooze() {
      return write(storage, paceKey, { ...readPace(), quietUntil: now() + limits.snooze });
    },
    // A choice made in another tab, or cleared site data (a null key).
    watchOtherTabs(target = globalThis) {
      const changed = (event) => {
        if (event.key === choiceKey || event.key === null) refresh();
      };
      target.addEventListener('storage', changed);
      return () => target.removeEventListener('storage', changed);
    },
  };
}

let previewRules;
export const breakRules = () => (previewRules ??= createBreakRules({ scope: 'preview' }));
