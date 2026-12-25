import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapHud, mapSides } from '../src/game/town/TownMapHud';

// Phones with a notch and a home indicator (`viewport-fit=cover`): what the winning rules
// leave free, in pixels, once the browser fills in the insets.
const INSETS = { top: 24, right: 47, bottom: 34, left: 47 };
const styles = (file) => {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
  const css = file.endsWith('.vue') ? source.match(/<style[^>]*>([\s\S]*?)<\/style>/)[1] : source;
  return postcss.parse(css);
};
const town = styles('styles/town.css');
const mine = styles('styles/ux.css');
const settings = styles('components/SettingsDrawer.vue');
const presentation = styles('components/town/TownPresentationCinematic.vue');

// Whether a rule's media queries hold on a touch phone of this size.
function applies(rule, { width, height }) {
  for (let node = rule.parent; node.type !== 'root'; node = node.parent) {
    if (node.name !== 'media') return false;
    const holds = [...node.params.matchAll(/\(([\w-]+):\s*([\w.]+)\)/g)].every(
      ([, name, value]) => {
        const [, bound, axis] = /^(?:(min|max)-)?(.*)$/.exec(name);
        if (axis === 'pointer') return value === 'coarse';
        const size = { width, height }[axis];
        if (size === undefined) return false;
        return bound === 'min' ? size >= parseFloat(value) : size <= parseFloat(value);
      },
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
      .map((selector) => selector.match(/\./g).length);
    if (!weights.length || !applies(rule, screen)) return;
    const weight = Math.max(...weights);
    rule.each((node) => {
      if (node.type !== 'decl' || weight < found.weight) return;
      const matches =
        property === 'padding'
          ? node.prop.startsWith('padding')
          : /^inset/.test(node.prop) || node.prop === side;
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
const filled = (value = '0') =>
  value
    .replace(/var\((--[\w-]+)[^)]*\)/g, (_, name) => variable(name) ?? '0px')
    .replace(/env\(safe-area-inset-(\w+)\)/g, (_, side) => `${INSETS[side]}px`);
const pixels = (value, { width = 0 } = {}) => {
  const max = /^max\((.*)\)$/.exec(filled(value));
  const lengths = max ? max[1].split(',') : [filled(value)];
  return Math.max(
    ...lengths.map((length) => parseFloat(length) * (length.includes('%') ? width / 100 : 1)),
  );
};

afterEach(() => vi.unstubAllGlobals());

const LANDSCAPE = [
  { width: 568, height: 320 },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
];
describe.each(LANDSCAPE)('a phone with insets at $width × $height', (screen) => {
  it('leaves the home indicator to the tab bar, whose height every sheet ends at', () => {
    const bottom = (selector) => pixels(winning(town, [selector], 'padding', 'bottom', screen));
    expect(bottom('.town-map-frame.town-fullscreen')).toBe(0);
    expect(bottom('.town-tab-bar')).toBe(INSETS.bottom);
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
    expect(pixels(value)).toBeGreaterThanOrEqual(INSETS[side]);
  });
  it.each([
    ['the tab bar', town, ['.town-tab-bar']],
    ['the mine header', mine, ['.mine-header', '.experienced-miner .mine-header']],
  ])('keeps the buttons of %s clear of a notch', (_, root, selectors) => {
    for (const side of ['left', 'right'])
      expect(
        pixels(winning(root, selectors, 'padding', side, screen)),
        side,
      ).toBeGreaterThanOrEqual(INSETS[side]);
  });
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
    ['captions', presentation, ['.presentation-caption'], 'position', ['left', 'right']],
    ['the skip button', presentation, ['.presentation-skip'], 'position', ['right']],
  ])('keeps %s clear of the insets', (_, root, selectors, property, sides) => {
    for (const side of sides)
      expect(
        pixels(winning(root, selectors, property, side, screen), screen),
        side,
      ).toBeGreaterThanOrEqual(INSETS[side]);
  });
  it('keeps the museum clear of a notch on a small phone', () => {
    if (screen.width > 600) return;
    for (const side of ['left', 'right'])
      expect(
        pixels(winning(town, ['.town-museum'], 'padding', side, screen)),
        side,
      ).toBeGreaterThanOrEqual(INSETS[side]);
  });
  it('keeps the foot of the map clear of a notch where it holds the commission pill', () => {
    if (screen.width >= 600) return;
    for (const side of ['left', 'right'])
      expect(
        pixels(winning(town, ['.town-map-foot'], 'position', side, screen)),
        side,
      ).toBeGreaterThanOrEqual(INSETS[side]);
  });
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
