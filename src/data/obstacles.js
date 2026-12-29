import { mineSignalAppearance, mineRelicAppearance } from './mineThemes.js';
// `texture`: the board sprite drawn from `art`, rasterized into the board atlas and
// loaded as its SVG fallback (src/data/boardSprites.js). Deep-mine obstacles draw from
// DEEP_MINE_SPRITES instead.
export const OBSTACLES = [
  {
    id: 'chord',
    name: 'Chord crystal',
    art: '/art/obstacles/chord.svg',
    texture: 'tile-chord',
    instruction:
      'Match on the crystal with three different colours to fill its three sockets. Repeated colours and neighbouring matches do nothing. A direct blast fills one empty socket with white light, at most once per move. White light is a wildcard; any new colour can fill another socket. The full crystal vanishes.',
    present: (tile) => tile.signal === 'chord',
  },
  {
    id: 'crossgrain',
    name: 'Crossgrain crystal',
    art: '/art/obstacles/crossgrain.svg',
    texture: 'tile-crossgrain',
    instruction:
      'Match on the crystal horizontally and vertically, in either order. Each match seals its crack; repeating that direction does nothing. A direct blast seals one remaining crack, at most once per move. Seal both and the crystal vanishes. Neighbouring matches do not count.',
    present: (tile) => tile.signal === 'crossgrain',
  },
  {
    id: 'trace-twins',
    name: 'Trace twins',
    art: '/art/obstacles/trace.svg',
    texture: 'tile-trace',
    instruction:
      'The matching facets link two stamps. Make a swap that matches on either stamp: every matching line through it is copied onto its twin as a blast, then both stamps vanish. Cascades and direct blasts do not fire stamps. Copied cells do not form a beam, so lenses do not turn them.',
    present: (tile) => tile.signal === 'trace',
  },
  {
    id: 'encased-fossil',
    name: 'Encased fossils',
    art: '/art/obstacles/fossil.svg',
    instruction:
      'Fossil rock blocks falling gems. Ordinary matches cannot crack it: make a bonus gem and blast the marked pieces. Open all four pieces to uncover the fossil and free its tunnels. Pieces marked 2 need two blast hits.',
    present: (tile) => tile.fossilGroup != null && tile.bonusOnly === true,
  },
  {
    id: 'blast-gate',
    name: 'Blast gates',
    art: '/art/obstacles/blast-gate.svg',
    instruction:
      'The bomb mark needs a direct blast. Make a bomb near it or a cross in its row or column. Clear below a bonus to let it fall into range; swipe or double-tap it to fire. Ordinary matches do no damage. A gate marked 2 takes two hits, and every blast in a chain reaction counts; a bonus fusion breaks it at once.',
    present: (tile) =>
      tile.bonusOnly === true && tile.fossilGroup == null && !tile.lensOnly && tile.waist == null,
  },
  {
    id: 'cracked-wall',
    name: 'Cracked walls',
    art: '/art/obstacles/cracked-wall.svg',
    instruction:
      'A cracked wall seals off a deeper chamber. Only bonus blasts break it, and pieces marked 2 need two. When the whole wall is down, the chamber opens and fills with gems.',
    present: (tile) => tile.waist != null && tile.health > 0,
  },
  {
    id: 'spore',
    name: 'Spore relays',
    art: '/art/obstacles/mushroom.svg',
    instruction:
      'Match on or beside a mushroom to fire its spore burst along the arrows. The burst clears that row or column, cracks blast gates and triggers mushrooms it hits. Each mushroom fires once.',
    present: (tile) => tile.signal === 'spore',
  },
  {
    id: 'fossil',
    name: 'Buried fossils',
    art: '/art/obstacles/fossil.svg',
    instruction:
      'Match on the dust to uncover the fossil beneath the gems. Clear every patch in its outline and it collects automatically. Two dust layers take two hits; bonuses clear dust too.',
    present: (tile) => tile.fossilGroup != null && !tile.bonusOnly,
  },
  {
    id: 'root-knot',
    name: 'Root knots',
    art: '/art/obstacles/root-knot.svg',
    instruction:
      'Match directly beside a root knot, or hit it with a bonus, to cut it and release all its connected vines. Knots marked 2 take two hits. Vine-bound gems can match in place, like chained gems.',
    present: (tile) => tile.rootKnot === true,
  },
  {
    id: 'lantern',
    name: 'Lanterns',
    art: '/art/obstacles/lantern.svg',
    texture: 'tile-lantern',
    instruction:
      'Light every lantern by matching on it. Bonuses that hit it light it too; gems pass freely.',
    present: (tile) => tile.signal === 'lantern',
  },
  {
    id: 'survey',
    name: 'Survey trail',
    art: '/art/obstacles/survey.svg',
    texture: 'tile-survey',
    instruction:
      'Light the numbered survey markers in order. Match on or beside the next number; gems keep moving freely.',
    present: (tile) => tile.signal === 'survey',
  },
  {
    id: 'ore-orders',
    name: 'Ore orders',
    art: '/art/obstacles/ore-orders.svg',
    instruction:
      'Fill the pictured ore orders by collecting those gem colors. Matching and bonuses both count.',
    present: (tile) => tile.oreOrderGuide === true,
  },
  {
    id: 'charge-core',
    name: 'Charge core',
    art: '/art/obstacles/core.svg',
    texture: 'tile-core',
    instruction:
      'Match on or beside the core to charge it, one charge per move. When every pip is lit, it releases a free bonus gem. Gems pass freely.',
    present: (tile) => tile.signal === 'core',
  },
  {
    id: 'ice',
    name: 'Ice',
    art: '/art/ice/frost.svg',
    texture: 'ice-frost',
    instruction: 'Match gems on the frosted tile to remove the ice beneath them.',
    present: (tile) =>
      tile.type !== 'blocker' &&
      !tile.sealColor &&
      !tile.phaseSeal &&
      tile.fossilGroup == null &&
      tile.health === 1,
  },
  {
    id: 'stone',
    name: 'Stone',
    art: '/art/blocks/stone.svg',
    texture: 'block-stone',
    instruction:
      'Match directly beside stone, or hit it with a bonus. Diagonal matches do not count. Breaking stone lets the column refill.',
    present: (tile) =>
      tile.type === 'blocker' && !tile.rootKnot && !tile.bonusOnly && tile.maxHealth < 2,
  },
  {
    id: 'double-ice',
    name: 'Double ice',
    art: '/art/ice/frost.svg',
    texture: 'ice-frost',
    instruction: 'Match on this tile twice. The first hit cracks the ice; the second clears it.',
    present: (tile) =>
      tile.type !== 'blocker' &&
      !tile.sealColor &&
      !tile.phaseSeal &&
      tile.fossilGroup == null &&
      tile.health > 1,
  },
  {
    id: 'reinforced',
    name: 'Reinforced stone',
    art: '/art/blocks/reinforced.svg',
    texture: 'block-reinforced',
    instruction:
      'Gold-banded stone needs two hits from adjacent matches or bonuses. A fusion can deal both hits at once.',
    present: (tile) =>
      tile.type === 'blocker' && !tile.rootKnot && !tile.bonusOnly && tile.maxHealth >= 2,
  },
  {
    id: 'frozen',
    name: 'Frozen gem',
    art: '/art/ice/frost.svg',
    texture: 'ice-frost',
    instruction:
      'This gem cannot move yet. Clear a neighboring gem to thaw it, then match on its ice.',
    present: (tile) => tile.state === 'FROZEN',
  },
  {
    id: 'chain',
    name: 'Chained gem',
    art: '/art/obstacles/chain.svg',
    texture: 'tile-chain',
    instruction:
      'Match two gems with the chained gem to release it, or hit it with a bonus. It stays in place while other gems fall past. Then clear any ice underneath.',
    present: (tile) => tile.chainHealth > 0 && tile.rootGroup == null,
  },
  ...[
    ['ruby', 'Ruby seal', 'R'],
    ['sapphire', 'Sapphire seal', 'S'],
    ['emerald', 'Emerald seal', 'E'],
  ].map(([color, name, mark]) => ({
    id: `seal-${color}`,
    name,
    art: `/art/obstacles/seal-${color}.svg`,
    texture: `tile-seal-${color}`,
    instruction: `Match ${color} gems on the ${mark} seal, or hit it with any bonus. Other colors can move through but will not open it.`,
    present: (tile) => tile.health > 0 && tile.sealColor === color,
  })),
  {
    id: 'moon-lock',
    name: 'Moon locks',
    art: '/art/obstacles/moon-lock.svg',
    instruction:
      'A moon lock holds the cavern’s gravity. Hit it with a bonus blast and gravity turns over for good: what fell up now falls down, and the other way round. Ordinary matches never touch it.',
    present: (tile) => tile.gravitySwitch === 'lock',
  },
  {
    id: 'moon-dial',
    name: 'Moon dials',
    art: '/art/obstacles/moon-dial.svg',
    instruction:
      'A moon dial turns gravity over every time a bonus blast hits it, at most once per move. Its arrow shows which way things fall now. Pearls follow gravity; floatstones go the other way.',
    present: (tile) => tile.gravitySwitch === 'dial',
  },
  {
    id: 'portal',
    // 2: the exit became a pad on the top row and gems beam between the pads.
    revision: 2,
    name: 'Portals',
    art: '/art/obstacles/portal.svg',
    instruction:
      'A gem that falls into a portal is beamed to the portal of the same color at the top of the board and drops out of it. Moon gems ride portals too.',
    present: (tile) => tile.portal === 'in',
  },
  {
    id: 'starbridge',
    name: 'Starbridges',
    art: '/art/obstacles/starbridge.svg',
    instruction:
      'Two rings of the same shape share one bridge. Match on or beside either ring, or blast one, to charge both. Three charges open a bridge of light: tap one ring, then the other, and what is on them changes places, with no match needed. Pearls and floatstones can cross, and a bonus fires where it lands. If both rings carry a pearl, let the far one move on before you send the next.',
    present: (tile) => Number.isInteger(tile.bridgeTo),
  },
  {
    id: 'phase-seal',
    name: 'Phase seals',
    art: '/art/obstacles/phase-seal.svg',
    instruction:
      'After every move, the gem on a phase seal changes to the color shown in its corner. If that lines up a match, it clears like any other, bonuses included. Match on the seal to break it; a seal marked 2 needs two matches.',
    present: (tile) => tile.phaseSeal === true && tile.health > 0,
  },
  {
    id: 'starglass',
    name: 'Starglass',
    art: '/art/obstacles/starglass.svg',
    instruction:
      'Starglass shrugs off matches and direct blasts. Only a beam turned by a lens mirror can break it: fire a cross or a spore along a row or column that ends at a lens. Starglass marked 2 needs two turned beams.',
    present: (tile) => tile.lensOnly === true,
  },
  {
    id: 'lens',
    name: 'Lens mirrors',
    art: '/art/obstacles/lens-mirror.svg',
    instruction:
      'A lens on the edge of the board turns any row or column beam that reaches it, along its arrow. Silver mirrors turn beams square; gold prisms send them diagonally. Turned beams clear every cell they cross and can reach a second lens.',
    present: (tile) => !!tile.lens,
  },
  {
    id: 'floatstone',
    name: 'Floatstones',
    art: '/art/obstacles/floatstone.svg',
    instruction:
      'Floatstones rise. Clear the gems directly above one and it floats up into the gap while other gems sink past it. Bring each one to a sky hatch on the top row. Swap a bonus gem with a floatstone to fire it in its place.',
    turnedInstruction:
      'Floatstones go against gravity: they rise where gems fall down and sink where gems fall up. Clear the gems ahead of one and bring it to its exit: a hatch at the top or a basket at the bottom. Swap a bonus gem with a floatstone to fire it in its place.',
    present: (tile) => tile.floatStart === true,
  },
  // Themes reskin the relic (pearls); the default appearance holds the shared text.
  { ...mineRelicAppearance(), present: (tile) => tile.exit && !tile.floatExit },
];
// The guide remembers which obstacles the player has met. A reworked obstacle raises its
// revision, so a player who met an older version sees its guide again, marked as updated.
export const obstacleSeenKey = ({ id, revision = 1 }) => (revision > 1 ? `${id}@${revision}` : id);
export const unseenObstacles = (obstacles, seen) =>
  obstacles
    .filter((obstacle) => !seen.includes(obstacleSeenKey(obstacle)))
    .map((obstacle) =>
      seen.some((key) => key.split('@')[0] === obstacle.id)
        ? { ...obstacle, updated: true }
        : obstacle,
    );
// Some guides depend on the board: slopes roll pearls inward, and gravity that points up or can
// turn over reverses floatstones.
const boardInstruction = (obstacle, tiles) =>
  (tiles.some((tile) => tile?.flowTo != null) && obstacle.slopeInstruction) ||
  (tiles.some((tile) => tile?.fall === 'up' || tile?.gravitySwitch) &&
    obstacle.turnedInstruction) ||
  obstacle.instruction;
// The exits a board's cargo travels to, as the guide draws them: up to a hatch on the top row,
// down to the theme's basket. Relics follow gravity and floatstones go against it; a dial can
// turn both either way.
const cargoExits = (tiles, theme, floats) => {
  const turns = tiles.some((tile) => tile?.gravitySwitch);
  const basket =
    mineRelicAppearance(theme).exitTexture === 'tile-pearl-exit' ? 'pearl-exit' : 'exit';
  return [
    { up: true, art: '/art/obstacles/hatch.svg' },
    { up: false, art: `/art/obstacles/${basket}.svg` },
  ].filter(({ up }) =>
    tiles.some(
      (tile) =>
        tile?.exit && !!tile.hatch === up && (turns || ((tile.fall === 'up') !== floats) === up),
    ),
  );
};
export const obstaclesInLevel = (tiles, theme) =>
  OBSTACLES.filter((obstacle) => tiles.some((tile) => tile && obstacle.present(tile))).map(
    (obstacle) => {
      const skin =
        obstacle.id === 'relic'
          ? mineRelicAppearance(theme)
          : mineSignalAppearance(theme, obstacle.id === 'charge-core' ? 'core' : obstacle.id);
      const shown = { ...obstacle, ...skin };
      return {
        ...shown,
        instruction: boardInstruction(shown, tiles),
        ...(['relic', 'floatstone'].includes(obstacle.id) && {
          exits: cargoExits(tiles, theme, obstacle.id === 'floatstone'),
        }),
      };
    },
  );
