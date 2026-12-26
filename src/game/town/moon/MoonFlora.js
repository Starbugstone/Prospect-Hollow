import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  MOON_ROAD_WIDTH,
  moonApproaches,
  moonParcels,
  moonPathDistance,
  moonSegmentDistance,
  moonSiteRoute,
} from '../../../data/moonSettlement';
import { MOON_SETTLEMENT } from '../../../data/settlements';
import { areasForSettlement } from '../../../data/townLandmarks';
import { PASSAGE_COPPER, SIGNAL_NAVY } from '../../../data/futureArchitecture';
import { hash01 as hash, smooth01 } from '../TownMath';

// What grows in the two districts beyond the Far Rim: star glass round Departure Sound, and
// Glasswater Vale's lantern reeds, fans and cloud caps. Everything here is ground cover: it
// keeps off every pad, path and road, answers no tap and is drawn in one instanced mesh per
// kind. `life` (0 to 1, starward.js) decides how much of it is awake, so a district changes
// in front of the player as it is built and transforms at its milestone.
const TAU = Math.PI * 2;
const white = new THREE.Color('#ffffff');

// ---- Shapes. Unlit, with their light baked into vertex colours, so they glow the same in
// sun and shadow: each facet has its own shade and the tips are brightest.
function luminous(geometry, colorAt) {
  const shape = geometry.index ? geometry.toNonIndexed() : geometry;
  if (shape !== geometry) geometry.dispose();
  const { position } = shape.attributes;
  const colors = new Float32Array(position.count * 3),
    a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3(),
    normal = new THREE.Vector3(),
    light = new THREE.Vector3(0.5, 0.62, 0.6).normalize(),
    color = new THREE.Color();
  for (let n = 0; n < position.count; n += 3) {
    a.fromBufferAttribute(position, n);
    b.fromBufferAttribute(position, n + 1);
    c.fromBufferAttribute(position, n + 2);
    normal.crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
    const shade = 0.72 + 0.28 * normal.dot(light);
    for (const [k, point] of [a, b, c].entries()) {
      colorAt(point, color)
        .multiplyScalar(shade)
        .toArray(colors, (n + k) * 3);
    }
  }
  shape.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  shape.deleteAttribute('normal');
  shape.deleteAttribute('uv');
  return shape;
}
const gradient = (from, to, height = 1) => {
  const [a, b] = [new THREE.Color(from), new THREE.Color(to)];
  return (point, out) => out.copy(a).lerp(b, THREE.MathUtils.clamp(point.y / height, 0, 1));
};
// A spire of star glass: six sides and a cut tip.
const spire = (x, z, radius, height, lean) =>
  new THREE.LatheGeometry(
    [
      [0.55, 0],
      [1, 0.16],
      [0.82, 0.74],
      [0.001, 1],
    ].map(([r, y]) => new THREE.Vector2(r * radius, y * height)),
    6,
  )
    .rotateZ(lean)
    .rotateY(Math.atan2(x, z))
    .translate(x, 0, z);
const SHAPES = {
  starGlass: () =>
    luminous(
      mergeGeometries([
        spire(0, 0, 0.36, 2.6, 0.05),
        spire(0.44, 0.12, 0.25, 1.6, -0.26),
        spire(-0.38, 0.26, 0.22, 1.25, -0.34),
        spire(-0.08, -0.42, 0.2, 0.95, -0.42),
      ]),
      gradient('#2c3f7a', '#e6fbff', 2.4),
    ),
  // A stalk that bows under one round lantern.
  lanternReed: () => {
    const stem = new THREE.CatmullRomCurve3(
      [
        [0, 0, 0],
        [0.05, 1, 0],
        [0.24, 1.9, 0],
        [0.66, 2.25, 0],
      ].map((point) => new THREE.Vector3(...point)),
    );
    return mergeGeometries([
      luminous(new THREE.TubeGeometry(stem, 7, 0.045, 4), gradient('#1f5a55', '#7fe0c0', 2.2)),
      luminous(
        new THREE.IcosahedronGeometry(0.24, 1).scale(1, 1.25, 1).translate(0.7, 2, 0),
        (point, out) => out.set('#fff0b0').lerp(new THREE.Color('#ff9f5a'), (2.3 - point.y) * 1.3),
      ),
    ]);
  },
  // Broad blades that open from one root like a fan.
  glowFan: () =>
    luminous(
      mergeGeometries(
        [-0.95, -0.48, 0, 0.48, 0.95].map((turn, n) => {
          const height = 1.5 - Math.abs(turn) * 0.45;
          return new THREE.ConeGeometry(0.24, height, 4)
            .scale(1, 1, 0.3)
            .translate(0, height / 2, 0)
            .rotateZ(-turn)
            .rotateY((n - 2) * 0.12);
        }),
      ),
      gradient('#145b63', '#8dffd0', 1.4),
    ),
  // A wide cap on a pale stem, brightest at its rim.
  cloudCap: () =>
    mergeGeometries([
      luminous(
        new THREE.CylinderGeometry(0.1, 0.17, 1.3, 6).translate(0, 0.65, 0),
        gradient('#7f79b8', '#f1e4ff', 1.3),
      ),
      luminous(
        new THREE.SphereGeometry(0.85, 12, 5, 0, TAU, 0, Math.PI / 2)
          .scale(1, 0.62, 1)
          .translate(0, 1.2, 0),
        (point, out) =>
          out.set('#ffd9f4').lerp(new THREE.Color('#9a5fd0'), Math.min(1, (point.y - 1.2) * 2)),
      ),
      luminous(
        new THREE.SphereGeometry(0.42, 10, 4, 0, TAU, 0, Math.PI / 2)
          .scale(1, 0.62, 1)
          .translate(0.55, 0.62, 0.3),
        (point, out) =>
          out.set('#ffd9f4').lerp(new THREE.Color('#9a5fd0'), Math.min(1, (point.y - 0.6) * 4)),
      ),
    ]),
};
// `asleep` tints and shrinks what has not woken yet; `hues` tell neighbours apart.
const KINDS = {
  starGlass: {
    asleep: ['#54607e', 0.34],
    size: 1.35,
    hues: ['#ffffff', '#b9f3ff', '#d9c4ff', '#ffd4ec'],
  },
  lanternReed: { asleep: ['#7d8f92', 0.22], hues: ['#ffffff', '#fff0c8', '#dcffe9'] },
  glowFan: { asleep: ['#7b8a92', 0.26], hues: ['#ffffff', '#d5ffef', '#c8f0ff'] },
  cloudCap: { asleep: ['#8b8ea0', 0.24], size: 1.5, hues: ['#ffffff', '#ffe3f3', '#e0e2ff'] },
};

/**
 * Places for ground cover round a district's centre, clear of every pad, public path, road
 * and the light laid in the dust. The same on every visit.
 */
export function districtScatter({ centre: [cx, cz], ring, road, stone }, options) {
  const { count, from, to, gap = 1.2, seed = 1 } = options;
  const near = moonParcels().filter(
    ({ x, z, radius }) => Math.hypot(x - cx, z - cz) < to + radius + gap,
  );
  const paths = [
    ...moonApproaches(),
    ...areasForSettlement(MOON_SETTLEMENT).map(moonSiteRoute).filter(Boolean),
  ].filter(({ points }) => points.some(([x, z]) => Math.hypot(x - cx, z - cz) < to));
  const places = [];
  for (let n = 0; places.length < count && n < count * 14; n++) {
    const a = hash(seed + n * 1.37) * TAU,
      r = Math.sqrt(from ** 2 + hash(seed + 500 + n * 2.11) * (to ** 2 - from ** 2));
    const x = cx + Math.cos(a) * r,
      z = cz + Math.sin(a) * r;
    if (Math.abs(r - ring) < MOON_ROAD_WIDTH / 2 + gap) continue;
    if (stone && r < ring) continue;
    if (moonSegmentDistance(x, z, road[0], road[1]) < MOON_ROAD_WIDTH / 2 + gap) continue;
    if (near.some((lot) => Math.hypot(lot.x - x, lot.z - z) < lot.radius + gap)) continue;
    if (moonPathDistance(x, z, paths) < 0.5 + gap) continue;
    if (places.some((other) => Math.hypot(other.x - x, other.z - z) < gap * 1.1)) continue;
    places.push({ x, z, reach: r, seed: hash(seed + n * 3.7) });
  }
  return places;
}

/** One instanced kind of plant or crystal. `wake(amountOf)` sets how open each one is. */
function growth(kind, places, ground) {
  const { asleep, hues, size: scaleOf = 1 } = KINDS[kind];
  const mesh = new THREE.InstancedMesh(
    SHAPES[kind](),
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    places.length,
  );
  mesh.name = `District ${kind}`;
  mesh.frustumCulled = false;
  const colors = hues.map((hue) => new THREE.Color(hue)),
    // Pale and frosted, whatever its own colours are.
    dull = new THREE.Color(asleep[0]).multiplyScalar(2.1);
  const matrix = new THREE.Matrix4(),
    position = new THREE.Vector3(),
    turn = new THREE.Quaternion(),
    scale = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0),
    color = new THREE.Color();
  mesh.userData.wake = (amountOf) => {
    places.forEach((place, n) => {
      const open = amountOf(place),
        size = scaleOf * (0.7 + place.seed * 0.75) * (asleep[1] + (1 - asleep[1]) * open);
      position.set(place.x, ground(place.x, place.z) - 0.05, place.z);
      turn.setFromAxisAngle(up, place.seed * 40);
      // A waking plant stretches up before it fills out.
      scale.set(size, size * (1 + 0.28 * Math.sin(open * Math.PI)), size);
      mesh.setMatrixAt(n, matrix.compose(position, turn, scale));
      mesh.setColorAt(n, color.copy(dull).lerp(colors[n % colors.length], open));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  };
  return mesh;
}

// ---- The ground of each district, laid flat on its level floor.
const flat = (geometry, y) => geometry.rotateX(-Math.PI / 2).translate(0, y, 0);
const painted = (geometry, color) => {
  const shape = geometry.index ? geometry.toNonIndexed() : geometry;
  if (shape !== geometry) geometry.dispose();
  const tint = new THREE.Color(color),
    colors = new Float32Array(shape.attributes.position.count * 3);
  for (let n = 0; n < colors.length; n += 3) tint.toArray(colors, n);
  shape.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return shape;
};
/** A compass set in the harbour's floor: copper and night-blue points round the cradle. */
function compassInlay() {
  const points = (length, width, turn, color) => {
    // A long lozenge half in light and half in shade, as on an old chart.
    const [inner, outer] = [8.1, length];
    return [-1, 1].map((side) => {
      const shape = new THREE.BufferGeometry();
      const flank = [side * width, 0, inner + 1.1];
      const corners = [
        [0, 0, inner],
        side > 0 ? flank : [0, 0, outer],
        side > 0 ? [0, 0, outer] : flank,
      ];
      shape.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3));
      shape.setAttribute(
        'normal',
        new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3),
      );
      return painted(shape.rotateY(turn), side > 0 ? color[0] : color[1]);
    });
  };
  const ringOf = (from, to, color) => {
    const shape = flat(new THREE.RingGeometry(from, to, 64), 0);
    shape.deleteAttribute('uv');
    return painted(shape, color);
  };
  const parts = [ringOf(8.3, 8.5, PASSAGE_COPPER), ringOf(12.2, 12.32, '#e8b84a')];
  for (let n = 0; n < 16; n++) {
    const [length, width, color] = !(n % 4)
      ? [14.6, 1.05, [PASSAGE_COPPER, '#7c4a30']]
      : n % 2
        ? [11.4, 0.42, ['#e8b84a', '#a47d2c']]
        : [13.2, 0.74, [SIGNAL_NAVY, '#1d2547']];
    parts.push(...points(length, width, (n * TAU) / 16, color));
  }
  const mesh = new THREE.Mesh(
    mergeGeometries(parts),
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.55,
      metalness: 0.2,
      side: THREE.DoubleSide,
    }),
  );
  parts.forEach((part) => part.dispose());
  mesh.name = 'Harbour compass';
  mesh.receiveShadow = true;
  return mesh;
}
/** The Vale's ring of glass water: frosted while it sleeps, deep and lit once it wakes. */
function glassWater({ centre, road }) {
  const [, [x, z]] = road;
  // The path to the First Grove crosses on dry ground, where the district's road arrives.
  const heading = Math.atan2(-(z - centre[1]), x - centre[0]),
    gap = 0.24;
  const band = (from, to, color, y) => {
    const shape = flat(new THREE.RingGeometry(from, to, 72, 1, heading + gap, TAU - gap * 2), y);
    shape.deleteAttribute('uv');
    return painted(shape, color);
  };
  const water = new THREE.Mesh(
    band(9.5, 13.3, '#ffffff', 0.012),
    new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.1 }),
  );
  water.name = 'Glass water';
  water.receiveShadow = true;
  const shore = new THREE.Mesh(
    mergeGeometries([band(9.2, 9.5, '#ffffff', 0.014), band(13.3, 13.6, '#ffffff', 0.014)]),
    new THREE.MeshBasicMaterial({ color: '#8ff0e0' }),
  );
  shore.name = 'Glass water shore';
  const [ice, deep] = [new THREE.Color('#c3d3da'), new THREE.Color('#2f9aa8')],
    [dark, lit] = [new THREE.Color('#000000'), new THREE.Color('#0f5560')],
    [rime, glow] = [new THREE.Color('#aebcc4'), new THREE.Color('#9ffbe4')];
  return {
    meshes: [water, shore],
    wake(open) {
      water.material.color.copy(ice).lerp(deep, open);
      water.material.emissive.copy(dark).lerp(lit, open);
      shore.material.color.copy(rime).lerp(glow, open);
    },
  };
}
// A soft round light, made without a canvas so it also exists outside a browser.
export function glowTexture(size = 32) {
  const data = new Uint8Array(size * size * 4).fill(255);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
      data[(y * size + x) * 4 + 3] = Math.round(255 * Math.max(0, 1 - d) ** 2);
    }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
/** Specks of light that drift over a district once it is awake. */
function drifting([cx, cz], { count, reach, color, size, seed }) {
  const positions = new Float32Array(count * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      color,
      size,
      map: glowTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    }),
  );
  points.name = 'Drifting lights';
  points.frustumCulled = false;
  return {
    points,
    step(time, open) {
      points.visible = open > 0.02;
      if (!points.visible) return;
      points.material.opacity = open * 0.9;
      for (let n = 0; n < count; n++) {
        const a = hash(seed + n) * TAU + Math.sin(time * 0.07 + n) * 0.12,
          r = Math.sqrt(hash(seed + n + 300)) * reach;
        const rise = (hash(seed + n + 600) + time * 0.018 * (0.5 + hash(seed + n + 900))) % 1;
        positions[n * 3] = cx + Math.cos(a) * r;
        positions[n * 3 + 1] = 0.6 + rise * 6.5;
        positions[n * 3 + 2] = cz + Math.sin(a) * r;
      }
      geometry.attributes.position.needsUpdate = true;
    },
  };
}

const DISTRICT_GROWTH = {
  departureSound: {
    kinds: [
      ['starGlass', { count: 130, from: 32.5, to: 50, gap: 1.5, seed: 11 }],
      ['starGlass', { count: 30, from: 19.5, to: 32, gap: 1.2, seed: 57 }],
    ],
    lights: { count: 46, reach: 42, color: '#a9e4ff', size: 0.5, seed: 21 },
  },
  glasswaterVale: {
    kinds: [
      ['cloudCap', { count: 46, from: 33, to: 46, gap: 2, seed: 31 }],
      ['lanternReed', { count: 74, from: 18.5, to: 42, gap: 1, seed: 71 }],
      ['glowFan', { count: 120, from: 18.5, to: 45, gap: 0.8, seed: 131 }],
      // Reeds and fans stand along the water's inner and outer shores too.
      ['glowFan', { count: 26, from: 13.9, to: 14.4, gap: 0.55, seed: 211 }],
    ],
    lights: { count: 70, reach: 38, color: '#fff2a8', size: 0.55, seed: 41 },
  },
};
// How wide the wave is that wakes a district from its centre outward, in units of ground.
const WAVE = 7;

/**
 * A district's own growth and ground, or null for one that has none. `wake(life)` settles it
 * at that much life. `wave(from, to, reach)` is a milestone in progress: everything within
 * `reach` of the centre has gone from the first life to the second. `cover` colours the
 * ground itself (MoonScene's terrain): what grows there spreads over it.
 */
export function districtGrowth(district, ground = () => 0, cover = null) {
  const growing = DISTRICT_GROWTH[district.id];
  if (!growing) return null;
  const root = new THREE.Group();
  root.name = `${district.id} growth`;
  const plants = growing.kinds.map(([kind, options]) =>
    growth(kind, districtScatter(district, options), ground),
  );
  root.add(...plants);
  const lights = drifting(district.centre, growing.lights);
  root.add(lights.points);
  const water = district.id === 'glasswaterVale' ? glassWater(district) : null;
  for (const mesh of water ? water.meshes : [compassInlay()]) {
    mesh.position.set(
      district.centre[0],
      mesh.position.y || (water ? 0 : 0.012),
      district.centre[1],
    );
    root.add(mesh);
  }
  let state = null,
    overall = 0;
  // A plant wakes at its own moment, so a half-built district is half awake, not half grown.
  const openAt = (life, seed) => smooth01((life * 1.25 - seed) / 0.25);
  const wave = (from, to, reach) => {
    const key = `${from}|${to}|${reach}`;
    if (key === state) return;
    state = key;
    const passed = (place) => smooth01((reach - place.reach) / WAVE);
    const mix = (place, seed) =>
      THREE.MathUtils.lerp(openAt(from, seed), openAt(to, seed), passed(place));
    for (const mesh of plants) mesh.userData.wake((place) => mix(place, place.seed));
    cover?.((spot) => mix(spot, 0.12 + spot.patch * 0.8));
    water?.wake(THREE.MathUtils.lerp(from, to, passed({ reach: 11 })));
    overall = THREE.MathUtils.lerp(from, to, passed({ reach: 26 }));
  };
  return {
    root,
    district,
    wave,
    wake: (life) => wave(life, life, Infinity),
    step(time, still) {
      lights.step(still ? 0 : time, overall);
      // The whole growth breathes very slowly; its material is the only thing that changes.
      const breath = still ? 1 : 1 + 0.07 * Math.sin(time * 0.6);
      for (const mesh of plants) mesh.material.color.copy(white).multiplyScalar(breath);
    },
  };
}
