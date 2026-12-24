// The one definition of chest tiers: what earns each and what it pays. The rewards, the
// live meter, the results and the server (scripts/save-rules.js exports it) all read it.
//
// `scoreTimes`: the score chest's tier needs this many times the level's score target.
// `speedParts`: the speed chest's tier needs the time target divided by this.
// `purse`: coins added to whatever prize is won, as a share of the chest's coin prize.
// `powers`: copies of a mine power won from the chest. Builder hammers always stay at one,
// because they set the construction pace.
export const CHEST_TIERS = Object.freeze([
  { id: 'crystal', label: 'Crystal', scoreTimes: 1, speedParts: 1, purse: 0, powers: 1 },
  { id: 'radiant', label: 'Radiant', scoreTimes: 1.5, speedParts: 3, purse: 0.2, powers: 1 },
  { id: 'celestial', label: 'Celestial', scoreTimes: 2, speedParts: 5, purse: 0.4, powers: 2 },
]);
// The opening chapters have such low targets that ordinary play reaches the top goals
// (docs/economy-balance.md), so their score and speed chests are always Crystal.
export const CHEST_TIER_START_LEVEL = 37;
// The chest economy that introduced tiers; older chests have none and pay as they did.
export const CHEST_TIER_VERSION = 4;

export const chestTier = (id) => CHEST_TIERS.find((tier) => tier.id === id);
const openTiers = (levelId) =>
  levelId >= CHEST_TIER_START_LEVEL ? CHEST_TIERS : CHEST_TIERS.slice(0, 1);

const scoreReached = (tier, score, target) => target > 0 && score >= target * tier.scoreTimes;
// Multiplying the time keeps the comparison exact for any target.
const speedReached = (tier, elapsedMs, targetMs) =>
  Number.isFinite(elapsedMs) &&
  elapsedMs > 0 &&
  Number.isFinite(targetMs) &&
  targetMs > 0 &&
  elapsedMs * tier.speedParts <= targetMs;

export const scoreChestTier = (score, target, levelId) =>
  openTiers(levelId).findLast((tier) => scoreReached(tier, score, target))?.id ?? null;
export const speedChestTier = (elapsedMs, targetMs, levelId) =>
  openTiers(levelId).findLast((tier) => speedReached(tier, elapsedMs, targetMs))?.id ?? null;

// The next score goal still ahead, and the best speed goal still in reach.
export const nextScoreTier = (score, target, levelId) => {
  const tier = openTiers(levelId).find((entry) => !scoreReached(entry, score, target));
  return tier && target > 0 ? { id: tier.id, score: Math.ceil(target * tier.scoreTimes) } : null;
};
export const speedTierLimit = (id, targetMs) => targetMs / chestTier(id).speedParts;

// Completion chests have no tier. From the version that added tiers, every score and speed
// chest names one the level can give; before it, none does.
export const knownChestTier = ({ economyVersion = 1, source, levelId, tier }) =>
  economyVersion < CHEST_TIER_VERSION || source === 'completion'
    ? tier === undefined
    : openTiers(levelId).some((entry) => entry.id === tier);
