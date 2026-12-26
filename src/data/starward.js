import { MOON_LOTS, moonLotDistrict } from './moonSettlement';

// The story after The Quiet Signal, read from what the town has built: nothing is saved for
// it. The Starward Passage follows the stone's map with a ship, and The Returning Spring
// grows what the ship brings home. Who planted the first seeds stays open.
const level = (town, id) => town?.buildings?.[id] ?? 0;
/** Whether The Wayfarer has left its cradle: it is then a light in orbit. */
export const wayfarerSailed = (town) => level(town, 'departureBerth') >= 3;
/** Whether the First Grove is grown: a green point then joins the stone's star map. */
export const springReturned = (town) => level(town, 'firstGrove') >= 3;

/**
 * Where The Wayfarer is: `cradle` until it sails, `away` as a light in orbit, `home` at its
 * mooring over Glasswater Vale once it brings the nursery back, and `onward` again when the
 * First Grove's seeds leave with it.
 */
export const wayfarerPlace = (town) => {
  if (!wayfarerSailed(town)) return 'cradle';
  if (springReturned(town)) return 'onward';
  return level(town, 'receivingDock') >= 1 ? 'home' : 'away';
};
// How far each new district has come alive, 0 to 1. Building brings the first lights and
// buds; the milestone itself (the ship's departure, the First Grove) brings all the rest.
const FIRST_LIGHT = 0.4;
const progress = (town, district) => {
  const lots = Object.keys(MOON_LOTS).filter((id) => moonLotDistrict(id)?.id === district);
  return lots.reduce((sum, id) => sum + level(town, id), 0) / (3 * lots.length);
};
export const districtLife = Object.freeze({
  departureSound: (town) =>
    wayfarerSailed(town) ? 1 : FIRST_LIGHT * progress(town, 'departureSound'),
  glasswaterVale: (town) =>
    springReturned(town) ? 1 : FIRST_LIGHT * progress(town, 'glasswaterVale'),
});

const WRITERS = Object.freeze({
  osier: 'Osier · keeper of the orchard vaults',
  maren: 'Maren Voss · instrument maker',
  // Born in the first dome, and one of the first pupils of the Crater School.
  juniper: 'Juniper Ames · navigator, born on the Moon',
  all: 'Juniper, Maren and Osier',
});
// In the order the story unfolds. Each appears once its moment is reached and stays. Players
// build in any order the unlocks allow, so a letter's moment must imply every earlier letter's:
// a later one never arrives first, and none slips in between two already read.
const STARWARD_LETTERS = Object.freeze([
  {
    id: 'passage-last-star',
    from: WRITERS.juniper,
    when: (town) => level(town, 'chartHouse') >= 1,
    text: 'I have been naming the stars in the dust since I was six. Tonight I ran out. The last mark on the path is not a star at all. It is an empty patch of sky, and once a year something crosses it.',
  },
  {
    id: 'passage-not-a-word',
    from: WRITERS.maren,
    // The gardens stand before the sail loft can: a chart house left at level 1 still hears it.
    when: (town) =>
      level(town, 'chartHouse') >= 2 ||
      (level(town, 'chartHouse') >= 1 && level(town, 'provisionGardens') >= 1),
    text: 'I pointed everything I own at Juniper’s dark patch. No pulse, no pattern, not a word. Whatever is out there is not calling us. It is drifting, and it is cold. I would like very much to be wrong about how long it has been alone.',
  },
  {
    id: 'passage-nobody-aboard',
    from: WRITERS.osier,
    when: (town) => level(town, 'sailLoft') >= 1,
    text: 'The Wayfarer will carry no crew. It is too far for any of us to go and come home again. So the whole harbour is sending something small instead: a jar of jam, a pressed flower, a list of our names. I am sending an acorn. It seemed polite.',
  },
  {
    id: 'passage-finished-hull',
    from: WRITERS.juniper,
    when: (town) => level(town, 'departureBerth') >= 2,
    text: 'The hull is closed. I walked the whole length of it with my hand on the copper, and it was warm from the sun. Maren has tuned the keel to the stone’s first note, so that it will know us when it comes back.',
  },
  {
    id: 'passage-cast-off',
    from: WRITERS.all,
    when: wayfarerSailed,
    text: 'It left this evening. The sails opened one after another, without any sound at all, and nobody cheered until it was only a point of light. We have agreed to keep the cradle lamp lit. It is a long way, and somebody should be able to find the door.',
  },
  {
    id: 'spring-homecoming',
    from: WRITERS.juniper,
    when: (town) => level(town, 'receivingDock') >= 1,
    text: 'The Wayfarer is home, and it is towing a garden. A ring of glass rooms, every one of them dark, with beds and little gates and a place to hang a coat. The hooks are at the height of a Willowkin’s shoulder. None of us has said anything about that yet.',
  },
  {
    id: 'spring-still-warm',
    from: WRITERS.osier,
    when: (town) => level(town, 'receivingDock') >= 1 && level(town, 'mistTerraces') >= 1,
    text: 'Most of what was in the rooms is dust. In the last one, behind the frost, there was a drawer, and in the drawer there was a seed. I held it for an hour. It is older than the valley, and it is warm.',
  },
  {
    id: 'spring-whose-garden',
    from: WRITERS.maren,
    when: (town) => level(town, 'seedArchive') >= 1,
    text: 'The gate latches in the nursery are cut in the pattern of the stone. So are the seams under the valley mine. Somebody planted along this path, a very long time ago, and then the planting stopped. I do not know who they were. I think they were gardeners.',
  },
  {
    id: 'spring-hair-ribbon',
    from: WRITERS.osier,
    when: (town) => level(town, 'graftingHall') >= 1,
    text: 'A cutting from my grandmother’s willow has taken on a stem from the nursery. They knew one another at once. My kin have always said we came up out of the valley’s ground. I have begun to wonder who put us there, and whether they hoped we would write.',
  },
  {
    id: 'spring-first-leaf',
    from: WRITERS.juniper,
    when: (town) => level(town, 'firstGrove') >= 1,
    text: 'One leaf, this morning. The school has drawn it from every side. It is not quite any leaf in the archive, and it turns to follow the valley across the sky.',
  },
  {
    id: 'spring-further-on',
    from: WRITERS.all,
    when: springReturned,
    text: 'The tree has opened, and it has seeds of its own. We have packed them with some of ours: apple, willow and wheat, and a drawing of how to water them. The Wayfarer takes them further along the path tomorrow. There is a green light at the end of the stone’s map tonight. It was not there before. We think it means that somebody is gardening again.',
  },
]);
/** The harbour's and the Vale's letters a town has received, oldest first. */
export const starwardLetters = (town) =>
  STARWARD_LETTERS.filter(({ when }) => when(town)).map(({ id, from, text }) => ({
    id,
    from,
    text,
  }));
