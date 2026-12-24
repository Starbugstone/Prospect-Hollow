import { expect, it } from 'vitest';
import { runChests } from '../src/data/campaign';
import {
  CHEST_TIERS,
  CHEST_TIER_START_LEVEL,
  nextScoreTier,
  scoreChestTier,
  speedChestTier,
} from '../src/data/chestTiers';

const sources = (chests) => chests.map(({ source }) => source);
const LEVEL = CHEST_TIER_START_LEVEL;

it('always gives a finished run one chest, and a completion chest has no tier', () => {
  expect(runChests(0, 9000, 500000, 60000, LEVEL)).toEqual([
    { source: 'completion', label: 'Completion chest' },
  ]);
  expect(sources(runChests(0, 0, null, 0, LEVEL))).toEqual(['completion']);
});

it('gives a score chest at the target and a speed chest without a completion chest', () => {
  expect(runChests(9000, 9000, 500000, 60000, LEVEL)).toEqual([
    { source: 'score', tier: 'crystal', label: 'Score chest' },
  ]);
  expect(sources(runChests(0, 9000, 30000, 60000, LEVEL))).toEqual(['speed']);
  expect(sources(runChests(9000, 9000, 60000, 60000, LEVEL))).toEqual(['score', 'speed']);
  // Missing the optional speed target never removes the chests already earned.
  expect(sources(runChests(9000, 9000, 60001, 60000, LEVEL))).toEqual(['score']);
});

it.each([
  [8999, null],
  [9000, 'crystal'],
  [13499, 'crystal'],
  [13500, 'radiant'],
  [17999, 'radiant'],
  [18000, 'celestial'],
  [900000, 'celestial'],
])('scores %i against a 9,000 target as %s', (score, tier) => {
  expect(scoreChestTier(score, 9000, LEVEL)).toBe(tier);
});

it.each([
  [60001, null],
  [60000, 'crystal'],
  [20001, 'crystal'],
  [20000, 'radiant'],
  [12001, 'radiant'],
  [12000, 'celestial'],
  [0.5, 'celestial'],
])('times %d ms against a 60-second target as %s', (elapsed, tier) => {
  expect(speedChestTier(elapsed, 60000, LEVEL)).toBe(tier);
});

it.each([0, -1, null, undefined, NaN])('earns no tier from a %s target or time', (value) => {
  expect(scoreChestTier(100000, value, LEVEL)).toBeNull();
  expect(speedChestTier(1000, value, LEVEL)).toBeNull();
  expect(speedChestTier(value, 60000, LEVEL)).toBeNull();
  expect(nextScoreTier(100, value, LEVEL)).toBeNull();
});

it('keeps the opening levels, and a missing level, at Crystal', () => {
  for (const level of [1, LEVEL - 1, undefined]) {
    expect(runChests(900000, 9000, 1, 60000, level).map(({ tier }) => tier)).toEqual([
      'crystal',
      'crystal',
    ]);
    expect(nextScoreTier(9000, 9000, level)).toBeNull();
  }
});

it('names the next score goal exactly where that tier begins', () => {
  for (const target of [500, 7500, 8333, 23501]) {
    let score = 0;
    for (const { id } of CHEST_TIERS) {
      const next = nextScoreTier(score, target, LEVEL);
      expect(next.id).toBe(id);
      expect(scoreChestTier(next.score - 1, target, LEVEL)).not.toBe(id);
      expect(scoreChestTier(next.score, target, LEVEL)).toBe(id);
      score = next.score;
    }
    expect(nextScoreTier(score, target, LEVEL)).toBeNull();
  }
});
