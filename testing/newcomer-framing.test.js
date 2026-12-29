import { expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { PerspectiveCamera, Vector3 } from 'three';
import { useCampaignStore } from '../src/stores/campaignStore';
import TownScene from '../src/components/town/TownScene.vue';
import { villageTutorial } from '../src/data/guidance';
import { createTown } from '../src/data/town';
import { PLOTS, visiblePlots } from '../src/game/town/TownLayout';
import { CAMERA_MIN_DISTANCE, focusTownPlace, frameTown } from '../src/game/town/TownCamera';
import { createTownControls } from '../src/game/town/TownControls';
import { keepCameraAboveTerrain } from '../src/game/town/TownLandscape';
import { TownDiorama } from '../src/game/town/TownDiorama';
import { projectLabelPositions } from '../src/game/town/TownLabelProjection';
import { townLabelWidth } from '../src/game/town/TownLabelLayout';
import { renderFragment } from './helpers/componentFragments';

// The village map on a phone: the screen less the tab bar.
const PHONES = [
  [320, 503],
  [360, 575],
  [390, 710],
  [412, 667],
];
// Ada's bubble: three lines, its 44 px buttons and the gap under it. A name reaches 22 px
// below its middle.
const BUBBLE = 156,
  NAME = 22;

function shownLabels(town, coachPlot, width, height, coachBubble, hud) {
  let labels;
  const aspect = width / height;
  const d = {
    town,
    coachPlot,
    coachBubble,
    hud,
    overview: true,
    availablePlots: new Set([coachPlot]),
    canvas: { clientWidth: width, clientHeight: height },
    camera: new PerspectiveCamera(aspect < 0.7 ? 62 : aspect < 1.1 ? 48 : 40, aspect, 0.1, 700),
    anchors: visiblePlots(town).map(({ id, position: [x, z] }) => ({
      id,
      width: id === 'mine' ? 160 : townLabelWidth(id),
      position: new Vector3(x, 0.2, z + (id === 'mine' ? 1.65 : 1.85)),
      collection: new Vector3(x, 5, z),
    })),
    controls: {
      minDistance: CAMERA_MIN_DISTANCE,
      maxDistance: 110,
      target: new Vector3(),
      update() {
        d.camera.lookAt(this.target);
        d.camera.updateMatrixWorld();
      },
    },
    onLabels: (value) => (labels = value),
  };
  frameTown(d);
  projectLabelPositions(d);
  return Object.fromEntries(labels.map((label) => [label.id, label]));
}

it.each(PHONES)('shows the building Ada asks for above her bubble at %s × %s', (width, height) => {
  setActivePinia(createPinia());
  const campaign = useCampaignStore();
  campaign.town.coins = 100000;
  const steps = [];
  for (const built of [null, 'well', 'farm', 'home']) {
    if (built) {
      campaign.town.buildings[built] = 1;
      campaign.records[1] = { stars: 1, score: 1 };
    }
    const { plot } = villageTutorial(campaign).target;
    steps.push(plot);
    const labels = shownLabels(campaign.town, plot, width, height);
    expect(labels[plot].visible, `${plot} is named`).toBe(true);
    expect((labels[plot].y * height) / 100 + NAME, `${plot} clears the bubble`).toBeLessThan(
      height - BUBBLE,
    );
    expect(labels.mine.visible, `the mine is named beside ${plot}`).toBe(true);
  }
  expect(steps).toEqual(['well', 'farm', 'home', 'saloon']);
});

// Short maps, where the whole first village does not fit.
it.each([
  [320, 395],
  [375, 453],
  [390, 487],
  [360, 460],
  [320, 465],
  [360, 480],
  [375, 490],
  [375, 500],
  [412, 500],
])('names the building Ada asks for clear of her bubble at %s × %s', (width, height) => {
  const town = createTown();
  for (const plot of ['well', 'farm', 'home', 'saloon']) {
    const label = shownLabels(town, plot, width, height)[plot];
    expect(label.visible, `${plot} is named`).toBe(true);
    expect((label.y * height) / 100 + NAME, `${plot} clears the bubble`).toBeLessThan(
      height - BUBBLE,
    );
    town.buildings[plot] = 1;
  }
});

// French needs four lines on the smallest phones: the bubble on the screen is measured.
it.each([
  [320, 465],
  [320, 503],
  [360, 480],
])('keeps the name clear of a taller bubble at %s × %s', (width, height) => {
  const town = createTown();
  for (const plot of ['well', 'farm', 'home', 'saloon']) {
    const label = shownLabels(town, plot, width, height, () => 166)[plot];
    expect(label.visible, `${plot} is named`).toBe(true);
    expect((label.y * height) / 100 + NAME, `${plot} clears the bubble`).toBeLessThan(height - 176);
    town.buildings[plot] = 1;
  }
});

// A notch, a home indicator and the tab bar leave a phone on its side a very low map. Ada's
// bubble stands at its left there, so the building has the right-hand part to itself.
it.each([
  [844, 209],
  [844, 310],
  [667, 310],
  [667, 230],
  [568, 209],
  [568, 255],
])('names the building beside her bubble on a phone on its side at %s × %s', (width, height) => {
  const bubble = 48 + Math.min(width * 0.46, 380);
  const town = createTown();
  for (const plot of ['well', 'farm', 'home', 'saloon']) {
    const label = shownLabels(town, plot, width, height)[plot];
    expect(label.visible, `${plot} is named`).toBe(true);
    const x = (label.x * width) / 100,
      y = (label.y * height) / 100;
    expect(x - label.width / 2, `${plot} is beside the bubble`).toBeGreaterThan(bubble);
    expect(x + label.width / 2, `${plot} clears a notch`).toBeLessThan(width - 47);
    expect(y, `${plot} is below the header`).toBeGreaterThan(60);
    expect(y, `${plot} is on the map`).toBeLessThan(height - 22);
    town.buildings[plot] = 1;
  }
});

// Newer phones have a wider notch, which the bubble stands beside. The tutorial ends in the
// first era; later towns put other places near the bubble's edge.
it.each([
  [852, 282, 'broadcast', 'bridge'],
  [852, 306, 'tomorrow', 'riverPort'],
  [932, 294, 'motor-age', 'well'],
  [932, 312, 'broadcast', 'stable'],
])('counts a 59 px notch beside her bubble at %s × %s (%s, %s)', (width, height, era, plot) => {
  const town = { ...createTown(), era };
  const left = (hud) => {
    const label = shownLabels(town, plot, width, height, undefined, hud)[plot];
    expect(label.visible).toBe(true);
    // The room the camera keeps for any name, 56 px to either side.
    return (label.x * width) / 100 - 56;
  };
  const bubble = Math.min(width * 0.46, 380);
  expect(left({ left: 59, right: 59 })).toBeGreaterThanOrEqual(59 + bubble - 0.5);
  // Without a notch, or with an older phone's, the view is the one it was.
  const before = left(undefined);
  expect(before).toBeLessThan(59 + bubble - 0.5);
  for (const side of [12, 47]) expect(left({ left: side, right: side })).toBe(before);
});

// The first village does not fit beside the bubble here, so the well stands in the middle of the
// room left free: a notch on one side moves it by half of what it takes beyond the 48 px kept.
it.each([
  [59, 12, 5.5],
  [12, 59, -5.5],
  [59, 59, 0],
  [47, 12, 0],
  [12, 47, 0],
])('gives a notch of %s px left and %s px right its own side', (left, right, moved) => {
  const at = (hud) =>
    (shownLabels(createTown(), 'well', 852, 282, undefined, hud).well.x * 852) / 100;
  expect(at({ left, right }) - at(undefined)).toBeCloseTo(moved, 1);
});

function overviewOf(town, coachPlot) {
  const d = {
    town,
    coachPlot,
    overview: true,
    canvas: { clientWidth: 412, clientHeight: 667 },
    camera: new PerspectiveCamera(62, 412 / 667, 0.1, 700),
    anchors: visiblePlots(town),
    controls: {
      minDistance: CAMERA_MIN_DISTANCE,
      maxDistance: 110,
      target: new Vector3(),
      update: () => d.camera.lookAt(d.controls.target),
    },
    render() {},
    frameTown: () => frameTown(d),
  };
  frameTown(d);
  return d;
}

it.each([undefined, 'home'])('keeps the camera when a tap moves Ada on to %s', (next) => {
  const town = createTown();
  Object.assign(town.buildings, { well: 1, farm: 1 });
  const d = overviewOf(town, 'saloon');
  const before = d.camera.position.clone();
  TownDiorama.prototype.setCoachPlot.call(d, next);
  expect(d.coachPlot).toBe(next ?? null);
  expect(d.camera.position.distanceTo(before)).toBe(0);
});

it('leaves room for the bubble only while Ada guides', () => {
  const town = createTown();
  const plain = overviewOf(town, null);
  const guided = overviewOf(town, null);
  TownDiorama.prototype.setCoachPlot.call(guided, 'well');
  const height = ({ camera }) => {
    camera.updateMatrixWorld();
    const [x, z] = PLOTS.well;
    return new Vector3(x, 0.2, z).project(camera).y;
  };
  expect(height(guided)).toBeGreaterThan(height(plain));
});

const listeners = () => ({ addEventListener() {}, removeEventListener() {} });
const element = () => ({
  ...listeners(),
  style: {},
  ownerDocument: listeners(),
  getRootNode: listeners,
  setPointerCapture() {},
  releasePointerCapture() {},
});
// "Show me" after the player panned away, turned, and lowered the view almost to the ground,
// with the real controls and the needs row under the header.
it.each([
  [568, 227],
  [844, 217],
  [375, 360],
  [412, 822],
])('shows her building from any view the player left at %s × %s', (width, height) => {
  const aspect = width / height;
  for (const plot of ['well', 'saloon'])
    for (const angle of [0.1, 0.2, 0.78, 1.3])
      for (const turn of [0, 1.6, 3.1]) {
        const town = createTown();
        if (plot === 'saloon') Object.assign(town.buildings, { well: 1, farm: 1, home: 1 });
        let labels;
        const camera = new PerspectiveCamera(
          aspect < 0.7 ? 62 : aspect < 1.1 ? 48 : 40,
          aspect,
          0.1,
          700,
        );
        const d = {
          town,
          camera,
          coachPlot: plot,
          hud: { needs: true },
          availablePlots: new Set([plot]),
          canvas: { clientWidth: width, clientHeight: height },
          anchors: visiblePlots(town).map(({ id, position: [x, z] }) => ({
            id,
            width: id === 'mine' ? 160 : townLabelWidth(id),
            position: new Vector3(x, 0.2, z + (id === 'mine' ? 1.65 : 1.85)),
            collection: new Vector3(x, 5, z),
          })),
          controls: createTownControls(camera, element()),
          onLabels: (value) => (labels = value),
          render() {
            camera.updateMatrixWorld();
            projectLabelPositions(d);
          },
        };
        Object.assign(d.controls, {
          minDistance: CAMERA_MIN_DISTANCE,
          maxDistance: 110,
          minPolarAngle: 0.25,
          maxPolarAngle: Math.PI / 2 - 0.02,
        });
        d.controls.addEventListener('change', () => {
          if (keepCameraAboveTerrain(camera.position, d.controls.target)) d.controls.update();
        });
        d.controls.target.set(25, 0.7, 10);
        const back = Math.cos(angle) * 32;
        camera.position
          .copy(d.controls.target)
          .add(new Vector3(Math.sin(turn) * back, Math.sin(angle) * 32, Math.cos(turn) * back));
        d.controls.update();
        focusTownPlace(d, plot);
        const view = `${plot} from ${angle} rad, turned ${turn}`;
        const label = labels.find(({ id }) => id === plot);
        const x = (label.x * width) / 100,
          y = (label.y * height) / 100;
        const [px, pz] = PLOTS[plot];
        expect(d.controls.target.distanceTo(new Vector3(px, 0.7, pz)), view).toBeLessThan(30);
        expect(label.visible && label.inView, `${view} is named`).toBe(true);
        expect(y, `${view} is below the header`).toBeGreaterThan(112);
        if (aspect > 1.4) expect(x, view).toBeGreaterThan(48 + Math.min(width * 0.46, 380));
        else expect(y + NAME, view).toBeLessThan(height - BUBBLE);
        d.controls.dispose();
      }
});

it('names only the building Ada asks for, not another suggestion beside it', async () => {
  const pinia = createPinia();
  setActivePinia(pinia);
  const path = 'src/components/town/TownScene.vue';
  const town = createTown();
  Object.assign(town.buildings, { well: 1, farm: 1, home: 1 });
  const render = (coachPlot) =>
    renderFragment({
      component: TownScene,
      path,
      template: `<i v-for="id in ['saloon', 'sheriff']" :key="id">{{ id }} {{ quietPlot(id) ? '+' : 'named' }}</i>`,
      props: { town, coachPlot, guidance: { offers: [], goal: { id: 'sheriff' } } },
      pinia,
    });
  expect(await render('saloon')).toBe('<i>saloon named</i><i>sheriff +</i>');
  expect(await render(undefined)).toBe('<i>saloon +</i><i>sheriff named</i>');
});
