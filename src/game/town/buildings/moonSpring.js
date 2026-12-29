import { CylinderGeometry } from 'three';
import {
  MOON_PALETTE as p,
  SPRING_AMBER as AMBER,
  SPRING_SILVER as SILVER,
} from '../../../data/futureArchitecture';
import { signalPulse } from './moonSignal';
import { futureShape } from './futureShapes';
import {
  airlock,
  habitatGlass,
  habitatRim,
  lamp,
  litWindow,
  module,
  moves,
  vaultArch,
  willowkinTree,
} from './moonKit';
import { GROUND, glassVault, orchardTree, planter } from './moonRising';

// The Returning Spring: Glasswater Vale's buildings, in a ring round the First Grove. Local
// +z is each lot's front and faces the tree. New Hollow's lunar kit softens here: amber
// roofs, silver branches that carry water and light, and beds of green up to every step. At
// most eight materials, hatch and public path (MOON_LOT_TABLE) clear.
const TAU = Math.PI * 2;

/** A branch, silver by default: a stem that forks once and ends in small lights or drops. */
function branch(d, g, [x, y, z], turn, height, reach, tip = p.light, stem = SILVER) {
  const bend = [
    x + Math.sin(turn) * reach * 0.3,
    y + height * 0.62,
    z + Math.cos(turn) * reach * 0.3,
  ];
  d.rod(g, [x, y, z], bend, 0.06, stem).name = 'Silver branch';
  for (const fork of [-0.55, 0.5]) {
    const end = [
      bend[0] + Math.sin(turn + fork) * reach * 0.7,
      y + height * (fork > 0 ? 1 : 0.88),
      bend[2] + Math.cos(turn + fork) * reach * 0.7,
    ];
    d.rod(g, bend, end, 0.04, stem);
    d.ball(g, end[0], end[1], end[2], 0.09, tip, 'rock');
  }
}
/** A garden bed: a low kerb with rows of leaves. */
function bed(d, g, x, z, w, dep, rows = 3, kerb = p.timber) {
  d.box(g, w, 0.18, dep, x, GROUND + 0.09, z, kerb).name = 'Garden bed';
  for (let n = 0; n < rows; n++)
    d.ball(
      g,
      x + ((n + 0.5) / rows - 0.5) * w,
      GROUND + 0.27,
      z,
      [(w / rows) * 0.42, 0.17, dep * 0.4],
      p.green,
      futureShape(d, 'leafy'),
    );
}
/** A round-roofed Vale house with a lit window each side of its door. */
function valeHouse(d, g, x, z, r, h) {
  d.mesh(g, 'cylinder', [r, h, r], [x, GROUND + h / 2, z], p.shell);
  d.mesh(g, 'cylinder', [r + 0.05, 0.08, r + 0.05], [x, GROUND + 0.22, z], SILVER);
  d.mesh(
    g,
    futureShape(d, 'dome'),
    [r + 0.28, r * 0.72, r + 0.28],
    [x, GROUND + h, z],
    AMBER,
  ).name = 'Amber roof';
  d.ball(g, x, GROUND + h + r * 0.74, z, 0.1, p.light, 'rock');
  for (const side of [-1, 1]) {
    const pane = litWindow(d, g, 0.32, 0.4, x + side * r * 0.62, GROUND + h * 0.62, z + r * 0.8);
    pane.rotation.y = side * 0.66;
  }
  airlock(d, g, x, 0.7, z + r + 0.02, 0, 0.92);
}
/** A pool of still water in a silver kerb. */
function pool(d, g, x, y, z, r) {
  d.mesh(g, 'cylinder', [r, 0.2, r], [x, y - 0.06, z], SILVER);
  d.mesh(g, 'cylinder', [r - 0.14, 0.05, r - 0.14], [x, y + 0.04, z], p.glass).name = 'Vale water';
}
/** A firefly lamp: it wanders a little about its place, and rests with reduced motion. */
function firefly(d, g, x, y, z, phase) {
  const light = d.ball(g, x, y, z, 0.055, p.light, 'rock');
  light.name = 'Firefly';
  return moves(light, (time) => {
    light.position.set(
      x + Math.sin(time * 0.5 + phase) * 0.35,
      y + Math.sin(time * 0.83 + phase * 2) * 0.22,
      z + Math.cos(time * 0.41 + phase) * 0.35,
    );
  });
}
export const FIRST_TREE = 'First tree';
/** The tree from the drifting nursery: a silver-barked trunk under broad layered crowns. */
function groveTree(d, parent, x, z, scale) {
  // Its own group, standing at the foot of the trunk, so the tree can be seen to grow.
  const foot = GROUND + 0.3,
    g = d.group(parent, x, foot, z);
  g.name = FIRST_TREE;
  d.rod(g, [0, 0, 0], [0, 2.3 * scale, 0], 0.17 * scale, SILVER).name = 'First tree trunk';
  for (const [turn, reach, y, size] of [
    [0.3, 0.95, 1.7, 0.85],
    [2.4, 1.05, 1.95, 0.9],
    [4.5, 0.95, 1.8, 0.85],
    [1.4, 0.45, 2.55, 0.95],
    [3.6, 0.4, 2.8, 0.8],
  ]) {
    const at = [Math.sin(turn) * reach * scale, y * scale, Math.cos(turn) * reach * scale];
    d.rod(g, [0, (y - 0.7) * scale, 0], at, 0.07 * scale, SILVER);
    d.ball(
      g,
      at[0],
      at[1] + 0.2 * scale,
      at[2],
      [size * scale, size * 0.62 * scale, size * scale],
      p.green,
      futureShape(d, 'leafy'),
    ).name = 'First tree crown';
    if (scale > 0.7)
      d.ball(
        g,
        at[0] + 0.3 * scale,
        at[1] + 0.52 * scale,
        at[2] + 0.45 * scale,
        0.1 * scale,
        p.light,
        'rock',
      ).name = 'First tree seed';
  }
}

/** Where the nursery's ring rests on the dock's stilts, in the dock's own frame. */
export const NURSERY_BERTH = Object.freeze({ y: GROUND + 1.25, z: -1.6 });
const NURSERY_REACH = 2.45;
/** The middle of each of the nursery's six rooms, about the ring's centre. */
export const nurseryRooms = () =>
  Array.from({ length: 6 }, (_, n) => {
    const a = (n * TAU) / 6 + TAU / 12;
    return [Math.sin(a) * NURSERY_REACH, Math.cos(a) * NURSERY_REACH];
  });
/**
 * The drifting nursery The Wayfarer brings home: a silver ring of glass rooms, dark until
 * they are `open`. Its origin is the ring's centre, so the homecoming can fly it in
 * (MoonMilestones.js).
 */
export function driftingNursery(d, parent, open = false) {
  const nursery = d.group(parent);
  nursery.name = 'Drifting nursery';
  const hoop = d.mesh(
    nursery,
    futureShape(d, 'hoop'),
    [NURSERY_REACH, NURSERY_REACH, 1.1],
    [0, 0, 0],
    SILVER,
  );
  hoop.rotation.x = Math.PI / 2;
  hoop.name = 'Drifting nursery ring';
  for (const [x, z] of nurseryRooms()) {
    d.mesh(nursery, 'cylinder', [0.72, 0.24, 0.72], [x, -0.05, z], p.deep);
    const room = d.mesh(
      nursery,
      futureShape(d, 'dome'),
      [0.7, 0.72, 0.7],
      [x, 0.07, z],
      open ? p.glass : p.deep,
    );
    room.name = 'Nursery room';
    if (!open) continue;
    // Opened: the frost is gone and something small grows in each room.
    habitatGlass(d, room);
    d.ball(nursery, x, 0.25, z, [0.36, 0.26, 0.36], p.green, futureShape(d, 'leafy'));
  }
  return nursery;
}

// The Mist terraces' three steps, front to back.
const TERRACES = Object.freeze(
  [
    { width: 6.6, depth: 1.35, top: GROUND + 0.7, z: 0.6 },
    { width: 5.8, depth: 1.35, top: GROUND + 1.75, z: -0.75 },
    { width: 4.8, depth: 2.5, top: GROUND + 2.8, z: -2.65 },
  ].map(Object.freeze),
);
/** A glass vault over one side of a step, on silver arches. */
function terraceVault(d, g, x, y, z, length, height) {
  const arch = vaultArch(d);
  const half = 0.6;
  // A half barrel along x, one unit long, high and half as wide.
  d.geometries['moon-barrel-vault'] ??= new CylinderGeometry(
    1,
    1,
    1,
    10,
    1,
    false,
    0,
    Math.PI,
  ).rotateZ(Math.PI / 2);
  habitatGlass(d, d.mesh(g, 'moon-barrel-vault', [length, height, half], [x, y, z], p.glass));
  for (const at of [-0.5, 0, 0.5])
    d.mesh(g, arch, [0.06, height, half], [x + at * (length - 0.06), y, z], SILVER).name =
      'Terrace arch';
  d.rod(g, [x - length / 2, y + height, z], [x + length / 2, y + height, z], 0.03, SILVER);
}
// What grows on the two vaulted steps: low broad ferns, then slender spires in flower.
const TERRACE_PLANTS = [
  (d, g, x, y, z, length) => {
    for (let n = 0; n < 5; n++)
      d.ball(
        g,
        x + ((n + 0.5) / 5 - 0.5) * length * 0.9,
        y + 0.2,
        z + (n % 2 ? 0.16 : -0.14),
        [0.32, 0.24 + (n % 2) * 0.12, 0.3],
        p.green,
        futureShape(d, 'leafy'),
      ).name = 'Terrace fern';
  },
  (d, g, x, y, z, length) => {
    for (let n = 0; n < 4; n++) {
      const at = x + ((n + 0.5) / 4 - 0.5) * length * 0.88,
        tall = 0.78 + (n % 2) * 0.24;
      d.ball(g, at, y + tall / 2, z, [0.15, tall / 2, 0.15], p.green, 'rock').name =
        'Terrace spire';
      d.ball(g, at, y + tall, z, 0.09, p.flower, 'rock').name = 'Spire flower';
    }
  },
];
/** The top step: one broad tree under a dome it has nearly outgrown. */
function terraceCrown(d, g, y, z) {
  const r = 1.62;
  d.mesh(g, 'cylinder', [r + 0.06, 0.3, r + 0.06], [0, y + 0.15, z], p.shell);
  const shell = d.mesh(g, futureShape(d, 'dome'), [r, 2.15, r], [0, y + 0.3, z], p.glass);
  habitatGlass(d, shell);
  habitatRim(d, g, 0, y + 0.31, z, r + 0.08);
  for (const turn of [0, Math.PI / 3, (2 * Math.PI) / 3]) {
    let last = null;
    for (let n = 0; n <= 8; n++) {
      const a = (n / 8) * Math.PI,
        reach = Math.cos(a) * r;
      const point = [
        Math.cos(turn) * reach,
        y + 0.3 + Math.sin(a) * 2.16,
        z + Math.sin(turn) * reach,
      ];
      if (last) d.rod(g, last, point, 0.035, SILVER);
      last = point;
    }
  }
  d.rod(g, [0, y + 0.3, z], [0, y + 1.5, z], 0.1, SILVER).name = 'Terrace tree trunk';
  for (const [n, [x, up, dz, size]] of [
    [-0.62, 1.25, 0.2, 0.62],
    [0.6, 1.35, 0.1, 0.66],
    [0, 1.3, -0.62, 0.62],
    [0.02, 1.8, 0, 0.72],
  ].entries()) {
    d.ball(g, x, y + up, z + dz, [size, size * 0.6, size], p.green, futureShape(d, 'leafy')).name =
      'Terrace tree crown';
    d.ball(g, x * 1.2, y + up - 0.1, z + dz + 0.5, 0.1, n % 2 ? p.light : p.flower, 'rock').name =
      'Terrace fruit';
  }
}

export const SPRING_FORMS = {
  // The drifting nursery, brought down: a ring of glass rooms on silver stilts.
  receivingDock(d, g, level) {
    const z = -1.6;
    module(d, g, 0, 1.75, 1.6, 1.4, 1.1, 0, p.deep);
    d.box(g, 1.7, 0.1, 1.5, 0, GROUND + 1.14, 1.75, AMBER);
    for (const [x, rz] of nurseryRooms())
      d.rod(g, [x, GROUND, z + rz], [x, NURSERY_BERTH.y - 0.15, z + rz], 0.05, p.deep);
    driftingNursery(d, g, level >= 2).position.set(0, NURSERY_BERTH.y, NURSERY_BERTH.z);
    if (level >= 2) {
      // A stair up to the last room, where the seed was found.
      for (let n = 0; n < 4; n++)
        d.box(
          g,
          0.8,
          0.12,
          0.34,
          -3.15 + n * 0.02,
          GROUND + 0.2 + n * 0.26,
          1.9 - n * 0.36,
          p.timber,
        );
      lamp(d, g, 1.6, 2.9, GROUND);
    }
    if (level >= 3) {
      for (const [x, bz, turn] of [
        [-4, -3, 0.9],
        [4, -3, -0.9],
        [3.9, 0.9, -1.7],
      ])
        branch(d, g, [x, GROUND, bz], turn, 2.6, 1.5);
      d.mesh(g, 'cylinder', [0.8, 0.3, 0.8], [0, GROUND + 0.15, z], p.shell);
      d.ball(g, 0, GROUND + 0.72, z, [0.3, 0.42, 0.3], AMBER, 'rock').name = 'Warm seed lamp';
      d.box(g, 1.4, 0.14, 0.36, -2.4, 0.42, 3.4, p.timber).name = 'Nursery bench';
    }
  },
  // Three planted steps under glass, each its own small wood: low ferns, then slender spires,
  // then one broad tree. Water climbs past them as mist and comes down the middle as a stair.
  mistTerraces(d, g, level) {
    module(d, g, 0, 2.6, 1.3, 1, 1);
    d.box(g, 1.4, 0.1, 1.1, 0, GROUND + 1.04, 2.6, p.light);
    d.box(g, 2.1, 0.16, 0.62, 0, GROUND + 0.08, 1.62, SILVER);
    d.box(g, 1.9, 0.05, 0.44, 0, GROUND + 0.17, 1.62, p.glass).name = 'Cascade pool';
    for (const [n, step] of TERRACES.entries()) {
      const { width, depth, top, z } = step;
      d.box(g, width, top - GROUND, depth, 0, (GROUND + top) / 2, z, p.shell).name = 'Terrace';
      d.box(g, width + 0.08, 0.09, depth + 0.08, 0, top - 0.08, z, SILVER).name = 'Terrace lip';
      // The water stair: along this step, then over its edge to the one below.
      const front = z + depth / 2,
        below = TERRACES[n - 1]?.top ?? GROUND + 0.17;
      d.box(g, 0.8, 0.05, depth, 0, top + 0.02, z, p.glass).name = 'Terrace water';
      d.box(g, 0.8, top - below, 0.06, 0, (top + below) / 2, front + 0.03, p.glass).name = 'Fall';
      const open = level <= n;
      for (const side of [-1, 1]) {
        const length = width / 2 - 0.62,
          x = side * (0.5 + length / 2);
        if (open) {
          // Not glazed yet: a bed of seedlings that shows what is coming.
          for (let i = 0; i < 3; i++)
            d.ball(
              g,
              x + (i - 1) * length * 0.32,
              top + 0.09,
              z,
              [0.2, 0.13, 0.24],
              p.green,
              futureShape(d, 'leafy'),
            ).name = 'Terrace seedling';
        } else if (n < 2) {
          TERRACE_PLANTS[n](d, g, x, top, z, length);
          terraceVault(d, g, x, top, z, length, n ? 1.32 : 0.86);
        }
      }
      if (!open && n === 2) terraceCrown(d, g, top, z);
    }
    if (level >= 2) {
      for (const side of [-1, 1])
        branch(d, g, [side * 3.5, GROUND, -1.7], side * -0.5, 4.2, 1.3, p.glass);
      // The mist itself: soft pale rounds that rise off the stair.
      for (let n = 0; n < 5; n++) {
        const x = (n - 2) * 0.42,
          z = 0.9 - n * 0.55;
        const puff = d.ball(g, x, 2, z, [0.5, 0.24, 0.4], p.glass, futureShape(d, 'leafy'));
        habitatGlass(d, puff);
        puff.name = 'Rising mist';
        moves(puff, (time) => {
          const rise = (time * 0.07 + n * 0.23) % 1;
          puff.position.y = 1.4 + n * 0.45 + rise * 1.7;
          puff.scale.set(0.26 + rise * 0.42, 0.14 + rise * 0.14, 0.22 + rise * 0.26);
        });
      }
    }
    if (level >= 3) {
      pool(d, g, 3.3, GROUND + 0.1, 2.5, 0.8);
      bed(d, g, -3.1, 2.5, 1.7, 0.8, 3, SILVER);
      lamp(d, g, -1.6, 3.2, GROUND);
    }
  },
  // One roof, one oven and one very long table.
  seedKitchen(d, g, level) {
    d.box(g, 3.6, 1.5, 2.6, 0, GROUND + 0.75, -0.75, p.shell);
    d.box(g, 3.66, 0.08, 2.66, 0, GROUND + 0.22, -0.75, SILVER);
    d.mesh(g, futureShape(d, 'gable'), [4.1, 1.3, 2.95], [0, GROUND + 1.5, -0.75], AMBER).name =
      'Amber roof';
    for (const side of [-1, 1]) litWindow(d, g, 0.6, 0.55, side * 1.15, GROUND + 0.95, 0.57);
    airlock(d, g, 0, 0.72, 0.57);
    d.box(g, 0.5, 1.2, 0.5, 1.1, GROUND + 2.3, -1.5, p.shell).name = 'Kitchen chimney';
    d.box(g, 0.6, 0.12, 0.6, 1.1, GROUND + 2.9, -1.5, AMBER);
    // The table starts on one side of the path.
    const table = (x, z, length) => {
      d.box(g, length, 0.08, 0.7, x, GROUND + 0.62, z, p.timber).name = 'Long table';
      for (const side of [-1, 1]) {
        d.box(g, 0.1, 0.6, 0.5, x + side * (length / 2 - 0.2), GROUND + 0.3, z, p.timber);
        d.box(g, length, 0.08, 0.26, x, GROUND + 0.36, z + side * 0.62, p.timber);
      }
      for (let n = 0; n < Math.floor(length / 0.55); n++)
        d.mesh(
          g,
          'cylinder',
          [0.12, 0.05, 0.12],
          [x - length / 2 + 0.35 + n * 0.55, GROUND + 0.69, z + (n % 2 ? 0.17 : -0.17)],
          n % 3 ? p.shell : AMBER,
        );
    };
    table(-2.7, 2.3, 2.9);
    if (level >= 2) {
      table(2.7, 2.3, 2.9);
      // The bread oven, always warm.
      d.mesh(g, 'cylinder', [0.95, 0.6, 0.95], [3.1, GROUND + 0.3, -1.2], p.shell);
      d.mesh(g, futureShape(d, 'dome'), [0.95, 0.85, 0.95], [3.1, GROUND + 0.6, -1.2], AMBER).name =
        'Bread oven';
      litWindow(d, g, 0.4, 0.3, 3.1, GROUND + 0.78, -0.24);
      bed(d, g, -3.2, -0.9, 1.6, 0.9);
      bed(d, g, -3.2, -2.3, 1.6, 0.9);
    }
    if (level >= 3) {
      // Lights strung over both tables, from silver branches at their ends.
      for (const side of [-1, 1]) {
        branch(d, g, [side * 4.4, GROUND, 1.4], side * -0.9, 2.5, 1.1);
        for (let n = 0; n < 5; n++)
          d.ball(
            g,
            side * (1.1 + n * 0.75),
            2.25 + Math.abs(n - 2) * 0.09,
            2.3,
            0.07,
            p.light,
            'rock',
          ).name = 'Table light';
        d.rod(g, [side * 1.1, 2.45, 2.3], [side * 4.1, 2.45, 2.3], 0.01, p.deep);
      }
      orchardTree(d, g, 0.2, -3.7, 1.3);
      orchardTree(d, g, -1.7, -3.6, 1.1);
      planter(d, g, 1.3, 1.1, 0.7);
    }
  },
  // Round houses with amber roofs, and a bed under every window.
  gardenHomes(d, g, level) {
    valeHouse(d, g, 0, -1, 1.35, 1.5);
    valeHouse(d, g, -2.9, -0.4, 1.05, 1.2);
    valeHouse(d, g, 2.9, -0.4, 1.05, 1.2);
    bed(d, g, -2.9, 1.7, 1.7, 0.7);
    bed(d, g, 2.9, 1.7, 1.7, 0.7);
    if (level >= 2) {
      valeHouse(d, g, -1.7, -3.5, 1.15, 2);
      valeHouse(d, g, 1.7, -3.5, 1.15, 2.4);
      bed(d, g, -1.7, 3, 1.5, 0.7);
      bed(d, g, 1.9, 3, 1.5, 0.7);
      lamp(d, g, 1, 1.9, GROUND);
    }
    if (level >= 3) {
      // A glazed porch, a climbing silver branch and trees of the homes' own.
      orchardTree(d, g, -4.4, -1.6, 1.4);
      orchardTree(d, g, 4.4, -1.6, 1.4);
      for (const side of [-1, 1]) branch(d, g, [side * 1.55, GROUND, 0.6], side * 0.9, 2.4, 0.9);
      for (const x of [-3.7, -2.9, -2.1, 2.1, 2.9, 3.7])
        d.ball(g, x, GROUND + 0.46, 1.8, 0.09, p.light, 'rock').name = 'Pea flower';
      d.box(g, 1.3, 0.14, 0.36, -3.6, 0.42, 2.7, p.timber).name = 'Garden bench';
    }
  },
  // A round tower of drawers. The small gold knobs run all the way to the top.
  seedArchive(d, g, level) {
    const z = -0.9;
    const tier = (r, y, h) => {
      d.mesh(g, 'cylinder', [r, h, r], [0, y + h / 2, z], p.shell);
      d.mesh(g, 'cylinder', [r + 0.08, 0.08, r + 0.08], [0, y + h, z], SILVER);
    };
    tier(2.5, GROUND, 1.5);
    airlock(d, g, 0, 0.75, z + 2.53);
    // Drawer fronts face the grove; their knobs catch the light.
    const drawers = (r, y, rows, count, spread) => {
      for (let row = 0; row < rows; row++)
        for (let n = 0; n < count; n++) {
          const a = (n / (count - 1) - 0.5) * spread;
          if (y < 1 && Math.abs(a) < 0.35) continue;
          const front = d.box(
            g,
            0.36,
            0.3,
            0.08,
            Math.sin(a) * r,
            y + row * 0.4,
            z + Math.cos(a) * r,
            p.timber,
          );
          front.rotation.y = a;
          front.name = 'Seed drawer';
          d.ball(
            g,
            Math.sin(a) * (r + 0.07),
            y + row * 0.4,
            z + Math.cos(a) * (r + 0.07),
            0.04,
            p.light,
            'rock',
          );
        }
    };
    drawers(2.5, GROUND + 0.45, 3, 9, 2.7);
    if (level >= 2) {
      tier(1.8, GROUND + 1.55, 1.2);
      drawers(1.8, GROUND + 1.85, 2, 7, 2.5);
    } else d.mesh(g, futureShape(d, 'dome'), [2.3, 1, 2.3], [0, GROUND + 1.55, z], AMBER);
    if (level >= 2) {
      d.mesh(g, futureShape(d, 'dome'), [1.7, 0.95, 1.7], [0, GROUND + 2.8, z], AMBER).name =
        'Amber roof';
      bed(d, g, -3.6, 1.6, 1.5, 0.8);
      bed(d, g, 3.6, 1.6, 1.5, 0.8);
    }
    if (level >= 3) {
      // A glass lantern on top, where one seed of each kind is grown to be drawn.
      d.mesh(g, 'cylinder', [0.62, 0.3, 0.62], [0, GROUND + 3.75, z], SILVER);
      d.ball(g, 0, GROUND + 4.15, z, [0.36, 0.3, 0.36], p.green, futureShape(d, 'leafy'));
      habitatGlass(
        d,
        d.mesh(g, futureShape(d, 'dome'), [0.62, 0.95, 0.62], [0, GROUND + 3.9, z], p.glass),
      );
      for (const side of [-1, 1]) branch(d, g, [side * 3.3, GROUND, -2.4], side * -0.5, 3, 1.2);
      d.box(g, 1.2, 0.5, 0.7, 2.4, GROUND + 0.25, 2.9, p.timber).name = 'Drawing table';
      d.box(g, 0.7, 0.03, 0.5, 2.4, GROUND + 0.52, 2.9, p.shell);
      lamp(d, g, -1.5, 3.2, GROUND);
    }
  },
  // A long glass hall whose frame is grown rather than built.
  graftingHall(d, g, level) {
    d.box(g, 6.6, 0.5, 3.6, 0, GROUND + 0.25, -0.75, p.shell);
    for (const x of [-1.6, 0, 1.6]) orchardTree(d, g, x, -0.75, 1.35, x === 0);
    for (const x of [-2.5, 2.5]) willowkinTree(d, g, x, 0.5, -0.75, 0.8);
    habitatGlass(
      d,
      d.mesh(g, futureShape(d, 'dome'), [3.25, 2.35, 1.75], [0, GROUND + 0.5, -0.75], p.glass),
    );
    // Willow ribs, bent over while they were green.
    for (const x of [-2.1, -0.75, 0.75, 2.1]) {
      const height = 2.42 * Math.sqrt(1 - (x / 3.3) ** 2),
        half = 1.8 * Math.sqrt(1 - (x / 3.3) ** 2);
      let last = null;
      for (let n = 0; n <= 6; n++) {
        const a = (n / 6) * Math.PI,
          point = [x, GROUND + 0.5 + Math.sin(a) * height, -0.75 + Math.cos(a) * half];
        if (last) d.rod(g, last, point, 0.055, p.timber).name = 'Willow rib';
        last = point;
      }
    }
    d.box(g, 1.3, 1.1, 0.4, 0, GROUND + 0.55, 0.9, p.shell);
    airlock(d, g, 0, 0.75, 1.13);
    if (level >= 2) {
      // Grafting benches along the front, each cutting in its own pot.
      for (const side of [-1, 1]) {
        d.box(g, 2, 0.1, 0.6, side * 2.6, GROUND + 0.6, 2.3, p.timber).name = 'Grafting bench';
        for (const end of [-1, 1])
          d.box(g, 0.1, 0.6, 0.5, side * 2.6 + end * 0.85, GROUND + 0.3, 2.3, p.timber);
        for (let n = 0; n < 4; n++) {
          const x = side * 2.6 - 0.72 + n * 0.48;
          d.mesh(g, 'cylinder', [0.12, 0.18, 0.12], [x, GROUND + 0.74, 2.3], p.flower);
          d.ball(g, x, GROUND + 0.94, 2.3, [0.13, 0.15, 0.13], p.green, futureShape(d, 'leafy'));
        }
      }
      glassVault(d, g, 0, -3.8, 4.6, { half: 0.85, height: 1.05 });
      for (const x of [-1.4, 0, 1.4]) orchardTree(d, g, x, -3.8, 0.7, true);
    }
    if (level >= 3) {
      // The tree that took: half valley apple, half stranger, with its ribbon still on.
      d.mesh(g, 'cylinder', [0.7, 0.3, 0.7], [-3.6, GROUND + 0.15, 3.5], p.roof);
      d.rod(g, [-3.6, GROUND + 0.2, 3.5], [-3.6, 1.5, 3.5], 0.08, p.timber).name = 'Grafted tree';
      d.mesh(g, 'cylinder', [0.12, 0.12, 0.12], [-3.6, 1.1, 3.5], p.flower);
      d.ball(g, -3.88, 1.8, 3.5, [0.5, 0.42, 0.5], p.green, futureShape(d, 'leafy'));
      d.ball(g, -3.3, 1.9, 3.5, [0.46, 0.4, 0.46], p.light, futureShape(d, 'leafy'));
      // Steel stems, like the frame of the second house.
      for (const x of [-3.9, 3.9])
        branch(d, g, [x, GROUND, -1.6], x > 0 ? -2.4 : 2.4, 2.9, 1.1, p.light, p.roof);
      lamp(d, g, 1.3, 3.3, GROUND);
    }
  },
  // The First Grove. The tree grows with each level, and at last lights the path.
  firstGrove(d, g, level) {
    const z = -0.8;
    d.mesh(g, 'cylinder', [4.6, 0.26, 4.6], [0, GROUND + 0.13, z], SILVER);
    d.mesh(g, 'cylinder', [4.35, 0.1, 4.35], [0, GROUND + 0.26, z], p.green).name = 'Grove ground';
    habitatRim(d, g, 0, GROUND + 0.32, z, 4.5);
    groveTree(d, g, 0, z, [0.42, 0.95, 1.6][level - 1]);
    // The string the school held, and the first ring of stones.
    for (let n = 0; n < 10; n++) {
      const a = (n * TAU) / 10 + 0.3;
      d.ball(
        g,
        Math.sin(a) * 1.5,
        GROUND + 0.36,
        z + Math.cos(a) * 1.5,
        [0.18, 0.12, 0.18],
        p.shell,
        'rock',
      );
    }
    for (const side of [-1, 1])
      d.box(g, 1.6, 0.14, 0.4, side * 2.7, 0.44, 5, p.timber).name = 'Grove bench';
    if (level >= 2) {
      // A stream round the tree, and three young ones from the valley.
      const stream = d.mesh(
        g,
        futureShape(d, 'hoop'),
        [2.7, 2.7, 0.35],
        [0, GROUND + 0.3, z],
        p.glass,
      );
      stream.rotation.x = Math.PI / 2;
      stream.name = 'Grove stream';
      for (const degrees of [70, 180, 290]) {
        const a = (degrees * Math.PI) / 180;
        willowkinTree(d, g, Math.sin(a) * 3.7, GROUND + 0.28, z + Math.cos(a) * 3.7, 0.7);
      }
    }
    if (level >= 3) {
      // Fallen seeds that glow with each pulse of the stone, and lanterns round the bed.
      for (let n = 0; n < 8; n++) {
        const a = (n * TAU) / 8 + 0.2,
          size = 0.11 + (n % 3) * 0.02,
          reach = 1.95 + (n % 2) * 1.45;
        const seed = d.ball(
          g,
          Math.sin(a) * reach,
          GROUND + 0.42,
          z + Math.cos(a) * reach,
          size,
          p.light,
          'rock',
        );
        seed.name = 'Glowing seed';
        moves(seed, (time) => seed.scale.setScalar(size * (1 + signalPulse(time) * 0.8)));
      }
      for (const degrees of [35, 145, 215, 325]) {
        const a = (degrees * Math.PI) / 180;
        lamp(d, g, Math.sin(a) * 5.4, z + Math.cos(a) * 5.4, GROUND);
      }
    }
  },
  // A path to take slowly, after the lamps go out.
  fireflyWalk(d, g, level) {
    pool(d, g, -1.5, GROUND + 0.12, -1.3, 1.9);
    // Stepping stones wander from the front to the far side.
    for (const [x, z] of [
      [0, 3.1],
      [0.5, 2.3],
      [1.2, 1.5],
      [1.5, 0.5],
      [1.3, -0.6],
      [0.8, -1.7],
      [0.9, -2.8],
      [0.2, -3.7],
    ])
      d.mesh(g, futureShape(d, 'octagon'), [0.42, 0.08, 0.42], [x, GROUND + 0.04, z], SILVER).name =
        'Stepping stone';
    for (const [x, z, s] of [
      [-3.7, 0.6, 0.55],
      [-3.4, -3, 0.7],
      [2.9, -1.4, 0.6],
      [2.7, 2, 0.45],
    ])
      d.ball(g, x, GROUND + s * 0.5, z, [s, s * 0.7, s], p.green, futureShape(d, 'leafy'));
    // A gate at the front: two silver boughs that almost meet.
    for (const side of [-1, 1]) branch(d, g, [side * 1.25, GROUND, 3.6], side * -1.57, 2.1, 0.8);
    // Its low wicker leaves keep the light of the lane out.
    for (const side of [-1, 1])
      d.box(g, 0.58, 0.5, 0.06, side * 0.29, GROUND + 0.3, 3.57, p.timber).name = 'Wicker gate';
    for (let n = 0; n < 5; n++)
      firefly(d, g, -2.4 + n * 1.1, 1.1 + (n % 3) * 0.3, -1.4 + (n % 2) * 1.5, n * 1.7);
    if (level >= 2) {
      // A bridge over the water, and reeds.
      const bridge = d.group(g, -1.5, 0, -1.3);
      bridge.name = 'Firefly bridge';
      bridge.rotation.y = 0.5;
      for (let n = 0; n < 7; n++) {
        const t = n / 6 - 0.5;
        d.box(bridge, 0.7, 0.07, 0.6, t * 4.2, GROUND + 0.75 - t * t * 1.9, 0, p.timber);
      }
      for (const [x, z] of [
        [-3, -2],
        [-2.7, -2.4],
        [-0.3, -2.6],
        [-3.1, -0.6],
        [-0.1, -0.2],
      ])
        for (const dx of [0, 0.14])
          d.rod(g, [x + dx, GROUND, z], [x + dx * 2, GROUND + 0.9 + dx, z], 0.022, p.green);
      for (let n = 0; n < 4; n++)
        firefly(d, g, -2.8 + n * 1.5, 1.5, 1 - (n % 2) * 3.4, 3 + n * 2.1);
    }
    if (level >= 3) {
      willowkinTree(d, g, -3.2, GROUND, 2, 1);
      willowkinTree(d, g, 3.3, GROUND, 0.5, 1.15);
      willowkinTree(d, g, -0.9, GROUND, -4, 1);
      d.box(g, 1.4, 0.14, 0.36, 2.6, 0.42, -2.9, p.timber).name = 'Firefly bench';
      for (let n = 0; n < 5; n++)
        firefly(d, g, 2.8 - n * 1.4, 2.1, -3 + (n % 3) * 1.8, 8 + n * 1.3);
    }
  },
};
