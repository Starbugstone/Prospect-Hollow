import { defineAsyncComponent, h } from 'vue';
import GameViewStatus from '../components/GameViewStatus.vue';
import LazyDialogStatus from '../components/LazyDialogStatus.vue';
import { loadCode } from './loadCode';
// Every lazily loaded game view has a visible loading and recovery state. A
// missing chunk after deployment must not leave an apparently empty game.
// `cover` shows it at once as a dialog over the whole screen.
export function asyncGameView(loader, label, { cover = false } = {}) {
  const status = (failed) => ({
    render: () => h(GameViewStatus, { label, failed, cover }),
  });
  return defineAsyncComponent({
    loader: () => loadCode(loader),
    delay: cover ? 0 : 150,
    timeout: 15000,
    loadingComponent: status(false),
    errorComponent: status(true),
  });
}

// The same for a dialog, which pauses the game from the moment it is asked for: a slow
// download shows a dialog that closes. Browsers do not download a failed chunk again, so
// opening it once more cannot help: it says so and offers the reload.
export function asyncGameDialog(loader, label) {
  return defineAsyncComponent({
    loader: () => loadCode(loader),
    delay: 400,
    timeout: 15000,
    loadingComponent: { render: () => h(LazyDialogStatus, { label }) },
    errorComponent: { render: () => h(LazyDialogStatus, { label, failed: true }) },
  });
}
