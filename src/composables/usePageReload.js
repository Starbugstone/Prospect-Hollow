import { computed, inject, onScopeDispose, ref } from 'vue';

// CloudRoot provides it: saves the open town and tells whether everything is stored.
export const KEEP_PROGRESS = 'keepProgress';
const CHECK_TIME = 8000;

// Asks for the very page a reload would, so an offline device or a server that is down keeps
// the game it has instead of getting the browser's error page.
async function pageAnswers() {
  try {
    const page = await fetch(location.pathname + location.search, {
      cache: 'no-store',
      signal: AbortSignal.timeout(CHECK_TIME),
    });
    return page.ok;
  } catch {
    return false;
  }
}

/**
 * The one way a notice reloads the page. It holds back, with the reason in `notice`, while
 * the page cannot be reached or while progress is not saved; the player can then reload
 * anyway. Show `notice` in place of the notice's own text, and `label` on the button.
 */
export function usePageReload() {
  const keepProgress = inject(KEEP_PROGRESS, () => true);
  const checking = ref(false),
    unreachable = ref(false),
    unsaved = ref(false);
  const reconnected = () => {
    unreachable.value = false;
    window.removeEventListener('online', reconnected);
  };
  onScopeDispose(() => unreachable.value && reconnected());
  return {
    checking,
    notice: computed(() =>
      unreachable.value
        ? 'The game cannot be reached right now. Check your connection, then try again.'
        : unsaved.value
          ? 'Your latest progress is not saved, and a reload would lose it. Free some storage space on this device, or reload anyway.'
          : '',
    ),
    label: computed(() =>
      unsaved.value && !unreachable.value ? 'Reload anyway' : 'Reload the game',
    ),
    async reload() {
      if (checking.value) return;
      checking.value = true;
      const accepted = unsaved.value && !unreachable.value;
      unreachable.value = !(await pageAnswers());
      checking.value = false;
      if (unreachable.value) return window.addEventListener('online', reconnected);
      unsaved.value = !keepProgress();
      if (!unsaved.value || accepted) location.reload();
    },
  };
}
