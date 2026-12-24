import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { MeshBasicMaterial, PerspectiveCamera, Scene, Vector3 } from 'three';
import { reactive } from 'vue';
import TownScene from '../src/components/town/TownScene.vue';
import { TownDiorama } from '../src/game/town/TownDiorama';
import { TownActors } from '../src/game/town/TownActors';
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
  ({ unmount } = mountComponent(Valley, props, { pinia }));
  await settle();
  Object.assign(props, {
    town: { ...town, buildings: { ...town.buildings, railDepot: 1 } },
    construction: { id: 'railDepot', serial: 1, instant: false, keepCamera: false },
    presentation: TOWN_PRESENTATIONS['railway-opening'],
  });
  await vi.waitFor(() => expect(events).toContain('ready'), { timeout: 4000 });
  const close = () => {
    d.setPresentation(null);
    updateEventCamera(d);
    d.elapsed += 2;
    updateEventCamera(d);
  };
  return { d, events, close };
}

it('opens the railway of a station built in the same change', async () => {
  const { d, events, close } = await openStation();
  expect(events).toEqual(['ready']);
  expect(d.town.buildings.railDepot).toBe(1);
  d.presentationFrame(16);
  expect(d.presentation.effect.railParts.length).toBeGreaterThan(0);
  expect(d.presentation.effect.railParts.every(({ part }) => part.visible)).toBe(true);
  expect(d.controls.enabled).toBe(false);
  close();
  expect(d.controls.enabled).toBe(true);
}, 20000);

it('gives the camera back and still tells the story when an opening cannot be drawn', async () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(TownRailwayOpening.prototype, 'frame').mockImplementation(() => {
    throw new Error('No tunnel');
  });
  const { d, events, close } = await openStation();
  expect(events).toEqual(['unavailable', 'ready']);
  expect(warned).toHaveBeenCalled();
  close();
  expect(d.eventCamera).toBeNull();
  expect(d.controls.enabled).toBe(true);
}, 20000);
