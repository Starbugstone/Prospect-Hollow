export function sharedLoader(importer) {
  let pending;
  return () =>
    (pending ??= importer().catch((error) => {
      pending = null;
      throw error;
    }));
}
export const loadVictory = sharedLoader(() => import('../../components/VictoryModal.vue'));
// The chest opening and results come with the board: a puzzle never starts without the
// screen that ends it, and a player who loses the connection still gets their chests.
export const loadBoard = sharedLoader(async () => {
  const [board] = await Promise.all([import('../../components/BoardCanvas.vue'), loadVictory()]);
  return board;
});
export function prefetchBoard() {
  return loadBoard().catch(() => {});
}
