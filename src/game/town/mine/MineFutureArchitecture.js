import {
  EARTHLIGHT_BLUE,
  FUTURE_PALETTES,
  PASSAGE_COPPER,
  SIGNAL_LIGHT,
  SIGNAL_NAVY,
  SPRING_AMBER,
  SPRING_SILVER,
} from '../../../data/futureArchitecture';
import { futureShape } from '../buildings/futureShapes';

// Each later era crowns the portal with its own small signature in place of the
// cozy petal canopy, so every era transition visibly rebuilds the mine. Parts sit
// above the portal lintel; the decline, railway bore and forecourt stay clear. A
// few low-poly parts keep the mine within its static triangle budget.
export const FUTURE_MINE_CROWNS = {
  // Skysail: two masts carry a saffron sail and pennants over the entrance.
  'sail-arch'(d, entry) {
    const p = FUTURE_PALETTES.sail;
    for (const x of [-1.55, 1.55]) {
      d.box(entry, 0.09, 1.9, 0.09, x, 3.3, 0.1, p.timber);
      d.mesh(entry, futureShape(d, 'pennant'), [0.5, 0.28, 1], [x, 3.95, 0.1], p.flower);
    }
    const sail = d.box(entry, 3.2, 0.04, 1.15, 0, 3.55, 0.25, p.flower);
    sail.rotation.x = 0.28;
    sail.name = 'Mine sailcloth canopy';
  },
  // Stargazer: a copper-ringed dome with a little telescope.
  'dome-arch'(d, entry) {
    const p = FUTURE_PALETTES.observatory;
    d.mesh(entry, futureShape(d, 'octagon'), [0.62, 0.3, 0.62], [0, 2.95, 0.05], p.roof);
    const dome = d.mesh(
      entry,
      futureShape(d, 'lowDome'),
      [0.58, 0.58, 0.58],
      [0, 3.1, 0.05],
      p.shell,
    );
    dome.name = 'Mine observatory dome';
    const scope = d.box(entry, 0.14, 0.7, 0.14, 0.12, 3.62, 0.3, p.timber);
    scope.rotation.x = 0.6;
  },
  // Moonward: a solar-shingle gable and a gold landing beacon for the supply run.
  'homestead-arch'(d, entry) {
    const p = FUTURE_PALETTES.homestead;
    const gable = d.mesh(
      entry,
      futureShape(d, 'gable'),
      [3.5, 0.85, 1.25],
      [0, 2.78, 0.12],
      p.roof,
    );
    gable.name = 'Mine homestead gable';
    d.box(entry, 0.07, 1.5, 0.07, 1.45, 3.55, -0.2, p.deep);
    d.ball(entry, 1.45, 4.35, -0.2, 0.13, p.light, 'rock');
  },
  // Twin Hollows: twin lanterns and a little Earth and Moon over the homecoming arch.
  'twin-arch'(d, entry) {
    const p = FUTURE_PALETTES.twin;
    const gable = d.mesh(entry, futureShape(d, 'gable'), [3.4, 0.7, 1.15], [0, 2.78, 0.12], p.roof);
    gable.name = 'Mine homecoming gable';
    for (const x of [-0.55, 0.55]) d.rod(entry, [x, 2.78, 0.2], [x, 3.75, 0.2], 0.04, p.deep);
    d.box(entry, 1.4, 0.06, 0.06, 0, 3.75, 0.2, p.deep);
    d.ball(entry, -0.45, 3.95, 0.2, 0.2, p.flower, 'rock');
    d.ball(entry, 0.45, 3.92, 0.2, 0.15, p.shell, 'rock');
  },
  // New Hollow Rising: a tram-stop roundel over the homecoming gable. The Moon sits
  // inside its two ring roads; flat discs keep it inside the triangle budget.
  'ring-arch'(d, entry) {
    const p = FUTURE_PALETTES.twin;
    const gable = d.mesh(entry, futureShape(d, 'gable'), [3.4, 0.7, 1.15], [0, 2.78, 0.12], p.roof);
    gable.name = 'Mine ring-road gable';
    d.box(entry, 0.08, 0.5, 0.08, 0, 3.0, 0.2, p.deep);
    for (const [radius, z, color] of [
      [0.62, 0.2, EARTHLIGHT_BLUE],
      [0.46, 0.23, p.shell],
      [0.34, 0.26, p.light],
      [0.2, 0.29, p.shell],
    ])
      d.mesh(
        entry,
        futureShape(d, 'octagon'),
        [radius, 0.05, radius],
        [0, 3.8, z],
        color,
      ).rotation.x = Math.PI / 2;
  },
  // The Quiet Signal: a night-blue board over the homecoming gable, with the mine's own
  // crystals set in the order its seams branch: one, then the same shape twice, smaller.
  'signal-arch'(d, entry) {
    const p = FUTURE_PALETTES.twin;
    const gable = d.mesh(entry, futureShape(d, 'gable'), [3.4, 0.7, 1.15], [0, 2.78, 0.12], p.roof);
    gable.name = 'Mine signal gable';
    d.box(entry, 0.08, 0.4, 0.08, 0, 3.0, 0.2, p.deep);
    d.box(entry, 1.9, 0.9, 0.08, 0, 3.72, 0.2, SIGNAL_NAVY).name = 'Mine pattern board';
    d.box(entry, 1.98, 0.05, 0.1, 0, 3.25, 0.2, p.light);
    for (const [x, y, size] of [
      [0, 3.82, 0.2],
      [-0.5, 3.6, 0.124],
      [0.5, 3.6, 0.124],
      [-0.78, 3.48, 0.077],
      [0.78, 3.48, 0.077],
    ])
      d.ball(entry, x, y, 0.27, [size * 0.6, size, size * 0.5], SIGNAL_LIGHT, 'rock');
  },
  // The Starward Passage: a compass on a night-blue disc, its needle leaning to the Moon.
  'compass-arch'(d, entry) {
    const p = FUTURE_PALETTES.twin;
    const gable = d.mesh(entry, futureShape(d, 'gable'), [3.4, 0.7, 1.15], [0, 2.78, 0.12], p.roof);
    gable.name = 'Mine compass gable';
    d.box(entry, 0.08, 0.5, 0.08, 0, 3.0, 0.2, p.deep);
    for (const [radius, z, color] of [
      [0.64, 0.2, PASSAGE_COPPER],
      [0.52, 0.23, SIGNAL_NAVY],
    ])
      d.mesh(
        entry,
        futureShape(d, 'octagon'),
        [radius, 0.05, radius],
        [0, 3.85, z],
        color,
      ).rotation.x = Math.PI / 2;
    for (const turn of [0, Math.PI / 2])
      d.box(entry, 0.06, 0.8, 0.03, 0, 3.85, 0.27, p.light).rotation.z = turn;
    const needle = d.ball(entry, 0, 3.85, 0.31, [0.09, 0.44, 0.04], p.shell, 'rock');
    needle.rotation.z = -0.6;
    needle.name = 'Mine compass needle';
  },
  // The Returning Spring: two silver boughs rise from the gable and hold up a seed.
  'leaf-arch'(d, entry) {
    const p = FUTURE_PALETTES.twin;
    const gable = d.mesh(entry, futureShape(d, 'gable'), [3.4, 0.7, 1.15], [0, 2.78, 0.12], p.roof);
    gable.name = 'Mine garden gable';
    for (const side of [-1, 1]) {
      // Flat boughs keep the finished mine within its triangle budget.
      const lower = d.box(entry, 0.1, 0.68, 0.1, side * 0.685, 3.27, 0.2, SPRING_SILVER);
      lower.rotation.z = side * 0.2;
      const upper = d.box(entry, 0.62, 0.09, 0.09, side * 0.39, 3.79, 0.2, SPRING_SILVER);
      upper.rotation.z = side * -0.69;
      const leaf = d.ball(entry, side * 0.86, 3.78, 0.22, [0.14, 0.32, 0.06], p.green, 'rock');
      leaf.rotation.z = -side * 0.6;
      leaf.name = 'Mine leaf';
    }
    d.ball(entry, 0, 4.12, 0.2, [0.17, 0.24, 0.17], SPRING_AMBER, 'rock').name = 'Mine seed lamp';
  },
};
