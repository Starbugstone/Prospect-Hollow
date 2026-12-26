import {
  PASSAGE_COPPER as COPPER,
  SIGNAL_NAVY as NIGHT,
  SPRING_AMBER as AMBER,
  SPRING_SILVER as SILVER,
} from '../../data/futureArchitecture';
import { at, circle, ellipse, line, path, rect } from './moonRisingDrawings';

// Illustrations of Mariners' Reach's and the Garden of Departures' designs, level by level
// like their models (game/town/moon/MoonStarwardLandmarks.js). Plain shapes in
// TownLandmarkPreview.vue's frame: the ground is y = 110 about x = 80, and down is positive.
const GROUND = 110;
const lamps = (h = 14) =>
  [26, 44, 116, 134].flatMap((x) => [
    line(`M${x} ${GROUND}v${-h}`, 'deep', 1.2),
    circle(x, GROUND - h - 2, 2.4, 'light'),
  ]);
const seat = (x, w = 16) => rect(x - w / 2, GROUND - 3, w, 3, 'shell', { stroke: 'deep', sw: 0.8 });
const gem = (x, y, w, h, fill) => path(`M${x} ${y - h}l${w} ${h} ${-w} ${h} ${-w} ${-h}Z`, { fill });
const sail = (x, h, w) => [
  line(`M${x} ${GROUND}v${-h}`, COPPER, 1.8),
  path(`M${x + 1} ${GROUND - h + 3}L${x + w} ${GROUND - 11}H${x + 1}Z`, { fill: 'light' }),
  line(`M${x} ${GROUND - 10}h${w}`, COPPER, 1.5),
];
const frond = (side, h, reach, fill) => {
  const [x, y] = [80, GROUND - 10];
  const at = (t) => [
    x + side * reach * (0.1 * t + 0.9 * t * t),
    y - h * (1 - (1 - t) ** 2) + (t > 0.85 ? h * 0.08 : 0),
  ];
  return [
    line(
      `M${x} ${y}Q${(x + side * reach * 0.12).toFixed(1)} ${(y - h).toFixed(1)} ${(x + side * reach).toFixed(1)} ${(y - h * 0.86).toFixed(1)}`,
      SILVER,
      1.8,
    ),
    ...[0.35, 0.5, 0.65, 0.8, 0.93].map((t, n) => {
      const [px, py] = at(t);
      return ellipse(px, py, 7.5 - n, 2.4, fill, { stroke: SILVER, sw: 0.5 });
    }),
  ];
};
const arch = (half, top, stroke, sw) =>
  line(`M${80 - half} ${GROUND}C${80 - half} ${top} ${80 + half} ${top} ${80 + half} ${GROUND}`, stroke, sw);

const DRAWINGS = {
  'meridian-arch': (level) => [
    ...at(level, 4, arch(18, 34, NIGHT, 3)),
    arch(42, 18, COPPER, 6),
    rect(31, GROUND - 7, 14, 7, 'shell'),
    rect(115, GROUND - 7, 14, 7, 'shell'),
    line(`M72 ${GROUND + 8}L80 ${GROUND - 4}`, 'light', 2),
    ...at(
      level,
      2,
      ...[
        [42, 76],
        [51, 57],
        [64, 45],
        [80, 41],
        [96, 45],
        [109, 57],
        [118, 76],
      ].map(([x, y], n) => circle(x, y, n % 2 ? 3 : 2, 'light')),
    ),
    ...at(level, 3, line('M80 43v34', NIGHT, 1), path('M75 77h10l-5 11Z', { fill: 'light' })),
    ...at(level, 3, seat(54), seat(106)),
    ...at(
      level,
      5,
      line('M80 40v-14', COPPER, 2.5),
      circle(80, 18, 9, 'none', { stroke: COPPER, sw: 1.8 }),
      ellipse(80, 18, 9, 3.4, 'none', { stroke: COPPER, sw: 1.5 }),
      circle(80, 18, 3.4, 'light'),
      ...lamps(),
    ),
  ],
  'sail-garden': (level) => [
    ...at(level, 4, sail(74, 92, 40)),
    ...at(level, 2, sail(42, 62, 26), sail(112, 44, 20)),
    ellipse(80, GROUND, 24, 4, NIGHT),
    ...sail(56, 48, 24),
    ...sail(88, 58, 28),
    ...at(
      level,
      3,
      ...[34, 48, 70, 104, 122].map((x) => ellipse(x, GROUND - 2, 5, 3, 'green')),
      seat(82),
    ),
    ...at(
      level,
      5,
      ...[30, 130].flatMap((x) => [
        line(`M${x} ${GROUND}v-26`, COPPER, 1.2),
        path(`M${x} ${GROUND - 26}l9 3-9 3Z`, { fill: NIGHT }),
      ]),
      ...lamps(10),
    ),
  ],
  'star-compass': (level) => [
    ...at(
      level,
      4,
      arch(40, 34, COPPER, 2.6),
      path('M56 108C52 44 112 40 106 106', { stroke: 'light', sw: 2.6 }),
    ),
    ellipse(80, GROUND - 3, 50, 12, NIGHT),
    ...at(level, 2, ellipse(80, GROUND - 4, 51, 12.4, 'none', { stroke: COPPER, sw: 2.6 })),
    path(
      `M80 ${GROUND - 13}l4 8 34 2-34 2-4 9-4-9-34-2 34-2Z`,
      { fill: 'light' },
    ),
    path(`M58 ${GROUND - 10}l18 5-14 9 18-5 22 6-18-8 16-7-20 5Z`, { fill: COPPER }),
    rect(74, GROUND - 15, 12, 10, 'shell'),
    path(`M80 ${GROUND - 21}L112 ${GROUND - 24} 80 ${GROUND - 16}Z`, { fill: 'light' }),
    path(`M80 ${GROUND - 21}L48 ${GROUND - 13} 80 ${GROUND - 16}Z`, { fill: 'shell' }),
    circle(80, GROUND - 18.5, 3, COPPER),
    ...at(
      level,
      2,
      ...[34, 52, 108, 126].map((x, n) => gem(x, n % 3 ? 112 : 107, 2.4, 4.5, 'glass')),
    ),
    ...at(
      level,
      3,
      path(`M58 ${GROUND - 30}a24 6 0 0 1 44 0`, { stroke: 'glass', sw: 1.4 }),
      circle(102, GROUND - 30, 1.8, 'glass'),
    ),
    ...at(
      level,
      5,
      line('M80 53v-20', COPPER, 2),
      path('M80 14l3 10 10 3-10 3-3 10-3-10-10-3 10-3Z', { fill: 'light' }),
      circle(80, 27, 2.6, 'glass'),
      ...lamps(9),
    ),
  ],
  'seed-pavilion': (level) => {
    const open = [4, 13, 22, 31, 39][level - 1];
    return [
      ...at(
        level,
        4,
        ...[-1, 1].flatMap((side) => [
          line(`M${80 + side * 44} ${GROUND}q${side * 5} -18 ${-side * 2} -30`, SILVER, 2),
          ellipse(80 + side * 42, GROUND - 38, 5.5, 10, AMBER),
        ]),
      ),
      line('M58 110Q68 94 70 80M102 110Q92 94 90 80M80 110V80', SILVER, 3),
      ...[-1, 1].flatMap((side) => [
        path(
          `M${80 + side * 6} 81Q${80 + side * (16 + open)} ${66 + open * 0.15} ${80 + side * open} ${32 + open * 0.42}Q${80 + side * open * 0.35} 52 80 81Z`,
          { fill: AMBER },
        ),
        path(
          `M80 81Q${80 + side * (8 + open * 0.55)} 60 ${80 + side * open * 0.52} ${27 + open * 0.2}Q${80 + side * open * 0.1} 50 80 81Z`,
          { fill: 'light' },
        ),
      ]),
      gem(80, 60, 5.5, 11, level >= 3 ? 'light' : AMBER),
      rect(68, 79, 24, 4, SILVER),
      ...at(level, 2, ...[36, 52, 108, 124].map((x) => ellipse(x, GROUND - 2, 7, 4, 'green'))),
      ...at(level, 3, seat(62), seat(98)),
      ...at(
        level,
        5,
        ...[
          [58, 24],
          [70, 14],
          [84, 18],
          [97, 11],
          [106, 25],
        ].map(([x, y]) => gem(x, y, 1.6, 3, 'light')),
        ...lamps(11),
      ),
    ];
  },
  'glass-fern': (level) => [
    ...[
      [1, 60, 40, 'glass'],
      [-1, 54, 42, 'green'],
      [1, 40, 48, 'green'],
      [-1, 36, 50, 'glass'],
      [1, 72, 22, 'glass'],
      [-1, 76, 20, 'green'],
    ]
      .slice(0, level + 1)
      .flatMap(([side, h, reach, fill]) => frond(side, h + level * 3, reach, fill)),
    path('M62 98h36l-4 12H66Z', { fill: SILVER }),
    ellipse(80, 98, 18, 3, 'green'),
    ...at(
      level,
      3,
      ...[68, 76, 84, 92].map((x) => circle(x, 97, 1.6, 'light')),
      ...[
        [40, 62],
        [56, 40],
        [106, 44],
        [122, 66],
      ].map(([x, y]) => circle(x, y, 1.4, 'light')),
      seat(80, 20),
    ),
    ...at(
      level,
      4,
      ...[34, 126].flatMap((x) => [
        line(`M${x} ${GROUND}l-6 -11M${x} ${GROUND}v-14M${x} ${GROUND}l6 -11`, 'green', 2.4),
      ]),
    ),
    ...at(
      level,
      5,
      ellipse(80, 48, 27, 6, 'none', { stroke: SILVER, sw: 2 }),
      ...[54, 68, 92, 106].map((x) => gem(x, 56, 2, 4, AMBER)),
      ...lamps(10),
    ),
  ],
  'rain-arch': (level) => {
    const top = 62 - level * 6;
    return [
      ...at(
        level,
        4,
        line('M30 110Q28 76 58 70M130 110Q132 76 102 70', SILVER, 2.5),
        gem(58, 67, 2.4, 4.5, AMBER),
        gem(102, 67, 2.4, 4.5, AMBER),
      ),
      ellipse(80, GROUND - 1, 36, 7, 'shell'),
      ellipse(80, GROUND - 1.5, 32, 5.6, 'glass'),
      line(
        Array.from({ length: level >= 2 ? 9 : 5 }, (_, n, count = level >= 2 ? 9 : 5) => {
          const x = 58 + (n * 44) / (count - 1);
          return `M${x} ${top + 3 + Math.abs(x - 80) * 0.22}V${GROUND - 4}`;
        }).join(''),
        'glass',
        1.5,
      ),
      line(
        `M42 110Q36 ${top + 6} 77 ${top}M118 110Q124 ${top + 6} 83 ${top}`,
        SILVER,
        4,
      ),
      ...[
        [42, 0.55],
        [51, 0.2],
        [66, 0.02],
        [94, 0.02],
        [109, 0.2],
        [118, 0.55],
      ].map(([x, t]) => ellipse(x, top + (GROUND - top) * t, 6, 3.6, 'green')),
      ...at(
        level,
        3,
        ellipse(80, GROUND - 2, 15, 2.6, 'none', { stroke: 'shell', sw: 1.2 }),
        seat(38),
        seat(122),
      ),
      ...at(level, 4, ...[26, 134].map((x) => ellipse(x, GROUND - 2, 7, 4, 'green'))),
      ...at(level, 5, gem(80, top - 9, 3.4, 6.5, 'light'), ...lamps(11)),
    ];
  },
};
/** A design's shapes at a level (1 to 5), or null for any other site's design. */
export const starwardLandmarkDrawing = (form, level) =>
  Object.hasOwn(DRAWINGS, form) ? DRAWINGS[form](level) : null;
