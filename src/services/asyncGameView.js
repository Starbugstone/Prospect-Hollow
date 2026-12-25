import { defineAsyncComponent, h } from 'vue';
import GameViewStatus from '../components/GameViewStatus.vue';
// Every lazily loaded game view has a visible loading and recovery state. A
// missing chunk after deployment must not leave an apparently empty game.
// `cover` shows it at once as a dialog over the whole screen.
export function asyncGameView(loader, label, { cover = false } = {}) {
  const status = (failed) => ({
    render: () => h(GameViewStatus, { label, failed, cover }),
  });
  return defineAsyncComponent({
    loader,
    delay: cover ? 0 : 150,
    timeout: 15000,
    loadingComponent: status(false),
    errorComponent: status(true),
  });
}
