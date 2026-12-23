import { ref } from 'vue';
import { TUTORIAL_PUZZLE_LIMIT, villageTutorial } from '../data/guidance';
import { pendingPresentation } from '../data/townPresentations';
import { BANDIT_EVENT } from '../data/town';
import { AREA_BY_ID, monumentWork } from '../data/townLandmarks';
import { constructionReady } from '../game/town/TownRules';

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
 * The player's choice and the pacing of breaks, on this device only: never in a save, an
 * export or cloud sync. `scope` keeps the preview apart, so agreeing to a pretend ad can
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

  // 'unset' may be asked once; a refusal is never asked again.
  function readChoice() {
    const saved = read(storage, choiceKey);
    if (!BREAK_CHOICES.includes(saved?.choice)) return 'unset';
    if (saved.choice === 'off') return 'off';
    const age = now() - saved.at;
    return saved.notice === NOTICE_VERSION && age >= 0 && age < limits.choiceLasts
      ? saved.choice
      : 'unset';
  }
  const choice = ref(readChoice());
  const refresh = () => (choice.value = readChoice());

  // Stored times from a clock set ahead count as now, so they always run out.
  function readPace() {
    const saved = read(storage, paceKey);
    const at = now();
    const times = Array.isArray(saved?.shown) ? saved.shown.filter(Number.isFinite) : [];
    return {
      shown: times.map((time) => Math.min(time, at)).filter((time) => at - time < DAY),
      quietUntil: Math.min(Number(saved?.quietUntil) || 0, at + limits.snooze),
    };
  }

  return {
    choice,
    refresh,
    choose(next) {
      if (!BREAK_CHOICES.includes(next)) return false;
      const kept = write(storage, choiceKey, { choice: next, at: now(), notice: NOTICE_VERSION });
      // A refusal holds for this page even when the browser cannot keep it.
      choice.value = kept || next === 'off' ? next : 'off';
      return kept;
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
