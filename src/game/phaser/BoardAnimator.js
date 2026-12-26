import { spriteRef } from './spriteRefs';
import { t } from '../../i18n';
import { GEM_COLORS } from './SpriteLoader';
import { GEM_TYPES } from '../engine/GemFactory';
import { CORE_CHARGES } from '../engine/ChapterMechanics';
import { gemTexture } from '../../data/gemAppearance';
import { CHAPTERS } from '../../data/campaign';
import { chapterIndexOf } from '../../data/chapters';
import { mineSignalAppearance, mineRelicAppearance } from '../../data/mineThemes';
import { BonusEffects } from './BonusEffects';
import { FloatstoneTrail } from './FloatstoneTrail';
import { StarbridgeView } from './StarbridgeView';
import { BoardJuice, burstCount, clearRipple } from './BoardJuice';
import {
  isCellFixture,
  isGravitySwitch,
  isPlayableCell,
  isPortalPad,
  gravityDestination,
  withPortalPads,
} from '../engine/BoardTopology';
import { isDiagonalLens, isLens, lensGeometry } from '../engine/LensBeams';
import { bridged } from '../engine/Starbridges';
import {
  boardEdges,
  fallDelays,
  fallDuration,
  fallMotion,
  fallRoute,
  PORTAL_SHIMMER,
} from './BoardGeometry';
import { glyphImage } from './TextGlyphs';
import {
  cascadeTier,
  simultaneousMatchCount,
  multiMatchLabel,
  tierCoins,
  MULTI_MATCH_COIN_STEP,
  clearScore,
} from '../engine/MatchRewards';

const MOTION = Object.freeze({ swap: 115, reject: 75, clear: 90, intro: 260 });
const CRACKS = [
  [
    [88, 10],
    [67, 55],
    [87, 75],
    [62, 108],
    [81, 151],
  ],
  [
    [87, 75],
    [123, 65],
    [150, 83],
  ],
  [
    [65, 105],
    [31, 98],
    [10, 113],
  ],
];

// Obstacle art: special casings first, then stone or ice by damage.
export function tileTexture(tile, { damaged = false, frozen = false } = {}) {
  if (tile?.rootKnot) return 'tile-root-knot';
  if (tile?.fossilGroup != null) return tile.bonusOnly ? 'tile-fossil-casing' : 'tile-dust';
  if (tile?.lensOnly) return 'tile-starglass';
  if (tile?.waist != null) return 'tile-cracked-wall';
  if (tile?.phaseSeal) return 'tile-phase-seal';
  if (tile?.bonusOnly) return 'tile-blast-gate';
  if (tile?.type === 'blocker')
    return damaged ? 'block-cracked' : tile.health > 1 ? 'block-reinforced' : 'block-stone';
  return damaged && !frozen ? 'ice-cracked' : 'ice-frost';
}
const hasRelic = (board) => board.some((gem) => gem?.type === 'relic');
const PORTAL_COLORS = [0xffd36e, 0x8ff0ff, 0xff9ad5];
// A floatstone lifts off from this far behind its centre (cells), just inside its edge.
const FLOAT_BASE = 0.36;
const sameTile = (a, b) => {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};

export class BoardAnimator {
  constructor({
    scene,
    boardContainer,
    backgroundLayer,
    tileLayer,
    gemLayer,
    fxLayer,
    textures,
    particles,
    audio,
    settings,
    onImpact,
    onBanner,
    onActivity,
  }) {
    Object.assign(this, {
      scene,
      boardContainer,
      backgroundLayer,
      tileLayer,
      gemLayer,
      fxLayer,
      textures,
      particles,
      audio,
      settings,
      onImpact,
      onBanner,
      onActivity,
    });
    this.bonuses = new BonusEffects(this);
    this.floatTrail = new FloatstoneTrail(this);
    this.juice = new BoardJuice(this);
    this.bridges = new StarbridgeView(this);
    this.iceSprites = new Map();
    this.fossilSprites = new Map();
    this.fixtureSprites = new Map();
    this.tileOverlays = new Map();
    this.gemSprites = new Map();
    this.cellHighlights = new Map();
    this.indexToGemId = [];
    this.tiles = [];
    // Relic exits stay marked only while a relic is still on its way.
    this.relicsLeft = true;
    this.markers = new Map();
    this.effects = new Set();
    this.pending = new Set();
    // Cleared gems return here and are reused by refills instead of being recreated.
    this.gemPool = [];
    this.generation = 0;
    this.cellSize = 0;
    this.boardCols = 0;
    this.boardRows = 0;
  }

  get reducedMotion() {
    return this.settings?.reducedMotion ?? false;
  }
  // The level's own theme when the store names one. A board on trial is numbered past the
  // campaign, so its chapter cannot be looked up from its id.
  get theme() {
    if (this.levelTheme) return this.levelTheme;
    const level = this.levelId ?? 1;
    if (this.themeLevel !== level) {
      this.themeLevel = level;
      this.themeId = CHAPTERS[chapterIndexOf(level)]?.theme;
    }
    return this.themeId;
  }
  setAudioManager(audio) {
    this.audio = audio;
  }

  // Something on the board is about to change; a sleeping game loop must draw it.
  touch() {
    this.onActivity?.();
  }

  // Whether any motion still needs frames (see BoardLoop).
  isAnimating() {
    // Read the live tween list: `getTweens()` copies it, and this runs on every frame.
    if (this.pending.size || this.scene?.tweens?.tweens?.length) return true;
    if (this.particles?.alive?.() || this.scene?.cameras?.main?.shakeEffect?.isRunning) return true;
    for (const sprite of this.gemSprites.values()) if (sprite.anims?.isPlaying) return true;
    return false;
  }

  // Cancellation settles all pending promises, including when a level is exited mid-fall.
  clear() {
    this.touch();
    this.generation++;
    for (const cancel of [...this.pending]) cancel();
    this.clearMarkers();
    this.gemSprites.forEach((sprite) => sprite.destroy());
    this.gemSprites.clear();
    this.gemPool.forEach((sprite) => sprite.destroy());
    this.gemPool = [];
    this.indexToGemId = [];
    this.backgroundLayer?.removeAll?.(true);
    this.tileLayer?.removeAll?.(true);
    this.tileOverlays.clear();
    this.cellHighlights.clear();
    this.iceSprites.clear();
    this.fossilSprites.clear();
    this.fixtureSprites.clear();
    this.bridges.clear();
    this.rootLinks = null;
    this.rootLinksKey = '';
    this.boardOutline = null;
    this.boardOutlineKey = '';
    this.effects.forEach((effect) => effect.destroy());
    this.effects.clear();
    this.floatTrail.clear();
    this.particles?.clear?.();
    this.scene?.cameras?.main?.resetFX();
  }
  destroy() {
    this.clear();
  }

  tween(targets, config) {
    if (!this.scene?.tweens) return Promise.resolve();
    this.touch();
    return new Promise((resolve) => {
      let tween;
      const finish = () => {
        this.pending.delete(cancel);
        resolve();
      };
      const cancel = () => {
        tween?.remove();
        finish();
      };
      this.pending.add(cancel);
      tween = this.scene.tweens.add({ targets, ...config, onComplete: finish, onStop: finish });
    });
  }

  position(index) {
    return {
      x: ((index % this.boardCols) + 0.5) * this.cellSize,
      y: (Math.floor(index / this.boardCols) + 0.5) * this.cellSize,
    };
  }

  setLayout({ boardCols, boardRows, cellSize }) {
    this.touch();
    const changed =
      boardCols !== this.boardCols || boardRows !== this.boardRows || cellSize !== this.cellSize;
    Object.assign(this, { boardCols, boardRows, cellSize });
    if (!changed || !this.scene?.add) return;
    this.drawCells();
    this.indexToGemId.forEach((id, index) => {
      const sprite = this.gemSprites.get(id);
      if (sprite) {
        const p = this.position(index);
        sprite.setPosition(p.x, p.y).setDisplaySize(cellSize * 0.88, cellSize * 0.88);
      }
    });
    for (const [key, { indices, color }] of [...this.markers])
      key === 'hint' ? this.showHintMove(indices) : this.showMarkers(key, indices, color);
  }

  reset(board, layout) {
    this.clear();
    Object.assign(this, {
      boardCols: layout.boardCols,
      boardRows: layout.boardRows,
      cellSize: layout.cellSize,
    });
    if (!this.scene?.add) return;
    this.relicsLeft = hasRelic(board);
    this.drawCells();
    this.syncToBoard(board);
  }

  createGem(gem, index) {
    const p = this.position(index);
    let sprite = this.gemPool.pop();
    if (sprite) {
      sprite.setActive(true).setVisible(true).setPosition(p.x, p.y).setAlpha(1).setAngle(0);
    } else {
      const texture = this.textures[gem.type] ?? this.textures.ruby;
      sprite = this.scene.add.sprite(p.x, p.y, texture.key, texture.frame);
      this.gemLayer.add(sprite);
    }
    this.configureGem(sprite, gem.type, gem.float);
    this.gemSprites.set(gem.id, sprite);
    return sprite;
  }

  // A cleared gem keeps its place in the gem layer, hidden, until a refill needs it.
  releaseGem(id) {
    const sprite = this.gemSprites.get(id);
    if (!sprite) return;
    this.gemSprites.delete(id);
    if (!sprite.setActive || this.gemPool.length >= this.boardCols * this.boardRows) {
      sprite.destroy();
      return;
    }
    this.scene?.tweens?.killTweensOf?.(sprite);
    sprite.anims?.stop();
    sprite.setActive(false).setVisible(false);
    this.gemPool.push(sprite);
  }

  configureGem(sprite, type, float = false) {
    this.touch();
    const texture = GEM_TYPES.includes(type)
      ? spriteRef(gemTexture(type, this.levelId), this.scene?.textures)
      : type === 'relic' && float
        ? spriteRef('gem-floatstone', this.scene?.textures)
        : type === 'relic' && mineRelicAppearance(this.theme).texture !== 'gem-relic'
          ? spriteRef(mineRelicAppearance(this.theme).texture, this.scene?.textures)
          : (this.textures[type] ?? this.textures.ruby);
    sprite.anims?.stop();
    sprite.setTexture(texture.key, texture.frame);
    sprite.__gemType = type;
    sprite.__float = !!float;
    // Gems sink past a rising floatstone; keep the floatstone in front as they cross.
    if (float) this.gemLayer?.bringToTop?.(sprite);
    if (texture.animation && !this.reducedMotion) sprite.play(texture.animation);
    sprite.setDisplaySize(this.cellSize * 0.88, this.cellSize * 0.88);
  }

  syncBonusMotion() {
    const hint = this.markers.get('hint');
    if (hint) this.showHintMove(hint.indices);
    this.gemSprites.forEach((sprite) => {
      if (this.textures[sprite.__gemType]?.animation)
        this.configureGem(sprite, sprite.__gemType, sprite.__float);
    });
  }

  syncToBoard(board) {
    if (!this.scene?.add) return;
    this.touch();
    const seen = new Set();
    this.indexToGemId = board.map((gem, index) => {
      if (!gem) return null;
      seen.add(gem.id);
      const sprite = this.gemSprites.get(gem.id) ?? this.createGem(gem, index);
      const p = this.position(index);
      sprite
        .setPosition(p.x, p.y)
        .setAlpha(1)
        .setDisplaySize(this.cellSize * 0.88, this.cellSize * 0.88);
      if (sprite.__gemType !== gem.type || sprite.__float !== !!gem.float) {
        this.configureGem(sprite, gem.type, gem.float);
      }
      return gem.id;
    });
    for (const id of [...this.gemSprites.keys()]) if (!seen.has(id)) this.releaseGem(id);
    this.trackRelics(hasRelic(board));
  }

  // Every relic starts on the board, so the exits are done once none is left.
  trackRelics(relicsLeft) {
    if (relicsLeft === this.relicsLeft) return;
    this.relicsLeft = relicsLeft;
    this.drawCells(this.tiles.flatMap((tile, index) => (tile?.exit ? [index] : [])));
  }

  async playIntroCascade() {
    if (!this.scene?.add || this.reducedMotion) return;
    await Promise.all(
      this.indexToGemId.map((id, index) => {
        const sprite = this.gemSprites.get(id);
        if (!sprite) return;
        const p = this.position(index);
        const { lift, delay } = this.juice.introStart(index);
        sprite.y -= lift;
        sprite.alpha = 0;
        this.juice.land(sprite, MOTION.intro + delay * 2.75, 2);
        return this.tween(sprite, {
          y: p.y,
          alpha: { from: 0, to: 1 },
          delay,
          duration: MOTION.intro,
          ease: 'Bounce.easeOut',
        });
      }),
    );
  }

  async animateSwap({ aIndex, bIndex }) {
    const generation = this.generation;
    const a = this.gemSprites.get(this.indexToGemId[aIndex]);
    const b = this.gemSprites.get(this.indexToGemId[bIndex]);
    if (!a || !b) return;
    if (bridged(this.tiles, aIndex, bIndex)) await this.bridges.cross(aIndex, bIndex, a, b);
    else {
      this.juice.swap(a, b, MOTION.swap);
      await Promise.all([
        this.tween(a, { ...this.position(bIndex), duration: MOTION.swap, ease: 'Back.easeOut' }),
        this.tween(b, { ...this.position(aIndex), duration: MOTION.swap, ease: 'Back.easeOut' }),
      ]);
    }
    if (generation !== this.generation) return;
    [this.indexToGemId[aIndex], this.indexToGemId[bIndex]] = [
      this.indexToGemId[bIndex],
      this.indexToGemId[aIndex],
    ];
  }

  async animateInvalidSwap({ aIndex, bIndex }) {
    const a = this.gemSprites.get(this.indexToGemId[aIndex]);
    const b = this.gemSprites.get(this.indexToGemId[bIndex]);
    if (!a || !b) return;
    this.juice.refuse([a, b], MOTION.reject * 2);
    await Promise.all([
      this.tween(a, {
        ...this.position(bIndex),
        duration: MOTION.reject,
        yoyo: true,
        ease: 'Sine.easeInOut',
      }),
      this.tween(b, {
        ...this.position(aIndex),
        duration: MOTION.reject,
        yoyo: true,
        ease: 'Sine.easeInOut',
      }),
    ]);
  }

  async animateShuffle(board) {
    const generation = this.generation;
    this.bonuses.shuffle();
    const sprites = [...this.gemSprites.values()];
    await this.tween(sprites, { alpha: 0.15, duration: 100 });
    if (generation !== this.generation) return;
    this.syncToBoard(board);
    sprites.forEach((sprite) => sprite.setAlpha(0.15));
    await this.tween(sprites, { alpha: 1, duration: 150 });
  }

  async playSteps(steps) {
    if (!this.scene?.add) return;
    const generation = this.generation;
    for (let i = 0; i < steps.length; i++) {
      if (generation !== this.generation) return;
      const step = steps[i];
      if (step.cleared?.length) {
        const combo = cascadeTier(step, i);
        this.audio?.playMatch?.({ comboCount: combo });
        if (combo > 1) this.celebrate(combo);
        this.juice.rumble(combo);
        this.juice.score(clearScore(step, i), step.cleared, combo);
        const matchCount = simultaneousMatchCount(step);
        if (matchCount >= 2) {
          this.onBanner?.({
            kind: 'multi-match',
            label: multiMatchLabel(matchCount),
            color: '#8bf7ff',
            count: matchCount,
            coins: tierCoins(matchCount, MULTI_MATCH_COIN_STEP),
          });
          this.audio?.playArcadeCue?.('reward', Math.min(matchCount, 5));
        }
      }
      await this.bonuses.play(step);
      if (step.phaseShifts?.length) await this.playPhaseShifts(step.phaseShifts);
      await this.playSporeBursts(step.sporeBursts ?? []);
      if (step.traceCopies?.length) await this.playTraceCopies(step.traceCopies);
      if (step.lensBeams?.length) await this.playLensBeams(step.lensBeams);
      if (generation !== this.generation) return;
      // A floatstone this step sets moving lights up its route as the match clears.
      for (const { gem, path } of step.drops ?? [])
        if (gem?.float && path)
          this.floatTrail.prepare(
            this.gemSprites.get(gem.id),
            fallRoute(withPortalPads(this.tiles, path), this.boardCols),
          );
      await this.clearGems(step.cleared, step.bonusFusion, cascadeTier(step, i));
      if (generation !== this.generation) return;
      if (step.collectedRelics?.length) {
        await this.clearGems(step.collectedRelics.map(({ index }) => index));
        if (generation !== this.generation) return;
        this.trackRelics(
          [...this.gemSprites.values()].some(({ __gemType }) => __gemType === 'relic'),
        );
        this.bonuses.callout(
          t(
            step.collectedRelics.every(({ gem }) => gem?.float)
              ? 'FLOATSTONE RAISED!'
              : mineRelicAppearance(this.theme).id === 'pearl'
                ? 'PEARL DELIVERED!'
                : mineRelicAppearance(this.theme).id === 'moon-gem'
                  ? 'MOON GEM DELIVERED!'
                  : 'RELIC FOUND!',
          ),
          this.position(step.collectedRelics[0].index),
          0xffdf7a,
        );
      }
      for (const update of step.tileUpdates ?? []) {
        const tile = this.tiles[update.index];
        if (tile) {
          if (tile.health > (update.health ?? tile.health)) {
            const p = this.position(update.index);
            if (tile.bonusOnly) this.particles?.emitBurst?.(p, 0xda9747, update.health ? 8 : 14);
            else if (!tile.rootKnot && tile.fossilGroup == null)
              this.particles?.emitIce?.(p, update.health === 0 ? 8 : 4);
            if (update.health === 0 && !this.reducedMotion) {
              const ref = spriteRef(
                tileTexture(tile, { damaged: true, frozen: false }),
                this.scene.textures,
              );
              const chip = this.scene.add
                .image(p.x, p.y, ref.key, ref.frame)
                .setDisplaySize(this.cellSize - 3, this.cellSize - 3);
              this.effect(chip, {
                scaleX: chip.scaleX * 1.18,
                scaleY: chip.scaleY * 1.18,
                alpha: 0,
                duration: 180,
                ease: 'Quad.easeOut',
              });
            }
          }
          Object.assign(tile, update);
        }
      }
      // A breakthrough reshapes the board, so its outline is redrawn too.
      this.drawCells(
        step.breakthroughs?.length ? undefined : (step.tileUpdates ?? []).map(({ index }) => index),
      );
      if (step.bridgeCharges?.length) {
        await this.bridges.charge(step.bridgeCharges);
        if (generation !== this.generation) return;
      }
      if (step.gravityFlip) {
        this.bonuses.callout(
          t(step.gravityFlip.up ? 'GRAVITY UP!' : 'GRAVITY DOWN!'),
          this.position(step.gravityFlip.index),
          0xc9b8ff,
        );
        this.onImpact?.({ color: '#c9b8ff', type: 'gravity' });
      }
      for (const chamber of step.breakthroughs ?? [])
        this.bonuses.callout(
          t('BREAKTHROUGH!'),
          this.position(this.tiles.findIndex((tile) => tile?.chamber === chamber)),
          0xffe7a8,
        );
      for (const fossil of step.collectedFossils ?? [])
        this.bonuses.callout(t('FOSSIL FOUND!'), this.position(fossil.indices[0]), 0xecd39b);
      const reveals = [];
      for (const { index, gem } of step.bonuses ?? []) {
        this.releaseGem(this.indexToGemId[index]);
        this.createGem(gem, index);
        this.indexToGemId[index] = gem.id;
        reveals.push(this.bonuses.created(gem, index));
        this.audio?.playBonusAppears?.();
      }
      // Finish the match's earned-bonus reveal before gravity or the next activation.
      await Promise.all(reveals);
      if (generation !== this.generation) return;
      // Drop existing gems and fill empty cells in the same phase.
      const falls = [];
      // Shaped-board falls start together; see fallTogether.
      const routed = [];
      for (const { from, gem } of step.drops)
        if (this.indexToGemId[from] === gem.id) this.indexToGemId[from] = null;
      for (const { from, to, gem, path, rise } of step.drops) {
        const sprite = this.gemSprites.get(gem.id);
        this.indexToGemId[to] = gem.id;
        if (!sprite) continue;
        if (path)
          routed.push({
            sprite,
            route: fallRoute(withPortalPads(this.tiles, path), this.boardCols),
            rise,
            passes: !!gem.float,
          });
        else falls.push(this.fall(sprite, to, Math.ceil((to - from) / this.boardCols)));
      }
      const columnCounts = new Map();
      for (const { index, path, appear } of step.spawns)
        if (!path && !appear)
          columnCounts.set(
            index % this.boardCols,
            (columnCounts.get(index % this.boardCols) ?? 0) + 1,
          );
      // Shaped-board refills queue above their entry cell one cell apart, deepest first,
      // as a rectangular column does, so they never start stacked on each other.
      const queued = new Map();
      for (const { index, gem, path, rise, frame, appear } of step.spawns) {
        const sprite = this.createGem(gem, index);
        this.indexToGemId[index] = gem.id;
        // A chained gem in a chamber just broken into fades in under its chain.
        if (appear) {
          if (!this.reducedMotion) {
            sprite.setAlpha(0);
            falls.push(this.tween(sprite, { alpha: 1, duration: 220, ease: 'Quad.easeOut' }));
          }
          continue;
        }
        if (path) {
          const lead = (queued.get(path[0]) ?? 0) + 1;
          queued.set(path[0], lead);
          routed.push({
            sprite,
            route: fallRoute(withPortalPads(this.tiles, path), this.boardCols, lead, rise),
            rise,
            frame: this.refillFrame(path[0], lead, rise, frame),
          });
          continue;
        }
        const distance = columnCounts.get(index % this.boardCols);
        sprite.y -= distance * this.cellSize;
        falls.push(this.fall(sprite, index, distance));
      }
      falls.push(...this.fallTogether(routed));
      await Promise.all(falls);
    }
  }

  fallDuration(distance) {
    return this.reducedMotion ? 90 : fallDuration(distance);
  }

  fall(sprite, index, distance) {
    const duration = this.fallDuration(distance);
    this.juice.land(sprite, duration, distance);
    return this.tween(sprite, { ...this.position(index), duration, ease: 'Bounce.easeOut' });
  }

  // A refill queues above its entry cell. Below a wall or a hole shallower than the
  // queue, that reaches back over the board's own cells: the refill stays hidden there
  // and comes into view out of the hole, as one entering at a twin-gravity seam does.
  refillFrame(entry, lead, rise, frame) {
    const col = entry % this.boardCols,
      row = Math.floor(entry / this.boardCols),
      side = rise ? 1 : -1;
    let covered = null;
    for (let step = 1; step <= lead && covered === null; step++) {
      const over = row + side * step;
      if (over < 0 || over >= this.boardRows) break;
      const tile = this.tiles[over * this.boardCols + col];
      // A moon lock, dial or portal pad fills its cell, so a refill below one stays
      // hidden there.
      if (isPlayableCell(tile) || isCellFixture(tile)) covered = over;
    }
    if (covered === null) return frame;
    const [start, end] = frame ?? [-Infinity, Infinity];
    return rise ? [start, Math.min(end, covered)] : [Math.max(start, covered + 1), end];
  }

  // Shaped-board falls all start at once, except that a gem waits behind the deeper gem
  // it would otherwise run into where their routes merge (see fallDelays).
  fallTogether(falls) {
    const delays =
      this.reducedMotion || falls.length < 2
        ? []
        : fallDelays(
            falls.map(({ route, rise, frame, passes }) => {
              const motion = fallMotion(route, { rise, frame, float: passes });
              return { route, duration: motion.duration, motion, passes };
            }),
          );
    return falls.map(({ sprite, route, rise, frame, passes }, index) =>
      this.fallAlong(sprite, route, { rise, frame, float: passes, delay: delays[index] ?? 0 }),
    );
  }

  // A shaped-board fall is one tween through every cell of its route, eased like a
  // straight fall, so gems flow around bends instead of pausing at each one. A floatstone
  // (`float`) glides along its own buoyant curve and lights up its route as it goes.
  fallAlong(sprite, route, { rise = false, frame = null, float = false, delay = 0 } = {}) {
    const pixels = (cells) => (cells + 0.5) * this.cellSize;
    const motion = fallMotion(route, { rise, frame, float });
    const end = route.at(-1);
    if (this.reducedMotion) {
      if (float) this.floatTrail.showPath(sprite, route);
      // Through a portal, it simply drops out of the exit pad.
      sprite.setPosition(pixels(motion.dropsFrom.col), pixels(motion.dropsFrom.row));
      return this.tween(sprite, {
        x: pixels(end.col),
        y: pixels(end.row),
        duration: this.fallDuration(),
      });
    }
    const duration = motion.duration;
    const generation = this.generation;
    // The wait is part of the tween: a Phaser delay only ends on a frame boundary, and
    // gems waiting behind one another must keep to the planned time exactly.
    const total = delay + duration;
    let beam = null;
    const place = () => {
      const point = motion(Math.max(0, sprite.fallProgress * total - delay) / duration);
      sprite.setPosition(pixels(point.col), pixels(point.row));
      if (motion.hides) sprite.setAlpha(point.hidden ? 0 : point.alpha);
      if (point.beam !== beam) {
        beam = point.beam;
        if (beam) this.portalShimmer(sprite, point, beam);
      }
    };
    // Phaser skips tween properties that start with an underscore.
    sprite.fallProgress = 0;
    place();
    if (float) this.floatTrail.play(sprite, route, motion, delay);
    return this.tween(sprite, {
      fallProgress: 1,
      duration: total,
      ease: 'Linear',
      onUpdate: place,
    }).then(() => {
      // A routed gem settles into its cell as a straight fall does.
      if (!float && generation === this.generation) this.juice.land(sprite, 0, route.length - 1);
    });
  }

  // A floatstone setting off from `cell` towards `heading` (one step of its route) lifts off
  // with a soft flash, a flat ring of light spreading from its base and a puff of warm
  // sparks blown out behind it, so one sinking under upturned gravity blows upwards.
  liftOff({ col, row }, heading) {
    if (this.reducedMotion || !this.scene?.add || !this.fxLayer) return;
    const length = Math.hypot(heading.col, heading.row) || 1;
    const dirCol = heading.col / length,
      dirRow = heading.row / length;
    const x = (col + 0.5 - dirCol * FLOAT_BASE) * this.cellSize;
    const y = (row + 0.5 - dirRow * FLOAT_BASE) * this.cellSize;
    this.particles?.emitLiftOff?.({ x, y }, (Math.atan2(-dirRow, -dirCol) * 180) / Math.PI);
    // Turned this way, an upright texture lies across the heading.
    const across = Math.atan2(dirCol, -dirRow) + Math.PI / 2;
    const flash = this.scene.add
      .image(x, y, 'portal-beam')
      .setRotation(across)
      .setDisplaySize(this.cellSize * 0.5, this.cellSize * 0.9)
      .setTint(0xffc45a)
      .setBlendMode('ADD');
    this.effect(flash, {
      scaleY: flash.scaleY * 1.6,
      alpha: 0,
      duration: 260,
      ease: 'Quad.easeOut',
    });
    const ring = this.scene.add
      .circle(x, y, this.cellSize * 0.36, 0xffd36e, 0)
      .setStrokeStyle(Math.max(3, this.cellSize * 0.08), 0xffd36e)
      .setRotation(across - Math.PI / 2)
      .setBlendMode('ADD')
      .setScale(0.35, 0.35 * 0.38);
    this.effect(ring, {
      scaleX: 1.15,
      scaleY: 1.15 * 0.38,
      alpha: 0,
      duration: 300,
      ease: 'Cubic.easeOut',
    });
  }

  // A gem beamed through a portal dissolves into a column of light and sparkles on the
  // entrance pad (`out`), then forms out of one on the exit pad (`in`).
  portalShimmer(sprite, { col, row }, beam) {
    if (this.reducedMotion || !this.scene?.add) return;
    const pair = this.tiles[row * this.boardCols + col]?.portalPair ?? 0;
    const color = PORTAL_COLORS[pair % PORTAL_COLORS.length];
    const x = (col + 0.5) * this.cellSize,
      y = (row + 0.5) * this.cellSize;
    const half = PORTAL_SHIMMER / 2;
    const light = this.scene.add
      .image(x, y, 'portal-beam')
      .setDisplaySize(this.cellSize * 0.9, this.cellSize * 1.5)
      .setTint(color)
      .setBlendMode('ADD')
      .setAlpha(0);
    const width = light.scaleX;
    light.scaleX *= 0.3;
    this.effect(light, {
      alpha: { value: 0.9, duration: half, yoyo: true, ease: 'Sine.easeInOut' },
      scaleX: { value: width, duration: half, yoyo: true, ease: 'Sine.easeOut' },
    });
    // The gem's own outline glows white as it goes, narrowing into the beam, and widens
    // out of it as it arrives.
    const ghost = this.scene.add
      .image(x, y, sprite.texture.key, sprite.frame.name)
      .setDisplaySize(sprite.displayWidth, sprite.displayHeight)
      .setTintFill(0xffffff)
      .setBlendMode('ADD')
      .setAlpha(0);
    const scaleX = ghost.scaleX;
    if (beam === 'in') ghost.scaleX *= 0.15;
    this.effect(ghost, {
      alpha: { value: 0.9, duration: half, yoyo: true, ease: 'Sine.easeInOut' },
      scaleX: {
        value: beam === 'out' ? scaleX * 0.15 : scaleX,
        duration: PORTAL_SHIMMER,
        ease: beam === 'out' ? 'Quad.easeIn' : 'Quad.easeOut',
      },
    });
    this.particles?.emitShimmer?.(
      { x, y },
      { color, width: this.cellSize * 0.62, height: this.cellSize * 1.25 },
    );
  }

  // A lens mirror sits on an edge void: a silver mirror turns a beam square, a gold
  // prism sends it diagonally. Both are drawn at their real angle with an arrow out.
  drawLens(index) {
    const tile = this.tiles[index];
    const { angle, out } = lensGeometry(index, tile.lens, this.boardCols, this.boardRows);
    const p = this.position(index);
    const size = this.cellSize * 0.86;
    const lens = this.scene.add.container(p.x, p.y);
    const ref = spriteRef(
      isDiagonalLens(tile) ? 'tile-lens-prism' : 'tile-lens-mirror',
      this.scene.textures,
    );
    lens.add(
      this.scene.add.image(0, 0, ref.key, ref.frame).setDisplaySize(size, size).setAngle(angle),
    );
    const arrow = this.scene.add.graphics();
    const tip = { x: out[0] * size * 0.48, y: out[1] * size * 0.48 };
    const side = { x: -out[1] * size * 0.12, y: out[0] * size * 0.12 };
    const back = { x: tip.x - out[0] * size * 0.2, y: tip.y - out[1] * size * 0.2 };
    arrow.lineStyle(
      Math.max(2, this.cellSize * 0.06),
      isDiagonalLens(tile) ? 0xffd36e : 0xe8f4ff,
      1,
    );
    arrow
      .beginPath()
      .moveTo(back.x + side.x, back.y + side.y)
      .lineTo(tip.x, tip.y)
      .lineTo(back.x - side.x, back.y - side.y)
      .strokePath();
    lens.add(arrow);
    this.tileLayer.add(lens);
    this.fixtureSprites.set(index, lens);
  }

  // Each gem on a phase seal shrinks, takes its new colour and pops back.
  async playPhaseShifts(shifts) {
    const generation = this.generation;
    await Promise.all(
      shifts.map(async ({ index, gem }) => {
        const sprite = this.gemSprites.get(gem.id);
        if (!sprite) return;
        const size = this.cellSize * 0.88;
        if (this.reducedMotion) {
          this.configureGem(sprite, gem.type);
          return;
        }
        await this.tween(sprite, {
          displayWidth: size * 0.2,
          displayHeight: size * 0.2,
          duration: 110,
        });
        // Leaving the level (or a renderer reset) destroys the sprite mid-shrink.
        if (generation !== this.generation) return;
        this.configureGem(sprite, gem.type);
        sprite.setDisplaySize(size * 0.2, size * 0.2);
        this.particles?.emitBurst(this.position(index), GEM_COLORS[gem.type], 6);
        await this.tween(sprite, {
          displayWidth: size,
          displayHeight: size,
          duration: 160,
          ease: 'Back.easeOut',
        });
      }),
    );
  }

  // A moon lock or dial fills its cell; a dial's arrow shows which way things fall.
  drawGravitySwitch(index) {
    const tile = this.tiles[index];
    const p = this.position(index);
    const size = this.cellSize - 3;
    const fixture = this.scene.add.container(p.x, p.y);
    const ref = spriteRef(`tile-moon-${tile.gravitySwitch}`, this.scene.textures);
    fixture.add(this.scene.add.image(0, 0, ref.key, ref.frame).setDisplaySize(size, size));
    if (tile.gravitySwitch === 'dial')
      fixture.add(
        glyphImage(this.scene, 0, size * 0.02, tile.fall === 'up' ? '↑' : '↓', {
          fontFamily: 'Arial, sans-serif',
          fontStyle: 'bold',
          fontSize: `${Math.max(18, size * 0.42)}px`,
          color: '#fff6d8',
          stroke: '#1e2340',
          strokeThickness: 4,
        }).setOrigin(0.5),
      );
    this.tileLayer.add(fixture);
    this.fixtureSprites.set(index, fixture);
  }

  // Paired portal pads look alike and share a color. A gem beamed between them is drawn
  // over the pads, so they sit behind the gems.
  drawPortalPad(index) {
    const p = this.position(index);
    const ref = spriteRef('tile-portal', this.scene.textures);
    const pad = this.scene.add
      .image(p.x, p.y, ref.key, ref.frame)
      .setDisplaySize(this.cellSize - 3, this.cellSize - 3)
      .setTint(PORTAL_COLORS[(this.tiles[index].portalPair ?? 0) % PORTAL_COLORS.length]);
    this.backgroundLayer.add(pad);
    this.fixtureSprites.set(index, pad);
  }

  // Unbroken chamber rock behind a cracked wall, dimmed so it reads as off the board.
  drawSealed(index) {
    const p = this.position(index);
    const ref = spriteRef('tile-sealed-rock', this.scene.textures);
    const rock = this.scene.add
      .image(p.x, p.y, ref.key, ref.frame)
      .setDisplaySize(this.cellSize - 3, this.cellSize - 3)
      .setAlpha(0.8);
    this.backgroundLayer.add(rock);
    this.fixtureSprites.set(index, rock);
  }

  async playLensBeams(beams) {
    await Promise.all(
      beams
        .filter(({ cells }) => cells.length)
        .map(({ lens, cells }) => {
          const from = this.position(lens),
            to = this.position(cells.at(-1));
          const diagonal = isDiagonalLens(this.tiles[lens]);
          const beam = this.scene.add
            .rectangle(
              (from.x + to.x) / 2,
              (from.y + to.y) / 2,
              Math.hypot(to.x - from.x, to.y - from.y) + this.cellSize * 0.5,
              this.cellSize * 0.16,
              diagonal ? 0xffd36e : 0xe8f4ff,
              0.9,
            )
            .setAngle((Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI);
          return this.effect(beam, {
            alpha: 0,
            duration: this.reducedMotion ? 90 : 260,
            ease: 'Quad.easeOut',
          });
        }),
    );
  }

  async playTraceCopies(copies) {
    await Promise.all(
      copies.flatMap(({ from, to, targets }) => {
        const origin = this.position(from),
          destination = this.position(to);
        const stamp = this.scene.add
          .rectangle(origin.x, origin.y, this.cellSize * 0.55, this.cellSize * 0.55, 0xa9eaff, 0.65)
          .setAngle(45);
        const flight = this.effect(stamp, {
          x: destination.x,
          y: destination.y,
          alpha: 0,
          duration: this.reducedMotion ? 90 : 340,
          ease: 'Cubic.easeInOut',
        });
        const marks = targets.map((index) => {
          const p = this.position(index);
          const mark = this.scene.add
            .rectangle(p.x, p.y, this.cellSize * 0.7, this.cellSize * 0.7, 0xa9eaff, 0.18)
            .setStrokeStyle(2, 0xd5f6ff, 1)
            .setAngle(45);
          return this.effect(mark, { alpha: 0, duration: this.reducedMotion ? 90 : 400 });
        });
        return [flight, ...marks];
      }),
    );
  }

  async playSporeBursts(bursts) {
    await Promise.all(
      bursts.map(({ index, axis, targets }) => {
        const p = this.position(index);
        const points = (targets?.length ? targets : [index]).map((target) => this.position(target));
        const horizontal = axis === 'row';
        const low = Math.min(...points.map((point) => (horizontal ? point.x : point.y)));
        const high = Math.max(...points.map((point) => (horizontal ? point.x : point.y)));
        const beam = this.scene.add.rectangle(
          horizontal ? (low + high) / 2 : p.x,
          horizontal ? p.y : (low + high) / 2,
          horizontal ? high - low + this.cellSize * 0.7 : this.cellSize * 0.16,
          horizontal ? this.cellSize * 0.16 : high - low + this.cellSize * 0.7,
          0x9cffe0,
          0.85,
        );
        return this.effect(beam, {
          alpha: 0,
          duration: this.reducedMotion ? 90 : 240,
          ease: 'Quad.easeOut',
        });
      }),
    );
  }

  async clearGems(indices, fusion, combo = 1) {
    const generation = this.generation;
    const detonate = fusion && !this.reducedMotion;
    const origins = detonate ? fusion.pair.map(({ index }) => this.position(index)) : [];
    const center = detonate
      ? { x: (origins[0].x + origins[1].x) / 2, y: (origins[0].y + origins[1].y) / 2 }
      : null;
    const entries = indices.map((index) => ({
      index,
      id: this.indexToGemId[index],
      sprite: this.gemSprites.get(this.indexToGemId[index]),
    }));
    // An ordinary match pops gem by gem; a detonation keeps its own outward timing.
    const ripple = detonate || this.reducedMotion ? [] : clearRipple(entries.length);
    await Promise.all(
      entries.map(({ sprite, index }, order) => {
        if (!sprite) return;
        const p = this.position(index);
        const dx = detonate ? p.x - center.x : 0,
          dy = detonate ? p.y - center.y : 0;
        const distance = Math.max(1, Math.hypot(dx, dy));
        const pop = () => {
          this.particles?.emitBurst(p, GEM_COLORS[sprite.__gemType], burstCount(combo));
          if (ripple.length && entries.length <= 12) this.juice.flash(p);
        };
        if (!detonate && !ripple[order]) pop();
        return this.tween(sprite, {
          ...(!detonate && ripple[order] ? { delay: ripple[order], onStart: pop } : {}),
          ...(detonate
            ? {
                x: p.x + (dx / distance) * this.cellSize * 1.8,
                y: p.y + (dy / distance) * this.cellSize * 1.8,
                angle: index % 2 ? 100 : -100,
                delay: Math.min(180, (distance / this.cellSize) * 28),
                onStart: () => this.particles?.emitBurst(p, GEM_COLORS[sprite.__gemType], 12),
              }
            : {}),
          scaleX: sprite.scaleX * (detonate ? 0.2 : 1.25),
          scaleY: sprite.scaleY * (detonate ? 0.2 : 1.25),
          alpha: 0,
          duration: this.reducedMotion ? 45 : detonate ? 230 : MOTION.clear,
          ease: 'Quad.easeOut',
        });
      }),
    );
    if (generation !== this.generation) return;
    entries.forEach(({ id, index }) => {
      this.releaseGem(id);
      this.indexToGemId[index] = null;
    });
  }

  async effect(object, config) {
    // Simultaneous special chains have a fixed cosmetic budget.
    if (this.effects.size >= 160) {
      object.destroy();
      return;
    }
    this.effects.add(object);
    this.fxLayer.add(object);
    const generation = this.generation;
    await this.tween(object, config);
    if (generation !== this.generation) return;
    object.destroy();
    this.effects.delete(object);
  }

  ring(p, color, radius) {
    if (this.reducedMotion) return;
    const ring = this.scene.add
      .circle(p.x, p.y, radius, color, 0)
      .setStrokeStyle(2, color)
      .setScale(0.2)
      .setBlendMode('ADD');
    this.effect(ring, { scale: 1, alpha: 0, duration: 360, ease: 'Cubic.easeOut' });
  }

  celebrate(combo) {
    if (this.reducedMotion) return;
    const p = { x: (this.boardCols * this.cellSize) / 2, y: this.boardRows * this.cellSize * 0.4 };
    const label =
      combo >= 7
        ? 'UNSTOPPABLE!'
        : combo >= 5
          ? 'MEGA CASCADE!'
          : combo >= 3
            ? 'SUPER COMBO!'
            : 'DOUBLE!';
    this.bonuses.callout(`${t(label)} ×${combo}`, p, combo >= 4 ? 0xffd86a : 0xee8bff);
    this.audio?.playArcadeCue?.('reward', Math.min(combo, 5));
    if (combo >= 4) this.onImpact?.({ color: '#e987ff', type: 'cascade' });
    this.ring(p, 0xffdc91, this.cellSize * 3);
  }

  // Redraw only cells whose tile changed. A different board size redraws all cells.
  updateTiles(tiles) {
    const previous = this.tiles;
    this.tiles = tiles.map((tile) => (tile ? { ...tile } : null));
    const changed = this.tiles.flatMap((tile, index) =>
      sameTile(tile, previous[index]) ? [] : [index],
    );
    // A new board shape or gravity flow also changes the outline.
    const reshaped =
      previous.length !== this.tiles.length ||
      changed.some(
        (index) =>
          isPlayableCell(this.tiles[index]) !== isPlayableCell(previous[index]) ||
          this.tiles[index]?.flowTo !== previous[index]?.flowTo,
      );
    this.drawCells(reshaped ? undefined : changed);
  }

  // `indices` limits the pass to changed cells during a move. Omit it after a layout,
  // level or display-setting change to redraw the whole board and its outline.
  drawCells(indices) {
    if (!this.scene?.add || !this.cellSize) return;
    this.touch();
    const count = this.boardCols * this.boardRows;
    if (indices) {
      for (const index of indices) if (index < count) this.drawCell(index);
    } else {
      for (let index = 0; index < count; index++) this.drawCell(index);
      for (const index of [...this.cellHighlights.keys()])
        if (index >= count) this.removeCell(index);
      this.drawBoardOutline();
    }
    this.drawRootLinks();
  }

  removeCell(index) {
    for (const map of [
      this.cellHighlights,
      this.iceSprites,
      this.tileOverlays,
      this.fossilSprites,
      this.fixtureSprites,
    ]) {
      map.get(index)?.destroy();
      map.delete(index);
    }
  }

  drawCell(index) {
    const tile = this.tiles[index];
    if (!isPlayableCell(tile)) {
      this.removeCell(index);
      if (isLens(tile)) this.drawLens(index);
      else if (tile?.sealed) this.drawSealed(index);
      else if (isGravitySwitch(tile)) this.drawGravitySwitch(index);
      else if (isPortalPad(tile)) this.drawPortalPad(index);
      return;
    }
    // An opened chamber cell loses its sealed rock.
    this.fixtureSprites.get(index)?.destroy();
    this.fixtureSprites.delete(index);
    const p = this.position(index);
    const health = tile?.health ?? 0;
    const frozen = tile?.state === 'FROZEN';
    const contrast = this.settings?.highContrastMode;
    // Completed obstacles leave no trace: a collected fossil or a cut root
    // knot turns back into an ordinary cell.
    const fossil = tile?.fossilGroup != null && !tile.fossilCollected;
    const fill = fossil ? 0x3e3024 : health > 0 || frozen ? 0x1b2130 : 0x141324;
    const stroke = fossil
      ? 0xd3b87c
      : tile?.rootKnot && health > 0
        ? 0xc6ae76
        : frozen
          ? 0xb0c7d4
          : health
            ? 0x718797
            : 0x272538;
    let cell = this.cellHighlights.get(index);
    if (!cell) {
      cell = this.scene.add.rectangle(p.x, p.y, 1, 1);
      this.backgroundLayer.add(cell);
      this.cellHighlights.set(index, cell);
    }
    let ice = this.iceSprites.get(index);
    if ((health > 0 && !tile?.sealColor) || frozen) {
      const damaged = health < (tile?.maxHealth ?? health);
      const ref = spriteRef(tileTexture(tile, { damaged, frozen }), this.scene.textures);
      if (!ice) {
        ice = this.scene.add.image(p.x, p.y, ref.key, ref.frame);
        this.backgroundLayer.add(ice);
        this.iceSprites.set(index, ice);
      }
      ice
        .setTexture(ref.key, ref.frame)
        .setPosition(p.x, p.y)
        .setDisplaySize(this.cellSize - 3, this.cellSize - 3);
    } else if (ice) {
      ice.destroy();
      this.iceSprites.delete(index);
    }
    cell
      .setPosition(p.x, p.y)
      .setSize(this.cellSize - 3, this.cellSize - 3)
      .setFillStyle(fill, 0.92)
      .setStrokeStyle(contrast ? 2 : 1, stroke, contrast ? 1 : frozen ? 0.5 : 0.22);
    this.drawFossilFloor(index);
    this.drawTileOverlay(index);
    this.bridges.draw(index);
  }

  // Cracks traced from the cracked stone art, in its 160-unit frame.
  drawCracks(size) {
    const unit = size / 160;
    const graphic = this.scene.add.graphics();
    for (const [width, color] of [
      [7, 0x231b2b],
      [2.5, 0xffe2a0],
    ]) {
      graphic.lineStyle(width * unit, color, 0.95);
      for (const crack of CRACKS) {
        graphic.beginPath().moveTo((crack[0][0] - 80) * unit, (crack[0][1] - 80) * unit);
        for (const [x, y] of crack.slice(1)) graphic.lineTo((x - 80) * unit, (y - 80) * unit);
        graphic.strokePath();
      }
    }
    return graphic;
  }

  // Board shape and gravity flow are fixed for a level; redraw only when they change.
  drawBoardOutline() {
    const shaped = this.tiles.some((tile) => !isPlayableCell(tile));
    const key = `${this.cellSize}-${this.boardCols}-${this.boardRows}-${this.tiles.map((tile) => `${isPlayableCell(tile) ? '.' : 'x'}:${tile?.flowTo ?? ''}`).join(',')}`;
    if (key === this.boardOutlineKey) return;
    this.boardOutlineKey = key;
    this.boardOutline?.destroy();
    this.boardOutline = null;
    if (!shaped) return;
    const graphic = this.scene.add.graphics();
    graphic.lineStyle(Math.max(2, this.cellSize * 0.045), 0xd6bd88, 0.85);
    for (const [x1, y1, x2, y2] of boardEdges(this.tiles, this.boardCols, this.boardRows))
      graphic
        .beginPath()
        .moveTo(x1 * this.cellSize, y1 * this.cellSize)
        .lineTo(x2 * this.cellSize, y2 * this.cellSize)
        .strokePath();
    graphic.lineStyle(Math.max(2, this.cellSize * 0.045), 0xade5d9, 0.9);
    for (let index = 0; index < this.tiles.length; index++) {
      const next = gravityDestination(this.tiles, index, this.boardCols, this.boardRows);
      if (
        next < 0 ||
        next % this.boardCols === index % this.boardCols ||
        Number.isInteger(this.tiles[index]?.portalTo)
      )
        continue;
      const p = this.position(index),
        direction = Math.sign((next % this.boardCols) - (index % this.boardCols)),
        s = this.cellSize;
      const x = p.x + direction * s * 0.32,
        y = p.y + s * 0.32;
      graphic
        .beginPath()
        .moveTo(x - direction * s * 0.14, y - s * 0.14)
        .lineTo(x, y)
        .lineTo(x - direction * s * 0.13, y)
        .strokePath();
      graphic
        .beginPath()
        .moveTo(x, y)
        .lineTo(x, y - s * 0.13)
        .strokePath();
    }
    this.tileLayer.add(graphic);
    this.boardOutline = graphic;
  }

  drawFossilFloor(index) {
    const tile = this.tiles[index];
    let sprite = this.fossilSprites.get(index);
    if (tile?.fossilGroup == null || tile.fossilCollected) {
      sprite?.destroy();
      this.fossilSprites.delete(index);
      return;
    }
    const ref = spriteRef('tile-fossil', this.scene.textures);
    if (!sprite) {
      sprite = this.scene.add.image(0, 0, ref.key, ref.frame);
      this.backgroundLayer.add(sprite);
      this.fossilSprites.set(index, sprite);
    }
    const part = tile.fossilPart ?? 0;
    const x = part % 2,
      y = Math.floor(part / 2);
    const p = this.position(index);
    // Crop one quarter of the same fossil art into each cell. Gems remain in
    // their own layer above both sediment and the gradually revealed fossil.
    sprite
      .setPosition(p.x + (0.5 - x) * this.cellSize, p.y + (0.5 - y) * this.cellSize)
      .setDisplaySize(this.cellSize * 2, this.cellSize * 2)
      .setCrop(x * 80, y * 80, 80, 80)
      .setAlpha(tile.health > 0 ? 0.12 : 0.82);
  }

  // Each living root knot binds the chained cells of its group.
  drawRootLinks() {
    const knots = [],
      bindings = new Map();
    this.tiles.forEach((tile, index) => {
      if (tile?.rootKnot && tile.rootGroup != null && tile.health > 0) knots.push(index);
      if (tile?.chainHealth > 0) {
        if (!bindings.has(tile.rootGroup)) bindings.set(tile.rootGroup, []);
        bindings.get(tile.rootGroup).push(index);
      }
    });
    const links = knots.flatMap((knot) =>
      (bindings.get(this.tiles[knot].rootGroup) ?? []).map((binding) => [knot, binding]),
    );
    const key = `${this.cellSize}-${this.boardCols}-${links.map((link) => link.join(':')).join(',')}`;
    if (key === this.rootLinksKey) return;
    this.rootLinksKey = key;
    this.rootLinks?.destroy();
    this.rootLinks = null;
    if (!links.length) return;
    const graphic = this.scene.add.graphics();
    graphic.lineStyle(Math.max(3, this.cellSize * 0.065), 0xcfb97b, 0.85);
    for (const [knot, binding] of links) {
      const start = this.position(knot),
        end = this.position(binding);
      graphic.beginPath().moveTo(start.x, start.y).lineTo(end.x, end.y).strokePath();
    }
    this.backgroundLayer.add(graphic);
    this.rootLinks = graphic;
  }

  drawTileOverlay(index) {
    if (!this.tileLayer) return;
    const tile = this.tiles[index];
    const sealColor = tile?.health > 0 ? tile.sealColor : null;
    const chained = tile?.chainHealth > 0;
    const layers = tile?.health > 1 ? tile.health : 0;
    const frozen = tile?.state === 'FROZEN';
    const exit = tile?.exit && this.relicsLeft;
    // A completed signal (lit lantern or survey marker, fired spore relay,
    // spent charge core) leaves the board.
    const signal = tile?.signalHealth === 0 ? null : tile?.signal;
    // A phase seal shows the colour its gem becomes after the next move.
    const phase = tile?.phaseSeal && tile.health > 0 ? tile.phaseNext : null;
    const key = `${layers}-${frozen}-${sealColor ?? ''}-${chained}-${!!exit}-${!!tile?.hatch}-${tile?.signal ?? ''}-${tile?.signalHealth}-${tile?.grainRemaining}-${tile?.chordColors}-${tile?.chordWilds}-${tile?.surveyOrder}-${tile?.rootGroup ?? ''}-${tile?.bonusOnly}-${tile?.sporeAxis}-${tile?.health}-${tile?.maxHealth}-${phase ?? ''}-${this.theme}-${this.cellSize}`;
    let overlay = this.tileOverlays.get(index);
    if (overlay?.__tileKey === key) return;
    overlay?.destroy();
    this.tileOverlays.delete(index);
    if (
      !sealColor &&
      !chained &&
      !exit &&
      !layers &&
      !frozen &&
      !signal &&
      !phase &&
      !(tile?.bonusOnly && tile.health > 0)
    )
      return;
    const p = this.position(index);
    const size = this.cellSize - 3;
    overlay = this.scene.add.container(p.x, p.y);
    overlay.__tileKey = key;
    const addImage = (type) => {
      const ref = spriteRef(`tile-${type}`, this.scene.textures);
      const sprite = this.scene.add.image(0, 0, ref.key, ref.frame).setDisplaySize(size, size);
      overlay.add(sprite);
      return sprite;
    };
    const addLabel = (x, y, text, style) => {
      const label = glyphImage(this.scene, x, y, text, {
        fontFamily: 'Arial, sans-serif',
        fontStyle: 'bold',
        ...style,
      });
      overlay.add(label);
      return label;
    };
    // Sky hatches receive rising cargo at the top of the board.
    if (exit) addImage(tile.hatch ? 'hatch' : mineRelicAppearance(this.theme).exitTexture.slice(5));
    if (sealColor) addImage(`seal-${sealColor}`);
    // Markers stay inside their own cell (completed-board-markers.test.js): a corner badge
    // sits in its corner of the tile, and a label grows inward from the tile's edge.
    const edge = size * 0.47;
    if (layers || frozen)
      addLabel(edge, -size * 0.46, frozen ? '❄' : String(layers), {
        fontSize: `${Math.max(12, size * 0.23)}px`,
        color: '#ffffff',
        backgroundColor: tile.rootKnot || tile.fossilGroup != null ? '#5b4129' : '#24384f',
        padding: { x: 3, y: 1 },
      }).setOrigin(1, 0);
    if (chained) addImage(tile.rootGroup != null ? 'vine' : 'chain');
    if (phase) {
      overlay.add(
        this.scene.add
          .circle(-size * 0.3, -size * 0.3, size * 0.19, 0x1d1838, 0.92)
          .setStrokeStyle(1.5, 0xe9ddff, 0.95),
      );
      const ref = spriteRef(gemTexture(phase, this.levelId), this.scene.textures);
      overlay.add(
        this.scene.add
          .image(-size * 0.3, -size * 0.3, ref.key, ref.frame)
          .setDisplaySize(size * 0.3, size * 0.3),
      );
    }
    if (tile.bonusOnly && tile.fossilGroup != null && tile.health > 0)
      addImage('blast-mark')
        .setPosition(-size * 0.28, size * 0.28)
        .setDisplaySize(size * 0.39, size * 0.39);
    // A blast-only obstacle that has taken a hit shows cracks until its last one.
    if (tile.bonusOnly && tile.health > 0 && tile.health < (tile.maxHealth ?? tile.health))
      overlay.add(this.drawCracks(size));
    if (signal) {
      const skin = mineSignalAppearance(this.theme, signal);
      const texture =
        signal === 'crossgrain' && tile.grainRemaining !== 3
          ? `tile-crossgrain-${tile.grainRemaining === 1 ? 'horizontal' : 'vertical'}`
          : (skin?.texture ?? `tile-${signal}`);
      const ref = spriteRef(texture, this.scene.textures);
      // The badge in the tile's lower-left corner. Crossgrain's is larger, so its crack
      // stays legible.
      const badge = signal === 'crossgrain' ? 0.56 : 0.43,
        corner = (0.5 - badge / 2) * size;
      const marker = this.scene.add
        .image(-corner, corner, ref.key, ref.frame)
        .setDisplaySize(size * badge, size * badge);
      overlay.add(marker);
      if (signal === 'trace')
        addLabel(edge, edge, tile.traceFacet === 'hexagon' ? '⬡' : '◇', {
          fontSize: `${Math.max(16, size * 0.32)}px`,
          color: '#e4f8ff',
          backgroundColor: '#17384b',
          padding: { x: 2, y: 0 },
        }).setOrigin(1);
      if (signal === 'spore')
        addLabel(size * 0.16, edge, tile.sporeAxis === 'column' ? '↕' : '↔', {
          fontSize: `${Math.max(17, size * 0.34)}px`,
          color: '#ffffff',
          stroke: '#153a38',
          strokeThickness: 3,
          backgroundColor: '#153a38',
        }).setOrigin(0.5, 1);
      // Charge pips: one small static dot per charge, rebuilt only when the charge changes.
      if (signal === 'core' || signal === 'chord')
        for (
          let pip = 0, pips = signal === 'chord' ? 3 : (tile.coreCharges ?? CORE_CHARGES);
          pip < pips;
          pip++
        )
          overlay.add(
            this.scene.add
              .circle(
                -size * 0.06 + pip * size * 0.11,
                size * 0.41,
                Math.max(2.5, size * 0.04),
                signal === 'chord'
                  ? (GEM_COLORS[(tile.chordColors ?? '').split(',').filter(Boolean)[pip]] ??
                      (pip < 3 - tile.signalHealth ? 0xffffff : 0x182e42))
                  : pip < pips - tile.signalHealth
                    ? 0xffd36e
                    : 0x1d3f55,
                1,
              )
              .setStrokeStyle(1.5, 0xbff6ff, 0.95),
          );
      if (tile.surveyOrder)
        addLabel(-corner, corner, String(tile.surveyOrder), {
          fontSize: `${Math.max(11, size * 0.21)}px`,
          color: '#fff7d5',
        });
    }
    this.tileLayer.add(overlay);
    this.tileOverlays.set(index, overlay);
  }

  showMarkers(key, indices, color) {
    this.touch();
    this.clearMarkers(key);
    if (!this.scene?.add) return;
    indices = indices.filter((index) => isPlayableCell(this.tiles[index]));
    const objects = indices.map((index) => {
      const p = this.position(index);
      const marker = this.scene.add
        .rectangle(p.x, p.y, this.cellSize - 4, this.cellSize - 4, color, 0.1)
        .setStrokeStyle(2, color, 0.95);
      this.fxLayer.add(marker);
      return marker;
    });
    this.markers.set(key, { indices, color, objects });
  }
  clearMarkers(key) {
    this.touch();
    if (key === undefined) {
      [...this.markers.keys()].forEach((k) => this.clearMarkers(k));
      return;
    }
    this.markers.get(key)?.objects.forEach((object) => {
      this.scene?.tweens?.killTweensOf(object);
      object.destroy();
    });
    this.markers.delete(key);
  }
  // `partner` is the far ring of an open starbridge, which a gem at `index` can cross to.
  highlightCell(index, partner) {
    this.showMarkers('selected', [index, partner].filter(Number.isInteger), 0xf8d890);
    if (Number.isInteger(partner)) this.bridges.select(index);
  }
  clearCellHighlights() {
    this.clearMarkers('selected');
  }
  showQueuedSwap(a, b) {
    this.showMarkers('queued', [a, b], 0xdec7ff);
  }
  clearQueuedSwapHighlight() {
    this.clearMarkers('queued');
  }
  showQueuedBonus(index) {
    this.showMarkers('bonus', [index], 0xffc37d);
  }
  clearQueuedBonusHighlight() {
    this.clearMarkers('bonus');
  }
  showHintMove(indices) {
    this.showMarkers('hint', indices, 0x9bf9d7);
    if (this.reducedMotion) return;
    this.markers.get('hint')?.objects.forEach((marker, index) => {
      this.scene.tweens.add({
        targets: marker,
        scaleX: 0.88,
        scaleY: 0.88,
        alpha: 0.4,
        duration: 550,
        delay: index * 130,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    });
  }
  clearHintMove() {
    this.clearMarkers('hint');
  }
  showBonusPreview(indices) {
    this.showMarkers('preview', indices, 0xa4e7ff);
  }
  clearBonusPreview() {
    this.clearMarkers('preview');
  }
  fadeBonusPreview() {
    this.touch();
    const preview = this.markers.get('preview');
    this.markers.delete('preview');
    for (const marker of preview?.objects ?? []) {
      if (this.reducedMotion) marker.destroy();
      else this.effect(marker, { alpha: 0, duration: 180, ease: 'Quad.easeOut' });
    }
  }
}
