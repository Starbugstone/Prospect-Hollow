// The chrome every settlement map draws over its top (town.css), in CSS pixels from the
// top of the map. Names and markers keep clear of it; a name that cannot is left out.

// Rows of pills from 12 px down, each 44 px tall with 8 px between rows, and 4 px kept
// clear below the last: the header alone (60), with the needs row or the Moon's second
// row (112), the Moon's header wrapped on a phone (164).
const FIRST_ROW = 12,
  ROW = 44,
  ROW_GAP = 8,
  CLEAR = 4;
/** The top a map's names keep below, with `rows` rows of header pills. */
export const mapHudTop = (rows) => FIRST_ROW + rows * (ROW + ROW_GAP) - ROW_GAP + CLEAR;

// What is pinned to the sides stands 12 px from the edge, or clear of a phone's notch.
const SIDE = 12;
/** How far from each side of the map its chrome stands (`--map-left`, `--map-right`). */
export function mapSides(element) {
  const style = globalThis.getComputedStyle?.(element);
  // The browser fills in the inset but may keep the text of `max(12px, 47px)`.
  const side = (name) =>
    Math.max(SIDE, ...(style?.getPropertyValue(name).match(/[\d.]+(?=px)/g) ?? []).map(Number));
  return { left: side('--map-left'), right: side('--map-right') };
}

// The goal pills stack down the right from the third row, or from the fourth below the Moon's
// header wrapped on a phone: the project's
// (.town-project-goal) at most 230 px wide, the commission's at most 290 px.
const PROJECT_WIDTH = 230,
  COMMISSION_WIDTH = 290;
// A phone's commission pill is one 44 px line at the foot of the map, beside its left
// side and 12 px above the tab bar, at most min(100% - 162px, 60% - 16px) of the foot,
// which is the frame less both sides (TownCommissionGoal, .town-map-foot). The map's canvas
// already ends above the tab bar, so the pill ends 12 px above the canvas's foot.
const FOOT_GAP = 12;
/**
 * The valley's chrome: its header, the needs row when it shows, and the project and
 * commission pills down the right. A phone keeps the commission pill at the foot of the
 * map instead. `header` is how many rows the goal pills leave above them. `chrome` lists
 * rectangles about their centres, as layoutTownLabels takes them. `left` and `right` are how
 * far a notch reaches in, for names to stay clear of it; without one they are undefined.
 */
export function mapHud(
  width,
  height,
  {
    needs = false,
    project = false,
    commission = false,
    left = SIDE,
    right = SIDE,
    header = 2,
  } = {},
) {
  const top = mapHudTop(needs ? 2 : 1);
  const footed = commission && width < 600;
  const goals = Number(project) + Number(commission && !footed);
  const chrome = [];
  if (goals) {
    const widest = commission && !footed ? COMMISSION_WIDTH : PROJECT_WIDTH;
    const goalWidth = Math.min(widest, width - left - right),
      bottom = Math.min(height, mapHudTop(header + goals));
    chrome.push({
      id: 'hud-goals',
      x: width - right - goalWidth / 2,
      y: bottom / 2,
      width: goalWidth,
      height: bottom,
    });
  }
  if (footed) {
    const foot = width - left - right;
    const footWidth = Math.max(0, Math.min(foot - 162, foot * 0.6 - 16));
    const bottom = height - FOOT_GAP;
    chrome.push({
      id: 'hud-commission-foot',
      x: left + footWidth / 2,
      y: bottom - (ROW + CLEAR) / 2,
      width: footWidth,
      height: ROW + CLEAR,
    });
  }
  const notch = (side) => (side > SIDE ? side : undefined);
  return { top, chrome, left: notch(left), right: notch(right) };
}
