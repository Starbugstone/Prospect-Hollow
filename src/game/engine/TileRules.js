import { isPlayableCell } from './BoardTopology.js';
import { bridged, cargoArrives } from './Starbridges.js';

// Bonus gems a player can swap or double-tap on the board.
export const BOARD_BONUSES = Object.freeze(['bomb', 'cross', 'rainbow']);

export const isAnchored = (tile) =>
  !isPlayableCell(tile) ||
  tile?.state === 'FROZEN' ||
  (tile?.chainHealth ?? 0) > 0 ||
  (tile?.type === 'blocker' && tile.health > 0);

export const canSwapGem = (gem, tile) => !!gem && gem.type !== 'relic' && !isAnchored(tile);

// Relics never match, but a board bonus may trade places with one and fire, and any gem may
// trade with one across an open starbridge, provided the relic (or floatstone) can still
// reach an exit from its new cell.
export function canSwapCells(board, tiles, aIndex, bIndex, cols, rows) {
  const free = (index) => canSwapGem(board[index], tiles[index]);
  if (free(aIndex) && free(bIndex)) return true;
  const [relic, other] = board[aIndex]?.type === 'relic' ? [aIndex, bIndex] : [bIndex, aIndex];
  return (
    board[relic]?.type === 'relic' &&
    !isAnchored(tiles[relic]) &&
    (BOARD_BONUSES.includes(board[other]?.type) || bridged(tiles, relic, other)) &&
    free(other) &&
    cargoArrives(board, tiles, other, cols, rows, board[relic])
  );
}

// Sealed chambers count from the start: their layers wait behind the wall. A route wall
// (one of several ways into the same place) counts toward no goal.
export const layerCount = (tile) =>
  tile?.type !== 'void'
    ? (tile?.routeWall ? 0 : (tile?.health ?? 0)) +
      (tile?.chainHealth ?? 0) +
      (tile?.signalHealth ?? 0)
    : 0;

export const neighborsOf = (index, cols, rows) =>
  [
    index % cols > 0 ? index - 1 : -1,
    index % cols < cols - 1 ? index + 1 : -1,
    index - cols,
    index + cols,
  ].filter((neighbor) => neighbor >= 0 && neighbor < cols * rows);

// Orthogonal neighbours on a board `cols` wide.
export const isAdjacent = (a, b, cols) =>
  Math.abs((a % cols) - (b % cols)) + Math.abs(Math.floor(a / cols) - Math.floor(b / cols)) === 1;

// Cells whose gems the player may swap: neighbours, or the two ends of an open starbridge.
export const canTrade = (tiles, a, b, cols) => isAdjacent(a, b, cols) || bridged(tiles, a, b);
