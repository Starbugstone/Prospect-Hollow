import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import { expect, it } from 'vitest';

// A notch at the side of a phone held sideways, in pixels.
const NOTCH = 47;
const sides = (file, selector, width) => {
  const css = readFileSync(`src/components/${file}`, 'utf8').match(
    /<style[^>]*>([\s\S]*?)<\/style>/,
  );
  let found;
  postcss.parse(css[1]).walkRules(selector, (rule) => {
    const bound = /max-width: (\d+)px/.exec(rule.parent.params)?.[1];
    if (rule.parent.params && !(width <= bound)) return;
    rule.walkDecls(/^padding(-inline)?$/, ({ prop, value }) => {
      const [first, right = first, , left = right] = postcss.list.space(value);
      found = prop === 'padding' ? { left, right } : { left: first, right };
    });
  });
  return found;
};
// The length in pixels when only one side of the screen has a notch.
const pixels = (value, width, side) =>
  new Function(
    `return ${value
      .replace(/env\(safe-area-inset-(\w+)\)/g, (_, name) => (name === side ? NOTCH : 0))
      .replace(/([\d.]+)%/g, (_, share) => (share * width) / 100)
      .replaceAll('px', '')
      .replace(/\bmax\(/g, 'Math.max(')}`,
  )();

it.each([
  [568, 47, 38],
  [500, 47, 24],
  [844, 176, 176],
])('keeps the results clear of a notch on either side at %s px', (width, notched, free) => {
  const margin = Math.max(0, (width - 540) / 2);
  const padding = sides('VictoryModal.vue', '.arcade-results', width);
  for (const [side, other] of [
    ['left', 'right'],
    ['right', 'left'],
  ]) {
    expect(margin + pixels(padding[side], width, side)).toBe(notched);
    expect(margin + pixels(padding[other], width, side)).toBe(free);
  }
});

it('keeps the chest opening clear of a notch on either side of a small phone', () => {
  const padding = sides('RewardChest.vue', '.arcade-chest', 568);
  for (const side of ['left', 'right']) expect(pixels(padding[side], 568, side)).toBe(NOTCH);
});
