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
const MAP_OVERLAY_MESSAGE =
  'Map overlays hold only labels and action buttons. Put lists, dropdowns and letters in the Build, Story or More tabs.';
// The same elements behind a component, so both lists below name what is allowed. A <component>
// becomes one of these tags or components. The loading notice takes these attributes, and not
// `cover`, which makes it a dialog. Out of reach: h() and asyncGameView(…, { cover: true }) in a
// script, which only App.vue uses, outside the maps.
const TAGS = 'button|div|img|p|section|span';
const COMPONENTS = 'settlementMap|TownIcon';
const NOTICE_PROPS = 'class|failed|inert|key|label|ref|style';
const CONDITIONS = 'if|else-if|else|show';
const attributes = (tag) => `VElement[name=/^${tag}$/] > VStartTag > VAttribute`;
const bound = (names) => `[key.name.name="bind"][key.argument.name=/^(${names})$/]`;
const NOTICE = attributes('game-?view-?status');
const COMPONENT = attributes('component');
const IS = `${COMPONENT}[directive=true]${bound('is')} > VExpressionContainer >`;
const ALLOWED = `Literal[value=/^(${TAGS})$/], Identifier[name=/^(${COMPONENTS})$/]`;
// The one choice GameViewStatus makes for its own root, and only there.
const NOTICE_ROOT =
  'ConditionalExpression[test.name="cover"][consequent.value="dialog"][alternate.value="section"]';
const hiddenOverlays = (choice, ...more) => [
  'error',
  ...[
    `VElement[rawName=/[A-Z]/][name=/^(${MAP_OVERLAY_ELEMENTS.join('|')})$/]`,
    `${NOTICE}[directive=false]:not([key.name=/^(${NOTICE_PROPS})$/])`,
    `${NOTICE}[directive=true]:not([key.name.name=/^(${CONDITIONS})$/], ${bound(NOTICE_PROPS)}, ${bound('cover')}[value.expression.value=false])`,
    `${COMPONENT}[directive=false][key.name="is"]:not([value.value=/^(${TAGS})$/])`,
    `${COMPONENT}[directive=true]:not([key.name.name=/^(${CONDITIONS}|for|on)$/], [key.name.name="bind"][key.argument.type="VIdentifier"])`,
    `${IS} :not(${ALLOWED}, ConditionalExpression)`,
    `${IS} ${choice} > .consequent:not(${ALLOWED})`,
    `${IS} ${choice} > .alternate:not(${ALLOWED})`,
    ...more,
  ].map((selector) => ({ selector, message: MAP_OVERLAY_MESSAGE })),
];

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
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['three/addons/controls/*', 'three/examples/jsm/controls/*'],
              message:
                'Settlement maps share one gesture set: use createTownControls from src/game/town/TownControls.js.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/game/town/TownControls.js'],
    rules: { 'no-restricted-imports': 'off' },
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
          message: MAP_OVERLAY_MESSAGE,
        })),
      ],
      'vue/no-restricted-syntax': hiddenOverlays('ConditionalExpression'),
    },
  },
  {
    // The notice's own root: a dialog with `cover`, a section without.
    files: ['src/components/GameViewStatus.vue'],
    rules: {
      'vue/no-restricted-syntax': hiddenOverlays(
        `ConditionalExpression:not(${NOTICE_ROOT})`,
        `VElement VElement ${IS} ${NOTICE_ROOT}`,
        'VElement[name="component"] ~ VElement[name="component"]',
      ),
    },
  },
];
