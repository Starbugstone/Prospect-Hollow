import { ref, shallowRef, watch } from 'vue';
import { readJsonAsset } from '../game/town/assets/assetFiles';

// French text comes in chunks, downloaded only by French players. A failed download keeps
// English and is tried again with the next cloud request, when the connection returns or
// when the language changes. Browsers never request a failed import() again before a reload,
// so another try fetches the same text as a file; hosting does not compress that one.
function frenchText({ chunk, file, arrived }) {
  let load = null,
    failed = false;
  return () =>
    (load ??= (failed ? readJsonAsset(file) : chunk().then((module) => module.default)).then(
      arrived,
      (error) => {
        load = null;
        failed = true;
        console.warn('French text unavailable; showing English.', error);
        globalThis.addEventListener?.('online', problemFrench, { once: true });
      },
    ));
}
const french = shallowRef(null);
export const loadFrench = frenchText({
  chunk: () => import('./fr.json'),
  file: new URL('./fr.json', import.meta.url),
  arrived: (text) => {
    french.value = text;
  },
});

// Text outside the first download: a rarely opened view brings its own along.
const extraFrench = shallowRef({});
export function addFrench(messages) {
  extraFrench.value = { ...extraFrench.value, ...messages };
}
// What the game and its server say when something fails. It loads after the first screen,
// so a message already showing turns French when it arrives.
export const loadProblemFrench = frenchText({
  chunk: () => import('./problems.fr.json'),
  file: new URL('./problems.fr.json', import.meta.url),
  arrived: addFrench,
});
/** Loads the failure messages for a French player, and any other text still missing. */
export function problemFrench() {
  if (locale.value !== 'fr') return null;
  loadFrench();
  return loadProblemFrench();
}
/** Waits for them, but a stalled download never holds back the screen that shows one. */
export const problemFrenchSoon = (limit = 1000) =>
  Promise.race([problemFrench(), new Promise((resolve) => setTimeout(resolve, limit))]);

export function browserLocale(
  languages = globalThis.navigator?.languages ?? [globalThis.navigator?.language],
) {
  for (const language of languages ?? []) {
    const base = String(language ?? '')
      .toLowerCase()
      .split('-')[0];
    if (base === 'en' || base === 'fr') return base;
  }
  return 'en';
}
export const locale = ref(browserLocale());
// Waiting here keeps t() synchronous: nothing that imports it runs before the text.
if (locale.value === 'fr') await loadFrench();
watch(
  locale,
  (language) => {
    if (language !== 'fr') return;
    loadFrench();
    problemFrench();
  },
  { flush: 'sync' },
);
// A future account preference can use the same boundary without touching views.
export function setLocale(language) {
  locale.value = browserLocale([language]);
}
export function t(message, values = {}) {
  if (typeof message !== 'string') return message;
  const translated =
    (locale.value === 'fr' &&
      [french.value, extraFrench.value].find((text) => text && Object.hasOwn(text, message))?.[
        message
      ]) ||
    message;
  return translated.replace(/\{(\w+)\}/g, (token, key) => values[key] ?? token);
}
export const number = (value) => new Intl.NumberFormat(locale.value).format(value);
