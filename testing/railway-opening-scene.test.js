import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { Color, Group, MeshBasicMaterial, PerspectiveCamera, Scene, Shape, Vector3 } from 'three';
import { h, reactive, ref, toRaw } from 'vue';
import TownScene from '../src/components/town/TownScene.vue';
import { TownCompletionFireworks } from '../src/game/town/TownCompletionFireworks';
import { TownDiorama } from '../src/game/town/TownDiorama';
import { TownActors } from '../src/game/town/TownActors';
import { TownPresentation } from '../src/game/town/TownPresentation';
import { TownRailwayOpening } from '../src/game/town/TownRailwayOpening';
import { TownMonumentUnveiling } from '../src/game/town/TownMonumentUnveiling';
import { RAID_DURATION, TownRaid } from '../src/game/town/TownActivity';
import { TownEraIncident } from '../src/game/town/TownEraIncident';
import { TownStatics } from '../src/game/town/TownStatics';
import { TownUpgradeGlow } from '../src/game/town/TownUpgradeGlow';
import { createTownGeometries } from '../src/game/town/TownGeometries';
import { updateEventCamera } from '../src/game/town/TownEventCamera';
import { BUILDINGS, createTown } from '../src/data/town';
import { TOWN_PRESENTATIONS } from '../src/data/townPresentations';
import { buildEffect } from '../src/game/town/TownEffect';
import { clientComponent, mountComponent, settle } from './helpers/componentMount';

// A map that opens for itself, as after a lost graphics context, gets the scene made here.
const opened = vi.hoisted(() => ({ make: null }));
vi.mock('../src/game/town/TownDiorama', async (importOriginal) => {
  const module = await importOriginal();
  function Opened(canvas, options) {
    return opened.make(options);
  }
  Opened.prototype = module.TownDiorama.prototype;
  return { ...module, TownDiorama: Opened };
});

// The station and its opening reach the scene in one change, as they do in play. A new
// station changes the roads, so its rebuild is normally prepared over the next frames.
const SCENE = 'src/components/town/TownScene.vue';
let unmount;
beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('requestAnimationFrame', (frame) => setTimeout(() => frame(performance.now())));
  vi.stubGlobal('cancelAnimationFrame', (id) => clearTimeout(id));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  unmount?.();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// The real valley without a WebGL renderer. An `empty` one has no buildings or streets, for
// checks of its camera only: building the town takes most of the time of a test.
function valley(town, empty = false) {
  const d = Object.create(TownDiorama.prototype);
  Object.assign(d, {
    scene: new Scene(),
    geometries: createTownGeometries(),
    materials: new Map(),
    contactShadowMaterial: new MeshBasicMaterial(),
    elapsed: 0,
    sign: () => {},
    render: () => {},
    drawFrame: () => {},
    renderer: { shadowMap: {} },
    frameCache: { valid: true },
    camera: new PerspectiveCamera(45, 1.44, 0.1, 500),
    controls: { target: new Vector3(0, 0.7, 0), enabled: true, update() {} },
    motionEnabled: true,
  });
  for (const method of ['setHud', 'setAvailable', 'setUpgradeable', 'setLabelActions', 'select'])
    d[method] = () => {};
  for (const method of ['setCoachPlot', 'setMotion', 'setPaused', 'resize', 'dispose'])
    d[method] = () => {};
  d.camera.position.set(20, 30, 50);
  d.actorRenderer = new TownActors(d.scene);
  d.buildingRenderer = new TownStatics(d.scene);
  d.upgradeGlow = new TownUpgradeGlow(d.scene);
  if (empty) {
    Object.assign(d, { town, world: new Group(), staticScenery: { entries: new Map() } });
    d.changeTown = (next) => (d.town = next);
    d.plotsPending = () => false;
    d.beginConstructionCue = () => {};
  } else d.update(town, Object.fromEntries(BUILDINGS.map((b) => [b.id, b.shortName])));
  return d;
}
// Mounts the real scene component over the valley.
async function openValley(town, empty) {
  const pinia = createPinia();
  setActivePinia(pinia);
  const d = valley(town, empty);
  const events = [];
  const props = reactive({
    active: true,
    town,
    nextLevel: 1,
    construction: null,
    presentation: null,
    raid: null,
    onPresentationReady: () => events.push('ready'),
    onPresentationUnavailable: () => events.push('unavailable'),
  });
  const Valley = clientComponent(TownScene, SCENE, '<p></p>', (state) => (state.scene = d));
  const map = ref(null);
  const Shell = { setup: () => () => h(Valley, { ...props, ref: map }) };
  ({ unmount } = mountComponent(Shell, {}, { pinia }));
  await settle();
  if (empty) {
    // In play the town is drawn before any scene, so a scene starts in the same tick.
    const drawn = vi.spyOn(d, 'changeTown');
    props.nextLevel = 2;
    await vi.waitFor(() => expect(drawn).toHaveBeenCalled(), { timeout: 4000 });
    await settle();
    drawn.mockRestore();
  }
  return { d, events, props, map };
}
async function openStation() {
  const town = createTown();
  town.era = 'river-rail';
  const scene = await openValley(town);
  const { events, props } = scene;
  Object.assign(props, {
    town: { ...town, buildings: { ...town.buildings, railDepot: 1 } },
    construction: { id: 'railDepot', serial: 1, instant: false, keepCamera: false },
    presentation: TOWN_PRESENTATIONS['railway-opening'],
  });
  await vi.waitFor(() => expect(events).toContain('ready'), { timeout: 4000 });
  return scene;
}
const CELEBRATION = TOWN_PRESENTATIONS['three-star-celebration'];
async function openCelebration() {
  const scene = await openValley(createTown(), true);
  const view = scene.d.camera.position.clone();
  scene.props.presentation = CELEBRATION;
  await vi.waitFor(() => expect(scene.events).toContain('ready'), { timeout: 4000 });
  return { ...scene, view };
}
const RAID = { id: 'raid', kind: 'bandits', targets: ['bank'], gangSize: 1, sheriffLevel: 0 };
// Ends the presentation as the village does, then lets the camera fly back.
async function close({ d, props }) {
  props.presentation = null;
  await vi.waitFor(() => expect(d.eventCamera?.returning ?? true).toBe(true), { timeout: 4000 });
  flyBack(d);
}
function flyBack(d) {
  updateEventCamera(d);
  d.elapsed += 2;
  updateEventCamera(d);
}
const freeCamera = (d) => {
  expect(d.eventCamera).toBeNull();
  expect(d.controls.enabled).toBe(true);
};
// Grows the town with a building beside the railway, which rebuilds the valley.
const grow = (props) =>
  (props.town = { ...props.town, buildings: { ...props.town.buildings, riverPort: 1 } });
const quietly = () => {};
// The camera flies back to the view the player had before any scene.
const returned = (d, view) => {
  flyBack(d);
  freeCamera(d);
  expect(d.camera.position.distanceTo(view)).toBeLessThan(0.001);
};
const failing = () => {
  throw new Error('No tunnel');
};
const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

it('opens the railway of a station built in the same change', async () => {
  const scene = await openStation();
  const { d, events, map } = scene;
  expect(events).toEqual(['ready']);
  expect(d.town.buildings.railDepot).toBe(1);
  map.value.presentationFrame(16);
  expect(d.presentation.effect.railParts.length).toBeGreaterThan(0);
  expect(d.presentation.effect.railParts.every(({ part }) => part.visible)).toBe(true);
  expect(d.controls.enabled).toBe(false);
  await close(scene);
  freeCamera(d);
}, 20000);

it.each(['setup', 'first frame', 'later frame'])(
  'gives the camera back and lets the player continue when its %s fails',
  async (moment) => {
    const warned = quiet();
    if (moment === 'setup')
      vi.spyOn(TownCompletionFireworks.prototype, 'build').mockImplementation(failing);
    if (moment === 'first frame')
      vi.spyOn(TownPresentation.prototype, 'frame').mockImplementation(failing);
    const { d, events, map } = await openCelebration();
    if (moment === 'later frame') {
      expect(events).toEqual(['ready']);
      vi.spyOn(TownCompletionFireworks.prototype, 'frame').mockImplementation(failing);
      map.value.presentationFrame(3);
    }
    // The story goes on without the scene, which is not tried again.
    map.value.presentationFrame(4);
    expect(events.filter((event) => event === 'unavailable')).toHaveLength(1);
    expect(events).toContain('ready');
    expect(warned).toHaveBeenCalledOnce();
    expect(d.presentation).toBeNull();
    expect(d.scene.children.some(({ name }) => name === 'Three-star town square celebration')).toBe(
      false,
    );
    flyBack(d);
    freeCamera(d);
  },
);

it('gives the camera back when the town is rebuilt as its opening closes', async () => {
  const { d, props } = await openStation();
  d.changeTown = (town, labels) => d.update(town, labels);
  grow(props);
  props.presentation = null;
  await vi.waitFor(() => expect(d.town.buildings.riverPort).toBe(1), { timeout: 4000 });
  await settle();
  flyBack(d);
  freeCamera(d);
}, 20000);

it('gives the camera back when the opening cannot restart after a rebuild', async () => {
  quiet();
  const { d, events, props } = await openStation();
  d.changeTown = (town, labels) => d.update(town, labels);
  vi.spyOn(TownRailwayOpening.prototype, 'frame').mockImplementation(failing);
  grow(props);
  await vi.waitFor(() => expect(events).toContain('unavailable'), { timeout: 4000 });
  expect(d.town.buildings.riverPort).toBe(1);
  flyBack(d);
  freeCamera(d);
}, 20000);

it.each(['presentation', 'raid'])(
  'starts a %s where the flight back left the camera and returns to the player’s view',
  async (next) => {
    const { d, map, props, view } = await openCelebration();
    map.value.presentationFrame(8);
    props.presentation = null;
    await vi.waitFor(() => expect(d.eventCamera.returning).toBe(true), { timeout: 4000 });
    d.elapsed += 0.5;
    updateEventCamera(d);
    const left = d.camera.position.clone();
    expect(left.distanceTo(view)).toBeGreaterThan(5);
    if (next === 'raid') d.playRaid(RAID, quietly, quietly);
    else d.setPresentation(CELEBRATION);
    updateEventCamera(d);
    d.presentationFrame(0);
    expect(d.camera.position.distanceTo(left)).toBeLessThan(0.001);
    d.elapsed += 2;
    updateEventCamera(d);
    d.presentationFrame(2);
    expect(d.camera.position.distanceTo(left)).toBeGreaterThan(1);
    expect(d.controls.enabled).toBe(false);
    if (next === 'raid') d.stopRaid();
    else d.setPresentation(null);
    returned(d, view);
  },
);

it('goes on with the same flight when a rebuild puts the presentation back', async () => {
  const { d, view } = await openCelebration();
  d.presentationFrame(0.5);
  const pose = d.camera.position.clone();
  // What a rebuild of the town does to it.
  const { definition } = d.presentation;
  d.presentation.dispose();
  d.presentation = null;
  d.setPresentation(definition);
  d.presentationFrame(0.5);
  expect(d.camera.position.distanceTo(pose)).toBeLessThan(0.001);
  d.setPresentation(null);
  returned(d, view);
});

it('takes a railway opening that fails later out of the town', async () => {
  quiet();
  const { d, events, map } = await openStation();
  expect(d.railwayOpening).toBeTruthy();
  vi.spyOn(TownRailwayOpening.prototype, 'frame').mockImplementation(failing);
  map.value.presentationFrame(3);
  expect(events).toContain('unavailable');
  // Trains run on their own timetable again.
  expect(d.railwayOpening).toBeNull();
  flyBack(d);
  freeCamera(d);
}, 20000);

it('flies on to the next unveiling, which has the same id', () => {
  const d = valley(createTown(), true),
    view = d.camera.position.clone();
  const unveiling = (area) => ({ id: 'monument-unveiling', area, choice: 'headframe', level: 1 });
  for (const method of ['build', 'dispose'])
    vi.spyOn(TownMonumentUnveiling.prototype, method).mockImplementation(() => {});
  const [first, second] = [unveiling('meadow'), unveiling('monument')];
  d.setPresentation(first);
  const flight = d.eventCamera;
  d.setPresentation(first);
  expect(d.eventCamera).toBe(flight);
  d.camera.position.set(1, 20, 3);
  d.setPresentation(second);
  expect(d.presentation.definition).toBe(second);
  // From where the first one left the camera, and home to the player's view.
  expect(d.eventCamera.fromPosition.toArray()).toEqual([1, 20, 3]);
  d.setPresentation(null);
  returned(d, view);
});

it.each(
  ['bandits', 'workshop-fire'].flatMap((kind) => [
    [kind, 'the raid'],
    [kind, 'its cleanup too'],
  ]),
)('gives the camera back when a %s cannot start (failing: %s)', (kind, broken) => {
  const d = valley(createTown(), true),
    view = d.camera.position.clone(),
    before = [...d.scene.children],
    phases = [];
  const logged = vi.spyOn(console, 'error').mockImplementation(quietly);
  quiet();
  const { prototype } = kind === 'bandits' ? TownRaid : TownEraIncident;
  vi.spyOn(prototype, 'update').mockImplementation(failing);
  if (broken !== 'the raid') vi.spyOn(prototype, 'dispose').mockImplementation(failing);
  d.playRaid({ ...RAID, kind }, (phase) => phases.push(phase), quietly);
  expect(logged).toHaveBeenCalledOnce();
  // The story goes on without it.
  expect(phases.at(-1)).toBe('The raid has passed');
  expect(d.raid).toBeNull();
  expect(d.scene.children).toEqual(before);
  returned(d, view);
});

// The raid's figures are drawn from buckets that a rebuild refills.
function figuresDrawn(d) {
  d.scene.updateMatrixWorld();
  d.actorRenderer.update(d.scene);
  return d.actorRenderer.buckets.reduce((sum, { mesh }) => sum + mesh.count, 0);
}
function openRaid(kind = 'bandits') {
  const d = valley(createTown(), true),
    view = d.camera.position.clone(),
    civilian = new Group(),
    phases = [];
  civilian.userData.animated = true;
  d.world.add(civilian);
  d.scene.add(d.world);
  const before = [...d.scene.children];
  Object.assign(d, { pacer: { due: () => true, frameTime: null }, projectVillager: quietly });
  d.projectLabels = quietly;
  d.playRaid({ ...RAID, kind }, (phase) => phases.push(phase), quietly);
  d.tick(1000);
  if (kind === 'bandits') expect(civilian.visible).toBe(false);
  expect(figuresDrawn(d)).toBeGreaterThan(5);
  const over = () => {
    expect(d.raid).toBeNull();
    expect(civilian.visible).toBe(true);
    expect(d.scene.children).toEqual(before);
    expect(figuresDrawn(d)).toBe(0);
    returned(d, view);
  };
  return { d, phases, over };
}
// What else can fail while a raid is taken off the map.
const BROKEN = {
  'its cleanup': (d) => vi.spyOn(d.raid, 'dispose').mockImplementation(failing),
  'the redraw of the villagers': (d) => vi.spyOn(d, 'rebuildActors').mockImplementation(failing),
};
const ENDINGS = {
  'is skipped': (d) => d.stopRaid(),
  'ends by itself': (d) => {
    d.elapsed += RAID_DURATION;
    d.tick(1200);
  },
};
it.each(
  Object.keys(ENDINGS).flatMap((ending) => Object.keys(BROKEN).map((broken) => [ending, broken])),
)('takes a raid that %s off the map when %s fails', (ending, broken) => {
  const warned = quiet();
  const { d, over } = openRaid();
  BROKEN[broken](d);
  ENDINGS[ending](d);
  expect(warned).toHaveBeenCalled();
  over();
});

// Freeing it can fail on a lost context, so by then nothing of it may be on the map.
it.each(['bandits', 'workshop-fire'])(
  'hides a %s that ends by itself before freeing it',
  (kind) => {
    const { d, over } = openRaid(kind);
    const { raid } = d,
      free = raid.dispose.bind(raid),
      seen = [];
    vi.spyOn(raid, 'dispose').mockImplementation(() => {
      seen.push([raid.root.visible, raid.root.parent]);
      free();
    });
    ENDINGS['ends by itself'](d);
    expect(seen[0]).toEqual([false, null]);
    over();
  },
);

it('gives the camera to a presentation that waited for a raid to end by itself', async () => {
  const { d, events, map, props } = await openValley(createTown(), true);
  const view = d.camera.position.clone();
  props.raid = RAID;
  await settle();
  Object.assign(d, { pacer: { due: () => true, frameTime: null }, projectVillager: quietly });
  d.projectLabels = quietly;
  d.tick(1000);
  vi.spyOn(d.raid, 'update').mockReturnValue(true);
  d.tick(1200);
  expect(d.raid).toBeNull();
  expect(d.eventCamera.returning).toBe(true);
  props.raid = null;
  props.presentation = CELEBRATION;
  await vi.waitFor(() => expect(events).toContain('ready'), { timeout: 4000 });
  // The flight back would have ended by now.
  flyBack(d);
  map.value.presentationFrame(2);
  expect(d.controls.enabled).toBe(false);
  props.presentation = null;
  await vi.waitFor(() => expect(d.presentation).toBeNull(), { timeout: 4000 });
  returned(d, view);
});

it('takes half-built construction for a new era back out of the town', () => {
  const d = valley(createTown(), true),
    view = d.camera.position.clone(),
    before = [...d.scene.children];
  vi.spyOn(TownDiorama.prototype, 'rod').mockImplementation(failing);
  expect(() => d.setCinematic(true, { from: 'frontier', to: 'river-rail' })).toThrow('No tunnel');
  expect(d.scene.children).toEqual(before);
  expect(d.cinematic).toBeFalsy();
  returned(d, view);
});

it('hands the camera of a skipped raid to the presentation that waited for it', async () => {
  const { d, events, map, props } = await openValley(createTown(), true);
  const view = d.camera.position.clone();
  props.raid = RAID;
  await settle();
  d.elapsed += 3;
  updateEventCamera(d);
  expect(d.raid).toBeTruthy();
  props.presentation = CELEBRATION;
  props.raid = null;
  await vi.waitFor(() => expect(events).toContain('ready'), { timeout: 4000 });
  expect(d.raid).toBeNull();
  // The flight back would have ended by now, with the presentation still on.
  flyBack(d);
  map.value.presentationFrame(2);
  expect(events).toEqual(['ready']);
  expect(d.controls.enabled).toBe(false);
  props.presentation = null;
  await vi.waitFor(() => expect(d.presentation).toBeNull(), { timeout: 4000 });
  returned(d, view);
});

it('keeps the camera on a raid that waited while the player was away', async () => {
  const { d, props, view } = await openCelebration();
  props.active = false;
  await settle();
  props.presentation = null;
  await settle();
  expect(d.presentation).toBeTruthy();
  Object.assign(props, { active: true, raid: RAID });
  await vi.waitFor(() => expect(d.presentation).toBeNull(), { timeout: 4000 });
  flyBack(d);
  expect(d.raid).toBeTruthy();
  expect(d.controls.enabled).toBe(false);
  props.raid = null;
  await vi.waitFor(() => expect(d.raid).toBeNull(), { timeout: 4000 });
  returned(d, view);
});

it.each([
  ['a presentation', 'an era scene'],
  ['an era scene', 'a presentation'],
])('keeps the camera when %s ends after %s has started', (first, second) => {
  const d = valley(createTown(), true),
    view = d.camera.position.clone();
  const play = (scene, on) =>
    scene === 'a presentation'
      ? d.setPresentation(on ? CELEBRATION : null)
      : d.setCinematic(on, { from: 'frontier', to: 'river-rail' });
  play(first, true);
  play(second, true);
  play(first, false);
  flyBack(d);
  expect(d.eventCamera).toBeTruthy();
  expect(d.controls.enabled).toBe(false);
  play(second, false);
  returned(d, view);
});

it.each([
  ['railway-opening', TOWN_PRESENTATIONS['railway-opening']],
  ['three-star-celebration', TOWN_PRESENTATIONS['three-star-celebration']],
  [
    'monument-unveiling',
    { id: 'monument-unveiling', area: 'meadow', choice: 'headframe', level: 1, grand: true },
  ],
])(
  'takes a half-built %s back out of the town',
  (_, definition) => {
    const town = createTown();
    town.era = 'river-rail';
    town.buildings.railDepot = 1;
    const d = valley(town);
    d.scene.background = new Color('#abcdef');
    const before = [...d.scene.children],
      { background } = d.scene;
    // Dust and stars are built after the main pieces.
    const broken = definition.id === 'three-star-celebration' ? Shape : TownDiorama;
    vi.spyOn(broken.prototype, broken === Shape ? 'closePath' : 'ball').mockImplementation(failing);
    expect(() => d.setPresentation(definition)).toThrow('No tunnel');
    expect(d.scene.children).toEqual(before);
    expect(d.scene.background).toBe(background);
    flyBack(d);
    freeCamera(d);
  },
  20000,
);

it('keeps the camera still for a tapped finish only, also when a presentation hurries it', async () => {
  const { d, props } = await openValley(createTown(), true);
  const changeTown = vi.spyOn(d, 'changeTown').mockImplementation(() => {});
  // Finished from the build list, which may move the camera, then by a tap on the map.
  props.construction = { id: 'riverPort', serial: 2, instant: true, keepCamera: false };
  grow(props);
  await vi.waitFor(() => expect(changeTown).toHaveBeenCalled(), { timeout: 4000 });
  expect(changeTown.mock.lastCall[4]).toMatchObject({ keepCamera: false });
  changeTown.mockClear();
  d.plotsPending = () => true;
  props.construction = { id: 'riverPort', serial: 3, instant: false, keepCamera: true };
  await vi.waitFor(() => expect(changeTown).toHaveBeenCalled(), { timeout: 4000 });
  expect(changeTown.mock.lastCall[4]).toMatchObject({ instant: false, keepCamera: true });
  changeTown.mockClear();
  props.presentation = CELEBRATION;
  await vi.waitFor(() => expect(changeTown).toHaveBeenCalled(), { timeout: 4000 });
  expect(changeTown.mock.lastCall[4]).toMatchObject({ instant: true, keepCamera: true });
});

it.each(['frame', 'news'].flatMap((moment) => Object.keys(BROKEN).map((b) => [moment, b])))(
  'ends a raid whose %s fails, and the map draws on, also when %s fails',
  (moment, broken) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(quietly);
    const warned = quiet();
    const { d, phases, over } = openRaid();
    BROKEN[broken](d);
    if (moment === 'frame') {
      vi.spyOn(d.raid, 'update').mockImplementation(failing);
      d.tick(1100);
    } else {
      vi.spyOn(d.raid, 'updateEvent').mockImplementation(failing);
      d.updateRaid(RAID);
    }
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      expect.objectContaining({ message: 'No tunnel' }),
    );
    expect(warned).toHaveBeenCalledOnce();
    expect(phases.at(-1)).toBe('The raid has passed');
    d.tick(1200);
    over();
  },
);

it('reports why an effect failed, not why its cleanup did', () => {
  const warned = quiet();
  const build = () => {
    throw new Error('No mesh');
  };
  expect(() => buildEffect({ dispose: failing }, build)).toThrow('No mesh');
  expect(warned).toHaveBeenCalledOnce();
});

it('goes from one unveiling straight to the next, though both have the same id', async () => {
  const { d, props } = await openCelebration();
  const next = { ...CELEBRATION };
  props.presentation = next;
  await vi.waitFor(() => expect(d.presentation.definition).toEqual(next));
  await vi.waitFor(() => expect(toRaw(d.presentation.definition)).toBe(next));
});

// The map opens its scenes itself, as in play and after a lost graphics context.
function openMap(given = {}) {
  const made = [],
    events = [];
  opened.make = (options) => {
    const d = valley(createTown(), true);
    for (const method of ['setCovered', 'setLiveVisitors', 'showSkyMoon', 'projectLabels'])
      d[method] = quietly;
    made.push(
      Object.assign(d, {
        options,
        overview: true,
        beginConstructionCue: vi.fn(),
      }),
    );
    return d;
  };
  const pinia = createPinia();
  setActivePinia(pinia);
  const props = reactive({
    active: true,
    town: createTown(),
    nextLevel: 1,
    presentation: null,
    raid: null,
    onRaidPhase: (phase) => events.push(phase),
    onCinematicUnavailable: () => events.push('unavailable'),
    ...given,
  });
  let state;
  const Valley = clientComponent(TownScene, SCENE, '<p></p>', (own) => (state = own));
  const map = ref(null);
  const Shell = { setup: () => () => h(Valley, { ...props, ref: map }) };
  ({ unmount } = mountComponent(Shell, {}, { pinia }));
  return { made, events, props, map, state };
}
const lose = (d) => d.options.onUnavailable(new Error('Context lost'), true);

it('opens the valley without a waiting raid that cannot start', async () => {
  vi.spyOn(console, 'error').mockImplementation(quietly);
  vi.spyOn(TownRaid.prototype, 'update').mockImplementation(failing);
  const { made, events, state } = openMap({ raid: RAID });
  await vi.waitFor(() => expect(state.graphicsReady.value).toBe(true), { timeout: 8000 });
  expect(made).toHaveLength(1);
  expect(events).toEqual(['The raid has passed']);
});

it.each(['opens', 'builds'])(
  'rebuilds a valley whose context is lost while it %s',
  async (moment) => {
    quiet();
    // The hammer waits two frames before the town is rebuilt; the context is lost in between.
    const construction = { id: 'saloon', serial: 1, instant: false, keepCamera: true };
    const { made, events, props, state } = openMap(moment === 'opens' ? { construction } : {});
    if (moment === 'builds') {
      await vi.waitFor(() => expect(state.graphicsReady.value).toBe(true), { timeout: 8000 });
      Object.assign(props, {
        construction,
        town: { ...props.town, buildings: { ...props.town.buildings, saloon: 1 } },
      });
    }
    await vi.waitFor(() => expect(made[0]?.beginConstructionCue).toHaveBeenCalled(), {
      timeout: 8000,
      interval: 1,
    });
    state.eventInset.value = { x: 0, y: 0, width: 10, height: 10, label: 'VIP' };
    lose(made[0]);
    // Nothing stays of what the lost scene drew: an empty inset would swallow taps.
    expect(state.eventInset.value).toBeNull();
    await vi.waitFor(
      () => {
        expect(made).toHaveLength(2);
        expect(state.graphicsReady.value).toBe(true);
      },
      { timeout: 8000 },
    );
    expect(events).not.toContain('unavailable');
  },
  30000,
);

it('rebuilds a valley that loses its context twice in a row, with the player’s view', async () => {
  quiet();
  const { made, events, props, state } = openMap();
  await vi.waitFor(() => expect(state.graphicsReady.value).toBe(true), { timeout: 8000 });
  made[0].camera.position.set(6, 14, 30);
  made[0].overview = false;
  // The frames each update waits for come only after both losses.
  const frames = [];
  vi.stubGlobal('requestAnimationFrame', (frame) => frames.push(frame));
  props.construction = { id: 'saloon', serial: 1, instant: false, keepCamera: true };
  await vi.waitFor(() => expect(made[0].beginConstructionCue).toHaveBeenCalled());
  lose(made[0]);
  await vi.waitFor(() => expect(made[1]?.beginConstructionCue).toHaveBeenCalled(), {
    timeout: 8000,
  });
  lose(made[1]);
  vi.stubGlobal('requestAnimationFrame', (frame) => setTimeout(frame, 0));
  while (frames.length) frames.shift()();
  await vi.waitFor(
    () => {
      expect(made).toHaveLength(3);
      expect(state.graphicsReady.value).toBe(true);
    },
    { timeout: 8000 },
  );
  expect(events).not.toContain('unavailable');
  expect(made[2].camera.position.toArray()).toEqual([6, 14, 30]);
  expect(made[2].overview).toBe(false);
}, 30000);

it.each(['presentation', 'raid'])(
  'returns to the player’s view when the graphics are lost during a %s',
  async (kind) => {
    const { made, props, map } = openMap();
    await vi.waitFor(() => expect(made).toHaveLength(1), { timeout: 8000 });
    const [first] = made;
    props[kind] = kind === 'raid' ? RAID : CELEBRATION;
    first.camera.position.set(5, 12, 30);
    first.controls.target.set(5, 0.7, -3);
    first.overview = false;
    const view = first.camera.position.clone();
    await vi.waitFor(() => expect(first[kind]).toBeTruthy(), { timeout: 8000 });
    first.elapsed = 3;
    updateEventCamera(first);
    if (kind === 'presentation') map.value.presentationFrame(5);
    expect(first.camera.position.distanceTo(view)).toBeGreaterThan(1);
    const shot = first.camera.position.clone();
    // Without a context the lost scene may not be able to free what it holds.
    quiet();
    first.dispose = failing;
    lose(first);
    await vi.waitFor(() => expect(made[1]?.[kind]).toBeTruthy(), { timeout: 8000 });
    const d = made[1];
    if (kind === 'presentation') {
      // The scene goes on from its own shot.
      map.value.presentationFrame(5);
      expect(d.camera.position.distanceTo(shot)).toBeLessThan(0.001);
    }
    props[kind] = null;
    await vi.waitFor(() => expect(d[kind]).toBeFalsy(), { timeout: 8000 });
    returned(d, view);
    expect(d.controls.target.distanceTo(new Vector3(5, 0.7, -3))).toBeLessThan(1e-9);
    expect(d.overview).toBe(false);
  },
  30000,
);
