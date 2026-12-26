import { problemFrenchSoon } from '../i18n';
import { sharedLoader } from './loadCode';

const loadView = sharedLoader(() => import('../components/town/TownView.vue'));
// The village, shared by the warm-up during the start (main.js) and the game that opens it.
// Its French text comes along, so the town does not open in English first.
export const loadTown = async () => {
  const [view] = await Promise.all([loadView(), problemFrenchSoon(3000)]);
  return view;
};
