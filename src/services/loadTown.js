import { sharedLoader } from './loadCode';

// The village, shared by the warm-up during the start (main.js) and the game that opens it.
export const loadTown = sharedLoader(() => import('../components/town/TownView.vue'));
