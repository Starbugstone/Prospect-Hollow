import { setTownAtmosphere, horizonMaterial } from './TownAtmosphere';
import { TOWN_CAMERA_POSITION } from '../../data/townCamera';

import { navigationScene, releaseNavigation } from './NavigationDebug';

import {
  clearFrameContext,
  frameEnd,
  frameStart,
  setFrameContext,
  slowEnd,
  slowStart,
  watchLongTasks,
} from './TownProfiler';

import { TownLiveVisitors } from './TownLiveVisitors';
import { vipVisitor } from '../../data/villagers';
import { updateTownLocomotion } from './TownLocomotion';
import { MINE_SHAFT, addMineShaft } from './TownMineShaft';
import { mineHillsideHeight } from './TownMineHillside';
import { TownPresentation } from './TownPresentation';
import { cleanUp, discardEffect } from './TownEffect';
import { ERA_CONSTRUCTION } from '../../data/mineEvolution';

import {
  adaptRenderQuality,
  aimAt,
  createTownRenderer,
  loseContext,
  requestTownFrame,
  watchContextLoss,
} from './TownRenderer';
import { updateTownShadowCoverage } from './TownShadows';
import { TownUpgradeGlow } from './TownUpgradeGlow';
import * as THREE from 'three';

import {
  updateEventCamera,
  beginEventCamera,
  restoreEventCamera,
  renderEventInset,
} from './TownEventCamera';
import { TownPrimitives } from './TownPrimitives';
import { TownFramePacer } from './TownFramePacer';
import { disposeInsetCache } from './TownInset';
import * as plots from './TownPlots';
import { populateLife } from './TownPopulation';
import {
  CAMERA_FOCUS_HEIGHT,
  CAMERA_MIN_DISTANCE,
  cameraAction,
  canFindVisitor,
  findVisitor,
  frameTown,
  focusTownPlace,
} from './TownCamera';
import {
  hoverVillager,
  projectLabelPositions,
  projectPlaque,
  projectVillager,
  selectVillager,
  showVillager,
} from './TownLabelProjection';
import { addHorse, addPerson, animatePerson, setVillagerIdentity } from './TownPeople';
import { createTownControls, syncTownControls } from './TownControls';

import { TownFrameCache } from './TownFrameCache';
import { TownStatics } from './TownStatics';
import { TownActors } from './TownActors';

import { renderBuilding } from './buildings/BuildingRenderer';

import { TownRaid } from './TownActivity';
import { TownEraIncident } from './TownEraIncident';
import { eventKind } from '../../data/townEvents';
import { plotUnlocked } from './TownRules';
import { AREA_BY_ID, areaUnlocked } from '../../data/townLandmarks';
import { spaceHelmetTargets } from './TownSpaceHelmet';
import { hiddenFindTap } from './TownHiddenFinds';
import { wanderersTargets } from './TownWanderers';
import { buildLandscape, groundHeight, keepCameraAboveTerrain } from './TownLandscape';

import { PLOTS } from './TownLayout';
import { parcelContains, valleyLot, valleySites } from './TownParcels';
import { TownSkyMoon } from './TownSkyMoon';
import { parcelOutlineMesh } from './TownParcelOutline';

export { PLOTS } from './TownLayout';
const point = (x, y, z) => new THREE.Vector3(x, y, z);

// Original geometry shares static scenery batches and animated actor instances.
export class TownDiorama extends TownPrimitives {
  // `options` holds the owner's callbacks (onSelect, onLabels, onCameraDistance,
  // onUnavailable, onVillagerLabel, onEventInset, onVipSpend, onGuestVip, onFind,
  // onFindZoom, onFirstFrame)
  // and `vipsHidden` for a read-only shared town.
  constructor(canvas, options = {}) {
    super();
    this.deferLife = true;
    this.generation = 0;
    navigationScene(this);
    this.canvas = canvas;
    Object.assign(this, options);
    this.scene = new THREE.Scene();
    // drawFrame() updates world matrices once for all of a frame's render calls.
    this.scene.matrixWorldAutoUpdate = false;
    setTownAtmosphere(this.scene);
    // Reach the full fog on the far side of the town from the widest orbit (360).
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 700);
    this.camera.position.set(...TOWN_CAMERA_POSITION);
    Object.assign(this, createTownRenderer(canvas, { exposure: 1.25 }));
    // The valley's scenery stands still: its shadows redraw only when asked.
    this.renderer.shadowMap.autoUpdate = false;
    this.scene.add(new THREE.HemisphereLight('#e1eff7', '#ba9460', 2.1));
    const sun = new THREE.DirectionalLight('#ffe3ad', 3.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.renderQuality.shadowSize, this.renderQuality.shadowSize);
    sun.shadow.normalBias = 0.025;
    sun.shadow.bias = -0.0001;
    this.scene.add(sun);
    this.sun = sun;
    updateTownShadowCoverage(this, []);
    this.scene.add(new THREE.DirectionalLight('#cde5e7', 0.65));
    this.scene.children.forEach((object) => {
      if (object.isLight) object.layers.enable(2);
    });
    this.frameCache = new TownFrameCache(this.renderer, this.renderQuality.cacheSamples);
    watchLongTasks();
    setFrameContext(this, () => {
      let objects = 0,
        frozen = 0;
      this.scene.traverse((object) => {
        objects++;
        if (!object.matrixAutoUpdate) frozen++;
      });
      return {
        dpr: this.renderer.getPixelRatio(),
        tier: this.renderQuality.tier,
        cacheSamples: this.frameCache.target.samples,
        shadowMap: this.sun.shadow.mapSize.x,
        drawingBuffer: [this.canvas.width, this.canvas.height],
        sceneObjects: objects,
        frozenObjects: frozen,
        staticBatches: this.buildingRenderer.meshes.length + this.sceneryRenderer.meshes.length,
      };
    });
    this.upgradeGlow = new TownUpgradeGlow(this.scene);
    this.skyMoon = new TownSkyMoon(this.scene);
    this.raycaster = new THREE.Raycaster();
    this.raycaster.layers.enable(1);
    this.elapsed = 0;
    this.lastFrame = 0;
    this.landscape = buildLandscape(this);
    this.scene.add(this.landscape);
    this.actorRenderer = new TownActors(this.scene);
    this.sceneryRenderer = new TownStatics(this.scene);
    this.sceneryRenderer.rebuild([this.landscape]);
    this.buildingRenderer = new TownStatics(this.scene);
    this.controls = createTownControls(this.camera, canvas.parentElement);
    this.controls.target.set(0, CAMERA_FOCUS_HEIGHT, 0);
    this.controls.minDistance = CAMERA_MIN_DISTANCE;
    this.controls.maxDistance = 110;
    this.controls.minPolarAngle = 0.25;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.controls.update();
    this.overview = true;
    this.beginCameraGesture = () => {
      this.cameraGesture = true;
    };
    this.endCameraGesture = () => {
      this.cameraGesture = false;
    };
    this.controls.addEventListener('start', this.beginCameraGesture);
    this.controls.addEventListener('end', this.endCameraGesture);
    this.cameraChanged = () => {
      // A building tap also starts an OrbitControls gesture. Only camera movement
      // should stop framing the town when a newly unlocked parcel expands it.
      if (this.cameraGesture && !this.framingTown) this.overview = false;
      if (
        keepCameraAboveTerrain(
          this.camera.position,
          this.controls.target,
          this.controls.minPolarAngle,
        )
      )
        this.controls.update();
      // Pointer events can arrive faster than frames. Render only the latest pose.
      requestTownFrame(this);
    };
    this.controls.addEventListener('change', this.cameraChanged);
    this.tick = this.tick.bind(this);
    this.resize = this.resize.bind(this);
    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(canvas);
    this.resize();
    this.prepareConstructionCue();
    this.unwatchContext = watchContextLoss(this);
  }
  // The owner disposes this scene while the context is lost, then rebuilds it on a
  // fresh canvas: the recovery every settlement map shares (TownRenderer).
  handleContextLoss(event) {
    loseContext(this, event);
  }
  // three would otherwise update every world matrix again inside each render call
  // (static cache, foreground, inset). Update once per drawn frame instead.
  drawFrame(refresh = false) {
    try {
      this.scene?.updateMatrixWorld();
      // Villagers outside the view are left out of the instances. The event inset
      // shows another part of the town, so it keeps everyone.
      const cull = this.camera && !this.eventInsetVisible;
      if (cull) this.camera.updateMatrixWorld();
      this.actorRenderer?.update(this.scene, cull ? [this.camera] : null);
      this.staticScenery?.movingParts?.update(this.scene);
      this.skyMoon?.follow(this.camera);
      this.frameCache.render(this.scene, this.camera, refresh);
      renderEventInset(this);
      return true;
    } catch (error) {
      this.contextUnavailable = true;
      this.renderer.setAnimationLoop(null);
      this.onUnavailable?.(error);
      return false;
    }
  }
  // The plot lifecycle (building, swapping, construction reveals and full rebuilds)
  // lives in TownPlots; these methods keep the diorama's API for callers and tests.
  buildPlot(...args) {
    return plots.buildPlot(this, ...args);
  }
  plotSignatures(...args) {
    return plots.plotSignatures(this, ...args);
  }
  topologySignature(...args) {
    return plots.topologySignature(this, ...args);
  }
  prepareConstructionCue(...args) {
    return plots.prepareConstructionCue(this, ...args);
  }
  beginConstructionCue(...args) {
    return plots.beginConstructionCue(this, ...args);
  }
  changeTown(...args) {
    return plots.changeTown(this, ...args);
  }
  plotFootprints(...args) {
    return plots.plotFootprints(this, ...args);
  }
  discardPlotWork(...args) {
    return plots.discardPlotWork(this, ...args);
  }
  plotVacant(...args) {
    return plots.plotVacant(this, ...args);
  }
  tryActivatePlot(...args) {
    return plots.tryActivatePlot(this, ...args);
  }
  plotsPending(...args) {
    return plots.plotsPending(this, ...args);
  }
  refreshServiceDrops(...args) {
    return plots.refreshServiceDrops(this, ...args);
  }
  update(...args) {
    return plots.rebuildTown(this, ...args);
  }
  repairAnimalLife(...args) {
    return plots.repairAnimalLife(this, ...args);
  }
  finishConstruction(...args) {
    return plots.finishConstruction(this, ...args);
  }
  // Labels, the named-villager tag and camera framing live in TownLabelProjection and
  // TownCamera; the life population in TownPopulation.
  *populateLife(town) {
    yield* populateLife(this, town);
  }
  showVillager(clientX, clientY, pin) {
    return showVillager(this, clientX, clientY, pin);
  }
  hoverVillager(clientX, clientY) {
    hoverVillager(this, clientX, clientY);
  }
  selectVillager(actor, toggle) {
    selectVillager(this, actor, toggle);
  }
  projectVillager() {
    projectVillager(this);
  }
  projectLabelPositions() {
    projectLabelPositions(this);
  }
  focusPlace(id) {
    return focusTownPlace(this, id);
  }
  frameTown() {
    frameTown(this);
  }
  cameraAction(action) {
    cameraAction(this, action);
  }
  canFindVisitor(id) {
    return canFindVisitor(this, id);
  }
  findVisitor(id) {
    return findVisitor(this, id);
  }
  building(parent, id, stage, label, framing = false) {
    renderBuilding({ town: this, parent, kind: id, level: stage, label, construction: framing });
  }
  mine(parent, label) {
    addMineShaft(this, parent);
    const entry = this.group(
      parent,
      0,
      MINE_SHAFT.portalFloor - parent.position.y,
      MINE_SHAFT.portalZ - PLOTS.mine[1],
    );
    entry.name = 'Sunken mine entrance';
    this.sign(entry, label, 1.8, 0, 2.38, 0.4);
  }
  drawVip(seed, visit = 0) {
    return this.vipsHidden ? null : vipVisitor(seed, visit);
  }
  // Villagers are built and animated in TownPeople; these keep the diorama's API.
  person(options) {
    return addPerson(this, options);
  }
  setVillagerIdentity(actor, identity, outfitSeed) {
    setVillagerIdentity(this, actor, identity, outfitSeed);
  }
  animatePerson(actor, time) {
    animatePerson(this, actor, time);
  }
  horse(x, z, rotation, scale) {
    addHorse(this, x, z, rotation, scale);
  }
  setUpgradeable(ids) {
    if (this.upgradeGlow.setAvailable(ids)) this.render();
  }
  // The tutorial's plot keeps its label, and the overview frames it when Ada starts to guide.
  // A later step follows a tap in the village, which never moves the camera (AGENTS.md):
  // her "Show me" does. A camera the player moved stays where it is.
  setCoachPlot(id) {
    if ((this.coachPlot ?? null) === (id ?? null)) return;
    const arriving = !this.coachPlot;
    this.coachPlot = id ?? null;
    if (arriving && this.overview) this.frameTown();
    this.render();
  }
  setAvailable(ids) {
    const key = ids.join(',');
    if (this.availableKey === key) return;
    this.availableKey = key;
    this.availablePlots = new Set(ids);
    this.render();
  }
  // The map chrome over the view, `{ needs, project, commission, left, right }`: names keep clear of it
  // (TownMapHud.js).
  setHud(hud) {
    const { needs, project, commission, left, right } = hud ?? {};
    const key = [!!needs, !!project, !!commission, left, right].join();
    if (key === this.hudKey) return;
    this.hudKey = key;
    this.hud = hud;
    this.render();
  }
  setLabelActions(ids) {
    const key = ids.join(',');
    if (key === this.labelActionKey) return;
    this.labelActionKey = key;
    this.labelActions = new Set(ids);
    this.render();
  }
  // The valley's Moon, fixed in the world; the scene above it keeps only its tap target.
  showSkyMoon(lights) {
    if (this.skyMoon?.show(lights)) this.render();
  }
  skyMoonPoint() {
    return this.skyMoon?.screenPoint(this.camera) ?? { visible: false };
  }
  select(id) {
    if (this.selected === id && this.selection?.parent === this.world) return;
    this.selected = id;
    if (this.selection) {
      this.world.remove(this.selection);
      this.selection.geometry.dispose();
      this.selection.material.dispose();
    }
    // The outline follows the parcel's own shape: a plot's rectangle or a site's
    // circle. Moon buildings have no valley parcel to outline.
    const parcel = this.parcelOf(id);
    if (!parcel) {
      this.selection = null;
      this.render();
      return;
    }
    this.selection = parcelOutlineMesh(parcel);
    horizonMaterial(this.selection.material);
    // Plots sit on the level town floor; a site follows its own ground.
    const ground = parcel.kind === 'site' ? groundHeight(parcel.x, parcel.z) : 0;
    this.selection.position.set(parcel.x, ground + 0.095, parcel.z);
    this.world.add(this.selection);
    this.render();
  }
  // A redrawn plot's parcel can change size: its outline is redrawn with it.
  refreshSelection(id) {
    if (this.selected !== id) return;
    this.selected = undefined;
    this.select(id);
  }
  // A plot's drawn parcel (its lot before the town is drawn) or a monument site's circle.
  parcelOf(id) {
    if (PLOTS[id]) return this.parcels?.get(id) ?? valleyLot(id);
    return valleySites().find((site) => site.id === id) ?? null;
  }
  selectInsetVisitor() {
    const actor = this.vipArrivals?.active?.actor;
    if (
      !this.eventInsetVisible ||
      !actor ||
      this.raid ||
      this.cinematic ||
      this.presentation ||
      this.eventCamera
    )
      return;
    this.selectVillager(actor);
    this.render();
  }
  pick(clientX, clientY) {
    // A hidden find is small and easily covered, so finding it wins over people and
    // plots. Asking to zoom in never does: only a tap nothing else answers shows it.
    const tap = hiddenFindTap(this, this.findTargets(), clientX, clientY);
    if (tap && !tap.zoom) this.onFind?.(tap);
    else if (!this.pickTown(clientX, clientY) && tap?.zoom) this.onFindZoom?.(tap.find);
  }
  // Everything on the map a hidden find can be mistaken for (see `hiddenFindTap`).
  findTargets() {
    return [...wanderersTargets(this.animals), ...spaceHelmetTargets(this)];
  }
  // Names a villager or opens a plot, site or plaque under the tap; false when none.
  pickTown(clientX, clientY) {
    if (this.showVillager(clientX, clientY, true)) return true;
    if (!aimAt(this.raycaster, this.camera, this.canvas, clientX, clientY)) return false;
    // Monument sites are scenery; a tap on one opens its card like a plot. The mine works
    // and its hill answer for the mine, so its whole structure enters, not only the portal.
    const mine = ['mine-works', 'mine-hillside'].map(
      (id) => this.staticScenery?.entries.get(id)?.group,
    );
    const scenery = ['personal-areas', 'mine-plaque', 'mine-works', 'mine-hillside']
      .map((id) => this.staticScenery?.entries.get(id)?.group)
      .filter(Boolean);
    const owner = (object) => {
      while (
        object &&
        !mine.includes(object) &&
        !object.userData.plot &&
        !object.userData.monumentSite &&
        !object.userData.distinction
      )
        object = object.parent;
      return object;
    };
    let object = null;
    for (const hit of this.raycaster.intersectObjects([...this.targets, ...scenery], true)) {
      object = owner(hit.object);
      // The hill blends into the plain and the valley slopes at its edges. Only the mound
      // it raises around the portal is the mine; a tap on a slope looks past it.
      if (
        object !== mine[1] ||
        mineHillsideHeight(hit.point.x, hit.point.z, PLOTS.mine[1], 0) >= 0.5
      )
        break;
      object = null;
    }
    // A tap on the mine plaque names its honour; a second tap or any other one hides it.
    const plaque = object?.userData.distinction ? object : null;
    this.namedPlaque = plaque && this.namedPlaque !== plaque ? plaque : null;
    projectPlaque(this);
    if (plaque) {
      this.render();
      return true;
    }
    if (object) {
      this.onSelect(
        mine.includes(object) ? 'mine' : (object.userData.plot ?? object.userData.monumentSite),
      );
      return true;
    }
    const ground = this.raycaster.ray.intersectPlane(
      new THREE.Plane(point(0, 1, 0), -0.08),
      new THREE.Vector3(),
    );
    if (!ground) return false;
    // The ground under a tap answers for the plot whose parcel covers it (the nearest
    // centre where drawn parcels meet), then for an open monument site.
    let plot = null,
      nearest = Infinity;
    for (const id of Object.keys(PLOTS)) {
      if (id === 'mine' || !plotUnlocked(this.town, id)) continue;
      const parcel = this.parcelOf(id);
      if (!parcelContains(parcel, ground.x, ground.z)) continue;
      const distance = Math.hypot(ground.x - parcel.x, ground.z - parcel.z);
      if (distance < nearest) [plot, nearest] = [id, distance];
    }
    if (plot) {
      this.onSelect(plot);
      return true;
    }
    const site = valleySites().find(
      (site) =>
        areaUnlocked(this.town, AREA_BY_ID[site.id]) && parcelContains(site, ground.x, ground.z),
    );
    if (site) this.onSelect(site.id);
    return !!site;
  }
  resize() {
    const width = this.canvas.clientWidth,
      height = this.canvas.clientHeight;
    if (!width || !height) {
      this.wasHidden = true;
      return;
    }
    if (width === this.width && height === this.height) {
      if (!this.wasHidden) return;
      this.wasHidden = false;
      this.render();
      return true;
    }
    this.wasHidden = false;
    this.width = width;
    this.height = height;
    this.camera.aspect = width / height;
    this.camera.fov = width / height < 0.7 ? 62 : width / height < 1.1 ? 48 : 40;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    if (this.overview) this.frameTown();
    this.render();
    return true;
  }
  rebuildActors() {
    this.manualBlockers = [];
    const traffic = new Set(this.trafficActors ?? []);
    this.scene.traverse((root) => {
      const actor = root.userData.locomotionActor;
      if (!actor?.manual || actor.transportVisitor || actor.liveVisitor) return;
      // A mounted rider shares the carrier's traffic footprint. Registering a
      // second pedestrian footprint makes the horse yield to its own rider.
      for (let parent = root.parent; parent; parent = parent.parent)
        if (traffic.has(parent)) return;
      this.manualBlockers.push(actor);
    });
    this.actorRenderer.rebuild(
      [...(this.world?.children ?? []), ...(this.raid?.root.children ?? [])].filter(
        (child) => child.userData.animated,
      ),
    );
  }
  render() {
    if (
      this.contextUnavailable ||
      !this.world ||
      !this.canvas.clientWidth ||
      !this.canvas.clientHeight
    )
      return;
    const started = frameStart(),
      slow = slowStart();
    if (this.drawFrame(true)) this.projectLabels();
    frameEnd('render', started);
    slowEnd('slow-render', slow);
  }
  projectLabels() {
    const started = frameStart();
    this.projectLabelPositions();
    frameEnd('labels', started);
  }

  tick(now) {
    const started = frameStart(),
      slow = slowStart();
    try {
      if (this.contextUnavailable) return;
      const pacer = (this.pacer ??= new TownFramePacer());
      if (!pacer.due(now)) return;
      const frameTime = pacer.frameTime;
      if (
        frameTime !== null &&
        !this.cameraGesture &&
        !this.presentation &&
        (!this.cinematic || this.cinematic.finished) &&
        !this.construction
      )
        adaptRenderQuality(this, frameTime);
      const activeDelta = this.lastFrame ? Math.max(0, (now - this.lastFrame) / 1000) : 0;
      this.activeElapsed = (this.activeElapsed ?? 0) + activeDelta;
      this.lastFrame = now;
      // Prepared routes need one sample per displayed frame, not repeated physics
      // catch-up steps. Preserve real-time speed down to 4 FPS; bound long stalls.
      const movementDelta = Math.min(activeDelta, 0.25);
      if (movementDelta > 0) {
        this.elapsed += movementDelta;
        this.actors?.forEach((actor) => this.animatePerson(actor, this.elapsed));
        this.motions?.forEach((motion) => motion(this.elapsed));
        this.vipArrivals?.update();
        this.liveVisitors?.update();
        updateTownLocomotion(this, movementDelta);
      }
      if (this.waterMaterial) this.waterMaterial.uniforms.time.value = this.elapsed;
      this.tryActivatePlot();
      if (this.construction?.update(this.activeElapsed)) this.finishConstruction();
      this.advanceRaid(() => {
        if (this.raid.update(this.elapsed)) this.stopRaid();
      });
      const eventCameraMoved = updateEventCamera(this);
      // Advance life during camera motion too; its scheduled render draws the new pose.
      if (this.cameraFrame || this.presentation || (this.cinematic && !this.cinematic.finished))
        return;
      if (this.drawFrame()) {
        if (eventCameraMoved) this.projectLabels();
        else this.projectVillager();
      }
    } finally {
      frameEnd('tick', started);
      slowEnd('slow-tick', slow);
    }
  }
  // Without its raid the story still goes on, and the map stays.
  playRaid(event, onPhase, onComplete, onCue) {
    this.stopRaid();
    try {
      beginEventCamera(this);
      const Incident = eventKind(event) === 'bandits' ? TownRaid : TownEraIncident;
      this.raid = new Incident(
        this,
        event,
        PLOTS,
        (phase) => {
          onPhase(phase);
        },
        onComplete,
        onCue,
      );
      this.rebuildActors();
      this.render();
    } catch (error) {
      this.endRaid(error, onPhase);
    }
  }
  updateRaid(event) {
    if (this.raid?.event.id !== event.id) return;
    this.advanceRaid(() => {
      this.raid.updateEvent(event);
      this.rebuildActors();
      this.render();
    });
  }
  // A raid that fails on its way ends there: the map keeps drawing, the player gets the
  // camera back and can continue the story.
  advanceRaid(step) {
    const { raid } = this;
    if (!raid) return;
    try {
      step();
    } catch (error) {
      this.endRaid(error, raid.onPhase);
    }
  }
  endRaid(error, onPhase) {
    console.error('Raid unavailable.', error);
    this.takeRaidAway();
    cleanUp(() => onPhase('The raid has passed'));
  }
  // The one way to take a raid off the map. The villagers return and the raid is hidden
  // first, so neither depends on a cleanup or a redraw that may fail as well.
  takeRaidAway() {
    const { raid } = this;
    this.raid = null;
    cleanUp(
      () => raid?.civilians?.forEach(([actor, visible]) => (actor.visible = visible)),
      () => raid && discardEffect(raid),
      () => restoreEventCamera(this),
      () => this.rebuildActors(),
      () => this.render(),
    );
  }
  stopRaid() {
    if (this.raid) this.takeRaidAway();
  }
  setPresentation(definition) {
    const { presentation } = this;
    // Every unveiling has the same id: the definition tells one from the next.
    if (definition ? presentation?.definition === definition : !presentation && !this.eventCamera)
      return;
    this.presentation = null;
    try {
      presentation?.dispose();
      if (definition && TownPresentation.supports(definition.id))
        this.presentation = new TownPresentation(this, definition);
    } finally {
      // Also after a rebuild that ended the last one, and when a new one cannot start.
      restoreEventCamera(this);
      this.render();
    }
  }
  presentationFrame(time, still = false) {
    this.presentation?.frame(time, still);
  }
  setCinematic(enabled, transition = this.town.transition) {
    if (!!this.cinematic === enabled) return;
    if (enabled) {
      if (!transition) return;
      try {
        this.cinematic = {
          plotIds: new Set(this.plotCache?.keys()),
          presentation: new TownPresentation(this, {
            id: 'era-mine',
            from: transition.from,
            to: transition.to,
          }),
          finished: false,
        };
      } finally {
        restoreEventCamera(this);
      }
      this.overview = false;
    } else {
      const presentation = this.cinematic?.presentation;
      this.cinematic = null;
      for (const { group } of this.plotCache?.values() ?? []) {
        if (group.userData.revealAfterCinematic) {
          group.visible = true;
          delete group.userData.revealAfterCinematic;
        }
      }
      this.buildingRenderer?.refreshVisibility();
      if (this.frameCache) this.frameCache.valid = false;
      try {
        presentation?.dispose();
      } finally {
        restoreEventCamera(this);
      }
      this.render();
    }
    syncTownControls(this);
  }
  eraFrame(progress, still = false) {
    if (!this.cinematic) return;
    this.cinematic.finished = progress >= 1;
    this.cinematic.presentation.frame(progress * ERA_CONSTRUCTION.duration, still);
  }
  /**
   * The app's reduced-motion setting, one value for every settlement map
   * (docs/era-architecture.md#reduced-motion): effects, reveals, camera flights and
   * decorative motion stop; villagers and vehicles keep moving. Live visitors stand still.
   */
  setReducedMotion(value) {
    this.reducedMotion = !!value;
  }
  setLiveVisitors(visitors, townKey = null) {
    this.livePresenceEnabled = true;
    // Existing saves may still contain the obsolete queued guest. Presence owns
    // only that guest slot; ordinary transport and random VIPs remain intact.
    if (this.vipArrivals?.guest) {
      const actor = this.vipArrivals.guest.actor;
      this.vipArrivals.actors = this.vipArrivals.actors.filter((item) => item !== actor);
      this.clearGroup(actor.root);
      this.vipArrivals.guest = null;
    }
    this.liveVisitors ??= new TownLiveVisitors(this);
    this.liveVisitors.sync(visitors, townKey);
  }
  setPaused(paused) {
    if (this.paused !== paused) {
      this.lastFrame = 0;
      this.pacer?.reset();
      if (paused) this.construction?.pause();
      else this.construction?.resume();
    }
    this.paused = paused;
    syncTownControls(this);
  }
  // Another settlement's map (the Moon) drawn over the valley keeps the valley's camera
  // still: its drags, wheel and pinches belong to that map.
  setCovered(covered) {
    this.covered = covered;
    syncTownControls(this);
  }
  // The village always lives while it is shown; only a hidden or paused view stops.
  setMotion(enabled) {
    if (this.motionEnabled === enabled) return;
    this.motionEnabled = enabled;
    if (enabled) this.construction?.resume();
    else this.construction?.pause();
    this.lastFrame = 0;
    this.pacer?.reset();
    this.renderQuality?.resetWindow();
    this.renderer.setAnimationLoop(enabled && !this.contextUnavailable ? this.tick : null);
  }
  dispose() {
    clearFrameContext(this);
    this.generation++;
    this.cancelAnimalWork?.();
    this.cancelLifeWork?.();
    this.cancelFinishWork?.();
    this.cancelRouteWork?.();
    this.disposed = true;
    // First what would still act: it must end even if freeing something below fails.
    this.unwatchContext?.();
    this.renderer.setAnimationLoop(null);
    cancelAnimationFrame(this.cameraFrame);
    cancelAnimationFrame(this.hoverFrame);
    this.observer.disconnect();
    this.controls.removeEventListener('change', this.cameraChanged);
    this.controls.removeEventListener('start', this.beginCameraGesture);
    this.controls.removeEventListener('end', this.endCameraGesture);
    this.controls.dispose();
    releaseNavigation(this);
    this.cinematic?.presentation.dispose();
    this.presentation?.dispose();
    this.frameCache.dispose();
    disposeInsetCache(this);
    this.upgradeGlow.dispose();
    this.skyMoon?.dispose();
    this.actorRenderer.dispose();
    this.buildingRenderer.dispose();
    this.sceneryRenderer.dispose();
    this.raid?.dispose();
    if (this.selection) {
      this.selection.geometry.dispose();
      this.selection.material.dispose();
    }
    this.staticScenery?.dispose(this);
    this.liveVisitors?.dispose();
    this.discardPlotWork();
    this.clearGroup(this.world);
    this.clearGroup(this.landscape);
    this.plotCache?.clear();
    this.disposePrimitives();
    this.sun.shadow.map?.dispose();
    this.renderer.dispose();
    if (!this.renderer.getContext().isContextLost()) this.renderer.forceContextLoss();
  }
}
