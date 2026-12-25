import { CHEST_DROPS, COIN_TIERS, rewardArt } from '../../data/rewards';

// One download shared by everyone who asks. After a failed stylesheet it stays failed until
// the page is reloaded: Vite does not fetch it twice and reports the second try as loaded, so
// the puzzle would open without its styles. A lost connection normally breaks a stylesheet, so
// it ends there too. A script that failed on its own is asked for again, although Chrome before
// 155 refuses the second try. Whenever the download fails, the mine offers "Reload the game".
const STYLES_FAILED = /unable to preload css/i;
export function sharedLoader(importer) {
  let pending;
  return () =>
    (pending ??= importer().catch((error) => {
      if (!STYLES_FAILED.test(error?.message)) pending = null;
      throw error;
    }));
}
const loadCanvas = sharedLoader(() => import('../../components/BoardCanvas.vue'));
export const loadVictory = sharedLoader(() => import('../../components/VictoryModal.vue'));

// Held, so the reel and the results show them again without a request. They follow the code
// and nothing waits for them; the next puzzle asks again for one that failed.
const pictures = new Map();
function loadPrizePictures() {
  for (const src of [...CHEST_DROPS, ...COIN_TIERS].map(rewardArt)) {
    if (pictures.has(src)) continue;
    const picture = new Image();
    picture.fetchPriority = 'low';
    picture.onerror = () => pictures.delete(src);
    picture.src = src;
    pictures.set(src, picture);
  }
}
// The chest opening and results come with the board: a puzzle never starts without the
// screen that ends it, and a player who loses the connection still gets their chests.
export async function loadBoard() {
  const [board] = await Promise.all([loadCanvas(), loadVictory()]);
  loadPrizePictures();
  return board;
}
export function prefetchBoard() {
  return loadBoard().catch(() => {});
}
