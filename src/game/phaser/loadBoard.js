import { CHEST_DROPS, COIN_TIERS, rewardArt } from '../../data/rewards';

// One download per page, and its failure lasts until the page is reloaded. Asking again
// would open the puzzle without its styles: Vite does not fetch a failed stylesheet twice
// and reports the second try as loaded. The mine then offers "Reload the game".
export function sharedLoader(importer) {
  let pending;
  return () => (pending ??= importer());
}
export const loadVictory = sharedLoader(() => import('../../components/VictoryModal.vue'));

// Held, so the reel and the results show them again without a request. The board does not
// wait for them: a missing picture must not keep the mine closed.
const pictures = new Map();
function loadPrizePictures() {
  for (const src of new Set([...CHEST_DROPS, ...COIN_TIERS].map(rewardArt)))
    pictures.set(src, Object.assign(new Image(), { src }));
}
// The chest opening and results come with the board: a puzzle never starts without the
// screen that ends it, and a player who loses the connection still gets their chests.
export const loadBoard = sharedLoader(async () => {
  const code = Promise.all([import('../../components/BoardCanvas.vue'), loadVictory()]);
  loadPrizePictures();
  const [board] = await code;
  return board;
});
export function prefetchBoard() {
  return loadBoard().catch(() => {});
}
