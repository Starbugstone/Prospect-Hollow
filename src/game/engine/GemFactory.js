import { gameRandom } from './gameRandom.js';

// The original six gems, still the default palette when a level gives none.
export const BASE_GEM_TYPES = Object.freeze([
  'ruby',
  'sapphire',
  'emerald',
  'topaz',
  'amethyst',
  'moonstone',
]);
// Every gem the board recognizes. Later gems only appear in the color sets of later
// chapters; a board never holds more than its chapter's five colors.
export const GEM_TYPES = Object.freeze([...BASE_GEM_TYPES, 'peridot', 'starmetal']);
let gemIdCounter = 0;

export const createGem = (type, { highlight = false } = {}) => ({
  id: `gem-${(gemIdCounter++).toString(36)}`,
  type,
  highlight,
});

// A board from another page (a reload, a window transfer) brings its own ids. New gems count on
// from the highest: two gems with one id would share a single sprite and leave a cell empty.
export function reserveGemIds(board) {
  for (const gem of board) {
    if (!/^gem-[0-9a-z]+$/.test(gem?.id)) continue;
    const used = parseInt(gem.id.slice('gem-'.length), 36);
    // Far above any real count, and far below where adding one stops changing the number.
    if (used >= gemIdCounter && used < 2 ** 48) gemIdCounter = used + 1;
  }
}

export const randomGemType = (types = BASE_GEM_TYPES) =>
  types[Math.floor(gameRandom() * types.length)];
