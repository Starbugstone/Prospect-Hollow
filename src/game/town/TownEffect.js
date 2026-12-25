// Builds an effect; one that fails halfway takes what it had built back out of the town.
export function buildEffect(effect, build) {
  try {
    build();
  } catch (error) {
    effect.dispose();
    throw error;
  }
}
