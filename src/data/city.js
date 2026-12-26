import buildingStyles from './cityBuildingStyles.json';
import { ERAS, ERA_BY_ID, eraEvolution } from './eras';
import { MOON_SETTLEMENT } from './settlements';
// City growth adds bounded capacity. Modernizing an existing service does not multiply it.
export const CITY_ERAS = ERAS.filter((era) => era.evolution.style === 'city').map((era) => era.id);
export const isCityEra = (era) => eraEvolution(era).style === 'city';
// Large civic landmarks carry a modest premium; earnings and rewards stay unchanged.
export const isMajorCityBuilding = (id) =>
  ['airport', 'skyline', 'cityHomes', 'skyPods', 'spaceElevator', 'ribbonLanding'].includes(id);
export const cityBuildingPrice = (id, price) =>
  Math.ceil(price * (isMajorCityBuilding(id) ? 1.25 : 1));
export const CITY_FAMILIES = {
  ...Object.fromEntries(
    Object.entries(buildingStyles).map(([kind, appearance]) => [kind, appearance.family]),
  ),
  airport: 'airport',
  radioTower: 'radio',
  concertHall: 'concert',
  television: 'television',
  skyline: 'skyline',
  square: 'square',
  bridge: 'bridge',
  horseField: 'field',
  park: 'park',
  riverPark: 'park',
};
export const CITY_DESCRIPTIONS = {
  civic: [
    'A brick civic hall, sheltered entrance and tall windows welcome the rebuilding neighborhood.',
    'A bright public atrium and planted roof renew the familiar civic landmark.',
  ],
  residence: [
    'Brick courtyard housing and sheltered balconies make room for neighborhood life.',
    'Timber screens, glass balconies and roof gardens frame the familiar homes.',
  ],
  retail: [
    'Wide shop windows and a striped canopy open onto the old shopping street.',
    'A timber market arcade and planted terrace welcome shoppers on foot.',
  ],
  depot: [
    'A broad vehicle bay and a sawtooth workshop roof keep the established service working.',
    'The familiar workshop gains roof panels, glazed doors and a sheltered service court.',
  ],
  farm: [
    'A low packing barn and grain silos serve the growing cooperative farm.',
    'Greenhouse roofs and planted growing beds renew the old farm.',
  ],
  water: [
    'A clean-lined utility hall and round reservoir preserve the city water and power services.',
    'A landscaped utility landmark pairs a glass control room with roof panels.',
  ],
  river: [
    'A sheltered marina landing keeps the working riverfront connected to town.',
    'Timber decking and a glazed pavilion open the historic landing to the promenade.',
  ],
  station: [
    'A rebuilt brick concourse and long platform canopy welcome the motor railcar.',
    'A glazed transit entrance, roof panels and cycle stands serve the electric railway.',
  ],
  culture: [
    'A low gallery wing and shaded reading terrace celebrate the city history.',
    'A glazed reading hall and sculpted roof connect culture with the old town.',
  ],
  research: [
    'A public discovery hall shares the story of the mine.',
    'A faceted crystal atrium and rooftop observatory link the city to its mining roots.',
  ],
  square: [
    'Stone seating and a fountain in the style of the day renew the civic square.',
    'A planted pedestrian plaza frames the new fountain.',
  ],
  bridge: [
    'Broad approach rails and paired lamps frame the familiar river crossing.',
    'A light pedestrian canopy and cycle rails renew the historic bridge approaches.',
  ],
  field: [
    'A shaded viewing pavilion and new seating welcome visitors to the horse field.',
    'A solar shade canopy and planted borders preserve the horses in the modern city.',
  ],
  park: [
    'A shaded garden pavilion and new benches frame the playground.',
    'A planted promenade, solar shade and cycle stands welcome families by the river.',
  ],
};
const LANDMARK_VISITORS = { airport: 4, radioTower: 2, concertHall: 4, television: 2 };
const newLandmarks = [
  [
    'airport',
    'Prospect regional airport',
    'Airport',
    'aviation',
    'airport',
    'A western gateway with a runway across several parcels',
  ],
  [
    'radioTower',
    'Valley radio station',
    'Radio tower',
    'aviation',
    'radio',
    'Radio brings news and music to the valley',
  ],
  [
    'concertHall',
    'Prospect live concert hall',
    'Concert hall',
    'broadcast',
    'concert',
    'A stage for the music of a growing city',
  ],
  [
    'television',
    'Valley television studios',
    'TV studios',
    'broadcast',
    'television',
    'Local television puts Prospect Hollow on screen',
  ],
  [
    'skyline',
    'Prospect business tower',
    'Business tower',
    'broadcast',
    'skyline',
    'A new skyline above the old streets',
  ],
].map(([id, name, shortName, introducedEra, family, purpose]) => ({
  id,
  kind: id,
  name,
  shortName,
  introducedEra,
  family,
  purpose,
  // Landmarks draw visitors, who need water and food like residents do.
  effects: { ...(LANDMARK_VISITORS[id] ? { visitors: LANDMARK_VISITORS[id] } : {}), comfort: 1 },
  color: '#71938a',
  unlock: [],
}));

// The garden district uses the same bounded service and construction lifecycle
// as every city building. Content varies here; tier behavior stays shared.
const gardenBuildings = [
  {
    id: 'teaHouse',
    name: 'Clover riverside tea house',
    shortName: 'Tea house',
    purpose: 'A quiet cup and a garden veranda for neighbors',
    introducedEra: 'canopy',
    family: 'culture',
    effects: { visitors: 2, comfort: 2 },
    color: '#89a587',
  },
  {
    id: 'blossomAtelier',
    name: 'Seed & Blossom atelier',
    shortName: 'Blossom atelier',
    purpose: 'Grow seeds, share harvests and make beautiful things',
    introducedEra: 'canopy',
    family: 'farm',
    effects: { food: 4, water: 4, comfort: 1 },
    color: '#89a587',
  },
  {
    id: 'orchardCottages',
    name: 'Cloudberry orchard cottages',
    shortName: 'Orchard cottages',
    purpose: 'Cozy homes around a shared fruit garden',
    introducedEra: 'canopy',
    family: 'residence',
    effects: { housing: 4, comfort: 1 },
    color: '#89a587',
  },
  {
    id: 'glassworks',
    name: 'Hollow crystal glassworks',
    shortName: 'Glassworks',
    purpose: 'Shape mine crystals into glass that gathers daylight',
    introducedEra: 'riverlight',
    family: 'research',
    effects: { visitors: 2, comfort: 2 },
    color: '#aaa1bc',
  },
  {
    id: 'springsRetreat',
    name: 'Willow warm springs retreat',
    shortName: 'Springs retreat',
    purpose: 'Quiet pools, warm water and a sheltered lounge',
    introducedEra: 'riverlight',
    family: 'water',
    effects: { water: 4, comfort: 1 },
    color: '#aaa1bc',
  },
  {
    id: 'riverlightPavilion',
    name: 'Prospect Riverlight pavilion',
    shortName: 'Riverlight pavilion',
    purpose: 'A luminous gathering place for the whole valley',
    introducedEra: 'riverlight',
    family: 'culture',
    effects: { visitors: 4, comfort: 3 },
    color: '#aaa1bc',
  },
].map((building) => ({
  ...building,
  kind: building.id,
  unlock: [{ id: 'bridge', level: 1 }],
}));
for (const building of gardenBuildings) CITY_FAMILIES[building.kind] = building.family;

// Skyward quarter beyond the railway, and the space elevator beside the mine. They
// share the garden district's parcel, construction and service lifecycle.
const skywardBuildings = [
  {
    id: 'skyHarbour',
    name: 'Prospect sky harbour',
    shortName: 'Sky harbour',
    purpose: 'Airships and kite-sail gliders moor above the valley',
    introducedEra: 'skysail',
    family: 'station',
    effects: { visitors: 4, comfort: 2 },
    color: '#e8a64a',
  },
  {
    id: 'cloudOrchard',
    name: 'Drifting cloud orchard',
    shortName: 'Cloud orchard',
    purpose: 'Willowkin gardeners tend fruit trees on little floating islands',
    introducedEra: 'skysail',
    family: 'farm',
    effects: { food: 4, water: 4, comfort: 1 },
    color: '#e8a64a',
  },
  {
    id: 'windsongLofts',
    name: 'Windsong lofts',
    shortName: 'Windsong lofts',
    purpose: 'Breezy homes under sailcloth roofs',
    introducedEra: 'skysail',
    family: 'residence',
    effects: { housing: 4, comfort: 1 },
    color: '#e8a64a',
  },
  {
    id: 'greatTelescope',
    name: 'Great telescope and planetarium',
    shortName: 'Great telescope',
    purpose: 'Watch the night sky together and find our crystals on the Moon',
    introducedEra: 'stargazer',
    family: 'research',
    effects: { visitors: 4, comfort: 2 },
    color: '#3f4f84',
  },
  {
    id: 'dewlightGardens',
    name: 'Dewlight gardens',
    shortName: 'Dewlight gardens',
    purpose: 'Willowkin night gardens that gather dew and grow by starlight',
    introducedEra: 'stargazer',
    family: 'farm',
    effects: { food: 4, water: 4, comfort: 1 },
    color: '#3f4f84',
  },
  {
    id: 'starlightTerraces',
    name: 'Starlight terraces',
    shortName: 'Starlight terraces',
    purpose: 'Homes with a rooftop dome for every family',
    introducedEra: 'stargazer',
    family: 'residence',
    effects: { housing: 4, comfort: 1 },
    color: '#3f4f84',
  },
  {
    id: 'spaceElevator',
    name: 'Hollow space elevator',
    shortName: 'Space elevator',
    purpose: 'A silver ribbon carrying supplies and Willowkin seedlings to the Moon',
    introducedEra: 'moonward',
    family: 'station',
    effects: { visitors: 6, comfort: 3 },
    color: '#e8b84a',
    unlock: [{ id: 'railDepot', level: 1 }],
  },
  {
    id: 'moonpost',
    name: 'Moonpost office',
    shortName: 'Moonpost',
    purpose: 'Letters and parcels between Prospect Hollow and the Moon',
    introducedEra: 'moonward',
    family: 'civic',
    effects: { visitors: 2, comfort: 2 },
    color: '#e8b84a',
  },
  {
    id: 'missionHomesteads',
    name: 'Mission homesteads',
    shortName: 'Mission homesteads',
    purpose: 'Homes for the families of our Moon crews',
    introducedEra: 'moonward',
    family: 'residence',
    effects: { housing: 4, comfort: 1 },
    color: '#e8b84a',
  },
].map((building) => ({
  unlock: [{ id: 'bridge', level: 1 }],
  ...building,
  kind: building.id,
}));
for (const building of skywardBuildings) CITY_FAMILIES[building.kind] = building.family;

// Twin Hollows: the homecoming hall in the valley, and New Hollow on the Moon.
// Moon buildings share every lifecycle (offers, construction, needs, saves) but
// stand on the Moon map instead of a valley lot.
const twinBuildings = [
  {
    id: 'homecomingHall',
    name: 'Homecoming hall',
    shortName: 'Homecoming hall',
    purpose: 'Where families welcome their Moon crews home',
    family: 'culture',
    effects: { visitors: 4, comfort: 3 },
  },
  {
    id: 'ribbonLanding',
    name: 'Ribbon landing',
    shortName: 'Ribbon landing',
    purpose: 'The Moon end of the ribbon, where climbers unload',
    family: 'station',
    effects: { visitors: 4, comfort: 1 },
  },
  {
    id: 'settlerDomes',
    name: 'Settler domes',
    shortName: 'Settler domes',
    purpose: 'Snug glass-roofed homes for the first Moon families',
    family: 'residence',
    effects: { housing: 6, comfort: 1 },
  },
  {
    id: 'craterIceWell',
    name: 'Crater ice well',
    shortName: 'Ice well',
    purpose: 'Melts crater ice into fresh water for New Hollow',
    family: 'water',
    effects: { water: 12, comfort: 1 },
  },
  {
    id: 'earthlightGreenhouse',
    name: 'Earthlight greenhouse',
    shortName: 'Greenhouse',
    purpose: 'Valley seeds grow under the glow of Earth',
    family: 'farm',
    effects: { food: 12, comfort: 1 },
  },
  {
    id: 'willowkinDome',
    name: 'Willowkin garden dome',
    shortName: 'Willowkin dome',
    purpose: 'The first Willowkin born on the Moon grow up under glass',
    family: 'culture',
    effects: { visitors: 2, comfort: 2 },
  },
  {
    id: 'newHollowCommons',
    name: 'New Hollow commons',
    shortName: 'Commons',
    purpose: 'A meeting hall for the whole Moon settlement',
    family: 'civic',
    effects: { visitors: 2, comfort: 2 },
  },
  {
    id: 'craterHomesteads',
    name: 'Crater homesteads',
    shortName: 'Crater homesteads',
    purpose: 'Frontier homes along the crater rim',
    family: 'residence',
    effects: { housing: 6, comfort: 1 },
  },
  {
    id: 'moonstoneWorkshop',
    name: 'Moonstone workshop',
    shortName: 'Moonstone workshop',
    purpose: 'Polishes moonstone keepsakes to send home',
    family: 'research',
    effects: { visitors: 2, comfort: 1 },
  },
  {
    id: 'roverBarn',
    name: 'Rover barn',
    shortName: 'Rover barn',
    purpose: 'Friendly rovers for crater picnics and ice runs',
    family: 'depot',
    effects: { comfort: 2 },
  },
  {
    id: 'saucerPad',
    name: 'Saucer Pad',
    shortName: 'Saucer Pad',
    purpose: 'A welcoming landing place for shuttles from the valley',
    family: 'station',
    effects: { comfort: 2 },
    requiredForEraCompletion: false,
    unlock: [
      { id: 'ribbonLanding', level: 1 },
      { id: 'roverBarn', level: 1 },
    ],
  },
  {
    id: 'earthriseLookout',
    name: 'Earthrise lookout',
    shortName: 'Earthrise lookout',
    purpose: 'Watch the valley rise over the crater rim',
    family: 'culture',
    effects: { visitors: 2, comfort: 2 },
  },
].map(({ id, ...building }) => ({
  id,
  kind: id,
  introducedEra: 'twin-hollows',
  color: '#8fa0b8',
  ...building,
  ...(id === 'homecomingHall'
    ? { unlock: [{ id: 'bridge', level: 1 }] }
    : {
        settlement: MOON_SETTLEMENT,
        unlock: building.unlock ?? [{ id: 'spaceElevator', level: 1 }],
      }),
}));
for (const building of twinBuildings) CITY_FAMILIES[building.kind] = building.family;

// New Hollow Rising: New Hollow grows into a town of its own on the crater's outer ring.
// The valley keeps its Twin Hollows look; every new building stands on the Moon.
const risingBuildings = [
  {
    id: 'ringTram',
    name: 'Ring tram stop',
    shortName: 'Tram stop',
    purpose: 'A little tram that circles the new streets, never late',
    family: 'station',
    effects: { visitors: 4, comfort: 1 },
  },
  {
    id: 'dewfallCistern',
    name: 'Dewfall cistern',
    shortName: 'Cistern',
    purpose: 'Water for the new streets, drawn from frost the night leaves behind',
    family: 'water',
    effects: { water: 12, comfort: 1 },
  },
  {
    id: 'orchardVaults',
    name: 'Orchard vaults',
    shortName: 'Orchard vaults',
    purpose: 'Willowkin-tended fruit trees under long glass vaults',
    family: 'farm',
    effects: { food: 12, comfort: 1 },
  },
  {
    id: 'lanternRow',
    name: 'Lantern Row',
    shortName: 'Lantern Row',
    purpose: 'Family homes along a glazed street, a lantern at every door',
    family: 'residence',
    effects: { housing: 6, comfort: 1 },
    unlock: [{ id: 'ringTram', level: 1 }],
  },
  {
    id: 'ringMarket',
    name: 'Ring market',
    shortName: 'Market',
    purpose: 'Stalls full of crater-grown produce',
    family: 'retail',
    effects: { visitors: 4, comfort: 2 },
    unlock: [
      { id: 'ringTram', level: 1 },
      { id: 'orchardVaults', level: 1 },
    ],
  },
  {
    id: 'craterSchool',
    name: 'Crater school',
    shortName: 'School',
    purpose: 'Where the first children born on the Moon learn their letters',
    family: 'civic',
    effects: { visitors: 2, comfort: 3 },
    unlock: [{ id: 'lanternRow', level: 1 }],
  },
  {
    id: 'earthviewTerraces',
    name: 'Earthview terraces',
    shortName: 'Terraces',
    purpose: 'Stepped homes with a window on the valley',
    family: 'residence',
    effects: { housing: 6, comfort: 1 },
    unlock: [
      { id: 'lanternRow', level: 2 },
      { id: 'dewfallCistern', level: 1 },
    ],
  },
  {
    id: 'expeditionGarage',
    name: 'Expedition garage',
    shortName: 'Garage',
    purpose: 'Long-range rovers that explore beyond the crater rim',
    family: 'depot',
    effects: { comfort: 2 },
    unlock: [{ id: 'ringTram', level: 2 }],
  },
  {
    id: 'craterInn',
    name: 'Crater inn',
    shortName: 'Inn',
    purpose: 'Warm beds for guests off the ribbon and the saucer',
    family: 'culture',
    effects: { visitors: 4, comfort: 2 },
    unlock: [{ id: 'ringMarket', level: 1 }],
  },
  {
    id: 'starwatchDish',
    name: 'Starwatch dish',
    shortName: 'Starwatch',
    purpose: 'Listens past the rim while the Willowkin elders name the stars',
    family: 'research',
    effects: { visitors: 2, comfort: 3 },
    unlock: [
      { id: 'craterSchool', level: 1 },
      { id: 'expeditionGarage', level: 1 },
    ],
  },
  {
    id: 'moonballField',
    name: 'Moonball field',
    shortName: 'Moonball field',
    purpose: 'Low-gravity games where the whole crater comes to cheer',
    family: 'park',
    effects: { comfort: 3 },
    requiredForEraCompletion: false,
    unlock: [
      { id: 'craterSchool', level: 1 },
      { id: 'ringMarket', level: 1 },
    ],
  },
  {
    id: 'craterPondGarden',
    name: 'Crater pond garden',
    shortName: 'Pond garden',
    purpose: 'A Willowkin pond with reeds and stepping stones under open glass',
    family: 'park',
    effects: { comfort: 3 },
    requiredForEraCompletion: false,
    unlock: [
      { id: 'dewfallCistern', level: 2 },
      { id: 'orchardVaults', level: 2 },
    ],
  },
].map(({ id, ...building }) => ({
  id,
  kind: id,
  introducedEra: 'hollow-rising',
  color: '#a9b8c9',
  settlement: MOON_SETTLEMENT,
  // The outer ring opens once New Hollow's first landing stands.
  unlock: [{ id: 'ribbonLanding', level: 1 }],
  ...building,
}));
for (const building of risingBuildings) CITY_FAMILIES[building.kind] = building.family;

// The Quiet Signal: a neighbourhood beyond the crater rim, gathered round a black stone
// that nobody built. Every building stands in the Far Rim district on the Moon. The stone
// itself is a fixed landmark (moonSettlement.js), never a building.
const signalBuildings = [
  {
    id: 'listeningHouse',
    name: 'Listening house',
    shortName: 'Listening house',
    purpose: 'Instruments that measure the stone’s pulse, and dishes that follow it',
    family: 'research',
    effects: { visitors: 2, comfort: 3 },
  },
  {
    id: 'stillwaterBasin',
    name: 'Stillwater basin',
    shortName: 'Stillwater',
    purpose: 'Water for the Far Rim, kept so still that each pulse draws a ring on it',
    family: 'water',
    effects: { water: 14, comfort: 1 },
  },
  {
    id: 'tonewoodConservatory',
    name: 'Tonewood conservatory',
    shortName: 'Conservatory',
    purpose: 'Willowkin-grown food and tonewood, every leaf leaning toward the stone',
    family: 'farm',
    effects: { food: 14, comfort: 1 },
  },
  {
    id: 'farRimHomes',
    name: 'Far Rim homes',
    shortName: 'Far Rim homes',
    purpose: 'Homes for researchers, craftspeople and families, their windows facing the stone',
    family: 'residence',
    effects: { housing: 6, comfort: 1 },
    unlock: [{ id: 'listeningHouse', level: 1 }],
  },
  {
    id: 'resonanceWorkshop',
    name: 'Resonance workshop',
    shortName: 'Workshop',
    purpose: 'Lenses, tuning frames and wooden resonators, made by hand',
    family: 'depot',
    effects: { visitors: 2, comfort: 2 },
    unlock: [
      { id: 'listeningHouse', level: 1 },
      { id: 'tonewoodConservatory', level: 1 },
    ],
  },
  {
    id: 'signalTerrace',
    name: 'Signal terrace',
    shortName: 'Signal terrace',
    purpose: 'Where New Hollow gathers before the stone, and where its answer is sent',
    family: 'culture',
    effects: { visitors: 4, comfort: 2 },
    unlock: [
      { id: 'resonanceWorkshop', level: 2 },
      { id: 'farRimHomes', level: 1 },
    ],
  },
  {
    id: 'patternGarden',
    name: 'Pattern garden',
    shortName: 'Pattern garden',
    purpose: 'A Willowkin root garden, where the roots grow in shapes that repeat',
    family: 'park',
    effects: { comfort: 3 },
    requiredForEraCompletion: false,
    unlock: [
      { id: 'tonewoodConservatory', level: 2 },
      { id: 'stillwaterBasin', level: 1 },
    ],
  },
].map(({ id, ...building }) => ({
  id,
  kind: id,
  introducedEra: 'quiet-signal',
  color: '#8d97ad',
  settlement: MOON_SETTLEMENT,
  // The Far Rim road leaves from New Hollow's first landing.
  unlock: [{ id: 'ribbonLanding', level: 1 }],
  ...building,
}));
for (const building of signalBuildings) CITY_FAMILIES[building.kind] = building.family;

// The Starward Passage: Departure Sound, a harbour in the highlands east of the crater, built
// round the cradle The Wayfarer leaves from.
const passageBuildings = [
  {
    id: 'chartHouse',
    name: 'Chart house',
    shortName: 'Chart house',
    purpose: 'Where the stone’s map is read, one named star at a time',
    family: 'research',
    effects: { visitors: 2, comfort: 2 },
  },
  {
    id: 'condenserField',
    name: 'Condenser field',
    shortName: 'Condensers',
    purpose: 'Copper fins that gather the night’s frost for the harbour',
    family: 'water',
    effects: { water: 16, comfort: 1 },
  },
  {
    id: 'provisionGardens',
    name: 'Provision gardens',
    shortName: 'Provisions',
    purpose: 'Food for the harbour, and stores packed for a long voyage',
    family: 'farm',
    effects: { food: 16, comfort: 1 },
  },
  {
    id: 'navigatorsRow',
    name: 'Navigators’ row',
    shortName: 'Navigators’ row',
    purpose: 'Tall houses with a star deck on every roof',
    family: 'residence',
    effects: { housing: 6, comfort: 1 },
    unlock: [{ id: 'chartHouse', level: 1 }],
  },
  {
    id: 'sailLoft',
    name: 'Sail loft',
    shortName: 'Sail loft',
    purpose: 'Gold sails, thin as breath, sewn and folded by hand',
    family: 'depot',
    effects: { visitors: 2, comfort: 2 },
    unlock: [
      { id: 'chartHouse', level: 1 },
      { id: 'provisionGardens', level: 1 },
    ],
  },
  {
    id: 'departureBerth',
    name: 'Departure berth',
    shortName: 'Berth',
    purpose: 'The cradle where The Wayfarer is built, and where its light is kept',
    family: 'culture',
    effects: { visitors: 6, comfort: 3 },
    unlock: [
      { id: 'sailLoft', level: 2 },
      { id: 'navigatorsRow', level: 1 },
    ],
  },
  {
    id: 'kiteObservatory',
    name: 'Kite observatory',
    shortName: 'Kites',
    purpose: 'Instruments flown on long lines, up where the view is clearest',
    family: 'park',
    effects: { comfort: 3 },
    requiredForEraCompletion: false,
    unlock: [
      { id: 'chartHouse', level: 2 },
      { id: 'condenserField', level: 1 },
    ],
  },
].map(({ id, ...building }) => ({
  id,
  kind: id,
  introducedEra: 'starward-passage',
  color: '#c08a5a',
  settlement: MOON_SETTLEMENT,
  // The harbour road opens once New Hollow has sent its answer.
  unlock: [{ id: 'signalTerrace', level: 3 }],
  ...building,
}));
for (const building of passageBuildings) CITY_FAMILIES[building.kind] = building.family;

// The Returning Spring: Glasswater Vale, terraces and greenhouses round the First Grove, for
// the seeds The Wayfarer brought home.
const springBuildings = [
  {
    id: 'receivingDock',
    name: 'Receiving dock',
    shortName: 'Dock',
    purpose: 'Where the drifting nursery was brought down and gently opened',
    family: 'depot',
    effects: { visitors: 4, comfort: 1 },
  },
  {
    id: 'mistTerraces',
    name: 'Mist terraces',
    shortName: 'Mist terraces',
    purpose: 'Water that climbs as mist and comes down as rain',
    family: 'water',
    effects: { water: 18, comfort: 1 },
  },
  {
    id: 'seedKitchen',
    name: 'Seed kitchen',
    shortName: 'Seed kitchen',
    purpose: 'Bread, soup and one long table for everyone who digs',
    family: 'farm',
    effects: { food: 18, comfort: 1 },
  },
  {
    id: 'gardenHomes',
    name: 'Garden homes',
    shortName: 'Garden homes',
    purpose: 'Amber roofs, and a garden bed under every window',
    family: 'residence',
    effects: { housing: 6, comfort: 2 },
    unlock: [{ id: 'receivingDock', level: 1 }],
  },
  {
    id: 'seedArchive',
    name: 'Seed archive',
    shortName: 'Archive',
    purpose: 'Every seed has a drawer, a drawing and somebody who looks in on it',
    family: 'research',
    effects: { visitors: 2, comfort: 2 },
    unlock: [
      { id: 'receivingDock', level: 1 },
      { id: 'mistTerraces', level: 1 },
    ],
  },
  {
    id: 'graftingHall',
    name: 'Grafting hall',
    shortName: 'Grafting hall',
    purpose: 'Where a valley branch and a stranger’s learn to grow as one',
    family: 'civic',
    effects: { visitors: 2, comfort: 2 },
    unlock: [
      { id: 'seedArchive', level: 1 },
      { id: 'seedKitchen', level: 1 },
    ],
  },
  {
    id: 'firstGrove',
    name: 'First grove',
    shortName: 'First grove',
    purpose: 'One tree from a very long way off, and room round it for more',
    family: 'culture',
    effects: { visitors: 4, comfort: 3 },
    unlock: [
      { id: 'graftingHall', level: 2 },
      { id: 'gardenHomes', level: 2 },
    ],
  },
  {
    id: 'fireflyWalk',
    name: 'Firefly walk',
    shortName: 'Firefly walk',
    purpose: 'A path to take slowly, after the lamps go out',
    family: 'park',
    effects: { comfort: 3 },
    requiredForEraCompletion: false,
    unlock: [
      { id: 'mistTerraces', level: 2 },
      { id: 'seedKitchen', level: 2 },
    ],
  },
].map(({ id, ...building }) => ({
  id,
  kind: id,
  introducedEra: 'returning-spring',
  color: '#7fa86f',
  settlement: MOON_SETTLEMENT,
  // The vale opens once The Wayfarer has left, and come home.
  unlock: [{ id: 'departureBerth', level: 3 }],
  ...building,
}));
for (const building of springBuildings) CITY_FAMILIES[building.kind] = building.family;

// Each level's benefit line follows the building's effects, so a balance change
// can never leave an outdated number in the text.
export function cityBenefit({ housing, visitors, food, water, comfort }, level) {
  const parts = [];
  if (housing) parts.push(`Room for ${housing * level} residents.`);
  if (visitors) parts.push(`Room for ${visitors * level} visitors.`);
  if (food && food === water) parts.push(`Adds food and water for ${food * level} people.`);
  else {
    if (food) parts.push(`Adds food for ${food * level} people.`);
    if (water) parts.push(`Adds water for ${water * level} people.`);
  }
  if (comfort) parts.push(`Adds ${comfort * level} comfort in total.`);
  return parts.join(' ');
}

export const CITY_BUILDINGS = [
  ...gardenBuildings,
  ...newLandmarks,
  {
    id: 'cityHall',
    kind: 'cityHall',
    name: 'Prospect city hall',
    shortName: 'City hall',
    purpose: 'A meeting place for a growing city',
    introducedEra: 'post-war',
    family: 'civic',
    effects: {
      comfort: 2,
    },
    color: '#71938a',
    unlock: [
      {
        id: 'bridge',
        level: 1,
      },
    ],
  },
  {
    id: 'apartments',
    kind: 'apartments',
    name: 'Cedar court apartments',
    shortName: 'Apartments',
    purpose: 'More neighbors around a shared courtyard',
    introducedEra: 'post-war',
    family: 'residence',
    effects: {
      housing: 8,
      comfort: 1,
    },
    color: '#71938a',
    unlock: [
      {
        id: 'bridge',
        level: 1,
      },
    ],
  },
  {
    id: 'supermarket',
    kind: 'supermarket',
    name: 'Valley food hall',
    shortName: 'Food hall',
    purpose: 'Fresh produce for the whole city',
    introducedEra: 'post-war',
    family: 'retail',
    effects: {
      food: 5,
      comfort: 1,
    },
    color: '#71938a',
    unlock: [
      {
        id: 'bridge',
        level: 1,
      },
    ],
  },
  {
    id: 'waterPlant',
    kind: 'waterPlant',
    name: 'Prospect water plant',
    shortName: 'Water plant',
    purpose: 'Clean water for the new neighborhoods',
    introducedEra: 'post-war',
    family: 'water',
    effects: {
      water: 5,
      comfort: 1,
    },
    color: '#71938a',
    unlock: [
      {
        id: 'bridge',
        level: 1,
      },
    ],
  },
  {
    id: 'transitHub',
    kind: 'transitHub',
    name: 'Prospect transit interchange',
    shortName: 'Transit hub',
    purpose: 'A shared journey through the city',
    introducedEra: 'contemporary',
    family: 'station',
    effects: {
      visitors: 2,
      comfort: 1,
    },
    color: '#71938a',
    unlock: [
      {
        id: 'bridge',
        level: 1,
      },
    ],
  },
  {
    id: 'library',
    kind: 'library',
    name: 'Riverlight internet café',
    shortName: 'Internet café',
    purpose: 'Computers and internet access for everyone',
    introducedEra: 'contemporary',
    family: 'culture',
    effects: {
      comfort: 2,
    },
    color: '#71938a',
    unlock: [
      {
        id: 'bridge',
        level: 1,
      },
    ],
  },
  {
    id: 'crystalLab',
    kind: 'crystalLab',
    name: 'Prospect technology campus',
    shortName: 'Technology campus',
    purpose: 'Servers and software connect the city to the world',
    introducedEra: 'contemporary',
    family: 'research',
    effects: {
      comfort: 1,
    },
    color: '#71938a',
    unlock: [
      {
        id: 'bridge',
        level: 1,
      },
    ],
  },
  {
    id: 'cityHomes',
    kind: 'cityHomes',
    name: 'Willow city towers',
    shortName: 'City towers',
    purpose: 'Homes above familiar neighborhood shops',
    introducedEra: 'contemporary',
    family: 'residence',
    effects: {
      housing: 6,
      comfort: 1,
    },
    color: '#71938a',
    unlock: [
      {
        id: 'bridge',
        level: 1,
      },
    ],
  },
  {
    id: 'riverPark',
    kind: 'riverPark',
    name: 'Prospect river promenade',
    shortName: 'River promenade',
    purpose: 'The river belongs to everyone',
    introducedEra: 'contemporary',
    family: 'park',
    effects: {
      comfort: 2,
    },
    color: '#71938a',
    unlock: [
      {
        id: 'bridge',
        level: 1,
      },
    ],
  },
  {
    id: 'skyPods',
    kind: 'skyPods',
    name: 'Cloudberry sky pods',
    shortName: 'Sky pods',
    purpose: 'Round homes stacked above a garden street',
    introducedEra: 'tomorrow',
    family: 'residence',
    effects: {
      housing: 6,
      comfort: 1,
    },
    color: '#71938a',
    unlock: [
      {
        id: 'bridge',
        level: 1,
      },
    ],
  },
  {
    id: 'biodome',
    kind: 'biodome',
    name: 'Prospect solar biodome',
    shortName: 'Biodome',
    purpose: 'Fresh harvests under glass all year round',
    introducedEra: 'tomorrow',
    family: 'farm',
    effects: {
      food: 5,
      comfort: 1,
    },
    color: '#71938a',
    unlock: [
      {
        id: 'bridge',
        level: 1,
      },
    ],
  },
  {
    id: 'maglevStation',
    kind: 'maglevStation',
    name: 'Hollow maglev loop',
    shortName: 'Maglev loop',
    purpose: 'Quiet pods glide visitors across the valley',
    introducedEra: 'tomorrow',
    family: 'station',
    effects: {
      visitors: 2,
      comfort: 1,
    },
    color: '#71938a',
    unlock: [
      {
        id: 'bridge',
        level: 1,
      },
    ],
  },
  ...skywardBuildings,
  ...twinBuildings,
  ...risingBuildings,
  ...signalBuildings,
  ...passageBuildings,
  ...springBuildings,
].map((building) => ({
  ...building,
  stages: [
    'Empty plot',
    ...[1, 2, 3].map((level) => `${ERA_BY_ID[building.introducedEra].label} · Level ${level}`),
  ],
  // Each level costs the era's newBuildingPrices (BUILDINGS in town.js).
  upgrades: [1, 2, 3].map((level, index) => ({
    runs: isMajorCityBuilding(building.id) && index === 0 ? 2 : 1,
    title: index ? 'Expand {building}' : 'Build {building}',
    benefit: cityBenefit(building.effects, level),
    story: cityBenefit(building.effects, level),
    speaker: 'Ada · the caretaker',
  })),
}));
export const cityVariant = (kind, era) =>
  ['airport', 'radio', 'concert', 'television', 'skyline'].includes(CITY_FAMILIES[kind])
    ? 'Renew the landmark with improved facilities and city lighting.'
    : (eraEvolution(era).cityDescription ?? CITY_DESCRIPTIONS[CITY_FAMILIES[kind]]?.[0]);
