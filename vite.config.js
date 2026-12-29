import { configDefaults, defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import path from 'path';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// The game build stamped on each cloud upload: its version and the start of the save-rules
// digest it plays by, so support sees when an older game sent a disputed save.
function clientBuild() {
  try {
    const read = (file) => JSON.parse(readFileSync(path.join(__dirname, file), 'utf8'));
    return `${read('package.json').version}+${read('backend/content/save-rules.json').contentDigest.slice(0, 12)}`;
  } catch {
    return null;
  }
}

// Tests build towns synchronously, so the lazy mesh and footprint data must be ready as
// soon as its module is. Loading it with the module, once per test file, spares the files
// that never reach it from inflating every mesh and parsing 25 MB of footprints.
const TOWN_DATA = {
  '/src/game/town/assets/MeshCatalog.js': 'loadFamilies(ALL_MESH_FAMILIES)',
  '/src/game/town/FootprintCatalog.js':
    'loadFootprints({ buildingEras: Object.fromEntries(Object.keys(footprintLoaders).map((era) => [era, era])) })',
};
const preloadTownData = {
  name: 'test-town-data',
  transform(code, id) {
    const file = Object.keys(TOWN_DATA).find((path) => id === __dirname + path);
    if (file)
      return {
        code: `${code}\nif (globalThis.townDataToLoad?.delete('${file}')) await ${TOWN_DATA[file]};\n`,
        map: null,
      };
  },
};

// Test files that took over 5 s on CI. `npm run test:quick` leaves them out while iterating;
// `npm test` and CI run both lanes, so every file is in exactly one of them.
const HEAVY_TESTS = [
  'casual-progression',
  'chain-reaction-invariants',
  'cinematic-terrain',
  'city-eras',
  'deep-mine-levels',
  'hollow-mine-levels',
  'issue41',
  'level-play',
  'monument-construction',
  'save-rules',
  'save-transfer',
  'town-animal-clearance',
  'town-animals',
  'town-clipping',
  'town-construction-stutter',
  'town-mine-sign-catalog',
  'town-mine-tap',
  'town-navigation',
  'town-plot-cache',
  'town-purpose-module-handover',
  'town-resident-doors',
  'town-retained-navigation',
  'town-roads',
  'town-setback-catalog',
].map((name) => `testing/${name}.test.js`);
// Whole-campaign level simulations are slow and only change with the levels: run them
// locally with `npm run test:levels` (vitest.levels.config.js), not on every push.
const NOT_IN_SUITE = [...configDefaults.exclude, 'testing/levels/**'];

export default defineConfig({
  define: { __CLIENT_BUILD__: JSON.stringify(clientBuild()) },
  plugins: [
    vue(),
    ...(process.env.VITEST ? [preloadTownData] : []),
    {
      name: 'town-landing-preloads',
      transformIndexHtml: {
        order: 'post',
        handler(html, context) {
          if (!context.bundle || !context.path.endsWith('/index.html')) return html;
          return {
            html,
            tags: Object.values(context.bundle)
              .filter(
                (asset) =>
                  asset.type === 'chunk' &&
                  /(?:TownView\.vue|TownDiorama\.js)$/.test(asset.facadeModuleId ?? ''),
              )
              .map((asset) => ({
                tag: 'link',
                attrs: { rel: 'modulepreload', href: `/${asset.fileName}` },
                injectTo: 'head',
              })),
          };
        },
      },
    },
    {
      // The admin panel is its own page; serve it at /admin in development too.
      name: 'admin-page',
      configureServer(server) {
        server.middlewares.use((request, _response, next) => {
          if (/^\/admin\/?(?:[?#]|$)/.test(request.url)) request.url = '/admin.html';
          next();
        });
      },
    },
  ],
  resolve: {
    alias: {
      phaser3spectorjs: path.resolve(__dirname, 'testing/mocks/phaser3spectorjs.js'),
    },
  },
  build: {
    manifest: true,
    // Phaser ships as one prebuilt library, larger than any game chunk should be.
    // scripts/check-bundle-budget.mjs holds every chunk to its own budget instead.
    chunkSizeWarningLimit: 1300,
    rollupOptions: {
      input: { main: 'index.html', admin: 'admin.html' },
      output: {
        // Libraries get their own chunks, which stay cached across game releases.
        // Phaser and Three load with the mine and the town; the rest at startup.
        // Rollup's CommonJS helpers join the startup chunk, so that sharing them
        // never makes startup import Phaser.
        manualChunks(id) {
          // Stays with the tester preview that imports it, away from players.
          if (id.includes('/node_modules/playgama-consent/')) return undefined;
          if (id.includes('/node_modules/phaser/')) return 'phaser';
          if (id.includes('/node_modules/three/')) return 'three';
          if (id.includes('/node_modules/') || id.startsWith('\0commonjsHelpers')) return 'vendor';
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
  },
  test: {
    environment: 'node',
    setupFiles: ['testing/setup-random.js', 'testing/setup-locale.js', 'testing/setup-meshes.js'],
    projects: [
      {
        extends: true,
        test: {
          name: 'quick',
          include: ['testing/**/*.test.js'],
          exclude: [...NOT_IN_SUITE, ...HEAVY_TESTS],
        },
      },
      { extends: true, test: { name: 'heavy', include: HEAVY_TESTS, exclude: NOT_IN_SUITE } },
    ],
  },
});
