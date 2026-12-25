import js from '@eslint/js';
import vue from 'eslint-plugin-vue';
import globals from 'globals';
import accountAddress from './scripts/eslint-account-address.js';
import frenchText from './scripts/eslint-french-text.js';

// Everything drawn over a settlement map (AGENTS.md, settlement maps): the maps, every
// component TownView mounts inside `.town-map-frame` and every component those draw.
// The Build, Story and More tabs open in TownDialog, outside the frame.
// testing/map-overlays.test.js fails when a component drawn over a map is missing here.
export const MAP_OVERLAY_FILES = [
  'src/components/GameIcon.vue',
  'src/components/GameViewStatus.vue',
  'src/components/SaveStatusPill.vue',
  'src/components/town/TownActionIcon.vue',
  'src/components/town/TownCommissionGoal.vue',
  'src/components/town/TownCrest.vue',
  'src/components/town/TownDefenseStatus.vue',
  'src/components/town/TownIcon.vue',
  'src/components/town/TownLabelStatus.vue',
  'src/components/town/TownMapLabel.vue',
  'src/components/town/TownLandmarkPreview.vue',
  'src/components/town/TownMoon.vue',
  'src/components/town/TownMoonBuilding.vue',
  'src/components/town/TownMoonConstruction.vue',
  'src/components/town/TownMoonShapes.vue',
  'src/components/town/TownMoonMonument.vue',
  'src/components/town/TownMoonView.vue',
  'src/components/town/TownMoonstoneBalance.vue',
  'src/components/town/TownRaidNotice.vue',
  'src/components/town/TownResourceCollection.vue',
  'src/components/town/TownScene.vue',
  'src/components/town/TownSettlementNotice.vue',
  'src/components/town/TownTabBar.vue',
  'src/components/town/TownVisitorNotice.vue',
];
// Lists, dropdowns and letters, which belong in the Build, Story or More tabs.
export const MAP_OVERLAY_ELEMENTS = ['details', 'summary', 'ul', 'ol', 'select', 'dialog'];

const SHARED_GESTURES = {
  patterns: [
    {
      group: ['three/addons/controls/*', 'three/examples/jsm/controls/*'],
      message:
        'Settlement maps share one gesture set: use createTownControls from src/game/town/TownControls.js.',
    },
  ],
};
const USE_ASYNC_GAME_VIEW =
  'Use asyncGameDialog, or asyncGameView with a sharedLoader (src/services/loadCode.js): they offer a reload when the download fails and never open a view without its styles.';
const RECOVERING_VIEWS = {
  paths: [{ name: 'vue', importNames: ['defineAsyncComponent'], message: USE_ASYNC_GAME_VIEW }],
};
const USE_PAGE_RELOAD = {
  // Bare, and through window, globalThis, document or any other owner of a location.
  selector:
    'MemberExpression[property.name="reload"]:matches([object.name="location"], [object.property.name="location"])',
  message:
    'Use usePageReload from src/composables/usePageReload.js, which keeps the game while the page cannot be reached or progress is not saved.',
};
const COMPONENT_IMPORT = 'ImportExpression[source.value=/\\.vue$/]';
const BARE_COMPONENT_IMPORTS = [
  `:not(ArrowFunctionExpression) > ${COMPONENT_IMPORT}`,
  `:not(CallExpression) > ArrowFunctionExpression > ${COMPONENT_IMPORT}`,
  `CallExpression[callee.name!=/^(asyncGameDialog|lazyPage|sharedLoader)$/] > ArrowFunctionExpression > ${COMPONENT_IMPORT}`,
].map((selector) => ({ selector, message: USE_ASYNC_GAME_VIEW }));
// Correctness rules only; Prettier owns formatting.
export default [
  {
    ignores: [
      'dist/',
      'output/',
      'backend/',
      'capacitor/',
      'public/',
      'src/data/generated/',
      'src/assets/meshes/',
    ],
  },
  js.configs.recommended,
  ...vue.configs['flat/essential'],
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      // __CLIENT_BUILD__ is the build Vite stamps on cloud uploads (vite.config.js).
      globals: { ...globals.browser, ...globals.node, __CLIENT_BUILD__: 'readonly' },
    },
    rules: {
      // Callbacks keep their full signatures; `{ omit, ...rest }` drops fields on purpose.
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
      // An empty catch marks an optional capability (storage, WebGL probes).
      'no-empty': ['error', { allowEmptyCatch: true }],
      // Route planners share one generator contract; some finish without yielding.
      'require-yield': 'off',
      // Catch stale template handlers when script functions are renamed.
      'vue/no-undef-properties': 'error',
      // The admin panel names its single-word views after their routes.
      'vue/multi-word-component-names': 'off',
      // Every settlement map shares one camera gesture set (AGENTS.md, settlement maps).
      'no-restricted-imports': ['error', SHARED_GESTURES],
    },
  },
  {
    // A missing chunk must show a reload, never an empty screen or a dead button.
    files: ['src/**/*.{js,vue}'],
    rules: {
      'no-restricted-imports': ['error', { ...SHARED_GESTURES, ...RECOVERING_VIEWS }],
    },
  },
  {
    // The two files that wrap defineAsyncComponent, and the one that wraps OrbitControls.
    files: ['src/services/asyncGameView.js', 'src/services/publicPages.js'],
    rules: { 'no-restricted-imports': ['error', SHARED_GESTURES] },
  },
  {
    files: ['src/game/town/TownControls.js'],
    rules: { 'no-restricted-imports': ['error', RECOVERING_VIEWS] },
  },
  {
    // The admin panel has its own notice.
    files: ['src/**/*.{js,vue}'],
    ignores: ['src/admin/**'],
    rules: {
      'no-restricted-syntax': ['error', ...BARE_COMPONENT_IMPORTS, USE_PAGE_RELOAD],
    },
  },
  {
    // The reload itself, and the error screen of a game that could not start.
    files: ['src/composables/usePageReload.js', 'src/main.js'],
    rules: { 'no-restricted-syntax': ['error', ...BARE_COMPONENT_IMPORTS] },
  },
  {
    // Puzzles replay from a seed and the player's moves: rules roll gameRandom. Animation may use Math.random.
    files: ['src/game/engine/**/*.js', 'src/stores/game/**/*.js'],
    ignores: ['src/game/engine/gameRandom.js'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message:
            'Puzzle rules must replay from their seed: use gameRandom from src/game/engine/gameRandom.js.',
        },
      ],
    },
  },
  {
    // The admin panel looks players up by their address; playerData.js takes it out.
    files: ['src/**/*.{js,vue}'],
    ignores: ['src/admin/**', 'src/services/playerData.js'],
    plugins: { address: { rules: { 'never-shown': accountAddress } } },
    rules: { 'address/never-shown': 'error' },
  },
  {
    // Players read the game in English or French. The admin panel is English only.
    files: ['src/**/*.{js,vue}'],
    ignores: ['src/admin/**'],
    plugins: { hollow: { rules: { 'french-text': frenchText } } },
    rules: { 'hollow/french-text': 'error' },
  },
  {
    // The maps stay uncluttered (AGENTS.md, settlement maps): lists, dropdowns and
    // letters belong in the Build, Story or More tabs, never floating over a map.
    files: MAP_OVERLAY_FILES,
    rules: {
      'vue/no-restricted-html-elements': [
        'error',
        ...MAP_OVERLAY_ELEMENTS.map((element) => ({
          element,
          message:
            'Map overlays hold only labels and action buttons. Put lists, dropdowns and letters in the Build, Story or More tabs.',
        })),
      ],
    },
  },
];
