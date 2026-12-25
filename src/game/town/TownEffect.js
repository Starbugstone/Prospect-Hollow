// Builds an effect; one that fails halfway takes what it had built back out of the town.
export function buildEffect(effect, build) {
  try {
    build();
  } catch (error) {
    discardEffect(effect);
    throw error;
  }
}
// Hidden and off the map before it is disposed, so that nothing of it stays if that fails.
export function discardEffect(effect) {
  cleanUp(
    () => {
      if (!effect.root) return;
      effect.root.visible = false;
      effect.root.removeFromParent();
    },
    () => effect.dispose(),
  );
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
