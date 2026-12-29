import { computed, inject, onScopeDispose, ref, watch } from 'vue';

// CloudRoot provides both: the first saves the open town and an unfinished puzzle and returns
// what a reload would still lose, or '', the second runs just before the page goes.
export const KEEP_PROGRESS = 'keepProgress';
export const BEFORE_RELOAD = 'beforeReload';
export const UNSAVED =
  'Your latest progress is not saved, and a reload would lose it. Free some storage space on this device, or reload anyway.';
export const UNSAVED_SESSION =
  'This session cannot be saved, and a reload would lose what you did in it.';
// App provides where the player is: the screen, the puzzle and what lies over them.
export const PLAYER_PLACE = 'playerPlace';
const CHECK_TIME = 8000;
// A second tap this soon after a warning appeared was meant for what stood there before.
const READING_TIME = 700;
// What every release of index.html and admin.html has, now and later: a game left open for
// months looks for it too. A hotel's sign-in or a maintenance page also answers, without it.
export const PAGE_MARKER = '<meta name="prospect-hollow-page"';
// One reload at a time, whichever notice asked for it.
const checking = ref(false);

// Asks for the very page a reload would, so an offline device or a server that is down keeps
// the game it has instead of getting the browser's error page.
async function pageAnswers(check) {
  const timer = setTimeout(() => check.abort(), CHECK_TIME);
  try {
    const page = await fetch(location.pathname + location.search, {
      cache: 'no-store',
      signal: check.signal,
    });
    return page.ok && (await page.text()).includes(PAGE_MARKER);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Loads the newest version without a notice, for a page that keeps nothing a reload would lose.
 * `ready` is asked once the page answered, right before it goes.
 */
export async function reloadForUpdate(ready) {
  if (!(await pageAnswers(new AbortController())) || !ready()) return false;
  location.reload();
  return true;
}

/**
 * The one way a notice reloads the page. It holds back, with the reason in `notice`, while
 * the page cannot be reached or while progress is not saved; the player can then reload
 * anyway. Show `notice` in place of the notice's own text, and `label` on the button. Bind
 * `checking` to its aria-disabled: disabling the button would drop the keyboard focus.
 *
 * A player who goes elsewhere during the check no longer waits for the reload, so it is
 * cancelled. `covered()` returns what the App does not know of and can hide the notice.
 */
export function usePageReload({ covered = () => false } = {}) {
  const keepProgress = inject(KEEP_PROGRESS, () => ''),
    beforeReload = inject(BEFORE_RELOAD, () => {}),
    place = inject(PLAYER_PLACE, () => []);
  const unreachable = ref(false),
    lost = ref('');
  let check = null,
    warnedAt = 0;
  // Its late answer then changes nothing.
  const cancel = () => {
    if (!check) return;
    check.abort();
    check = null;
    checking.value = false;
  };
  watch(() => [covered(), ...place()], cancel, { flush: 'sync' });
  const reconnected = () => {
    unreachable.value = false;
    window.removeEventListener('online', reconnected);
  };
  // A notice the player closed, or that the view replaced after all, reloads nothing.
  onScopeDispose(() => {
    cancel();
    if (unreachable.value) reconnected();
  });
  return {
    checking,
    notice: computed(() =>
      unreachable.value
        ? 'The game cannot be reached right now. Check your connection, then try again.'
        : lost.value,
    ),
    label: computed(() => (lost.value && !unreachable.value ? 'Reload anyway' : 'Reload the game')),
    async reload() {
      if (checking.value) return;
      const warned = lost.value && !unreachable.value;
      if (warned && performance.now() - warnedAt < READING_TIME) return;
      checking.value = true;
      const asked = (check = new AbortController());
      const answers = await pageAnswers(asked);
      if (check !== asked) return;
      check = null;
      checking.value = false;
      unreachable.value = !answers;
      if (!answers) return window.addEventListener('online', reconnected);
      lost.value = keepProgress();
      if (lost.value && !warned) {
        warnedAt = performance.now();
        return;
      }
      beforeReload();
      location.reload();
    },
  };
}
