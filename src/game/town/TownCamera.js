import { areasForSettlement, areaUnlocked } from '../../data/townPersonalisation';
import * as THREE from 'three';
import { nextGoal } from './TownRules';
import { PLOTS } from './TownLayout';
import { valleyLot } from './TownParcels';
import { GARDEN_PARCELS } from '../../data/townGardenDistrict';
import { riverCenterX } from './TownRiver';
import { keepCameraAboveTerrain } from './TownLandscape';
import { labelFloor, selectVillager } from './TownLabelProjection';
import { mapHud } from './TownMapHud';
import { TOWN_CAMERA_FOCUS_HEIGHT as CAMERA_FOCUS_HEIGHT } from '../../data/townCamera';

// Camera placement: framing the whole village (or a newcomer's first few plots on a
// phone), stepped camera controls and jumping to a live visitor.
const point = (x, y, z) => new THREE.Vector3(x, y, z);

// The orbit point stays this high above the ground, so the closest zoom brings
// the street equally near in every era.
export { CAMERA_FOCUS_HEIGHT };
export const CAMERA_MIN_DISTANCE = 7;

// The part of the map a framed town fills, from its middle (0) to its edges (±1). On a
// newcomer's phone Ada's bubble covers the foot of the map and names hide there
// (projectLabelPositions), so while she guides the first plots stand above it.
// From the village towards the camera in every overview.
const OVERVIEW_DIRECTION = point(0.28, 0.72, 0.64).normalize();
const FRAME = { top: 0.92, bottom: -0.92 };
const NEWCOMER_FRAME = { top: 0.92, bottom: -0.42 };

export function frameTown(d) {
  if (d.eventCamera) return;
  if (!d.anchors?.length) return;
  if (d.town && areasForSettlement().some((area) => areaUnlocked(d.town, area)))
    d.controls.maxDistance = Math.max(d.controls.maxDistance, 180);
  const bounds = new THREE.Box3();
  const corners = [];
  const intimate =
    d.camera.aspect < 0.8 &&
    d.town?.era === 'frontier' &&
    Object.values(d.town.buildings).filter(Boolean).length < 6;
  const goal = intimate ? (d.coachPlot ?? nextGoal(d.town)?.id) : null;
  const framing = intimate
    ? d.anchors.filter(
        ({ id }) => id === 'mine' || id === goal || d.town.buildings[id] || d.town.projects[id],
      )
    : d.anchors;
  for (const { id } of framing) {
    if (!PLOTS[id]) continue;
    const [x, z] = PLOTS[id];
    if (id === 'airport') {
      const field = valleyLot(id);
      for (const cx of [field.minX, field.maxX])
        for (const cz of [field.minZ, field.maxZ]) {
          const corner = point(cx, 8, cz);
          bounds.expandByPoint(corner);
          corners.push(corner);
        }
    }
    const parcel = GARDEN_PARCELS[id],
      halfWidth = parcel ? parcel.halfWidth + 0.8 : 3,
      halfDepth = parcel ? parcel.halfDepth + 0.8 : 3,
      height = parcel ? 8 : 5;
    bounds.expandByPoint(point(x - halfWidth, 0, z - halfDepth));
    bounds.expandByPoint(point(x + halfWidth, height, z + halfDepth));
    for (const dx of [-halfWidth, halfWidth])
      for (const y of [0, height])
        for (const dz of [-halfDepth, halfDepth]) corners.push(point(x + dx, y, z + dz));
  }
  for (const area of areasForSettlement()) {
    if (!d.town || !areaUnlocked(d.town, area)) continue;
    // Open sites are framed too: their markers invite a monument.
    area.positions.forEach(([x, z]) => {
      for (const dx of [-area.radius, area.radius])
        for (const dz of [-area.radius, area.radius]) {
          const corner = point(x + dx, 14, z + dz);
          bounds.expandByPoint(corner);
          corners.push(corner);
        }
    });
  }
  if (d.town?.personalisation?.crest) {
    const tip = point(-3.5, 13, PLOTS.mine[1] - 5);
    bounds.expandByPoint(tip);
    corners.push(tip);
  }
  // Include a glimpse of the near river from the first visit, without framing future land.
  if (d.town && !d.raid && !intimate) {
    const river = point(riverCenterX(2) + 1, 0, 2);
    bounds.expandByPoint(river);
    corners.push(river);
  }
  const target = bounds.getCenter(new THREE.Vector3());
  const direction = OVERVIEW_DIRECTION;
  const right = point(0, 1, 0).cross(direction).normalize();
  const up = direction.clone().cross(right).normalize();
  const frame = intimate && d.coachPlot ? NEWCOMER_FRAME : FRAME;
  const view = Math.tan(THREE.MathUtils.degToRad(d.camera.fov / 2));
  const vertical = (view * (frame.top - frame.bottom)) / 2;
  const horizontal = view * frame.top * d.camera.aspect;
  let distance = d.controls.minDistance;
  for (const corner of corners) {
    const offset = corner.sub(target),
      depth = offset.dot(direction);
    distance = Math.max(
      distance,
      depth + Math.abs(offset.dot(right)) / horizontal,
      depth + Math.abs(offset.dot(up)) / vertical,
    );
  }
  target.addScaledVector(up, (-view * distance * (frame.top + frame.bottom)) / 2);
  // Taller garden parcels and the airport lift the framed box's centre off the
  // ground, and zoom stopped short of that floating point. Orbit the ground point
  // on the same sight line instead: the framed view is unchanged.
  const lift = (target.y - CAMERA_FOCUS_HEIGHT) / direction.y;
  target.addScaledVector(direction, -lift);
  d.controls.target.copy(target);
  d.camera.position
    .copy(target)
    .addScaledVector(direction, Math.min(distance + lift, d.controls.maxDistance));
  settleFrame(d);
  // A short or wide map has no room for that frame above the bubble: her building alone does.
  if (d.coachPlot && !coachedPlotClear(d)) frameCoachedPlot(d);
}
function settleFrame(d) {
  d.framingTown = true;
  try {
    d.controls.update();
  } finally {
    d.framingTown = false;
  }
}

// Ada's bubble (TownCoach.vue): at most 460 px wide at the foot of the map, 156 px high with
// the gap below it for three lines and its buttons, or as high as it measures (`coachBubble`).
// A phone on its side has no rows left above it, so there it stands at the left, 46% of the
// width and at most 380 px, beside a notch: 48 px are kept for one, or as far as it measures
// (`hud`). A name hangs from 13 px above its place to 29 px below it.
const COACHED_DISTANCE = 32,
  BUBBLE = { width: 460, height: 156, gap: 10 },
  SIDE_BUBBLE = { width: 380, share: 0.46 },
  NOTCH = 48,
  NAME = { above: 13, below: 29, side: 56 };
const coachedPoint = (d) => {
  const [x, z] = PLOTS[d.coachPlot];
  d.camera.updateMatrixWorld();
  return point(x, 0.2, z + 1.85).project(d.camera);
};
const bubbleHeight = (d) => Math.max(BUBBLE.height, (d.coachBubble?.() ?? 0) + BUBBLE.gap);
// The part of the map the header and the bubble leave free, in CSS pixels.
function freeArea(d) {
  const { clientWidth: width, clientHeight: height } = d.canvas;
  const { top } = mapHud(width, height, d.hud);
  const side = width > height * 1.4 && height < 420;
  const notch = (inset = 0) => Math.max(NOTCH, inset);
  return {
    side,
    top,
    bottom: side ? height : height - bubbleHeight(d),
    left: side ? notch(d.hud?.left) + Math.min(width * SIDE_BUBBLE.share, SIDE_BUBBLE.width) : 0,
    right: side ? width - notch(d.hud?.right) : width,
  };
}
function coachedPlotClear(d) {
  if (!PLOTS[d.coachPlot] || !d.canvas?.clientHeight) return true;
  const { clientWidth: width, clientHeight: height } = d.canvas;
  const p = coachedPoint(d),
    x = ((p.x + 1) * width) / 2,
    y = ((1 - p.y) * height) / 2,
    free = freeArea(d);
  if (Math.abs(p.z) >= 1 || Math.abs(p.x) >= 0.95 || y - NAME.above < free.top) return false;
  if (p.y <= labelFloor(width)) return false;
  const above = y + NAME.below <= free.bottom;
  if (free.side) return above && x - NAME.side >= free.left && x + NAME.side <= free.right;
  // A name near the side slides inward (projectLabelPositions).
  const offCentre = Math.min(Math.abs(x - width / 2), width / 2 - NAME.side - 9);
  return above || offCentre > Math.min(BUBBLE.width, width) / 2 + NAME.side;
}
// Frames Ada's building alone, its name in the middle of the free part of the map. The view
// slides over the ground from the overview's own heading and distance: from a view the
// player lowered to the ground the same slide would run far out of the valley.
function frameCoachedPlot(d) {
  const { clientWidth: width, clientHeight: height } = d.canvas;
  const free = freeArea(d);
  const middle = (free.top + height - bubbleHeight(d) + NAME.above - NAME.below) / 2;
  // On a very low map the building itself still needs some room under the header.
  const row = free.side ? Math.max(free.top + NAME.above + 30, middle) : middle;
  const wantedY = Math.max(1 - (2 * row) / height, labelFloor(width) + 0.02);
  const wantedX = free.side ? (free.left + free.right) / width - 1 : null;
  const view = Math.tan(THREE.MathUtils.degToRad(d.camera.fov / 2));
  const [x, z] = PLOTS[d.coachPlot];
  d.controls.target.set(x, CAMERA_FOCUS_HEIGHT, z);
  d.camera.position.copy(d.controls.target).addScaledVector(OVERVIEW_DIRECTION, COACHED_DISTANCE);
  settleFrame(d);
  // Sliding also changes the depth a little, so a few steps settle it.
  for (let step = 0; step < 6; step++) {
    const sight = d.controls.target.clone().sub(d.camera.position).normalize();
    const ahead = point(sight.x, 0, sight.z).normalize();
    const depth = point(x, 0.2, z + 1.85)
      .sub(d.camera.position)
      .dot(sight);
    const rise = ahead.dot(point(0, 1, 0).addScaledVector(sight, -sight.y).normalize());
    const at = coachedPoint(d);
    const slide = ahead
      .clone()
      .multiplyScalar(
        ((at.y - wantedY) * depth * view) / (rise + wantedY * view * ahead.dot(sight)),
      );
    if (wantedX !== null)
      slide.addScaledVector(
        ahead.cross(point(0, 1, 0)),
        (at.x - wantedX) * depth * view * d.camera.aspect,
      );
    d.controls.target.add(slide);
    d.camera.position.add(slide);
    settleFrame(d);
  }
}

// The keyboard's stepped camera moves, shared by every settlement map. `reset` frames
// the map's overview through its own frameTown().
export function cameraAction(d, action) {
  if (!d.controls.enabled) return;
  d.overview = action === 'reset';
  if (action === 'in') d.controls.dollyIn(1 / 1.18);
  if (action === 'out') d.controls.dollyOut(1 / 1.18);
  if (action === 'left') d.controls.rotateLeft(Math.PI / 8);
  if (action === 'right') d.controls.rotateLeft(-Math.PI / 8);
  if (action === 'up') d.controls.rotateUp(Math.PI / 18);
  if (action === 'down') d.controls.rotateUp(-Math.PI / 18);
  if (action === 'reset') d.frameTown();
}

// A live visitor still in the valley whom the camera may turn to now, or null.
function findableVisitor(d, id) {
  if (d.raid || d.cinematic || d.presentation || d.eventCamera) return null;
  const actor = d.liveVisitors?.actors.find(
    (entry) => entry.liveId === String(id) && entry.leavingAt === undefined,
  );
  return actor?.root.visible && actor.root.parent === d.world ? actor : null;
}
/** Whether `findVisitor` would show this live visitor, without moving the camera. */
export const canFindVisitor = (d, id) => !!findableVisitor(d, id);
export function findVisitor(d, id) {
  const actor = findableVisitor(d, id);
  if (!actor) return false;
  const target = actor.root.position.clone().add(point(0, 1, 0));
  const offset = d.camera.position.clone().sub(d.controls.target).normalize().multiplyScalar(16);
  d.controls.target.copy(target);
  d.camera.position.copy(target).add(offset);
  keepCameraAboveTerrain(d.camera.position, target);
  d.overview = false;
  d.controls.update();
  selectVillager(d, actor, false);
  d.render();
  return true;
}

/**
 * Explicit navigation (a Build row, a notice, a link) turns the orbit to a place at
 * `distance`, keeping the camera's heading and staying above the map's own ground
 * (`d.terrainHeight`, the valley's by default). Shared by every settlement map; a tap
 * never comes through here.
 */
export function focusCamera(d, [x, z], distance) {
  // Panels pause player controls; their own focus requests still move the camera.
  // Scripted cameras retain priority over these requests.
  if (d.raid || d.cinematic || d.presentation || d.eventCamera) return false;
  const target = point(x, 2, z);
  const offset = d.camera.position
    .clone()
    .sub(d.controls.target)
    .normalize()
    .multiplyScalar(distance);
  d.controls.target.copy(target);
  d.camera.position.copy(target).add(offset);
  keepCameraAboveTerrain(d.camera.position, target, undefined, d.terrainHeight);
  d.overview = false;
  d.controls.update();
  d.render();
  return true;
}

export function focusTownPlace(d, id) {
  const area = areasForSettlement().find((a) => a.id === id);
  const position = PLOTS[id] ?? area?.positions[0];
  if (!position || !focusCamera(d, position, area ? 32 : 19)) return false;
  if (id === d.coachPlot && !coachedPlotClear(d)) {
    frameCoachedPlot(d);
    d.render();
  }
  return true;
}
