import { vi as testTiming } from 'vitest';
import { LEVEL_COUNT } from '../src/data/campaign';
// Full geometry galleries and long cosmetic simulations may exceed the default 5s on CI.
testTiming.setConfig({ testTimeout: 20000 });
import { ERAS } from '../src/data/eras';
import { afterEach, expect, it, vi } from 'vitest';
import { MeshBasicMaterial, Raycaster, Scene } from 'three';
import { createTownGeometries } from '../src/game/town/TownGeometries';
import { TownDiorama } from '../src/game/town/TownDiorama';
import { updateTownLocomotion } from '../src/game/town/TownLocomotion';
import { TownActors } from '../src/game/town/TownActors';
import { TownStatics } from '../src/game/town/TownStatics';
import { TownUpgradeGlow } from '../src/game/town/TownUpgradeGlow';
import { eraIndex } from '../src/game/town/TownEras';
import { BUILDINGS, createTown } from '../src/data/town';
import {
  AREA_BY_ID,
  advanceMonumentWorks,
  landmarkOffer,
  monumentWork,
  purchaseLandmark,
  unveilLandmark,
} from '../src/data/townLandmarks';
import { setLocale } from '../src/i18n';
import { PLOTS, segmentDistance, townTracks } from '../src/game/town/TownLayout';

const views = [];
function fixture() {
  const view = Object.create(TownDiorama.prototype);
  view.scene = new Scene();
  view.geometries = createTownGeometries();
  view.materials = new Map();
  view.contactShadowMaterial = new MeshBasicMaterial();
  view.sign = () => {};
  view.elapsed = 0;
  view.controls = {};
  view.renderer = { shadowMap: {} };
  view.frameCache = { valid: false };
  view.render = () => {};
  view.actorRenderer = new TownActors(view.scene);
  view.buildingRenderer = new TownStatics(view.scene);
  view.upgradeGlow = new TownUpgradeGlow(view.scene);
  const town = createTown();
  Object.assign(town.buildings, { home: 2, farm: 3, well: 1 });
  const labels = Object.fromEntries(BUILDINGS.map(({ id, shortName }) => [id, shortName]));
  labels.mine = 'Mine';
  views.push(view);
  return { view, town, labels };
}
afterEach(() => {
  for (const view of views.splice(0)) {
    view.actorRenderer.dispose();
    view.buildingRenderer.dispose();
    view.upgradeGlow.dispose();
    view.staticScenery?.dispose(view);
    view.clearGroup(view.world);
    Object.values(view.geometries).forEach((geometry) => geometry.dispose());
    view.materials.forEach((material) => material.dispose());
    view.contactShadowMaterial.dispose();
  }
});

it('swaps a ready plot without resetting other actors and cancels superseded preparation', () => {
  const { view, town, labels } = fixture();
  view.update(town, labels);
  const world = view.world,
    generation = view.generation;
  const people = view.actors
    .filter((a) => a.persistentKey)
    .map((a) => ({ actor: a, position: a.root.position.clone() }));
  const cancel = (view.cancelRouteWork = vi.fn());
  const updated = { ...town, buildings: { ...town.buildings, home: 3 } };
  view.changeTown(updated, labels, 0, null);
  expect(view.world).toBe(world);
  expect(view.generation).toBeGreaterThan(generation);
  expect(cancel).toHaveBeenCalledOnce();
  for (const { actor, position } of people) {
    expect(view.actors).toContain(actor);
    expect(actor.root.position.equals(position)).toBe(true);
  }
  // A purchase during the first staged population restarts that generation safely.
  view.lifeReady = false;
  const rebuild = vi.spyOn(view, 'update').mockImplementation(() => {});
  view.changeTown({ ...updated, buildings: { ...updated.buildings, well: 2 } }, labels, 0, null);
  expect(rebuild).toHaveBeenCalledOnce();
});

it('recomputes only the swapped plot service drop and retains the other wire geometry', () => {
  const { view, town, labels } = fixture();
  town.era = 'industrial';
  Object.assign(town.buildings, { powerHouse: 1, saloon: 1 });
  view.update(town, labels);
  const drops = view.serviceDrops;
  const retained = drops.children.filter((drop) => drop.name !== 'Service drop home');
  const oldHome = drops.getObjectByName('Service drop home');
  expect(oldHome).toBeTruthy();
  expect(retained.length).toBeGreaterThan(1);
  const rays = vi.spyOn(Raycaster.prototype, 'intersectObject');
  const clear = vi.spyOn(view, 'plotVacant').mockReturnValue(true);
  try {
    const updated = { ...town, buildings: { ...town.buildings, home: 3 } };
    view.changeTown(updated, labels, 0, null);
    const home = view.plotCache.get('home').group;
    expect(view.serviceDrops.getObjectByName('Service drop home')).not.toBe(oldHome);
    for (const drop of retained) expect(drop.parent).toBe(view.serviceDrops);
    expect(rays).toHaveBeenCalled();
    expect(rays.mock.calls.every(([target]) => target === home)).toBe(true);
  } finally {
    rays.mockRestore();
    clear.mockRestore();
  }
});

it.each([
  ['frontier', 'river-rail'],
  ['frontier', 'motor-age'],
  ['river-rail', 'motor-age'],
  ['motor-age', 'frontier'],
])('recreates ambient life on an era change from %s to %s', (from, to) => {
  const { view, town, labels } = fixture();
  town.era = from;
  Object.assign(town.buildings, { stable: 1, square: 1, saloon: 1 });
  if (from !== 'frontier') town.buildings.railDepot = 1;
  view.update(town, labels);
  updateTownLocomotion(view);
  const actors = [...view.actors],
    animals = [...view.animals],
    arrivals = view.vipArrivals;
  const traffic = [...view.trafficActors];
  const roots = [...actors, ...animals, ...arrivals.actors].map((a) => a.root);
  const grid = view.locomotionGrid;
  expect(actors.length).toBeGreaterThan(0);
  expect(animals.length).toBeGreaterThan(0);
  // Simulate stale motion/route state at an old work site. It must not enter
  // the replacement population, even when the town object is mutated in place.
  for (const actor of actors) if (actor.motion) actor.motion.exitTarget = [99, 0.07, 99];
  arrivals.seen.set('railDepot', 999);
  if (arrivals.actors.length) arrivals.active = { actor: arrivals.actors[0] };
  const reset = vi.spyOn(arrivals, 'reset');
  town.era = to;
  view.changeTown(town, labels, 0, null);
  expect(view.lifeEra).toBe(to);
  expect(reset).toHaveBeenCalledOnce();
  expect(view.vipArrivals).not.toBe(arrivals);
  expect(view.vipArrivals.active).toBeNull();
  expect(view.vipArrivals.seen.get('railDepot')).not.toBe(999);
  for (const actor of view.actors) {
    expect(actors).not.toContain(actor);
    expect(actor.motion).toBeUndefined();
    expect(actor.routeValidation).toBeUndefined();
  }
  for (const animal of view.animals) expect(animals).not.toContain(animal);
  for (const root of view.trafficActors) expect(traffic).not.toContain(root);
  const activeRoots = new Set();
  view.world.traverse((root) => activeRoots.add(root));
  for (const root of roots) expect(activeRoots.has(root)).toBe(false);
  updateTownLocomotion(view);
  expect(view.locomotionGrid).not.toBe(grid);
  for (const actor of view.actors) expect(actor.motion?.exitTarget).toBeUndefined();

  // Ordinary rebuilds within the new era continue to preserve identity/position.
  const worker = view.actors.find((a) => a.work === 'farm');
  const motion = worker.motion,
    position = worker.root.position.clone();
  view.update(town, labels);
  expect(view.actors).toContain(worker);
  expect(worker.motion).toBe(motion);
  expect(worker.root.position).toEqual(position);
});

it.each(ERAS.filter((era) => era.enabled).map((era) => era.id))(
  'keeps populated village routines moving and returning to their tasks in %s',
  (era) => {
    const { view, town, labels } = fixture();
    town.era = era;
    for (const building of BUILDINGS) {
      if (eraIndex(building.introducedEra) > eraIndex(era)) continue;
      town.buildings[building.id] = building.upgrades.length;
      town.buildingEras[building.id] = era;
      town.buildingEraLevels[building.id] = 3;
    }
    view.update(town, labels);
    const roads = townTracks(town).filter((road) => road.width >= 0.85);
    for (const actor of view.actors.filter((a) => a.work)) {
      expect(actor.workRoutine, actor.root.name).toBeDefined();
      expect(PLOTS[actor.activityBuilding], actor.root.name).toBeDefined();
      expect(actor.walkPath.total, actor.root.name).toBeGreaterThanOrEqual(1.5);
    }
    const tracks = view.actors.map((actor) => ({
      actor,
      previous: actor.root.position.clone(),
      travel: 0,
      roadGap: Infinity,
      doorGap: 0,
      phases: new Set(),
    }));
    // Residents, the patrol and workers on an indoor break fade only at their door.
    const doorOf = (actor) =>
      actor.itinerary?.door
        ? actor.itinerary.anchor
        : actor.workRoutine?.door && actor.workRoutine.paths[0].points[0];
    for (let frame = 1; frame <= 1200; frame++) {
      view.elapsed = frame / 10;
      view.actors.forEach((actor) => view.animatePerson(actor, view.elapsed));
      view.motions.forEach((motion) => motion(view.elapsed));
      updateTownLocomotion(view, 0.1);
      for (const track of tracks) {
        if (track.actor.workRoutine) {
          const p = track.actor.root.position;
          for (const road of roads)
            track.roadGap = Math.min(track.roadGap, segmentDistance(p.x, p.z, road.from, road.to));
        }
        track.travel += track.actor.root.position.distanceTo(track.previous);
        track.previous.copy(track.actor.root.position);
        const door = doorOf(track.actor);
        if (door && track.actor.root.scale.x < 1) {
          const { x, z } = track.actor.root.position;
          track.doorGap = Math.max(track.doorGap, Math.hypot(x - door[0], z - door[2]));
        }
        if (track.actor.workRoutine) track.phases.add(track.actor.workRoutine.phase);
      }
    }
    for (const { actor, travel, phases, roadGap, doorGap } of tracks) {
      const label = `${actor.root.name || actor.work || 'walker'} ${actor.seed}`;
      expect.soft(travel, label).toBeGreaterThan(1);
      expect(doorGap, `${label} faded away from its door`).toBeLessThan(0.6);
      if (actor.work) {
        expect(roadGap, `${label} in carriageway`).toBeGreaterThanOrEqual(
          0.65 + (actor.radius ?? 0.29) + 0.049,
        );
        expect(phases, label).toContain('work');
        expect(phases, label).toContain('return');
      }
    }
  },
);

it('reuses unchanged plots and windmills while rebuilding a changed construction site', () => {
  const { view, town, labels } = fixture();
  view.update(town, labels);
  const home = view.plotCache.get('home').group;
  const farm = view.plotCache.get('farm');
  const rotorPosition = farm.movingPart.rotor.position.clone();
  // Measured once, with its sails on: a rebuild that detaches them keeps the same parcel.
  const { parcel } = farm;
  expect(parcel).toBeDefined();
  // Plots reuse the shared unit geometries; replacing one must never dispose them.
  const shared = vi.spyOn(view.geometries.box, 'dispose');
  town.projects.home = { stage: 2, wins: 0, required: 2 };
  view.update(town, labels, 0, 'home');
  expect(view.plotCache.get('farm').group).toBe(farm.group);
  expect(view.parcels.get('farm')).toBe(parcel);
  expect(farm.movingPart.rotor.parent).toBe(view.world);
  expect(farm.movingPart.rotor.position.equals(rotorPosition)).toBe(true);
  expect(view.motions).toContain(farm.movingPart.update);
  expect(view.plotCache.get('home').group).not.toBe(home);
  expect(home.parent.parent).toBeNull();
  expect(shared).not.toHaveBeenCalled();
  const existingBatches = [...view.buildingRenderer.meshes];
  view.finishConstruction();
  expect(view.buildingRenderer.meshes).toHaveLength(existingBatches.length + 1);
  for (const batch of existingBatches) expect(view.buildingRenderer.meshes).toContain(batch);
  const settled = view.plotCache.get('home').group;
  const settledBatch = view.buildingRenderer.batches.get(settled);
  view.update(town, labels);
  expect(view.plotCache.get('home').group).toBe(settled);
  expect(view.buildingRenderer.batches.get(settled)).toBe(settledBatch);
});

it('rebuilds an interrupted reveal and invalidates models for progress, labels and era', () => {
  const { view, town, labels } = fixture();
  view.update(town, labels, 0, 'home');
  const interrupted = view.construction;
  view.update(town, labels, 0, 'farm');
  expect(interrupted.effects.parent).toBeNull();
  expect(view.plotCache.get('home').group).not.toBe(interrupted.group);
  expect(view.construction.group).toBe(view.plotCache.get('farm').group);
  view.finishConstruction();
  for (const change of [
    () => {
      town.projects.home = { stage: 2, wins: 1, required: 2 };
    },
    () => {
      labels.home = 'Maison';
    },
    () => {
      town.buildingEras.home = 'river-rail';
      town.buildingEraLevels.home = 2;
    },
    () => {
      town.era = 'river-rail';
    },
  ]) {
    const before = view.plotCache.get('home').group;
    change();
    view.update(town, labels);
    expect(view.plotCache.get('home').group).not.toBe(before);
  }
  const mine = view.plotCache.get('mine').group;
  view.update(town, labels, 1);
  expect(view.plotCache.get('mine').group).toBe(mine);
  expect(
    view.staticScenery.entries.get('mine-works').group.getObjectByName('Mine cart gems').count,
  ).toBe(2);
});

it.each(ERAS.map((era) => era.id))(
  'retains real %s plot geometry across updates and releases removed plots',
  (era) => {
    const { view, town, labels } = fixture();
    town.era = era;
    for (const building of BUILDINGS) {
      if (eraIndex(building.introducedEra) > eraIndex(era)) continue;
      town.buildings[building.id] = building.upgrades.length;
      town.buildingEras[building.id] = era;
      town.buildingEraLevels[building.id] = era === 'frontier' ? 0 : 3;
    }
    view.update(town, labels, 24);
    const groups = [...view.plotCache].map(([id, cached]) => [id, cached.group]);
    view.update(town, labels, 24);
    for (const [id, group] of groups) expect(view.plotCache.get(id).group).toBe(group);
    for (const mesh of view.buildingRenderer.meshes) {
      const positions = mesh.geometry.getAttribute('position');
      expect(positions.array.every(Number.isFinite)).toBe(true);
      expect(mesh.geometry.index).not.toBeNull();
    }
    const home = view.plotCache.get('home').group;
    // Batched source meshes stay with their plot, hidden from rendering.
    expect(home.children).toContain(home.userData.batchedSources);
    const sources = [];
    home.userData.batchedSources.traverse((object) => object.isMesh && sources.push(object));
    expect(sources.length).toBeGreaterThan(0);
    const shared = sources.map(({ geometry }) => vi.spyOn(geometry, 'dispose'));
    view.update(createTown(), labels);
    expect(view.plotCache.get('home').group).not.toBe(home);
    expect(home.parent.parent).toBeNull();
    // Their unit or catalog geometry is shared with other plots and stays alive.
    for (const dispose of shared) expect(dispose).not.toHaveBeenCalled();
    expect(view.plotCache.has('garage')).toBe(false);
  },
);

it('fills cart cargo without changing mine scenery, navigation or village life', () => {
  const { view, town, labels } = fixture();
  town.era = 'motor-age';
  view.update(town, labels, 0);
  const site = view.staticScenery.entries.get('mine-works').group;
  const cargo = site.getObjectByName('Mine cart gems');
  const geometry = view.buildingRenderer.batches.get(site);
  const navigation = view.navigation;
  const actors = [...view.actors];
  const rebuild = vi.spyOn(view, 'update');
  const before = JSON.stringify(town);
  for (const completed of [1, 6, 24, 54, 160, LEVEL_COUNT - 1]) {
    view.changeTown(town, labels, completed, null);
    expect(view.staticScenery.entries.get('mine-works').group).toBe(site);
    expect(view.buildingRenderer.batches.get(site)).toBe(geometry);
    expect(view.navigation).toBe(navigation);
    expect(view.actors).toEqual(actors);
    expect(site.getObjectByName('Mine cart gems')).toBe(cargo);
  }
  expect(cargo.count).toBe(12);
  expect(rebuild).not.toHaveBeenCalled();
  expect(JSON.stringify(town)).toBe(before);
});

it.each(ERAS.map((era) => era.id))(
  'keeps unrelated %s scenery and GPU buffers through a construction cycle',
  (era) => {
    const { view, town, labels } = fixture();
    town.era = era;
    for (const building of BUILDINGS) {
      if (eraIndex(building.introducedEra) > eraIndex(era)) continue;
      town.buildings[building.id] = building.upgrades.length;
      town.buildingEras[building.id] = era;
      town.buildingEraLevels[building.id] = era === 'frontier' ? 0 : 2;
    }
    view.update(town, labels);
    const scenery = [...view.staticScenery.entries.values()].filter(({ group }) => group);
    const farm = view.plotCache.get('farm').group;
    const retained = [...scenery.map(({ group }) => group), farm].map((root) => ({
      root,
      mesh: view.buildingRenderer.batches.get(root),
    }));
    const disposals = retained.map(({ mesh }) => vi.spyOn(mesh.geometry, 'dispose'));
    town.projects.home = { id: 'home', stage: 3, wins: 0, required: 2 };
    view.update(town, labels, 0, 'home');
    view.finishConstruction();
    town.projects.home.wins = 2;
    view.update(town, labels);
    delete town.projects.home;
    town.buildingEraLevels.home = 3;
    view.update(town, labels, 0, 'home');
    view.finishConstruction();
    for (const { root, mesh } of retained) {
      expect(view.buildingRenderer.batches.get(root) === mesh).toBe(true);
      expect(root.parent === view.world).toBe(true);
      expect(mesh.parent === view.scene).toBe(true);
    }
    for (const dispose of disposals) expect(dispose).not.toHaveBeenCalled();
    // Building service drops are one extra static batch, rebuilt with their plots.
    expect(view.buildingRenderer.meshes.length).toBeLessThanOrEqual(
      view.plotCache.size + view.staticScenery.entries.size + (view.serviceDrops ? 1 : 0),
    );
  },
);

it('invalidates infrastructure when routes, road tiers, electricity or the railroad change', () => {
  const { view, town, labels } = fixture();
  town.era = 'industrial';
  const cached = (id) => view.staticScenery.entries.get(id).group;
  view.update(town, labels);
  const forecourt = cached('forecourt');
  let roads = cached('roads');
  town.buildings.bank = 5;
  town.buildings.shop = 3;
  view.update(town, labels);
  expect(cached('roads') === roads).toBe(false);
  const beforeElectric = cached('power');
  town.buildings.powerHouse = 1;
  view.update(town, labels);
  expect(cached('lights')).toBeTruthy();
  expect(cached('power') === beforeElectric).toBe(false);
  roads = cached('roads');
  const power = cached('power');
  town.buildings.bridge = 1;
  view.update(town, labels);
  expect(cached('roads') === roads).toBe(false);
  expect(cached('power') === power).toBe(false);
  town.buildings.railDepot = 1;
  view.update(town, labels);
  const rails = cached('railroad');
  const batch = view.buildingRenderer.batches.get(rails);
  const dispose = vi.spyOn(batch.geometry, 'dispose');
  expect(rails.name).toBe('Station connecting railroad');
  expect(cached('forecourt') === forecourt).toBe(true);
  view.update(createTown(), labels);
  expect(cached('railroad')).toBeNull();
  expect(cached('lights')).toBeUndefined();
  expect(cached('power')).toBeUndefined();
  expect(cached('forecourt') === forecourt).toBe(false);
  expect(batch.parent).toBeNull();
  expect(dispose).toHaveBeenCalledOnce();
});

it('removes cached overhead wires when entering Contemporary with the same road topology', () => {
  const { view, town, labels } = fixture();
  town.era = 'post-war';
  town.buildings.powerHouse = 1;
  view.update(town, labels);
  const wires = view.staticScenery.entries.get('power').group;
  expect(wires).toBeTruthy();
  const batch = view.buildingRenderer.batches.get(wires);
  town.era = 'contemporary';
  view.update(town, labels);
  expect(view.staticScenery.entries.get('power').group).toBeUndefined();
  expect(wires.parent).toBeNull();
  expect(batch.parent).toBeNull();
});

it('keeps the mine solid until the rail depot opens its tunnel, then restores it on reset', () => {
  const { view, town, labels } = fixture();
  const hillside = () => view.staticScenery.entries.get('mine-hillside');
  view.update(town, labels);
  const solid = hillside().group;
  expect(hillside().signature).toBe(false);
  town.era = 'river-rail';
  town.projects.railDepot = { stage: 1, wins: 1, required: 1 };
  view.update(town, labels);
  expect(hillside().group).toBe(solid);
  delete town.projects.railDepot;
  town.buildings.railDepot = 1;
  view.update(town, labels);
  expect(hillside().signature).toBe(true);
  const tunnel = hillside().group;
  expect(tunnel).not.toBe(solid);
  expect(solid.parent).toBeNull();
  view.update(createTown(), labels);
  expect(hillside().signature).toBe(false);
  expect(hillside().group).not.toBe(tunnel);
  expect(tunnel.parent).toBeNull();
});

it('changes the crest and mine badge without rebuilding plots, navigation or animal life', () => {
  const { view, town, labels } = fixture();
  view.update(town, labels);
  const plots = new Map([...view.plotCache].map(([id, entry]) => [id, entry.group]));
  const animals = [...view.animals];
  const navigation = vi.spyOn(view.navigation, 'replaceOwner');
  const repair = vi.spyOn(view, 'repairAnimalLife');
  const updated = {
    ...town,
    personalisation: {
      ...town.personalisation,
      crest: {
        shape: 'shield',
        pattern: 'plain',
        emblem: 'fox',
        primary: '#123456',
        secondary: '#abcdef',
      },
      plaques: { mine: 'player-alpha' },
    },
    displayDistinctions: { 'player-alpha': { at: 1 } },
  };
  view.changeTown(updated, labels, 0, null);
  for (const [id, group] of plots) expect(view.plotCache.get(id).group).toBe(group);
  expect(view.animals).toEqual(animals);
  expect(navigation).not.toHaveBeenCalled();
  expect(repair).not.toHaveBeenCalled();
  const banner = view.staticScenery.entries.get('town-banner').group;
  const plaque = view.staticScenery.entries.get('mine-plaque').group;
  expect(banner).toBeTruthy();
  expect(plaque?.userData.distinction).toBe('player-alpha');
  view.changeTown(
    { ...updated, personalisation: { ...updated.personalisation, crest: null, plaques: {} } },
    labels,
    0,
    null,
  );
  expect(banner.parent).toBeNull();
  expect(plaque.parent).toBeNull();
  expect(navigation).not.toHaveBeenCalled();
  expect(repair).not.toHaveBeenCalled();
});

// A commission changes the valley without a rebuild: its site opens at a building level (a
// plot swap) and its outcome is unveiled by a tap (no plot changes at all).
function commissionValley() {
  const { view, labels } = fixture();
  const town = createTown();
  town.era = 'twin-hollows';
  town.coins = 1e9;
  for (const id of Object.keys(PLOTS)) town.buildings[id] = 1;
  town.buildings.homecomingHall = 2;
  return { view, town, labels };
}
const COMMONS = AREA_BY_ID['homecoming-commons'];
function unveiledCommons(town) {
  let next = purchaseLandmark(town, {
    id: COMMONS.id,
    slot: 0,
    value: 'bandstand',
    ...landmarkOffer(town, COMMONS, 'bandstand'),
  });
  while (!monumentWork(next, COMMONS).ready) next = advanceMonumentWorks(next);
  return unveilLandmark(next, COMMONS.id, 1);
}
const siteAnchor = (view) => view.anchors.find((anchor) => anchor.site && anchor.id === COMMONS.id);

it('hangs the action icon over a commission site that opens with a plot swap', () => {
  const { view, town, labels } = commissionValley();
  view.update(town, labels);
  expect(siteAnchor(view)).toBeUndefined();
  const rebuild = vi.spyOn(view, 'update');
  const opened = { ...town, buildings: { ...town.buildings, homecomingHall: 3 } };
  view.changeTown(opened, labels, 0, null, { instant: true });
  while (view.tryActivatePlot() === false);
  expect(rebuild).not.toHaveBeenCalled();
  expect(siteAnchor(view)).toBeDefined();
  // A fresh village hangs it in the same place, and neither lists it twice.
  const { view: fresh } = fixture();
  fresh.update(opened, labels);
  expect(siteAnchor(view).position.toArray()).toEqual(siteAnchor(fresh).position.toArray());
  expect(view.anchors.filter((anchor) => anchor.site).length).toBe(
    fresh.anchors.filter((anchor) => anchor.site).length,
  );
});

it('sends townsfolk to a commission unveiled on the map, as a fresh village would', () => {
  const { view, town, labels } = commissionValley();
  town.buildings.homecomingHall = 3;
  view.update(town, labels);
  expect(view.commissionResidents).toHaveLength(0);
  const rebuild = vi.spyOn(view, 'update');
  const unveiled = unveiledCommons(town);
  view.changeTown(unveiled, labels, 0, null, { keepCamera: true });
  expect(rebuild).not.toHaveBeenCalled();
  const { view: fresh } = fixture();
  fresh.update(unveiled, labels);
  expect(fresh.commissionResidents.length).toBeGreaterThan(0);
  expect(view.commissionResidents).toHaveLength(fresh.commissionResidents.length);
  // They are in the world and animated like the rest of village life, once each.
  for (const { actor, motion } of view.commissionResidents) {
    expect(actor.root.parent).toBe(view.world);
    expect(view.motions.filter((entry) => entry === motion)).toHaveLength(1);
  }
  // The same town again changes nothing; a later stage keeps the same people.
  const residents = [...view.commissionResidents];
  view.changeTown({ ...unveiled }, labels, 0, null);
  expect(view.commissionResidents).toEqual(residents);
});

it('hangs the Willowkin Glade’s icon once a commission elsewhere opens it, without a rebuild', () => {
  const GLADE = AREA_BY_ID['willowkin-glade'];
  const { view, town, labels } = commissionValley();
  view.update(town, labels);
  const glade = () => view.anchors.find((anchor) => anchor.site && anchor.id === GLADE.id);
  expect(glade()).toBeUndefined();
  const rebuild = vi.spyOn(view, 'update');
  // A purchase on the Moon opens it; the valley's streets and plots stay as they were.
  const conservatory = AREA_BY_ID['earthlight-conservatory'];
  const greenhouse = { ...town, buildings: { ...town.buildings, earthlightGreenhouse: 3 } };
  const opened = purchaseLandmark(greenhouse, {
    id: conservatory.id,
    slot: 0,
    value: conservatory.choices[0],
    ...landmarkOffer(greenhouse, conservatory, conservatory.choices[0]),
  });
  view.changeTown(opened, labels, 0, null, { instant: true });
  while (view.tryActivatePlot() === false);
  expect(rebuild).not.toHaveBeenCalled();
  expect(glade()).toBeDefined();
});

it('repaints every sign in the player’s language, also where the label stays the same', () => {
  const { view, town, labels } = fixture();
  town.buildings.saloon = 1;
  town.buildings.farm = 0;
  try {
    view.update(town, labels);
    const saloon = view.plotCache.get('saloon').group;
    // The saloon has the same name in both languages; what its sign says may not.
    setLocale('fr');
    view.changeTown(town, { ...labels, well: 'Puits' }, 0, null);
    expect(view.plotCache.get('saloon').group).not.toBe(saloon);
  } finally {
    setLocale('en');
  }
});
