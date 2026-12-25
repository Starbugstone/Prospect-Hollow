import { defineAsyncComponent, h } from 'vue';
import GameViewStatus from '../components/GameViewStatus.vue';
// Every lazily loaded game view has a visible loading and recovery state. A
// missing chunk after deployment must not leave an apparently empty game.
// `cover` shows it at once over the whole screen; `hidden` leaves it out while another
// notice speaks for the view.
export function asyncGameView(loader, label, { cover = false, hidden = () => false } = {}) {
  const status = (failed) => ({
    render: () => (hidden() ? null : h(GameViewStatus, { label, failed, cover })),
  });
  return defineAsyncComponent({
    loader,
    delay: cover ? 0 : 150,
    timeout: 15000,
    loadingComponent: status(false),
    errorComponent: status(true),
  });
}
