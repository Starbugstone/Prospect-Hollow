// The game loads French text only for French players; tests switch locale freely.
import { loadFrench, loadProblemFrench, loadTownFrench } from '../src/i18n';
await loadFrench();
await loadTownFrench();
await loadProblemFrench();
