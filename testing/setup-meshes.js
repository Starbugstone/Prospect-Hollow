// The town data each test file loads with its module (preloadTownData in vite.config.js):
// once, so a module reset inside a test still sees a catalog that has not loaded.
globalThis.townDataToLoad = new Set([
  '/src/game/town/assets/MeshCatalog.js',
  '/src/game/town/FootprintCatalog.js',
]);
