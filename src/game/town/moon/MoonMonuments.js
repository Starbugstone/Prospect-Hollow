import { Box3, Vector3 } from 'three';
import { commissionFor } from '../../../data/commissions';
import {
  MOON_LOTS,
  MOON_SITE_PAD,
  moonDistrictsShown,
  moonLotsShown,
} from '../../../data/moonSettlement';
import {
  areasForSettlement,
  areaChoice,
  areaShownStage,
  areaUnlocked,
  monumentWork,
  siteYaw,
} from '../../../data/townLandmarks';
import { MOON_SETTLEMENT } from '../../../data/settlements';
import { buildLandmark } from '../TownLandmarks';
import { moonParcelPad } from '../buildings/moon';
import { buildMonumentWorks } from '../TownMonumentWorks';
import { MOON_MILESTONES } from './MoonMilestones';
import { TownPresentation } from '../TownPresentation';

export const MOON_MONUMENT_AREAS = areasForSettlement(MOON_SETTLEMENT);
export const moonMonumentSignature = (town) =>
  JSON.stringify([
    town.personalisation?.crest ?? null,
    // A new era's lots bring their labels.
    moonLotsShown(town),
    ...MOON_MONUMENT_AREAS.map((area) => [
      areaUnlocked(town, area),
      areaChoice(town, area),
      areaShownStage(town, area),
      monumentWork(town, area),
    ]),
  ]);
/**
 * Where each lot's and open monument site's label hangs: over its building, or lower
 * over a site. Every Moon lot the town sees, then each site the town has opened, then the
 * landmark of each district it has reached.
 */
export const moonLabelAnchors = (town) => [
  ...moonLotsShown(town).map((id) => {
    const [x, z] = MOON_LOTS[id];
    return { id, position: new Vector3(x, 3.4, z) };
  }),
  ...MOON_MONUMENT_AREAS.filter((area) => town && areaUnlocked(town, area)).map((area) => ({
    id: area.id,
    position: new Vector3(area.positions[0][0], 2, area.positions[0][1]),
  })),
  // A district's landmark has a label over its top, shown only once it is tapped.
  ...(town ? moonDistrictsShown(town) : [])
    .filter(({ stone }) => stone)
    .map(({ centre, stone }) => ({
      id: stone.id,
      position: new Vector3(centre[0], stone.size[1] + 1, centre[1]),
    })),
];

/**
 * What no map name may cover: each reached district's fixed landmark, as the eight corners
 * of its box in the world. The scene projects them; the layout steps names aside.
 */
export const moonLabelObstacles = (town) =>
  (town ? moonDistrictsShown(town) : [])
    .filter(({ stone }) => stone)
    .map(({ centre, stone }) => {
      const [width, height, depth] = stone.size,
        [cos, sin] = [Math.cos(stone.turn), Math.sin(stone.turn)];
      const corners = [];
      for (const x of [-width / 2, width / 2])
        for (const z of [-depth / 2, depth / 2])
          for (const y of [0, height])
            corners.push(
              new Vector3(centre[0] + x * cos + z * sin, y, centre[1] - x * sin + z * cos),
            );
      return { id: stone.id, corners };
    });

// The shared unveiling stages suited settlers from the Moon's one figure builder.
// Purchases, saved work, scaffolds, ribbon, shots and cleanup remain shared.
// Isolated works hook, ready to share the Moon construction marker layer.
export function buildMoonMonuments(d, parent, town) {
  const root = d.group(parent);
  root.name = 'New Hollow monument sites';
  const motions = [];
  for (const area of MOON_MONUMENT_AREAS) {
    if (!areaUnlocked(town, area)) continue;
    const [x, z] = area.positions[0];
    const site = d.group(root, x, 0, z);
    site.rotation.y = siteYaw(area);
    site.userData.monumentSite = area.id;
    const choice = areaChoice(town, area),
      work = monumentWork(town, area);
    // A commission is a place to enter: its pad is raised like a building lot's, to the
    // level its public path and walkers reach. Other monuments build from the ground.
    if (work || choice) moonParcelPad(d, site, MOON_SITE_PAD, { flush: !commissionFor(area.id) });
    if (work) buildMonumentWorks(d, site, choice, work, area, town.era);
    else if (choice) {
      const model = buildLandmark(d, site, choice, areaShownStage(town, area), area.timeless);
      motions.push(model.userData.sceneryUpdate);
    } else {
      site.name = `${area.id}: open site`;
      // The same pad as the building lots, so every parcel shares one shape.
      moonParcelPad(d, site, MOON_SITE_PAD);
      d.mesh(site, 'cylinder', [1.4, 0.35, 1.4], [0, 0.4, 0], '#e5e8e7');
      for (let n = 0; n < 4; n++) {
        const a = (n * Math.PI) / 2 + Math.PI / 4,
          x = Math.sin(a) * (MOON_SITE_PAD - 0.8),
          z = Math.cos(a) * (MOON_SITE_PAD - 0.8);
        d.rod(site, [x, 0.26, z], [x, 1.36, z], 0.07, '#657481');
        d.ball(site, x, 1.41, z, 0.18, '#eacb80', 'rock');
      }
    }
  }
  // Tap targets reach each site's roof; batching moves the meshes out of the sites.
  const bounds = new Box3();
  for (const site of root.children)
    if (site.userData.monumentSite) site.userData.height = bounds.setFromObject(site).max.y;
  d.batch(root);
  root.userData.update = (time) => motions.forEach((motion) => motion(time));
  return root;
}

// Monument work changes do not rebuild the settlement's unchanged buildings.
export function syncMoonMonuments(scene, town) {
  const signature = moonMonumentSignature(town);
  if (signature === scene.monumentSignature) return;
  scene.monumentSignature = signature;
  scene.d.clearGroup(scene.monuments);
  scene.monuments = buildMoonMonuments(scene.d, scene.scene, town);
  scene.lots = moonLabelAnchors(town);
  scene.labelObstacles = moonLabelObstacles(town);
  scene.requestFrame();
}

// The shared unveiling and the Moon's own milestones run on the Moon scene itself: its
// camera, clock, ground and suited settlers (MoonScene provides what TownPresentation
// reads). Null for a scene the Moon does not play.
export const moonPresentation = (scene, definition) =>
  definition.id === 'monument-unveiling' || MOON_MILESTONES[definition.id]
    ? new TownPresentation(scene, definition, MOON_MILESTONES)
    : null;
