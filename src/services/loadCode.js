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

// After a failed stylesheet no view that is still to load opens until the page is reloaded.
// Vite never fetches that file again and reports the next try as loaded, also for another view
// that needs it, so either would open without its styles.
const STYLES_FAILED = /unable to preload css/i;
let unstyled = null;
async function loadStyled(importer) {
  if (unstyled) throw unstyled;
  let view;
  try {
    view = await importer();
  } catch (error) {
    if (STYLES_FAILED.test(error?.message)) unstyled = error;
    throw error;
  }
  if (unstyled) throw unstyled;
  return view;
}

/**
 * One download of a view, shared by everyone who asks. What arrived stays; a script that
 * failed on its own is asked for again.
 */
export function sharedLoader(importer) {
  let pending;
  return () =>
    (pending ??= loadStyled(importer).catch((error) => {
      pending = null;
      throw error;
    }));
}
