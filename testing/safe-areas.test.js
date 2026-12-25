import { readFileSync, readdirSync } from 'node:fs';
import postcss from 'postcss';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapHud, mapSides } from '../src/game/town/TownMapHud';

// Phones with a notch and a home indicator (`viewport-fit=cover`): what the winning rules
// leave free, in pixels, once the browser fills in the insets.
const INSETS = { top: 24, right: 47, bottom: 34, left: 47 };
const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
const styles = (file) => {
  const source = read(file);
  const css = file.endsWith('.vue') ? source.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] : source;
  return postcss.parse(css ?? '');
};
const town = styles('styles/town.css');
const mine = styles('styles/ux.css');
const settings = styles('components/SettingsDrawer.vue');
const presentation = styles('components/town/TownPresentationCinematic.vue');
const base = styles('styles/base.css');
const landing = styles('styles/landing.css');
const era = styles('components/town/TownEraCinematic.vue');
const visit = styles('components/community/VisitRoot.vue');
const village = styles('components/community/VillageVisit.vue');
const privacy = styles('components/privacy/PrivacyPage.vue');

// Whether a rule's media queries hold on a touch phone of this size.
function applies(rule, { width, height }) {
  for (let node = rule.parent; node.type !== 'root'; node = node.parent) {
    if (node.name !== 'media') return false;
    // Any of the queries a comma separates will do.
    const holds = node.params.split(',').some((query) =>
      [...query.matchAll(/\(([\w-]+):\s*([\w.]+)\)/g)].every(([, name, value]) => {
        const [, bound, axis] = /^(?:(min|max)-)?(.*)$/.exec(name);
        if (axis === 'pointer') return value === 'coarse';
        const size = { width, height }[axis];
        if (size === undefined) return false;
        return bound === 'min' ? size >= parseFloat(value) : size <= parseFloat(value);
      }),
    );
    if (!holds) return false;
  }
  return true;
}
// A padding, padding-inline or padding-block names several sides at once.
function sidesOf({ prop, value }) {
  const [a, b = a, c = a, d = b] = postcss.list.space(value);
  if (prop === 'padding' || prop === 'inset') return { top: a, right: b, bottom: c, left: d };
  if (prop === 'padding-inline' || prop === 'inset-inline') return { left: a, right: b };
  if (prop === 'padding-block') return { top: a, bottom: b };
  return { [prop.replace('padding-', '')]: value };
}
// The value the cascade settles on for an element these selectors match.
function winning(root, selectors, property, side, screen) {
  let found = { weight: -1 };
  root.walkRules((rule) => {
    const weights = rule.selectors
      .filter((selector) => selectors.includes(selector))
      .map((selector) => selector.match(/\./g)?.length ?? 0);
    if (!weights.length || !applies(rule, screen)) return;
    const weight = Math.max(...weights);
    rule.each((node) => {
      if (node.type !== 'decl' || weight < found.weight) return;
      const matches =
        property === 'padding'
          ? node.prop.startsWith('padding')
          : node.prop === side || (property === 'position' && node.prop.startsWith('inset'));
      const value = matches && sidesOf(node)[side];
      if (value) found = { weight, value };
    });
  });
  return found.value;
}
function variable(name) {
  let value;
  town.walkRules('.town-map-frame.town-fullscreen', (rule) =>
    rule.walkDecls(name, (declaration) => (value = declaration.value)),
  );
  return value;
}
const filled = (value = '0', insets = INSETS) =>
  value
    .replace(/var\((--[\w-]+)[^)]*\)/g, (_, name) => variable(name) ?? '0px')
    .replace(/env\(safe-area-inset-(\w+)\)/g, (_, side) => `${insets[side]}px`);
// A CSS length in pixels, whatever units and functions it is written with.
const pixels = (value, { width = 0, height = 0, insets } = {}) => {
  const unit = { px: 1, em: 16, rem: 16, vw: width / 100, '%': width / 100, vh: height / 100 };
  const sum = filled(value, insets)
    .replace(/([\d.]+)(px|r?em|vw|%|d?vh)/g, (_, n, name) => n * unit[name.replace('d', '')])
    .replace(/\bcalc\(/g, '(')
    .replace(/\b(min|max)\(/g, 'Math.$1(');
  return new Function(`return ${sum}`)();
};

afterEach(() => vi.unstubAllGlobals());

const LANDSCAPE = [
  { width: 568, height: 320 },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
  { width: 852, height: 393, insets: { top: 0, right: 59, bottom: 21, left: 59 } },
];
// Every centred dialog of the game, with the rules that size it. A new one is found by itself.
// These four fill the screen or its side: the list below checks what is inside them, except
// for the results, whose sides are not safe yet on the smallest phones.
const NOT_CENTRED = [
  'SettingsDrawer',
  'TownEraCinematic',
  'TownPresentationCinematic',
  'VictoryModal',
];
const DIALOGS = readdirSync(new URL('../src/components', import.meta.url), { recursive: true })
  .filter((file) => file.endsWith('.vue') && read(`components/${file}`).includes('<dialog'))
  .map((file) => {
    const [, names] = /<dialog[^>]*?\sclass="([^"]+)"/.exec(read(`components/${file}`));
    const root = postcss.parse('');
    for (const sheet of ['styles/town.css', 'styles/account.css', `components/${file}`])
      root.append(styles(sheet).nodes);
    return [/(\w+)\.vue$/.exec(file)[1], names.split(' ').map((name) => `.${name}`), root];
  })
  .filter(([name]) => !NOT_CENTRED.includes(name));

describe.each(LANDSCAPE)('a phone with insets at $width × $height', (screen) => {
  const { insets = INSETS } = screen;
  it('leaves the home indicator to the tab bar, whose height every sheet ends at', () => {
    const bottom = (selector) =>
      pixels(winning(town, [selector], 'padding', 'bottom', screen), screen);
    expect(bottom('.town-map-frame.town-fullscreen')).toBe(0);
    expect(bottom('.town-tab-bar')).toBe(insets.bottom);
  });
  it.each([
    ['.town-resource-bar', 'left'],
    ['.town-resource-bar', 'right'],
    ['.town-map-needs', 'left'],
    ['.town-project-goal', 'right'],
    ['.town-moon-header', 'left'],
    ['.town-moon-header', 'right'],
  ])('keeps %s clear of a notch on the %s', (selector, side) => {
    const value = winning(town, [selector], 'position', side, screen);
    expect(pixels(value, screen)).toBeGreaterThanOrEqual(insets[side]);
  });
  it.each([
    ['the tab bar', town, ['.town-tab-bar']],
    ['the mine header', mine, ['.mine-header', '.experienced-miner .mine-header']],
  ])('keeps the buttons of %s clear of a notch', (_, root, selectors) => {
    for (const side of ['left', 'right'])
      expect(
        pixels(winning(root, selectors, 'padding', side, screen), screen),
        side,
      ).toBeGreaterThanOrEqual(insets[side]);
  });
  const EDGES = ['left', 'right', 'bottom'];
  const FULL_SCREEN_BUTTON = [
    '.town-fullscreen-button',
    '.town-fullscreen .town-fullscreen-button',
  ];
  // Everything else that reaches the edge of the screen in the mine and the town.
  const GAME = ['.is-playing .game-layout', '.app-shell.is-playing .game-layout'];
  it.each([
    ['the first mine header', mine, ['.mine-header'], 'padding', ['top']],
    [
      'the mine header',
      mine,
      ['.mine-header', '.experienced-miner .mine-header'],
      'padding',
      ['top'],
    ],
    ['the board and the powers', mine, GAME, 'padding', ['left', 'right', 'bottom']],
    ['the mine menu', mine, ['.mine-menu-panel'], 'position', ['right']],
    ['the sheets', town, ['.town-dialog.town-sheet'], 'position', ['left', 'right']],
    ['the settings', settings, ['.settings-drawer'], 'padding', ['top', 'right', 'bottom']],
    ['captions', presentation, ['.presentation-caption'], 'position', ['left', 'right', 'bottom']],
    ['the skip button', presentation, ['.presentation-skip'], 'position', ['top', 'right']],
    ['the era caption', era, ['.era-caption', '.era-working .era-caption'], 'position', ['bottom']],
    ['the era skip button', era, ['.era-skip'], 'position', ['top', 'right']],
    ['the raid banner', town, ['.town-raid-banner'], 'padding', ['left', 'right']],
    ['the landing page', landing, ['.frontier-landing'], 'padding', ['left', 'right']],
    ['a shared town', visit, ['.visit-heading'], 'padding', ['left', 'right']],
    ['a shared town page', visit, ['.visit-content'], 'padding', ['left', 'right']],
    ['a visit on the full screen', village, ['.village-guestbook-fullscreen'], 'position', EDGES],
    ['its name', village, ['.village-fullscreen-caption'], 'position', ['left', 'right']],
    ['the way out of it', town, FULL_SCREEN_BUTTON, 'position', ['left']],
    ['the privacy page', privacy, ['.privacy-heading'], 'padding', ['left', 'right']],
    ['the privacy text', privacy, ['.privacy-content'], 'padding', ['left', 'right']],
  ])('keeps %s clear of the insets', (_, root, selectors, property, sides) => {
    for (const side of sides)
      expect(
        pixels(winning(root, selectors, property, side, screen), screen),
        side,
      ).toBeGreaterThanOrEqual(insets[side]);
  });
  it('keeps the header of the landing page clear of a notch', () => {
    const header = ['.app-header', '.is-town .app-header'];
    for (const side of ['left', 'right']) {
      const own = winning(town, header, 'padding', side, screen);
      expect(pixels(own, screen), side).toBeGreaterThanOrEqual(insets[side]);
    }
  });
  it.each(DIALOGS)('keeps %s clear of a notch', (_, classes, root) => {
    const rule = (name) => winning(root, classes, 'size', name, screen);
    const width = pixels(rule('width'), screen);
    const limit =
      rule('max-width') ??
      winning(base, ['dialog'], 'size', 'max-width', screen) ??
      'calc(100% - 6px - 2em)'; // What browsers do by themselves.
    // Centred, so both sides share what it leaves free.
    const gap = (screen.width - Math.min(width, pixels(limit, screen))) / 2;
    expect(width).toBeGreaterThan(0);
    expect(gap).toBeGreaterThanOrEqual(insets.left);
  });
  it('keeps the foot of the map clear of a notch where it holds the commission pill', () => {
    if (screen.width >= 600) return;
    for (const side of ['left', 'right'])
      expect(
        pixels(winning(town, ['.town-map-foot'], 'position', side, screen), screen),
        side,
      ).toBeGreaterThanOrEqual(insets[side]);
  });
});

it.each([
  ['the landing page header', ['.is-town .app-header', '.app-shell.is-town .app-header']],
  ['the raid banner', ['.town-raid-banner']],
])('keeps %s clear of a notch on the narrowest screens too', (_, selectors) => {
  for (const width of [550, 480])
    for (const side of ['left', 'right']) {
      const own = winning(town, selectors, 'padding', side, { width, height: 300 });
      expect(pixels(own, { width }), `${width} ${side}`).toBeGreaterThanOrEqual(INSETS[side]);
    }
});

// Beside the board the banner's column is about 125 px wide at 568 × 320: its words and its two
// buttons do not fit in one row there, least of all in French.
it('stacks the continuous play banner in the narrow column beside the board', () => {
  const sheets = postcss.parse('');
  for (const file of ['landing', 'mine', 'arcade', 'ux'])
    sheets.append(styles(`styles/${file}.css`).nodes);
  const settled = (name, own, property, screen) => {
    const selectors = ['', '.is-playing ', '.app-shell.is-playing '].map((root) => root + name);
    return winning(sheets, selectors, 'size', property, screen) ?? own;
  };
  for (const screen of LANDSCAPE) {
    expect(settled('.play-area', 'block', 'display', screen)).toBe('grid');
    expect(settled('.continuous-banner', 'row', 'flex-direction', screen)).toBe('column');
    expect(settled('.continuous-banner', 'normal', 'align-items', screen)).toBe('stretch');
    expect(settled('.continuous-actions', 'row', 'flex-direction', screen)).toBe('column');
  }
});

it('reserves the goal pills where they stand beside a notch', () => {
  vi.stubGlobal('getComputedStyle', () => ({
    getPropertyValue: (name) => filled(variable(name)),
  }));
  const sides = mapSides({});
  expect(sides).toEqual({ left: 47, right: 47 });
  const pills = { project: true, commission: true, ...sides };
  const [goals] = mapHud(844, 310, pills).chrome;
  expect(goals.x + goals.width / 2).toBe(844 - 47);
  const foot = mapHud(568, 221, pills).chrome.find(({ id }) => id === 'hud-commission-foot');
  expect(foot.x - foot.width / 2).toBe(47);
  // Without a notch, or outside a browser, the pills stand 12 px from the edge.
  vi.stubGlobal('getComputedStyle', undefined);
  expect(mapSides({})).toEqual({ left: 12, right: 12 });
});

it.each([
  ['components/town/TownCoach.vue', '.town-coach-locate'],
  ['components/town/TownCoach.vue', '.town-coach-skip'],
  ['components/SettingsDrawer.vue', '.testing-reset button'],
  ['components/SettingsDrawer.vue', '.settings-drawer .text-button'],
  ['components/SaveStatusPill.vue', '.save-pill-pop button'],
  ['components/SaveStatusPill.vue', '.save-pill-pop .save-pill-close'],
])('gives %s %s a full touch target', (file, selector) => {
  let height;
  styles(file).walkRules(selector, (rule) =>
    rule.walkDecls('min-height', (declaration) => (height = parseFloat(declaration.value))),
  );
  expect(height).toBeGreaterThanOrEqual(44);
});
