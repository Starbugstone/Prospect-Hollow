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
