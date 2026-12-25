import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { projectLabelPositions } from '../src/game/town/TownLabelProjection';
import { layoutTownLabels } from '../src/game/town/TownLabelLayout';
import { mapHud, mapHudTop } from '../src/game/town/TownMapHud';

// The valley's names keep clear of the map's chrome: the header pills, the needs row
// under them and the goal pills stacked down the right (town.css). A name that cannot
// clear them is left out, as on the Moon.

// A valley view whose camera puts each place's name at a chosen screen point (CSS px).
function valley(width, height, places, hud, more) {
  const camera = new PerspectiveCamera(50, width / height, 0.1, 1000);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const at = ([x, y]) =>
    new Vector3((x / width) * 2 - 1, 1 - (y / height) * 2, 0.5).unproject(camera);
  let labels = null;
  const d = {
    camera,
    controls: { target: new Vector3() },
    canvas: { clientWidth: width, clientHeight: height },
    town: { buildings: Object.fromEntries(Object.keys(places).map((id) => [id, 1])), projects: {} },
    anchors: Object.entries(places).map(([id, point]) => ({
      id,
      position: at(point),
      collection: at(point),
      width: point[2] ?? 120,
      span: 8,
    })),
    hud,
    onLabels: (placed) => (labels = placed),
    ...more,
  };
  projectLabelPositions(d);
  valley.x = Object.fromEntries(labels.map(({ id, x }) => [id, Math.round((x * width) / 100)]));
  return Object.fromEntries(labels.map(({ id, visible }) => [id, visible]));
}

describe('valley names and the map chrome', () => {
  const desktop = {
    underNeeds: [640, 95],
    underCommission: [1150, 140],
    clear: [640, 400],
  };

  it('leaves out a name under the needs row, and keeps it when there is no needs row', () => {
    expect(valley(1280, 800, desktop, { needs: true })).toEqual({
      underNeeds: false,
      underCommission: true,
      clear: true,
    });
    expect(valley(1280, 800, desktop, { needs: false }).underNeeds).toBe(true);
  });

  it('leaves out a name under the commission pill at the top right', () => {
    const shown = valley(1280, 800, desktop, { needs: true, commission: true });
    expect(shown).toEqual({ underNeeds: false, underCommission: false, clear: true });
    expect(valley(1280, 800, desktop, { needs: true, project: true }).underCommission).toBe(false);
  });

  it('on a phone reserves only the project pill: the commission pill is at the foot', () => {
    const phone = { topRight: [300, 150], clear: [187, 360] };
    expect(valley(375, 740, phone, { needs: true, commission: true })).toEqual({
      topRight: true,
      clear: true,
    });
    expect(valley(375, 740, phone, { needs: true, project: true })).toEqual({
      topRight: false,
      clear: true,
    });
  });

  // The phone's commission pill sits at the foot of the map, above the tab bar.
  it('on a phone leaves out a name under the commission pill at the foot', () => {
    // A 375 x 676 canvas, which ends above the tab bar: the pill's 44 px line ends 12 px
    // above its foot, 12 px from the left, at most min(351 - 162, 60% of 351 - 16) = 189 px.
    const [pill] = mapHud(375, 676, { commission: true }).chrome;
    expect(pill).toEqual({
      id: 'hud-commission-foot',
      x: 12 + 189 / 2,
      y: 664 - 24,
      width: 189,
      height: 48,
    });
    // A name at the pill's place gives way; one beside or above it stays.
    const names = (width, height, places, hud) =>
      Object.fromEntries(
        layoutTownLabels(
          Object.entries(places).map(([id, [x, y]]) => ({
            id,
            visible: true,
            x: (x / width) * 100,
            y: (y / height) * 100,
            width: 120,
            height: 30,
          })),
          width,
          height,
          mapHud(width, height, hud),
        ).map(({ id, visible }) => [id, visible]),
      );
    const foot = { underFoot: [110, 630], besideFoot: [290, 630], aboveFoot: [110, 500] };
    expect(names(375, 676, foot, { commission: true })).toEqual({
      underFoot: false,
      besideFoot: true,
      aboveFoot: true,
    });
    expect(names(375, 676, foot, {}).underFoot).toBe(true);
    // A short landscape phone, as the council measured: 568 x 320 with a 65 px tab bar, so a
    // 255 px canvas and the pill's top at 199 px. A name ending at 203 px gives way; one
    // ending above the pill stays.
    const landscape = { lowerLeft: [110, 181], aboveLeft: [110, 150], clear: [420, 110] };
    expect(names(568, 255, landscape, { commission: true })).toEqual({
      lowerLeft: false,
      aboveLeft: true,
      clear: true,
    });
  });

  it('reserves the project pill at its own width', () => {
    expect(mapHud(375, 740, { project: true }).chrome[0].width).toBe(230);
    expect(mapHud(1280, 800, { project: true, commission: true }).chrome[0].width).toBe(290);
  });

  it('keeps names out of a notch on either side, and moves none without one', () => {
    // A name is 120 px wide here.
    const sides = { left: [75, 180], right: [777, 180], inside: [426, 180] };
    const notch = { left: 59, right: 59 },
      plain = { left: 12, right: 12 };
    expect(valley(852, 313, sides, notch)).toEqual({ left: false, right: false, inside: true });
    for (const hud of [plain, undefined]) {
      expect(valley(852, 313, sides, hud)).toEqual({ left: true, right: true, inside: true });
      expect(valley.x).toEqual({ left: 75, right: 777, inside: 426 });
    }
    // The building Ada or the goal asks for keeps its name: it slides beside the notch.
    for (const [id, beside] of [
      ['left', 120],
      ['right', 732],
    ])
      for (const guide of ['coachPlot', 'guidedPlot']) {
        const place = { [id]: sides[id] };
        expect(valley(852, 313, place, notch, { [guide]: id })).toEqual({ [id]: true });
        expect(valley.x[id]).toBe(beside);
        expect(valley(852, 313, place, plain, { [guide]: id })).toEqual({ [id]: true });
        expect(valley.x[id]).toBe(sides[id][0]);
      }
  });

  it('hides a name too wide for the room beside a notch, without moving it', () => {
    const wide = { wide: [426, 180, 760] };
    expect(valley(852, 313, wide, { left: 59, right: 59 })).toEqual({ wide: false });
    expect(valley.x.wide).toBe(426);
    expect(valley(852, 313, wide, { left: 12, right: 12 })).toEqual({ wide: true });
    expect(valley.x.wide).toBe(426);
  });

  it('shares the header rows with the Moon', () => {
    expect([1, 2, 3].map(mapHudTop)).toEqual([60, 112, 164]);
    expect(mapHud(1280, 800, {}).top).toBe(60);
    expect(mapHud(1280, 800, { needs: true, project: true, commission: true })).toEqual({
      top: 112,
      chrome: [{ id: 'hud-goals', x: 1268 - 145, y: 216 / 2, width: 290, height: 216 }],
    });
  });
});
