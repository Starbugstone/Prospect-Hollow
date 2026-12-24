// Chest tiers before and after, from measure-campaign's board results (Node 24 Docker):
// node scripts/measure-chest-tiers.mjs normal.json [more-seeds.json ...]
// PLAYER=quick PRIZE=coins measures one slice; every row names its slice, so slices can run
// in parallel and be read together.
// The same boards, thinking times and prize rolls are replayed with every score and speed
// chest held at Crystal ("before", exactly the version 3 rewards) and with its real tier.
//
// The simulator has no human clock, so time is a stated model, not a measurement: the play
// clock counts only the moments a player can act, so a run takes its turns × seconds of
// thought per move, with a seeded lognormal spread (sigma 0.3) from run to run.
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
const runs = process.argv
  .slice(2)
  .flatMap((path) => JSON.parse(readFileSync(path, 'utf8')).results);
const only = (name, values) =>
  process.env[name] ? values.filter((value) => value === process.env[name]) : values;
const SECONDS_PER_MOVE = { quick: 2, typical: 3.5, careful: 6 };
const PLAYERS = only('PLAYER', Object.keys(SECONDS_PER_MOVE));
// Which prize the player stops on: the weighted automatic roll, always coins (the most
// coins a chest can give), or always the emptiest power.
const PRIZES = only('PRIZE', ['automatic', 'coins', 'powers']);
const POWERS_USED_PER_PUZZLE = 2;
const BANDS = [1, 13, 37, 73, 145, 241, 325, 403, 547];
const loader = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
});
const random = (seed) => {
  let state = seed * 7919;
  return () => ((state = (state * 16807) % 2147483647) - 1) / 2147483646;
};
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
try {
  const load = (file) => loader.ssrLoadModule(`/src/${file}.js`);
  const { runChests, POWERS, LEVEL_COUNT } = await load('data/campaign');
  const { CHEST_ECONOMY_VERSION, chestCoinReward } = await load('data/economy');
  const { CHEST_TIERS, CHEST_TIER_START_LEVEL } = await load('data/chestTiers');
  const rewards = await load('data/rewards');
  const { grantChapterGift } = await load('data/journey');
  const { ERAS } = await load('data/eras');
  const { createTown, BANDIT_EVENT } = await load('data/town');
  const rules = await load('game/town/TownRules');
  const eras = await load('game/town/TownEras');
  const seeds = [...new Set(runs.map((run) => run.seed))];
  const bySeed = new Map(seeds.map((seed) => [seed, runs.filter((run) => run.seed === seed)]));
  for (const [seed, list] of bySeed)
    if (list.length !== LEVEL_COUNT || list.some((run, i) => run.id !== i + 1 || !run.complete))
      throw Error(`Seed ${seed} needs a complete contiguous campaign`);

  const finalEra = ERAS.filter((era) => era.enabled !== false).at(-1).id;
  function play(seed, player, prize, tiered) {
    const list = bySeed.get(seed);
    const think = random(seed * 31 + 7),
      roll = random(seed * 17 + 3);
    const state = {
      town: createTown(),
      powers: POWERS.map((power) => ({ ...power, quantity: 0 })),
      builderHammers: 0,
      pendingChests: [],
    };
    const ledger = [],
      eraAt = {};
    let pity = 0;
    const visit = () => {
      state.town = rules.scheduleRaid(state.town, () => 0);
      state.town = rules.banditEncounter(state.town, () => 0) ?? state.town;
      for (const p of Object.values(state.town.projects).filter(rules.constructionReady))
        state.town = rules.reinforceRaid(rules.finishConstruction(state.town, p.id, p.stage));
      if (state.town.events[BANDIT_EVENT]) state.town.events[BANDIT_EVENT].seen = true;
      if (eras.eraGate(state.town).townComplete) eraAt[state.town.era] ??= state.town.completedRuns;
      if (eras.eraGate(state.town).available) {
        state.town = eras.advanceEra(state.town, state.town.era);
        state.town.transition.pending = false;
      }
      for (let n = 0; n < 150; n++) {
        const goal = rules.nextGoal(state.town);
        if (!goal) break;
        const built =
          state.builderHammers && rules.buildWithHammer(state.town, goal.id, goal.stage);
        const next = built || (!goal.reason && rules.purchase(state.town, goal.id, goal.stage));
        if (!next) break;
        if (built) state.builderHammers--;
        state.town = next;
      }
    };
    visit();
    // A measurement horizon, never a gameplay limit. After the last level the player
    // replays the final chapter's six measured boards.
    for (let n = 1; n <= LEVEL_COUNT * 2 && !eraAt[finalEra]; n++) {
      const run = list[n <= LEVEL_COUNT ? n - 1 : LEVEL_COUNT - 6 + ((n - LEVEL_COUNT - 1) % 6)];
      state.town.completedRuns++;
      state.town = rules.advanceConstruction(state.town);
      if (n <= LEVEL_COUNT && n % 6 === 0) grantChapterGift(state, n / 6);
      const normal = Math.sqrt(-2 * Math.log(1 - think())) * Math.cos(2 * Math.PI * think());
      const elapsedMs = run.turns * SECONDS_PER_MOVE[player] * Math.exp(0.3 * normal) * 1000;
      const chests = runChests(run.score, run.chestTarget, elapsedMs, run.speedTargetMs, run.id);
      const entry = { id: run.id, n, mining: run.coins, coins: 0, tier: 0, powers: 0, stored: 0 };
      for (const { source, tier } of chests) {
        entry[source] = tier;
        const terms = {
          levelId: run.id,
          economyVersion: CHEST_ECONOMY_VERSION,
          era: state.town.era,
          ...(tier ? { tier: tiered ? tier : CHEST_TIERS[0].id } : {}),
        };
        const forced =
          pity >= 9 &&
          (rewards.chestRewardFits(state, rewards.chestReward('builder-hammer'))
            ? 'builder-hammer'
            : 'coins');
        const rolled = rewards.rollChestReward(roll, state).id;
        const emptiest = [...state.powers].sort((a, b) => a.quantity - b.quantity)[0].id;
        const saved = forced || rolled;
        // The pity counter follows the saved prize, whatever the player then stops on.
        pity = saved === 'builder-hammer' ? 0 : pity + 1;
        const id = prize === 'automatic' ? saved : prize === 'coins' ? 'coins' : emptiest;
        const before = state.town.coins;
        const granted = rewards.grantChest(state, rewards.pendingChestReward(id, terms), terms);
        entry.coins += state.town.coins - before;
        entry.tier += granted.tierCoins ?? 0;
        if (granted.kind === 'power') entry.powers += granted.quantity;
      }
      for (let used = 0; used < POWERS_USED_PER_PUZZLE; used++) {
        const fullest = [...state.powers].sort((a, b) => b.quantity - a.quantity)[0];
        if (fullest.quantity) fullest.quantity--;
      }
      state.town.coins += run.coins;
      visit();
      ledger.push(entry);
    }
    return { ledger, eraAt };
  }

  const bandOf = (id) => BANDS.findLast((start) => id >= start);
  const label = (start, i) => `${start}–${(BANDS[i + 1] ?? LEVEL_COUNT + 1) - 1}`;
  const share = (part, whole) => +((100 * part) / whole).toFixed(1);
  const report = {
    model: {
      seeds,
      SECONDS_PER_MOVE,
      spread: 0.3,
      POWERS_USED_PER_PUZZLE,
      CHEST_TIERS,
      CHEST_TIER_START_LEVEL,
    },
    scoreTiers: [],
    speedTiers: [],
    rewards: [],
    eras: [],
    replay: [],
    stalling: [],
  };
  const all = {};
  for (const player of PLAYERS)
    for (const prize of PRIZES)
      for (const tiered of [false, true])
        all[`${player}/${prize}/${tiered}`] = seeds.map((seed) =>
          play(seed, player, prize, tiered),
        );
  const entries = (key) => all[key].flatMap(({ ledger }) => ledger);
  const tiersOf = (rows, source) =>
    Object.fromEntries(
      CHEST_TIERS.map(({ id }) => [
        id,
        share(rows.filter((r) => r[source] === id).length, rows.length),
      ]),
    );
  for (const [i, start] of BANDS.entries()) {
    const campaign = (key) =>
      entries(key).filter((r) => r.n <= LEVEL_COUNT && bandOf(r.id) === start);
    report.scoreTiers.push({
      levels: label(start, i),
      ...tiersOf(campaign(`${PLAYERS[0]}/${PRIZES[0]}/true`), 'score'),
    });
    for (const player of PLAYERS)
      report.speedTiers.push({
        levels: label(start, i),
        player,
        ...tiersOf(campaign(`${player}/${PRIZES[0]}/true`), 'speed'),
      });
  }
  const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
  for (const player of PLAYERS)
    for (const prize of PRIZES)
      for (const [i, start] of [[-1, 0], ...BANDS.entries()]) {
        const pick = (tiered) =>
          entries(`${player}/${prize}/${tiered}`).filter(
            (r) => r.n <= LEVEL_COUNT && (!start || bandOf(r.id) === start),
          );
        const before = pick(false),
          after = pick(true);
        const mining = sum(before, 'mining');
        report.rewards.push({
          player,
          prize,
          levels: start ? label(start, i) : 'all',
          miningPerPuzzle: Math.round(mining / before.length),
          chestCoinsBefore: Math.round(sum(before, 'coins') / before.length),
          chestCoinsAfter: Math.round(sum(after, 'coins') / after.length),
          extraShareOfMining: share(sum(after, 'coins') - sum(before, 'coins'), mining),
          extraShareOfIncome: share(
            sum(after, 'coins') - sum(before, 'coins'),
            mining + sum(before, 'coins'),
          ),
          powersBefore: +(sum(before, 'powers') / before.length).toFixed(2),
          powersAfter: +(sum(after, 'powers') / after.length).toFixed(2),
        });
      }
  for (const player of PLAYERS)
    for (const prize of PRIZES) {
      const at = (tiered, era) =>
        median(all[`${player}/${prize}/${tiered}`].map(({ eraAt }) => eraAt[era]));
      report.eras.push({
        player,
        prize,
        ...Object.fromEntries(
          ERAS.filter((era) => era.enabled !== false).map(({ id }) => [
            id,
            [at(false, id), at(true, id)],
          ]),
        ),
      });
    }
  // Replaying one band for ever, at its best: both chests Celestial, coins every time.
  for (const [i, start] of BANDS.entries()) {
    const band = runs.filter((run) => bandOf(run.id) === start);
    const chest = mean(band.map((run) => chestCoinReward(run.id, CHEST_ECONOMY_VERSION, finalEra)));
    const best = start >= CHEST_TIER_START_LEVEL ? 1 + CHEST_TIERS.at(-1).purse : 1;
    const mining = mean(band.map((run) => run.coins));
    const turns = mean(band.map((run) => run.turns));
    report.replay.push({
      levels: label(start, i),
      turns: +turns.toFixed(1),
      perPuzzleBefore: Math.round(mining + 2 * chest),
      perPuzzleBestAfter: Math.round(mining + 2 * chest * best),
      perMoveBefore: Math.round((mining + 2 * chest) / turns),
      perMoveBestAfter: Math.round((mining + 2 * chest * best) / turns),
    });
    // Playing on past the score target, with the goals left unfinished, to reach the top
    // score tier: what those extra moves already mine, against what the tier adds.
    if (start < CHEST_TIER_START_LEVEL) continue;
    const extraMoves = mean(
      band.map(
        (run) => (run.chestTarget * (CHEST_TIERS.at(-1).scoreTimes - 1)) / (run.score / run.turns),
      ),
    );
    report.stalling.push({
      levels: label(start, i),
      extraMoves: +extraMoves.toFixed(1),
      minedMeanwhile: Math.round((extraMoves * mining) / turns),
      topPurse: Math.round(chest * CHEST_TIERS.at(-1).purse),
    });
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  await loader.close();
}
