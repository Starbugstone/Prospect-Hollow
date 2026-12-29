const {
  chromium,
  SOFTWARE_WEBGL,
  playedProfile,
  preparePage,
  testOrigin,
} = require('./helpers.cjs');

// Board motion check: plays seeded hinted moves on shaped and rectangular boards and
// follows every gem frame by frame on an exact 60 fps clock. It fails when a falling
// gem slows down and speeds up again before it lands (a stutter at a bend or entry
// cell) or when two settled-looking gems overlap (refills stacked on one spot).
// Local only, not CI: see docs/deep-mine-levels.md.
const origin = testOrigin();
const MOVES = Number(process.env.PH_MOTION_MOVES || 5);
// The reported level 376, every shaped-board family, and a rectangular control. A name
// instead of a number is a board on trial (src/data/prototypeBoards.js), e.g.
// PH_MOTION_LEVELS=deep-lantern-routes; the dev server's debug tools open it.
const LEVELS = (process.env.PH_MOTION_LEVELS || '13,373,376,385,397')
  .split(',')
  .map((entry) => (/^\d+$/.test(entry) ? Number(entry) : entry));
const FRAME = 1000 / 60;
// Gems closer than this, in cells, are drawn on top of each other. Neighbouring lanes
// of a diagonal funnel pass corner to corner at about 0.71; stacked refills are at 0.
const MIN_GAP = 0.6;
// Speeds in cells per frame. A gem is resting below REST for REST_FRAMES frames.
const REST = 0.005,
  REST_FRAMES = 3;

// Replaces requestAnimationFrame, performance.now and Date.now (Phaser tweens time
// themselves with it) with a clock the check advances one frame at a time, so the
// headless software renderer's own frame drops cannot add or hide stutter.
function installClock(seed) {
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const realNow = performance.now.bind(performance),
    realDate = Date.now.bind(Date),
    realRaf = window.requestAnimationFrame.bind(window),
    realCancel = window.cancelAnimationFrame.bind(window);
  const queue = new Map();
  let manual = false,
    now = 0,
    dateOffset = 0,
    nextId = 1e6;
  performance.now = () => (manual ? now : realNow());
  Date.now = () => (manual ? Math.round(dateOffset + now) : realDate());
  window.requestAnimationFrame = (callback) => {
    if (!manual) return realRaf(callback);
    queue.set(nextId, callback);
    return nextId++;
  };
  window.cancelAnimationFrame = (id) => (queue.delete(id) ? undefined : realCancel(id));
  window.__motionClock = {
    start() {
      now = realNow();
      dateOffset = realDate() - now;
      manual = true;
    },
    step(ms) {
      now += ms;
      const callbacks = [...queue.values()];
      queue.clear();
      for (const callback of callbacks) callback(now);
    },
  };
}

// Runs inside the page: plays hinted moves and samples every visible gem each frame.
async function playMoves({ moves, frame }) {
  const game = window.stores().get('game');
  const animator = game.renderer.animator;
  const yieldTask = () => new Promise((resolve) => setTimeout(resolve, 0));
  window.__motionClock.start();
  const played = [];
  for (let move = 0; move < moves; move++) {
    game.computeHintMove();
    const swap = game.hintMove?.swap;
    if (!swap) break;
    const swapped = [swap.aIndex, swap.bIndex].map((index) => animator.indexToGemId[index]);
    const frames = [];
    // A gem resting in the middle of a chained cell is held there by its chain.
    const held = (x, y) => {
      const [col, row] = [x - 0.5, y - 0.5];
      if (Math.abs(col - Math.round(col)) > 0.02 || Math.abs(row - Math.round(row)) > 0.02)
        return false;
      return (
        animator.tiles[Math.round(row) * animator.boardCols + Math.round(col)]?.chainHealth > 0
      );
    };
    const sample = () =>
      frames.push(
        [...animator.gemSprites]
          .filter(([, sprite]) => sprite.visible)
          .map(([id, sprite]) => {
            const [x, y] = [sprite.x / animator.cellSize, sprite.y / animator.cellSize];
            // A gem crossing a starbridge flies above the board until it lands.
            const above = !!sprite.__float || sprite.parentContainer === animator.fxLayer;
            return [id, x, y, sprite.alpha, above, held(x, y)];
          }),
      );
    sample();
    // A hint may double-tap a bonus where it stands rather than swap it.
    if (game.hintMove.activateInPlace) game.activateBonusGem(swap.aIndex);
    else game.resolveSwap(swap.aIndex, swap.bIndex);
    // Run until the move settles, then a few still frames.
    for (let i = 0, still = 0; i < 60 * 15 && still < 6; i++) {
      window.__motionClock.step(frame);
      await yieldTask();
      sample();
      still = game.animationInProgress ? 0 : still + 1;
    }
    played.push({ swapped, frames });
  }
  return played;
}

// Gems drawn on top of each other. The swapped pair crosses on purpose; a fading
// gem is on its way out; gems sink past a rising floatstone, which is drawn in front;
// a gem crossing a starbridge flies over the ones below; gravity lets gems fall past a
// chained gem, so a moving gem may cross a held one.
function overlaps({ swapped, frames }) {
  const found = [];
  frames.forEach((gems, frame) => {
    const before = new Map((frames[frame - 1] ?? []).map((gem) => [gem[0], gem]));
    const moving = ([id, x, y]) => {
      const last = before.get(id);
      return !!last && Math.hypot(x - last[1], y - last[2]) >= REST;
    };
    const solid = gems.filter(([, , , alpha]) => alpha >= 0.9);
    for (let a = 0; a < solid.length; a++)
      for (let b = a + 1; b < solid.length; b++) {
        if (swapped.includes(solid[a][0]) && swapped.includes(solid[b][0])) continue;
        if (solid[a][4] || solid[b][4]) continue;
        if ((solid[a][5] && moving(solid[b])) || (solid[b][5] && moving(solid[a]))) continue;
        const gap = Math.hypot(solid[a][1] - solid[b][1], solid[a][2] - solid[b][2]);
        if (gap < MIN_GAP) found.push({ frame, gems: [solid[a][0], solid[b][0]], gap });
      }
  });
  return found;
}

// A gem that slows to under a fifth of its top speed and then speeds up again before
// reaching the cell it settles in. Gravity accelerates until landing; the bounce after
// landing and rests between cascade steps are fine.
function stutters({ frames }) {
  const tracks = new Map();
  const seen = new Map();
  // Each time a gem comes back into view, its movement starts again (see below).
  const legs = new Map();
  frames.forEach((gems, frame) => {
    for (const [id, x, y, alpha] of gems) {
      const before = seen.get(id);
      seen.set(id, { frame, x, y });
      // A hidden gem (beamed through a portal or still inside the seam) cannot visibly
      // stutter.
      if (alpha < 0.9) continue;
      let leg = legs.get(id) ?? 0;
      const last = tracks.get(`${id}#${leg}`)?.at(-1);
      // Back in view on a portal's exit pad: it drops out of it from rest, a new fall.
      if (last && last.frame !== frame - 1) legs.set(id, ++leg);
      const key = `${id}#${leg}`;
      if (!tracks.has(key)) tracks.set(key, []);
      const track = tracks.get(key);
      const previous = track.at(-1);
      const speed = previous
        ? Math.hypot(x - previous.x, y - previous.y)
        : !leg && before?.frame === frame - 1
          ? // First seen mid-fall, out of a seam or a hole: it comes into view moving.
            Math.hypot(x - before.x, y - before.y)
          : 0;
      track.push({ frame, x, y, speed });
    }
  });
  const found = [];
  for (const [id, track] of tracks) {
    const speed = track.map((point) => point.speed);
    // Split the track into movements separated by rests.
    let start = null;
    for (let i = 0; i <= track.length; i++) {
      const resting =
        i === track.length || speed.slice(i, i + REST_FRAMES).every((value) => value < REST);
      if (start === null && !resting) start = i;
      if (start === null || !resting) continue;
      const end = track[i - 1];
      // It has landed once it reaches its cell, or once it turns back on itself: the
      // bounce of a landing that fell between two frames.
      const turns = (j) =>
        j >= start + 2 &&
        (track[j - 1].x - track[j - 2].x) * (track[j].x - track[j - 1].x) +
          (track[j - 1].y - track[j - 2].y) * (track[j].y - track[j - 1].y) <
          0;
      let arrival = track.findIndex(
        (point, j) =>
          j >= start && (Math.hypot(point.x - end.x, point.y - end.y) < 0.02 || turns(j)),
      );
      if (turns(arrival)) arrival--;
      const approach = speed.slice(start, arrival + 1);
      const peak = Math.max(...approach);
      const fast = approach.findIndex((value) => value >= peak / 2);
      const slow = approach.findIndex((value, j) => j > fast && value < peak / 5);
      const again = approach.findIndex((value, j) => j > slow && value >= peak / 2);
      if (fast >= 0 && slow > 0 && again > 0)
        found.push({ id, frame: track[start + slow].frame, peak, low: approach[slow] });
      start = null;
    }
  }
  return found;
}

(async () => {
  const browser = await chromium.launch({ headless: true, args: SOFTWARE_WEBGL });
  const failures = [];
  try {
    for (const level of LEVELS) {
      const context = await browser.newContext({
        viewport: { width: 412, height: 860 },
        locale: 'en-US',
      });
      context.setDefaultTimeout(60000);
      const trial = typeof level === 'string';
      await context.addInitScript(installClock, trial ? level.length : level);
      // A disposable profile with every earlier level played, so this level is the next
      // one the mine opens. It lives only in this throwaway browser context.
      await context.addInitScript(preparePage, { profile: playedProfile(trial ? 1 : level) });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(origin, { timeout: 180000 });
      const store = `window.stores?.()?.get('game')`;
      // A cold Vite dev server optimises dependencies on the first visit.
      await page.waitForFunction(`!!${store}`, null, { timeout: 180000 });
      const start = trial ? `'${level}', 'prototype'` : `${level}, 'normal'`;
      const current = trial ? `g.prototypeKey === '${level}'` : `g.currentLevelId === ${level}`;
      if (!(await page.evaluate(`${store}.startLevel(${start})`)))
        throw new Error(`${level}: the seeded profile cannot open this level`);
      await page.waitForFunction(`!!${store}.renderer?.animator`);
      await page.waitForFunction(
        `(() => { const g = ${store}; return g.renderer?.animator && !g.animationInProgress && ${current}; })()`,
      );
      // Close the mine guide and start screen.
      for (let i = 0; i < 10 && (await page.evaluate(`${store}.inputPaused`)); i++) {
        await page.keyboard.press('Escape');
        const play = page.locator('button.mine-play-button', { hasText: /^Play$/ });
        if (await play.isVisible().catch(() => false)) await play.click().catch(() => {});
        await page.waitForTimeout(400);
      }
      if (await page.evaluate(`${store}.inputPaused`)) throw new Error(`${level}: board is paused`);
      const moves = await page.evaluate(playMoves, { moves: MOVES, frame: FRAME });
      const frames = moves.reduce((sum, move) => sum + move.frames.length, 0);
      let worstGap = Infinity,
        overlapCount = 0,
        stutterCount = 0;
      moves.forEach((move, index) => {
        for (const overlap of overlaps(move)) {
          worstGap = Math.min(worstGap, overlap.gap);
          overlapCount++;
          failures.push(`${level} move ${index + 1}: gems overlap ${JSON.stringify(overlap)}`);
        }
        for (const stutter of stutters(move)) {
          stutterCount++;
          failures.push(`${level} move ${index + 1}: fall stutters ${JSON.stringify(stutter)}`);
        }
      });
      if (moves.length < MOVES) failures.push(`${level}: only ${moves.length} hinted moves`);
      if (errors.length) failures.push(`${level}: page errors ${errors.join(' | ')}`);
      console.log(
        `level ${level}: ${moves.length} moves, ${frames} frames, ` +
          `${overlapCount} overlapping frames, ${stutterCount} stutters` +
          (worstGap < Infinity ? `, closest gems ${worstGap.toFixed(2)} cells` : ''),
      );
      await context.close();
    }
  } finally {
    await browser.close();
  }
  if (failures.length) {
    console.error(failures.slice(0, 40).join('\n'));
    console.error(`${failures.length} board motion problem(s).`);
    process.exit(1);
  }
  console.log('Board motion: no stutter or stacked gems.');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
