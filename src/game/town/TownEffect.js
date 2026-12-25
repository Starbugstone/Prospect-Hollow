// Builds an effect; one that fails halfway takes what it had built back out of the town.
export function buildEffect(effect, build) {
  try {
    build();
  } catch (error) {
    cleanUp(() => effect.dispose());
    throw error;
  }
}
// After a failure every step runs, and none hides the error that caused it.
export function cleanUp(...steps) {
  for (const step of steps)
    try {
      step();
    } catch (error) {
      console.warn('Scene cleanup failed.', error);
    }
}
