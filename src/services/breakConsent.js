import { watch } from 'vue';

// The game's own choice is a preference. Consent is the answer the player gives to the
// consent platform, which is asked only after a yes here. `breaks` is the shared package's
// `Breaks`; anything but a clear grant turns the choice back to Off.

// Off, and whatever an earlier yes left with the platform is cleared. A player who never
// said yes left nothing, so then nobody is contacted.
export function refuse(rules, breaks) {
  const cleared = rules.yes() !== null;
  const kept = rules.choose('off');
  if (cleared) void breaks.forget();
  return kept;
}

// Whether ads are now allowed, by both answers. The choice stays Off until the consent
// window has said yes, so closing or reloading the page there leaves it Off.
export async function permit(rules, breaks, choice, signal) {
  const yes = rules.propose(choice);
  if (yes === null) return false;
  // An answer in another tab stands, and closes the window here.
  const over = new AbortController();
  const end = () => over.abort();
  const unwatch = watch(rules.standing, end, { flush: 'sync' });
  signal?.addEventListener('abort', end, { once: true });
  if (signal?.aborted) end();
  const consent = await breaks.confirm(over.signal);
  unwatch();
  signal?.removeEventListener('abort', end);
  if (rules.yes() !== yes) return false;
  if (consent === 'granted' && rules.choose(choice)) return true;
  rules.choose('off');
  void breaks.forget();
  return false;
}

// The card asks once, in whichever tab is first: a yes on a card left open in another tab
// cannot reopen the question, while a no always counts.
export async function answerOnce(rules, breaks, choice, signal) {
  if (choice === 'off') {
    refuse(rules, breaks);
    return false;
  }
  const answered = rules.refresh();
  return answered === 'unset' ? permit(rules, breaks, choice, signal) : answered !== 'off';
}

// The provider of a break session. A consent the platform no longer holds is a no.
export async function requestBreak(rules, breaks, { signal }) {
  const ad = await breaks.request({ signal });
  if (!ad && !signal.aborted && ['asking', 'refused'].includes(breaks.consent))
    refuse(rules, breaks);
  return ad;
}
