import { expect, it } from 'vitest';

it('replaces Math.random without putting it back, as a failing test would', () => {
  Math.random = () => 0;
  expect(Math.random()).toBe(0);
});
it('starts the next test with its own seeded rolls', () => {
  expect(new Set(Array.from({ length: 5 }, () => Math.random())).size).toBe(5);
});
