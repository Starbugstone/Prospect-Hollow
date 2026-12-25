import { defineAsyncComponent, h } from 'vue';
import GameViewStatus from '../components/GameViewStatus.vue';
// The board and the results take 15 seconds at 200 kB/s, and a reload would start them again.
// A download that fails offers the reload at once; this ends one whose connection hangs.
export const MINE_TIMEOUT = 120000;
// Every lazily loaded game view has a visible loading and recovery state. A
// missing chunk after deployment must not leave an apparently empty game.
// `cover` shows it at once as a dialog over the whole screen.
export function asyncGameView(loader, label, { cover = false, timeout = 15000 } = {}) {
  const status = (failed) => ({
    render: () => h(GameViewStatus, { label, failed, cover }),
  });
  return defineAsyncComponent({
    loader,
    delay: cover ? 0 : 150,
    timeout,
    loadingComponent: status(false),
    errorComponent: status(true),
  });
}
