import { markRaw, shallowRef } from 'vue';
import { Capacitor } from '@capacitor/core';

// Optional ad breaks between puzzles (docs/ad-breaks.md). No live advertising provider
// exists in the game: the only mode besides `off` is a local preview for testers, which
// never contacts anyone. Files, classes and storage keys say "break" rather than "ad"
// because ad blockers hide anything named after ads.
const PREVIEW_HOST = 'preprod.prospecthollow.starbugstone.com';
const PREVIEW_KEY = 'prospect-break-preview';
// The outcomes of the shared package's pretend ad (breakPreview.js).
export const PREVIEW_OUTCOMES = Object.freeze(['fill', 'slow', 'none']);

// The exact preprod host or a development server, never a lookalike host or a native app.
export const previewAllowed = (
  env = import.meta.env,
  hostname = globalThis.location?.hostname ?? '',
  native = Capacitor.isNativePlatform(),
) => !native && (!!env.DEV || hostname === PREVIEW_HOST);

const session = () => {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
};
// What this tab's tester chose in Settings: how the pretend ad behaves, and whether it
// waits its turn. Null while the preview is off, which is how every tab starts.
export function previewSettings(storage = session(), allowed = previewAllowed()) {
  if (!allowed) return null;
  try {
    const saved = JSON.parse(storage?.getItem(PREVIEW_KEY) ?? 'null');
    return PREVIEW_OUTCOMES.includes(saved?.outcome)
      ? { outcome: saved.outcome, everyPuzzle: saved.everyPuzzle === true }
      : null;
  } catch {
    return null;
  }
}
// The preview as this tab has it now, for the views.
export const preview = shallowRef(previewSettings());
export function setPreview(settings, storage = session()) {
  try {
    if (settings) storage?.setItem(PREVIEW_KEY, JSON.stringify(settings));
    else storage?.removeItem(PREVIEW_KEY);
  } catch {
    // Without session storage the preview stays off.
  }
  preview.value = previewSettings(storage);
}

// The break views and their text are one chunk, downloaded only where the preview is
// allowed: players on the public site never receive it. The results screen uses it only
// if it is already here, so nothing is added to that screen late.
export const breakViews = shallowRef(null);
export async function prepareBreaks(allowed = previewAllowed()) {
  if (!allowed || breakViews.value) return;
  try {
    breakViews.value = markRaw(await import('../components/breaks'));
  } catch {
    // Blocked or offline: the game simply has no breaks.
  }
}
