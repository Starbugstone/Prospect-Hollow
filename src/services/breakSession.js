// One ad break on one results screen: notice → loading → showing → done.
//
// Invariants, checked over every order of events in testing/puzzle-breaks.test.js:
// - an ad opens only from `loading`, only once and only while `mayOpen()` holds;
// - `done` is final: a late answer from a provider can never open anything;
// - every way out aborts the request, so the provider removes whatever it added.
//
// A provider is `request({ signal }) → Promise<ad | null>`, null meaning no ad was
// available. `ad.show()` resolves once the ad has closed itself.
export const NOTICE_SECONDS = 5;
export const LOAD_LIMIT = 3000;

export function createBreakSession({
  timed,
  request,
  mayOpen,
  onState = () => {},
  onTick = () => {},
  onSkip = () => {},
  onOpen = () => true,
}) {
  let state = 'idle';
  let timer = null;
  let seconds = NOTICE_SECONDS;
  const controller = new AbortController();
  const to = (next) => {
    state = next;
    onState(next);
  };

  function end() {
    if (state === 'done') return;
    clearTimeout(timer);
    to('done');
    controller.abort();
  }
  function count() {
    onTick(seconds);
    timer = setTimeout(() => {
      seconds--;
      if (seconds > 0) count();
      else proceed();
    }, 1000);
  }
  function start() {
    if (state !== 'idle') return;
    if (!mayOpen()) return end();
    to('notice');
    if (timed) count();
  }
  async function proceed() {
    if (state !== 'notice') return;
    clearTimeout(timer);
    if (!mayOpen()) return end();
    to('loading');
    timer = setTimeout(end, LOAD_LIMIT);
    try {
      const ad = await request({ signal: controller.signal });
      if (state !== 'loading') return;
      clearTimeout(timer);
      // Counting the ad comes first: one that cannot be counted is never shown.
      if (!ad || !mayOpen() || !onOpen()) return end();
      to('showing');
      await ad.show();
    } catch {
      // Blocked, failed or refused: the results simply stay as they are.
    }
    end();
  }
  // The player skipped, or did something else on the screen, before anything opened.
  function skip() {
    if (state !== 'notice' && state !== 'loading') return;
    onSkip();
    end();
  }
  return { start, proceed, skip, end, state: () => state };
}
