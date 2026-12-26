import { eraEvolution } from '../../data/eras';
import { TOWN_ANIMALS, townFauna } from '../../data/townAnimals';
import { animalModel } from './TownAnimalModels';

/**
 * Townsfolk in a crescent before a site's entrance, `radius` from its middle, with the
 * town's Willowkin among them. A map draws its own people (`d.person`); `companion` names
 * the Willowkin that come and what they wear, the era's by default.
 */
export function gatherCrowd(d, site, count, radius, companion = null) {
  const era = d.town?.era;
  const kin = companion ?? {
    species: (d.fauna ?? townFauna(eraEvolution(era))).companions?.species,
  };
  const crowd = [];
  for (let n = 0; n < count; n++) {
    const row = n % 2,
      a = ((n - (count - 1) / 2) / count) * 2.1;
    const x = Math.sin(a) * (radius + row * 1.1),
      z = Math.cos(a) * (radius + row * 1.1);
    const willowkin = kin.species && TOWN_ANIMALS[kin.species] && n % 4 === 1;
    let actor;
    if (willowkin) {
      actor = animalModel(d, kin.species, 0, kin.outfit);
      site.add(actor.root);
    } else
      actor = d.person({
        parent: site,
        manual: true,
        era,
        color: n % 2 ? '#648d89' : '#b99464',
        skin: n % 3 ? '#d5b08b' : '#ad7d5b',
        hat: '#e5bc77',
        seed: 1301 + n * 17,
        route: [
          [x, z],
          [x + 0.1, z],
        ],
        linear: true,
      });
    actor.root.position.set(x, 0.05, z);
    actor.root.rotation.y = Math.atan2(-x, -z);
    crowd.push({ ...actor, willowkin, phase: n * 1.7 });
  }
  return crowd;
}
/** Arms go up and the crowd bounces: `joy` runs from 0 (standing) to 1 (cheering). */
export function cheerCrowd(crowd, time, joy) {
  for (const member of crowd) {
    const wave = Math.sin(time * 6 + member.phase);
    if (member.willowkin) {
      member.arms?.forEach((arm, n) => {
        arm.rotation.z = (n ? 1 : -1) * joy * (2.1 + wave * 0.3);
      });
      member.body.position.y = Math.max(0, wave) * 0.05 * joy;
      continue;
    }
    member.body.position.y = 0.54 + Math.max(0, wave) * 0.06 * joy;
    member.arms.forEach((arm, n) => {
      arm.upper.rotation.x = -joy * (2.5 + Math.sin(time * 6 + member.phase + n) * 0.35);
      arm.lower.rotation.x = -0.16 - joy * 0.2;
    });
  }
}
