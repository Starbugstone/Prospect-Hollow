// Chest tiers before and after, from measure-campaign's board results (Node 24 Docker):
// node scripts/measure-chest-tiers.mjs boards.json [more-seeds.json ...]
// Each player needs its own boards: HINT_SHARE=1 (strong), 0.6 (typical) and 0.25 (weak).
// PLAYER=strong PRIZE=coins measures one slice; every row names its slice, so slices can run
// in parallel and be read together.
// The same boards, thinking times and prize rolls are replayed with every score and speed
// chest held at Crystal ("before", exactly the version 3 rewards) and with its real tier.
//
// The simulator has no human, so skill and time are a stated model, not a measurement. Skill
// is the share of turns that follow the best hint; the other turns are random legal moves.
// The play clock counts only the moments a player can act, so a run takes its turns ×
// seconds of thought per move, with a seeded lognormal spread (sigma 0.3) from run to run.
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
const runs = process.argv
  .slice(2)
  .flatMap((path) => JSON.parse(readFileSync(path, 'utf8')).results);
const only = (name, values) =>
  process.env[name] ? values.filter((value) => value === process.env[name]) : values;
const MODELS = {
  strong: { hintShare: 1, seconds: 2 },
  typical: { hintShare: 0.6, seconds: 3.5 },
  weak: { hintShare: 0.25, seconds: 6 },
};
const PLAYERS = only('PLAYER', Object.keys(MODELS));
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
  const boardsOf = (player) =>
    runs.filter((run) => (run.hintShare ?? 1) === MODELS[player].hintShare);
  const boards = new Map();
  for (const player of PLAYERS)
    for (const seed of seeds) {
      const list = boardsOf(player).filter((run) => run.seed === seed);
      if (list.length !== LEVEL_COUNT || list.some((run, i) => run.id !== i + 1 || !run.complete))
        throw Error(`${player} seed ${seed} needs a complete contiguous campaign`);
      boards.set(`${player}/${seed}`, list);
    }

  const finalEra = ERAS.filter((era) => era.enabled !== false).at(-1).id;
  function play(seed, player, prize, tiered) {
    const list = boards.get(`${player}/${seed}`);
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
      const elapsedMs = run.turns * MODELS[player].seconds * Math.exp(0.3 * normal) * 1000;
      const chests = runChests(run.score, run.chestTarget, elapsedMs, run.speedTargetMs, run.id);
      const entry = {
        id: run.id,
        n,
        mining: run.coins,
        minutes: elapsedMs / 60000,
        coins: 0,
        purse: 0,
        powers: 0,
        hammers: 0,
      };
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
        entry.purse += granted.tierCoins ?? 0;
        if (granted.kind === 'power') entry.powers += granted.quantity;
        if (granted.kind === 'builder-hammer') entry.hammers += granted.quantity;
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
      MODELS,
      spread: 0.3,
      POWERS_USED_PER_PUZZLE,
      CHEST_TIERS,
      CHEST_TIER_START_LEVEL,
    },
    tiers: [],
    rewards: [],
    eras: [],
    farming: [],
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
  // The share of finished runs that earn each tier. The rest earn no such chest.
  for (const player of PLAYERS)
    for (const [i, start] of [[-1, 0], ...BANDS.entries()]) {
      const rows = entries(`${player}/${PRIZES[0]}/true`).filter(
        (r) => r.n <= LEVEL_COUNT && (!start || bandOf(r.id) === start),
      );
      report.tiers.push({
        player,
        levels: start ? label(start, i) : 'all',
        score: tiersOf(rows, 'score'),
        speed: tiersOf(rows, 'speed'),
        anyCelestial: share(
          rows.filter((r) => [r.score, r.speed].includes('celestial')).length,
          rows.length,
        ),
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
          hammersBefore: sum(before, 'hammers') / seeds.length,
          hammersAfter: sum(after, 'hammers') / seeds.length,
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
  // A finished town choosing one level to replay for ever: coins (both chests stopped on
  // coins) and powers a minute, at the tiers this player's boards earn. `best` ranks every
  // level by its coins, `bestPurse` by the tiers' own coins alone.
  for (const player of PLAYERS) {
    const { seconds } = MODELS[player];
    const levels = Array.from({ length: LEVEL_COUNT }, (_, i) => i + 1).map((id) => {
      const own = boardsOf(player).filter((run) => run.id === id);
      const totals = own.map((run) => {
        const elapsedMs = run.turns * seconds * 1000;
        const chests = runChests(run.score, run.chestTarget, elapsedMs, run.speedTargetMs, id);
        const prize = chestCoinReward(id, CHEST_ECONOMY_VERSION, finalEra);
        const rule = (chest) => CHEST_TIERS.find((tier) => tier.id === chest.tier);
        return {
          minutes: elapsedMs / 60000,
          before: run.coins + chests.length * prize,
          purse: chests.reduce((total, chest) => total + prize * (rule(chest)?.purse ?? 0), 0),
          celestial: chests.filter((chest) => chest.tier === 'celestial').length,
          powers: chests.reduce((total, chest) => total + (rule(chest)?.powers ?? 1), 0),
          chests: chests.length,
        };
      });
      const minutes = sum(totals, 'minutes');
      const rate = (key) => sum(totals, key) / minutes;
      return {
        id,
        before: Math.round(rate('before')),
        after: Math.round(rate('before') + rate('purse')),
        purse: Math.round(rate('purse')),
        chests: +rate('chests').toFixed(2),
        powers: +rate('powers').toFixed(2),
        celestialPerRun: +mean(totals.map((run) => run.celestial)).toFixed(2),
      };
    });
    const top = (key, count = 5) => [...levels].sort((a, b) => b[key] - a[key]).slice(0, count);
    const band = (from, to) => {
      const rows = levels.filter(({ id }) => id >= from && id <= to);
      return Object.fromEntries(
        ['before', 'after', 'purse', 'chests', 'powers', 'celestialPerRun'].map((key) => [
          key,
          +mean(rows.map((row) => row[key])).toFixed(2),
        ]),
      );
    };
    report.farming.push({
      player,
      bestBefore: top('before'),
      best: top('after'),
      bestPurse: top('purse'),
      bestPowers: top('powers'),
      perMinute: Object.fromEntries(
        BANDS.map((start, i) => [label(start, i), band(start, (BANDS[i + 1] ?? Infinity) - 1)]),
      ),
    });
  }
  // Playing on past the score target, with the goals left unfinished, to reach the top score
  // tier: what those extra moves already mine, against what the tier adds.
  for (const player of PLAYERS)
    for (const [i, start] of BANDS.entries()) {
      if (start < CHEST_TIER_START_LEVEL) continue;
      const band = boardsOf(player).filter((run) => bandOf(run.id) === start);
      const chest = mean(
        band.map((run) => chestCoinReward(run.id, CHEST_ECONOMY_VERSION, finalEra)),
      );
      const extraMoves = mean(
        band.map(
          (run) =>
            (run.chestTarget * (CHEST_TIERS.at(-1).scoreTimes - 1)) / (run.score / run.turns),
        ),
      );
      const perMove = mean(band.map((run) => run.coins)) / mean(band.map((run) => run.turns));
      report.stalling.push({
        player,
        levels: label(start, i),
        extraMoves: +extraMoves.toFixed(1),
        minedMeanwhile: Math.round(extraMoves * perMove),
        topPurse: Math.round(chest * CHEST_TIERS.at(-1).purse),
      });
    }
  console.log(JSON.stringify(report, null, 2));
} finally {
  await loader.close();
}
