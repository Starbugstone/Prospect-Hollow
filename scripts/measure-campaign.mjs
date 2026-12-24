// Compare deterministic, hint-led playthroughs with another checkout:
// node scripts/measure-campaign.mjs [path-to-checkout] [seedCount] [levelCount] [ids]
// Seeds are independent: FIRST_SEED=11 measures seeds 11.. so batches can run in parallel.
// HINT_SHARE=0.5 models a less skilled player: half the turns follow the best hint and the
// others play any legal move at random. The default, 1, always plays the best hint.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
const source = resolve(process.argv[2] ?? '.', 'src');
const seedCount = Number(process.argv[3] ?? 0);
const requestedCount = process.argv[4] ? Number(process.argv[4]) : undefined;
const selectedIds = process.argv[5]?.split(',').map(Number);
const firstSeed = Number(process.env.FIRST_SEED ?? 1);
// A fixed number of moves defines a diagnostic continuous visit, not a gameplay
// allowance. Keep resolving after objectives are gone, as the live continuous mode does.
const hintShare = Number(process.env.HINT_SHARE ?? 1);
const continuousMoves = Number(process.env.CONTINUOUS_VISIT_MOVES ?? 0);
const seeds = seedCount ? Array.from({ length: seedCount }, (_, i) => i + firstSeed) : [1, 19, 73];
const moduleAt = (file) => import(pathToFileURL(resolve(source, file)));
const { generateLevelConfigs } = await moduleAt('game/engine/LevelGenerator.js');
const { MatchEngine } = await moduleAt('game/engine/MatchEngine.js');
const { HintEngine } = await moduleAt('game/engine/HintEngine.js');
const { TileManager } = await moduleAt('game/engine/TileManager.js');
const { BOARD_BONUSES, canSwapGem, layerCount } = await moduleAt('game/engine/TileRules.js');
const { GEM_TYPES } = await moduleAt('game/engine/GemFactory.js');
const { detectBonusFromMatches } = await moduleAt('game/engine/MatchPatterns.js');
const { recoverBoard } = await moduleAt('game/engine/BoardRecovery.js').catch((error) => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return { recoverBoard: () => null };
});
// Older comparison checkouts predate ore orders. Keep those runs comparable.
const mechanics = await moduleAt('game/engine/ChapterMechanics.js').catch((error) => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return { advanceOreOrders() {}, remainingOre: () => 0 };
});
// Vite resolves the shared economy modules exactly as it does in the app.
const loader = await createServer({
  root: resolve(source, '..'),
  server: { middlewareMode: true },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
});
const { cascadeTier, clearScore, simultaneousMatchCount } = await loader.ssrLoadModule(
  '/src/game/engine/MatchRewards.js',
);
const { getStars } = await loader.ssrLoadModule('/src/data/campaign.js');
const rules = await loader.ssrLoadModule('/src/game/town/TownRules.js');
const { createTown, BANDIT_EVENT } = await loader.ssrLoadModule('/src/data/town.js');
const { eraGate, advanceEra } = await loader.ssrLoadModule('/src/game/town/TownEras.js');
// Checkouts predating TNT storage or Town Honours report no capacity or mine elements.
const { bonusCapacity } = await loader
  .ssrLoadModule('/src/data/rewards.js')
  .catch(() => ({ bonusCapacity: () => null }));
const { levelElements, consumedElements } = await loader
  .ssrLoadModule('/src/data/honours.js')
  .catch(() => ({ levelElements: () => ({}) }));
const allLevels = generateLevelConfigs(requestedCount);
const levelCount = allLevels.length;
const engine = new MatchEngine(),
  hints = new HintEngine(),
  manager = new TileManager();
// Any swap the board accepts: one that matches, or one that moves a bonus.
const randomMove = (board, tiles, cols, rows) => {
  const swaps = [];
  for (let a = 0; a < board.length; a++)
    for (const b of [a % cols < cols - 1 ? a + 1 : -1, a + cols]) {
      if (b < 0 || !canSwapGem(board[a], tiles[a]) || !canSwapGem(board[b], tiles[b])) continue;
      const usesBonus = [a, b].some((index) => BOARD_BONUSES.includes(board[index].type));
      if (usesBonus || engine.evaluateSwap(board, cols, rows, a, b, tiles).matches.length)
        swaps.push({ swap: { aIndex: a, bIndex: b }, usesBonus });
    }
  return swaps[Math.floor(Math.random() * swaps.length)] ?? null;
};
const results = [];
const originalRandom = Math.random;
try {
  for (const level of allLevels.filter((level) => !selectedIds || selectedIds.includes(level.id))) {
    for (const seed of seeds) {
      let randomState = level.id * seed * 7919;
      Math.random = () => {
        randomState = (randomState * 16807) % 2147483647;
        return (randomState - 1) / 2147483646;
      };
      let board = level.board.map((gem) => (gem ? { ...gem } : null));
      const tiles = level.tiles.map((tile) => ({ ...tile }));
      const oreOrders = (level.oreOrders ?? []).map((order) => ({ ...order }));
      const cols = level.boardCols,
        rows = level.boardRows;
      const gemTypes =
        level.boardLayout.gemTypes ?? GEM_TYPES.slice(0, level.boardLayout.gemTypeCount);
      let turns = 0,
        shuffles = 0;
      let deadShuffles = 0,
        boardBonusMoves = 0,
        craftedBonuses = 0,
        coreBonuses = 0,
        sporeBursts = 0,
        blastOnlyHits = 0,
        diagonalPearlDrops = 0;
      const blastHealth = tiles.map((tile) => (tile.bonusOnly ? tile.health : 0));
      let jewels = 0,
        score = 0,
        fusions = 0,
        maxCombo = 1,
        steps = 0;
      const fusionKeys = new Set();
      const fusionsByKey = {};
      const gems = {};
      const continuousScoreMilestones = {};
      const comboCounts = {},
        multiMatchCounts = {};
      const remaining = () =>
        tiles.some((tile) => layerCount(tile) > 0) ||
        board.some((gem) => gem?.type === 'relic') ||
        mechanics.remainingOre(oreOrders) > 0;
      while (
        (continuousMoves ? turns < continuousMoves : remaining() && turns < 400 / hintShare) &&
        shuffles < 30 / hintShare
      ) {
        const move =
          (hintShare < 1 && Math.random() >= hintShare && randomMove(board, tiles, cols, rows)) ||
          hints.findBestMove(board, tiles, cols, rows, { oreOrders });
        let evaluation;
        if (move) {
          evaluation = move.activateInPlace
            ? engine.evaluateActivation(board, cols, rows, move.swap.aIndex, tiles)
            : engine.evaluateSwap(board, cols, rows, move.swap.aIndex, move.swap.bIndex, tiles);
          turns++;
          deadShuffles = 0;
          if (move.usesBonus || move.activateInPlace) boardBonusMoves++;
        } else {
          const indices = board.flatMap((gem, index) =>
            canSwapGem(gem, tiles[index]) ? [index] : [],
          );
          for (let i = indices.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [board[indices[i]], board[indices[j]]] = [board[indices[j]], board[indices[i]]];
          }
          const matches = engine.findMatches(board, cols, rows, tiles);
          const bonuses = detectBonusFromMatches(matches);
          for (const bonus of bonuses)
            board[bonus.index] = { ...board[bonus.index], type: bonus.type };
          deadShuffles++;
          if (!matches.length && deadShuffles >= 3)
            board = recoverBoard(board, tiles, cols, rows) ?? board;
          evaluation = {
            board,
            matches,
            bonuses,
          };
          shuffles++;
        }
        const resolution = manager.getResolution({ ...evaluation, tiles, cols, rows, gemTypes });
        board = resolution.board;
        if (tiles.some((tile, index) => tile.type === 'void' && board[index] !== null))
          throw new Error('Resolution filled a permanent void');
        mechanics.advanceOreOrders(oreOrders, resolution.steps);
        steps += resolution.steps.length;
        resolution.steps.forEach((step, index) => {
          craftedBonuses += (step.bonuses ?? []).filter((bonus) => bonus.core === undefined).length;
          coreBonuses += (step.bonuses ?? []).filter((bonus) => bonus.core !== undefined).length;
          sporeBursts += step.sporeBursts?.length ?? 0;
          diagonalPearlDrops += (step.drops ?? []).filter(
            (drop) => drop.gem?.type === 'relic' && drop.from % cols !== drop.to % cols,
          ).length;
          for (const update of step.tileUpdates ?? []) {
            if (update.health === undefined || !tiles[update.index].bonusOnly) continue;
            blastOnlyHits += Math.max(0, blastHealth[update.index] - update.health);
            blastHealth[update.index] = update.health;
          }
          // Keep comparisons with checkouts predating the shared score helper usable.
          score += clearScore
            ? clearScore(step, index)
            : (step.cleared?.length ?? 0) * 100 * cascadeTier(step, index);
          if (continuousMoves)
            for (const goal of [25000, 100000, 500000])
              if (score >= goal) continuousScoreMilestones[goal] ??= turns;
          jewels += step.collectedJewels?.length ?? 0;
          // Honours count a swap fusion by its key; the recovery sweep's fusion has none.
          if (step.bonusFusion?.key) {
            fusions++;
            fusionKeys.add(step.bonusFusion.key);
            fusionsByKey[step.bonusFusion.key] = (fusionsByKey[step.bonusFusion.key] ?? 0) + 1;
          }
          for (const { type } of step.collectedJewels ?? []) gems[type] = (gems[type] ?? 0) + 1;
          if (!step.cleared?.length) return;
          const tier = cascadeTier(step, index),
            matches = simultaneousMatchCount(step);
          maxCombo = Math.max(maxCombo, tier);
          if (tier >= 2) comboCounts[tier] = (comboCounts[tier] ?? 0) + 1;
          if (matches >= 2) multiMatchCounts[matches] = (multiMatchCounts[matches] ?? 0) + 1;
        });
      }
      const bonuses = board.filter((g) => ['bomb', 'rainbow', 'cross'].includes(g?.type)).length;
      results.push({
        id: level.id,
        seed,
        ...(hintShare < 1 ? { hintShare } : {}),
        turns,
        // Resolved cascade steps: with the turns, a base for modelling a person's time.
        steps,
        shuffles,
        complete: !remaining(),
        score,
        maxCombo,
        chestTarget: level.chestTarget,
        speedTargetMs: level.speedTargetMs,
        starScoreTarget: level.starScoreTarget ?? level.chestTarget,
        stars: getStars(score, level.starScoreTarget ?? level.chestTarget, maxCombo),
        remainingOre: mechanics.remainingOre(oreOrders),
        boardBonusMoves,
        craftedBonuses,
        coreBonuses,
        sporeBursts,
        blastOnlyHits,
        diagonalPearlDrops,
        jewels,
        gems,
        fusions,
        fusionKeys: [...fusionKeys].sort(),
        fusionsByKey,
        mine: continuousMoves
          ? consumedElements(level, { board, tiles, oreOrders })
          : levelElements(level),
        ...(continuousMoves ? { visitMoves: continuousMoves, continuousScoreMilestones } : {}),
        coins: rules.miningPayout(jewels, bonuses, comboCounts, multiMatchCounts, level.id),
      });
    }
  }
} finally {
  Math.random = originalRandom;
  await loader.close();
}
const chapters = Array.from({ length: Math.ceil(levelCount / 6) }, (_, chapter) => {
  const runs = results.filter((run) => Math.floor((run.id - 1) / 6) === chapter);
  const turns = runs.map((run) => run.turns).sort((a, b) => a - b);
  return {
    chapter: chapter + 1,
    median: turns[Math.floor(turns.length / 2)],
    p90: turns[Math.ceil(turns.length * 0.9) - 1],
    max: turns.at(-1),
    shuffles: runs.reduce((sum, run) => sum + run.shuffles, 0),
    medianCoins: runs.map((r) => r.coins).sort((a, b) => a - b)[Math.floor(runs.length / 2)],
  };
});
// Conservative economy: only normal mining payouts; no chests, hammers,
// passive income or bounties. Buy suggested projects concurrently on each visit.
const villages = selectedIds
  ? []
  : seeds.map((seed) => {
      let town = createTown(),
        eraMilestones = {},
        frontierAt = null,
        completeAt = null,
        longestSavingGap = 0,
        savingGap = 0,
        loss = 0;
      const incidents = [],
        forgeCollections = [],
        tntCapacity = [];
      const visit = () => {
        town = rules.scheduleRaid(town, () => 0);
        town = rules.banditEncounter(town, () => 0) ?? town;
        for (const project of Object.values(town.projects).filter(rules.constructionReady))
          town = rules.reinforceRaid(rules.finishConstruction(town, project.id, project.stage));
        const raid = town.events[BANDIT_EVENT];
        if (raid && !raid.seen) {
          loss += raid.loss;
          incidents.push({
            atRun: town.completedRuns,
            era: town.era,
            kind: raid.kind ?? 'bandits',
            outcome: raid.outcome,
            loss: raid.loss,
          });
          town.events[BANDIT_EVENT] = { ...raid, seen: true };
        }
        if (eraGate(town).available) {
          eraMilestones[town.era] ??= town.completedRuns;
          frontierAt ??= town.completedRuns;
          town = advanceEra(town, town.era);
          town.transition.pending = false;
        }
        if (eraGate(town).townComplete) {
          eraMilestones[town.era] ??= town.completedRuns;
          if (!eraGate(town).next?.enabled) completeAt ??= town.completedRuns;
        }
        let bought = 0;
        for (let i = 0; i < 100; i++) {
          const goal = rules.nextGoal(town);
          if (!goal || goal.reason) break;
          town = rules.purchase(town, goal.id, goal.stage);
          bought++;
        }
        savingGap = bought || Object.keys(town.projects).length || completeAt ? 0 : savingGap + 1;
        longestSavingGap = Math.max(longestSavingGap, savingGap);
      };
      visit();
      for (const run of results.filter((r) => r.seed === seed)) {
        town.coins += run.coins;
        town.completedRuns++;
        town = rules.advanceConstruction(town);
        // Older checkouts have no forge. Collect each TNT as soon as it is ready,
        // ignoring TNT storage (a player who spends TNT never fills it).
        town = rules.advanceForge?.(town) ?? town;
        if (town.forge?.charge) {
          forgeCollections.push(town.completedRuns);
          tntCapacity.push(bonusCapacity(town));
          town = { ...town, forge: { progress: 0, charge: 0 } };
        }
        visit();
      }
      return {
        seed,
        era: town.era,
        eraMilestones,
        frontierAt,
        completeAt,
        longestSavingGap,
        raidLoss: loss,
        coins: town.coins,
        incidents,
        forgeCollections,
        tntCapacity,
      };
    });
console.log(JSON.stringify({ chapters, villages, results }, null, 2));
if (!continuousMoves && results.some((run) => !run.complete)) process.exitCode = 1;
