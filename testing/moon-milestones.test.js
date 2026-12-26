import { afterEach, describe, expect, it } from 'vitest';
import { Group, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three';
import { BUILDINGS, createTown } from '../src/data/town';
import { MOON_DISTRICTS, moonLotPose } from '../src/data/moonSettlement';
import { TOWN_PRESENTATIONS } from '../src/data/townPresentations';
import { TownPresentation } from '../src/game/town/TownPresentation';
import { TownPrimitives } from '../src/game/town/TownPrimitives';
import { renderMoonBuilding } from '../src/game/town/buildings/moon';
import { MOON_MILESTONES } from '../src/game/town/moon/MoonMilestones';
import { moonHeight } from '../src/game/town/moon/MoonScene';

// The three milestone scenes as the Moon map plays them, with the real camera path over the
// real ground, every frame at 60 a second and without drawing anything.
const DISTRICTS = Object.values(MOON_DISTRICTS);
const maps = [];
function moonMap(aspect) {
  const d = new TownPrimitives();
  Object.assign(d, {
    scene: new Scene(),
    camera: new PerspectiveCamera(48, aspect, 0.1, 600),
    controls: { target: new Vector3(0, 0, 0) },
    renderer: { shadowMap: {} },
    terrainHeight: (x, z) => moonHeight(x, z, DISTRICTS),
    elapsed: 0,
    heldLots: new Map(),
    town: {
      ...createTown(),
      era: 'returning-spring',
      buildings: Object.fromEntries(BUILDINGS.map(({ id }) => [id, 3])),
    },
    holdLot(id) {
      const { x, z, rotation } = moonLotPose(id);
      const lot = d.group(d.scene, x, 0, z);
      lot.rotation.y = rotation;
      renderMoonBuilding(d, lot, id, 3);
      d.heldLots.set(id, lot);
    },
    releaseLot: (id) => d.heldLots.delete(id),
    world: new Group(),
    render() {},
    // The crowd stands still here: only the camera and the ship are under test.
    person({ parent }) {
      const root = d.group(parent);
      const joint = () => ({ upper: d.group(root), lower: d.group(root) });
      return { root, body: d.group(root), arms: [joint(), joint()] };
    },
  });
  d.camera.position.set(0, 26, 66);
  d.camera.lookAt(d.controls.target);
  maps.push(d);
  return d;
}
afterEach(() => {
  for (const d of maps.splice(0)) d.disposePrimitives();
});

describe.each(Object.keys(MOON_MILESTONES))('%s', (id) => {
  const definition = TOWN_PRESENTATIONS[id];

  it.each([
    ['a phone', 390 / 844],
    ['a wide screen', 16 / 9],
  ])('never jolts the camera or its ship on %s', (_, aspect) => {
    const d = moonMap(aspect);
    const scene = new TownPresentation(d, definition, MOON_MILESTONES);
    const { ship } = scene.effect;
    const turned = new Quaternion(),
      stood = new Vector3(),
      sailed = new Vector3(),
      leaned = new Quaternion();
    let speed = 0;
    for (let frame = 0; frame <= definition.duration * 60; frame++) {
      const time = frame / 60;
      scene.frame(time);
      const run = ship.position.distanceTo(sailed);
      // The first moments fly in from wherever the player was looking.
      if (time > 1.5) {
        const at = `${time.toFixed(2)}s`;
        const degrees = (d.camera.quaternion.angleTo(turned) * 180) / Math.PI;
        expect(degrees, `camera turn at ${at}`).toBeLessThan(1);
        expect(d.camera.position.distanceTo(stood), `camera move at ${at}`).toBeLessThan(0.5);
        if (ship.visible) {
          const roll = (ship.quaternion.angleTo(leaned) * 180) / Math.PI;
          expect(roll, `ship turn at ${at}`).toBeLessThan(4);
          expect(Math.abs(run - speed), `ship at ${at}`).toBeLessThan(0.25);
        }
      }
      speed = run;
      turned.copy(d.camera.quaternion);
      stood.copy(d.camera.position);
      sailed.copy(ship.position);
      leaned.copy(ship.quaternion);
    }
    scene.dispose();
  });
});
