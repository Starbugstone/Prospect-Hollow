import { Vector3 } from 'three';
import { constructionReady } from './TownRules';
import { overlapsEventInset } from './TownInset';
import { forEachWalker } from './TownWalkers';
import { TOWN_LABEL_DETAIL_DISTANCE, townLabelRank, townLabelDetail } from './TownLabels';
import { NAME_MARGIN, layoutTownLabels } from './TownLabelLayout';
import { mapHud } from './TownMapHud';
import { markerPlace, projectMarker } from './TownMarkers';

// A place that gives no width of its own is sized as an ordinary lot.
const DEFAULT_SPAN = 8;

// Screen placement of building labels, collection icons and the named-villager tag.
// Runs on every camera frame, so it reuses scratch vectors instead of cloning.
const screen = new Vector3();
const inFront = (p) => p.z > -1 && p.z < 1;
/** Names hide below this height of the view (-1 its foot, 1 its top); higher on a phone. */
export const labelFloor = (width) => (width < 600 ? -0.42 : -0.78);

// The label's draw order: the mine, the tutorial's plot and the selection, ready builds,
// the guided goal, then affordable plots; nearer labels win among equals.
function labelRank(d, id) {
  return townLabelRank({
    essential: id === 'mine',
    selected: id === d.coachPlot || id === d.selected,
    ready: constructionReady(d.town.projects[id]),
    guided: id === d.guidedPlot,
    available: d.availablePlots?.has(id),
  });
}

export function projectLabelPositions(d) {
  const cameraDistance = d.camera.position.distanceTo(d.controls.target);
  if (Math.abs(cameraDistance - (d.lastAudioDistance ?? 0)) > 0.05) {
    d.lastAudioDistance = cameraDistance;
    d.onCameraDistance?.(cameraDistance);
  }
  const distant = cameraDistance > TOWN_LABEL_DETAIL_DISTANCE;
  const width = d.canvas.clientWidth,
    height = d.canvas.clientHeight,
    town = d.town;
  // The header's pills, and on a phone the needs row under them. The canvas already ends
  // above the tab bar.
  const top = width < 600 ? 104 : 60;
  // Names keep clear of the header, the needs row, the goal pills and a notch (TownMapHud.js).
  const hud = mapHud(width, height, d.hud);
  const projected = d.anchors.map(({ id, site, position, width: labelWidth, collection, span }) => {
    // The shared marker contract (TownMarkers.js): the icon stays at its projected place,
    // sized by how wide the place is drawn, or is left out under the header.
    const marker = projectMarker(d.camera, collection, span ?? DEFAULT_SPAN, height, screen);
    const icon = markerPlace(marker, width, height, {
      top,
      shown: !overlapsEventInset(d, (marker.x * width) / 100, (marker.y * height) / 100, 48),
    });
    const p = screen.copy(position).project(d.camera);
    // A narrow phone screen would hide the suggested plot's wide label near an edge;
    // while its building is on screen the label slides inward instead.
    const edge = (side = NAME_MARGIN) => 1 - (labelWidth / 2 + side + 1) / (width / 2);
    const guided = id === d.coachPlot || id === d.guidedPlot;
    if (guided && Math.abs(p.x) < 0.98)
      p.x = Math.max(-edge(hud.left), Math.min(edge(hud.right), p.x));
    return {
      id,
      site,
      x: (p.x + 1) * 50,
      y: (1 - p.y) * 50,
      collection: icon,
      depth: p.z,
      rank: labelRank(d, id),
      inView: inFront(p) && Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.9,
      width: labelWidth,
      height: id === 'mine' ? 102 : 42,
      offsetY: id === 'mine' ? -56 : d.labelActions?.has(id) ? 24 : 0,
      action: d.labelActions?.has(id) ?? false,
      visible:
        !site &&
        !overlapsEventInset(d, ((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2, labelWidth) &&
        d.plotCache?.get(id)?.group.visible !== false &&
        (id === 'mine' ||
          town.buildings[id] > 0 ||
          !!town.projects[id] ||
          d.availablePlots?.has(id)) &&
        inFront(p) &&
        (Math.abs(p.x) * width) / 2 + labelWidth / 2 + 8 < width / 2 &&
        p.y < 0.84 &&
        p.y > labelFloor(width) &&
        townLabelDetail({
          distant,
          essential: id === 'mine',
          selected: id === d.selected || id === d.guidedPlot || id === d.coachPlot,
          attention: !!town.projects[id] || (!town.buildings[id] && d.availablePlots?.has(id)),
        }),
    };
  });
  d.onLabels(layoutTownLabels(projected, width, height, hud));
  projectVillager(d);
  projectPlaque(d);
}

// A tapped mine plaque names its honour or distinction until the next tap.
export function projectPlaque(d) {
  const root = d.namedPlaque;
  if (root?.parent !== d.world) d.namedPlaque = null;
  if (!d.namedPlaque || d.raid || d.cinematic) {
    d.onPlaqueLabel?.(null);
    return;
  }
  const p = screen.setFromMatrixPosition(root.matrixWorld);
  p.y += 0.9;
  p.project(d.camera);
  d.onPlaqueLabel?.(
    inFront(p) && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1
      ? { name: root.userData.distinctionName, x: (p.x + 1) * 50, y: (1 - p.y) * 50 }
      : null,
  );
}

// The named villager's tag follows them; it hides when they go indoors or off screen.
export function projectVillager(d) {
  const actor = d.namedVillager;
  if (
    !actor?.root.visible ||
    !actor.root.userData.villager?.name ||
    actor.root.parent !== d.world
  ) {
    d.namedVillager = null;
    d.villagerLabelPinned = false;
    d.onVillagerLabel?.(null);
    return;
  }
  if (actor.root.scale.x < 0.5 || d.raid || d.cinematic) {
    d.onVillagerLabel?.(null);
    return;
  }
  const p = screen.copy(actor.root.position);
  p.y += 1.5;
  p.project(d.camera);
  d.onVillagerLabel?.(
    Math.abs(p.x) <= 1 &&
      Math.abs(p.y) <= 1 &&
      p.z >= -1 &&
      p.z <= 1 &&
      !overlapsEventInset(
        d,
        ((p.x + 1) * d.canvas.clientWidth) / 2,
        ((1 - p.y) * d.canvas.clientHeight) / 2,
        180,
      )
      ? {
          name: actor.root.userData.villager.name,
          live: !!actor.root.userData.villager.live,
          x: (p.x + 1) * 50,
          y: (1 - p.y) * 50,
        }
      : null,
  );
}

// The named villager nearest a screen point (within 24 px), if any.
function villagerAt(d, clientX, clientY) {
  const rect = d.canvas.getBoundingClientRect();
  let nearest = null,
    distance = 24;
  forEachWalker(
    d,
    (actor) => {
      if (!actor.root.userData.villager?.name || !actor.root.visible || actor.root.scale.x < 0.5)
        return;
      const p = screen.copy(actor.root.position);
      p.y += 1;
      p.project(d.camera);
      if (p.z < -1 || p.z > 1) return;
      const delta = Math.hypot(
        rect.left + ((p.x + 1) * rect.width) / 2 - clientX,
        rect.top + ((1 - p.y) * rect.height) / 2 - clientY,
      );
      if (delta < distance) {
        nearest = actor;
        distance = delta;
      }
    },
    { animals: false },
  );
  return nearest;
}

export function selectVillager(d, actor, toggle = true) {
  const dismiss = toggle && d.villagerLabelPinned && d.namedVillager === actor;
  d.namedVillager = dismiss ? null : actor;
  d.villagerLabelPinned = !dismiss;
  d.dismissedVillager = dismiss ? actor : null;
  projectVillager(d);
}

// Pointer hover can fire many times per frame: evaluate only the latest position.
export function hoverVillager(d, clientX, clientY) {
  d.hoverPoint = [clientX, clientY];
  d.hoverFrame ||= requestAnimationFrame(() => {
    d.hoverFrame = 0;
    if (!d.disposed) showVillager(d, ...d.hoverPoint);
  });
}

// A click names (pins) the villager under the pointer; hovering names them until the
// pointer moves on. Only clicking the pinned visitor again dismisses a pinned name.
// Every settlement's map names its VIPs here (the Moon's through its own scene).
export function showVillager(d, clientX, clientY, pin = false) {
  if (!pin && d.villagerLabelPinned && d.namedVillager) return true;
  const nearest = villagerAt(d, clientX, clientY);
  if (pin && nearest) selectVillager(d, nearest);
  else if (!d.villagerLabelPinned || !d.namedVillager) {
    // A second click stays dismissed until the pointer leaves this visitor.
    if (nearest !== d.dismissedVillager) d.dismissedVillager = null;
    d.namedVillager = nearest === d.dismissedVillager ? null : nearest;
    d.villagerLabelPinned = false;
  }
  projectVillager(d);
  return !!nearest;
}
