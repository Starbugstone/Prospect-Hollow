import { number, t } from '../i18n';
import { chestTier } from '../data/chestTiers';
import { chestPurse } from '../data/economy';

export const tierName = (id) => t(chestTier(id).label);
// "Score chest · Radiant"; completion chests and chests from before tiers keep one name.
export const chestName = ({ label, tier }) => (tier ? `${t(label)} · ${tierName(tier)}` : t(label));
// What a tier adds to the prize, in words and in this chest's own coins; '' for Crystal.
export const tierPerk = (chest) => {
  const coins = chestPurse(chest);
  if (!coins) return '';
  return t(
    chestTier(chest.tier).powers > 1
      ? '+{coins} coins with any prize, and mine powers come in pairs'
      : '+{coins} coins with any prize',
    { coins: number(coins) },
  );
};
