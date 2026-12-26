import { isPlayableCell } from './BoardTopology.js';
import { cargoCollects, cargoPath } from './GravityFrames.js';

// Starbridges: two linked rings on the board's floor. A match on or beside either ring, or a
// blast over one, adds a charge to both. Fully charged, a bridge of light opens for the rest
// of the level, and the gems on its two rings can trade places however far apart they are.
// Unlike any other swap a trade needs no match, so pearls and floatstones cross too. A trade
// can always be made again the other way. Charging a bridge is never a goal of its own.
export const BRIDGE_CHARGES = 3;
export const BRIDGE_TRADE = 'bridge-trade';

export const isBridge = (tile) => Number.isInteger(tile?.bridgeTo) && isPlayableCell(tile);
export const isOpenBridge = (tile) => isBridge(tile) && !tile.bridgeCharge;
/** Whether cells `a` and `b` are the two ends of one open bridge. */
export const bridged = (tiles, a, b) => isOpenBridge(tiles?.[a]) && tiles[a].bridgeTo === b;
export const isBridgeTrade = (evaluation) =>
  evaluation?.matches?.length === 1 && evaluation.matches[0].type === BRIDGE_TRADE;

/** The closed bridges a set of touched cells would charge, by the lower of their two ends. */
export const chargedBridges = (tiles, touched) => {
  const bridges = new Set();
  for (const index of touched)
    if (isBridge(tiles[index]) && tiles[index].bridgeCharge > 0)
      bridges.add(Math.min(index, tiles[index].bridgeTo));
  return bridges;
};

/** One charge for each closed bridge this step touches; the last one opens it. */
export function chargeBridges(tiles, touched, step) {
  for (const from of chargedBridges(tiles, touched)) {
    const to = tiles[from].bridgeTo;
    const left = tiles[from].bridgeCharge - 1;
    for (const index of [from, to]) {
      tiles[index].bridgeCharge = left;
      step.tileUpdates.push({ index, bridgeCharge: left });
    }
    (step.bridgeCharges ??= []).push({ from, to, left });
  }
}

/**
 * Whether cargo at `index` can always get to an exit: it falls (or rises) to one, or it comes
 * to rest on a ring whose other end leads on to one. A ring it only passes does not count,
 * since cargo that has fallen past it cannot climb back.
 */
export function cargoArrives(board, tiles, index, cols, rows, gem = board[index], seen = []) {
  const end = cargoPath(board, tiles, index, cols, rows, gem).at(-1);
  if (end === undefined || seen.includes(end)) return false;
  if (cargoCollects(gem, tiles[end], end, cols, rows)) return true;
  return (
    isBridge(tiles[end]) &&
    cargoArrives(board, tiles, tiles[end].bridgeTo, cols, rows, gem, [...seen, end])
  );
}
