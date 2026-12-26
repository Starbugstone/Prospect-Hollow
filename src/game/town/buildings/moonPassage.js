import {
  MOON_PALETTE as p,
  PASSAGE_COPPER as COPPER,
  SIGNAL_NAVY as NIGHT,
} from '../../../data/futureArchitecture';
import { futureShape } from './futureShapes';
import { airlock, dome, lamp, module, moves, litWindow, vaultArch } from './moonKit';
import { GROUND, glassVault, orchardTree, planter } from './moonRising';

// The Starward Passage: Departure Sound's buildings, gathered round the cradle where The
// Wayfarer is built. Local +z is each lot's front and faces the cradle. They keep New
// Hollow's lunar kit and add the harbour's own colours: copper ribs, night-blue roofs and
// gold sailcloth. At most eight materials, hatch and public path (MOON_LOT_TABLE) clear.

/** A star deck: timber boards, a rail and, once `scope` is set, a telescope on its stand. */
function starDeck(d, g, x, y, z, w, dep, scope) {
  d.box(g, w, 0.08, dep, x, y, z, p.timber).name = 'Star deck';
  for (const side of [-1, 1]) {
    d.box(g, w, 0.05, 0.05, x, y + 0.42, z + (side * dep) / 2, COPPER);
    for (const end of [-1, 1])
      d.rod(
        g,
        [x + (end * w) / 2, y, z + (side * dep) / 2],
        [x + (end * w) / 2, y + 0.42, z + (side * dep) / 2],
        0.025,
        COPPER,
      );
  }
  if (!scope) return;
  d.rod(g, [x, y, z], [x, y + 0.5, z], 0.035, p.deep);
  d.rod(g, [x - 0.12, y + 0.45, z - 0.25], [x + 0.18, y + 0.85, z + 0.35], 0.07, p.light).name =
    'Deck telescope';
}
/** A gold sail stretched between a mast and its boom, slack at rest and swaying a little. */
function sail(d, g, x, z, height, width, phase = 0, turn = 0) {
  d.rod(g, [x, GROUND, z], [x, GROUND + height, z], 0.05, p.deep).name = 'Sail mast';
  const cloth = d.group(g, x, 0, z);
  cloth.name = 'Gold sail';
  d.rod(cloth, [0, 0.85, 0], [width, 0.85, 0], 0.03, COPPER);
  d.mesh(
    cloth,
    futureShape(d, 'pennant'),
    [width * 0.96, height - 1.15, width * 0.9],
    [0.05, 0.95, 0],
    p.light,
  );
  return moves(cloth, (time) => {
    cloth.rotation.y = turn + Math.sin(time * 0.32 + phase) * 0.12;
  });
}
/** A copper condenser fin on its foot, with a line of frost along the top. */
function fin(d, g, x, z, height, turn) {
  const plate = d.box(g, 0.07, height, 0.95, x, GROUND + 0.12 + height / 2, z, COPPER);
  plate.rotation.y = turn;
  plate.name = 'Condenser fin';
  const frost = d.box(g, 0.1, 0.09, 0.98, x, GROUND + 0.14 + height, z, p.glass);
  frost.rotation.y = turn;
}
/** A kite on its line: it drifts slowly, and hangs still with reduced motion. */
function kite(d, g, x, y, z, from, phase, color) {
  const flyer = d.group(g, 0, 0, 0);
  flyer.name = 'Instrument kite';
  d.rod(flyer, from, [x, y, z], 0.012, p.deep);
  const frame = d.mesh(
    flyer,
    futureShape(d, 'octagon'),
    [0.62, 0.03, 0.62],
    [x, y + 0.1, z],
    color,
  );
  frame.rotation.set(0.95, 0.3, 0);
  d.ball(flyer, x, y - 0.1, z + 0.05, 0.1, p.light, 'rock');
  // It swings about the point where its line is held.
  for (const part of flyer.children) {
    part.position.x -= from[0];
    part.position.z -= from[2];
  }
  flyer.position.set(from[0], 0, from[2]);
  return moves(flyer, (time) => {
    flyer.rotation.y = Math.sin(time * 0.11 + phase) * 0.16;
  });
}

/**
 * The Wayfarer: a slender copper hull on a night-blue keel, with gold sails. `open` from 0
 * (furled along the masts) to 1 (spread). Its bow points along +x; the origin is its middle.
 */
export function wayfarer(d, parent, open = 0) {
  const ship = d.group(parent);
  ship.name = 'The Wayfarer';
  d.ball(ship, 0, 0, 0, [3.3, 0.72, 0.82], COPPER).name = 'Wayfarer hull';
  d.ball(ship, -0.1, -0.26, 0, [2.9, 0.62, 0.62], NIGHT);
  d.ball(ship, 1.5, 0.42, 0, [0.8, 0.36, 0.42], p.glass).name = 'Wayfarer seed room';
  d.mesh(ship, futureShape(d, 'peak'), [0.3, 0.9, 0.3], [3.05, 0, 0], p.light).rotation.z =
    -Math.PI / 2;
  for (const x of [-1.5, 0, 1.2])
    d.mesh(ship, futureShape(d, 'hoop'), [0.86, 0.78, 0.4], [x, 0, 0], p.light).rotation.y =
      Math.PI / 2;
  const sails = d.group(ship);
  sails.name = 'Wayfarer sails';
  for (const [x, height] of [
    [-1.6, 2],
    [-0.2, 2.5],
  ]) {
    d.rod(ship, [x, 0.5, 0], [x, 0.5 + height, 0], 0.045, p.deep);
    for (const side of [-1, 1]) {
      const cloth = d.mesh(
        sails,
        futureShape(d, 'pennant'),
        [height * 0.98, height * 0.9, 1],
        [x, 0.6, 0],
        p.light,
      );
      // Furled sails lie close along the mast; open ones spread to either side.
      cloth.rotation.y = side * (Math.PI / 2);
      cloth.scale.x = 0.16 + open * height * 0.95;
      cloth.userData.reach = height * 0.95;
    }
  }
  ship.userData.setSails = (amount) => {
    for (const cloth of sails.children) cloth.scale.x = 0.16 + amount * cloth.userData.reach;
  };
  return ship;
}
// Where the ship lies in its cradle, over the berth's pad. MoonDistricts.js starts its
// departure from here.
export const WAYFARER_BERTH = Object.freeze({ y: 2.35, z: -1.2 });

export const PASSAGE_FORMS = {
  // Where the stone's map is read: a round room under a night-blue dome pricked with stars.
  chartHouse(d, g, level) {
    const z = -0.9,
      top = GROUND + 1.6;
    d.mesh(g, 'cylinder', [2.1, 1.6, 2.1], [0, GROUND + 0.8, z], p.shell);
    d.mesh(g, 'cylinder', [2.16, 0.1, 2.16], [0, top, z], COPPER);
    d.mesh(g, futureShape(d, 'dome'), [2.05, 1.35, 2.05], [0, top, z], NIGHT).name = 'Star dome';
    for (const [n, degrees] of [20, 75, 130, 200, 255, 310, 345].entries()) {
      const a = (degrees * Math.PI) / 180,
        rise = 0.35 + (n % 3) * 0.28;
      const flat = Math.sqrt(1 - rise * rise);
      d.ball(
        g,
        Math.sin(a) * 2.05 * flat,
        top + 1.35 * rise,
        z + Math.cos(a) * 2.05 * flat,
        0.06 + (n % 2) * 0.03,
        p.light,
        'rock',
      );
    }
    for (const side of [-1, 1]) litWindow(d, g, 0.4, 0.5, side * 1.05, GROUND + 1, z + 1.86);
    airlock(d, g, 0, 0.75, z + 2.13);
    if (level >= 2) {
      // The reading arm: a copper hoop that follows the path across the dome.
      const arm = d.mesh(g, futureShape(d, 'hoop'), [2.5, 2.5, 0.5], [0, top + 0.1, z], COPPER);
      arm.name = 'Reading arm';
      moves(arm, (time) => {
        arm.rotation.set(0.5, 0.4 + time * 0.02, 0);
      });
      // A drawing room for the finished charts.
      module(d, g, -3.1, -2, 1.7, 1.5, 1.2);
      d.box(g, 1.8, 0.1, 1.6, -3.1, GROUND + 1.25, -2, NIGHT);
    }
    if (level >= 3) {
      // The map laid out of doors: a table of night-blue stone with the path set in gold.
      d.mesh(g, futureShape(d, 'octagon'), [1.25, 0.5, 1.25], [2.9, GROUND + 0.25, 2], p.shell);
      d.mesh(g, futureShape(d, 'octagon'), [1.3, 0.08, 1.3], [2.9, GROUND + 0.54, 2], NIGHT).name =
        'Star table';
      const steps = [
        [2.1, 2.5],
        [2.5, 2],
        [2.9, 2.35],
        [3.3, 1.8],
        [3.6, 1.3],
      ];
      for (const [n, [x, sz]] of steps.entries()) {
        d.ball(g, x, GROUND + 0.6, sz, 0.07, p.light, 'rock');
        if (n)
          d.rod(
            g,
            [steps[n - 1][0], GROUND + 0.59, steps[n - 1][1]],
            [x, GROUND + 0.59, sz],
            0.018,
            p.light,
          );
      }
      d.rod(g, [3.4, GROUND, -2.6], [3.4, 1.5, -2.6], 0.07, p.deep);
      d.rod(g, [3.6, 1.3, -3.1], [3, 2.2, -1.7], 0.13, p.light).name = 'Chart telescope';
      lamp(d, g, -1.9, 2.9, GROUND);
      lamp(d, g, 1.3, 3.2, GROUND);
    }
  },
  // Fins that gather the night's frost, in arcs round their pump house.
  condenserField(d, g, level) {
    module(d, g, 0, 1.45, 1.6, 1.2, 1.1);
    d.box(g, 1.7, 0.1, 1.3, 0, GROUND + 1.15, 1.45, NIGHT);
    const arc = (radius, count, spread, height) => {
      for (let n = 0; n < count; n++) {
        const a = Math.PI + (n / (count - 1) - 0.5) * spread;
        fin(d, g, Math.sin(a) * radius, 1 + Math.cos(a) * radius, height, a + Math.PI / 2);
      }
      // The gutter that carries the thaw away.
      for (let n = 0; n < count - 1; n++) {
        const [a, b] = [n, n + 1].map((k) => Math.PI + (k / (count - 1) - 0.5) * spread);
        d.rod(
          g,
          [Math.sin(a) * (radius - 0.6), GROUND + 0.1, 1 + Math.cos(a) * (radius - 0.6)],
          [Math.sin(b) * (radius - 0.6), GROUND + 0.1, 1 + Math.cos(b) * (radius - 0.6)],
          0.06,
          p.glass,
        );
      }
    };
    arc(2.6, 6, 2.6, 1.3);
    if (level >= 2) {
      arc(4.2, 9, 2.3, 1.7);
      d.mesh(g, 'cylinder', [0.7, 1.5, 0.7], [2.9, GROUND + 0.75, 2.6], p.shell).name = 'Thaw tank';
      d.mesh(g, 'cylinder', [0.74, 0.08, 0.74], [2.9, GROUND + 1.3, 2.6], COPPER);
      d.mesh(g, futureShape(d, 'dome'), [0.7, 0.3, 0.7], [2.9, GROUND + 1.5, 2.6], NIGHT);
      d.rod(g, [2.3, 0.45, 2.3], [0.9, 0.45, 1.6], 0.06, p.glass);
    }
    if (level >= 3) {
      // The frost tower: three rings that turn to face the dark.
      d.rod(g, [0, GROUND, -0.6], [0, 4.4, -0.6], 0.12, p.deep).name = 'Frost tower';
      for (const [n, y] of [2.3, 3.2, 4.1].entries()) {
        const ring = d.mesh(
          g,
          futureShape(d, 'hoop'),
          [1 - n * 0.2, 1 - n * 0.2, 0.7],
          [0, y, -0.6],
          COPPER,
        );
        ring.name = 'Frost ring';
        moves(ring, (time) => {
          ring.rotation.set(Math.PI / 2 + Math.sin(time * 0.13 + n) * 0.14, 0, 0);
        });
      }
      d.ball(g, 0, 4.5, -0.6, 0.12, p.light, 'rock');
      d.box(g, 1.5, 0.14, 0.36, -2.9, 0.42, 2.7, p.timber).name = 'Frost bench';
      lamp(d, g, -1.7, 3.3, GROUND);
    }
  },
  // Food for the harbour: bean towers and a vault of peas, and stores for the voyage.
  provisionGardens(d, g, level) {
    // Steel-blue windows here and at the kites: clear and opaque glass would be a ninth material.
    module(d, g, 0, 1.6, 1.5, 1.3, 1.1, 0, p.roof);
    d.box(g, 1.6, 0.1, 1.4, 0, GROUND + 1.15, 1.6, p.deep);
    glassVault(d, g, 0, -1.2, 5.4, { half: 1.2, height: 1.4 });
    for (const x of [-1.9, -0.7, 0.6, 1.8]) orchardTree(d, g, x, -1.2, 0.95, x > 0);
    const tower = (x, z, height) => {
      d.mesh(g, 'cylinder', [0.62, 0.25, 0.62], [x, GROUND + 0.12, z], p.flower);
      d.rod(g, [x, GROUND, z], [x, GROUND + height, z], 0.06, p.deep).name = 'Bean tower';
      for (let n = 0; n < Math.round(height / 0.55); n++)
        d.ball(
          g,
          x,
          GROUND + 0.5 + n * 0.55,
          z,
          [0.5 - n * 0.04, 0.24, 0.5 - n * 0.04],
          p.green,
          futureShape(d, 'leafy'),
        );
      d.mesh(
        g,
        futureShape(d, 'hoop'),
        [0.6, 0.6, 0.4],
        [x, GROUND + height, z],
        p.flower,
      ).rotation.x = Math.PI / 2;
    };
    tower(-3.4, 1.1, 2.2);
    tower(3.4, 1.1, 1.7);
    if (level >= 2) {
      glassVault(d, g, 0, -3.6, 4.4, { half: 0.9, height: 1.05 });
      for (const x of [-1.3, 0, 1.3]) orchardTree(d, g, x, -3.6, 0.65, true);
      // Copper trunks packed for the ship.
      for (const [x, y, z] of [
        [2.2, 0, 3],
        [2.95, 0, 2.8],
        [2.6, 0.5, 2.9],
      ]) {
        d.box(g, 0.66, 0.46, 0.5, x, GROUND + 0.25 + y, z, p.flower).name = 'Voyage trunk';
        d.box(g, 0.7, 0.06, 0.12, x, GROUND + 0.34 + y, z + 0.2, p.light);
      }
    }
    if (level >= 3) {
      // The jam table, a third tower and lamps for the night pickers.
      d.box(g, 1.7, 0.1, 0.7, -2.5, GROUND + 0.6, 3, p.timber);
      for (const x of [-3.2, -1.8]) d.box(g, 0.1, 0.6, 0.6, x, GROUND + 0.3, 3, p.timber);
      for (let n = 0; n < 6; n++)
        d.mesh(
          g,
          'cylinder',
          [0.09, 0.2, 0.09],
          [-3.1 + n * 0.24, GROUND + 0.75, 2.9 + (n % 2) * 0.2],
          p.flower,
        ).name = 'Jam jar';
      tower(-4.2, -1.6, 2.7);
      tower(4.2, -1.6, 2.7);
      lamp(d, g, 1.5, 3.7, GROUND);
      lamp(d, g, -1.3, 3.9, GROUND);
    }
  },
  // Tall houses with a star deck on every roof.
  navigatorsRow(d, g, level) {
    const house = (x, z, w, h, deck) => {
      d.box(g, w, h, 1.9, x, GROUND + h / 2, z, p.shell);
      d.box(g, w + 0.06, 0.1, 1.96, x, GROUND + 0.3, z, COPPER);
      d.box(g, w + 0.14, 0.14, 2.05, x, GROUND + h, z, NIGHT);
      for (let y = 0.95; y < h - 0.25; y += 0.8)
        for (const side of [-1, 1])
          litWindow(d, g, 0.3, 0.42, x + side * w * 0.27, GROUND + y + 0.12, z + 0.96);
      starDeck(d, g, x, GROUND + h + 0.12, z, w - 0.1, 1.7, deck);
    };
    house(0, -0.45, 1.8, 2.7, level >= 3);
    airlock(d, g, 0, 0.75, 0.53);
    house(-2.1, -0.9, 1.7, 2.1, level >= 3);
    house(2.1, -0.9, 1.7, 3.3, false);
    for (const x of [-2.1, 2.1]) airlock(d, g, x, 0.75, 0.08);
    if (level >= 2) {
      // Two houses behind, and gardens at the front steps.
      house(-1.2, -3.2, 1.8, 3.6, false);
      house(1.2, -3.2, 1.8, 2.9, false);
      planter(d, g, -1.6, 1.5, 0.9);
      planter(d, g, 1.6, 1.5, 0.9);
      d.box(g, 1.4, 0.14, 0.36, 3, 0.42, 1.8, p.timber).name = 'Front bench';
    }
    if (level >= 3) {
      // Washing between the roofs, a shared orrery on the tallest house, and street lamps.
      d.rod(g, [-1.35, 2.7, 0], [-0.8, 2.85, 0.1], 0.012, p.deep);
      const orrery = d.group(g, 2.1, GROUND + 3.95, -0.9);
      orrery.name = 'Roof orrery';
      d.rod(orrery, [0, -0.5, 0], [0, 0.05, 0], 0.035, p.deep);
      d.ball(orrery, 0, 0.1, 0, 0.14, p.light, 'rock');
      for (const [n, reach] of [0.4, 0.62].entries()) {
        const a = n * 2.4;
        d.rod(orrery, [0, 0.1, 0], [Math.sin(a) * reach, 0.1, Math.cos(a) * reach], 0.018, COPPER);
        d.ball(orrery, Math.sin(a) * reach, 0.1, Math.cos(a) * reach, 0.09, NIGHT, 'rock');
      }
      moves(orrery, (time) => {
        orrery.rotation.y = time * 0.15;
      });
      lamp(d, g, -3.4, 2, GROUND);
      lamp(d, g, 1.2, 3, GROUND);
      lamp(d, g, -1.2, 3, GROUND);
    }
  },
  // A long hall where gold sails are sewn, with one always hung out to be looked over.
  sailLoft(d, g, level) {
    const z = -0.9;
    d.box(g, 5, 1.7, 3.8, 0, GROUND + 0.85, z, p.shell);
    d.box(g, 5.06, 0.1, 3.86, 0, GROUND + 0.28, z, COPPER);
    // The roof's ridge runs across, so its two gold-trimmed gables face the ring road.
    for (const x of [-1.25, 1.25]) {
      d.mesh(g, futureShape(d, 'gable'), [2.6, 1.15, 4], [x, GROUND + 1.7, z], NIGHT);
      litWindow(d, g, 0.9, 0.7, x * 1.32, GROUND + 0.95, z + 1.92);
    }
    airlock(d, g, 0, 0.75, z + 1.95);
    sail(d, g, -4, 1.7, 3.1, 1.6, 0, 0.2);
    if (level >= 2) {
      sail(d, g, 2.7, 2.6, 3.4, 1.7, 1.7, -0.15);
      // Rolled cloth on its rack beside the door.
      for (let n = 0; n < 4; n++) {
        const roll = d.mesh(
          g,
          'cylinder',
          [0.15, 1.3, 0.15],
          [-1.9, GROUND + 0.22 + (n % 2) * 0.32, 1.5 + Math.floor(n / 2) * 0.36],
          p.light,
        );
        roll.rotation.z = Math.PI / 2;
        roll.name = 'Rolled sailcloth';
      }
      for (const x of [-2.4, -1.4]) d.box(g, 0.08, 0.7, 0.8, x, GROUND + 0.35, 1.68, p.timber);
    }
    if (level >= 3) {
      // A copper gantry over the roof carries the last great sail.
      for (const x of [-2.75, 2.75])
        d.rod(g, [x, GROUND, -2.4], [x, 4.3, -2.4], 0.09, COPPER).name = 'Sail gantry';
      d.rod(g, [-2.75, 4.3, -2.4], [2.75, 4.3, -2.4], 0.09, COPPER);
      const great = d.group(g, 0, 4.25, -2.4);
      great.name = 'Great sail';
      const cloth = d.mesh(
        great,
        futureShape(d, 'pennant'),
        [1.5, 4.8, 1.1],
        [-2.4, -0.05, 0],
        p.light,
      );
      // The pennant's straight edge hangs from the gantry and its point comes down.
      cloth.rotation.z = -Math.PI / 2;
      moves(great, (time) => {
        great.rotation.x = Math.sin(time * 0.25) * 0.06;
      });
      lamp(d, g, 1.4, 2.4, GROUND);
      d.box(g, 1.5, 0.14, 0.36, 3.7, 0.42, 0.6, p.timber).name = 'Sailmakers’ bench';
    }
  },
  // The cradle. The ship lies in it at level 2, and at level 3 it has gone and the light
  // that calls it home is lit.
  departureBerth(d, g, level) {
    const { z } = WAYFARER_BERTH;
    d.mesh(g, futureShape(d, 'octagon'), [4.9, 0.05, 3.1], [0, GROUND + 0.02, z], NIGHT).name =
      'Berth floor';
    // Copper ribs, open to the sky, on a low keel.
    d.box(g, 7.4, 0.3, 0.5, 0, GROUND + 0.17, z, p.deep).name = 'Cradle keel';
    for (const x of [-3, -1.5, 0, 1.5, 3]) {
      const reach = 2.1 - Math.abs(x) * 0.16;
      const rib = d.mesh(g, vaultArch(d), [0.2, reach, reach], [x, GROUND + reach, z], COPPER);
      rib.rotation.x = Math.PI;
      rib.name = 'Cradle rib';
      for (const side of [-1, 1])
        d.ball(g, x, GROUND + reach + 0.05, z + side * reach, 0.12, p.light, 'rock');
    }
    // Where visitors stop and look up.
    for (const side of [-1, 1]) {
      d.box(g, 1.7, 0.14, 0.4, side * 2.6, 0.44, 4.2, p.timber).name = 'Berth bench';
      lamp(d, g, side * 1.4, 4.9, GROUND);
    }
    if (level === 2) {
      const ship = wayfarer(d, g);
      ship.position.set(0, WAYFARER_BERTH.y, z);
    }
    if (level >= 2) {
      // The gangway and its tower.
      d.rod(g, [-4.6, GROUND, 1.9], [-4.6, 3.3, 1.9], 0.1, p.deep).name = 'Gangway tower';
      d.rod(g, [-4.1, GROUND, 1.9], [-4.1, 3.3, 1.9], 0.1, p.deep);
      for (const y of [1, 1.8, 2.6]) d.rod(g, [-4.6, y, 1.9], [-4.1, y + 0.5, 1.9], 0.04, p.deep);
      d.box(g, 0.9, 0.12, 0.9, -4.35, 3.3, 1.9, p.timber);
      d.box(g, 3, 0.1, 0.6, -2.7, 3.2, 1.4, p.timber).rotation.y = 0.35;
    }
    if (level >= 3) {
      // The home light: a lamp in a copper crown where the ship's mast used to stand.
      d.mesh(g, futureShape(d, 'octagon'), [0.8, 0.5, 0.8], [0, GROUND + 0.45, z], p.shell);
      d.rod(g, [0, GROUND + 0.6, z], [0, 3.5, z], 0.09, COPPER).name = 'Home light mast';
      d.mesh(g, futureShape(d, 'hoop'), [0.55, 0.55, 0.5], [0, 3.9, z], COPPER);
      d.mesh(g, futureShape(d, 'hoop'), [0.55, 0.55, 0.5], [0, 3.9, z], COPPER).rotation.y =
        Math.PI / 2;
      const light = litWindow(d, g, 0.42, 0.42, 0, 3.9, z);
      light.scale.z = 0.42;
      light.rotation.set(0.6, 0.7, 0);
      light.name = 'Home light';
      moves(light, (time) => light.scale.setScalar(0.42 * (1 + Math.sin(time * 1.1) * 0.08)));
      // Small things people left for the ship: letters and flowers along the keel.
      for (let n = 0; n < 7; n++) {
        const x = -2.7 + n * 0.9;
        if (n === 3) continue;
        d.box(g, 0.2, 0.16, 0.2, x, GROUND + 0.4, z, n % 2 ? p.timber : p.shell).rotation.y = n;
        d.ball(g, x + 0.16, GROUND + 0.52, z + 0.05, 0.08, p.flower, 'rock').name = 'Farewell gift';
      }
      for (const side of [-1, 1]) {
        d.rod(g, [side * 4.7, GROUND, -2.8], [side * 4.7, 2.6, -2.8], 0.05, p.deep);
        d.mesh(g, futureShape(d, 'pennant'), [0.9, 0.5, 1], [side * 4.7, 2.1, -2.8], p.light).name =
          'Harbour pennant';
      }
    }
  },
  // Instruments flown on long lines.
  kiteObservatory(d, g, level) {
    module(d, g, 0, -0.4, 2.2, 2.6, 1.3, 0, p.roof);
    d.box(g, 2.3, 0.12, 2.7, 0, GROUND + 1.36, -0.4, NIGHT);
    starDeck(d, g, 0, GROUND + 1.44, -0.6, 2, 1.8, level >= 3);
    const winch = (x, z) => {
      d.box(g, 0.7, 0.2, 0.6, x, GROUND + 0.1, z, p.timber);
      const drum = d.mesh(g, 'cylinder', [0.24, 0.5, 0.24], [x, GROUND + 0.42, z], COPPER);
      drum.rotation.z = Math.PI / 2;
      drum.name = 'Kite winch';
      return [x, GROUND + 0.42, z];
    };
    kite(d, g, -3.1, 5, -2.2, winch(-2.7, 1.2), 0, p.light);
    if (level >= 2) {
      kite(d, g, 3, 6, -2.6, winch(2.7, 1.2), 1.9, COPPER);
      dome(d, g, 2.6, -2.2, 0.85, 0.6);
      d.box(g, 1.3, 0.14, 0.36, -2.6, 0.42, 2.6, p.timber).name = 'Kite watchers’ bench';
    }
    if (level >= 3) {
      kite(d, g, -0.8, 7.2, -3.4, winch(-2.5, -2.2), 3.6, p.shell);
      // A wind vane that has never had any wind.
      d.rod(g, [3.7, GROUND, 0.4], [3.7, 2.5, 0.4], 0.045, p.deep);
      const vane = d.group(g, 3.7, 2.55, 0.4);
      vane.name = 'Vane';
      d.rod(vane, [-0.45, 0, 0], [0.45, 0, 0], 0.03, COPPER);
      d.box(vane, 0.3, 0.26, 0.03, -0.45, 0, 0, COPPER);
      moves(vane, (time) => {
        vane.rotation.y = 0.6 + Math.sin(time * 0.09) * 0.9;
      });
      lamp(d, g, 1.5, 3.1, GROUND);
      lamp(d, g, -1.5, 3.3, GROUND);
    }
  },
};
