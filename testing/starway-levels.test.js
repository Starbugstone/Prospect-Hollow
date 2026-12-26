import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { CHAPTERS, LEVEL_COUNT } from '../src/data/campaign';
import { chapterPalettes } from '../src/data/hollowMineLevels';
import { LEVEL_NAMES } from '../src/data/levelNames';
import { mineThemeAppearance } from '../src/data/mineThemes';
import { STAR_SCORE_TARGETS } from '../src/data/starScoreTargets';
import { STARWAY_FIRST_LEVEL, STARWAY_PLANS } from '../src/data/starwayLevels';
import { hasSealedChambers } from '../src/game/engine/Breakthroughs';
import { generateLevelConfigs, levelConfig } from '../src/game/engine/LevelGenerator';
import { useCampaignStore } from '../src/stores/campaignStore';
import { useGameStore } from '../src/stores/gameStore';
import { simulateCampaignLevel } from './helpers/campaignSimulation';

const levels = generateLevelConfigs();
const starway = levels.slice(STARWAY_FIRST_LEVEL - 1);
const done = (last, stars = 3) =>
  Object.fromEntries(Array.from({ length: last }, (_, i) => [i + 1, { score: 1, stars }]));

beforeEach(() => setActivePinia(createPinia()));
afterEach(() => useGameStore().cancelHint());

describe('chapters 102–115, levels 607–690', () => {
  it('keeps all 606 shipped levels identical', () => {
    // Captured on preprod before this append; only random gem ids are normalized.
    const payload = JSON.stringify({
      levels: generateLevelConfigs(606).map(({ board, ...level }) => ({
        ...level,
        board: board.map((gem) => (gem ? gem.type : null)),
      })),
      stars: STAR_SCORE_TARGETS.slice(0, 606),
      names: LEVEL_NAMES.slice(0, 606),
      chapters: CHAPTERS.slice(0, 101),
    });
    expect(createHash('sha256').update(payload).digest('hex')).toBe(
      '149b8134087957220c2a31e9d9e62fde55c386907e95b3f830f16b77417095aa',
    );
  });

  it('appends fourteen six-level chapters, each with its own names and scenery', () => {
    expect(STARWAY_FIRST_LEVEL).toBe(607);
    expect(starway.slice(0, 84).map(({ id }) => id)).toEqual(
      Array.from({ length: 84 }, (_, i) => 607 + i),
    );
    expect(CHAPTERS.slice(101, 115).map(({ id }) => id)).toEqual(STARWAY_PLANS.map(({ id }) => id));
    expect(new Set(LEVEL_NAMES).size).toBe(LEVEL_COUNT);
    for (const [index, plan] of STARWAY_PLANS.entries()) {
      expect(LEVEL_NAMES.slice(606 + index * 6, 612 + index * 6)).toEqual(
        plan.stops.map((stop) => `${plan.name}: ${stop}`),
      );
      expect(mineThemeAppearance(plan.id).decorations.length, plan.id).toBeGreaterThan(0);
    }
  });

  it('turns the color sets over with each act', () => {
    const palettes = (chapter) => CHAPTERS[chapter - 1].palettes;
    for (const [chapter, act] of [
      [102, 30],
      [103, 30],
      [104, 36],
      [109, 36],
      [110, 42],
      [115, 42],
    ])
      expect(palettes(chapter), `chapter ${chapter}`).toEqual(chapterPalettes(act));
  });

  it('names no town building, since the mine is not gated by the town era', () => {
    for (const level of starway) {
      const text = `${LEVEL_NAMES[level.id - 1]} ${level.tip}`;
      expect(text, `level ${level.id}`).not.toMatch(/New Hollow|commission|town|village|valley/i);
    }
  });

  it('lets a chamber sealed in an upside-down cavern fall up once it opens', () => {
    const upside = starway.filter(
      ({ tiles }) => hasSealedChambers(tiles) && tiles.some((tile) => tile.fall === 'up'),
    );
    expect(upside.map(({ id }) => id)).toEqual([667, 668, 669, 670, 671, 672]);
    for (const { id, tiles } of upside)
      expect(
        tiles.filter((tile) => tile.sealed && tile.fall !== 'up'),
        `level ${id}`,
      ).toEqual([]);
  });

  // Three full games per level need headroom on slower Docker workers.
  it('completes every level in hint-led play on held-out seeds', () => {
    for (const level of starway)
      for (const seed of [101, 102, 103])
        expect(simulateCampaignLevel(level, seed), `level ${level.id} seed ${seed}`).toMatchObject({
          remaining: false,
          layers: 0,
          relics: 0,
          ore: 0,
        });
  }, 300000);
});

describe('a player who had finished all 606 levels', () => {
  const returning = (buildings = {}) => {
    const campaign = useCampaignStore();
    campaign.records = done(606);
    Object.assign(campaign.town.buildings, buildings);
    return campaign;
  };

  it('keeps every record and is offered level 607', () => {
    const campaign = returning();
    expect(campaign.nextLevel).toBe(607);
    expect(campaign.nextMiningLevel).toBe(607);
    expect(campaign.canPlay(607)).toBe(true);
    expect(campaign.canPlay(608)).toBe(false);
    expect(campaign.records).toEqual(done(606));
    expect(campaign.completion).toMatchObject({
      perfect: 606,
      total: LEVEL_COUNT,
      complete: false,
      unplayed: LEVEL_COUNT - 606,
    });
    const game = useGameStore();
    game.bootstrap();
    expect(game.startLevel(607)).toBe(true);
    expect(game.currentLevelId).toBe(607);
    game.exitLevel();
  });

  it('is never trapped: replays follow the museum, or return once the new levels are done', () => {
    // The current rule (docs/economy-balance.md): the museum opens replays at any time, and
    // a finished campaign opens them without it.
    expect(returning({ museum: 1 }).canReplay).toBe(true);
    const campaign = returning({ museum: 0 });
    expect(campaign.canReplay).toBe(false);
    expect(campaign.canPlay(campaign.nextLevel)).toBe(true);
    campaign.records = done(LEVEL_COUNT - 1);
    expect(campaign.canReplay).toBe(false);
    expect(campaign.nextMiningLevel).toBe(LEVEL_COUNT);
    campaign.records = done(LEVEL_COUNT);
    expect(campaign.newLevelsLeft).toBe(false);
    expect(campaign.canReplay).toBe(true);
    for (const id of [1, 606, LEVEL_COUNT]) expect(campaign.canPlay(id), `level ${id}`).toBe(true);
  });

  it('completes the campaign at level 690 with three stars everywhere', () => {
    const campaign = useCampaignStore();
    campaign.records = done(LEVEL_COUNT);
    expect(campaign.completion).toMatchObject({ complete: true, unplayed: 0 });
    expect(levelConfig(690).chapterName).toBe('First light');
  });
});
