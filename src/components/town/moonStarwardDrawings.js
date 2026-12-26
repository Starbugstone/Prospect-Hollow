import {
  PASSAGE_COPPER as COPPER,
  SIGNAL_NAVY as NIGHT,
  SPRING_AMBER as AMBER,
  SPRING_SILVER as SILVER,
} from '../../data/futureArchitecture';
import {
  GLASS,
  at,
  band,
  bench,
  cap,
  circle,
  drum,
  ellipse,
  hatch,
  lampPost,
  line,
  moduleBox,
  path,
  planter,
  rect,
} from './moonRisingDrawings';

// Front-view drawings of The Starward Passage's and The Returning Spring's buildings, seen
// from the middle of their district and following their 3D forms (buildings/moonPassage.js,
// moonSpring.js) level by level. The ground is y = 0 and up is negative. Copper, night blue,
// amber and silver are the eras' own colours beside the Moon palette's.
const star = (x, y, r = 2) => circle(x, y, r, 'light');
const roofBand = (x, w, y, fill = NIGHT) => rect(x - w / 2, y - 3, w, 4, fill);
const window = (x, y, w = 8, h = 9) => rect(x - w / 2, y - h / 2, w, h, 'light');
const bush = (x, y, rx, ry = rx * 0.7) => ellipse(x, y, rx, ry, 'green');
const tree = (x, y, r, fruit) => [
  line(`M${x} ${y}v${-r * 1.4}`, 'timber', 2.5),
  circle(x, y - r * 1.8, r, 'green'),
  ...(fruit ? [circle(x + r * 0.4, y - r * 2, Math.max(1.6, r * 0.22), fruit)] : []),
];

/** A gold sail on its mast, its boom to the right. */
const sail = (x, h, w) => [
  line(`M${x} 0v${-h}`, 'deep', 2.5),
  path(`M${x + 1} ${-h + 4}L${x + w} -15H${x + 1}Z`, { fill: 'light' }),
  line(`M${x} -14h${w}`, COPPER, 2),
];
/** The Wayfarer broadside on; `open` spreads its sails. */
const wayfarer = (y, open) => [
  path(`M-62 ${y}q62 -22 122 0q-60 26 -122 0Z`, { fill: COPPER }),
  path(`M-50 ${y + 5}q52 14 100 0q-50 16 -100 0Z`, { fill: NIGHT }),
  ellipse(28, y - 9, 14, 6, 'glass'),
  line(`M-28 ${y - 8}v-38M-2 ${y - 9}v-46`, 'deep', 2),
  path(
    open
      ? `M-27 ${y - 44}L-6 ${y - 14}H-27ZM-1 ${y - 53}L24 ${y - 16}H-1Z`
      : `M-27 ${y - 44}L-22 ${y - 14}H-27ZM-1 ${y - 53}L5 ${y - 16}H-1Z`,
    { fill: 'light' },
  ),
  line(`M-20 ${y - 7}v13M8 ${y - 8}v14M34 ${y - 6}v11`, 'light', 1.5),
];
/** A telescope on its stand. */
const telescope = (x, y) => [
  line(`M${x} ${y}v-9`, 'deep', 1.8),
  line(`M${x - 5} ${y - 7}l12 -8`, 'light', 3.5),
];
const deckRail = (x, w, y) => [
  rect(x - w / 2, y - 2, w, 2.5, 'timber'),
  line(`M${x - w / 2} ${y - 9}h${w}M${x - w / 2} ${y}v-9M${x + w / 2} ${y}v-9`, COPPER, 1.3),
];
const beanTower = (x, h) => [
  rect(x - 11, -5, 22, 5, COPPER),
  line(`M${x} 0v${-h}`, 'deep', 2),
  ...Array.from({ length: Math.round(h / 10) }, (_, n) => bush(x, -9 - n * 10, 9.5 - n * 0.7, 5)),
  line(`M${x - 9} ${-h}h18`, COPPER, 2),
];
const kite = (x0, x, y, fill) => [
  line(`M${x0} -10L${x} ${y}`, 'deep', 0.8),
  path(`M${x} ${y - 9}l11 5 -3 9 -16 -1 -3 -8Z`, { fill }),
  star(x - 1, y + 5, 1.8),
];
const winch = (x) => [rect(x - 7, -5, 14, 5, 'timber'), circle(x, -9, 5, COPPER)];

/** A silver branch that forks once, a small light or drop at each tip. */
const branch = (x, h, lean, tip = 'light', y = 0) => [
  line(
    `M${x} ${y}q${lean * 0.15} ${-h * 0.4} ${lean * 0.4} ${-h * 0.62}l${lean * 0.6} ${-h * 0.38}M${x + lean * 0.4} ${y - h * 0.62}l${-lean * 0.25} ${-h * 0.3}`,
    SILVER,
    2.2,
  ),
  circle(x + lean, y - h, 2.4, tip),
  circle(x + lean * 0.15, y - h * 0.92, 2.4, tip),
];
const bed = (x, w) => [
  rect(x - w / 2, -4, w, 4, 'timber'),
  ...[-0.3, 0, 0.3].map((t) => bush(x + t * w, -6, w * 0.15, 3.5)),
];
const valeHouse = (x, r, h) => [
  drum(x, r, h),
  band(x, r, -5, SILVER, 2),
  cap(x, r + 5, h, r * 0.75, AMBER),
  star(x, -h - r * 0.78),
  window(x - r * 0.58, -h * 0.62, 6, 8),
  window(x + r * 0.58, -h * 0.62, 6, 8),
  hatch(x, -11, 6),
];
const table = (x, w) => [
  rect(x - w / 2, -13, w, 2.5, 'timber'),
  line(`M${x - w / 2 + 4} -11v11M${x + w / 2 - 4} -11v11`, 'timber', 2),
  rect(x - w / 2, -7, w, 2, 'timber'),
  ...[-0.35, -0.12, 0.12, 0.35].map((t, n) =>
    ellipse(x + t * w, -14, 2.8, 1.2, n % 2 ? 'flower' : 'shell'),
  ),
];
/** The First Tree: silver bark under broad layered crowns. */
const groveTree = (s) => [
  line(
    `M0 -7V${-7 - 46 * s}M0 ${-7 - 18 * s}L${-20 * s} ${-7 - 34 * s}M0 ${-7 - 22 * s}L${20 * s} ${-7 - 38 * s}`,
    SILVER,
    3 + 3 * s,
  ),
  ...[
    [-20, 37, 17],
    [20, 41, 18],
    [0, 44, 18],
    [-8, 56, 17],
    [10, 60, 15],
  ].map(([x, y, r]) => ellipse(x * s, -7 - y * s, r * s, r * 0.66 * s, 'green')),
  ...(s > 0.7
    ? [
        [-24, 40, AMBER],
        [16, 46, 'light'],
        [-4, 62, AMBER],
        [24, 38, 'light'],
      ].map(([x, y, fill]) => circle(x * s, -7 - y * s, 2.2 * s, fill))
    : []),
];

const STARWARD = {
  chartHouse: (level) => [
    ...at(level, 2, moduleBox(-60, 34, 24), roofBand(-60, 36, -24)),
    drum(0, 40, 32),
    band(0, 40, -32, COPPER, 3),
    cap(0, 39, 33, 34, NIGHT),
    ...[
      [-24, -45],
      [-10, -57],
      [6, -46],
      [15, -60],
      [27, -44],
    ].map(([x, y], n) => star(x, y, n % 2 ? 2.4 : 1.7)),
    window(-22, -19),
    window(22, -19),
    hatch(0, -13, 7),
    ...at(level, 2, ellipse(0, -36, 48, 15, 'none', { stroke: COPPER, sw: 2.5 })),
    ...at(
      level,
      3,
      rect(47, -11, 30, 11, 'shell'),
      ellipse(62, -12, 20, 5, NIGHT),
      line('M50 -10L56 -14L62 -11L68 -14L75 -12', 'light', 1),
      ...[50, 56, 62, 68, 75].map((x, n) => star(x, n % 2 ? -14 : -11, 1.4)),
      telescope(92, 0),
      lampPost(-36, 30),
      lampPost(30, 30),
    ),
  ],
  condenserField: (level) => [
    ...at(
      level,
      3,
      line('M0 0v-88', 'deep', 3.5),
      ...[46, 64, 82].map((y, n) =>
        ellipse(0, -y, 20 - n * 4, 5 - n, 'none', { stroke: COPPER, sw: 3 }),
      ),
      star(0, -91, 3),
    ),
    ...at(
      level,
      2,
      ...[-84, -66, -47, -27, 27, 47, 66, 84].flatMap((x) => [
        rect(x - 3, -40, 6, 38, COPPER),
        rect(x - 3.5, -42, 7, 3, 'glass'),
      ]),
    ),
    ...[-54, -36, -18, 18, 36, 54].flatMap((x) => [
      rect(x - 3.5, -28, 7, 28, COPPER),
      rect(x - 4, -30, 8, 3, 'glass'),
    ]),
    line('M-62 -2h124', 'glass', 2.5),
    ...moduleBox(0, 32, 22),
    roofBand(0, 34, -22),
    hatch(0, -10, 6),
    ...at(
      level,
      2,
      drum(60, 14, 26),
      band(60, 14, -20, COPPER, 2),
      cap(60, 14, 27, 7, NIGHT),
      line('M46 -7H17', 'glass', 3),
    ),
    ...at(level, 3, bench(-60), lampPost(-34, 32)),
  ],
  provisionGardens: (level) => [
    ...at(
      level,
      2,
      path('M-48 -8a48 38 0 0 1 96 0Z', { fill: 'glass', ...GLASS }),
      ...[-26, 0, 26].flatMap((x) => tree(x, -20, 6, 'flower')),
    ),
    ...at(level, 3, beanTower(-86, 54), beanTower(86, 54)),
    rect(-56, -7, 112, 7, 'shell'),
    ...[-38, -15, 13, 36].flatMap((x, n) => tree(x, -7, 7, n > 1 ? 'flower' : null)),
    path('M-54 -7a54 26 0 0 1 108 0Z', { fill: 'glass', ...GLASS }),
    ...beanTower(-68, 42),
    ...beanTower(68, 32),
    ...moduleBox(0, 30, 24),
    roofBand(0, 32, -24),
    hatch(0, -11, 6),
    ...at(
      level,
      2,
      ...[
        [42, 0],
        [56, 0],
        [49, -10],
      ].flatMap(([x, y]) => [
        rect(x - 6.5, y - 9, 13, 9, COPPER),
        rect(x - 6.5, y - 6, 13, 1.6, 'light'),
      ]),
    ),
    ...at(
      level,
      3,
      rect(-62, -13, 32, 2.5, 'timber'),
      line('M-59 -11v11M-33 -11v11', 'timber', 2),
      ...[-57, -51, -45, -39].map((x) => rect(x, -18, 3.6, 5, 'flower')),
      lampPost(28, 34),
      lampPost(-24, 34),
    ),
  ],
  navigatorsRow: (level) => {
    const house = (x, w, h, scope) => [
      rect(x - w / 2, -h, w, h, 'shell'),
      line(`M${x - w / 2} -6h${w}`, COPPER, 2),
      rect(x - w / 2 - 2, -h - 2, w + 4, 4, NIGHT),
      ...Array.from({ length: Math.max(1, Math.floor((h - 18) / 15)) }, (_, n) => [
        window(x - w * 0.26, -24 - n * 15, 6, 8),
        window(x + w * 0.26, -24 - n * 15, 6, 8),
      ]).flat(),
      ...deckRail(x, w - 3, -h - 2),
      ...(scope ? telescope(x, -h - 4) : []),
    ];
    return [
      ...at(level, 2, house(-24, 34, 70, false), house(24, 34, 58, false)),
      ...house(-42, 33, 42, level >= 3),
      ...house(42, 33, 64, false),
      ...house(0, 35, 52, level >= 3),
      ...[-42, 0, 42].map((x) => hatch(x, -10, 6)),
      ...at(level, 2, planter(-70), planter(70), bench(90, 24)),
      ...at(
        level,
        3,
        line('M42 -68v-14', 'deep', 1.5),
        ellipse(42, -84, 13, 4, 'none', { stroke: COPPER, sw: 1.5 }),
        star(42, -84, 3),
        circle(54, -83, 2, NIGHT),
        lampPost(-21, 32),
        lampPost(21, 32),
      ),
    ];
  },
  sailLoft: (level) => [
    ...at(
      level,
      3,
      line('M-56 0v-84h112v84', COPPER, 3.5),
      path('M-48 -82h96L-10 -44Z', { fill: 'light' }),
    ),
    rect(-50, -34, 100, 34, 'shell'),
    line('M-50 -6h100', COPPER, 2.5),
    path('M-52 -34L-26 -57L0 -34ZM0 -34L26 -57L52 -34Z', { fill: NIGHT }),
    line('M-52 -34L-26 -57L0 -34L26 -57L52 -34', 'light', 1.5),
    window(-32, -20, 18, 13),
    window(32, -20, 18, 13),
    hatch(0, -14, 7),
    ...sail(-86, 62, 32),
    ...at(
      level,
      2,
      sail(60, 68, 34),
      ...[0, 1, 2].map((n) => rect(-48 + (n % 2) * 3, -5 - n * 5, 26, 4.5, 'light')),
      line('M-46 0v-17M-25 0v-17', 'timber', 2),
    ),
    ...at(level, 3, bench(96, 24), lampPost(24, 32)),
  ],
  departureBerth: (level) => [
    ellipse(0, -1, 98, 11, NIGHT),
    ...at(
      level,
      2,
      line('M-92 0v-62M-82 0v-62M-92 -18L-82 -28M-92 -34L-82 -44M-92 -50L-82 -60', 'deep', 2),
      rect(-97, -65, 20, 3, 'timber'),
      line('M-78 -62L-44 -58', 'timber', 3),
    ),
    ...(level === 2 ? wayfarer(-47, false) : []),
    rect(-74, -8, 148, 6, 'deep'),
    ...[-60, -30, 0, 30, 60].flatMap((x) => [
      path(`M${x - 6} -42q-3 32 6 36q9 -4 6 -36`, { stroke: COPPER, sw: 3.5 }),
      star(x - 6, -43, 2.2),
      star(x + 6, -43, 2.2),
    ]),
    ...at(
      level,
      3,
      line('M0 -8v-66', COPPER, 3.5),
      circle(0, -82, 12, 'none', { stroke: COPPER, sw: 2.5 }),
      ellipse(0, -82, 5, 12, 'none', { stroke: COPPER, sw: 1.8 }),
      circle(0, -82, 5, 'light'),
      ...[-48, -18, 18, 48].flatMap((x, n) => [
        rect(x - 2.5, -13, 5, 5, n % 2 ? 'timber' : 'shell'),
        circle(x + 4, -12, 2, 'flower'),
      ]),
      ...[-94, 94].flatMap((x) => [
        line(`M${x} 0v-50`, 'deep', 1.8),
        path(`M${x} -50l16 5 -16 5Z`, { fill: 'light' }),
      ]),
    ),
    bench(-54, 32),
    bench(54, 32),
    ...lampPost(-26, 26),
    ...lampPost(26, 26),
  ],
  kiteObservatory: (level) => [
    ...kite(-54, -66, -98, 'light'),
    ...at(level, 2, kite(54, 66, -112, 'flower'), drum(56, 15, 10), cap(56, 15, 10, 13)),
    ...at(level, 3, kite(-46, -16, -122, 'glass'), winch(-46)),
    ...moduleBox(0, 46, 28),
    roofBand(0, 48, -28),
    ...deckRail(0, 40, -31),
    ...at(level, 3, telescope(0, -33)),
    hatch(0, -13, 7),
    ...winch(-54),
    ...at(level, 2, winch(54), bench(-78, 26)),
    ...at(
      level,
      3,
      line('M78 0v-46M68 -47h20', 'deep', 2),
      rect(66, -51, 7, 7, COPPER),
      lampPost(32, 30),
      lampPost(-32, 30),
    ),
  ],
  receivingDock: (level) => {
    const rooms = [-46, -24, 0, 24, 46];
    return [
      ...at(level, 3, branch(-82, 54, 16), branch(82, 54, -16)),
      ...rooms.map((x) => line(`M${x} 0v-22`, 'deep', 2)),
      ellipse(0, -25, 56, 7, 'none', { stroke: SILVER, sw: 5 }),
      ...rooms.flatMap((x) => [
        ...(level >= 2 ? [bush(x, -31, 6, 5)] : []),
        level >= 2
          ? path(`M${x - 11} -27a11 15 0 0 1 22 0Z`, { fill: 'glass', ...GLASS })
          : path(`M${x - 11} -27a11 15 0 0 1 22 0Z`, { fill: 'deep' }),
      ]),
      ...at(level, 3, circle(0, -10, 6, AMBER), rect(-10, -4, 20, 4, 'shell')),
      ...moduleBox(0, 32, 22),
      roofBand(0, 34, -22, AMBER),
      hatch(0, -10, 6),
      ...at(
        level,
        2,
        ...[0, 1, 2, 3].map((n) => rect(-70 + n * 3, -4 - n * 5, 16, 3, 'timber')),
        lampPost(34, 30),
      ),
      ...at(level, 3, bench(-46, 28)),
    ];
  },
  mistTerraces: (level) => [
    ...at(level, 2, branch(-50, 88, -14, 'glass'), branch(50, 88, 14, 'glass')),
    ...[2, 1, 0].flatMap((n) => {
      const w = 126 - n * 18,
        top = 13 + n * 20;
      return [
        rect(-w / 2, -top, w, top, 'shell'),
        rect(-w / 2 + 9, -top - 1.5, w - 18, 4, 'glass'),
        bush(-w / 2 + 4, -top - 2, 7, 4),
        bush(w / 2 - 4, -top - 2, 7, 4),
        rect(n === 1 ? -24 : 12, -top + 2, 20, n ? 18 : 11, 'glass', { fo: 0.75 }),
      ];
    }),
    ...at(
      level,
      2,
      ...[-28, -9, 10, 29].map((x, n) =>
        ellipse(x, -66 - (n % 3) * 9, 9 + (n % 3) * 3, 4.5, 'glass', { fo: 0.5 }),
      ),
    ),
    ...at(
      level,
      3,
      line('M-70 0L-57 -70H57L70 0', SILVER, 2.5),
      line(
        [-48, -36, -24, -12, 0, 12, 24, 36, 48]
          .map((x, n) => `M${x} -69v${n % 2 ? 30 : 24}`)
          .join(''),
        'glass',
        1.3,
      ),
      ellipse(64, -4, 18, 4.5, 'glass', { stroke: SILVER, sw: 2 }),
      lampPost(-34, 30),
    ),
    ...moduleBox(0, 26, 20),
    roofBand(0, 28, -20, AMBER),
    hatch(0, -9, 6),
  ],
  seedKitchen: (level) => [
    ...at(level, 3, tree(-34, -36, 13, 'flower'), tree(4, -40, 14, 'flower')),
    ...at(
      level,
      2,
      drum(62, 18, 12),
      cap(62, 18, 12, 16, 'flower'),
      window(62, -14, 9, 6),
      bed(-62, 30),
    ),
    rect(16, -66, 10, 24, 'shell'),
    rect(15, -68, 12, 3, 'flower'),
    rect(-36, -30, 72, 30, 'shell'),
    line('M-36 -5h72', SILVER, 2),
    path('M-41 -30L-31 -54H31L41 -30Z', { fill: AMBER }),
    window(-23, -18, 13, 12),
    window(23, -18, 13, 12),
    hatch(0, -13, 7),
    ...table(-56, 56),
    ...at(level, 2, table(56, 56)),
    ...at(
      level,
      3,
      branch(-90, 50, 12),
      branch(90, 50, -12),
      line('M-80 -44q30 9 58 0M80 -44q-30 9 -58 0', 'deep', 0.8),
      ...[-70, -58, -46, -34, 34, 46, 58, 70].map((x) => star(x, -40, 1.8)),
      planter(27),
    ),
  ],
  gardenHomes: (level) => [
    ...at(level, 3, tree(-88, 0, 15, 'flower'), tree(88, 0, 15)),
    ...at(level, 2, valeHouse(-31, 22, 44), valeHouse(31, 22, 52)),
    ...valeHouse(-56, 20, 25),
    ...valeHouse(56, 20, 25),
    ...valeHouse(0, 26, 31),
    ...at(level, 3, branch(-29, 46, -13), branch(29, 46, 13)),
    ...bed(-56, 34),
    ...bed(56, 34),
    ...at(level, 2, bed(-26, 24), bed(28, 24), lampPost(14, 28)),
    ...at(
      level,
      3,
      ...[-68, -56, -44, 44, 56, 68].map((x) => circle(x, -10, 2, 'flower')),
      bench(-92, 22),
    ),
  ],
  seedArchive: (level) => {
    const drawers = (r, y, rows, count) =>
      Array.from({ length: rows * count }, (_, n) => {
        const x = ((n % count) - (count - 1) / 2) * ((r * 1.8) / count),
          dy = y - Math.floor(n / count) * 8.5;
        return y > -20 && Math.abs(x) < 10
          ? []
          : [rect(x - 3.2, dy - 3, 6.4, 6, 'timber'), circle(x, dy, 0.9, 'light')];
      }).flat();
    return [
      ...at(level, 3, branch(-62, 60, 14), branch(62, 60, -14)),
      ...at(
        level,
        3,
        circle(0, -84, 6, 'green'),
        cap(0, 12, 76, 20),
        rect(-12, -78, 24, 4, SILVER),
      ),
      ...(level >= 2
        ? [drum(0, 35, 54), band(0, 35, -54, SILVER, 3), cap(0, 33, 55, 20, AMBER)]
        : [cap(0, 45, 31, 20, AMBER)]),
      drum(0, 48, 29),
      band(0, 48, -30, SILVER, 3),
      ...drawers(48, -8, 3, 9),
      ...at(level, 2, drawers(35, -38, 2, 7), bed(-70, 28), bed(70, 28)),
      hatch(0, -13, 7),
      ...at(
        level,
        3,
        rect(38, -9, 22, 9, 'timber'),
        rect(42, -11, 14, 2, 'shell'),
        lampPost(-34, 30),
      ),
    ];
  },
  graftingHall: (level) => [
    ...at(
      level,
      2,
      path('M-50 -8a50 48 0 0 1 100 0Z', { fill: 'glass', ...GLASS }),
      ...[-26, 0, 26].flatMap((x) => tree(x, -36, 6, 'flower')),
    ),
    ...at(level, 3, branch(-80, 58, 12), branch(80, 58, -12)),
    rect(-66, -9, 132, 9, 'shell'),
    ...tree(-34, -9, 11),
    ...tree(0, -9, 12, 'flower'),
    ...tree(34, -9, 11),
    path('M-64 -9a64 46 0 0 1 128 0Z', { fill: 'glass', ...GLASS }),
    path('M-44 -9q-6 -26 2 -33M-16 -9q-4 -36 2 -45M16 -9q4 -36 -2 -45M44 -9q6 -26 -2 -33', {
      stroke: 'timber',
      sw: 2.5,
    }),
    rect(-13, -22, 26, 22, 'shell'),
    hatch(0, -12, 7),
    ...at(
      level,
      2,
      ...[-52, 52].flatMap((x) => [
        rect(x - 20, -13, 40, 2.5, 'timber'),
        line(`M${x - 17} -11v11M${x + 17} -11v11`, 'timber', 2),
        ...[-13, -4, 5, 14].flatMap((dx) => [
          rect(x + dx - 2.4, -17, 4.8, 4, 'flower'),
          bush(x + dx, -20, 3, 3.4),
        ]),
      ]),
    ),
    ...at(
      level,
      3,
      rect(-104, -5, 24, 5, SILVER),
      line('M-92 -5v-26', 'timber', 3),
      rect(-94.5, -20, 5, 3, 'flower'),
      circle(-98, -35, 9, 'green'),
      circle(-86, -37, 8.5, AMBER),
      lampPost(26, 32),
    ),
  ],
  firstGrove: (level) => [
    ellipse(0, -3, 88, 13, SILVER),
    ellipse(0, -6, 83, 11, 'green'),
    ...at(level, 2, ellipse(0, -6, 52, 7, 'none', { stroke: 'glass', sw: 3.5 })),
    ...at(level, 2, tree(-66, -7, 12), tree(66, -7, 12)),
    ...groveTree([0.42, 0.95, 1.45][level - 1] ?? 0.42),
    ...[-26, -16, -6, 6, 16, 26].map((x) => ellipse(x, -3, 3, 1.8, 'shell')),
    ...at(
      level,
      3,
      ...[-44, -32, 34, 46].map((x, n) => circle(x, -5 - (n % 2) * 3, 2.6, AMBER)),
      lampPost(-92, 30),
      lampPost(92, 30),
    ),
    bench(-52, 30),
    bench(52, 30),
  ],
  fireflyWalk: (level) => [
    ...at(level, 3, tree(-62, -4, 20), tree(66, -4, 22), tree(-16, -12, 18)),
    ellipse(-30, -7, 40, 7, 'glass', { stroke: SILVER, sw: 2.5 }),
    ...at(
      level,
      2,
      path('M-72 -7q42 -30 84 0', { stroke: 'timber', sw: 4.5 }),
      line('M-60 -8v-18M-55 -8v-15M4 -7v-17M9 -7v-14', 'green', 1.6),
    ),
    bush(-76, -6, 11),
    bush(60, -6, 12),
    bush(46, -5, 8),
    ...[
      [0, 1],
      [9, -3],
      [19, -7],
      [26, -11],
      [22, -15],
    ].map(([x, y]) => ellipse(x, y, 6, 1.8, 'roof')),
    ...branch(-24, 44, 20),
    ...branch(24, 44, -20),
    ...[
      [-48, -26],
      [-28, -34],
      [-4, -24],
      [18, -30],
      [38, -22],
    ].map(([x, y]) => star(x, y, 1.8)),
    ...at(
      level,
      2,
      ...[
        [-66, -36],
        [-14, -44],
        [32, -42],
        [54, -30],
      ].map(([x, y]) => star(x, y, 1.8)),
    ),
    ...at(
      level,
      3,
      ...[
        [-84, -48],
        [-44, -58],
        [8, -56],
        [44, -58],
        [84, -46],
      ].map(([x, y]) => star(x, y, 2)),
      bench(82, 26),
    ),
  ],
};

/** The shapes of a harbour or Vale building at a level, or null for any other kind. */
export const starwardDrawing = (kind, level) =>
  Object.hasOwn(STARWARD, kind) ? STARWARD[kind](level) : null;
export const STARWARD_DRAWINGS = Object.freeze(Object.keys(STARWARD));
