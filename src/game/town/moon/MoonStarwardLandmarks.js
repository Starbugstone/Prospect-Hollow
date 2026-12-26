import {
  PASSAGE_COPPER as COPPER,
  SIGNAL_NAVY as NIGHT,
  SPRING_AMBER as AMBER,
  SPRING_SILVER as SILVER,
} from '../../../data/futureArchitecture';
import { futureShape } from '../buildings/futureShapes';
import {
  DECK,
  bench,
  crystal,
  hoop,
  lampRing,
  octagon,
  peak,
  rod,
} from './MoonHollowbornLandmarks';

// The moonstone sites of the last two Moon eras. Mariners' Reach, at the harbour's far edge,
// remembers how people steer: an arch on the meridian, sails that have finished their work, a
// compass to stand on. The Garden of Departures, behind the First Grove, remembers what they
// carry: a seed, a fern, the rain. Each keeps one silhouette from the usual map camera while
// its five levels develop it, within the moonstone sites' budget (6000 triangles, eight
// materials).
const SHELL = '#ece9e1',
  GOLD = '#e8b84a',
  GLASS = '#a9dbe0',
  LEAF = '#8fb58a';
export const STARWARD_LANDMARK_FORMS = [
  'meridian-arch',
  'sail-garden',
  'star-compass',
  'seed-pavilion',
  'glass-fern',
  'rain-arch',
];
const REACH_FORMS = STARWARD_LANDMARK_FORMS.slice(0, 3);
const TAU = Math.PI * 2;

/** A curve of joined rods through `points`. */
function bough(d, g, points, radius, colour, name = '') {
  for (let n = 1; n < points.length; n++)
    rod(d, g, points[n - 1], points[n], radius, colour).name = name;
}
/** Points of an upright arch across x: `half` wide and `rise` high from `y`, `steps` long. */
const archPoints = (half, rise, y, z, steps = 14) =>
  Array.from({ length: steps + 1 }, (_, n) => {
    const a = (n / steps) * Math.PI;
    return [-Math.cos(a) * half, y + Math.sin(a) * rise, z];
  });

// A great copper arch on the line the harbour steers by.
function meridianArch(d, g, tier, move) {
  const half = 3.5,
    rise = 5.2;
  bough(d, g, archPoints(half, rise, DECK, 0), 0.26, COPPER, 'Meridian arch');
  for (const side of [-1, 1]) {
    octagon(d, g, 0.75, 0.6, DECK + 0.3, SHELL).position.x = side * half;
    octagon(d, g, 0.8, 0.1, DECK + 0.55, NIGHT).position.x = side * half;
  }
  // The meridian itself, a gold line through the arch and across the deck.
  d.box(g, 0.12, 0.05, 8.2, 0, DECK + 0.04, 0, GOLD).name = 'Meridian line';
  if (tier >= 2)
    // Every named star, set into the arch.
    for (const [n, [x, y]] of archPoints(half, rise, DECK, 0, 12).slice(1, -1).entries()) {
      const size = n % 3 === 1 ? 0.24 : 0.16;
      crystal(d, g, x, y, 0.24, size, size, GOLD).name = 'Named star';
    }
  if (tier >= 3) {
    // A plumb line from the crown, swinging slowly over the meridian.
    const plumb = d.group(g, 0, DECK + rise - 0.2, 0);
    rod(d, plumb, [0, 0, 0], [0, -3.4, 0], 0.03, NIGHT);
    const bob = peak(d, plumb, 0.3, 0.6, -3.4, GOLD);
    bob.rotation.x = Math.PI;
    bob.name = 'Plumb bob';
    move(plumb, 'swing', 'x', 0.9, 0.2);
    bench(d, g, -2.4, 2.6, 0.5);
    bench(d, g, 2.4, 2.6, -0.5);
  }
  if (tier >= 4) {
    // A second arch crosses the first: the harbour's own horizon.
    const cross = d.group(g);
    cross.rotation.y = Math.PI / 2;
    bough(d, cross, archPoints(3.1, 4.3, DECK, 0), 0.14, NIGHT, 'Horizon arch');
    for (let n = 0; n < 8; n++) {
      const a = (n * TAU) / 8 + TAU / 16;
      octagon(d, g, 0.24, 0.08, DECK + 0.05, COPPER).position.set(
        Math.sin(a) * 3.1,
        DECK + 0.05,
        Math.cos(a) * 3.1,
      );
    }
  }
  if (tier >= 5) {
    // An armillary turns on the crown.
    const orb = d.group(g, 0, DECK + rise + 1.3, 0);
    orb.name = 'Meridian armillary';
    rod(d, g, [0, DECK + rise, 0], [0, DECK + rise + 1.3, 0], 0.09, COPPER);
    crystal(d, orb, 0, 0, 0, 0.34, 0.34, GOLD);
    for (const [n, tilt] of [0, 1, 2].entries())
      d.mesh(orb, hoop(d), [0.95 - n * 0.12, 0.95 - n * 0.12, 0.4], [0, 0, 0], COPPER).rotation.set(
        tilt,
        tilt * 0.7,
        0,
      );
    move(orb, 'turn', 'y', 0.25);
    lampRing(d, g, 4.2, 1, GOLD);
  }
}

// Retired sails on slender masts, one more pair each time the garden grows.
function sailGarden(d, g, tier, move) {
  const mast = (x, z, height, width, turn, phase) => {
    octagon(d, g, 0.42, 0.24, DECK + 0.12, SHELL).position.set(x, DECK + 0.12, z);
    rod(d, g, [x, DECK, z], [x, DECK + height, z], 0.07, COPPER).name = 'Sail mast';
    const cloth = d.group(g, x, 0, z);
    cloth.rotation.y = turn;
    cloth.name = 'Retired sail';
    rod(d, cloth, [0, DECK + 0.8, 0], [width, DECK + 0.8, 0], 0.05, COPPER);
    d.mesh(
      cloth,
      futureShape(d, 'pennant'),
      [width * 0.96, height - 1, width],
      [0.04, DECK + 0.9, 0],
      GOLD,
    );
    if (tier >= 3) move(cloth, 'swing', 'y', 0.35, 0.16, phase);
  };
  mast(-1.9, 0.7, 3.6, 1.9, 0.25, 0);
  mast(1.2, -0.5, 4.3, 2.2, -0.2, 1.1);
  octagon(d, g, 1.5, 0.05, DECK + 0.05, NIGHT);
  if (tier >= 2) {
    mast(-3, -1.8, 4.6, 2.1, 0.1, 2.2);
    mast(2.5, 1.9, 3.1, 1.5, 0.5, 3);
  }
  if (tier >= 3) {
    bench(d, g, -1.9, 3, 0.35);
    // Small flowers grow where the ropes were tied.
    for (let n = 0; n < 7; n++) {
      const a = 0.9 + n * 0.78;
      d.ball(
        g,
        Math.sin(a) * 3.9,
        DECK + 0.18,
        Math.cos(a) * 3.9,
        [0.3, 0.22, 0.3],
        LEAF,
        futureShape(d, 'leafy'),
      ).name = 'Sail garden planting';
    }
  }
  if (tier >= 4) {
    // The great sail, from the first ship ever finished here.
    octagon(d, g, 0.8, 0.4, DECK + 0.2, SHELL).position.set(-0.4, DECK + 0.2, -2.4);
    mast(-0.4, -2.4, 6.9, 3.2, 0.05, 4);
    for (const x of [-0.75, -0.05])
      rod(d, g, [x * 3.6, DECK, -2.9], [-0.4, DECK + 6.4, -2.4], 0.02, NIGHT);
  }
  if (tier >= 5) {
    // Night-blue pennants round the deck and a lamp between each pair.
    for (let n = 0; n < 8; n++) {
      const a = (n + 1) * (TAU / 8);
      if (Math.cos(a) > 0.8) continue;
      const [x, z] = [Math.sin(a) * 4.35, Math.cos(a) * 4.35];
      rod(d, g, [x, DECK, z], [x, DECK + 1.9, z], 0.04, COPPER);
      d.mesh(g, futureShape(d, 'pennant'), [0.55, 0.36, 1], [x, DECK + 1.5, z], NIGHT).name =
        'Harbour pennant';
    }
    lampRing(d, g, 4.3, 0.8, GOLD);
  }
}

// A compass wide enough to stand on.
function starCompass(d, g, tier, move) {
  octagon(d, g, 4.1, 0.16, DECK + 0.08, NIGHT).name = 'Compass face';
  const face = DECK + 0.18;
  // The rose: long points on the four winds, short ones between.
  for (let n = 0; n < 8; n++) {
    const long = n % 2 === 0;
    const ray = d.group(g, 0, face, 0);
    ray.rotation.y = (n * TAU) / 8;
    const point = peak(d, ray, long ? 0.42 : 0.26, long ? 3.5 : 2.3, 0, long ? GOLD : COPPER);
    point.rotation.x = Math.PI / 2;
    point.scale.z = 0.05;
    point.name = 'Compass rose';
  }
  octagon(d, g, 0.6, 0.5, face + 0.25, SHELL);
  const needle = d.group(g, 0, face + 0.75, 0);
  needle.name = 'Compass needle';
  needle.rotation.y = 0.7;
  for (const side of [-1, 1]) {
    const half = peak(d, needle, 0.26, 2.5, 0, side > 0 ? GOLD : SHELL);
    half.rotation.z = (-side * Math.PI) / 2;
    half.scale.z = 0.12;
  }
  crystal(d, needle, 0, 0.1, 0, 0.26, 0.26, COPPER);
  if (tier >= 2) {
    // A raised copper rim with a mark at each wind.
    const rim = d.mesh(g, hoop(d), [4.15, 4.15, 1.2], [0, face + 0.02, 0], COPPER);
    rim.rotation.x = Math.PI / 2;
    rim.name = 'Compass rim';
    for (let n = 0; n < 8; n++) {
      const a = ((n + 0.5) * TAU) / 8;
      crystal(d, g, Math.sin(a) * 4.1, face + 0.35, Math.cos(a) * 4.1, 0.2, 0.36, GLASS);
    }
  }
  if (tier >= 3) {
    // Its needle has never pointed at home: from here on it follows the sky, over a gold hour ring.
    move(needle, 'turn', 'y', 0.07);
    const hours = d.mesh(g, hoop(d), [2.75, 2.75, 0.9], [0, face + 0.04, 0], GOLD);
    hours.rotation.x = Math.PI / 2;
    hours.name = 'Hour ring';
  }
  if (tier >= 4)
    // Two great gimbals stand over the face.
    for (const [size, turn, colour] of [
      [3.3, 0.5, COPPER],
      [2.85, 2.1, GOLD],
    ]) {
      const gimbal = d.group(g, 0, face, 0);
      gimbal.rotation.y = turn;
      bough(d, gimbal, archPoints(size, size * 1.05, 0, 0, 12), 0.11, colour, 'Compass gimbal');
    }
  if (tier >= 5) {
    // The pole star hangs where the gimbals cross, over a tall gnomon.
    rod(d, g, [0, face + 3.35, 0], [0, face + 5.4, 0], 0.07, COPPER);
    const pole = d.group(g, 0, face + 5.8, 0);
    pole.name = 'Pole star';
    crystal(d, pole, 0, 0, 0, 0.3, 0.75, GOLD);
    const across = crystal(d, pole, 0, 0, 0, 0.3, 0.75, GOLD);
    across.rotation.z = Math.PI / 2;
    crystal(d, pole, 0, 0, 0, 0.42, 0.42, GLASS);
    move(pole, 'turn', 'y', 0.4);
    lampRing(d, g, 4.4, 0.7, GOLD);
  }
}

// An amber pod on silver stems that opens as the town adds to it.
function seedPavilion(d, g, tier, move) {
  const open = [0.05, 0.3, 0.52, 0.72, 0.92][tier - 1],
    base = DECK + 2.3;
  for (let n = 0; n < 5; n++) {
    const a = (n * TAU) / 5 + 0.3;
    bough(
      d,
      g,
      [
        [Math.sin(a) * 2, DECK, Math.cos(a) * 2],
        [Math.sin(a) * 1.15, DECK + 1.2, Math.cos(a) * 1.15],
        [Math.sin(a) * 0.9, base, Math.cos(a) * 0.9],
      ],
      0.11,
      SILVER,
      'Pavilion stem',
    );
  }
  octagon(d, g, 1.1, 0.16, base, SILVER);
  for (let n = 0; n < 6; n++) {
    // Each petal is hinged at the pod's foot and leans further out with every level.
    const petal = d.group(g, 0, base, 0);
    petal.rotation.y = (n * TAU) / 6;
    const leaf = d.group(petal, 0, 0, 0.6);
    leaf.rotation.x = open;
    d.ball(
      leaf,
      0,
      1.6,
      0.1,
      [0.72, 1.7, 0.2],
      n % 2 ? AMBER : GOLD,
      futureShape(d, 'leafy'),
    ).name = 'Pavilion petal';
  }
  const seed = crystal(d, g, 0, base + 1.1, 0, 0.45, 0.75, tier >= 3 ? GOLD : AMBER);
  seed.name = 'Pavilion seed';
  if (tier >= 2)
    for (let n = 0; n < 6; n++) {
      const a = ((n + 0.5) * TAU) / 6;
      d.ball(
        g,
        Math.sin(a) * 3.2,
        DECK + 0.22,
        Math.cos(a) * 3.2,
        [0.5, 0.3, 0.5],
        LEAF,
        futureShape(d, 'leafy'),
      ).name = 'Pavilion planting';
    }
  if (tier >= 3) {
    move(seed, 'turn', 'y', 0.4);
    bench(d, g, -1.7, 3.3, 0.4);
    bench(d, g, 1.7, 3.3, -0.4);
  }
  if (tier >= 4)
    // Two small pods beside it, still closed: there is always a next one.
    for (const side of [-1, 1]) {
      const x = side * 3.5;
      bough(
        d,
        g,
        [
          [x, DECK, -1.8],
          [x + side * 0.15, DECK + 1.3, -1.8],
          [x - side * 0.2, DECK + 2.3, -1.7],
        ],
        0.08,
        SILVER,
      );
      d.ball(
        g,
        x - side * 0.2,
        DECK + 2.85,
        -1.7,
        [0.42, 0.7, 0.42],
        AMBER,
        futureShape(d, 'leafy'),
      ).name = 'Closed pod';
    }
  if (tier >= 5) {
    // Seeds set free: a slow ring of lights over the open pod.
    const free = d.group(g, 0, base + 3.4, 0);
    free.name = 'Seeds set free';
    for (let n = 0; n < 9; n++) {
      const a = (n * TAU) / 9,
        reach = 1.1 + (n % 3) * 0.5;
      crystal(d, free, Math.sin(a) * reach, (n % 3) * 0.5, Math.cos(a) * reach, 0.12, 0.2, GOLD);
    }
    move(free, 'turn', 'y', 0.18);
    lampRing(d, g, 4.25, 0.9, AMBER);
  }
}

// A fern of blown glass: one more frond for every level.
function glassFern(d, g, tier, move) {
  octagon(d, g, 1.5, 0.6, DECK + 0.3, SILVER);
  octagon(d, g, 1.3, 0.1, DECK + 0.62, LEAF);
  const frond = (turn, height, reach, colour) => {
    const stem = d.group(g, 0, DECK + 0.6, 0);
    stem.rotation.y = turn;
    stem.name = 'Glass frond';
    // Up, out and over, its tip curling back in.
    const spine = [
      [0, 0, 0],
      [0, height * 0.45, reach * 0.12],
      [0, height * 0.78, reach * 0.36],
      [0, height * 0.97, reach * 0.66],
      [0, height, reach * 0.9],
      [0, height * 0.9, reach],
      [0, height * 0.82, reach * 0.92],
    ];
    bough(d, stem, spine, 0.07, SILVER);
    for (let n = 1; n < spine.length - 1; n++) {
      const size = 0.72 - n * 0.09;
      for (const side of [-1, 1]) {
        const leaflet = d.ball(
          stem,
          side * size * 0.75,
          spine[n][1],
          spine[n][2],
          [size, 0.09, 0.24],
          colour,
          'rock',
        );
        leaflet.rotation.set(0.3, side * 0.3, side * 0.28);
        leaflet.name = 'Glass leaflet';
      }
    }
    return stem;
  };
  const height = 3.4 + tier * 0.5;
  for (let n = 0; n < tier + 1; n++)
    frond(0.6 + n * 2.4, height - n * 0.35, 2.5 - n * 0.12, n % 2 ? LEAF : GLASS);
  if (tier >= 3) {
    // Lights in the pot, so the glass is lit from below, and a slow drift of spores.
    for (let n = 0; n < 6; n++) {
      const a = (n * TAU) / 6;
      crystal(d, g, Math.sin(a) * 1.15, DECK + 0.75, Math.cos(a) * 1.15, 0.13, 0.13, GOLD);
    }
    const spores = d.group(g, 0, DECK + 2.6, 0);
    spores.name = 'Glass spores';
    for (let n = 0; n < 7; n++) {
      const a = (n * TAU) / 7;
      crystal(d, spores, Math.sin(a) * 2.9, (n % 3) * 0.6, Math.cos(a) * 2.9, 0.09, 0.09, GOLD);
    }
    move(spores, 'turn', 'y', 0.12);
    bench(d, g, 0, 3.5, 0);
  }
  if (tier >= 4)
    // Young ferns at the corners.
    for (let n = 0; n < 4; n++) {
      const a = (n + 0.5) * (TAU / 4);
      for (const lean of [-0.5, 0.2, 0.9]) {
        const leaf = d.ball(
          g,
          Math.sin(a) * 3.6 + Math.sin(a + lean * 2) * 0.35,
          DECK + 0.5,
          Math.cos(a) * 3.6 + Math.cos(a + lean * 2) * 0.35,
          [0.14, 0.6, 0.3],
          lean > 0.5 ? GLASS : LEAF,
          'rock',
        );
        leaf.rotation.set(Math.cos(a + lean * 2) * 0.5, 0, -Math.sin(a + lean * 2) * 0.5);
      }
    }
  if (tier >= 5) {
    // A silver ring holds the crown of the fern, with a drop of amber at every frond.
    const crown = d.mesh(g, hoop(d), [2.2, 2.2, 0.5], [0, DECK + 0.6 + height * 0.8, 0], SILVER);
    crown.rotation.x = Math.PI / 2;
    crown.name = 'Fern crown';
    for (let n = 0; n < 6; n++) {
      const a = 0.6 + n * 2.4;
      crystal(
        d,
        g,
        Math.sin(a) * 2.2,
        DECK + 0.35 + height * 0.8,
        Math.cos(a) * 2.2,
        0.14,
        0.26,
        AMBER,
      );
    }
    lampRing(d, g, 4.3, 0.8, GOLD);
  }
}

// Two silver boughs and a curtain of water between them.
function rainArch(d, g, tier, move) {
  const top = [3.6, 4, 4.3, 4.7, 5][tier - 1],
    half = 3;
  for (const side of [-1, 1]) {
    // Each bough bends in from its own foot; they almost meet in the middle.
    bough(
      d,
      g,
      [
        [side * half, DECK, 0],
        [side * (half + 0.15), DECK + top * 0.5, 0],
        [side * (half - 0.6), DECK + top * 0.83, 0],
        [side * (half - 1.7), DECK + top * 0.98, 0],
        [side * 0.25, DECK + top, 0],
      ],
      0.18,
      SILVER,
      'Silver bough',
    );
    for (const [reach, y] of [
      [half + 0.1, 0.55],
      [half - 0.7, 0.86],
      [half - 1.9, 1.02],
    ])
      d.ball(
        g,
        side * reach,
        DECK + top * y,
        0.1,
        [0.42, 0.26, 0.42],
        LEAF,
        futureShape(d, 'leafy'),
      ).name = 'Bough leaves';
  }
  // The basin the rain falls into, open to whoever runs through.
  octagon(d, g, 2.6, 0.1, DECK + 0.07, SHELL).scale.z = 1.3;
  octagon(d, g, 2.35, 0.12, DECK + 0.08, GLASS).scale.z = 1.08;
  const curtain = d.group(g, 0, 0, 0);
  curtain.name = 'Curtain of rain';
  const strands = tier >= 2 ? 11 : 7;
  for (let n = 0; n < strands; n++) {
    const x = (n / (strands - 1) - 0.5) * 3.6,
      from = DECK + top * (0.97 - Math.abs(x) * 0.045);
    rod(d, curtain, [x, from, 0], [x, DECK + 0.14, 0], 0.035, GLASS);
    crystal(d, curtain, x, DECK + 0.6 + ((n * 7) % 5) * 0.55, 0, 0.09, 0.2, SHELL);
  }
  if (tier >= 3) {
    // The curtain sways, and rings open on the water where it lands.
    move(curtain, 'swing', 'x', 0.8, 0.03);
    const ripple = d.mesh(g, hoop(d), [1.1, 0.7, 0.3], [0, DECK + 0.16, 0], SHELL);
    ripple.rotation.x = Math.PI / 2;
    ripple.name = 'Rain ripple';
    move(ripple, 'pulse', 'x', 1.4, 0.3);
    bench(d, g, -2.9, 2.7, 0.6);
    bench(d, g, 2.9, 2.7, -0.6);
  }
  if (tier >= 4) {
    // A second, lower pair of boughs behind, with beds of green at their feet.
    for (const side of [-1, 1]) {
      bough(
        d,
        g,
        [
          [side * 3.7, DECK, -1.9],
          [side * 3.7, DECK + 1.9, -1.9],
          [side * 2.8, DECK + 3.1, -1.9],
          [side * 1.5, DECK + 3.6, -1.9],
        ],
        0.12,
        SILVER,
        'Second bough',
      );
      for (const [x, z] of [
        [3.7, -1.9],
        [3.9, -0.6],
        [2.6, -2.8],
      ])
        d.ball(g, side * x, DECK + 0.26, z, [0.5, 0.32, 0.5], LEAF, futureShape(d, 'leafy')).name =
          'Rain garden';
      crystal(d, g, side * 1.4, DECK + 3.75, -1.9, 0.18, 0.3, AMBER);
    }
  }
  if (tier >= 5) {
    // A seed of light where the boughs meet, and lamps round the garden.
    const light = crystal(d, g, 0, DECK + top + 0.55, 0, 0.36, 0.6, GOLD);
    light.name = 'Rain light';
    move(light, 'turn', 'y', 0.5);
    for (let n = 0; n < 7; n++) {
      const a = (n / 6) * Math.PI;
      crystal(
        d,
        g,
        Math.cos(a) * 1.3,
        DECK + top + 0.4 + Math.sin(a) * 1.2,
        0,
        0.1,
        0.16,
        n % 2 ? AMBER : GLASS,
      );
    }
    lampRing(d, g, 4.4, 0.8, GOLD);
  }
}

const BUILD = {
  'meridian-arch': meridianArch,
  'sail-garden': sailGarden,
  'star-compass': starCompass,
  'seed-pavilion': seedPavilion,
  'glass-fern': glassFern,
  'rain-arch': rainArch,
};
/** Build one of Mariners' Reach's or the Garden of Departures' designs at `tier` (1 to 5). */
export function buildStarwardLandmark(d, g, option, tier, move) {
  // The deck every design shares, the shape of every Moon parcel: copper-edged at the
  // harbour, silver-edged in the Vale. Its front corner is where the public path arrives.
  octagon(d, g, 4.9, DECK, DECK / 2, REACH_FORMS.includes(option.form) ? COPPER : SILVER);
  octagon(d, g, 4.6, 0.04, DECK + 0.01, SHELL);
  d.group(g, 0, 0, 4.8).name = 'Monument entrance';
  BUILD[option.form](d, g, tier, move);
}
