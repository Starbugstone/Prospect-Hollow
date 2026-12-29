<template>
  <div
    ref="sceneElement"
    class="town-scene"
    :class="{ 'is-raiding': raid && !reducedMotion, 'is-read-only': readOnly }"
    :aria-label="t(readOnly ? 'Village visit · view only' : 'Interactive 3D town')"
    @mousedown.middle.prevent
    @auxclick.middle.prevent
    @pointerdown="rememberPointer"
    @pointermove="movePointer"
    @pointerleave="leavePointer"
    @pointerup="pick"
    @pointercancel="cancelPointer"
    @lostpointercapture="cancelPointer"
  >
    <!-- While another settlement's map covers the valley, the valley's own controls are
         inert: Tab and Enter reach only the map on screen. -->
    <div v-if="unavailable" class="town-graphics-unavailable" role="alert" :inert="covered">
      <strong v-if="needsReload">{{ t('This view could not load') }}</strong>
      <p v-if="needsReload">
        {{ t(notice || 'Your saved progress has been kept. Reload the page to try again.') }}
      </p>
      <p v-else>{{ t('The village needs 3D graphics, which could not start on this device.') }}</p>
      <span>
        <button
          v-if="needsReload"
          type="button"
          class="page-reload"
          :aria-disabled="checking"
          @click="reload"
        >
          {{ t(reloadLabel) }}
        </button>
        <button v-else type="button" @click="retryGraphics">{{ t('Try again') }}</button>
        <button v-if="!readOnly" type="button" @click="$emit('mine')">
          {{ t('Enter the mine') }}
        </button>
      </span>
    </div>
    <GameViewStatus
      v-else-if="!graphicsReady"
      class="town-graphics-loading"
      :inert="covered"
      label="Preparing your village…"
    />
    <canvas
      :key="canvasVersion"
      ref="canvas"
      tabindex="0"
      :inert="covered"
      :aria-label="t('Town camera. Arrow keys rotate, plus and minus zoom, Home resets the view.')"
      @keydown="cameraKey"
    />
    <div
      v-if="eventInset && !reducedMotion"
      class="town-event-inset"
      :class="{ 'passive-arrival-inset': eventInset.passive }"
      :inert="covered"
      :role="eventInset.passive ? 'button' : 'img'"
      :tabindex="eventInset.passive ? 0 : undefined"
      :aria-label="eventInset.passive ? t('Show visitor nametag') : t(eventInset.label)"
      @click.stop="eventInset.passive && scene?.selectInsetVisitor()"
      @keydown.enter.prevent.stop="eventInset.passive && scene?.selectInsetVisitor()"
      @keydown.space.prevent.stop="eventInset.passive && scene?.selectInsetVisitor()"
      :style="{
        left: `${eventInset.x}px`,
        bottom: `${eventInset.y}px`,
        width: `${eventInset.width}px`,
        height: `${eventInset.height}px`,
      }"
      @pointerdown.stop
      @pointerup.stop
    >
      <span>{{ t(eventInset.label) }}</span>
      <span
        v-if="eventInset.nameTag"
        class="vip-inset-name"
        :style="{ left: `${eventInset.nameTag.x}%`, top: `${eventInset.nameTag.y}%` }"
      >
        {{ eventInset.nameTag.name }}
      </span>
    </div>
    <span
      v-if="villagerLabel"
      ref="villagerElement"
      class="villager-name"
      :inert="covered"
      role="status"
      :style="{ left: `${villagerLabel.x}%`, top: `${villagerLabel.y}%` }"
      ><template v-if="!villagerLabel.live">{{ t('VIP visitor') }} · </template
      >{{ villagerLabel.name }}</span
    >
    <span
      v-if="plaqueLabel"
      ref="plaqueElement"
      class="villager-name"
      :inert="covered"
      role="status"
      :style="{ left: `${plaqueLabel.x}%`, top: `${plaqueLabel.y}%` }"
      >{{ t(plaqueLabel.name) }}</span
    >
    <div class="town-action-icons" :inert="covered">
      <TownActionIcon
        v-for="anchor in actionAnchors"
        :key="anchor.id"
        :ref="(icon) => trackElement(actionElements, anchor.id, icon?.$el)"
        :indicator="indicators[anchor.id]"
        :label="actionLabel(anchor.id)"
        :class="{ 'raid-defense-ready': raidDefenseIds.includes(anchor.id) }"
        :size="anchor.collection.size ?? 1"
        :data-town-plot="anchor.id"
        :style="{ translate: labelTranslate(anchor.collection) }"
        @focus="warmMine(anchor.id)"
        @pointerenter="warmMine(anchor.id)"
        @pointerdown="warmMine(anchor.id)"
        @click="chooseLabel(anchor.id, $event)"
      />
    </div>
    <div
      class="town-scene-labels"
      :inert="covered"
      role="group"
      :aria-label="t(readOnly ? 'Village buildings' : 'Choose a plot or enter the mine')"
    >
      <TownMapLabel
        v-for="anchor in plotAnchors"
        :key="anchor.id"
        :ref="(label) => trackElement(labelElements, anchor.id, label?.$el)"
        :name="placeName(anchor.id)"
        :status="labelStatus[anchor.id]"
        :quiet="quietPlot(anchor.id)"
        :available="availableIds.includes(anchor.id)"
        :data-town-plot="anchor.id"
        v-show="anchor.visible"
        :style="{
          translate: labelTranslate(anchor),
          maxWidth: `${anchor.width}px`,
          '--label-offset': `${anchor.offsetY ?? 0}px`,
        }"
        :class="{
          'scene-mine-button': anchor.id === 'mine',
          'quiet-plot': quietPlot(anchor.id),
          'suggested-plot': anchor.id === suggestedId,
          selected: anchor.id === selected,
          'raid-defense-ready': raidDefenseIds.includes(anchor.id),
          'has-action-icon': !!TOWN_ACTIONS[indicators[anchor.id]],
        }"
        :aria-label="plotLabel(anchor.id)"
        :title="placeName(anchor.id)"
        :aria-pressed="anchor.id === 'mine' ? undefined : anchor.id === selected"
        @focus="warmMine(anchor.id)"
        @pointerenter="warmMine(anchor.id)"
        @pointerdown="warmMine(anchor.id)"
        @click="chooseLabel(anchor.id, $event)"
      />
    </div>
    <div
      v-if="needChips.length || moon.homesteads"
      class="town-map-needs"
      :inert="covered"
      role="group"
      :aria-label="t('Basic town needs')"
      @pointerdown.stop
      @pointerup.stop
    >
      <button
        v-for="chip in needChips"
        :key="chip.stat"
        :class="{ short: chip.short }"
        :aria-label="chip.label"
        :title="chip.label"
        @click="emit('locate', chip.id)"
      >
        <TownIcon :name="chip.icon" /><span>{{ chip.value }}</span>
      </button>
      <button
        v-if="moon.homesteads"
        class="moon"
        :aria-label="moonLabel"
        :title="moonLabel"
        @click="openMoon"
      >
        <TownMoon :lights="moon.lights" /><span>{{ moon.homesteads }}</span>
      </button>
    </div>
    <button
      v-if="skyMoon && shown === HOME_SETTLEMENT"
      ref="skyMoonElement"
      type="button"
      class="town-sky-moon"
      :style="{ left: `${skyMoon.x}%`, top: `${skyMoon.y}%`, height: `${skyMoon.size}%` }"
      :aria-label="moonLabel"
      :title="moonLabel"
      @pointerdown.stop
      @pointerup.stop
      @click="openMoon"
    ></button>
    <!-- Another settlement's map, drawn over the valley while it is on screen. -->
    <component
      :is="settlementMap"
      v-if="settlementMap"
      ref="settlementView"
      class="town-settlement-map"
      :town="town"
      :selected="selected"
      :presentation="shownPresentation"
      @presentation-ready="emit('presentation-ready')"
      @presentation-unavailable="emit('presentation-unavailable')"
      :active="active"
      :paused="paused"
      :reduced-motion="reducedMotion"
      :indicators="indicators"
      :available-ids="availableIds"
      :upgrade-ids="cinematic ? [] : upgradeIds"
      :hud="hud"
      :read-only="readOnly"
      @select="choose($event)"
      @inspect="emit('inspect', $event)"
      @close="closeSettlement"
      @vip-spend="emit('vip-spend', $event)"
      @villager-label="showSettlementVillagerLabel"
      @find="emit('find', $event)"
      @find-zoom="emit('find-zoom', $event)"
    />
  </div>
</template>
<script setup>
import { eventSettlement, placeSettlement } from '../../game/town/TownEventSettlement';
import { ERAS } from '../../data/eras';
import { loadFootprints } from '../../game/town/FootprintCatalog';
import { loadFamilies, requiredFamilies } from '../../game/town/assets/MeshCatalog';
import { performanceMark, afterPaint, scheduleWork } from '../../game/PresentationWork';
import { prefetchBoard } from '../../game/phaser/loadBoard';
import { prepareAudio } from '../../composables/useAudio';
import { useSettingsStore } from '../../stores/settingsStore';
import TownIcon from './TownIcon.vue';
import TownMoon from './TownMoon.vue';
import TownMoonView from './TownMoonView.vue';
import TownActionIcon from './TownActionIcon.vue';
import TownMapLabel from './TownMapLabel.vue';
import { moonSettlement } from '../../data/moonSettlement';
import GameViewStatus from '../GameViewStatus.vue';
import { TOWN_ACTIONS, buildingActionLabel } from '../../data/townIndicators';
import { buildingStatus } from '../../game/town/TownBuildingFeedback';
import { plotInEra } from '../../game/town/TownEras';
import {
  computed,
  inject,
  nextTick,
  onMounted,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch,
} from 'vue';
import {
  labelBox,
  placeLabels,
  sameIndicators,
  trackElement,
  updateLabels,
  townActionAnchors,
} from '../../game/town/TownLabels';
import { BUILDINGS, BUILDING_BY_ID, EARTH_BUILDINGS } from '../../data/town';
import {
  HOME_SETTLEMENT,
  MOON_SETTLEMENT,
  settlementById,
  settlementPlaces,
} from '../../data/settlements';
import { dressSpaceHelmet } from '../../game/town/TownSpaceHelmet';
import { createTapGesture, keyboardActivation } from '../../game/town/TownTapGesture';
import { cameraKeyAction } from '../../game/town/TownCameraKeys';
import { useGraphicsRecovery } from '../../composables/useGraphicsRecovery';
import { useMapSides } from '../../composables/useMapSides';
import { usePageReload } from '../../composables/usePageReload';
import { useMapPresentation } from '../../composables/useMapPresentation';
import {
  constructionVisual,
  availablePurchases,
  openOffers,
  nextGoal,
  buildingIndicators,
} from '../../game/town/TownRules';
import { t, shownLanguage } from '../../i18n';
const props = defineProps({
  readOnly: Boolean,
  // Buildings a read-only visitor may still tap, for example to collect the saloon.
  visitorTaps: { type: Array, default: () => [] },
  liveVisitors: { type: Array, default: () => [] },
  liveVisitorTownId: String,
  cinematic: Boolean,
  presentation: Object,
  active: { type: Boolean, default: true },
  town: Object,
  builderHammers: { type: Number, default: 0 },
  forgeCollectible: Boolean,
  now: { type: Number, default: Date.now },
  selected: String,
  // The plot the village tutorial points at: framed on phones and always labelled.
  coachPlot: String,
  // Measures the height of Ada's bubble, which the camera keeps that plot clear of.
  coachBubble: Function,
  reducedMotion: Boolean,
  paused: Boolean,
  nextLevel: Number,
  // Every level is done: the mine's label offers replays instead of naming the last level.
  replays: Boolean,
  raid: Object,
  raidDefenseIds: { type: Array, default: () => [] },
  construction: Object,
  // Water, food and happiness against the town's size, always visible on the map.
  needChips: { type: Array, default: () => [] },
  // The goal pills TownView draws down the map's right, `{ project, commission }`: names
  // keep clear of them (TownMapHud.js).
  goalPills: { type: Object, default: () => ({}) },
  // The town's open offers and next goal, `{ offers, goal }`, when the owner's village
  // already has them (the campaign store); a visit or the admin viewer derives its own.
  guidance: Object,
});
// The map that draws each settlement over the valley, by its registry `map` key
// (settlements.js). Each takes the props and events TownMoonView takes.
const SETTLEMENT_MAPS = { moon: TownMoonView };
const mapOf = (id) =>
  id === HOME_SETTLEMENT ? null : (SETTLEMENT_MAPS[settlementById(id)?.map] ?? null);
// A settlement opens once the town can build there: one of its plots is in this era.
const reachable = (id) =>
  id === HOME_SETTLEMENT ||
  settlementPlaces(id, BUILDINGS).some((building) => plotInEra(props.town, building.id));
// New Hollow's homesteads on the Moon, supplied by the space elevator.
const moon = computed(() => moonSettlement(props.town));
const moonLabel = computed(() =>
  t(
    reachable(MOON_SETTLEMENT)
      ? 'Visit New Hollow on the Moon: {count} homesteads'
      : 'New Hollow on the Moon: {count} homesteads',
    { count: moon.value.homesteads },
  ),
);
// The settlement on screen. Another settlement's map opens over the valley, which
// rests while it is open.
const shown = ref(HOME_SETTLEMENT);
const settlementView = ref(null);
const settlementMap = computed(() => mapOf(shown.value));
const covered = computed(() => !!settlementMap.value);
const presentationSettlement = computed(() => eventSettlement(props.presentation));
const valleyPresentation = computed(() =>
  props.presentation && presentationSettlement.value === HOME_SETTLEMENT
    ? props.presentation
    : null,
);
// A presentation that another settlement's map plays.
const awayPresentation = computed(() =>
  props.presentation && !valleyPresentation.value ? props.presentation : null,
);
const shownPresentation = computed(() =>
  presentationSettlement.value === shown.value ? awayPresentation.value : null,
);
const canLeaveValley = () => !props.raid && !props.cinematic && !valleyPresentation.value;
// Opens a settlement's map (the Watch notice, work started on another map); the valley,
// or a settlement without a map, closes any.
function showSettlement(id) {
  if (!mapOf(id)) closeSettlement();
  else if (canLeaveValley() && reachable(id)) shown.value = id;
}
function closeSettlement() {
  shown.value = HOME_SETTLEMENT;
}
// The Moon in the valley's sky and its chip open New Hollow once the town can build
// there; before that they show the space elevator.
function openMoon() {
  if (canLeaveValley() && !reachable(MOON_SETTLEMENT)) return emit('locate', 'spaceElevator');
  showSettlement(MOON_SETTLEMENT);
}
// Focus follows the map on screen when it would otherwise be lost under the covered valley
// or with a closed map: into a settlement's map as it opens (its canvas or, drawn without
// WebGL, its first button), and back to what opened it, or the valley's canvas, as it
// closes. Focus elsewhere on the page (a Build row, say) stays where it is.
let opener = null;
const focusLost = (element) =>
  !element ||
  element === document.body ||
  !element.isConnected ||
  !!sceneElement.value?.contains?.(element);
watch(
  covered,
  (now, before) => {
    if (now && !before) opener = document.activeElement;
  },
  { flush: 'sync' },
);
watch(
  covered,
  (now) => {
    const lost = focusLost(now ? opener : document.activeElement);
    // The page body is no place to return to: the valley's canvas takes focus instead.
    const back =
      opener !== document.body && opener?.isConnected && !opener.closest?.('[inert]')
        ? opener
        : canvas.value;
    if (!now) opener = null;
    if (!lost) return;
    const target = now ? settlementView.value?.$el?.querySelector?.('canvas, button') : back;
    target?.focus?.({ preventScroll: true });
  },
  { flush: 'post' },
);
watch(
  shown,
  (id) => {
    emit('settlement-change', id);
    // The other map's named VIP is no longer on screen; the valley names its own again.
    showVillagerLabel(null);
    scene?.setMotion(motionEnabled());
    // The other map's drags, wheel and pinches belong to its own camera.
    scene?.setCovered(id !== HOME_SETTLEMENT);
    if (id === HOME_SETTLEMENT) scene?.projectVillager();
  },
  { flush: 'sync' },
);
watch(
  () => reachable(shown.value),
  (open) => {
    if (!open) closeSettlement();
  },
);
// The Moon hangs in the valley sky to the north-west, above the mine and the
// elevator. It drifts across the sky as the camera turns and opens New Hollow.
const skyMoon = shallowRef(null),
  skyMoonElement = ref(null);
function placeSkyMoon() {
  // The Moon is drawn in the scene, fixed in the world; this button is its tap target
  // and follows it on screen, leaving with it when the camera turns or tilts away.
  const point = moon.value.homesteads ? scene?.skyMoonPoint?.() : null;
  followLabel(
    skyMoon,
    skyMoonElement,
    point?.visible ? { x: point.x, y: point.y, size: point.radius * 2 } : null,
  );
}
// New Hollow's homesteads light up the painted Moon; its button follows on screen.
watch(
  () => moon.value.homesteads,
  () => {
    scene?.showSkyMoon(moon.value.lights);
    placeSkyMoon();
  },
);
const motionEnabled = () =>
  props.active && !document.hidden && !props.paused && shown.value === HOME_SETTLEMENT;
// The building that would fix a shortage says so on its label.
const needHints = computed(() =>
  Object.fromEntries(
    props.needChips
      .filter((chip) => chip.short && chip.fixable)
      .map((chip) => [chip.id, chip.stat]),
  ),
);
const emit = defineEmits([
  'select',
  'visit',
  'inspect',
  // A chip naming a place (a need's fix, the unbuilt space elevator): unlike a tap on
  // the map, it opens the card and takes the camera there.
  'locate',
  'mine',
  'settlement-change',
  'raid-phase',
  'raid-cue',
  'raid-complete',
  'camera-distance',
  'vip-spend',
  'guest-vip',
  // A hidden find was tapped: `{ find, x, y }`, its ID and position on the map in percent.
  'find',
  // A possible hidden find was tapped from too far away to tell; carries the find's ID.
  'find-zoom',
  'presentation-ready',
  'presentation-unavailable',
  'cinematic-ready',
  'cinematic-unavailable',
]);
const eventInset = ref(null);
// Camera frames move labels directly; Vue re-renders only when their layout changes.
const labelElements = new Map(),
  actionElements = new Map();
let anchorLayout = '';
const canvas = ref(null),
  anchors = shallowRef([]),
  unavailable = ref(false),
  graphicsReady = ref(false);
// While the tutorial points at a building, the map suggests that one and no other.
const suggestedId = computed(
  () => props.coachPlot ?? (props.guidance ? props.guidance.goal : nextGoal(props.town))?.id,
);
const quietPlot = (id) =>
  id !== 'mine' &&
  id !== suggestedId.value &&
  !props.town.buildings[id] &&
  !props.town.projects[id];
// Purchases depend on the town only; the village's one-second clock (provided by
// TownView) just re-checks cooldowns. Unchanged indicators keep the same object, so
// the labels re-render only when an action actually appears or disappears.
const offers = computed(() => props.guidance?.offers ?? openOffers(props.town));
const townPurchases = computed(() => availablePurchases(props.town, 0, offers.value));
const townClock = inject('townClock', null);
const indicators = computed((previous) => {
  // A visitor sees only the coins of buildings they may collect for the owner.
  const next = props.readOnly
    ? Object.fromEntries(props.visitorTaps.map((id) => [id, 'coins']))
    : buildingIndicators(
        props.town,
        props.forgeCollectible,
        townClock?.value ?? props.now,
        townPurchases.value,
      );
  return previous && sameIndicators(previous, next) ? previous : next;
});
const availableIds = computed(() =>
  props.readOnly
    ? []
    : availablePurchases(props.town, props.builderHammers, offers.value).map(({ id }) => id),
);
// The status line under each label's name, from the shared building status contract.
const labelStatus = computed(() =>
  Object.fromEntries(
    ['mine', ...EARTH_BUILDINGS.map(({ id }) => id)].map((id) => [
      id,
      buildingStatus(props.town, id, {
        readOnly: props.readOnly,
        nextLevel: props.replays ? null : props.nextLevel,
        indicator: indicators.value[id],
        available: availableIds.value.includes(id),
        need: needHints.value[id],
      }),
    ]),
  ),
);
const upgradeIds = computed(() =>
  Object.keys(indicators.value).filter((id) => indicators.value[id] === 'upgrade'),
);
// Monument sites carry an action icon but never a label.
const plotAnchors = computed(() => anchors.value.filter((anchor) => !anchor.site));
const actionAnchors = computed(() => townActionAnchors(anchors.value, indicators.value));
const buildingName = (id) => t(BUILDING_BY_ID[id].shortName);
const actionLabel = (id) =>
  props.readOnly
    ? t('Collect the saloon takings for the mayor')
    : buildingActionLabel(props.town, id, indicators.value[id]);
const placeName = (id) => (id === 'mine' ? t('Mine') : buildingName(id));
const plotLabel = (id) => {
  if (props.readOnly) return t(id === 'mine' ? 'Mine' : BUILDING_BY_ID[id].name);
  if (id !== 'mine') return t('Choose {building}', { building: t(BUILDING_BY_ID[id].name) });
  return props.replays
    ? t('Enter the mine: replay levels')
    : t('Enter the mine: play level {level}', { level: props.nextLevel });
};
// Labels sit at the scene's top-left corner and move with `translate`, which the
// browser composites without laying out the page on every camera frame.
const box = labelBox();
const labelTranslate = (point) => box.translate(point);
function collectionOrigin(id) {
  if (shown.value !== HOME_SETTLEMENT && placeSettlement(id) === shown.value)
    return settlementView.value?.collectionOrigin(id) ?? { x: 50, y: 50 };
  // The place's collection point (its action icon) or its label anchor; the collection
  // keeps itself on screen (TownResourceCollection), as on the Moon.
  const anchor = anchors.value.find((anchor) => anchor.id === id);
  const origin = anchor?.collection?.visible ? anchor.collection : anchor;
  return { x: origin?.x ?? 50, y: origin?.y ?? 50 };
}
const mapPresentation = useMapPresentation({
  scene: () => scene,
  definition: () => valleyPresentation.value,
  reducedMotion: () => props.reducedMotion,
  emit,
});
let cinematicProgress = 0;
// The camera of the map on screen: another settlement's while open, else the valley's.
const camera = () => (shown.value !== HOME_SETTLEMENT ? settlementView.value : scene);
// Explicit navigation (a Build row, a notice): a place in another settlement opens its
// map and turns that map's camera to it; a valley place closes it. Taps never come here.
async function focusPlace(id) {
  const where = placeSettlement(id);
  if (mapOf(where)) {
    shown.value = where;
    await nextTick();
    return settlementView.value?.focusPlace(id) ?? false;
  }
  closeSettlement();
  return scene?.focusPlace(id);
}
// Camera buttons are gone: drag, pinch, wheel and keys move the view; Village resets it.
const resetView = () => camera()?.cameraAction('reset');
// Find visitor / Find me: the visitor walks the valley, so a settlement's map covering it
// closes first. A visitor who has left keeps the map on screen, as does a presentation
// playing on it (the valley's own presentations refuse the camera too).
function findVisitor(id) {
  if (shownPresentation.value || !scene?.canFindVisitor(id)) return false;
  closeSettlement();
  return scene.findVisitor(id);
}
defineExpose({
  focusPlace,
  showSettlement,
  findVisitor,
  resetView,
  collectionOrigin,
  cinematicFrame: (progress) => {
    cinematicProgress = progress;
    scene?.eraFrame(progress, props.reducedMotion);
  },
  presentationFrame: (time) => {
    if (awayPresentation.value) settlementView.value?.presentationFrame(time);
    else mapPresentation.frame(time);
  },
});
let lastVisual = '';
let lastConstruction;
let scene,
  disposed = false;
// The named villager, a tapped plaque's name and the sky Moon move on every camera
// frame. Vue re-renders only when one appears, disappears or changes its text; in
// between, the frame moves its element directly.
function followLabel(state, element, label = null, sameText = () => true) {
  const current = state.value;
  if (!label || !current || !sameText(label, current)) {
    state.value = label;
    return;
  }
  Object.assign(current, label);
  if (element.value) {
    element.value.style.left = `${label.x}%`;
    element.value.style.top = `${label.y}%`;
    if (label.size !== undefined) element.value.style.height = `${label.size}%`;
  }
}
const villagerLabel = shallowRef(null),
  villagerElement = ref(null),
  plaqueLabel = shallowRef(null),
  plaqueElement = ref(null);
const showVillagerLabel = (label) =>
  followLabel(
    villagerLabel,
    villagerElement,
    label,
    (next, current) => next.name === current.name && next.live === current.live,
  );
// One label names a VIP on whichever map is on screen.
const showValleyVillagerLabel = (label) =>
  shown.value !== HOME_SETTLEMENT || showVillagerLabel(label);
const showSettlementVillagerLabel = (label) =>
  shown.value !== HOME_SETTLEMENT && showVillagerLabel(label);
const showPlaqueLabel = (label) =>
  followLabel(plaqueLabel, plaqueElement, label, (next, current) => next.name === current.name);
const choose = (id) => {
  if (!props.readOnly) id === 'mine' ? emit('mine') : emit('select', id);
  // A visitor may collect what visitorTaps allows; any other tap only looks at the building.
  else emit(props.visitorTaps.includes(id) ? 'visit' : 'inspect', id);
};
const chooseLabel = (id, event) => {
  // Pointer taps are settled on pointerup; keep native keyboard/AT activation.
  if (keyboardActivation(event)) choose(id);
};
// Taps on the map or its labels settle on pointerup through the shared tap gesture.
const tapGesture = createTapGesture({
  map: () => sceneElement.value,
  onTap: (event, plot) => (plot ? choose(plot) : scene?.pick(event.clientX, event.clientY)),
});
// Another settlement's map sits inside the valley's scene and settles its own input,
// which still bubbles on to the document (Escape, audio unlock). The valley ignores it.
const onSettlementMap = (event) => !!event.target.closest?.('.town-settlement-map');
const rememberPointer = (event) =>
  onSettlementMap(event) ||
  tapGesture.down(event, event.target.closest('[data-town-plot]')?.dataset.townPlot);
const movePointer = (event) => {
  if (onSettlementMap(event)) return;
  if (!tapGesture.pressed && event.pointerType === 'mouse')
    scene?.hoverVillager(event.clientX, event.clientY);
  tapGesture.move(event);
};
const leavePointer = (event) => {
  if (!tapGesture.pressed && event.pointerType === 'mouse')
    scene?.hoverVillager(-Infinity, -Infinity);
};
const pick = (event) => onSettlementMap(event) || tapGesture.up(event);
const cancelPointer = (event) => onSettlementMap(event) || tapGesture.cancel(event);
// Camera keys move the camera of the map on screen.
const cameraKey = (event) => {
  const action = cameraKeyAction(event);
  if (action) camera()?.cameraAction(action);
};
let updateGeneration = 0;
const settings = useSettingsStore();
async function update() {
  const generation = ++updateGeneration;
  if (unavailable.value) {
    emit('cinematic-unavailable');
    emit('cinematic-ready');
    if (!awayPresentation.value) {
      emit('presentation-unavailable');
      emit('presentation-ready');
    }
    return;
  }
  if (!scene || !props.active) return;
  const labels = Object.fromEntries(
    EARTH_BUILDINGS.map((building) => [building.id, t(building.shortName)]),
  );
  const visual =
    props.nextLevel +
    JSON.stringify(
      EARTH_BUILDINGS.map(({ id }) => [
        id,
        props.town.buildings[id],
        constructionVisual(props.town.projects[id]),
        labels[id],
        props.town.buildingEras[id],
        props.town.buildingEraLevels?.[id],
      ]),
    ) +
    props.town.era +
    JSON.stringify([
      props.town.personalisation,
      props.town.displayHonours,
      props.town.displayDistinctions,
    ]);
  const newConstruction = props.construction?.serial !== lastConstruction;
  // A presentation films the town as it is now, so no rebuild may still be waiting.
  const filmed = !!mapPresentation.drawn();
  const waiting = scene.plotsPending();
  if (visual !== lastVisual || newConstruction || (filmed && waiting)) {
    const constructionId = newConstruction ? props.construction?.id : null;
    // A build from the list swaps the building at once, without the hammer cue.
    const instant = filmed || (newConstruction && !!props.construction?.instant);
    if (constructionId && !instant) {
      scene.beginConstructionCue(constructionId);
      await new Promise((resolve) => afterPaint(resolve));
      if (disposed || generation !== updateGeneration || !props.active) return;
      performanceMark('first-build-frame');
    }
    if (
      !(await loadFamilies(requiredFamilies(props.town), {
        isCurrent: () => !disposed && generation === updateGeneration && props.active,
      }))
    )
      return;
    await loadFootprints(props.town);
    if (disposed || generation !== updateGeneration || !props.active) return;
    scene.changeTown(
      props.town,
      { ...labels, mine: t('Mine') },
      Math.max(0, (props.nextLevel ?? 1) - 1),
      constructionId,
      {
        reducedMotion: props.reducedMotion,
        instant,
        // A finish tapped on the map may still be waiting for its turn.
        keepCamera: (newConstruction || waiting) && !!props.construction?.keepCamera,
      },
    );
    lastVisual = visual;
    lastConstruction = props.construction?.serial;
  }
  // A visitor watches the helmet move after the owner's puzzles; the owner's own
  // town only changes while they are in the mine.
  scene.animateCostumes = props.readOnly && !props.reducedMotion;
  dressSpaceHelmet(scene, props.town, { animate: scene.animateCostumes });
  // Before a scene takes the camera: the view it holds on to is the player's own.
  recovery.restorePose(scene);
  mapPresentation.show();
  if (valleyPresentation.value) emit('presentation-ready');
  scene.setCinematic(props.cinematic, props.town.transition);
  if (props.cinematic) {
    scene.eraFrame(cinematicProgress, props.reducedMotion);
    emit('cinematic-ready');
  }
  updateLabelActions();
  scene.setHud(hud.value);
  scene.setAvailable([...availableIds.value, ...(props.town.income.stored > 0 ? ['saloon'] : [])]);
  scene.setUpgradeable(props.cinematic ? [] : upgradeIds.value);
  scene.select(props.selected);
  scene.coachBubble = props.coachBubble;
  scene.setCoachPlot(props.coachPlot);
  scene.setMotion(motionEnabled());
  scene.setPaused(props.paused);
}
const warmAudio = () => prepareAudio(settings);
let initializing = false;
// Forget everything drawn by a scene that is going away.
function resetSceneState() {
  graphicsReady.value = false;
  lastVisual = '';
  lastConstruction = undefined;
  anchors.value = [];
  anchorLayout = '';
  for (const drawn of [eventInset, villagerLabel, plaqueLabel]) drawn.value = null;
  // An update still waiting for a frame or a download was for that scene.
  updateGeneration++;
}
// A lost context rebuilds the valley on a fresh canvas, as every map does.
const recovery = useGraphicsRecovery({
  scene: () => scene,
  release: () => {
    resetSceneState();
    const lost = scene;
    scene = null;
    return lost;
  },
  restart: () => initialize(),
  fail: (error) => showUnavailable(error),
});
const { canvasVersion, needsReload } = recovery;
const recoverGraphics = (error, contextLost = false) =>
  disposed || unavailable.value || recovery.recover(error, contextLost);
// Without 3D the village cannot be shown: say so and let the player retry. Cinematics
// and raids still end, so nothing waits on a scene that is not there.
function showUnavailable(error) {
  if (disposed || unavailable.value) return;
  unavailable.value = true;
  emit('cinematic-unavailable');
  emit('cinematic-ready');
  if (!awayPresentation.value) {
    emit('presentation-unavailable');
    emit('presentation-ready');
  }
  // Let an in-progress render finish unwinding before releasing its resources.
  nextTick(recovery.drop);
  if (props.raid) emit('raid-phase', 'The raid has passed');
  console.warn('3D town unavailable.', error);
}
const {
  reload,
  checking,
  notice,
  label: reloadLabel,
} = usePageReload({
  // Another map, or a sheet or dialog of the village.
  covered: () => [covered.value, props.paused],
});
function retryGraphics() {
  unavailable.value = false;
  resetSceneState();
  return recovery.retry();
}
// Visitors of a shared town never enter its mine.
function warmMine(id = 'mine') {
  if (id === 'mine' && !props.readOnly) prefetchBoard();
}
async function initialize() {
  if (
    scene ||
    initializing ||
    recovery.recovering ||
    disposed ||
    !props.active ||
    unavailable.value
  )
    return;
  initializing = true;
  try {
    const { TownDiorama } = await recovery.load(() => import('../../game/town/TownDiorama'));
    performanceMark('town-module-ready');
    await loadFamilies(requiredFamilies(props.town));
    await loadFootprints(props.town);
    performanceMark('assets-ready');
    if (disposed || !props.active) return;
    scene = new TownDiorama(canvas.value, {
      onSelect: choose,
      onLabels: (positions) => {
        placeSkyMoon();
        const layout = updateLabels(anchors.value, positions, anchorLayout);
        if (layout === null) placeLabels(anchors.value, labelElements, actionElements, box);
        else {
          anchorLayout = layout;
          anchors.value = positions;
        }
      },
      onCameraDistance: (distance) => emit('camera-distance', distance),
      onUnavailable: recoverGraphics,
      onVipSpend: (receipt) => emit('vip-spend', receipt),
      onGuestVip: (at) => emit('guest-vip', at),
      onFind: (tap) => emit('find', tap),
      onFindZoom: (find) => emit('find-zoom', find),
      onVillagerLabel: showValleyVillagerLabel,
      onPlaqueLabel: showPlaqueLabel,
      onEventInset: (view) => {
        eventInset.value = view;
      },
      // Once the village is on screen, warm up what the player is likely to open next.
      onFirstFrame: () =>
        scheduleWork(
          (function* () {
            yield;
            warmMine();
            const next = ERAS[ERAS.findIndex((era) => era.id === props.town.era) + 1];
            if (next?.enabled) loadFamilies(requiredFamilies({ ...props.town, era: next.id }));
            if (navigator.userActivation?.hasBeenActive) prepareAudio(settings);
            else document.addEventListener('pointerdown', warmAudio, { once: true, passive: true });
          })(),
        ),
      // A shared town is only a view: VIP guests visit the owner's own game.
      vipsHidden: props.readOnly,
    });
    scene.setReducedMotion(props.reducedMotion);
    scene.setCovered(shown.value !== HOME_SETTLEMENT);
    scene.setLiveVisitors(props.liveVisitors, props.liveVisitorTownId);
    scene.showSkyMoon(moon.value.lights);
    const opening = scene;
    await update();
    if (scene !== opening) return;
    scene.vipArrivals?.reset(true);
    startRaid();
    graphicsReady.value = true;
  } catch (error) {
    showUnavailable(error);
  } finally {
    initializing = false;
    // The context was lost before the scene was ready: the rebuild waited for this.
    if (!scene) initialize();
  }
}
const visibilityChanged = () => {
  scene?.setMotion(motionEnabled());
};
watch(
  () => [props.liveVisitors, props.liveVisitorTownId, props.reducedMotion, shownLanguage()],
  () => {
    // The app's reduced-motion setting, the one value both maps read (d.reducedMotion).
    scene?.setReducedMotion(props.reducedMotion);
    scene?.setLiveVisitors(props.liveVisitors, props.liveVisitorTownId);
  },
);
const sceneElement = ref(null);
const sides = useMapSides(sceneElement);
onMounted(() => {
  box.observe(sceneElement.value);
  document.addEventListener('visibilitychange', visibilityChanged);
  initialize();
});
watch(
  () => props.active,
  (active) => {
    if (!active) {
      updateGeneration++;
      scene?.setMotion(false);
      scene?.vipArrivals?.reset();
      return;
    }
    if (!scene) initialize();
    else {
      update();
      scene.vipArrivals?.reset(true);
      if (!scene.resize()) scene.render();
    }
  },
  { flush: 'post' },
);
function startRaid() {
  scene?.stopRaid();
  if (!props.raid || !props.active) return;
  if (props.reducedMotion || unavailable.value) {
    emit('raid-phase', 'The raid has passed');
    return;
  }
  if (scene)
    scene.playRaid(
      props.raid,
      (phase) => emit('raid-phase', phase),
      () => emit('raid-complete'),
      (cue) => emit('raid-cue', cue),
    );
}
watch(
  () => [availableIds.value, props.town.income.stored > 0],
  () => {
    if (props.active)
      scene?.setAvailable([
        ...availableIds.value,
        ...(props.town.income.stored > 0 ? ['saloon'] : []),
      ]);
  },
);
watch(
  () => props.presentation,
  () => {
    mapPresentation.restart();
    // Another settlement's presentation plays on its own map.
    if (awayPresentation.value && mapOf(presentationSettlement.value))
      shown.value = presentationSettlement.value;
    update();
  },
);
watch(
  () => props.cinematic,
  (value) => {
    cinematicProgress = 0;
    scene?.setCinematic(value, props.town.transition);
    if (value && scene) emit('cinematic-ready');
    if (value && unavailable.value) {
      emit('cinematic-unavailable');
      emit('cinematic-ready');
    }
    scene?.setUpgradeable(value ? [] : upgradeIds.value);
  },
);
// The chrome over the map: the needs row, the goal pills and how far from the sides they stand.
const hud = computed(() => ({
  needs: props.needChips.length > 0 || !!moon.value.homesteads,
  project: !!props.goalPills.project,
  commission: !!props.goalPills.commission,
  ...sides.value,
}));
watch(hud, (value) => scene?.setHud(value));
function updateLabelActions() {
  scene?.setLabelActions(
    Object.keys(indicators.value).filter((id) => TOWN_ACTIONS[indicators.value[id]]),
  );
}
watch(indicators, updateLabelActions);
watch(upgradeIds, (ids) => {
  if (props.active) scene?.setUpgradeable(props.cinematic ? [] : ids);
});
watch(
  () => props.coachPlot,
  (id) => {
    if (props.active) scene?.setCoachPlot(id);
    // Back from the mine Ada starts anew, and the overview frames her next building.
    else if (scene) scene.coachPlot = null;
  },
  // Once her bubble is on the page, so that it can be measured.
  { flush: 'post' },
);
watch(
  () => props.raid,
  (raid, previous) => {
    if (raid && previous && raid.id === previous.id) scene?.updateRaid(raid);
    else startRaid();
  },
);
watch(
  () => props.reducedMotion,
  (reduced) => {
    if (reduced) scene?.finishConstruction();
    if (reduced && props.raid) {
      scene?.stopRaid();
      emit('raid-phase', 'The raid has passed');
    }
  },
);
watch(
  () => [
    JSON.stringify(props.town.buildings),
    JSON.stringify(props.town.projects),
    JSON.stringify(props.town.buildingEras),
    JSON.stringify(props.town.buildingEraLevels),
    props.town.era,
    props.town.completedRuns,
    props.nextLevel,
    props.construction?.serial,
    shownLanguage(),
  ],
  update,
);
watch(
  () => props.selected,
  (id) => {
    if (!props.paused) scene?.select(id);
  },
);
watch(
  () => props.paused,
  (paused) => {
    visibilityChanged();
    scene?.setPaused(paused);
    if (!paused) scene?.select(props.selected);
  },
);
onBeforeUnmount(() => {
  box.disconnect();
  disposed = true;
  updateGeneration++;
  document.removeEventListener('visibilitychange', visibilityChanged);
  document.removeEventListener('pointerdown', warmAudio);
  recovery.drop();
});
</script>
<style scoped>
.town-graphics-unavailable {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 0.8rem;
  padding: 1.5rem;
  text-align: center;
  background: #eadab5;
  color: #4b3d24;
}
.town-graphics-unavailable span {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.6rem;
}
.town-graphics-unavailable button {
  font: inherit;
  padding: 0.55rem 1rem;
  border: 1px solid #b59a66;
  border-radius: 9px;
  background: #fff6dc;
  color: inherit;
  cursor: pointer;
}
.town-graphics-loading {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}
</style>
