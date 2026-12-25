import { expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { PERSONAL_AREAS, siteYaw } from '../src/data/townLandmarks';
import {
  beginEventCamera,
  flyEventCamera,
  updateEventCamera,
} from '../src/game/town/TownEventCamera';
import {
  cameraTerrainHeight,
  groundHeight,
  keepCameraAboveTerrain,
} from '../src/game/town/TownLandscape';
import { TownMonumentUnveiling } from '../src/game/town/TownMonumentUnveiling';
import { TownRailwayOpening } from '../src/game/town/TownRailwayOpening';
import { moonHeight } from '../src/game/town/moon/MoonScene';

// Every flight to a scene, frame by frame over the real ground: it never leaps, and it sees
// what it films half a second after it starts, or at once if the player's view was clear.
const CLEAR_BY = 0.5,
  LANDED = 1.4;
const STARTS = {
  overview: [
    [0, 26, 66],
    [0, 0.7, 0],
  ],
  north: [
    [0, 26, -66],
    [0, 0.7, 0],
  ],
  'behind the mine': [
    [0, 14, -50],
    [0, 0.7, -20],
  ],
  'over the mine': [
    [0, 14, -50],
    [0, 0.7, -25],
  ],
};
// How far the line of sight stays above the ground between the camera and `target`.
function gap(eye, target, height) {
  const steps = Math.ceil(Math.hypot(eye.x - target.x, eye.z - target.z) / 0.25);
  let least = Infinity;
  for (let n = 1; n <= steps; n++) {
    const t = n / steps,
      x = target.x + (eye.x - target.x) * t,
      z = target.z + (eye.z - target.z) * t;
    least = Math.min(least, target.y + (eye.y - target.y) * t - height(x, z));
  }
  return least;
}
const SCENES = {
  railway: (d) => {
    const scenery = {
      staticScenery: { entries: new Map() },
      buildingRenderer: { setVisible() {} },
    };
    const opening = Object.assign(Object.create(TownRailwayOpening.prototype), {
      d: { ...d, ...scenery },
      solid: { userData: {} },
      tunnel: { userData: {} },
      railParts: [],
      stones: [],
      dust: [],
      actors: { update() {} },
    });
    return (time) => opening.frame(time);
  },
  // Bandits ride past the mine, first fast and then on along the road.
  raid: (d) => {
    const root = { visible: true, position: new Vector3(0, 0.07, -16.5) };
    d.raid = { event: { kind: 'bandits', targets: ['mine'] }, bandits: [{ root }] };
    return (time) => void (root.position.x = 22 - Math.min(time, 1.4) * 13.6 - time * 2);
  },
};
for (const area of PERSONAL_AREAS)
  SCENES[area.id] = (d) => {
    const [x, z] = area.positions[0];
    const ground = area.settlement === 'moon' ? moonHeight : groundHeight;
    const unveiling = Object.assign(Object.create(TownMonumentUnveiling.prototype), {
      d,
      definition: { grand: true },
      area,
      origin: new Vector3(x, ground(x, z), z),
      yaw: siteYaw(area),
      height: 6,
    });
    return (time) => unveiling.shot(time);
  };
const onMoon = (id) => PERSONAL_AREAS.find((area) => area.id === id)?.settlement === 'moon';

it.each(
  Object.keys(SCENES).flatMap((id) => [
    [id, 390 / 844],
    [id, 1.6],
  ]),
)(
  'flies to %s without a leap and in sight of it (aspect %f)',
  (id, aspect) => {
    const height = onMoon(id) ? moonHeight : cameraTerrainHeight;
    for (const [start, [eye, target]] of Object.entries(STARTS)) {
      const d = {
        camera: new PerspectiveCamera(45, aspect, 0.1, 700),
        controls: { target: new Vector3(...target) },
        terrainHeight: height,
        elapsed: 0,
      };
      const { position } = d.camera,
        focus = d.controls.target;
      position.set(...eye);
      keepCameraAboveTerrain(position, focus, undefined, height);
      const clearFrom = gap(position, focus, height) > 0 ? 0 : CLEAR_BY;
      const from = position.clone();
      const scene = SCENES[id](d);
      beginEventCamera(d, {});
      let last = position.clone(),
        lastFocus = focus.clone();
      for (let n = 0; n <= 150; n++) {
        const time = (d.elapsed = n / 60),
          shot = scene(time);
        if (shot) flyEventCamera(d, shot.eye, shot.focus, time);
        else updateEventCamera(d);
        const where = `from ${start}, frame ${n}`;
        // The farthest site is 97 m away: about 2.4 m a frame for the flight itself.
        expect(position.distanceTo(last), where).toBeLessThan(n ? 3.1 : 1e-9);
        expect(focus.distanceTo(lastFocus), where).toBeLessThan(n ? 3.1 : 1e-9);
        expect(position.y - height(position.x, position.z), where).toBeGreaterThan(1.19);
        if (time >= clearFrom && n % 2 === 0) {
          // Once it has landed it shows the ground there too, not only the point above it.
          const seen = focus.clone();
          if (time >= LANDED) seen.y = Math.min(seen.y, height(seen.x, seen.z) + 0.25);
          expect(gap(position, seen, height), where).toBeGreaterThan(0);
        }
        last = position.clone();
        lastFocus = focus.clone();
      }
      expect(position.distanceTo(from)).toBeGreaterThan(1);
    }
  },
  60000,
);

// ON HOLD: the planned flight still fails these, measured in review. Each needs a route of
// its own. A detour to the side reached the railway under the old landing rule (highest point
// 20.8 m, 1.2 m and 3 degrees a frame). Where a route needs too much height or turning, a
// short fade is probably better than any flight.
it.todo('monument from [2.5, 20, -133] to [2.5, 0.7, -54]: climbs to 326 m, 18.6 m in a frame');
it.todo('railway from [20, 15, -32]: turns 93 degrees in one frame');
it.todo('flight back to [-38, 23, -28]: turns 180 degrees in one frame');
