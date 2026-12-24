import { expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { PerspectiveCamera, Vector3 } from 'three';
import { useCampaignStore } from '../src/stores/campaignStore';
import TownScene from '../src/components/town/TownScene.vue';
import { villageTutorial } from '../src/data/guidance';
import { createTown } from '../src/data/town';
import { PLOTS } from '../src/game/town/TownLayout';
import { CAMERA_MIN_DISTANCE, frameTown } from '../src/game/town/TownCamera';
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
// Ada's bubble: up to three lines, its buttons and the gap under it.
const BUBBLE = 140;

function shownLabels(town, coachPlot, width, height) {
  let labels;
  const d = {
    town,
    coachPlot,
    overview: true,
    availablePlots: new Set([coachPlot]),
    canvas: { clientWidth: width, clientHeight: height },
    camera: new PerspectiveCamera(width / height < 0.7 ? 62 : 48, width / height, 0.1, 700),
    anchors: Object.entries(PLOTS).map(([id, [x, z]]) => ({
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
    expect((labels[plot].y * height) / 100, `${plot} clears the bubble`).toBeLessThan(
      height - BUBBLE,
    );
    expect(labels.mine.visible, `the mine is named beside ${plot}`).toBe(true);
  }
  expect(steps).toEqual(['well', 'farm', 'home', 'saloon']);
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
