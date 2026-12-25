import { defineAsyncComponent, h } from 'vue';
import GameViewStatus from '../components/GameViewStatus.vue';
import LazyDialogStatus from '../components/LazyDialogStatus.vue';
import { loadCode, sharedLoader } from './loadCode';
// Every lazily loaded game view has a visible loading and recovery state. A
// missing chunk after deployment must not leave an apparently empty game.
// `cover` shows it at once as a dialog over the whole screen. Its loader is a sharedLoader.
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
// download shows a dialog that closes. Most browsers do not download a failed chunk again
// (Chrome does from 155 on), so a failed one says so and offers the reload.
export function asyncGameDialog(loader, label) {
  return defineAsyncComponent({
    loader: sharedLoader(() => loadCode(loader)),
    delay: 400,
    timeout: 15000,
    loadingComponent: { render: () => h(LazyDialogStatus, { label }) },
    errorComponent: { render: () => h(LazyDialogStatus, { label, failed: true }) },
  });
}
