import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { Color, MeshBasicMaterial, PerspectiveCamera, Scene, Shape, Vector3 } from 'three';
import { h, reactive, ref } from 'vue';
import TownScene from '../src/components/town/TownScene.vue';
import { TownDiorama } from '../src/game/town/TownDiorama';
import { TownActors } from '../src/game/town/TownActors';
import { TownPresentation } from '../src/game/town/TownPresentation';
import { TownRailwayOpening } from '../src/game/town/TownRailwayOpening';
import { TownStatics } from '../src/game/town/TownStatics';
import { TownUpgradeGlow } from '../src/game/town/TownUpgradeGlow';
import { createTownGeometries } from '../src/game/town/TownGeometries';
import { updateEventCamera } from '../src/game/town/TownEventCamera';
import { BUILDINGS, createTown } from '../src/data/town';
import { TOWN_PRESENTATIONS } from '../src/data/townPresentations';
import { clientComponent, mountComponent, settle } from './helpers/componentMount';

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

// The real valley without a WebGL renderer.
function valley(town) {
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
  for (const method of ['setCoachPlot', 'setMotion', 'setPaused', 'dispose']) d[method] = () => {};
  d.camera.position.set(20, 30, 50);
  d.actorRenderer = new TownActors(d.scene);
  d.buildingRenderer = new TownStatics(d.scene);
  d.upgradeGlow = new TownUpgradeGlow(d.scene);
  d.update(town, Object.fromEntries(BUILDINGS.map((b) => [b.id, b.shortName])));
  return d;
}
async function openStation() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const town = createTown();
  town.era = 'river-rail';
  const d = valley(town);
  const events = [];
  const props = reactive({
    active: true,
    town,
    nextLevel: 1,
    construction: null,
    presentation: null,
    onPresentationReady: () => events.push('ready'),
    onPresentationUnavailable: () => events.push('unavailable'),
  });
  const Valley = clientComponent(TownScene, SCENE, '<p></p>', (state) => (state.scene = d));
  const map = ref(null);
  const Shell = { setup: () => () => h(Valley, { ...props, ref: map }) };
  ({ unmount } = mountComponent(Shell, {}, { pinia }));
  await settle();
  Object.assign(props, {
    town: { ...town, buildings: { ...town.buildings, railDepot: 1 } },
    construction: { id: 'railDepot', serial: 1, instant: false, keepCamera: false },
    presentation: TOWN_PRESENTATIONS['railway-opening'],
  });
  await vi.waitFor(() => expect(events).toContain('ready'), { timeout: 4000 });
  return { d, events, props, map };
}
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
  'gives the camera back and still tells the story when its %s fails',
  async (moment) => {
    const warned = quiet();
    if (moment === 'setup')
      vi.spyOn(TownRailwayOpening.prototype, 'frame').mockImplementation(failing);
    if (moment === 'first frame')
      vi.spyOn(TownPresentation.prototype, 'frame').mockImplementation(failing);
    const { d, events, map } = await openStation();
    if (moment === 'later frame') {
      expect(events).toEqual(['ready']);
      vi.spyOn(TownRailwayOpening.prototype, 'frame').mockImplementation(failing);
      map.value.presentationFrame(3);
    }
    // The captions go on without the scene, which is not tried again.
    map.value.presentationFrame(4);
    expect(events.filter((event) => event === 'unavailable')).toHaveLength(1);
    expect(events).toContain('ready');
    expect(warned).toHaveBeenCalledOnce();
    expect(d.presentation).toBeNull();
    expect(d.railwayOpening ?? null).toBeNull();
    expect(d.scene.children.some(({ name }) => name === 'Railway opening construction')).toBe(
      false,
    );
    flyBack(d);
    freeCamera(d);
  },
  20000,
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
  vi.spyOn(TownRailwayOpening.prototype, 'frame').mockImplementation(failing);
  grow(props);
  await vi.waitFor(() => expect(events).toContain('unavailable'), { timeout: 4000 });
  flyBack(d);
  freeCamera(d);
}, 20000);

it('returns to the player’s view when a scene starts during the flight back', async () => {
  const { d, props } = await openStation();
  const view = d.eventCamera.position.clone();
  d.presentationFrame(8);
  props.presentation = null;
  await vi.waitFor(() => expect(d.eventCamera.returning).toBe(true), { timeout: 4000 });
  d.elapsed += 0.5;
  updateEventCamera(d);
  d.setPresentation(TOWN_PRESENTATIONS['three-star-celebration']);
  flyBack(d);
  d.presentationFrame(2);
  expect(d.controls.enabled).toBe(false);
  d.setPresentation(null);
  flyBack(d);
  freeCamera(d);
  expect(d.camera.position.distanceTo(view)).toBeLessThan(0.001);
}, 20000);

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
  const { d, props } = await openStation();
  props.presentation = null;
  await settle();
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
  props.presentation = TOWN_PRESENTATIONS['three-star-celebration'];
  await vi.waitFor(() => expect(changeTown).toHaveBeenCalled(), { timeout: 4000 });
  expect(changeTown.mock.lastCall[4]).toMatchObject({ instant: true, keepCamera: true });
}, 20000);
