import { PretendBreaks } from 'playgama-consent/pretend';
import { t } from '../i18n';
import { PREVIEW_WORDS } from '../data/breakNotice';
import { breakRules } from './breakRules';

// The stand-in testers use on preprod, from the package this game shares with Night Shift
// (https://github.com/Starbugstone/playgama-consent): a pretend consent window and a
// pretend ad, with no address to contact. It answers like the package's `BreakFrame`,
// which real ads would use.
const CONSENT_KEY = 'prospect-break-consent-preview';

export function previewBreaks(outcome = 'none', rules = breakRules()) {
  let storage = null;
  try {
    storage = globalThis.localStorage;
  } catch {
    // Without storage the pretend consent is never kept, so no ad follows.
  }
  const words = Object.fromEntries(
    Object.entries(PREVIEW_WORDS).map(([name, text]) => [name, t(text)]),
  );
  return new PretendBreaks({ yes: rules.yes, storage, key: CONSENT_KEY, outcome, words });
}
