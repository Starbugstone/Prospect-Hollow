import { ERAS } from './eras';
import { canAffordPrice, currencyBalance, payPrice } from './townCurrency';
import { HOME_SETTLEMENT, MOON_SETTLEMENT, settlementId, settlementPlaces } from './settlements';

// Era-sponsored monument sites open every other era, alongside the timeless Monument
// Square. Each era site offers three designs drawn from what that era brings to the
// town. Resource sites celebrate keepsakes. Each design has its own silhouette,
// and a site's first monument is permanent. Saved IDs and prices are authoritative for both clients and the server
// (export-public-content). No monument gates an era.
const option = (id, label, form, colour, price, detail) => ({
  id,
  label,
  form,
  colour,
  price,
  detail,
});
export const LANDMARK_OPTIONS = [
  // Optional keepsakes: every design and every paid level consumes only moonstones.
  // Keep these historical base prices for version-2 receipts; current offers use
  // the sites' explicit schedule through landmarkPrice, including foundations.
  option(
    'moonstone-fountain',
    'Moonstone Fountain',
    'moonstone-fountain',
    '#a6cfdf',
    60,
    'Moonstones brought home shine above a quiet garden pool.',
  ),
  option(
    'homeward-obelisk',
    'Homeward Obelisk',
    'homeward-obelisk',
    '#b8a4d8',
    60,
    'A faceted moonstone needle marks the journey between two homes.',
  ),
  option(
    'lunar-pavilion',
    'Lunar Crystal Pavilion',
    'lunar-pavilion',
    '#a6cfdf',
    60,
    'A crystal-roofed pavilion shelters moonstones brought back to the valley.',
  ),
  option(
    'moonstone-henge',
    'Moonstone Henge',
    'moonstone-henge',
    '#a6cfdf',
    60,
    'An open circle of lunar rock, crowned with luminous moonstones.',
  ),
  option(
    'earthlight-spire',
    'Earthlight Spire',
    'earthlight-spire',
    '#b8a4d8',
    60,
    'A split crystal spire catches Earthlight above a court of moon rock.',
  ),
  option(
    'crater-amphitheatre',
    'Crater Amphitheatre',
    'crater-amphitheatre',
    '#a6cfdf',
    60,
    'Curving moon-rock terraces gather around a moonstone stage.',
  ),

  // Frontier: the mine, the first farms and the founders' settlement.
  option(
    'headframe',
    'Prospectors’ Headframe',
    'headframe',
    '#8a5a34',
    600,
    'A timber headframe and winding wheel above a cart of the first crystals.',
  ),
  option(
    'windgarden',
    'Wind Garden',
    'windpump',
    '#658c68',
    800,
    'A many-bladed windpump lifting water for the first farm gardens.',
  ),
  option(
    'longhall',
    'Founders’ Longhall',
    'hall',
    '#9f4f48',
    700,
    'Twin gables, deep porches and a welcoming courtyard.',
  ),
  // Monument Square: timeless designs for the heart of the Hollow.
  option(
    'founders-arch',
    'Founders’ Arch',
    'arch',
    '#ddd1b5',
    6000,
    'A monumental stone gateway and bronze sun.',
  ),
  option(
    'crystal-spire',
    'Crystal Spire',
    'crystal',
    '#9b91c4',
    8000,
    'A soaring cluster of violet and turquoise crystals.',
  ),
  option(
    'guardian',
    'Guardian of the Hollow',
    'guardian',
    '#cc954f',
    10000,
    'A great bronze owl watching over the town.',
  ),
  option(
    'world-tree',
    'World Tree',
    'tree',
    '#658c68',
    12000,
    'A sculpted copper tree on a ring of pale stone.',
  ),
  option(
    'celestial-sphere',
    'Celestial Sphere',
    'orrery',
    '#41658f',
    15000,
    'Golden orbital rings suspended above a star court.',
  ),
  // Motor Age: the bus, roadside treats and the open road.
  option(
    'filling-station',
    'Sunburst Filling Station',
    'station',
    '#bd705f',
    4000,
    'Art Deco pumps beneath a canopy crowned with a golden sunburst.',
  ),
  option(
    'autocourt',
    'Chrome Diner',
    'diner',
    '#367673',
    4300,
    'A streamlined roadside diner with chrome bands and a tall neon pylon.',
  ),
  option(
    'clock-gardens',
    'Terminus Clock',
    'clock',
    '#cc954f',
    4500,
    'A stepped Art Deco clock tower where the first bus line turns for home.',
  ),
  // Music & Television: the concert hall, the studios and the bright screens.
  option(
    'music-shell',
    'Music Shell',
    'theatre',
    '#bd705f',
    7000,
    'A fan-shaped concert shell and broad audience terraces.',
  ),
  option(
    'big-screen',
    'Big Screen',
    'screen',
    '#41658f',
    7200,
    'A giant outdoor television in colour, flanked by speaker stacks.',
  ),
  option(
    'broadcast-spire',
    'Signal Spire',
    'spire',
    '#41658f',
    7500,
    'An open lattice broadcast mast crowned with signal rings.',
  ),
  // Tomorrow City: solar domes, maglev pods and garden rings.
  option(
    'orbit-house',
    'Orbit House',
    'dome',
    '#41658f',
    12000,
    'A solar dome with a slender telescope above its colonnade.',
  ),
  option(
    'solar-crown',
    'Solar Crown',
    'solar',
    '#cc954f',
    12500,
    'A slender tower opening a wide crown of solar petals over a garden ring.',
  ),
  option(
    'maglev-loop',
    'Maglev Loop',
    'loop',
    '#52948e',
    13000,
    'A glowing test loop where a quiet maglev pod is on show.',
  ),
  // Riverlight: crystal glass, warm springs and soft lanterns.
  option(
    'spring-terraces',
    'Warm Spring Terraces',
    'springs',
    '#76b0a6',
    19000,
    'Round pools of warm spring water stepping down between lanterns.',
  ),
  option(
    'light-garden',
    'Garden of Light',
    'glass',
    '#9b91c4',
    20000,
    'Lavender crystal-glass domes that gather daylight over a winter garden.',
  ),
  option(
    'lotus-forum',
    'Lotus Pavilion',
    'lotus',
    '#bd705f',
    21000,
    'Pearl petal roofs on slender columns, hung with amber lanterns.',
  ),
  // Stargazer: Stargazers' Lawn.
  option(
    'orbit-garden',
    'Orrery Garden',
    'orbits',
    '#3f4f84',
    25000,
    'A ring of hedges where brass planets circle a golden sun.',
  ),
  option(
    'comet-arch',
    'Comet Arch',
    'comet',
    '#9c86d0',
    26000,
    'A slender arch with a comet and its starry tail streaming over the lawn.',
  ),
  option(
    'aurora-dome',
    'Aurora Dome',
    'aurora',
    '#5fb8a8',
    27000,
    'A glass dome under ribbons of aurora light.',
  ),
  // Twin Hollows: Earthrise Plaza, in New Hollow on the Moon.
  option(
    'first-footprints',
    'First Footprints',
    'footprints',
    '#8fd0df',
    31000,
    'The first boot prints and a settlers’ flag preserved beneath a crystal-glass dome.',
  ),
  option(
    'earthrise-arch',
    'Earthrise Arch',
    'earthrise',
    '#9b91c4',
    32000,
    'A regolith arch tipped with moonstone crystals, framing the Earth above the crater.',
  ),
  option(
    'orbital-beacon',
    'Orbital Beacon',
    'orbital-beacon',
    '#72bfbc',
    33000,
    'Slowly turning orbital rings carry a bright beacon for the two Hollows.',
  ),
  // Twin Hollows: Homecoming Green.
  option(
    'lantern-walk',
    'Twin-lantern Walk',
    'lantern-walk',
    '#3f8f8a',
    31000,
    'An avenue of twin lanterns, one for the valley and one for the Moon.',
  ),
  option(
    'globe-garden',
    'Earth and Moon Garden',
    'globes',
    '#4f8fc7',
    32000,
    'A fountain garden where a little Earth and Moon share one pool.',
  ),
  option(
    'welcome-arch',
    'Family Welcome Arch',
    'welcome-arch',
    '#b88757',
    33000,
    'A homecoming arch with banners and a bench for waiting families.',
  ),
  // The Quiet Signal: Voyagers' Court, beside the way to the Quiet Stone. Three keepsakes of
  // the old dream of travelling further, in New Hollow's moon-white, navy and gold.
  option(
    'steady-lens',
    'Steady Lens Pavilion',
    'steady-lens',
    '#27365a',
    37000,
    'A low pavilion for the Far Rim’s reckoning engine: one steady red lens in a dark panel, keeping every measurement.',
  ),
  option(
    'twin-wheel',
    'Twin Wheel Station',
    'twin-wheel',
    '#e8b84a',
    38000,
    'A model of a double-wheel station, turning slowly above a sculpted support.',
  ),
  option(
    'work-pod',
    'Ivory Work Pod',
    'work-pod',
    '#9b91c4',
    39000,
    'A small round work pod above a display terrace, its two arms reaching out to a crystal sample.',
  ),
  // The Starward Passage: Mariners' Reach, at the harbour's edge. Bought with moonstones; their
  // base prices are those of the other moonstone sites; the site's schedule sets every level.
  option(
    'meridian-arch',
    'Meridian Arch',
    'meridian-arch',
    '#c08a5a',
    60,
    'A great copper arch on the line the harbour steers by, with every named star set into it.',
  ),
  option(
    'sail-garden',
    'Sail Garden',
    'sail-garden',
    '#e8b84a',
    60,
    'Retired gold sails on slender masts, turning a little whenever somebody walks beneath them.',
  ),
  option(
    'star-compass',
    'Star Compass',
    'star-compass',
    '#2f3f6b',
    60,
    'A night-blue compass wide enough to stand on. Its needle has never pointed at home.',
  ),
  // The Returning Spring: the Garden of Departures, in Glasswater Vale. Moonstones too.
  option(
    'seed-pavilion',
    'Seed Pavilion',
    'seed-pavilion',
    '#d99a3d',
    60,
    'An amber pod on silver stems that opens a little wider each time the town adds to it.',
  ),
  option(
    'glass-fern',
    'Glass Fern',
    'glass-fern',
    '#7fb59a',
    60,
    'A fern of blown glass, one frond for every season the Vale has kept its seeds alive.',
  ),
  option(
    'rain-arch',
    'Rain Arch',
    'rain-arch',
    '#a9dbe0',
    60,
    'Two silver boughs and a curtain of water between them. Children run through it. So does Maren.',
  ),
  // First commission: the Earthlight Conservatory, in New Hollow on the Moon. These base
  // prices are never read; the site's explicit schedule below sets every level.
  option(
    'earthlight-orchard',
    'Earthlight Orchard',
    'orchard-dome',
    '#7fb069',
    400000,
    'Fruit trees under glass, tended by the Willowkin. It feeds New Hollow and gives them a home from home.',
  ),
  option(
    'crystal-nursery',
    'Crystal Nursery',
    'crystal-nursery',
    '#9b91c4',
    400000,
    'Moonstone crystals grown under a lattice roof, with prospectors studying every new facet.',
  ),
  option(
    'earthlight-bakehouse',
    'Earthlight Bakehouse',
    'bakehouse',
    '#d99a5b',
    400000,
    'A round bakehouse and its warm dining dome, where the whole crater gathers for pie.',
  ),
  // Valley commission: the Homecoming Commons, on the same schedule.
  option(
    'story-hall',
    'Story Hall',
    'story-hall',
    '#a4693f',
    400000,
    'A timber hall where old-timers and Moon folk trade tales of how it all began.',
  ),
  option(
    'bandstand',
    'Homecoming Bandstand',
    'bandstand',
    '#3f8f8a',
    400000,
    'An open bandstand for evening concerts, with lanterns and room to dance.',
  ),
  option(
    'wild-meadow',
    'Wild Meadow',
    'wild-meadow',
    '#7fa650',
    400000,
    'A fenced meadow of flowers and old trees that the valley’s animals soon call their own.',
  ),
  // New Hollow Rising: Hollowborn Square, on the outer ring, for the first children born under
  // Earthlight. Keepsakes paid only in moonstones; the base price is the version-2 receipt term.
  option(
    'silverbough-grove',
    'Silverbough Grove',
    'silverbough-grove',
    '#a6cfdf',
    60,
    'Silver trees grown from moon rock, hung with moonstone fruit for every child born in New Hollow.',
  ),
  option(
    'first-bell',
    'First Bell Tower',
    'first-bell',
    '#b8a4d8',
    60,
    'A slender tower whose moonstone bell rang in the crater school’s very first morning.',
  ),
  option(
    'moonstone-carousel',
    'Moonstone Carousel',
    'moonstone-carousel',
    '#a6cfdf',
    60,
    'A slow carousel of little rovers and comets under a crown of moonstones, for the youngest settlers.',
  ),
  // Third valley commission: the Willowkin Glade, on the same schedule.
  option(
    'seedling-grove',
    'Seedling Grove',
    'seedling-grove',
    '#6f9a4d',
    400000,
    'A Willowkin nursery of young trees in rows, each one tended until it is ready for the Moon.',
  ),
  option(
    'lantern-orchard',
    'Lantern Orchard',
    'lantern-orchard',
    '#d98f4e',
    400000,
    'Fruit trees hung with paper lanterns, lit at dusk for the Willowkin and the animals who come to pick.',
  ),
  option(
    'story-tree',
    'Story Tree',
    'story-tree',
    '#5f8a4a',
    400000,
    'One great old tree with a ring of benches, where the valley gathers to hear a story told.',
  ),
  // New Hollow Rising's commissions on the outer ring. The teachers' Schoolyard Court:
  option(
    'lamplit-library',
    'Lamplit Library',
    'lamplit-library',
    '#c98f52',
    400000,
    'A round reading room under a lamplit dome, with a shelf for every child born under Earthlight.',
  ),
  option(
    'little-planetarium',
    'Little Planetarium',
    'little-planetarium',
    '#4c5f9e',
    400000,
    'A small dark dome where the teachers show the stars as they look from the valley, and from here.',
  ),
  option(
    'earthview-studio',
    'Earthview Studio',
    'earthview-studio',
    '#d9788a',
    400000,
    'An art studio with a wall of glass toward Earth, and easels outside for painting it.',
  ),
  // And the rover crews' Crew Yard:
  option(
    'crew-canteen',
    'Crew Canteen',
    'crew-canteen',
    '#d9a441',
    400000,
    'A warm canteen by the garage, where crews back from the far plains get a hot flask and a seat.',
  ),
  option(
    'mapmakers-hall',
    'Mapmakers’ Hall',
    'mapmakers-hall',
    '#5d9aa8',
    400000,
    'A hall with a great floor map of the Moon, where every crew adds the road it found.',
  ),
  option(
    'rover-track',
    'Little Rover Track',
    'rover-track',
    '#e07f45',
    400000,
    'A looping track with a stand beside it, where the crews race little model rovers on rest days.',
  ),
];
export const LANDMARK_BY_ID = Object.fromEntries(LANDMARK_OPTIONS.map((o) => [o.id, o]));
// The way a site's front faces, as a turn about its centre. Every monument is
// authored with its entrance, fountain court and porches on +z (south, toward the
// old town); a site turns as a whole to face what lies beside it. +x is east, the
// river side of the old town.
export const SITE_FACINGS = Object.freeze({
  south: 0,
  east: Math.PI / 2,
  north: Math.PI,
  west: -Math.PI / 2,
  // Between the four: Moon sites on the outer ring turn to face its road.
  'south-east': Math.PI / 4,
  'north-east': (3 * Math.PI) / 4,
  'north-west': (-3 * Math.PI) / 4,
  'south-west': -Math.PI / 4,
});
// Resource rarity has its own fixed curve, shared by every keepsake site and all designs.
const moonstoneLevelPrices = Object.freeze([20, 30, 40, 50, 60]);
// A commission costs what the last stretch of Twin Hollows did per puzzle, in even stages,
// so a visible change stays a few puzzles away instead of one long save for the last level.
const commissionLevelPrices = Object.freeze([400000, 400000, 400000, 400000, 400000]);
// Sites without a facing, or with one this build does not know, face south.
export const siteYaw = (area) =>
  Object.hasOwn(SITE_FACINGS, area?.facing ?? '') ? SITE_FACINGS[area.facing] : SITE_FACINGS.south;
// Only Monument Square stands before the town. Every other site lies beyond the
// railway: two rows behind the mine ridge and a column west of the airport's
// approach, clear of the space elevator. Founders' Meadow sits on the west bank
// beyond the ridge and faces the river. Stargazers' Lawn and Homecoming Green sit
// beyond the Skyward quarter.
// [id, era, label, position, choices, facing = 'south', settlement = 'valley', currency = 'coins', levelPrices?, opens?]
const plots = [
  [
    'meadow',
    'frontier',
    'Founders’ Meadow',
    [17, -60],
    ['headframe', 'windgarden', 'longhall'],
    'east',
  ],
  [
    'monument',
    'industrial',
    'Monument Square',
    [-6, 61],
    ['founders-arch', 'crystal-spire', 'guardian', 'world-tree', 'celestial-sphere'],
  ],
  [
    'motor-court',
    'motor-age',
    'Promenade',
    [-70, -40],
    ['filling-station', 'autocourt', 'clock-gardens'],
  ],
  [
    'arts-court',
    'broadcast',
    'Arts Quarter',
    [-4, -80],
    ['music-shell', 'big-screen', 'broadcast-spire'],
  ],
  [
    'horizon',
    'tomorrow',
    'Horizon Park',
    [-39, -80],
    ['orbit-house', 'solar-crown', 'maglev-loop'],
  ],
  [
    'light-court',
    'riverlight',
    'Riverlight Court',
    [14, -80],
    ['spring-terraces', 'light-garden', 'lotus-forum'],
  ],
  [
    'stargazer-lawn',
    'stargazer',
    'Stargazers’ Lawn',
    [80, -80],
    ['orbit-garden', 'comet-arch', 'aurora-dome'],
  ],
  [
    'homecoming-green',
    'twin-hollows',
    'Homecoming Green',
    [48, -80],
    ['lantern-walk', 'globe-garden', 'welcome-arch'],
  ],
  // On the far side of the lunar ring, clear of every lot, approach and rover route.
  [
    'earthrise-plaza',
    'twin-hollows',
    'Earthrise Plaza',
    [0, -33],
    ['first-footprints', 'earthrise-arch', 'orbital-beacon'],
    'south',
    MOON_SETTLEMENT,
  ],
  [
    'moonstone-garden',
    'twin-hollows',
    'Moonstone Garden',
    [48, -102],
    ['moonstone-fountain', 'homeward-obelisk', 'lunar-pavilion'],
    'south',
    HOME_SETTLEMENT,
    'moonstones',
    moonstoneLevelPrices,
  ],
  [
    'moonrock-court',
    'twin-hollows',
    'Moonrock Court',
    [-16, -30],
    ['moonstone-henge', 'earthlight-spire', 'crater-amphitheatre'],
    'south',
    MOON_SETTLEMENT,
    'moonstones',
    moonstoneLevelPrices,
  ],
  // At the front of the crater, facing the view, its path curving round to the ring road.
  [
    'earthlight-conservatory',
    'twin-hollows',
    'Earthlight Conservatory',
    [0, 33],
    ['earthlight-orchard', 'crystal-nursery', 'earthlight-bakehouse'],
    'south',
    MOON_SETTLEMENT,
    'coins',
    commissionLevelPrices,
    { building: 'earthlightGreenhouse', level: 3 },
  ],
  // Beside Moonstone Garden, once the homecoming hall needs somewhere for families to gather.
  [
    'homecoming-commons',
    'twin-hollows',
    'Homecoming Commons',
    [66, -102],
    ['story-hall', 'bandstand', 'wild-meadow'],
    'south',
    HOME_SETTLEMENT,
    'coins',
    commissionLevelPrices,
    { building: 'homecomingHall', level: 3 },
  ],
  // In the Far Rim, beside the way to the Quiet Stone and apart from it: the mirror of the
  // road's arrival, on the other side of the Signal Terrace. It faces the usual camera.
  [
    'voyagers-court',
    'quiet-signal',
    'Voyagers’ Court',
    [14.1, -76.8],
    ['steady-lens', 'twin-wheel', 'work-pod'],
    'south',
    MOON_SETTLEMENT,
  ],
  // Departure Sound's far side, across the ring road from the cradle.
  [
    'mariners-reach',
    'starward-passage',
    'Mariners’ Reach',
    [130.9, 9.1],
    ['meridian-arch', 'sail-garden', 'star-compass'],
    'south',
    MOON_SETTLEMENT,
    'moonstones',
    moonstoneLevelPrices,
  ],
  // At the back of Glasswater Vale, behind the First Grove.
  [
    'garden-of-departures',
    'returning-spring',
    'The Garden of Departures',
    [-86.2, -99],
    ['seed-pavilion', 'glass-fern', 'rain-arch'],
    'south',
    MOON_SETTLEMENT,
    'moonstones',
    moonstoneLevelPrices,
  ],
  // New Hollow Rising: outer-ring slot 4, between the Orchard Vaults and the front of the
  // crater. It faces the usual camera; its public path joins the outer ring behind it.
  [
    'hollowborn-square',
    'hollow-rising',
    'Hollowborn Square',
    [-10.7, 53.9],
    ['silverbough-grove', 'first-bell', 'moonstone-carousel'],
    'south',
    MOON_SETTLEMENT,
    'moonstones',
    moonstoneLevelPrices,
  ],
  // The third commission waits for either of the first two, so a player who began on the
  // Moon and one who began in the valley both reach it. Behind Riverlight Court.
  [
    'willowkin-glade',
    'twin-hollows',
    'Willowkin Glade',
    [14, -102],
    ['seedling-grove', 'lantern-orchard', 'story-tree'],
    'south',
    HOME_SETTLEMENT,
    'coins',
    commissionLevelPrices,
    { sites: ['earthlight-conservatory', 'homecoming-commons'], level: 1 },
  ],
  // New Hollow Rising's two commissions, on outer slots 3 and 10, each turned to face the
  // outer ring road like the lots beside them.
  [
    'schoolyard-court',
    'hollow-rising',
    'Schoolyard Court',
    [10.7, 53.9],
    ['lamplit-library', 'little-planetarium', 'earthview-studio'],
    'north',
    MOON_SETTLEMENT,
    'coins',
    commissionLevelPrices,
    { building: 'craterSchool', level: 3 },
  ],
  [
    'crew-yard',
    'hollow-rising',
    'Crew Yard',
    [-30.6, -45.7],
    ['crew-canteen', 'mapmakers-hall', 'rover-track'],
    'south-east',
    MOON_SETTLEMENT,
    'coins',
    commissionLevelPrices,
    { building: 'expeditionGarage', level: 3 },
  ],
];
export const PERSONAL_AREAS = plots.map(
  ([id, era, label, position, choices, facing, settlement, currency, levelPrices, opens]) => ({
    id,
    label,
    era,
    positions: [position],
    facing: facing ?? 'south',
    settlement: settlement ?? HOME_SETTLEMENT,
    currency: currency ?? 'coins',
    ...(levelPrices === undefined ? {} : { levelPrices }),
    ...(opens === undefined ? {} : { opens }),
    choices,
    radius: id === 'monument' ? 9 : 7,
    timeless: id === 'monument',
  }),
);
// Incomplete historical definitions belong to the valley; unknown settlements do
// not acquire a renderer implicitly. Save normalization always uses the full catalog.
export const areaSettlement = settlementId;
export const areasForSettlement = (settlement = HOME_SETTLEMENT, areas = PERSONAL_AREAS) =>
  settlementPlaces(settlement, areas);
// Whether the town has reached the era that introduces a site.
export const areaEraReached = (town, area) =>
  ERAS.findIndex((e) => e.id === town.era) >= ERAS.findIndex((e) => e.id === area.era);
// The stage paid for at a site: 0 until a valid design is bought. Purchases only ever add
// a stage, so this never falls.
function areaBoughtLevel(town, id) {
  const area = AREA_BY_ID[id];
  const choice = town.personalisation?.areas?.[id]?.[0];
  if (!area || !area.choices.includes(choice)) return 0;
  const level = town.personalisation.areaLevels?.[id];
  return Number.isInteger(level) && level >= 1 ? level : 1;
}
// What a site waits for beyond its era (`opens`), mirrored by TownPersonalisation::opens:
// `{ building, level }` a finished building level, `{ sites, level }` a stage paid for at any
// one of those sites. Both only ever rise, so an open site stays open for every later save
// and replay. An opening this build does not know keeps the site closed.
function areaOpensMet(town, opens) {
  if (!opens) return true;
  if (typeof opens.building === 'string')
    return (town.buildings?.[opens.building] ?? 0) >= opens.level;
  if (Array.isArray(opens.sites))
    return opens.sites.some((id) => areaBoughtLevel(town, id) >= opens.level);
  return false;
}
// A site opens with its era and whatever its `opens` waits for.
export const areaUnlocked = (town, area) =>
  areaEraReached(town, area) && areaOpensMet(town, area.opens);
/**
 * The locked site that opens soonest: the earliest era first and, within an era, a site that
 * opens with the era itself before one that waits for a building or a commission. Ties keep
 * the catalogue's order. Null once every site is open.
 */
export function nextAreaToOpen(town, areas = PERSONAL_AREAS) {
  const era = (area) => ERAS.findIndex((e) => e.id === area.era);
  const waits = (area) => (area.opens ? 1 : 0);
  return (
    areas
      .filter((area) => !areaUnlocked(town, area))
      .sort((a, b) => era(a) - era(b) || waits(a) - waits(b))[0] ?? null
  );
}
// Five permanent milestones; era growth never adds another bill. Each paid level is
// built over `puzzles` completed puzzles (any puzzle, replays too), then unveiled with
// a `grand` cinematic or a short `reveal`. Timeless monuments build like a foundation.
export const LANDMARK_PROGRESSION = Object.freeze({
  version: 3,
  animationLevel: 3,
  // Preserve historical paid levels in saves/receipts, while displaying at most five.
  legacyLimit: 45,
  levels: [
    {
      label: 'Foundation',
      multiplier: 1,
      puzzles: 3,
      unveiling: 'grand',
      detail: 'Establish the monument on its stone court.',
    },
    {
      label: 'Grand court',
      multiplier: 4,
      puzzles: 1,
      unveiling: 'reveal',
      detail: 'Raise the main structure and complete its surrounding court.',
    },
    {
      label: 'Living landmark',
      multiplier: 10,
      puzzles: 1,
      unveiling: 'reveal',
      detail: 'Unveil the working centerpiece and ceremonial lamps.',
    },
    {
      label: 'Great monument',
      multiplier: 20,
      puzzles: 1,
      unveiling: 'reveal',
      detail: 'Add signature architecture and a taller silhouette.',
    },
    {
      label: 'Town wonder',
      multiplier: 35,
      puzzles: 1,
      unveiling: 'grand',
      detail: 'Complete the grand entrance and the monument’s signature crown.',
    },
  ],
});
export const landmarkLevel = (stage) =>
  LANDMARK_PROGRESSION.levels[
    Math.max(0, Math.min(LANDMARK_PROGRESSION.levels.length - 1, stage - 1))
  ];
// Version 2 receipts keep the original base-price multiplier curve. Never infer
// historical terms from a supplied price. Absent schedules use that curve; damaged
// or incomplete explicit schedules and unsupported versions fail closed.
export function landmarkPrice(area, choice, level, version = LANDMARK_PROGRESSION.version) {
  if (
    ![2, LANDMARK_PROGRESSION.version].includes(version) ||
    !area?.choices?.includes(choice) ||
    !Number.isInteger(level) ||
    level < 1 ||
    level > (area.timeless ? 1 : LANDMARK_PROGRESSION.levels.length)
  )
    return null;
  if (version === LANDMARK_PROGRESSION.version && area.levelPrices !== undefined) {
    const prices = area.levelPrices;
    if (
      !Array.isArray(prices) ||
      prices.length !== (area.timeless ? 1 : LANDMARK_PROGRESSION.levels.length) ||
      Array.from(prices).some((price) => !Number.isSafeInteger(price) || price < 0)
    )
      return null;
    return prices[level - 1];
  }
  const price =
    LANDMARK_BY_ID[choice]?.price * (area.timeless ? 1 : landmarkLevel(level).multiplier);
  return Number.isSafeInteger(price) && price >= 0 ? price : null;
}
// A monument is built once and retains its selected design.
export const areaMaximum = (town, area) => (areaUnlocked(town, area) ? areaCapacity(area) : 0);
const areaCapacity = (area) => (area.timeless ? 1 : LANDMARK_PROGRESSION.levels.length);
/**
 * A site's stage prices when every design shares one schedule, as a commission's even
 * stages do: `{ first, count, total }`. Null when designs are priced differently or a price
 * is unknown.
 */
export function sharedStagePrices(area) {
  const count = areaCapacity(area);
  const schedules = (area?.choices ?? []).map((choice) =>
    Array.from({ length: count }, (_, n) => landmarkPrice(area, choice, n + 1)),
  );
  const [schedule] = schedules;
  if (
    !schedule ||
    schedules.some((prices) => prices.some((price, n) => price === null || price !== schedule[n]))
  )
    return null;
  return { first: schedule[0], count, total: schedule.reduce((sum, price) => sum + price, 0) };
}
// Historical paid stages remain saved; their visible model caps at the final milestone.
export const areaStage = (town, area) =>
  areaUnlocked(town, area) && town.personalisation?.areas?.[area.id]?.[0]
    ? Math.min(town.personalisation.areaLevels?.[area.id] || 1, areaMaximum(town, area))
    : 0;
export const AREA_BY_ID = Object.fromEntries(PERSONAL_AREAS.map((a) => [a.id, a]));
// The monument standing on a site, or null while the site waits for one.
export const areaChoice = (town, area) => {
  const choice = town.personalisation?.areas?.[area.id]?.[0];
  return area.choices.includes(choice) ? choice : null;
};
// A site's name wherever it is shown: the building on it once one is chosen (under
// construction or standing), otherwise the site itself. A translation key.
export const areaName = (town, area) =>
  LANDMARK_BY_ID[areaChoice(town ?? {}, area)]?.label ?? area.label;
// A paid level under construction: `{ level, wins, required, ready }`, or null once
// the standing monument is complete. Construction is cosmetic; the paid stage, its
// price and honours never wait for it.
export function monumentWork(town, area) {
  const work = town.personalisation?.construction?.[area?.id];
  const level = town.personalisation?.areaLevels?.[area?.id];
  if (!work || !areaChoice(town, area) || work.level !== level || level > areaCapacity(area))
    return null;
  const required = landmarkLevel(level).puzzles;
  const wins = Math.min(required, Number.isInteger(work.wins) ? Math.max(0, work.wins) : 0);
  return { level, wins, required, ready: wins >= required };
}
// The level standing on the site: the previous one while the next is being built.
export const areaShownStage = (town, area) =>
  Math.max(0, areaStage(town, area) - (monumentWork(town, area) ? 1 : 0));
// Every completed puzzle moves each unfinished monument one step on.
export function advanceMonumentWorks(town) {
  const construction = town.personalisation?.construction ?? {};
  let changed = false;
  const next = Object.fromEntries(
    Object.entries(construction).map(([id, entry]) => {
      const work = AREA_BY_ID[id] && monumentWork(town, AREA_BY_ID[id]);
      if (!work || work.ready) return [id, entry];
      changed = true;
      return [id, { ...entry, wins: work.wins + 1 }];
    }),
  );
  return changed
    ? { ...town, personalisation: { ...town.personalisation, construction: next } }
    : town;
}
// Removing the scaffolding of a finished level; the cinematic follows the commit.
export function unveilLandmark(town, id, level) {
  const area = AREA_BY_ID[id];
  const work = area && monumentWork(town, area);
  if (!work?.ready || work.level !== level) return null;
  const construction = { ...town.personalisation.construction };
  delete construction[id];
  return { ...town, personalisation: { ...town.personalisation, construction } };
}
// Each site keeps its first choice and builds one level at a time.
export function landmarkOffer(town, area, choice, version = LANDMARK_PROGRESSION.version) {
  if (!area || !areaUnlocked(town, area) || !area.choices.includes(choice)) return null;
  const current = town.personalisation?.areas?.[area.id]?.[0];
  const stage = areaStage(town, area);
  if (
    current &&
    (area.timeless ||
      current !== choice ||
      stage >= areaMaximum(town, area) ||
      monumentWork(town, area))
  )
    return null;
  const level = area.timeless ? 1 : stage + 1;
  const price = landmarkPrice(area, choice, level, version);
  if (price === null) return null;
  return { choice, level, price, expectedChoice: current || null, expectedLevel: stage };
}
// One extension point for price display, affordability and spending. New resource
// payments must be implemented here and in the server receipt validator together.
// Unknown resources fail closed and never silently spend coins.
export function landmarkPayment(town, area, price) {
  const currency = area?.currency ?? 'coins';
  const terms = { currency, price };
  const balance = currencyBalance(town, currency);
  return {
    currency,
    price,
    balance,
    affordable: canAffordPrice(town, terms),
    missing: Math.max(0, price - balance),
    icon: currency === 'moonstones' ? 'moonstone' : currency === 'coins' ? 'coin' : 'crystal',
    spend: () => payPrice(town, terms),
  };
}
export function purchaseLandmark(town, command) {
  const area = PERSONAL_AREAS.find((a) => a.id === command.id);
  const offer = landmarkOffer(town, area, command.value, command.monumentVersion);
  if (
    !offer ||
    command.slot !== 0 ||
    command.expectedChoice !== offer.expectedChoice ||
    command.expectedLevel !== offer.expectedLevel ||
    (command.currency !== undefined && command.currency !== area.currency) ||
    (command.price !== undefined && command.price !== offer.price) ||
    !landmarkPayment(town, area, offer.price).affordable
  )
    return null;
  return {
    ...landmarkPayment(town, area, offer.price).spend(),
    personalisation: {
      ...town.personalisation,
      areas: { ...town.personalisation?.areas, [area.id]: [offer.choice] },
      areaLevels: { ...town.personalisation?.areaLevels, [area.id]: offer.level },
      construction: {
        ...town.personalisation?.construction,
        [area.id]: { level: offer.level, wins: 0 },
      },
    },
  };
}
