import { continueSupplyTiers, defineEra } from './eraDefinitions';
// Every era after Tomorrow shares these city services and lifecycles; each one
// supplies its own architecture, prices, content and appearance. Their airport,
// station, port and traffic keep Tomorrow's sky saucer, solar express, hover ferry
// and hover pods, and their Willowkin neighbors walk the streets (`garden-town`).
const FUTURE_CITY_EVOLUTION = {
  style: 'city',
  transportStyle: 'rounded',
  wildlife: 'garden-town',
  cityAssets: 'contemporary',
  detailAsset: 'digital-detail',
  airportStyle: 'connected',
  tallCity: true,
  digitalCity: true,
  overheadPower: false,
  incident: 'storm-cleanup',
};
// River & Rail and Industrial quote their new plots at the era's modernization prices.
const RIVER_RAIL_PRICES = [800, 1200, 1400];
const INDUSTRIAL_PRICES = [1400, 1850, 2300];
// Content gates are independent of functional building levels and the alpha level count.
// Reserved eras never create buttons or empty lots.
export const ERAS = continueSupplyTiers(
  [
    {
      id: 'frontier',
      label: 'Frontier Settlement',
      yearLabel: 'c. 1865–1880',
      enabled: true,
      evolution: {
        style: 'frontier',
        wildlife: 'meadow',
        waterworks: [0, 0, 0],
        farmCapacity: [0, 0, 0],
      },
    },
    {
      id: 'river-rail',
      evolution: {
        waterworks: [15, 30, 45],
        farmCapacity: [5, 10, 15],
        style: 'river-rail',
        wildlife: 'riverside',
        prices: RIVER_RAIL_PRICES,
        newBuildingPrices: RIVER_RAIL_PRICES,
        // Earlier plots still being built also take River & Rail's level prices.
        repricesEarlierPlots: true,
        // Incidents wait for the railway station or the steamboat landing.
        incidentGate: ['railDepot', 'riverPort'],
      },
      label: 'River & Rail Boom',
      yearLabel: '1884',
      enabled: true,
      story:
        'The river trade is growing, rails are approaching, and Prospect Hollow is becoming a proper town.',
    },
    {
      id: 'industrial',
      evolution: {
        waterworks: [50, 55, 60],
        farmCapacity: [20, 25, 30],
        style: 'industrial',
        wildlife: 'rooftops',
        prices: INDUSTRIAL_PRICES,
        newBuildingPrices: INDUSTRIAL_PRICES,
        // Incidents wait for the power house or the light mill.
        incidentGate: ['powerHouse', 'mill'],
      },
      label: 'Industrial / Electric Town',
      yearLabel: '1908',
      enabled: true,
      story:
        'Brick workshops, a growing neighborhood, and the promise of electric light. Build the power house to illuminate Prospect Hollow.',
      horizon: 'A new light is coming to Prospect Hollow.',
      finale: 'The river still flows. The rails still carry us. Now we build a brighter town.',
    },
    {
      id: 'post-war',
      evolution: {
        waterworks: [63, 66, 69],
        farmCapacity: [33, 36, 39],
        style: 'city',
        wildlife: 'millpond',
        prices: [2400, 2900, 3400],
        cityAssets: 'post-war',
        roadBridge: false,
        wardrobe: 'tailored',
        newBuildingPrices: [4500, 6000, 7500],
        busService: false,
      },
      label: 'Post-war Rebuilding',
      yearLabel: '1920',
      enabled: true,
      story:
        'After the Great War, new courtyards, a civic hall and dependable utilities bring neighbors together around familiar landmarks.',
      horizon: 'A new generation is coming home to Prospect Hollow.',
      finale: 'The city grows. Its familiar places stay with us.',
    },
    {
      id: 'motor-age',
      evolution: {
        waterworks: [77, 85, 93],
        farmCapacity: [47, 55, 63],
        style: 'motor-age',
        wildlife: 'neighborhood',
        prices: [3500, 4400, 5300],
        newBuildingPrices: [6480, 9000, 11880],
      },
      label: 'Motor Age',
      yearLabel: '1932',
      enabled: true,
      story:
        'A little bus rolls into Prospect Hollow. Sunny gardens, roadside treats and new neighbors fill the familiar streets.',
      horizon: 'The open road brings new friends to Prospect Hollow.',
      finale: 'A sunny garden. A welcoming stop. Another lovely day in town.',
    },
    {
      id: 'aviation',
      evolution: {
        waterworks: [99, 105, 111],
        farmCapacity: [69, 75, 81],
        style: 'city',
        wildlife: 'songbirds',
        prices: [4800, 5600, 6400],
        cityAssets: 'aviation',
        wardrobe: 'aviation',
        overheadPower: false,
        newBuildingPrices: [12000, 15000, 18000],
        detailAsset: 'aviation-detail',
        airportStyle: 'regional',
        fountain: 'mid-century',
        roadStyle: 'boulevard',
        cityDescription: 'Streamlined façades and radio aerials welcome the aviation age.',
      },
      label: 'Aviation & Radio',
      yearLabel: '1958',
      enabled: true,
      story:
        'An airport on the western plain opens the skies. Radio connects Prospect Hollow to the wider world.',
      horizon: 'A new horizon beyond the railway.',
      finale: 'The runway is ready. The whole world feels closer.',
    },
    {
      id: 'broadcast',
      evolution: {
        waterworks: [117, 123, 129],
        farmCapacity: [87, 93, 99],
        style: 'city',
        wildlife: 'backyards',
        prices: [6200, 7000, 7800],
        cityAssets: 'broadcast',
        wardrobe: 'broadcast',
        overheadPower: false,
        newBuildingPrices: [12000, 15000, 18000],
        detailAsset: 'broadcast-detail',
        airportStyle: 'metropolitan',
        fountain: 'postmodern',
        roadStyle: 'city-asphalt',
        tallCity: true,
        cityBoat: false,
        cityDescription:
          'Bright signs, television aerials and taller façades bring the city to life.',
      },
      label: 'Music & Television',
      yearLabel: '1986',
      enabled: true,
      story:
        'A concert hall, television studios and a rising skyline bring music and bright screens to the city.',
      horizon: 'The city finds its own rhythm.',
      finale: 'Live music, bright screens and a skyline full of life.',
    },
    {
      id: 'contemporary',
      evolution: {
        waterworks: [137, 145, 153],
        farmCapacity: [107, 115, 123],
        style: 'city',
        wildlife: 'wetland',
        prices: [7600, 9000, 10400],
        cityAssets: 'contemporary',
        wardrobe: 'contemporary',
        newBuildingPrices: [12000, 15000, 18000],
        detailAsset: 'digital-detail',
        airportStyle: 'connected',
        fountain: 'splash-plaza',
        roadStyle: 'civic',
        tallCity: true,
        digitalCity: true,
        overheadPower: false,
        incident: 'storm-cleanup',
        cityDescription:
          'Glass façades, connected services and computer displays welcome the internet age.',
      },
      label: 'Connected City',
      yearLabel: '2005',
      enabled: true,
      story:
        'Computers, internet cafés and a technology campus connect a modern skyline to the world. The old town remains at its heart.',
      horizon: 'Prospect Hollow is going online.',
      finale: 'From the first well to the river promenade. This is our Prospect Hollow.',
    },
    {
      id: 'tomorrow',
      evolution: {
        waterworks: [161, 169, 177],
        farmCapacity: [126, 129, 132],
        style: 'city',
        wildlife: 'parkland',
        // Rounded forms are procedural; the Connected City family still supplies
        // shared vehicles, bridge approaches, garden finishes and fallbacks.
        architecture: 'rounded',
        transportStyle: 'rounded',
        prices: [9000, 10600, 12200],
        cityAssets: 'contemporary',
        wardrobe: 'tomorrow',
        newBuildingPrices: [15000, 18750, 22500],
        detailAsset: 'digital-detail',
        airportStyle: 'connected',
        fountain: 'orbital-rings',
        roadStyle: 'glow-lane',
        tallCity: true,
        digitalCity: true,
        overheadPower: false,
        incident: 'storm-cleanup',
        upgradeTitle: 'Tomorrow level {level}: {name}',
        upgradeDescriptions: [
          'Add a glazed capsule wing and a curved garden canopy.',
          'Complete the dome with its ring terrace and soft evening lights.',
        ],
        cityDescription:
          'Rounded domes, glass capsules and garden rings reshape the familiar street.',
      },
      label: 'Tomorrow City',
      yearLabel: '2065',
      enabled: true,
      story:
        'Solar domes, quiet maglev pods and garden rings grow around the old streets. Prospect Hollow imagines its next century.',
      horizon: 'Tomorrow is taking shape in Prospect Hollow.',
      finale: 'Round roofs, green rings and the same warm neighbors. Tomorrow feels like home.',
    },

    {
      id: 'canopy',
      evolution: {
        waterworks: [179, 181, 183],
        farmCapacity: [134, 136, 138],
        ...FUTURE_CITY_EVOLUTION,
        architecture: 'cozy',
        cozyStyle: 'canopy',
        // The first Willowkin saplings stay in the gardens.
        wildlife: 'garden',
        prices: [10400, 12200, 14000],
        wardrobe: 'canopy',
        newBuildingPrices: [17250, 21000, 24750],
        fountain: 'canopy-bloom',
        roadStyle: 'garden-lane',
        upgradeTitle: 'Canopy level {level}: {name}',
        upgradeDescriptions: [
          'Grow a sheltered garden wing with curved timber supports and planted balconies.',
          'Complete the leaf roofs, flowering terraces and shared neighborhood porch.',
        ],
        cityDescription:
          'Leaf roofs, garden verandas and warm timber bring the biodome gardens into everyday life.',
      },
      label: 'Canopy Age',
      yearLabel: '2100',
      enabled: true,
      story:
        'The gardens once sheltered under glass now grow through every neighborhood. Tea, blossoms and orchard homes make tomorrow feel peaceful.',
      horizon: 'A garden is growing around every familiar doorway.',
      finale: 'Leaf roofs, flowering courtyards and time together. Our future is taking root.',
    },
    {
      id: 'riverlight',
      evolution: {
        waterworks: [185, 187, 189],
        farmCapacity: [144, 150, 156],
        ...FUTURE_CITY_EVOLUTION,
        architecture: 'cozy',
        cozyStyle: 'riverlight',
        prices: [12000, 14000, 16000],
        wardrobe: 'riverlight',
        newBuildingPrices: [20250, 24000, 27750],
        fountain: 'riverlight-crystal',
        roadStyle: 'lantern-lane',
        upgradeTitle: 'Riverlight level {level}: {name}',
        upgradeDescriptions: [
          'Add a scalloped glass sunroom and a sheltered gathering terrace.',
          'Complete the pearl roofs, lavender glass and soft lantern courtyards.',
        ],
        cityDescription:
          'Pearl roofs, lavender glass and amber lanterns bring the mine crystals into welcoming homes.',
      },
      label: 'Riverlight Age',
      yearLabel: '2140',
      enabled: true,
      story:
        'Our craftspeople turn familiar crystals into glass that gathers daylight. Warm springs, quiet workshops and a luminous pavilion welcome every neighbor.',
      horizon: 'The valley is finding its gentle evening glow.',
      finale: 'The crystals beneath our home now light the places we share.',
    },
    {
      id: 'skysail',
      evolution: {
        ...FUTURE_CITY_EVOLUTION,
        wildlife: 'sail-town',
        architecture: 'sail',
        waterworks: [195, 201, 207],
        farmCapacity: [162, 168, 174],
        prices: [13600, 15800, 18000],
        wardrobe: 'skysail',
        newBuildingPrices: [23250, 27000, 30750],
        fountain: 'wind-spiral',
        roadStyle: 'sail-boardwalk',
        upgradeTitle: 'Skysail level {level}: {name}',
        upgradeDescriptions: [
          'Raise a sailcloth canopy on slender masts above a breezy timber deck.',
          'Complete the billowing sails, pennant lines and a little garden island floating overhead.',
        ],
        cityDescription:
          'Sailcloth roofs, slender masts and floating garden islands lift the town into the breeze.',
      },
      label: 'Skysail Age',
      yearLabel: '2185',
      enabled: true,
      story:
        'Riverlight glass grew so light that the valley wind could carry it. Sails bloom over every rooftop, and our Willowkin neighbors tend little orchards drifting gently above the fields.',
      horizon: 'The wind is calling over Prospect Hollow.',
      finale: 'Sails up, gardens high, and everyone still waves from the porch.',
    },
    {
      id: 'stargazer',
      evolution: {
        ...FUTURE_CITY_EVOLUTION,
        wildlife: 'star-town',
        architecture: 'observatory',
        waterworks: [213, 219, 225],
        farmCapacity: [180, 186, 192],
        prices: [15200, 17600, 20000],
        wardrobe: 'stargazer',
        newBuildingPrices: [26250, 30000, 33750],
        fountain: 'orrery',
        roadStyle: 'star-path',
        upgradeTitle: 'Stargazer level {level}: {name}',
        upgradeDescriptions: [
          'Add a night-blue ceramic wing with a copper-trimmed viewing dome.',
          'Complete the opening dome, its little telescope and a ring of starlight.',
        ],
        cityDescription:
          'Night-blue tiles, copper domes and starry windows turn every street toward the sky.',
      },
      label: 'Stargazer Age',
      yearLabel: '2230',
      enabled: true,
      story:
        'From our domes and rooftops we watch the night together, and the Willowkin elders know every star by name. One clear evening the great telescope finds crystal glints on the Moon: our crystals have cousins up there.',
      horizon: 'The night sky is getting closer to Prospect Hollow.',
      finale: 'Every window looks up. Every neighbor has a favorite star.',
    },
    {
      id: 'moonward',
      evolution: {
        ...FUTURE_CITY_EVOLUTION,
        wildlife: 'moon-town',
        architecture: 'homestead',
        waterworks: [233, 241, 249],
        farmCapacity: [198, 204, 210],
        prices: [16800, 19400, 22000],
        wardrobe: 'moonward',
        newBuildingPrices: [29250, 33000, 36750],
        fountain: 'first-well',
        roadStyle: 'homestead-brick',
        moonSettlement: true,
        upgradeTitle: 'Moonward level {level}: {name}',
        upgradeDescriptions: [
          'Add a lunar-ceramic porch wing with gold trim and solar shingles.',
          'Complete the homestead gables, the round airlock door and a little landing light.',
        ],
        cityDescription:
          'Frontier gables return in moon-white ceramic and gold, ready to wave our neighbors up to the Moon.',
      },
      label: 'Moonward Age',
      yearLabel: '2270',
      enabled: true,
      story:
        'In 1865 a handful of prospectors found crystals in this valley. Now a silver ribbon rises beside the old mine, carrying our supplies and Willowkin seedlings to new homesteads on the Moon.',
      horizon: 'A new frontier is waiting above Prospect Hollow.',
      finale: 'Look up tonight: every little light on the Moon is a neighbor from home.',
    },
    {
      id: 'twin-hollows',
      evolution: {
        ...FUTURE_CITY_EVOLUTION,
        wildlife: 'twin-town',
        architecture: 'twin',
        waterworks: [265, 281, 297],
        farmCapacity: [226, 242, 258],
        prices: [18400, 21000, 23600],
        wardrobe: 'twin',
        newBuildingPrices: [31500, 35250, 39000],
        fountain: 'twin-globes',
        roadStyle: 'twin-lane',
        moonSettlement: true,
        // The Moon is the new frontier: on Earth only a few homecoming landmarks
        // are modernized; every other building keeps its Moonward finish.
        modernizes: ['square', 'well', 'farm', 'railDepot', 'spaceElevator', 'moonpost'],
        upgradeTitle: 'Homecoming level {level}: {name}',
        upgradeDescriptions: [
          'Add a welcome porch with twin lanterns, one for the valley and one for the Moon.',
          'Complete the homecoming arch with its Earth and Moon globes and a family bench.',
        ],
        cityDescription:
          'Twin lanterns and homecoming arches welcome families travelling between the valley and the Moon.',
      },
      label: 'Twin Hollows',
      yearLabel: '2300',
      enabled: true,
      story:
        'The ribbon carries us all the way now. On the Moon, New Hollow is our new frontier: settler domes, crater ice and a Willowkin garden under glass. Down in the valley, every family keeps a lantern lit for the ones who went up.',
      horizon: 'Two towns are about to share one sky.',
      finale: 'Two towns, one sky. Wherever we go, Prospect Hollow is home.',
    },
    {
      id: 'hollow-rising',
      evolution: {
        ...FUTURE_CITY_EVOLUTION,
        wildlife: 'tram-town',
        // The valley keeps its Twin Hollows buildings: only New Hollow changes. Its small
        // touches (clothes, fountain, road inlay) wear the Moon tram's livery.
        architecture: 'twin',
        wardrobe: 'tramline',
        fountain: 'ring-roads',
        roadStyle: 'ring-lane',
        moonSettlement: true,
        prices: [20000, 22600, 25200],
        newBuildingPrices: [33750, 37500, 41250],
        // In the valley only the town square changes, for its ring-roads fountain.
        modernizes: [
          'square',
          'ribbonLanding',
          'craterIceWell',
          'earthlightGreenhouse',
          'newHollowCommons',
          'roverBarn',
        ],
        // New Hollow draws more of its own water and food as its ice well and greenhouse
        // modernize; an era without these fields adds none.
        moonWaterworks: [16, 32, 48],
        moonFarm: [16, 32, 48],
        upgradeTitle: 'Rising level {level}: {name}',
        upgradeDescriptions: [
          'Add moon-white paving and tram-blue lanterns, one for each of New Hollow’s rings.',
          'Finish it with gold ring-road inlays and a little tram on the crest.',
        ],
        cityDescription:
          'New Hollow grows up: a tram on the outer ring, orchards under glass and a school bell.',
      },
      label: 'New Hollow Rising',
      yearLabel: '2335',
      enabled: true,
      story:
        'New Hollow has outgrown its first ring. The crater floor is cleared to the rim, a little tram circles the new streets, and the first children born under Earthlight are walking to school.',
      horizon: 'New Hollow is ready to grow up.',
      finale: 'A school bell, an orchard and a tram that is never late. New Hollow is a town now.',
    },
    {
      id: 'quiet-signal',
      evolution: {
        ...FUTURE_CITY_EVOLUTION,
        wildlife: 'signal-town',
        // The valley keeps its Twin Hollows buildings, as in New Hollow Rising. Its small
        // touches (clothes, fountain, road inlay) turn quiet: night navy, moon-white and one
        // thin line of light.
        architecture: 'twin',
        wardrobe: 'listening',
        fountain: 'still-pool',
        roadStyle: 'signal-lane',
        moonSettlement: true,
        prices: [21600, 24200, 26800],
        newBuildingPrices: [36000, 39750, 43500],
        // In the valley only the town square changes, for its still pool. On the Moon the
        // Starwatch Dish turns to the stone.
        modernizes: ['square', 'starwatchDish'],
        upgradeTitle: 'Signal level {level}: {name}',
        upgradeDescriptions: [
          'Lay night-blue paving round a still, dark pool that mirrors the sky.',
          'Set one thin line of light across the pool, pointing at the Moon.',
        ],
        cityDescription:
          'Beyond the crater rim a quiet neighbourhood gathers round a black stone and listens.',
      },
      label: 'The Quiet Signal',
      yearLabel: '2370',
      enabled: true,
      story:
        'A black stone stands beyond the far rim of the crater, where there was only dust. It is taller than the school and perfectly smooth. When sunlight touches it, the crystal instruments in the greenhouse pulse together. New Hollow has cut a road through the rim to listen.',
      horizon: 'Something beyond the rim is waiting to be heard.',
      finale:
        'We sent our answer, and a thin ribbon of light crossed the dust with a map of stars in it. We do not know who made the stone. We know they listened.',
    },
    {
      id: 'starward-passage',
      evolution: {
        ...FUTURE_CITY_EVOLUTION,
        wildlife: 'passage-town',
        // The valley keeps its Twin Hollows buildings. Its small touches dress for a
        // departure: warm brass, sailcloth and a compass set into the road.
        architecture: 'twin',
        wardrobe: 'wayfarer',
        fountain: 'compass-orrery',
        roadStyle: 'compass-lane',
        moonSettlement: true,
        prices: [23200, 25800, 28400],
        newBuildingPrices: [38250, 42000, 45750],
        // In the valley only the town square changes, for its star compass.
        modernizes: ['square'],
        upgradeTitle: 'Passage level {level}: {name}',
        upgradeDescriptions: [
          'Set a brass star compass turning over the basin, its needle on the Moon.',
          'Send a little brass ship round the compass, and light its harbour lamps.',
        ],
        cityDescription:
          'East of the crater a harbour of copper ribs and gold sails builds a ship for the stars.',
      },
      label: 'The Starward Passage',
      yearLabel: '2405',
      enabled: true,
      story:
        'Every star in the stone’s map has a name now, except the last. The path ends in a patch of sky where nothing shines, and once a year something small and dark passes in front of it. New Hollow has cleared the highlands east of the crater. It is going to build a ship and look.',
      horizon: 'The stars in the dust are a road, and somebody has to be first to follow it.',
      finale:
        'The Wayfarer left without a sound, gold sails open. We kept the cradle lit. Whatever is out there, it will find a light on when it comes home.',
    },
    {
      id: 'returning-spring',
      evolution: {
        ...FUTURE_CITY_EVOLUTION,
        wildlife: 'spring-town',
        // The valley keeps its Twin Hollows buildings and turns green round them: leaf
        // inlays in the road, sage coats and a young tree over the town square's water.
        architecture: 'twin',
        wardrobe: 'gardener',
        fountain: 'branching-spring',
        roadStyle: 'leaf-lane',
        moonSettlement: true,
        prices: [24800, 27400, 30000],
        newBuildingPrices: [40500, 44250, 48000],
        modernizes: ['square'],
        upgradeTitle: 'Spring level {level}: {name}',
        upgradeDescriptions: [
          'Lead the water through silver branches and plant saplings at its corners.',
          'Plant a seedling of the First Grove beside the water. It leans toward the Moon.',
        ],
        cityDescription:
          'In a green vale beyond the rim, seeds older than the valley are growing under glass.',
      },
      label: 'The Returning Spring',
      yearLabel: '2440',
      enabled: true,
      story:
        'The Wayfarer came home towing a ring of glass chambers, dark for longer than anyone can measure. In the last one, behind the frost, a seed was still warm. New Hollow has opened a sheltered vale beyond the rim and is bringing water to it.',
      horizon: 'The Wayfarer is on its way back, and it is not empty.',
      finale:
        'The first tree of the new grove has opened its leaves over the Moon. We sent its seeds, and a few of ours, further along the path. Somebody will find them.',
    },
  ].map(defineEra),
);
export const ERA_BY_ID = Object.fromEntries(ERAS.map((era) => [era.id, era]));
export const FRONTIER_ERA = ERAS[0].id;
export const eraEvolution = (era) =>
  (Object.hasOwn(ERA_BY_ID, era) ? ERA_BY_ID[era] : ERAS[0]).evolution;
export const FORGE_PRODUCTION_RUNS = [6, 5, 4, 3, 2];
export const forgeProductionRuns = (level) => FORGE_PRODUCTION_RUNS[level - 1] ?? 6;
export const createEraState = (plotIds) => ({
  era: FRONTIER_ERA,
  buildingEras: Object.fromEntries(plotIds.map((id) => [id, FRONTIER_ERA])),
  buildingEraLevels: Object.fromEntries(plotIds.map((id) => [id, 0])),
  firstLightsSeen: false,
  forge: { progress: 0, charge: 0 },
});
