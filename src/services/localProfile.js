import { townStorage, SAVE_KEY } from './townStorage';
import { SAVE_SCHEMA_VERSION } from '../data/saveFormat';
export { SAVE_KEY };
let paused = 0,
  loadedId = null,
  loadedStorage,
  resumed = [];
export const localProfile = {
  get writesSuspended() {
    return paused > 0 || !townStorage.canWrite();
  },
  load() {
    loadedId = null;
    loadedStorage = globalThis.localStorage;
    try {
      const storage = globalThis.localStorage;
      if (!storage)
        return { data: null, warning: 'Progress can only be kept until this page closes.' };
      const current = townStorage.load();
      if (current != null) {
        const data = current;
        loadedId = data?._cloud?.active.id ?? null;
        if (data?.schemaVersion > SAVE_SCHEMA_VERSION)
          return {
            data,
            readOnly: true,
            newer: true,
            warning: 'This save needs a newer version of the game. Your saved copy is safe.',
          };
        return { data };
      }
      return { data: null };
    } catch {
      return {
        data: null,
        warning: 'Your save could not be read. Progress will stay in this session.',
        readOnly: true,
      };
    }
  },
  suspendWrites() {
    paused++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      paused--;
      if (!paused) for (const callback of resumed.splice(0)) callback();
    };
  },
  // Runs `callback` once paused writes resume. Without a pause (no writer lock) it does
  // nothing: the load that follows acquiring the lock stores its own state.
  whenResumed(callback) {
    if (paused) resumed.push(callback);
  },
  save(data, onStoredIntegrity = null) {
    try {
      if (paused) return false;
      loadedId = townStorage.save(
        data,
        loadedStorage === globalThis.localStorage ? loadedId : null,
        onStoredIntegrity,
      ).id;
      loadedStorage = globalThis.localStorage;
      return true;
    } catch {
      return false;
    }
  },
};
