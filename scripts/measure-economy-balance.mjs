// Docker-only integrated probe. Consume measure-campaign's actual board results;
// all production, prices, progression, honours and VIP tours use runtime helpers.
// node scripts/measure-economy-balance.mjs normal.json continuous.json
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { loadValleyVipTour } from './vip-tour-harness.mjs';
const normal = JSON.parse(readFileSync(process.argv[2], 'utf8')).results;
const continuous = JSON.parse(readFileSync(process.argv[3], 'utf8')).results;
const loader = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
});
try {
  const load = (path) => loader.ssrLoadModule(`/src/${path}.js`);
  const rules = await load('game/town/TownRules');
  const moon = await load('data/moonstones');
  const h = await load('data/honours');
  const marks = await load('data/townLandmarks');
  const { createTown } = await load('data/town');
  const { eraGate, advanceEra } = await load('game/town/TownEras');
  // The required town ends with the last playable era, not with Twin Hollows.
  const { ERAS } = await load('data/eras');
  const FINAL_ERA = ERAS.filter((era) => era.enabled !== false).at(-1).id;
  const { miningDepthBonus } = await load('data/economy');
  const { CONTINUOUS_COIN_CAP } = await load('data/rewards');
  const { vipSpend, VIP_SPEND_VERSION } = await load('data/vipVisits');
  // Every authored level, and a fixed horizon of four campaigns' worth of victories.
  const { LEVEL_COUNT: LEVELS } = await load('data/campaign');
  const HORIZON = LEVELS * 4;
  const { valleyVipTour } = await loadValleyVipTour(load);
  const vipCache = new Map();
  // The authored-tour harness of measure-vip-income, applied to the CURRENT
  // unfinished town, one uninterrupted hour at a time. No rate extrapolation.
  function vipHour(town, seed) {
    const key = JSON.stringify([
      seed,
      town.era,
      town.buildings,
      town.buildingEras,
      town.buildingEraLevels,
      Object.keys(town.projects),
    ]);
    if (vipCache.has(key)) return vipCache.get(key);
    let purchases = 0;
    const dt = 0.1;
    const tour = valleyVipTour({ town, seed, dt, onPurchase: () => purchases++ });
    for (let tick = 0; tick < 3600 / dt; tick++) tour.frame(tick * dt);
    vipCache.set(key, purchases);
    return purchases;
  }
  const rankIds = h.HONOURS.definitions.filter(
    (r) =>
      ['new-hollow', 'moonstone-reserve', 'landmark-patron', 'endless-seam'].includes(r.family) ||
      ['gem-ruby-gold', 'fusion-gold'].includes(r.id),
  );
  const sites = marks.PERSONAL_AREAS.filter((a) => a.currency === 'moonstones');
  const patterns = [
    { id: 'A', visits: 0, collect: 1 },
    { id: 'B', visits: 1, collect: 10 },
    { id: 'C', visits: 3, collect: 10, hours: true, sales: true },
    { id: 'C-no-vip', visits: 3, collect: 10, hours: true, sales: true, noVip: true },
    { id: 'C-no-sale', visits: 3, collect: 10, hours: true },
    { id: 'C-no-vip-or-sale', visits: 3, collect: 10, hours: true, noVip: true },
    { id: 'C-no-extras', visits: 3, collect: 10 },
    { id: 'A-no-coin-landmarks', visits: 0, collect: 1, noCoinLandmarks: true },
    { id: 'C-deferred', visits: 3, collect: 10, hours: true, sales: true, deferred: true },
  ];
  const results = [];
  for (const seed of [1, 2, 3]) {
    const runs = normal.filter((r) => r.seed === seed);
    const visits = new Map(continuous.filter((r) => r.seed === seed).map((r) => [r.id, r]));
    if (runs.length !== LEVELS || runs.some((r, i) => r.id !== i + 1 || !r.complete))
      throw Error(`Expected ${LEVELS} complete normal levels per seed`);
    if (visits.size !== LEVELS || [...visits.values()].some((r) => r.turns !== 20))
      throw Error(`Expected ${LEVELS} complete 20-move samples per seed`);
    for (const pattern of patterns) {
      let town = createTown(),
        honours = h.createHonours(),
        now = 1800000000000,
        sold = 0,
        stoneSource = 0,
        collectionAt = null;
      const reached = {},
        eras = {},
        workshop = [],
        purchases = [],
        snapshots = {},
        ledger = [];
      const coinHistory = new Map(),
        gemHistory = new Map(),
        visitHistory = new Map();
      let bothPaid = null,
        bothComplete = null,
        townComplete = null;
      const totals = { mining: 0, saloon: 0, vip: 0, sales: 0, continuous: 0 };
      const note = () => {
        for (const rank of rankIds)
          if (!reached[rank.id] && rank.qualifies({ town, honours }))
            reached[rank.id] = town.completedRuns;
        if (sites.every((a) => marks.areaStage(town, a) === 5)) bothPaid ??= town.completedRuns;
        if (sites.every((a) => marks.areaShownStage(town, a) === 5))
          bothComplete ??= town.completedRuns;
      };
      function collect() {
        const stock = town.moonstoneProduction.stored;
        if (stock) {
          town = moon.earnMoonstones(town, stock);
          town.moonstoneProduction = { ...town.moonstoneProduction, stored: 0 };
        }
        // Sell half of all lifetime collected/gift stones, rounded down once.
        const quantity = pattern.sales ? Math.floor(town.moonstonesEarned / 2) - sold : 0;
        if (quantity) {
          const next = moon.sellMoonstoneBalance(town, quantity);
          if (!next) throw Error('Sale reservation overspent');
          town = next;
          sold += quantity;
          totals.sales += quantity * moon.MOONSTONE_ECONOMY.saleCoins;
        }
      }
      function visitTown() {
        for (const p of Object.values(town.projects).filter(rules.constructionReady)) {
          town = rules.finishConstruction(town, p.id, p.stage);
          if (p.id === 'moonstoneWorkshop')
            workshop.push({ at: town.completedRuns, level: town.buildings[p.id] });
        }
        for (const a of marks.PERSONAL_AREAS) {
          const work = marks.monumentWork(town, a);
          if (work?.ready) town = marks.unveilLandmark(town, a.id, work.level);
        }
        if (town.completedRuns % pattern.collect === 0 && collectionAt !== town.completedRuns) {
          collect();
          collectionAt = town.completedRuns;
        }
        if (eraGate(town).available) {
          town = advanceEra(town, town.era);
          town.transition.pending = false;
          eras[town.era] = town.completedRuns;
        }
        if (town.era === FINAL_ERA && eraGate(town).townComplete)
          townComplete ??= town.completedRuns;
        for (let n = 0; n < 100; n++) {
          const goal = rules.nextGoal(town);
          if (!goal || goal.reason) break;
          town = rules.purchase(town, goal.id, goal.stage);
        }
        // Sponsor each coin foundation, after progression purchases, as in the
        // honours probe. Moon sites alternate by level to keep the pair together.
        const ordered = [...marks.PERSONAL_AREAS].sort(
          (a, b) => marks.areaStage(town, a) - marks.areaStage(town, b),
        );
        for (const a of ordered) {
          if (a.currency === 'coins' && (pattern.noCoinLandmarks || marks.areaStage(town, a)))
            continue;
          const offer = marks.landmarkOffer(town, a, a.choices[0]);
          if (!offer) continue;
          const reservedSales = pattern.sales ? Math.floor(town.moonstonesEarned / 2) - sold : 0;
          if (a.currency === 'moonstones' && town.moonstones - reservedSales < offer.price)
            continue;
          const next = marks.purchaseLandmark(town, {
            id: a.id,
            slot: 0,
            value: offer.choice,
            expectedChoice: offer.expectedChoice,
            expectedLevel: offer.expectedLevel,
          });
          if (!next) continue;
          town = next;
          if (a.currency === 'moonstones')
            purchases.push({
              id: a.id,
              level: offer.level,
              price: offer.price,
              at: town.completedRuns,
            });
        }
        note();
      }
      function continuousVisits(id) {
        const c = visits.get(id);
        while ((visitHistory.get(id) ?? 0) < pattern.visits) {
          visitHistory.set(id, (visitHistory.get(id) ?? 0) + 1);
          honours = h.creditContinuous(
            honours,
            null,
            { gems: c.gems, fusions: c.fusionsByKey, mine: c.mine },
            id,
            c.score,
          );
          const stock = moon.advanceContinuousMoonstones(town, gemHistory.get(id) ?? 0, c.jewels);
          town = stock.town;
          gemHistory.set(id, stock.gems);
          const base = Math.floor(c.jewels / 10);
          const credit = Math.min(
            CONTINUOUS_COIN_CAP - (coinHistory.get(id) ?? 0),
            base + miningDepthBonus(base, id),
          );
          town.coins += credit;
          totals.continuous += credit;
          coinHistory.set(id, (coinHistory.get(id) ?? 0) + credit);
          visitTown();
        }
      }
      visitTown();
      // Fixed measurement horizon only; never a gameplay limit. After the first
      // LEVELS victories cycle the six measured final-chapter boards, without new unlocks.
      for (let n = 1; n <= HORIZON; n++) {
        const run = runs[n <= LEVELS ? n - 1 : LEVELS - 6 + ((n - LEVELS - 1) % 6)];
        const before = { ...totals };
        town.coins += run.coins;
        totals.mining += run.coins;
        town.completedRuns++;
        town = moon.advanceMoonstoneProduction(
          marks.advanceMonumentWorks(rules.advanceConstruction(town)),
        );
        honours = h.creditRun(honours, {
          gems: run.gems,
          fusions: run.fusionsByKey,
          mine: run.mine,
        });
        visitTown();
        if (pattern.visits && town.buildings.museum) {
          if (!pattern.deferred) {
            for (let id = 1; id <= Math.min(n, LEVELS); id++)
              if ((visitHistory.get(id) ?? 0) < pattern.visits) continuousVisits(id);
          } else if (town.buildings.moonstoneWorkshop === 3) {
            // One old level's three visits per normal puzzle, rather than an
            // unbounded instant backlog dump. Each level is visited only once.
            const id = Array.from({ length: Math.min(n, LEVELS) }, (_, i) => i + 1).find(
              (id) => !visitHistory.has(id),
            );
            if (id) continuousVisits(id);
          }
        }
        if (pattern.hours && n % 10 === 0) {
          town = rules.settleSaloonIncome(town, now).town;
          now += rules.HOUR_MS;
          town = rules.settleSaloonIncome(town, now).town;
          const income = town.income.stored;
          totals.saloon += income;
          town = { ...town, coins: town.coins + income, income: { ...town.income, stored: 0 } };
          if (!pattern.noVip) {
            const income = vipHour(town, seed) * vipSpend({ [Math.min(n, LEVELS)]: { stars: 1 } });
            town.coins += income;
            totals.vip += income;
          }
          visitTown();
        }
        note();
        const delta = Object.fromEntries(
          Object.keys(totals).map((k) => [k, totals[k] - before[k]]),
        );
        ledger.push({ n, era: town.era, ...delta });
        if (n === LEVELS || n === townComplete || n === bothComplete)
          snapshots[n] = {
            stonesEarned: town.moonstonesEarned,
            sold,
            stored: town.moonstoneProduction.stored,
            totals: { ...totals },
            balance: town.coins,
          };
      }
      stoneSource = [...gemHistory.values()].reduce(
        (sum, gems) => sum + Math.floor(gems / moon.MOONSTONE_ECONOMY.continuousGemsPerPuzzle),
        0,
      );
      const windows = Object.fromEntries(
        [
          ['lateCampaign', ledger.filter((r) => r.n >= 403 && r.n <= LEVELS)],
          [
            'twinHollows',
            ledger.filter(
              (r) => r.n > eras['twin-hollows'] && r.n <= (eras['hollow-rising'] ?? townComplete),
            ),
          ],
          [
            'moonEras',
            ledger.filter((r) => r.n > (eras['hollow-rising'] ?? Infinity) && r.n <= townComplete),
          ],
        ].map(([name, rows]) => [
          name,
          {
            puzzles: rows.length,
            coinsPerPuzzle: Object.fromEntries(
              Object.keys(totals).map((k) => [
                k,
                rows.reduce((sum, r) => sum + r[k], 0) / rows.length,
              ]),
            ),
          },
        ]),
      );
      results.push({
        seed,
        pattern: pattern.id,
        eras,
        workshop,
        townComplete,
        bothPaid,
        bothComplete,
        purchases,
        reached,
        windows,
        snapshots,
        totals,
        stonesEarned: town.moonstonesEarned,
        sold,
        continuousPuzzleCredits: stoneSource,
        visits: [...visitHistory.values()].reduce((sum, n) => sum + n, 0),
        horizon: HORIZON,
      });
      process.stderr.write(
        `seed ${seed} ${pattern.id}: Twin ${eras['twin-hollows']}, Rising ${eras['hollow-rising']}, Signal ${eras['quiet-signal']}, Passage ${eras['starward-passage']}, Spring ${eras['returning-spring']}, town ${townComplete}, monuments ${bothComplete}\n`,
      );
    }
  }
  console.log(
    JSON.stringify(
      {
        boardSampleBase: '9d00d560',
        vipEconomyVersion: VIP_SPEND_VERSION,
        model: `${LEVELS} levels; seeds 1–3; final chapter replays to ${HORIZON}; zero hammers/chests/raid losses; coin foundations after progression; first-choice landmarks; paired moon upgrades; 20-move continuous samples repeated per visit; one fresh uninterrupted town hour/10 normals`,
        results,
      },
      null,
      2,
    ),
  );
} finally {
  await loader.close();
}
