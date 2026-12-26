import * as THREE from 'three';
import { MOON_DISTRICTS, moonLotPose } from '../../../data/moonSettlement';
import { districtLife } from '../../../data/starward';
import { WAYFARER_BERTH } from '../buildings/moonPassage';
import { FIRST_TREE, driftingNursery, nurseryRooms } from '../buildings/moonSpring';
import { renderMoonBuilding } from '../buildings/moon';
import { TownActors } from '../TownActors';
import { cheerCrowd, gatherCrowd } from '../TownCrowd';
import { buildEffect } from '../TownEffect';
import { clamp01, ramp, smooth01 } from '../TownMath';
import {
  MOORED_HEADING,
  glow,
  nurseryBerth,
  wayfarerFlight,
  wayfarerMooring,
} from './MoonWayfarer';

// The three milestones of the story after The Quiet Signal, on the shared presentation
// timeline (TownPresentation): The Wayfarer sets sail, it comes home with a garden in tow,
// and that garden wakes a whole valley. Each is a pure function of time over what the town
// has already built, so a skipped or closed scene leaves nothing undone. A scene that
// changes a finished building borrows its lot from the settlement while it plays
// (MoonScene.holdLot) and gives it back at the end.
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const PORTRAIT = 0.8;

/** A path through `[time, x, y, z]` stops, smooth in place and unhurried at both ends. */
function flight(stops) {
  const curve = new THREE.CatmullRomCurve3(
    stops.map(([, x, y, z]) => V(x, y, z)),
    false,
    'centripetal',
  );
  const end = stops.length - 1;
  return (time, out) => {
    let leg = 0;
    while (leg < end - 1 && time >= stops[leg + 1][0]) leg++;
    let k = clamp01((time - stops[leg][0]) / (stops[leg + 1][0] - stops[leg][0]));
    // It gathers way on the first leg and loses it on the last.
    if (!leg) k *= k;
    if (leg === end - 1) k = 1 - (1 - k) ** 2;
    return curve.getPoint((leg + k) / end, out);
  };
}
/** Camera stops: `{ at, eye, focus }`, eased from one to the next. A focus may move. */
function shots(list) {
  const eye = V(0, 0, 0),
    focus = V(0, 0, 0),
    next = V(0, 0, 0);
  const point = (value, time, out) =>
    typeof value === 'function' ? value(time, out) : out.copy(value);
  return (time, aspect) => {
    let index = list.findIndex((shot) => shot.at > time);
    if (index < 0) index = list.length;
    const a = list[index - 1] ?? list[0],
      b = list[index] ?? a;
    const t = a === b ? 0 : smooth01((time - a.at) / (b.at - a.at));
    // A narrow screen steps back to keep the subject's whole width.
    const back = (shot) => (aspect < PORTRAIT ? (shot.portrait ?? 1) : 1);
    const stand = (shot, out) => {
      point(shot.focus, time, next);
      return out.copy(shot.eye).sub(next).multiplyScalar(back(shot)).add(next);
    };
    const from = stand(a, eye),
      to = stand(b, V(0, 0, 0));
    from.lerp(to, t);
    point(a.focus, time, focus).lerp(point(b.focus, time, next), t);
    return { eye, focus };
  };
}
/**
 * Looks from `eye` the way of something far off, at a point no further than `reach`: a focus
 * out past the rim would be lifted over every hill between, and the camera with it.
 */
const toward =
  (eye, positionAt, reach = 24) =>
  (time, out) => {
    const far = positionAt(time, out).distanceTo(eye);
    return far > reach ? out.lerpVectors(eye, out, reach / far) : out;
  };
/** Sparks left hanging along a flight; they spread and go out behind it. */
function wake(
  parent,
  positionAt,
  { count = 170, length = 3.4, color = '#ffd48a', size = 1.5 } = {},
) {
  const positions = new Float32Array(count * 3),
    colors = new Float32Array(count * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.userData.owned = true;
  const glowing = glow(parent, color, 0);
  const material = new THREE.PointsMaterial({
    size,
    map: glowing.material.map,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    fog: false,
    blending: THREE.AdditiveBlending,
  });
  glowing.removeFromParent();
  glowing.material.dispose();
  material.userData.transient = true;
  const points = new THREE.Points(geometry, material);
  points.name = 'Wake';
  points.frustumCulled = false;
  parent.add(points);
  const at = V(0, 0, 0),
    tint = new THREE.Color(color);
  return (time, strength) => {
    points.visible = strength > 0;
    if (!points.visible) return;
    for (let n = 0; n < count; n++) {
      const age = ((n + 0.5) / count) * length;
      positionAt(Math.max(0, time - age), at);
      const spread = 0.05 + age * 0.3;
      at.x += Math.sin(n * 12.9) * spread;
      at.y += Math.sin(n * 78.2) * spread * 0.6;
      at.z += Math.sin(n * 37.7) * spread;
      at.toArray(positions, n * 3);
      const light = strength * (time > age ? 0.45 * (1 - age / length) ** 1.6 : 0);
      colors[n * 3] = tint.r * light;
      colors[n * 3 + 1] = tint.g * light;
      colors[n * 3 + 2] = tint.b * light;
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
  };
}
/**
 * Turns the ship along its flight: bow first, climbing with it and leaning into turns. Returns
 * how far it has a course to follow, 0 to 1: a ship going straight up has none, nor a turn.
 */
function steer(ship, positionAt, time) {
  const here = positionAt(time, V(0, 0, 0)),
    ahead = positionAt(time + 0.25, V(0, 0, 0)).sub(here),
    behind = here.clone().sub(positionAt(Math.max(0, time - 0.25), V(0, 0, 0)));
  ship.position.copy(here);
  const run = Math.hypot(ahead.x, ahead.z);
  if (run < 0.02) return 0;
  const yaw = Math.atan2(-ahead.z, ahead.x);
  const turning = Math.atan2(
    behind.x * ahead.z - behind.z * ahead.x,
    behind.x * ahead.x + behind.z * ahead.z,
  );
  ship.rotation.set(
    THREE.MathUtils.clamp(turning * 2.2, -0.5, 0.5) * smooth01(clamp01((run - 0.4) / 3)),
    yaw,
    THREE.MathUtils.clamp(Math.atan2(ahead.y, run), -0.5, 0.6),
  );
  return smooth01(clamp01((run - 0.2) / 0.8));
}
/** The short way round from one heading to another. */
const heading = (from, to, t) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * t;

// What every milestone shares: its own group, the borrowed lots, the ship at rest hidden
// while the scene flies it, a crowd, and the way back.
class Milestone {
  constructor(d, definition) {
    this.d = d;
    this.definition = definition;
    this.held = [];
    buildEffect(this, () => {
      this.root = d.group(d.scene);
      this.root.name = `Milestone ${definition.id}`;
      this.build(d);
      if (d.wayfarer) d.wayfarer.staged = true;
      d.wayfarer?.step(d.elapsed, true);
      this.frame(0);
    });
  }
  hold(id) {
    this.d.holdLot(id);
    this.held.push(id);
  }
  /** The borrowed lot as the settlement drew it, redrawn by any town update since. */
  lot(id) {
    return this.d.heldLots.get(id);
  }
  /** A lot of this scene's own on the same pad, for how the place looked before. */
  before(id, level) {
    const { x, z, rotation } = moonLotPose(id);
    const lot = this.d.group(this.root, x, 0, z);
    lot.rotation.y = rotation;
    renderMoonBuilding(this.d, lot, id, level);
    return lot;
  }
  gather(id, count, radius) {
    const { x, z, rotation } = moonLotPose(id);
    const site = this.d.group(this.root, x, 0, z);
    site.rotation.y = rotation;
    this.crowd = gatherCrowd(this.d, site, count, radius, {
      species: 'willowkinResident',
      outfit: 'space-helmet',
    });
    this.actors = new TownActors(this.d.scene);
    this.actors.rebuild(this.crowd.map(({ root }) => root));
  }
  cheer(time, joy) {
    cheerCrowd(this.crowd, time, joy);
    this.actors.update();
  }
  growth(id) {
    return this.d.districtLayer?.growth(id);
  }
  dispose() {
    this.actors?.dispose();
    this.d.clearGroup(this.root);
    for (const id of this.held) this.d.releaseLot(id);
    if (this.d.wayfarer) this.d.wayfarer.staged = false;
    this.d.wayfarer?.step(this.d.elapsed, this.d.reducedMotion);
    this.settle?.();
  }
}

/** The ship lifts out of its cradle, opens its sails and leaves by way of the whole harbour. */
class WayfarerDeparture extends Milestone {
  build(d) {
    this.hold('departureBerth');
    const { x, z } = moonLotPose('departureBerth');
    this.old = this.before('departureBerth', 2);
    // The finished ship in the old cradle is this scene's own from here on.
    this.old.getObjectByName('The Wayfarer')?.removeFromParent();
    const keel = V(x - WAYFARER_BERTH.z, WAYFARER_BERTH.y, z);
    this.ship = wayfarerFlight(d, this.root);
    const lift = flight([
      [3.4, keel.x, keel.y + 0.5, keel.z],
      [6.4, keel.x, 7, keel.z],
      [8.4, x + 5, 8.5, z + 10],
      [10.2, x + 17, 9.5, z + 9],
      [12, x + 16, 13, z - 13],
      [14, x - 10, 27, z - 70],
      [22, 56, 58, -205],
    ]);
    this.path = (time, out) =>
      time <= 3.4 ? out.copy(keel).setY(keel.y + ramp(time, 1.6, 1.8) * 0.5) : lift(time, out);
    this.wake = wake(this.root, this.path);
    this.star = glow(this.root, '#ffe2a0', 7, 0);
    this.lamp = glow(this.root, '#ffcf7a', 5, 0);
    this.lamp.position.set(keel.x, 3.9, keel.z);
    this.lines = [-1, 1].flatMap((side) =>
      [-2.4, 2.4].map((along) => {
        const line = d.rod(
          this.root,
          [keel.x + side * 2.4, 1.4, keel.z + along],
          [keel.x + side * 0.5, keel.y + 0.2, keel.z + along * 0.8],
          0.025,
          '#e8b84a',
        );
        return { line, y: line.position.y };
      }),
    );
    this.gather('departureBerth', 16, 8.6);
    const below = (time, out) => this.path(time, out).setY(out.y - 2.6);
    const passing = V(x - 12, 5.5, z + 13),
      leaving = V(x - 9, 5, z + 17),
      last = V(x + 4, 5.6, z + 19);
    this.look = shots([
      { at: 0, eye: V(x - 14, 6.5, z + 15), focus: V(x + 1, 2.6, z), portrait: 1.35 },
      { at: 3.6, eye: V(x - 12, 4.4, z + 12), focus: V(x + 1, 3.2, z), portrait: 1.35 },
      { at: 6.6, eye: V(x - 13, 3.6, z + 14), focus: this.path, portrait: 1.2 },
      { at: 9, eye: passing, focus: toward(passing, below), portrait: 1.15 },
      { at: 11.5, eye: leaving, focus: toward(leaving, below) },
      {
        at: 14.2,
        eye: last,
        focus: toward(last, (time, out) => this.path(time, out).setY(20)),
      },
      { at: 17, eye: V(x + 5.5, 5.4, z + 17), focus: V(x - 0.4, 6.6, z), portrait: 1.1 },
    ]);
  }
  frame(time, still = false) {
    const { duration } = this.definition;
    const at = still ? duration : time;
    const gone = at >= 12.6;
    this.ship.visible = at < 17;
    if (at <= 5) {
      this.path(at, this.ship.position);
      this.ship.rotation.set(Math.sin(at * 1.3) * 0.02, -Math.PI / 2, 0);
    } else {
      const settled = -Math.PI / 2;
      const turn = steer(this.ship, this.path, at) * ramp(at, 5, 1.8);
      this.ship.rotation.y = heading(settled, this.ship.rotation.y, turn);
      this.ship.rotation.z *= turn;
    }
    this.ship.userData.setSails(ramp(at, 4, 2.6));
    for (const { line, y } of this.lines) {
      line.visible = at < 3.6;
      line.position.y = y - ramp(at, 2.6, 0.9) * 1.1;
    }
    this.wake(at, still ? 0 : ramp(at, 5.4, 1.5) * (1 - ramp(at, 15.5, 2)));
    // Far off, all that is left of it is a point of light.
    this.path(at, this.star.position);
    this.star.material.opacity = ramp(at, 12.5, 2.5);
    this.star.scale.setScalar(8 - ramp(at, 13, 4) * 2);
    this.lamp.material.opacity = ramp(at, 12.8, 1.6) * 0.8;
    this.old.visible = !gone;
    const lot = this.lot('departureBerth');
    if (lot) lot.visible = gone;
    // The harbour's crystal light runs outward as the ship passes over.
    const life = districtLife.departureSound(this.d.town);
    this.growth('departureSound')?.wave(
      Math.min(life, 0.4),
      life,
      still ? Infinity : (at - 5) * 7.4,
    );
    this.cheer(time, still ? 1 : ramp(at, 4.6, 0.8));
    return { ...this.look(at, this.d.camera.aspect), shadowPhase: Math.floor(at * 8) };
  }
  settle() {
    this.growth('departureSound')?.wake(districtLife.departureSound(this.d.town));
  }
}

/** Out of the light over the Earth comes the ship, a dark garden in tow. */
class WayfarerHomecoming extends Milestone {
  build(d) {
    this.hold('receivingDock');
    const berth = nurseryBerth(),
      mooring = wayfarerMooring();
    const sail = flight([
      [0, -6, 27, -158],
      [4.6, 26, 19, -138],
      [7.2, -26, 17, -88],
      [9.4, berth.x + 17, 14, berth.z - 17],
      [11.6, mooring.x, mooring.y, mooring.z],
    ]);
    this.path = sail;
    this.ship = wayfarerFlight(d, this.root, 1);
    this.nursery = driftingNursery(d, this.root);
    this.berth = berth;
    this.beacon = glow(this.root, '#ffe9b8', 16);
    this.wake = wake(this.root, sail, { count: 200, length: 3.8, size: 1.7 });
    // Tow lines from the stern, then the lines that let the garden down.
    this.rooms = nurseryRooms();
    this.lines = this.rooms.map(() => {
      const line = d.mesh(this.root, 'cylinder', [0.02, 1, 0.02], [0, 0, 0], '#e8b84a');
      line.castShadow = false;
      line.name = 'Tow line';
      return line;
    });
    // The warmth behind the frost: one light to a room, the last the brightest.
    this.warmth = this.rooms.map(([x, z], n) => {
      const light = glow(this.root, n === 5 ? '#ffc36a' : '#9fe8ff', n === 5 ? 3.4 : 2.1, 0);
      light.position.set(berth.x + x, berth.y + 0.4, berth.z + z);
      // Seen through the frosted glass of its own room.
      light.material.depthTest = false;
      return light;
    });
    this.halo = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: '#bff6ff',
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.halo.geometry.userData.owned = true;
    this.halo.material.userData.transient = true;
    this.halo.name = 'Landing halo';
    this.halo.position.set(berth.x, 0.4, berth.z);
    this.root.add(this.halo);
    this.gather('receivingDock', 14, 7);
    const wide = V(berth.x - 11, 3.4, berth.z + 15);
    this.look = shots([
      { at: 0, eye: wide, focus: V(20, 13, -140) },
      { at: 4.8, eye: wide, focus: this.path },
      { at: 9.8, eye: V(berth.x - 14, 3.6, berth.z + 15), focus: this.path, portrait: 1.1 },
      {
        at: 12.4,
        eye: V(berth.x - 15, 6.5, berth.z + 17),
        focus: V(berth.x, 5.4, berth.z),
        portrait: 1.3,
      },
      {
        at: 16.4,
        eye: V(berth.x - 13, 5.6, berth.z + 15.5),
        focus: V(berth.x, 5, berth.z),
        portrait: 1.35,
      },
      {
        at: 22,
        eye: V(berth.x - 8, 4.2, berth.z + 18),
        focus: V(berth.x, 5.6, berth.z),
        portrait: 1.45,
      },
    ]);
  }
  /** Where the garden is: trailing the ship, then under it, then down on its dock. */
  tow(at, out) {
    const { berth } = this;
    if (at < 9.4) return this.path(Math.max(0, at - 0.62), out).setY(out.y - 1.2);
    const from = this.path(9.4 - 0.62, V(0, 0, 0));
    from.y -= 1.2;
    const under = wayfarerMooring().setY(4.9);
    out.lerpVectors(from, under, ramp(at, 9.4, 2.8));
    if (at > 12.6) out.y = THREE.MathUtils.lerp(under.y, berth.y, ramp(at, 12.6, 3));
    return out;
  }
  frame(time, still = false) {
    const { ship, nursery } = this;
    const at = still ? this.definition.duration : time;
    const landed = at >= 15.6;
    if (at < 11.4) steer(ship, this.path, at);
    else this.path(at, ship.position);
    // It comes to rest at its mooring's own heading.
    const rest = ramp(at, 9.2, 2.2);
    ship.rotation.set(
      ship.rotation.x * (1 - rest),
      at < 11.4 ? heading(ship.rotation.y, MOORED_HEADING, rest) : MOORED_HEADING,
      ship.rotation.z * (1 - rest),
    );
    ship.userData.setSails(1 - ramp(at, 10.8, 2.6));
    this.beacon.position.copy(ship.position);
    this.beacon.material.opacity = 0.9 - ramp(at, 5.5, 4) * 0.75;
    this.beacon.scale.setScalar(16 - ramp(at, 3, 6) * 9);
    this.wake(at, still ? 0 : 1 - ramp(at, 10, 2));
    nursery.visible = !landed;
    this.tow(at, nursery.position);
    // It drifts over slowly in tow and comes level to land.
    const level = ramp(at, 9, 3);
    nursery.rotation.set(
      (1 - level) * (1.05 + Math.sin(at * 0.5) * 0.2),
      at * 0.16 * (1 - level),
      (1 - level) * 0.35,
    );
    nursery.updateMatrixWorld();
    const stern = V(-2.6, -0.1, 0),
      room = V(0, 0, 0);
    ship.updateMatrixWorld();
    this.lines.forEach((line, n) => {
      line.visible = !landed && (at > 9.6 || n < 3);
      if (!line.visible) return;
      const start = V(THREE.MathUtils.lerp(stern.x, (n % 3) - 1, level), -0.3, 0).applyMatrix4(
        ship.matrixWorld,
      );
      room.set(this.rooms[n][0], 0.1, this.rooms[n][1]).applyMatrix4(nursery.matrixWorld);
      line.position.copy(start).add(room).multiplyScalar(0.5);
      line.scale.y = start.distanceTo(room);
      line.quaternion.setFromUnitVectors(V(0, 1, 0), room.sub(start).normalize());
    });
    const lot = this.lot('receivingDock');
    if (lot) {
      lot.visible = true;
      const built = lot.getObjectByName('Drifting nursery');
      if (built) built.visible = landed;
    }
    const spread = clamp01((at - 15.6) / 1.8);
    this.halo.visible = !still && spread > 0 && spread < 1;
    this.halo.scale.setScalar(2.4 + spread * 12);
    this.halo.material.opacity = (1 - spread) * 0.5;
    this.warmth.forEach((light, n) => {
      const lit = ramp(at, 16.6 + n * 0.42, 0.9);
      const beat = still ? 1 : 0.86 + 0.14 * Math.sin(at * 2.4 + n);
      light.material.opacity = lit * beat * (n === 5 ? 1 : 0.6);
    });
    this.cheer(time, still ? 1 : ramp(at, 15.8, 0.8));
    return {
      ...this.look(at, this.d.camera.aspect),
      shadowPhase: at < 9 ? 0 : Math.floor(at * 8),
    };
  }
}

/** The First Grove opens, and the valley round it wakes from the middle outward. */
class FirstSpring extends Milestone {
  build(d) {
    this.hold('firstGrove');
    this.old = this.before('firstGrove', 2);
    const { centre } = MOON_DISTRICTS.glasswaterVale;
    const [x, z] = centre;
    this.ship = wayfarerFlight(d, this.root);
    this.ship.position.copy(wayfarerMooring());
    this.ship.rotation.y = MOORED_HEADING;
    this.heart = glow(this.root, '#ffd27a', 6, 0);
    this.heart.position.set(x, 3, z);
    this.crest = glow(this.root, '#c8ffd9', 20, 0);
    this.crest.position.set(x, 5, z);
    // The tree's own seeds, on their way up and out.
    const middle = V(x, 0, z),
      up = V(0, 1, 0);
    const rising = (time, out) => {
      const turn = time * 1.7,
        reach = 0.6 + time * 0.5;
      return out.set(x + Math.cos(turn) * reach, 4 + time * 2.6, z + Math.sin(turn) * reach);
    };
    this.seeds = [0, 1, 2].map((n) =>
      wake(
        this.root,
        (time, out) => {
          rising(time, out).sub(middle);
          return out.applyAxisAngle(up, (n * Math.PI * 2) / 3).add(middle);
        },
        { count: 90, length: 6, color: n % 2 ? '#ffd76a' : '#9dffb0', size: 1.1 },
      ),
    );
    this.gather('firstGrove', 16, 8.6);
    this.look = shots([
      { at: 0, eye: V(x + 5.5, 3, z + 11.5), focus: V(x, 2.3, z), portrait: 1.25 },
      { at: 5, eye: V(x + 7.5, 3.4, z + 11), focus: V(x, 2.9, z), portrait: 1.3 },
      { at: 8, eye: V(x + 11, 6, z + 14.5), focus: V(x, 3.2, z), portrait: 1.3 },
      { at: 14, eye: V(x + 32, 18, z + 25), focus: V(x, 0.5, z - 1), portrait: 1.4 },
      { at: 20, eye: V(x + 37, 14, z + 13), focus: V(x, 2, z), portrait: 1.4 },
    ]);
  }
  frame(time, still = false) {
    const at = still ? this.definition.duration : time;
    const open = at >= 5.2;
    this.old.visible = !open;
    const lot = this.lot('firstGrove');
    if (lot) {
      lot.visible = open;
      // From the young tree's height to its own, a little past it and back.
      const k = ramp(at, 5.2, 2.6);
      const tree = lot.getObjectByName(FIRST_TREE);
      tree?.scale.setScalar(0.6 + 0.4 * k + Math.sin(k * Math.PI) * 0.09);
    }
    this.heart.material.opacity = ramp(at, 2, 3) * (1 - ramp(at, 6, 3)) * 0.75;
    this.heart.scale.setScalar(3 + ramp(at, 2, 3.2) * 9);
    this.crest.material.opacity = still ? 0 : ramp(at, 4.9, 0.5) * (1 - ramp(at, 5.6, 2.6)) * 0.42;
    this.crest.scale.setScalar(8 + ramp(at, 4.9, 3) * 30);
    const life = districtLife.glasswaterVale(this.d.town);
    this.growth('glasswaterVale')?.wave(
      Math.min(life, 0.38),
      life,
      still ? Infinity : Math.max(0, (at - 6) * 6.8),
    );
    for (const seeds of this.seeds) seeds(Math.max(0, at - 11.5), still ? 0 : ramp(at, 11.5, 1));
    this.cheer(time, still ? 1 : ramp(at, 6, 0.8));
    return {
      ...this.look(at, this.d.camera.aspect),
      shadowPhase: at < 9 ? Math.floor(at * 8) : 72,
    };
  }
  settle() {
    this.growth('glasswaterVale')?.wake(districtLife.glasswaterVale(this.d.town));
  }
}

export const MOON_MILESTONES = Object.freeze({
  'wayfarer-departure': WayfarerDeparture,
  'wayfarer-homecoming': WayfarerHomecoming,
  'first-spring': FirstSpring,
});
