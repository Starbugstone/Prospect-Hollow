import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

// Phones with a notch and a home indicator (`viewport-fit=cover`): what each rule leaves
// free, in pixels, once the browser fills in the insets.
const INSETS = { top: 0, right: 47, bottom: 34, left: 47 };
const sheet = (file) =>
  postcss.parse(readFileSync(new URL(`../src/styles/${file}`, import.meta.url), 'utf8'));
const town = sheet('town.css');
const mine = sheet('ux.css');

function declared(root, selector, property) {
  let value;
  root.walkRules((rule) => {
    if (rule.parent.type !== 'root' || !rule.selectors.includes(selector)) return;
    rule.walkDecls(property, (declaration) => (value = declaration.value));
  });
  return value;
}
const variables = Object.fromEntries(
  ['--map-left', '--map-right'].map((name) => [
    name,
    declared(town, '.town-map-frame.town-fullscreen', name),
  ]),
);
function pixels(value = '0') {
  const plain = value
    .replace(/var\((--[\w-]+)[^)]*\)/g, (_, name) => variables[name] ?? '0px')
    .replace(/env\(safe-area-inset-(\w+)\)/g, (_, side) => `${INSETS[side]}px`);
  const max = /^max\((.*)\)$/.exec(plain);
  return Math.max(...(max ? max[1].split(',') : [plain]).map(parseFloat));
}
function padding(value) {
  const [top, right = top, bottom = top, left = right] = postcss.list.space(value);
  return { top, right, bottom, left };
}

describe('phones with a notch and a home indicator', () => {
  it('leaves the home indicator to the tab bar, whose height every sheet ends at', () => {
    const frame = '.town-map-frame.town-fullscreen';
    expect(pixels(declared(town, frame, 'padding-bottom'))).toBe(0);
    expect(pixels(padding(declared(town, '.town-tab-bar', 'padding')).bottom)).toBe(INSETS.bottom);
  });
  it.each([
    ['.town-resource-bar', 'left'],
    ['.town-resource-bar', 'right'],
    ['.town-map-needs', 'left'],
    ['.town-project-goal', 'right'],
    ['.town-moon-header', 'left'],
    ['.town-moon-header', 'right'],
  ])('keeps %s clear of a notch on the %s', (selector, side) => {
    expect(pixels(declared(town, selector, side))).toBeGreaterThanOrEqual(INSETS[side]);
  });
  it.each([
    [town, '.town-tab-bar'],
    [mine, '.mine-header'],
  ])('keeps the buttons of a full-width bar clear of a notch', (root, selector) => {
    const { left, right } = padding(declared(root, selector, 'padding'));
    expect(pixels(left)).toBeGreaterThanOrEqual(INSETS.left);
    expect(pixels(right)).toBeGreaterThanOrEqual(INSETS.right);
  });
});
