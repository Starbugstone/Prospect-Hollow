import { expect, it } from 'vitest';
import { generateLevelConfigs } from '../../src/game/engine/LevelGenerator';
import { simulateCampaignLevel } from './campaignSimulation';

const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);

/**
 * Holds the chest targets of levels `first`–`last` to their calibration: 80% of the median
 * score over hint-led seeds 1–30 (node scripts/measure-campaign.mjs . 30 plays the same
 * seeds), to the nearest 500. Every calibration run must finish; the simulator's turn budget
 * is a diagnostic, never a gameplay move limit.
 */
export function checkChestCalibration(first, last) {
  const levels = generateLevelConfigs(last).slice(first - 1);

  it(`covers levels ${first}–${last}`, () => {
    expect(levels.map(({ id }) => id)).toEqual(
      Array.from({ length: last - first + 1 }, (_, i) => first + i),
    );
  });

  it.each(levels.map((level) => [level.id, level]))(
    'sets level %i’s chest at 80% of its median calibration score',
    (id, level) => {
      const runs = SEEDS.map((seed) => simulateCampaignLevel(level, seed));
      for (const run of runs) expect(run.remaining, `level ${id}`).toBe(false);
      const scores = runs.map((run) => run.score).toSorted((a, b) => a - b);
      const median = scores[Math.floor((scores.length - 1) / 2)];
      expect(level.chestTarget).toBe(Math.round((median * 0.8) / 500) * 500);
    },
    60000,
  );
}
