<template>
  <!-- Input reaches the document (Escape, audio unlock); the valley ignores it while the
       Moon covers it (TownScene). -->
  <section
    ref="viewElement"
    class="town-moon-view"
    :class="{ 'is-fallback': unavailable }"
    role="region"
    :aria-label="t('New Hollow on the Moon')"
  >
    <!-- The camera gestures and taps share this surface with the lot labels and action
         buttons, as the valley's share its scene: a drag from a label orbits. -->
    <div class="town-moon-surface">
      <canvas
        v-if="!unavailable"
        ref="canvas"
        :key="canvasVersion"
        class="town-moon-canvas"
        tabindex="0"
        :aria-label="
          t('Town camera. Arrow keys rotate, plus and minus zoom, Home resets the view.')
        "
        @keydown="cameraKey"
      />
      <svg
        v-else
        class="town-moon-map"
        :viewBox="`${mapBox.x} ${mapBox.y} ${mapBox.width} ${mapBox.height}`"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        <rect
          :x="mapBox.x"
          :y="mapBox.y"
          :width="mapBox.width"
          :height="mapBox.height"
          fill="#10162b"
        />
        <circle :cx="mapBox.x + 22" :cy="mapBox.y + 12" r="7" fill="#4f8fc7" />
        <ellipse cy="6" :rx="craterFloor[0]" :ry="craterFloor[1]" fill="#b9b6ad" />
        <!-- A district beyond the rim: its level ground, its roads and its landmark. -->
        <g
          v-for="district in mapDistrictShapes"
          :key="district.id"
          :data-moon-district="district.id"
        >
          <ellipse
            :cx="district.x"
            :cy="district.y"
            :rx="district.floor[0]"
            :ry="district.floor[1]"
            :fill="district.ground"
          />
          <ellipse
            :cx="district.x"
            :cy="district.y"
            :rx="district.ring[0]"
            :ry="district.ring[1]"
            fill="none"
            stroke="#cfccc3"
            stroke-width="1.6"
          />
          <line
            :x1="district.road[0][0]"
            :y1="district.road[0][1]"
            :x2="district.road[1][0]"
            :y2="district.road[1][1]"
            stroke="#cfccc3"
            stroke-width="1.6"
          />
          <g v-if="district.answered" data-moon-ribbon="lit">
            <line
              :x1="district.x"
              :y1="district.y"
              :x2="district.ribbon[0]"
              :y2="district.ribbon[1]"
              stroke="#fff3d2"
              stroke-width="0.5"
            />
            <circle
              v-for="(star, n) in district.stars"
              :key="n"
              :cx="star[0]"
              :cy="star[1]"
              :r="star[2]"
              fill="#fff3d2"
            />
          </g>
          <rect
            v-if="district.stone"
            :x="district.x - district.stone[0] / 2"
            :y="district.y - district.stone[1]"
            :width="district.stone[0]"
            :height="district.stone[1]"
            fill="#000000"
            data-moon-landmark="quietStone"
          />
        </g>
        <ellipse
          v-for="ring in MOON_ROADS.rings"
          :key="ring"
          cy="6"
          :rx="ring * 1.3"
          :ry="ring * 1.05"
          fill="none"
          stroke="#cfccc3"
          stroke-width="1.6"
        />
        <line
          v-for="([[ax, az], [bx, bz]], n) in moonSpokes()"
          :key="`spoke-${n}`"
          :x1="ax * 1.3"
          :y1="6 + az * 1.05"
          :x2="bx * 1.3"
          :y2="6 + bz * 1.05"
          stroke="#cfccc3"
          stroke-width="1.6"
        />
        <polyline
          v-for="route in mapApproaches"
          :key="route.id"
          :points="route.points"
          fill="none"
          stroke="#cfccc3"
          :stroke-width="route.width * 1.2"
          stroke-linejoin="round"
          data-moon-approach="true"
        />
        <g
          v-for="lot in mapLots"
          :key="lot.id"
          :transform="`translate(${lot.x} ${lot.y}) scale(.07)`"
        >
          <TownMoonBuilding
            :kind="lot.id"
            :level="town.buildings[lot.id] ?? 0"
            :finish="{
              era: town.buildingEras?.[lot.id],
              level: town.buildingEraLevels?.[lot.id] ?? 0,
            }"
          />
          <TownMoonConstruction v-if="town.projects?.[lot.id]" :project="town.projects[lot.id]" />
        </g>
        <g
          v-for="site in mapMonuments"
          :key="site.id"
          :data-moon-monument="site.id"
          :transform="`translate(${site.x} ${site.y})`"
        >
          <TownMoonMonument :site="site" />
        </g>
      </svg>
      <div
        v-show="!props.presentation"
        class="town-moon-lots"
        role="group"
        :aria-label="t('Moon lots')"
      >
        <TownMapLabel
          v-for="lot in shownLots"
          :key="lot.id"
          :name="lotInfo[lot.id].name"
          :status="lotInfo[lot.id].status"
          :ref="(label) => trackElement(labelElements, lot.id, label?.$el)"
          class="town-moon-lot"
          :data-moon-lot="lot.id"
          :aria-pressed="selected === lot.id"
          :class="{
            selected: selected === lot.id,
            landmark: !!lotInfo[lot.id].landmark,
            'has-action-icon': !!TOWN_ACTIONS[indicators[lot.id]],
          }"
          :style="{
            translate: box.translate(lot),
            maxWidth: `${lot.width}px`,
            '--label-offset': `${lot.offsetY ?? 0}px`,
          }"
          :aria-label="lotInfo[lot.id].label"
          :title="lotInfo[lot.id].label"
          @click="activateLabel(lot.id, $event)"
        />
        <!-- The SVG map's landmark (the Quiet Stone): a tap or a key shows its label, as a
             tap does in 3D. -->
        <button
          v-for="target in landmarkTargets"
          :key="`landmark-${target.id}`"
          type="button"
          class="town-moon-landmark"
          :data-moon-landmark-target="target.id"
          :aria-label="lotInfo[target.id].label"
          :title="lotInfo[target.id].label"
          :aria-pressed="selectedLot === target.id"
          :style="{
            left: `${target.x}%`,
            top: `${target.y}%`,
            width: `${target.width}%`,
            height: `${target.height}%`,
          }"
          @click="toggleLandmark(target.id)"
        />
      </div>
      <div class="town-action-icons" role="group" :aria-label="t('Village buildings')">
        <TownActionIcon
          v-for="lot in actionLots"
          :key="lot.id"
          :ref="(icon) => trackElement(actionElements, lot.id, icon?.$el)"
          :indicator="indicators[lot.id]"
          :label="buildingActionLabel(town, lot.id, indicators[lot.id])"
          :size="lot.collection.size ?? 1"
          :data-moon-action="lot.id"
          :style="{ translate: box.translate(lot.collection) }"
          @click="activateLabel(lot.id, $event)"
        />
      </div>
    </div>
    <header class="town-moon-header">
      <button ref="backButton" type="button" class="town-moon-back" @click="emit('close')">
        <span aria-hidden="true">←</span> {{ t('Back to the valley') }}
      </button>
      <div class="town-moon-title">
        <TownMoon :lights="moon.lights" />
        <strong>{{ t('New Hollow') }}</strong>
        <span>{{ t('{count} homesteads', { count: moon.homesteads }) }}</span>
        <TownMoonstoneBalance :town="town" />
      </div>
      <!-- The flat map stands in for 3D code that could not be downloaded. -->
      <div v-if="needsReload" class="town-moon-reload" role="alert">
        <span>{{ t(notice || 'This view could not load') }}</span>
        <button
          type="button"
          class="town-moon-back page-reload"
          :aria-disabled="checking"
          @click="reload"
        >
          {{ t(reloadLabel) }}
        </button>
      </div>
    </header>
  </section>
</template>
<script setup>
import {
  computed,
  inject,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue';
import {
  MOON_FLOOR_RADIUS,
  MOON_LOTS,
  MOON_ROADS,
  moonApproaches,
  moonSiteRoutes,
  moonDistrictsShown,
  moonLotsShown,
  moonSettlement,
  moonSpokes,
} from '../../data/moonSettlement';
import { TOWN_ACTIONS, buildingActionLabel } from '../../data/townIndicators';
import {
  areaChoice,
  areaShownStage,
  areaUnlocked,
  areasForSettlement,
  monumentWork,
} from '../../data/townLandmarks';
import TownMoonMonument from './TownMoonMonument.vue';
import { MOON_SETTLEMENT } from '../../data/settlements';
import {
  MOON_MAP_SCALE,
  layoutMoonLabels,
  moonMapBox,
  moonMapLabel,
  moonMapPercent,
  moonMapPoint,
} from '../../game/town/moon/MoonLabelLayout';
import { townLabelWidth } from '../../game/town/TownLabelLayout';
import {
  canCollectMoonstones as collectable,
  moonLotInfo,
  moonLotLabel,
  moonLotName,
  moonLotStatus,
} from '../../game/town/moon/MoonLotStatus';
import TownActionIcon from './TownActionIcon.vue';
import TownMapLabel from './TownMapLabel.vue';
import {
  TOWN_LABEL_DETAIL_DISTANCE,
  townActionAnchors,
  townLabelDetail,
  townLabelRank,
  labelBox,
  updateLabels,
  placeLabels,
  trackElement,
} from '../../game/town/TownLabels';
import TownMoon from './TownMoon.vue';
import TownMoonstoneBalance from './TownMoonstoneBalance.vue';
import TownMoonBuilding from './TownMoonBuilding.vue';
import TownMoonConstruction from './TownMoonConstruction.vue';
import { cameraKeyAction } from '../../game/town/TownCameraKeys';
import { keyboardActivation } from '../../game/town/TownTapGesture';
import { useGraphicsRecovery } from '../../composables/useGraphicsRecovery';
import { usePageReload } from '../../composables/usePageReload';
import { useMapPresentation } from '../../composables/useMapPresentation';
import { QUIET_STONE, quietStoneLabel, signalAnswered, starMap } from '../../data/quietSignal';
import { districtLife } from '../../data/starward';
import { t } from '../../i18n';

// New Hollow, the town's settlement on the Moon. Its own small 3D scene sits over
// the valley view; every lot opens the shared building details, so offers,
// construction and visits work exactly as on Earth.
const props = defineProps({
  town: { type: Object, required: true },
  selected: String,
  presentation: Object,
  active: { type: Boolean, default: true },
  paused: { type: Boolean, default: false },
  reducedMotion: { type: Boolean, default: false },
  indicators: { type: Object, default: () => ({}) },
  availableIds: { type: Array, default: () => [] },
  // The valley's upgrade glow rule (TownScene): lots whose indicator is 'upgrade'.
  upgradeIds: { type: Array, default: () => [] },
  readOnly: Boolean,
  // The goal pills over the map and how far from the sides they stand (TownScene).
  hud: { type: Object, default: () => ({}) },
});
const emit = defineEmits([
  'select',
  'inspect',
  'close',
  'presentation-ready',
  'presentation-unavailable',
  // The valley's VIP flow: a purchase receipt, and the named VIP's tag for the shared label.
  'vip-spend',
  'villager-label',
  // Hidden finds, as on the valley map (TownScene).
  'find',
  'find-zoom',
]);
const canvas = ref(null);
const backButton = ref(null);
const viewElement = ref(null);
const viewport = shallowRef({ width: 0, height: 0 });
let labelObserver;
const unavailable = ref(false);
// Replaced whole on camera frames that move a label, so it needs no deep reactivity.
const labels = shallowRef([]);
// What the scene asks names to keep clear of (the Quiet Stone), in percent of the view.
const obstacles = shallowRef([]);
const cameraDistance = ref(Infinity);
const selectedLot = ref(props.selected ?? null);
watch(
  () => props.selected,
  (id) => (selectedLot.value = id ?? null),
);
const box = labelBox();
const labelElements = new Map(),
  actionElements = new Map();
const renderedLots = shallowRef([]);
let renderedLayout = '';
let scene = null,
  disposed = false;

const townClock = inject('townClock', null);
const canCollectMoonstones = computed(() =>
  collectable(props.town, townClock?.value ?? Date.now()),
);
const moon = computed(() => moonSettlement(props.town));
// The SVG map uses the same lot layout, flattened onto a crater ellipse.
// A later era's lots stay off the map until the town reaches it.
const mapLots = computed(() =>
  moonLotsShown(props.town).map((id) => {
    const [x, z] = MOON_LOTS[id];
    return { id, x: x * 1.3, y: 6 + z * 1.05 };
  }),
);
const mapDistricts = computed(() => moonDistrictsShown(props.town));
const mapDistrictShapes = computed(() =>
  mapDistricts.value.map(({ id, centre, floor, ring, road, stone, tint, awake }) => {
    const [x, y] = moonMapPoint(...centre),
      [sx, sy] = MOON_MAP_SCALE;
    // The ribbon and its stars run from the stone toward New Hollow, as in the 3D scene.
    const along = [Math.sin(stone?.turn ?? 0), Math.cos(stone?.turn ?? 0)];
    const place = (a, c) =>
      moonMapPoint(
        centre[0] + along[0] * a + along[1] * c,
        centre[1] + along[1] * a - along[0] * c,
      );
    return {
      id,
      x,
      y,
      floor: [floor * sx, floor * sy],
      // As in the 3D scene, the ground changes colour once the district has come alive.
      ground: districtLife[id]?.(props.town) >= 1 ? awake[0] : (tint ?? '#b9b6ad'),
      ring: [ring * sx, ring * sy],
      road: road.map((point) => moonMapPoint(...point)),
      stone: stone ? [stone.size[0] * sx, stone.size[1]] : null,
      answered: !!stone && signalAnswered(props.town),
      ribbon: place(ring - 1, 0),
      stars: starMap(ring).stars.map(([a, c, size]) => [...place(a, c), 0.15 + size]),
    };
  }),
);
const monumentSites = computed(() =>
  areasForSettlement(MOON_SETTLEMENT).filter((area) => areaUnlocked(props.town, area)),
);
const mapMonuments = computed(() =>
  monumentSites.value.map((area) => ({
    id: area.id,
    x: area.positions[0][0] * 1.3,
    y: 6 + area.positions[0][1] * 1.05,
    choice: areaChoice(props.town, area),
    crest: props.town.personalisation?.crest,
    stage: areaShownStage(props.town, area) || monumentWork(props.town, area)?.level || 1,
    work: monumentWork(props.town, area),
  })),
);
// The SVG map grows to hold every lot and site the town sees and each opened district,
// drawn with the crater's own flattening.
const mapBox = computed(() =>
  moonMapBox(mapDistricts.value, [...mapLots.value, ...mapMonuments.value]),
);
const craterFloor = [MOON_FLOOR_RADIUS * MOON_MAP_SCALE[0], MOON_FLOOR_RADIUS * MOON_MAP_SCALE[1]];
const mapApproaches = computed(() =>
  [...moonApproaches(props.town.buildings ?? {}), ...moonSiteRoutes(props.town)].map((route) => ({
    ...route,
    points: route.points.map(([x, z]) => `${x * 1.3},${6 + z * 1.05}`).join(' '),
  })),
);
// A district's fixed landmark (the Quiet Stone): no lot, no status, only a quiet label.
const stone = computed(() => quietStoneLabel(props.town));
const mapLandmarks = computed(() =>
  mapDistricts.value
    .filter((district) => district.stone && stone.value)
    .map(({ centre }) => {
      const [x, y] = moonMapPoint(...centre);
      // The stone stands at the top of the map, under the header: its name hangs below it.
      return { id: stone.value.id, x, y: y + 12 };
    }),
);
const allLots = computed(() => [...mapLots.value, ...mapMonuments.value, ...mapLandmarks.value]);
// Content changes with the town or its markers, not with camera frames.
// TownMapLabel owns all state styling on both maps.
const lotInfo = computed(() => {
  const options = {
    indicators: props.indicators,
    availableIds: props.availableIds,
    collectable: canCollectMoonstones.value,
    readOnly: props.readOnly,
  };
  return Object.fromEntries(
    allLots.value.map(({ id }) => {
      if (id === stone.value?.id) {
        const [name, text] = [t(stone.value.name), t(stone.value.line)];
        return [
          id,
          { name, status: { kind: 'note', text }, label: `${name} · ${text}`, landmark: true },
        ];
      }
      const status = moonLotInfo(props.town, id, options);
      return [
        id,
        {
          name: moonLotName(id, props.town),
          status,
          label: moonLotLabel(props.town, id, options),
          state: moonLotStatus(props.town, id),
        },
      ];
    }),
  );
});
const collecting = (id) =>
  id === 'moonstoneWorkshop' && lotInfo.value[id]?.status?.kind === 'coins';
// Where the SVG map draws each district's stone, in percent of the view about its centre.
const stoneBoxes = computed(() =>
  mapDistrictShapes.value
    .filter((district) => district.stone)
    .map(({ x, y, stone: [w, h] }) => {
      const [left, top] = moonMapPercent([x - w / 2, y - h], viewport.value, mapBox.value),
        [right, bottom] = moonMapPercent([x + w / 2, y], viewport.value, mapBox.value);
      return {
        id: QUIET_STONE.id,
        x: (left + right) / 2,
        y: (top + bottom) / 2,
        width: right - left,
        height: bottom - top,
      };
    }),
);
// The SVG map's tap targets for a landmark that has something to say.
const landmarkTargets = computed(() =>
  unavailable.value ? stoneBoxes.value.filter(({ id }) => lotInfo.value[id]?.landmark) : [],
);
const placedLots = computed(() => {
  const { width, height } = viewport.value;
  // The scene's labels are its last frame's: a town update (an earlier save restored while
  // a visitor watches) can relock a site they still name until the next frame.
  const projected = unavailable.value
    ? allLots.value.map((lot) => moonMapLabel(lot, viewport.value, mapBox.value))
    : labels.value.filter((lot) => lotInfo.value[lot.id]);
  // No name covers the Quiet Stone: the scene projects its box, the SVG map knows its own.
  const avoid = unavailable.value ? stoneBoxes.value : obstacles.value;
  const placed = layoutMoonLabels(
    projected.map((lot) => {
      const info = lotInfo.value[lot.id];
      const selected = lot.id === selectedLot.value;
      const attention =
        !props.readOnly &&
        (!!TOWN_ACTIONS[props.indicators[lot.id]] ||
          collecting(lot.id) ||
          ['open', 'work', 'ready'].includes(info.state));
      return {
        ...lot,
        width: townLabelWidth(info.name, info.status?.text),
        rank: townLabelRank({
          selected,
          ready: info.status?.kind === 'ready',
          available: attention,
        }),
        inView: lot.visible,
        // The stone stands unlabelled until it is tapped.
        visible:
          lot.visible &&
          (info.landmark
            ? selected
            : townLabelDetail({
                distant: !unavailable.value && cameraDistance.value > TOWN_LABEL_DETAIL_DISTANCE,
                selected,
                attention,
              })),
        action: !!TOWN_ACTIONS[props.indicators[lot.id]],
        // A tapped landmark's label is what the tap shows, so it never hides off the edge.
        keepInView: !!info.landmark,
      };
    }),
    width,
    height,
    { avoid, hud: props.hud },
  );
  return placed;
});
// The same composited movement as the valley: camera frames update DOM transforms,
// and Vue only redraws when visibility or label dimensions change.
watch(
  placedLots,
  (positions) => {
    const layout = updateLabels(renderedLots.value, positions, renderedLayout);
    if (layout === null) placeLabels(renderedLots.value, labelElements, actionElements, box);
    else {
      renderedLayout = layout;
      renderedLots.value = positions;
    }
  },
  { immediate: true, flush: 'sync' },
);
const shownLots = computed(() => renderedLots.value.filter((lot) => lot.visible));
const actionLots = computed(() => townActionAnchors(renderedLots.value, props.indicators));
const choose = (id) => {
  selectedLot.value = id;
  emit(props.readOnly ? 'inspect' : 'select', id);
};
// Pointer taps on labels and action buttons settle through the scene's shared tap
// gesture; their click opens a lot only from the keyboard, or on the SVG map. Opening
// the workshop collects its moonstones, as the valley's saloon pays out (TownView).
function activateLabel(id, event) {
  if (!scene || keyboardActivation(event))
    if (lotInfo.value[id]?.landmark) toggleLandmark(id);
    else choose(id);
}
// A landmark opens nothing: a tap shows its label, and another puts it away.
function toggleLandmark(id) {
  selectedLot.value = selectedLot.value === id ? null : id;
}
function cameraKey(event) {
  const action = cameraKeyAction(event);
  if (action) scene?.cameraAction(action);
}
const updateGlow = () => {
  scene?.setUpgradeable(props.upgradeIds);
  scene?.setLabelActions(
    Object.keys(props.indicators).filter((id) => TOWN_ACTIONS[props.indicators[id]]),
  );
};

const mapPresentation = useMapPresentation({
  scene: () => scene,
  definition: () => props.presentation,
  reducedMotion: () => props.reducedMotion,
  emit,
});
function updatePresentation() {
  mapPresentation.show();
  if (props.presentation) {
    if (unavailable.value) emit('presentation-unavailable');
    if (scene || unavailable.value) emit('presentation-ready');
  }
}
watch(
  () => props.presentation,
  () => {
    mapPresentation.restart();
    updatePresentation();
  },
);
function updateMotion() {
  scene?.setMotion(props.active && !props.paused && !document.hidden);
}
// A lost graphics context rebuilds the Moon on a fresh canvas, as the valley does; when
// it cannot, the SVG map takes over.
let pendingFocus = null;
const recovery = useGraphicsRecovery({
  scene: () => scene,
  release: () => {
    const lost = scene;
    scene = null;
    // The name of a tapped settler goes with the scene that drew it.
    emit('villager-label', null);
    return lost;
  },
  restart: () => start(),
  fail: (error) => {
    console.warn('3D Moon unavailable.', error);
    // The SVG map replaces the canvas: focus on it moves to Back to the valley rather
    // than falling to the page.
    const focused = !!canvas.value && document.activeElement === canvas.value;
    unavailable.value = true;
    // Let a render in progress unwind before releasing its resources.
    nextTick(() => {
      recovery.drop();
      if (focused) backButton.value?.focus({ preventScroll: true });
    });
    if (props.presentation) {
      emit('presentation-unavailable');
      emit('presentation-ready');
    }
  },
});
const { canvasVersion, needsReload } = recovery;
const {
  reload,
  checking,
  notice,
  label: reloadLabel,
} = usePageReload({
  covered: () => props.paused,
});
async function start() {
  try {
    const { MoonScene } = await recovery.load(() => import('../../game/town/moon/MoonScene'));
    if (disposed || !canvas.value || scene) return;
    scene = new MoonScene(canvas.value, {
      reducedMotion: props.reducedMotion,
      onLabels: (next, distance, keepClear = []) => {
        labels.value = next;
        obstacles.value = keepClear;
        cameraDistance.value = distance;
      },
      // Tapping Earth over the rim returns to the valley.
      onEarth: () => emit('close'),
      // A tapped lot or monument site opens like its label.
      onSelect: (id) => choose(id),
      // A tapped landmark shows its label; there is nothing to open.
      onLandmark: toggleLandmark,
      onVipSpend: (receipt) => emit('vip-spend', receipt),
      onFind: (tap) => emit('find', tap),
      onFindZoom: (find) => emit('find-zoom', find),
      onVillagerLabel: (label) => emit('villager-label', label),
      onUnavailable: (error, contextLost) =>
        disposed || unavailable.value || recovery.recover(error, contextLost),
      // A shared town is only a view: VIP guests visit the owner's own game.
      vipsHidden: props.readOnly,
    });
    scene.update(props.town);
    scene.setSelected(selectedLot.value);
    recovery.restorePose(scene);
    if (pendingFocus) scene.focusPlace(pendingFocus);
    pendingFocus = null;
    updateGlow();
    updatePresentation();
    updateMotion();
  } catch (error) {
    if (!disposed) recovery.recover(error);
  }
}
// Only what the Moon draws rebuilds it, as in the valley (TownScene): coins, honours and
// the rest of the town stay out. The visiting saucer follows the airport's era.
const visual = computed(() =>
  JSON.stringify([
    props.town.buildings,
    props.town.projects,
    props.town.buildingEras,
    props.town.buildingEraLevels,
    props.town.era,
    props.town.personalisation,
  ]),
);
watch(visual, () => scene?.update(props.town));
// A completed puzzle changes no lot, yet it may bring the wandering pair here or send
// them back to the valley.
watch(
  () => props.town.completedRuns,
  () => {
    scene?.placeWanderers(props.town);
    scene?.requestFrame();
  },
);
watch(() => [props.indicators, props.upgradeIds], updateGlow);
watch(selectedLot, (id) => scene?.setSelected(id ?? null));
watch(() => [props.active, props.paused], updateMotion);
watch(
  () => props.reducedMotion,
  (value) => scene?.setReducedMotion(value),
);
onMounted(() => {
  labelObserver = new ResizeObserver(([entry]) => {
    box.measure(viewElement.value);
    viewport.value = { width: entry.contentRect.width, height: entry.contentRect.height };
  });
  labelObserver.observe(viewElement.value);
  document.addEventListener('visibilitychange', updateMotion);
  nextTick(start);
});
onBeforeUnmount(() => {
  disposed = true;
  labelObserver?.disconnect();
  document.removeEventListener('visibilitychange', updateMotion);
  recovery.drop();
});
// Explicit navigation (a Build row) to a lot, remembered until the scene has loaded.
function focusPlace(id) {
  if (scene) return scene.focusPlace(id);
  pendingFocus = id;
  return true;
}
defineExpose({
  // The valley's camera contract: keys, the Village tab's reset and navigation.
  cameraAction: (action) => scene?.cameraAction(action),
  resetView: () => scene?.cameraAction('reset'),
  focusPlace,
  presentationFrame: mapPresentation.frame,
  // A collection rises from the lot itself, as in the valley; TownResourceCollection
  // keeps it on screen.
  collectionOrigin: (id) => {
    const lot = labels.value.find((lot) => lot.id === id);
    return { x: lot?.x ?? 50, y: lot?.y ?? 50 };
  },
});
</script>
<style scoped>
.town-moon-surface {
  position: absolute;
  inset: 0;
}
/* Sized to the drawn stone, never smaller than a finger. */
.town-moon-landmark {
  position: absolute;
  min-width: 44px;
  min-height: 44px;
  translate: -50% -50%;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  pointer-events: auto;
}
.town-moon-landmark:focus-visible {
  outline: 3px solid #89e2f5;
  outline-offset: 2px;
}
.town-moon-canvas:focus-visible {
  outline: 3px solid #89e2f5;
  outline-offset: -3px;
}
</style>
