import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { CHAPTERS, LEVEL_COUNT } from '../src/data/campaign';
import { chapterPalettes } from '../src/data/hollowMineLevels';
import { LEVEL_NAMES } from '../src/data/levelNames';
import { mineThemeAppearance } from '../src/data/mineThemes';
import { STAR_SCORE_TARGETS } from '../src/data/starScoreTargets';
import { STARWAY_FIRST_LEVEL, STARWAY_PLANS } from '../src/data/starwayLevels';
import { obstaclesInLevel } from '../src/data/obstacles';
import { frenchText as fr } from '../scripts/eslint-french-text.js';
import { hasSealedChambers, openBreakthroughs } from '../src/game/engine/Breakthroughs';
import { traceCopies } from '../src/game/engine/CrystalMechanics';
import { isPlayableCell } from '../src/game/engine/BoardTopology';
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

  it('opens each sealed chamber only when its own wall is broken', () => {
    let checked = 0;
    for (const { id, tiles } of levels) {
      const names = new Set(tiles.flatMap((tile) => (tile?.sealed ? [tile.chamber] : [])));
      for (const name of names) {
        checked++;
        const own = tiles.flatMap((tile, index) => (tile?.waist === name ? [index] : []));
        const broken = tiles.map((tile) => ({
          ...tile,
          health: tile.waist === name ? 0 : tile.health,
        }));
        const others = tiles.map((tile) => ({
          ...tile,
          health: tile.waist && tile.waist !== name ? 0 : tile.health,
        }));
        const opened = (state) => {
          const step = { tileUpdates: [], spawns: [] };
          openBreakthroughs(
            structuredClone(state),
            step,
            Array(state.length).fill(null),
            () => ({}),
          );
          return step.breakthroughs ?? [];
        };
        expect(own.length, `level ${id} wall ${name}`).toBeGreaterThan(0);
        expect(opened(others), `level ${id} chamber ${name}`).not.toContain(name);
        expect(opened(broken), `level ${id} chamber ${name}`).toContain(name);
      }
    }
    expect(checked).toBeGreaterThan(24);
  });

  it('puts what a tip promises within reach of a print', () => {
    // Goals a single row or column of three through one stamp can reach at its partner.
    const printed = ({ tiles, boardCols: cols, boardRows: rows }) => {
      const reached = new Set();
      for (const [from, tile] of tiles.entries()) {
        if (tile.signal !== 'trace') continue;
        for (const [step, position, length] of [
          [1, from % cols, cols],
          [cols, Math.floor(from / cols), rows],
        ])
          for (let start = position - 2; start <= position; start++) {
            if (start < 0 || start + 2 >= length) continue;
            const indices = [0, 1, 2].map((n) => from + (start + n - position) * step);
            if (indices.some((index) => !isPlayableCell(tiles[index]))) continue;
            for (const copy of traceCopies(tiles, [{ type: 'ruby', indices }], cols, rows, true))
              for (const target of copy.targets) reached.add(target);
          }
      }
      return reached;
    };
    const goals = (level, kind) =>
      level.tiles.flatMap((tile, index) => (kind(tile) ? [index] : []));
    const signal = (name) => (tile) => tile.signal === name;
    const at = (id) => levels[id - 1];
    // Every one of them.
    for (const [id, kind] of [
      [650, signal('survey')],
      [655, signal('crossgrain')],
      [656, signal('crossgrain')],
    ]) {
      const cells = goals(at(id), kind);
      expect(cells.length, `level ${id}`).toBeGreaterThan(0);
      expect([...printed(at(id))], `level ${id}`).toEqual(expect.arrayContaining(cells));
    }
    // Some of them; the tip says which ones are left to the player.
    for (const [id, kind, minimum] of [
      [612, (tile) => tile.fossilGroup, 4],
      [657, signal('crossgrain'), 4],
      [660, signal('crossgrain'), 4],
      [685, signal('lantern'), 4],
      [685, signal('chord'), 2],
    ]) {
      const reached = printed(at(id));
      const cells = goals(at(id), kind).filter((index) => reached.has(index));
      expect(cells.length, `level ${id}`).toBeGreaterThanOrEqual(minimum);
    }
  });

  it('words the pearl and floatstone guides for the gravity of the board', () => {
    const guide = (id, obstacle) =>
      obstaclesInLevel(levels[id - 1].tiles, levels[id - 1].theme).find(
        (item) => item.id === obstacle,
      )?.instruction;
    // Slopes and one basket at the bottom; pearls and floatstones as first met.
    expect(guide(397, 'pearl')).toContain('roll inward');
    expect(guide(409, 'floatstone')).toMatch(/^Floatstones rise/);
    // Upside down, or turned over by a dial.
    for (const id of [669, 688]) {
      expect(guide(id, 'pearl'), `level ${id}`).toContain('down or up');
      expect(guide(id, 'floatstone'), `level ${id}`).toContain('against gravity');
      expect(guide(id, 'relic'), `level ${id}`).toBeUndefined();
    }
    // The picture and the words name the exits the cargo really reaches in play.
    const drawn = (id, obstacle) =>
      obstaclesInLevel(levels[id - 1].tiles, levels[id - 1].theme)
        .find((item) => item.id === obstacle)
        ?.exits.map(({ up }) => (up ? 'up' : 'down'));
    const upsideDown = levels.filter(({ tiles }) =>
      tiles.some((tile) => tile.exit && (tile.fall === 'up' || tile.gravitySwitch)),
    );
    expect(upsideDown.length).toBeGreaterThan(5);
    for (const { id } of upsideDown)
      for (const obstacle of ['pearl', 'relic', 'moon-gem', 'floatstone'])
        if (drawn(id, obstacle))
          expect(drawn(id, obstacle), `level ${id} ${obstacle}`).not.toEqual([]);
    const played = [397, 409, 604, 613, 639, 667, 669, 688].map((id) => levels[id - 1]);
    for (const level of played) {
      const reached = { relic: new Set(), floatstone: new Set() };
      simulateCampaignLevel(level, 101, {
        observe: ({ steps }) =>
          steps.forEach(({ collectedRelics = [] }) =>
            collectedRelics.forEach(({ index, gem }) =>
              reached[gem.float ? 'floatstone' : 'relic'].add(
                level.tiles[index].hatch ? 'up' : 'down',
              ),
            ),
          ),
      });
      for (const item of obstaclesInLevel(level.tiles, level.theme).filter(({ exits }) => exits)) {
        const kind = item.id === 'floatstone' ? 'floatstone' : 'relic';
        const exits = drawn(level.id, item.id);
        for (const exit of reached[kind])
          expect(exits, `level ${level.id} ${item.id}`).toContain(exit);
        if (exits.length === 1) expect([...reached[kind]], `level ${level.id}`).toEqual(exits);
        // Whatever leaves the usual way has a guide that says so.
        if (exits.includes(kind === 'relic' ? 'up' : 'down'))
          expect(item.instruction, `level ${level.id} ${item.id}`).toMatch(
            /basket at the bottom|hatch at the top|down or up/,
          );
      }
    }
    // A sloped board is only told about a blast gate where one may stand.
    expect(guide(503, 'pearl')).toContain('If a blast gate');
    for (const { tiles, theme, id } of levels)
      for (const { instruction } of obstaclesInLevel(tiles, theme))
        expect(fr[instruction], `level ${id}: ${instruction}`).toBeTruthy();
  }, 60000);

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
