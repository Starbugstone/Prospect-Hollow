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

// Whether ads are now allowed, by both answers.
export async function permit(rules, breaks, choice, signal) {
  if (!rules.choose(choice)) return false;
  const yes = rules.yes();
  const consent = await breaks.confirm(signal);
  // Another tab may have answered meanwhile: its answer stands.
  if (rules.yes() !== yes) return false;
  if (consent !== 'granted') refuse(rules, breaks);
  return consent === 'granted';
}

// The provider of a break session. A consent the platform no longer holds is a no.
export async function requestBreak(rules, breaks, { signal }) {
  const ad = await breaks.request({ signal });
  if (!ad && !signal.aborted && ['asking', 'refused'].includes(breaks.consent))
    refuse(rules, breaks);
  return ad;
}
