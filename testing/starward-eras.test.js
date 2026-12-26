import { describe, expect, it } from 'vitest';
import { Group } from 'three';
import { ERAS, eraEvolution } from '../src/data/eras';
import { BUILDINGS, BUILDING_BY_ID, createTown } from '../src/data/town';
import {
  MOON_DISTRICTS,
  MOON_LOTS,
  MOON_SITE_PAD,
  moonApproaches,
  moonDistrictAt,
  moonDistrictsShown,
  moonLotDistrict,
  moonLotsShown,
  moonOnLevelGround,
  moonPadRadius,
  moonSegmentDistance,
} from '../src/data/moonSettlement';
import {
  districtLife,
  springReturned,
  starwardLetters,
  wayfarerPlace,
  wayfarerSailed,
} from '../src/data/starward';
import { AREA_BY_ID, LANDMARK_BY_ID } from '../src/data/townLandmarks';
import {
  TOWN_PRESENTATIONS,
  normalizePresentations,
  queueBuildingPresentations,
} from '../src/data/townPresentations';
import { TownPrimitives } from '../src/game/town/TownPrimitives';
import { PASSAGE_FORMS } from '../src/game/town/buildings/moonPassage';
import { SPRING_FORMS } from '../src/game/town/buildings/moonSpring';
import { renderMoonBuilding } from '../src/game/town/buildings/moon';
import { districtScatter } from '../src/game/town/moon/MoonFlora';
import { MOON_MILESTONES } from '../src/game/town/moon/MoonMilestones';
import { moonHeight } from '../src/game/town/moon/MoonScene';
import { createMoonSettlers } from '../src/game/town/moon/MoonSettlers';
import { STARWARD_LANDMARK_FORMS } from '../src/game/town/moon/MoonStarwardLandmarks';
import { STARWARD_DRAWINGS } from '../src/components/town/moonStarwardDrawings';

// The Starward Passage and The Returning Spring: two districts beyond the crater, and the
// story of the ship that leaves one and comes home to the other.
const ALL = Object.fromEntries(Object.keys(MOON_LOTS).map((id) => [id, 1]));
const townIn = (era, buildings = {}) => ({
  ...createTown(),
  era,
  buildings: { ...createTown().buildings, spaceElevator: 3, ...buildings },
});
const lotsOf = (id) => Object.keys(MOON_LOTS).filter((lot) => moonLotDistrict(lot)?.id === id);

describe.each([
  ['departureSound', 'starward-passage', 'quiet-signal', 'mariners-reach', PASSAGE_FORMS],
  ['glasswaterVale', 'returning-spring', 'starward-passage', 'garden-of-departures', SPRING_FORMS],
])('%s', (id, era, before, site, forms) => {
  const district = MOON_DISTRICTS[id];
  const buildings = BUILDINGS.filter((building) => building.introducedEra === era);
  const required = buildings.filter((building) => building.requiredForEraCompletion);

  it('opens with its era, right after the one before, and never sooner', () => {
    const at = ERAS.findIndex((entry) => entry.id === era);
    expect(ERAS[at].enabled).toBe(true);
    expect(ERAS[at - 1].id).toBe(before);
    expect(eraEvolution(era).prices.every((p, n) => p > eraEvolution(before).prices[n])).toBe(true);
    expect(moonDistrictsShown(townIn(before))).not.toContain(district);
    expect(moonDistrictsShown(townIn(era))).toContain(district);
    expect(moonLotsShown(townIn(before)).some((lot) => moonLotDistrict(lot) === district)).toBe(
      false,
    );
    expect(buildings.map((building) => building.id).sort()).toEqual(lotsOf(id).sort());
    expect(Object.keys(forms).sort()).toEqual(lotsOf(id).sort());
    expect(STARWARD_DRAWINGS).toEqual(expect.arrayContaining(lotsOf(id)));
  });

  it('feeds, waters and comforts everyone its required buildings bring', () => {
    const total = (stat) =>
      required.reduce((sum, { effects }) => sum + (effects[stat] ?? 0) * 3, 0);
    const demand = total('housing') + total('visitors');
    expect(demand).toBeGreaterThan(0);
    expect(total('water')).toBeGreaterThanOrEqual(demand);
    expect(total('food')).toBeGreaterThanOrEqual(demand);
    expect(total('comfort')).toBeGreaterThanOrEqual(demand * 0.6);
  });

  it('stands every lot and its monument site on level ground, clear of roads and neighbours', () => {
    const [cx, cz] = district.centre;
    const area = AREA_BY_ID[site];
    const parcels = [
      ...lotsOf(id).map((lot) => [lot, MOON_LOTS[lot], moonPadRadius(lot)]),
      [site, area.positions[0], area.radius],
    ];
    for (const [name, [x, z], radius] of parcels) {
      expect(moonDistrictAt(x, z), name).toBe(district);
      expect(moonOnLevelGround(x, z, radius), name).toBe(true);
      expect(moonHeight(x, z, [district]), name).toBe(0);
      const fromRing = Math.abs(Math.hypot(x - cx, z - cz) - district.ring);
      const centred = Math.hypot(x - cx, z - cz) < 1;
      if (!centred) expect(fromRing - radius, name).toBeGreaterThan(1.5);
      expect(moonSegmentDistance(x, z, ...district.road) - radius, name).toBeGreaterThan(1.5);
      for (const [other, [ox, oz], otherRadius] of parcels)
        if (other !== name)
          expect(Math.hypot(x - ox, z - oz), `${name} ${other}`).toBeGreaterThan(
            radius + otherRadius,
          );
    }
    for (const route of moonApproaches().filter(
      (entry) => moonLotDistrict(entry.id) === district,
    )) {
      expect(route.clear, route.id).toBe(true);
      const [x, z] = route.points.at(-1);
      expect(Math.hypot(x - cx, z - cz), route.id).toBeCloseTo(district.ring, 6);
    }
  });

  it('changes every building at every level within eight materials', () => {
    const d = new TownPrimitives();
    try {
      for (const kind of lotsOf(id)) {
        const shapes = [1, 2, 3].map((level) => {
          const group = new Group();
          renderMoonBuilding(d, group, kind, level);
          const materials = new Set();
          let parts = 0;
          group.traverse((node) => {
            if (!node.isMesh) return;
            parts++;
            for (const material of [node.material].flat()) materials.add(material);
          });
          expect(materials.size, `${kind} level ${level}`).toBeLessThanOrEqual(8);
          return parts;
        });
        expect(shapes[1], kind).toBeGreaterThan(shapes[0]);
        expect(shapes[2], kind).toBeGreaterThan(shapes[1]);
      }
    } finally {
      d.disposePrimitives();
    }
  });

  it('gives it residents of its own, who keep to it', () => {
    const d = new TownPrimitives();
    try {
      const mine = createMoonSettlers(d, new Group(), ALL).filter(
        ({ plan }) => moonLotDistrict(plan.home) === district,
      );
      expect(mine.filter(({ species }) => !species)).toHaveLength(2);
      expect(mine.some(({ species }) => species === 'willowkinResident')).toBe(true);
      for (const { plan } of mine)
        for (const { route } of plan.segments.filter((segment) => segment.route))
          for (const end of [route.from, route.to])
            expect(moonLotDistrict(end), plan.home).toBe(district);
    } finally {
      d.disposePrimitives();
    }
  });

  it('plants nothing on a parcel, a road or a public path', () => {
    const plants = districtScatter(district, { count: 150, from: 9, to: 40, seed: 3 });
    expect(plants.length).toBeGreaterThan(50);
    const area = AREA_BY_ID[site];
    for (const { x, z } of plants) {
      for (const lot of lotsOf(id))
        expect(Math.hypot(x - MOON_LOTS[lot][0], z - MOON_LOTS[lot][1])).toBeGreaterThan(
          moonPadRadius(lot),
        );
      const [sx, sz] = area.positions[0];
      expect(Math.hypot(x - sx, z - sz)).toBeGreaterThan(MOON_SITE_PAD);
      expect(moonSegmentDistance(x, z, ...district.road)).toBeGreaterThan(1);
    }
  });

  it('draws all three designs of its moonstone monument', () => {
    const { choices, currency, settlement } = AREA_BY_ID[site];
    expect([currency, settlement]).toEqual(['moonstones', 'moon']);
    for (const choice of choices)
      expect(STARWARD_LANDMARK_FORMS).toContain(LANDMARK_BY_ID[choice].form);
  });
});

describe('The Wayfarer’s story', () => {
  const at = (buildings) => townIn('returning-spring', buildings);

  it('keeps the ship in its cradle, in orbit, at its mooring and onward as the town builds', () => {
    expect(wayfarerPlace(createTown())).toBe('cradle');
    expect(wayfarerPlace(at({ departureBerth: 2 }))).toBe('cradle');
    expect(wayfarerPlace(at({ departureBerth: 3 }))).toBe('away');
    expect(wayfarerPlace(at({ departureBerth: 3, receivingDock: 1 }))).toBe('home');
    expect(wayfarerPlace(at({ departureBerth: 3, receivingDock: 3, firstGrove: 3 }))).toBe(
      'onward',
    );
  });

  it('wakes a district little by little, and fully only with its milestone', () => {
    for (const [id, milestone, reached] of [
      ['departureSound', 'departureBerth', wayfarerSailed],
      ['glasswaterVale', 'firstGrove', springReturned],
    ]) {
      const life = (level, last) =>
        districtLife[id](
          at({ ...Object.fromEntries(lotsOf(id).map((lot) => [lot, level])), [milestone]: last }),
        );
      expect(life(0, 0)).toBe(0);
      expect(life(1, 0)).toBeGreaterThan(0);
      expect(life(2, 1)).toBeGreaterThan(life(1, 0));
      expect(life(3, 2)).toBeLessThan(0.5);
      expect(life(3, 3)).toBe(1);
      expect(reached(at({ [milestone]: 3 }))).toBe(true);
    }
  });

  it('sends its letters in one order, whichever way the player builds', () => {
    const lots = [...lotsOf('departureSound'), ...lotsOf('glasswaterVale')];
    const open = (levels, id) =>
      BUILDING_BY_ID[id].unlock.every(
        (need) => !lots.includes(need.id) || (levels[need.id] ?? 0) >= need.level,
      );
    let seed = 690;
    const pick = (list) => list[(seed = (seed * 16807) % 2147483647) % list.length];
    let story = null;
    for (let round = 0; round < 100; round++) {
      const levels = {};
      let before = [];
      for (;;) {
        const next = lots.filter((id) => (levels[id] ?? 0) < 3 && open(levels, id));
        if (!next.length) break;
        const id = pick(next);
        levels[id] = (levels[id] ?? 0) + 1;
        const now = starwardLetters({ buildings: levels }).map((letter) => letter.id);
        expect(now.slice(0, before.length), `${id} ${levels[id]}`).toEqual(before);
        before = now;
      }
      expect(Object.keys(levels)).toHaveLength(lots.length);
      story ??= before;
      expect(before).toEqual(story);
    }
    expect(story).toHaveLength(11);
    expect(story.at(-1)).toBe('spring-further-on');
  });
});

describe('The three Moon milestones', () => {
  const moon = Object.values(TOWN_PRESENTATIONS).filter(({ building }) => MOON_LOTS[building]);

  it('has a scene for each, and no other', () => {
    expect(Object.keys(MOON_MILESTONES).sort()).toEqual(moon.map(({ id }) => id).sort());
  });

  it.each(moon.map((definition) => [definition.id, definition]))(
    'plays %s once, at the level that completes it',
    (id, { building, level }) => {
      const town = (stage) => townIn('returning-spring', { [building]: stage });
      for (let stage = 1; stage <= 3; stage++) {
        const next = queueBuildingPresentations(town(stage - 1), town(stage));
        expect(next.presentations[id], `level ${stage}`).toBe(
          stage === level ? 'pending' : undefined,
        );
      }
      // A receipt outlives a reload and later levels, but not a building that never got there.
      expect(normalizePresentations({ [id]: 'seen' }, town(3))).toMatchObject({ [id]: 'seen' });
      expect(normalizePresentations({ [id]: 'pending' }, town(level - 1))).toEqual({});
      const seen = { ...town(3), presentations: { [id]: 'seen' } };
      expect(queueBuildingPresentations(seen, seen).presentations[id]).toBe('seen');
    },
  );
});
