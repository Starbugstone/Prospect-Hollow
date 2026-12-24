import { scheduleWork } from '../PresentationWork';
import { timedSteps } from './TownProfiler';
import { renderSoon } from './TownRenderer';
import { AnimalSpaceBuilder } from './TownAnimalSpace';
import { Group, Vector3 } from 'three';
import {
  ANIMAL_HABITATS,
  EXTERIOR_HABITATS,
  TOWN_ANIMALS,
  townFauna,
  flyingAnimal,
} from '../../data/townAnimals';
import { COMPANION_NEIGHBORHOODS, COMPANION_STREET_FALLBACK } from '../../data/townCompanions';
import { riverCenterX, RIVER } from './TownRiver';
import { eraEvolution } from '../../data/eras';
import { atPlot, PLOTS, plotStreet, routeGraph, routeOnGraph } from './TownLayout';
import { TownNavigation, walkPose, standingPose } from './TownNavigation';
import { groundHeight } from './TownLandscape';
import { hiddenFindOut, population } from './TownRules';
import { WANDERERS } from './TownWanderers';
import { dressSpaceHelmet, helmetStay, updateDressing } from './TownSpaceHelmet';
import { animalModel, animateAnimal } from './TownAnimalModels';
import { animalNavigation, animalSpace } from './TownAnimalSpace';
import { setWorkRoutine } from './TownWorkRoutine';
import { buildingWalk } from './TownPedestrians';
import { birdApproachSteps, createBirdFlight, birdFlightPose } from './TownBirdFlight';
import { clamp01, hash01, smooth01 } from './TownMath';
import { finishWork } from '../PresentationWork';
import { createAnimalBehavior, updateAnimalBehavior } from './TownAnimalBehavior';
import { prepareAnimalRoaming, updateAnimalRoaming } from './TownAnimalRoaming';
import { birdPopulation, spreadHabitats } from './TownBirdHabitats';
import { monumentCast, monumentRoute } from './TownMonumentLife';
import { updateAnimalChase } from './TownAnimalChase';

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function landingPoint(d, nav, point) {
  let safe = point;
  for (let n = 0; n < 4; n++) {
    safe = nav.safePoint(safe, 0.55, 0.7, true);
    if (!safe) return null;
    if (d.animalSpace) safe[1] = d.animalSpace.groundY(safe) + 0.02;
    if (nav.clear(safe, 0.55, 0.7) && (!d.animalSpace || d.animalSpace.openSky(safe))) return safe;
  }
  return null;
}

export function animalHabitats(d, town) {
  const work = prepareHabitats(d, town);
  let step;
  do {
    step = work.next();
  } while (!step.done);
  return step.value;
}
function* prepareHabitats(d, town) {
  const nav = d.animalNavigation ?? d.navigation ?? new TownNavigation(),
    habitats = [];
  for (const definition of ANIMAL_HABITATS) {
    if (!town.buildings[definition.building]) continue;
    const { building, point } = definition,
      [x, z] = atPlot(building, point[0], point[2]);
    const safe = landingPoint(d, nav, [x, point[1], z]);
    if (safe) habitats.push({ ...definition, kind: 'ground', point: safe });
    yield;
  }
  const extra = [];
  for (const id of Object.keys(PLOTS)) {
    if (!town.buildings[id] || ANIMAL_HABITATS.some((h) => h.building === id)) continue;
    const [x, z] = plotStreet(id);
    const point = landingPoint(d, nav, [x + 1.4, groundHeight(x, z) + 0.07, z + 1.4]);
    if (point) extra.push({ building: id, kind: 'ground', point });
    yield;
  }
  habitats.push(...spreadHabitats(extra, 18, 10, habitats).slice(habitats.length));
  const habitatWorld = d.habitatWorld ?? d.world;
  habitatWorld.updateMatrixWorld(true);
  const roots = [];
  habitatWorld.traverse((root) => {
    if (root.userData.animalPerches) roots.push(root);
  });
  for (const root of roots) {
    for (const point of root.userData.animalPerches) {
      const position = root.localToWorld(new Vector3(...point)).toArray();
      if (!d.animalSpace || d.animalSpace.openSky(position))
        habitats.push({ kind: 'perch', point: position });
    }
    yield;
  }
  return habitats;
}

function groundRoute(nav, points, radius, height = 1) {
  return nav.plan(
    points.map(([x, z]) => [x, 0.07, z]),
    radius,
    height,
  );
}

// Animal routes survive a re-population when the town around them still allows them,
// as villager routes do: only routes that a changed building now blocks are planned
// again. Keys name what a route connects; a route for other inputs is never reused.
function* keptRoute(previous, routes, key, nav, radius, plan, height = 1) {
  const kept = previous?.get(key);
  const path = kept && (yield* nav.routeClearSteps(kept, radius, height)) ? kept : yield* plan();
  routes.set(key, path);
  return path;
}

// Resumable: the whole-town loop is the longest animal plan, so it yields between
// navigation steps when prepared in the background.
function* streetRoute(nav, graph, ids, radius, height = 1) {
  const points = [];
  for (let n = 0; n < ids.length; n++) {
    const section = routeOnGraph(graph, plotStreet(ids[n]), plotStreet(ids[(n + 1) % ids.length]));
    if (!section.length) continue;
    points.push(...section.slice(points.length ? 1 : 0));
  }
  if (points.length < 2) return null;
  // Keep the cast on sidewalks, away from carriage wheels. Each neighborhood
  // itinerary follows the street graph, including its supported crossings.
  const path = yield* nav.routeSteps(points, 1.2, radius, height);
  // A return leg can approach the starting street from the opposite direction.
  // Close its sidewalk offset through navigation rather than jumping lanes.
  return path.points.length
    ? yield* nav.planSteps([...path.points, path.points[0]], radius, height)
    : path;
}

function threatNear(d, animal, profile) {
  // Town neighbors yield through the shared locomotion system, like people.
  if (animal.resident) return null;
  const point = animal.root.position;
  let closest = null,
    nearest = Infinity;
  for (const root of d.trafficActors ?? []) {
    if (!root.visible || Math.abs(root.position.y - point.y) > 1) continue;
    const gap = distance(point, root.position) - (root.userData.trafficRadius ?? 0.8);
    if (gap < (profile.paved ? 2.4 : 1.8) && gap < nearest) {
      closest = root;
      nearest = gap;
    }
  }
  if (flyingAnimal(animal.species) || animal.wild) {
    for (const { root } of d.actors ?? []) {
      if (!root.visible || root === d.animalFeeder?.root || Math.abs(root.position.y - point.y) > 1)
        continue;
      const gap = distance(point, root.position);
      if (gap < (animal.wild ? 3.5 : 1.05) && gap < nearest) {
        closest = root;
        nearest = gap;
      }
    }
    for (const other of d.animals ?? []) {
      if (!['dog', 'cat'].includes(other.species) || !other.root.visible) continue;
      const gap = distance(point, other.root.position);
      if (gap < 1.3 && gap < nearest) {
        closest = other.root;
        nearest = gap;
      }
    }
  }
  return closest;
}

// Retained animals keep their identity; a later outfit change happens in place.
export const animalKey = (a) => `${a.species}:${a.seed}`;

function retainAnimalLife(old, fresh, space) {
  Object.assign(old, {
    path: fresh.path,
    habitats: fresh.habitats,
    space,
    roaming: fresh.roaming,
    chaseRoute: null,
    escapeFrom: null,
    escapeUntil: 0,
    roamingHold: false,
  });
  if (
    old.walkPath &&
    !old.roaming?.legs.some((leg) => leg.path === old.walkPath) &&
    old.roaming?.joinLeg?.path !== old.walkPath
  ) {
    old.walkPath = null;
    old.routeLimit = undefined;
  }
}

// Rebuilt animals that look the same as a retained one keep the retained object,
// and with it their pose and motion; the fresh model and unmatched animals go.
function adoptRetainedAnimals(d, animals, retained, space) {
  const adopted = animals.map((fresh) => {
    const key = animalKey(fresh),
      old = retained.get(key);
    if (!old) return fresh;
    retained.delete(key);
    d.clearGroup(fresh.root);
    retainAnimalLife(old, fresh, space);
    old.clearance = fresh.clearance;
    return old;
  });
  for (const old of retained.values()) d.clearGroup(old.root);
  return adopted;
}

function addGroundAnimal(d, species, path, seed, options = {}) {
  if (!path?.total) return null;
  const model = animalModel(d, species, seed);
  const animal = {
    ...model,
    ...TOWN_ANIMALS[species],
    ...options,
    path,
    seed,
    progress: hash01(seed) * path.total,
    direction: 1,
    rest: 0,
    untilStop: 2 + hash01(seed + 1) * 5,
    state: 'walking',
    pose: {},
  };
  model.root.visible = false;
  d.animals.push(animal);
  return animal;
}

function addFeeder(d, habitat, nav, era) {
  if (!habitat) return null;
  const [x, y, z] = habitat.point;
  const station = nav.safePoint([x + 1.05, y, z + 0.45], 0.45, 1.5);
  if (!station) return null;
  const clearance = (from, to, radius) => d.animalSpace.segment(from, to, radius, 1.5);
  const path = buildingWalk(d, habitat.building, { station, radius: 0.45, clearance });
  if (!path.total) return null;
  const actor = d.person({
    color: '#84946d',
    skin: '#cc9f79',
    hat: '#c4aa79',
    era,
    seed: 32,
    route: [
      [station[0], station[2]],
      [station[0], station[2] + 0.1],
    ],
    work: 'feed',
  });
  actor.root.name = 'Neighbor feeding animals';
  actor.radius = 0.45;
  actor.activityBuilding = habitat.building;
  actor.clearance = clearance;
  setWorkRoutine(actor, path, { work: 20, rest: 8 });
  const bag = d.group(actor.arms[0].lower, 0, -0.2, 0.07);
  d.ball(bag, 0, 0, 0, [0.12, 0.17, 0.1], '#c5aa76');
  const grain = d.group(d.world);
  grain.name = 'Scattered bird seed';
  grain.userData.animated = true;
  const birds = d.animals.filter((a) => flyingAnimal(a.species));
  const feedingSites = birds.flatMap((a) =>
    a.habitats.filter((h) => h.kind === 'ground' && h.building === habitat.building),
  );
  if (!feedingSites.length) feedingSites.push(habitat);
  // Prepare small patches beside each landing site once. Seed lands between the
  // feeder and the bird, within reach of its beak, even after frontage relocation.
  const patches = new Map(
    feedingSites.map((site) => {
      const [sx, sy, sz] = site.point;
      const at = path.points.at(-1);
      const length = Math.hypot(at[0] - sx, at[2] - sz) || 1;
      const dx = (at[0] - sx) / length,
        dz = (at[2] - sz) / length;
      const targets = Array.from({ length: 7 }, (_, n) => {
        const reach = Math.min(0.28 + hash01(n) * 0.025, length * 0.45);
        const scatter = Math.sin(n * 2.4) * 0.055;
        const target = [sx + dx * reach + dz * scatter, sy, sz + dz * reach - dx * scatter];
        target[1] = d.animalSpace.groundY(target) + 0.01;
        return target;
      });
      return [site, targets];
    }),
  );
  const seedTargets = Array.from({ length: 14 }, (_, n) => patches.get(feedingSites[0])[n % 7]);
  const seeds = seedTargets.map((target, n) => {
    const seed = d.ball(grain, ...target, [0.018, 0.009, 0.026], n % 2 ? '#b89854' : '#dec27f');
    seed.name = `Scattered grain ${n + 1}`;
    seed.userData.grain = {
      generation: -1,
      consumed: false,
      grounded: false,
      age: 0,
      from: [0, 0, 0],
    };
    seed.visible = false;
    return seed;
  });
  return Object.assign(actor, {
    path,
    habitat,
    station: path.points.at(-1),
    grain,
    seeds,
    seedTargets,
    birds,
    feedingSites,
    patches,
    toss: { visit: -1, index: -1, from: 0, turn: 0 },
    hand: new Vector3(),
    active: false,
    pose: standingPose(actor),
  });
}

function updateFeeder(feeder, time) {
  if (!feeder) return;
  const routine = feeder.workRoutine;
  feeder.active = feeder.workActive === true;
  const phase = time - (routine.since ?? time);
  const tossIndex = Math.floor(phase / 1.6);
  const tossTime = phase - tossIndex * 1.6;
  const toss = feeder.toss;
  if (feeder.active) {
    if (toss.visit !== routine.visit || toss.index !== tossIndex) {
      toss.visit = routine.visit;
      toss.index = tossIndex;
      let site = feeder.feedingSites[tossIndex % feeder.feedingSites.length],
        nearest = Infinity;
      // At most three birds, once per throw; no navigation or scenery queries.
      for (const bird of feeder.birds) {
        if (!bird.root.visible || bird.flight || !feeder.patches.has(bird.habitat)) continue;
        const gap = distance(feeder.root.position, bird.root.position);
        if (gap < nearest) {
          nearest = gap;
          site = bird.habitat;
        }
      }
      toss.site = site;
      toss.from = feeder.root.rotation.y;
      const heading = Math.atan2(
        site.point[0] - feeder.root.position.x,
        site.point[2] - feeder.root.position.z,
      );
      toss.turn = Math.atan2(Math.sin(heading - toss.from), Math.cos(heading - toss.from));
      const targets = feeder.patches.get(site);
      for (let n = 0; n < 7; n++) feeder.seedTargets[(tossIndex % 2) * 7 + n] = targets[n];
    }
    // Finish turning before releasing grain, then hold the aim through its arc.
    feeder.root.rotation.y = toss.from + toss.turn * smooth01(tossTime / 0.4);
    feeder.head.rotation.y = 0;
  }
  feeder.torso.rotation.x = feeder.active ? 0.16 : 0;
  feeder.arms[0].upper.rotation.x = -0.7;
  feeder.arms[1].upper.rotation.x = feeder.active
    ? -0.65 - Math.sin(clamp01((tossTime - 0.15) / 0.85) * Math.PI) * 0.55
    : -0.12;
  feeder.head.rotation.x = feeder.active ? 0.22 : 0;
  feeder.grain.visible = feeder.active;
  if (!feeder.grain.visible) return;
  feeder.seeds.forEach((seed, n) => {
    const offset = 0.4 + Math.floor(n / 7) * 1.6 + (n % 7) * 0.045;
    const emission = Math.floor((phase - offset) / 3.2);
    const generation = routine.visit * 16 + emission;
    const age = phase - offset - emission * 3.2;
    const state = seed.userData.grain;
    if (state.generation !== generation) {
      state.generation = generation;
      state.consumed = false;
      if (emission >= 0 && age < 0.65) {
        feeder.hand.set(0, -0.19, 0.03);
        feeder.arms[1].lower.localToWorld(feeder.hand).toArray(state.from);
      }
    }
    state.age = age;
    state.grounded = age >= 0.65;
    seed.visible = emission >= 0 && !state.consumed && age >= 0 && age < 2.4;
    const flight = clamp01(age / 0.65);
    const target = feeder.seedTargets[n];
    const from = state.from;
    // Each grain lands and rests for most of its lifetime. It stays in world
    // space and is never attached to a bird or recycled in midair.
    if (state.grounded) seed.position.fromArray(target);
    else
      seed.position.set(
        from[0] + (target[0] - from[0]) * flight,
        from[1] * (1 - flight) + target[1] * flight + Math.sin(flight * Math.PI) * 0.23,
        from[2] + (target[2] - from[2]) * flight,
      );
    seed.scale.set(0.018, 0.009, 0.026).multiplyScalar(1 - smooth01((age - 2.1) / 0.3));
  });
}

function nearbyGrain(d, animal) {
  const food = d.animalFeeder;
  if (!food?.grain.visible || animal.habitat?.kind !== 'ground') return null;
  let target = null,
    nearest = 0.43;
  for (const seed of food.seeds) {
    if (!seed.visible || !seed.userData.grain.grounded) continue;
    const gap = distance(animal.root.position, seed.position);
    if (gap < nearest) {
      target = seed;
      nearest = gap;
    }
  }
  return target;
}

const beakTip = new Vector3();
function eatGrain(animal) {
  if (animal.peck < 0.2) animal.grainPeckDone = false;
  const seed = animal.grainTarget;
  if (!seed?.visible || animal.peck <= 0.8 || animal.grainPeckDone) return;
  beakTip.set(0, 0, 0.0375);
  animal.beak.localToWorld(beakTip);
  if (distance(beakTip, seed.position) > 0.12 || Math.abs(beakTip.y - seed.position.y) > 0.065)
    return;
  seed.userData.grain.consumed = true;
  seed.visible = false;
  animal.grainPeckDone = true;
}

function updateGround(d, animal, time, dt, profile) {
  const { path, root, wild } = animal;
  if (wild) {
    const cycle = profile.paved ? 150 : 115;
    const visit = Math.floor(time / cycle);
    const phase = (time % cycle) - (8 + hash01(visit + animal.seed) * 40);
    const stay = helmetStay(animal, dt);
    root.visible = stay > 0 || (phase >= 0 && phase < 42);
    root.scale.setScalar(Math.max(stay, Math.min(smooth01(phase / 2), smooth01((42 - phase) / 2))));
    if (!root.visible) return;
  }
  const threat = animal.encounter || animal.chaseRoute ? null : threatNear(d, animal, profile);
  const food = d.animalFeeder;
  const feeding =
    !wild &&
    !animal.companion &&
    !animal.townsfolk &&
    food?.active &&
    Math.hypot(root.position.x - food.habitat.point[0], root.position.z - food.habitat.point[2]) <
      1.65;
  const encounter = animal.encounter;
  const pursuing = encounter?.predator === animal;
  const focus =
    threat?.position ??
    (encounter
      ? pursuing
        ? encounter.bird
          ? encounter.goal
          : encounter.prey.root.position
        : encounter.predator.root.position
      : time < (animal.escapeUntil ?? 0)
        ? animal.escapeFrom
        : null);
  if (threat) {
    animal.state = wild ? 'retreating' : 'alert';
    animal.rest = Math.max(animal.rest, 1.5);
    if (wild && animal.roaming?.activeLeg == null) {
      const toward =
        Math.sin(animal.pose.heading) * (threat.position.x - root.position.x) +
        Math.cos(animal.pose.heading) * (threat.position.z - root.position.z);
      animal.direction = toward > 0 ? -1 : 1;
      if (!animal.motion && !animal.roaming?.legs.length)
        animal.progress += dt * animal.speed * 2 * animal.direction;
    }
    root.rotation.y = Math.atan2(
      threat.position.x - root.position.x,
      threat.position.z - root.position.z,
    );
  } else if (encounter) {
    animal.state = pursuing ? 'chasing' : 'fleeing';
    animal.rest = 0;
  } else if (feeding) animal.state = 'feeding';
  else if (animal.rest > 0) {
    animal.rest -= dt;
    animal.state = animal.idle;
  } else {
    animal.state = 'walking';
    if (!animal.motion && !animal.roaming?.legs.length)
      animal.progress += dt * animal.speed * animal.direction;
    animal.untilStop -= dt;
    if (animal.untilStop <= 0) {
      animal.rest = TOWN_ANIMALS[animal.species].rest;
      animal.untilStop = 4 + hash01(animal.seed + Math.floor(time)) * 9;
    }
  }
  const pose = walkPose(
    path,
    (((animal.progress % path.total) + path.total) % path.total) / path.total,
    animal.pose,
  );
  if (!animal.motion)
    root.position.set(pose.x, wild ? groundHeight(pose.x, pose.z) + 0.07 : pose.y, pose.z);
  animal.movementSpeed =
    animal.speed * (animal.state === 'chasing' ? 2.2 : animal.state === 'fleeing' ? 2.7 : 1);
  const roams =
    updateAnimalChase(animal, time) || updateAnimalRoaming(animal, time, focus, !pursuing);
  // The pursuer never needs to touch its target. Stop briefly if the gap closes;
  // the prey keeps its own movement and the encounter has a fixed deadline.
  animal.behaviorHold =
    animal.roamingHold ||
    (pursuing &&
      !encounter.bird &&
      distance(root.position, encounter.prey.root.position) <
        animal.radius + encounter.prey.radius + 0.25);
  // Locomotion's heading already faces back along a reversed route; a path pose does not.
  const travel = roams ? animal.motion?.heading : undefined;
  if (travel !== undefined) pose.heading = travel;
  if (!threat || wild)
    root.rotation.y = pose.heading + (travel === undefined && animal.direction < 0 ? Math.PI : 0);
  if (feeding)
    root.rotation.y = Math.atan2(food.habitat.point[0] - pose.x, food.habitat.point[2] - pose.z);
  root.userData.behavior = animal.state;
  animateAnimal(
    animal,
    time + animal.seed,
    animal.state,
    animal.motion
      ? animal.acceptedWalking
      : ['walking', 'retreating', 'chasing', 'fleeing'].includes(animal.state),
  );
}

function startFlight(animal, target, startled = false) {
  const from = animal.root.position.toArray();
  const flight = createBirdFlight(
    from,
    animal.habitat,
    target,
    animal.space,
    animal.speed * (0.8 + hash01(animal.seed + animal.visit * 17) * 0.4),
    (hash01(animal.seed + animal.visit * 31) - 0.5) * 8,
    animal.radius,
  );
  if (!flight) {
    animal.visit++;
    animal.rest = 1;
    return false;
  }
  animal.grainTarget = null;
  animal.flight = flight;
  animal.state = startled ? 'startled' : 'flying';
  return true;
}

function updateBird(d, animal, time, dt, habitats, profile) {
  const { root } = animal;
  if (animal.flight) {
    const f = animal.flight;
    f.elapsed += dt;
    const pose = birdFlightPose(f, f.elapsed);
    root.position.set(pose.x, pose.y, pose.z);
    root.rotation.y = pose.heading;
    animal.body.rotation.x = pose.pitch;
    if (f.elapsed >= f.total) {
      root.position.fromArray(f.to);
      animal.body.rotation.x = 0;
      animal.recent = [animal.habitat, ...(animal.recent ?? [])].slice(0, 2);
      animal.habitat = f.target;
      animal.flight = null;
      animal.rest = f.target.kind === 'air' ? 0 : 4 + hash01(++animal.visit + animal.seed) * 19;
      animal.state = f.target.kind === 'perch' ? 'perching' : 'pecking';
    }
  } else {
    const threat =
      animal.habitat.kind === 'ground' &&
      (animal.encounter?.predator.root ?? threatNear(d, animal, profile));
    const food = d.animalFeeder;
    const feeding = food?.active && animal.habitat.building === food.habitat.building;
    animal.rest -= dt;
    if (feeding && hash01(animal.seed + animal.visit * 19) < 0.45)
      animal.rest = Math.max(0.5, animal.rest);
    if (animal.rest <= 0 || threat) {
      let candidates = habitats.filter((h) => h !== animal.habitat && !animal.recent?.includes(h));
      if (!candidates.length) candidates = habitats.filter((h) => h !== animal.habitat);
      // Prefer nearby destinations and give open public spaces regular visits;
      // a large late-era power network must not overwhelm the ground habitats.
      const local = candidates.filter(
        (h) => Math.hypot(h.point[0] - root.position.x, h.point[2] - root.position.z) < 30,
      );
      // Occasionally cross districts instead of staying around the same square.
      if (local.length && hash01(animal.seed + animal.visit * 37) < 0.7) candidates = local;
      const quiet = candidates.filter(
        (h) =>
          !(d.animals ?? []).some(
            (other) =>
              other !== animal &&
              flyingAnimal(other.species) &&
              Math.hypot(other.root.position.x - h.point[0], other.root.position.z - h.point[2]) <
                3,
          ),
      );
      if (quiet.length) candidates = quiet;
      const ground = candidates.filter((h) => h.kind === 'ground');
      if (!threat && ground.length && hash01(animal.seed + animal.visit * 13) < 0.65)
        candidates = ground;
      if (threat)
        candidates = candidates.filter(
          (h) =>
            h.kind === 'perch' ||
            Math.hypot(h.point[0] - root.position.x, h.point[2] - root.position.z) > 4,
        );
      let target =
        food?.active &&
        !threat &&
        !feeding &&
        distance(root.position, food.root.position) < 20 &&
        hash01(animal.seed + animal.visit * 23) < 0.6
          ? habitats.find((h) => h.building === food.habitat.building)
          : candidates[Math.floor(hash01(animal.seed + ++animal.visit) * candidates.length)];
      target ??= {
        kind: 'air',
        point: [root.position.x - 8, animal.space.ceiling, root.position.z + 6],
      };
      startFlight(animal, target, !!threat);
    } else {
      animal.state = animal.habitat.kind === 'perch' ? 'perching' : feeding ? 'feeding' : 'pecking';
      // Keep the aim through the whole peck, even after the grain is eaten.
      // Retargeting while the head is down makes the beak sweep sideways.
      if (!animal.grainTarget || animal.peck < 0.2) animal.grainTarget = nearbyGrain(d, animal);
      if (animal.grainTarget)
        root.rotation.y = Math.atan2(
          animal.grainTarget.position.x - root.position.x,
          animal.grainTarget.position.z - root.position.z,
        );
      else root.rotation.y += Math.sin(time + animal.seed) * dt * 0.3;
    }
  }
  if (animal.shadow) animal.shadow.visible = !animal.flight && animal.habitat.kind === 'ground';
  root.userData.behavior = animal.state;
  animateAnimal(animal, time + animal.seed, animal.state, !!animal.flight);
  eatGrain(animal);
}

// A deferred rebuild fills the animal state on a stage: an object that reads
// everything else (models, navigation, clock) from the live diorama but holds its
// own world, cast and motions, so the village keeps its current animals until the
// stage commits in one step. The motion closures keep reading the stage, so a
// commit points its world and actors at the live ones.
const ANIMAL_STATE = [
  'animals',
  'animalFeeder',
  'animalHabitats',
  'animalSpace',
  'animalNavigation',
  'animalRoutes',
  'animalMotion',
  'animalBehavior',
];
function animalStage(d) {
  return Object.assign(Object.create(d), {
    world: new Group(),
    habitatWorld: d.world,
    animals: [],
    actors: [],
    motions: [],
    animalFeeder: null,
    retainedActors: null,
    retainedAnimals: null,
  });
}
function commitAnimalStage(d, stage) {
  if (d.animalFeeder) {
    d.clearGroup(d.animalFeeder.root);
    d.clearGroup(d.animalFeeder.grain);
    d.actors = d.actors.filter((a) => a.root !== d.animalFeeder.root);
  }
  d.world.add(...stage.world.children);
  stage.world = d.world;
  for (const animal of stage.animals) d.world.add(animal.root);
  d.actors.push(...stage.actors);
  stage.actors = d.actors;
  for (const key of ANIMAL_STATE) d[key] = stage[key];
  d.retainedAnimals = null;
  d.motions.push(stage.animalMotion);
}

// A bounded, disposable runtime on the diorama clock. Rebuilding the village
// replaces the cast and prepared routes; no timers, persistence or rewards.
export function addTownAnimals(d, town, preparedSpace) {
  if (!population(town) && !town.buildings.farm) {
    d.animals = [];
    d.animalBehavior = null;
    return;
  }
  if (d.deferLife && !preparedSpace) {
    d.cancelAnimalWork?.();
    const generation = d.generation;
    const builder = AnimalSpaceBuilder(d);
    function* prepare() {
      let next;
      do {
        next = builder.next();
        if (!next.done) yield;
      } while (!next.done);
      if (generation !== d.generation) return;
      const stage = animalStage(d);
      let committed = false;
      try {
        yield* populateAnimals(stage, town, next.value);
        if (generation !== d.generation) return;
        const retained =
          d.retainedAnimals ?? new Map((d.animals ?? []).map((a) => [animalKey(a), a]));
        stage.animals = adoptRetainedAnimals(d, stage.animals, retained, stage.animalSpace);
        stage.animalBehavior = createAnimalBehavior(
          stage.animals,
          stage.navigation,
          stage.animalSpace,
          stage.elapsed,
        );
        commitAnimalStage(d, stage);
        committed = true;
        dressSpaceHelmet(d, d.helmetTown ?? town, { animate: d.animateCostumes, rebuild: false });
      } finally {
        if (!committed) d.clearGroup(stage.world);
      }
      // The new animals are drawn as instances from here on, even if this pause is cancelled.
      try {
        yield;
      } finally {
        if (generation === d.generation) d.rebuildActors();
      }
      renderSoon(d);
    }
    d.cancelAnimalWork = scheduleWork(timedSteps('animals', prepare()), {
      budget: 8,
      isCurrent: () => generation === d.generation,
    });
    return;
  }
  finishWork(populateAnimals(d, town, preparedSpace));
  dressSpaceHelmet(d, d.helmetTown ?? town, { animate: d.animateCostumes, rebuild: false });
}
function* populateAnimals(d, town, preparedSpace) {
  const oldFeeder = d.animalFeeder;
  if (oldFeeder) {
    d.actors = d.actors.filter((actor) => actor.root !== oldFeeder.root);
    d.clearGroup(oldFeeder.root);
    d.clearGroup(oldFeeder.grain);
  }
  d.animals = [];
  d.animalFeeder = null;
  d.animalHabitats = [];
  d.animalSpace = preparedSpace ?? animalSpace(d);
  const nav = (d.animalNavigation = animalNavigation(d.navigation, d.animalSpace));
  const previousRoutes = d.animalRoutes;
  const routes = (d.animalRoutes = new Map());
  const route = (key, radius, plan, height = 1) =>
    keptRoute(previousRoutes, routes, key, nav, radius, plan, height);
  if (!population(town) && !town.buildings.farm) return;
  const profile = eraEvolution(town.era);
  const fauna = townFauna(profile);
  const graph = routeGraph(town);
  const habitats = yield* prepareHabitats(d, town);
  d.animalHabitats = habitats;
  const strollers = { dog: 4, cat: 17 };
  const tours = {
    dog: ['home', 'saloon', 'farm', 'shop'],
    cat: ['home', 'park', 'shop', 'farm'],
  };
  for (const species of Object.keys(strollers)) {
    if (!population(town)) continue;
    const ids = tours[species].filter((id) => town.buildings[id]);
    const { radius, height = 1 } = TOWN_ANIMALS[species];
    let path =
      ids.length > 1
        ? yield* route(
            `street:${species}:${ids}`,
            radius,
            () => streetRoute(nav, graph, ids, radius, height),
            height,
          )
        : null;
    if (!path?.total) {
      const [x, z] = plotStreet(ids[0] ?? 'home');
      path = yield* route(
        `yard:${species}:${ids[0] ?? 'home'}`,
        radius,
        function* () {
          return groundRoute(
            nav,
            [
              [x - 2, z + 0.6],
              [x + 2, z + 0.6],
              [x - 2, z + 0.6],
            ],
            radius,
            height,
          );
        },
        height,
      );
    }
    addGroundAnimal(d, species, path, strollers[species]);
    yield;
  }
  if (town.buildings.farm)
    for (let n = 0; n < 3; n++) {
      const points = [
        [-2, 2.8],
        [-1, 3.1],
        [1.8, 3.15],
        [2.3, 3.55],
        [-1.8, 3.7],
        [-2, 2.8],
      ].map(([x, z]) => atPlot('farm', x, z + n * 0.13));
      const path = yield* route(`hen:${n}`, TOWN_ANIMALS.hen.radius, function* () {
        return groundRoute(nav, points, TOWN_ANIMALS.hen.radius);
      });
      addGroundAnimal(d, 'hen', path, 30 + n * 11);
      yield;
    }
  const ground = habitats.filter((h) => h.kind === 'ground');
  const starts = spreadHabitats(ground, 18, 0);
  const preparedBirdSites = new Map();
  let birdIndex = 0;
  for (const definition of fauna.birds) {
    const { species, seed } = definition;
    const count = birdPopulation(definition, ground);
    for (let n = 0; n < Math.min(count, ground.length + 1); n++, birdIndex++) {
      if (!ground.length) break;
      const siteKey = `${birdIndex % 3}:${TOWN_ANIMALS[species].radius}`;
      let sites = preparedBirdSites.get(siteKey);
      if (!sites) {
        // Each landing search and arc below probes real geometry: pause between them, so
        // a town full of habitats never holds up a camera drag (issue #54).
        sites = [];
        for (const h of habitats) {
          if (h.kind === 'perch') {
            sites.push(h);
            continue;
          }
          for (const offset of [-0.8, 0.3, 1.2]) {
            const point = landingPoint(d, nav, [
              h.point[0] + ((birdIndex % 3) - 1) * 0.9,
              h.point[1],
              h.point[2] + offset,
            ]);
            if (point) sites.push({ ...h, point });
            yield;
          }
        }
        for (const site of sites) {
          if (!site.approaches)
            site.approaches = yield* birdApproachSteps(
              d.animalSpace,
              site.point,
              TOWN_ANIMALS[species].radius,
            );
          yield;
        }
        preparedBirdSites.set(siteKey, sites);
      }
      const groundSites = sites.filter((h) => h.kind === 'ground');
      const initial = starts[birdIndex % starts.length];
      const habitat = groundSites.find((h) => h.building === initial?.building) ?? groundSites[0];
      if (!habitat) continue;
      const model = animalModel(d, species, n);
      model.root.position.fromArray(habitat.point);
      const animal = {
        ...model,
        ...TOWN_ANIMALS[species],
        habitat,
        habitats: sites,
        space: d.animalSpace,
        rest: 7 + n * 4,
        seed: seed + n * 7,
        visit: 0,
        state: 'pecking',
      };
      model.root.visible = false;
      d.animals.push(animal);
      if (n === 2) {
        animal.root.position.add(new Vector3(-12, d.animalSpace.ceiling, 3));
        if (!startFlight(animal, habitat)) animal.root.position.fromArray(habitat.point);
      }
      yield;
    }
  }
  d.animalFeeder = population(town)
    ? addFeeder(
        d,
        habitats.find((h) => h.feeding),
        nav,
        town.era,
      )
    : null;
  yield;
  const edge =
    Math.max(
      23,
      ...Object.entries(PLOTS)
        .filter(([id, [x]]) => town.buildings[id] && x > -28 && x < 20)
        .map(([, [, z]]) => z),
    ) + 6;
  for (const [n, species] of ['fox', 'raccoon'].entries()) {
    const area = EXTERIOR_HABITATS[species];
    const { radius } = TOWN_ANIMALS[species];
    const seed = 91 + n * 43;
    const path = yield* route(`exterior:${area.id}:${species}`, radius, () =>
      monumentRoute(nav, area, radius, 1, seed),
    );
    addGroundAnimal(d, species, path, seed, { wild: true, exteriorHabitat: species });
    yield;
  }
  // A fixed, small garden cast. Routes are planned with body height and real
  // scenery once, then retained across unchanged building updates.
  for (const species of fauna.garden) {
    const { radius, height, seed } = TOWN_ANIMALS[species];
    const exterior = EXTERIOR_HABITATS[species];
    if (exterior) {
      const path = yield* route(
        `exterior:${exterior.id}:${species}`,
        radius,
        () => monumentRoute(nav, exterior, radius, height, seed),
        height,
      );
      addGroundAnimal(d, species, path, seed, { wild: true, exteriorHabitat: species });
      yield;
      continue;
    }
    let points;
    const { riverbank, home } = TOWN_ANIMALS[species];
    if (Number.isFinite(riverbank)) {
      points = [0, 2, 5, 7, 5, 2, 0].map((offset, i) => {
        const z = edge + riverbank + offset;
        // Each stretch keeps its own lane, a little further from the water.
        const lane = 2.5 + (riverbank % 3) * 0.9;
        return [riverCenterX(z) - RIVER.bankWidth - lane - (i % 2) * 0.4, z];
      });
    } else {
      // The southern hills rise above the planner's flat walking plane. Use
      // the open verge of the old-town clearing so these small visits have a
      // complete route through the actual rendered landscape.
      const [x, z] = home ?? [-22, 25];
      points = [
        [x, z],
        [x + 2, z + 0.8],
        [x + 1.5, z + 2],
        [x - 0.8, z + 1.5],
        [x, z],
      ];
    }
    const path = yield* route(
      `garden:${species}:${points}`,
      radius,
      function* () {
        return groundRoute(nav, points, radius, height);
      },
      height,
    );
    addGroundAnimal(d, species, path, seed, { wild: true });
    yield;
  }
  if (fauna.companions) {
    const { species, mode } = fauna.companions;
    const { radius, height } = TOWN_ANIMALS[species];
    for (const neighborhood of COMPANION_NEIGHBORHOODS) {
      let path;
      if (mode === 'street') {
        let ids = neighborhood.streets.filter((id) => town.buildings[id]);
        if (ids.length < 2) ids = COMPANION_STREET_FALLBACK.filter((id) => town.buildings[id]);
        path = yield* route(
          `companion:${species}:${neighborhood.id}:${ids}`,
          radius,
          () => streetRoute(nav, graph, ids, radius, height),
          height,
        );
      } else {
        for (const garden of neighborhood.gardens) {
          if (!town.buildings[garden.building]) continue;
          path = yield* route(
            `companion:${species}:${neighborhood.id}:${garden.building}`,
            radius,
            function* () {
              return groundRoute(
                nav,
                garden.points.map(([x, z]) => atPlot(garden.building, x, z)),
                radius,
                height,
              );
            },
            height,
          );
          if (path?.total) break;
        }
      }
      addGroundAnimal(d, species, path, neighborhood.seed, { neighborhood: neighborhood.id });
      yield;
    }
  }
  // The wandering pair stroll the Old Town sidewalks that Willowkin neighbors walk, at a
  // Willowkin's height under awnings and signs. They are cast whenever their find is out;
  // `placeWanderers` hides them while they are on the Moon.
  if (hiddenFindOut(town, WANDERERS) && population(town)) {
    const { radius, height } = TOWN_ANIMALS[WANDERERS];
    let ids = COMPANION_NEIGHBORHOODS[0].streets.filter((id) => town.buildings[id]);
    if (ids.length < 2) ids = COMPANION_STREET_FALLBACK.filter((id) => town.buildings[id]);
    const path = yield* route(
      `street:${WANDERERS}:${ids}`,
      radius,
      () => streetRoute(nav, graph, ids, radius, height),
      height,
    );
    addGroundAnimal(d, WANDERERS, path, 61);
    yield;
  }
  for (const { area, species, seed, wild = false } of monumentCast(town, fauna)) {
    const { radius, height } = TOWN_ANIMALS[species];
    const path = yield* route(
      `monument:${area.id}:${species}:${seed}`,
      radius,
      () => monumentRoute(nav, area, radius, height, seed),
      height,
    );
    addGroundAnimal(d, species, path, seed, { wild, monumentSite: area.id });
    yield;
  }
  yield* prepareAnimalRoaming(d);
  for (const animal of d.animals) animal.root.visible = true;
  if (d.retainedAnimals) {
    d.animals = adoptRetainedAnimals(d, d.animals, d.retainedAnimals, d.animalSpace);
    for (const animal of d.animals) if (animal.root.parent !== d.world) d.world.add(animal.root);
    d.retainedAnimals = null;
  }
  for (const animal of d.animals) {
    animal.space = d.animalSpace;
    if (!flyingAnimal(animal.species))
      animal.clearance = (from, to, radius) =>
        d.animalSpace.segment(from, to, radius, animal.height ?? 0.6);
  }
  let previous = d.elapsed ?? 0;
  d.animalBehavior = createAnimalBehavior(d.animals, d.navigation, d.animalSpace, previous);
  let initialized = false;
  const update = (time) => {
    if (initialized && time === previous) return;
    initialized = true;
    const dt = Math.max(0, Math.min(0.5, time - previous));
    previous = time;
    updateAnimalBehavior(d.animalBehavior, time);
    updateFeeder(d.animalFeeder, time);
    for (const animal of d.animals) {
      if (animal.dressing) updateDressing(d, animal, time);
      if (flyingAnimal(animal.species)) updateBird(d, animal, time, dt, animal.habitats, profile);
      else updateGround(d, animal, time, dt, profile);
    }
  };
  update(previous);
  d.animalMotion = update;
  d.motions.push(update);
}
