import { campaignCompletion } from './campaignCompletion';
import { AREA_BY_ID, LANDMARK_BY_ID, landmarkLevel } from './townLandmarks';
import { settlementId, settlementOf } from './settlements';

// Completion receipts are saved with the completion transaction. Presentation never
// owns construction, rewards or progression; interrupted scenes can be resumed.
// Ordinary buildings, in the valley and on the Moon, finish with the construction
// reveal alone: only milestones such as the railway get a cinematic.
export const TOWN_PRESENTATIONS = Object.freeze({
  'three-star-celebration': {
    id: 'three-star-celebration',
    qualifies: (records) => campaignCompletion(records).complete,
    duration: 18,
    title: 'Prospect Hollow · 100% complete',
    chapters: [
      { at: 0, text: 'Every discovery. Every star.' },
      { at: 4, text: 'Tonight, the town square shines for you.' },
      { at: 11, text: 'Three stars on every level!' },
      { at: 16, text: 'A perfect collection. A town full of thanks.' },
    ],
  },
  'railway-opening': {
    id: 'railway-opening',
    building: 'railDepot',
    duration: 16,
    title: 'The railway comes to Prospect Hollow',
    chapters: [
      { at: 0, text: 'A station ready for its first passengers.' },
      { at: 2, text: 'Sleepers, steel, and a new road through the valley.' },
      { at: 6, text: 'Stone by stone, a passage through the mountain.' },
      { at: 10, text: 'The first train is on its way.' },
      { at: 14, text: 'Welcome to Prospect Hollow!' },
    ],
  },
  // The story after The Quiet Signal has three milestones on the Moon, each once: the ship
  // leaves, it comes home, and what it brought back grows. `level` is the building level
  // that completes the milestone (the first by default); `replay` keeps it in the Story tab.
  'wayfarer-departure': {
    id: 'wayfarer-departure',
    building: 'departureBerth',
    level: 3,
    duration: 18,
    title: 'The Wayfarer sets sail',
    fanfare: true,
    replay: true,
    chapters: [
      { at: 0, text: 'The whole harbour has come to see it off.' },
      { at: 3.4, text: 'The lines fall away, and the sails open without a sound.' },
      { at: 8, text: 'Once around the Sound, for luck.' },
      { at: 14, text: 'The cradle lamp stays lit, so it can find the door.' },
    ],
  },
  'wayfarer-homecoming': {
    id: 'wayfarer-homecoming',
    building: 'receivingDock',
    level: 1,
    duration: 22,
    title: 'The Wayfarer comes home',
    fanfare: true,
    replay: true,
    chapters: [
      { at: 0, text: 'A light crosses the face of the Earth.' },
      { at: 5, text: 'The Wayfarer is back, and it is not alone.' },
      {
        at: 10.5,
        text: 'It has towed a garden home: a ring of glass rooms, every one of them dark.',
      },
      { at: 17, text: 'Behind the frost, something is still warm.' },
    ],
  },
  'first-spring': {
    id: 'first-spring',
    building: 'firstGrove',
    level: 3,
    duration: 20,
    title: 'The Returning Spring',
    fanfare: true,
    replay: true,
    chapters: [
      { at: 0, text: 'A seed older than the valley, in ground that was never green.' },
      { at: 4.5, text: 'The tree opens.' },
      { at: 8, text: 'And all of Glasswater Vale wakes up with it.' },
      { at: 15.5, text: 'Somebody is gardening again.' },
    ],
  },
});
// Whether a town's buildings have completed a building milestone.
const milestoneReached = ({ building, level = 1 }, buildings) =>
  (buildings[building] ?? 0) >= level;
// Shared milestone receipts also recognize qualifying saves from before a feature
// existed. Pending/seen receipts prevent repeats, including after reload or replay.
export function queueCampaignPresentations(town, records, definitions = TOWN_PRESENTATIONS) {
  const presentations = { ...town.presentations };
  for (const definition of Object.values(definitions)) {
    if (!definition?.id || typeof definition.qualifies !== 'function') continue;
    if (!definition.qualifies(records)) delete presentations[definition.id];
    else if (!presentations[definition.id]) presentations[definition.id] = 'pending';
  }
  return { ...town, presentations };
}
export function queueBuildingPresentations(previous, next, definitions = TOWN_PRESENTATIONS) {
  const presentations = { ...next.presentations };
  for (const definition of Object.values(definitions)) {
    if (!definition?.id || !definition.building) continue;
    if (
      !milestoneReached(definition, previous.buildings) &&
      milestoneReached(definition, next.buildings)
    )
      presentations[definition.id] = 'pending';
  }
  return { ...next, presentations };
}
export function normalizePresentations(saved, town, definitions = TOWN_PRESENTATIONS) {
  return Object.fromEntries(
    Object.values(definitions)
      .filter(
        (d) =>
          d?.id &&
          (d.building ? milestoneReached(d, town.buildings) : typeof d.qualifies === 'function') &&
          ['pending', 'seen'].includes(saved?.[d.id]),
      )
      .map((d) => [d.id, saved[d.id]]),
  );
}
export function pendingPresentation(town) {
  return Object.values(TOWN_PRESENTATIONS).find((d) => town.presentations?.[d.id] === 'pending');
}
/** The scenes a town has seen and can watch again, in the order they happened. */
export const replayablePresentations = (town) =>
  Object.values(TOWN_PRESENTATIONS).filter(
    ({ id, replay }) => replay && town.presentations?.[id] === 'seen',
  );
export function acknowledgePresentation(town, id) {
  if (!TOWN_PRESENTATIONS[id] || town.presentations?.[id] !== 'pending') return null;
  return { ...town, presentations: { ...town.presentations, [id]: 'seen' } };
}

// A monument's unveiling, started by the player once its scaffolding is ready (or
// replayed from its card). The first level, the town wonder and every timeless
// monument get the grand version; the levels between get a short reveal. Captions
// name the site and design through `params`, translated when they are shown.
export function monumentPresentation(id, choice, level) {
  const area = AREA_BY_ID[id],
    design = LANDMARK_BY_ID[choice];
  if (!area || !design || !area.choices.includes(choice)) return null;
  const milestone = landmarkLevel(area.timeless ? 1 : level);
  const params = { monument: design.label, site: area.label, level: milestone.label };
  const grand = area.timeless || milestone.unveiling === 'grand';
  return {
    id: 'monument-unveiling',
    area: id,
    settlement: settlementId(area),
    choice,
    level: area.timeless ? 1 : level,
    grand,
    duration: grand ? 16 : 7,
    title: grand ? settlementOf(area).labels.monument : 'Monument upgraded',
    chapters: grand
      ? [
          { at: 0, text: 'The whole town gathers at {site}.', params },
          { at: 3, text: 'The last of the scaffolding comes down…' },
          { at: 7.5, text: design.detail },
          {
            at: 12,
            text:
              !area.timeless && level >= 5
                ? 'The {monument} is now a town wonder!'
                : 'The {monument} stands complete!',
            params,
          },
        ]
      : [
          { at: 0, text: '{site}: {level}', params },
          { at: 3, text: 'The {monument} grows grander.', params },
        ],
  };
}
