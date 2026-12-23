// The pretend provider testers use on preprod. It draws nothing itself and has no
// address to contact: PuzzleBreak shows a labelled test panel while it is "showing".
const DELAYS = { shown: 400, slow: 60_000, empty: 400, error: 400 };

export function previewProvider(outcome) {
  return ({ signal }) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (outcome === 'error') reject(new Error('Pretend failure'));
        // The test panel stays until the player closes it, like an ad that never ends.
        else resolve(outcome === 'empty' ? null : { show: () => closed(signal) });
      }, DELAYS[outcome]);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        resolve(null);
      });
    });
}
const closed = (signal) =>
  new Promise((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener('abort', () => resolve(), { once: true });
  });
