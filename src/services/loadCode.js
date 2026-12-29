// What browsers and Vite say when a lazily loaded file cannot be downloaded.
const NOT_DOWNLOADED =
  /dynamically imported module|importing a module script failed|unable to preload css/i;

/**
 * Loads a view's code. A failure ends in the same notice whatever its cause, but code that
 * arrived and then threw is a bug, so it is logged as one instead of a lost connection.
 */
export async function loadCode(loader) {
  try {
    return await loader();
  } catch (error) {
    if (!NOT_DOWNLOADED.test(error?.message))
      console.error('This view was downloaded but could not start.', error);
    throw error;
  }
}

// After a failed stylesheet Vite never fetches that file again and reports the next try as
// loaded, also for another view that needs it, so either would open without its styles. The
// village and the dialogs share stylesheets: one that failed holds back each of them that is
// still to load until the page is reloaded. The mine shares none with them (loadBoard.js; the
// bundle check proves it), so it keeps its own failure.
const STYLES_FAILED = /unable to preload css/i;
const VILLAGE = {};
async function loadStyled(importer, group) {
  if (group.failed) throw group.failed;
  let view;
  try {
    view = await importer();
  } catch (error) {
    if (STYLES_FAILED.test(error?.message)) group.failed = error;
    throw error;
  }
  if (group.failed) throw group.failed;
  return view;
}

/**
 * One download of a view, shared by everyone who asks. What arrived stays; a script that
 * failed on its own is asked for again. Views that share stylesheets pass the same `group`.
 */
export function sharedLoader(importer, group = VILLAGE) {
  let pending;
  return () =>
    (pending ??= loadStyled(importer, group).catch((error) => {
      pending = null;
      throw error;
    }));
}
