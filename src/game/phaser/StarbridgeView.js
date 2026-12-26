import { cargoArrives, isBridge, isOpenBridge } from '../engine/Starbridges.js';
import { t } from '../../i18n';

// A starbridge on the board: a ring round each of its two cells, split into one arc per
// charge, and once it opens a bridge of light between them. The pairs differ in shape as well
// as color (round, square). Nothing here moves while the board is idle, so the game loop can
// sleep: light travels only when a bridge charges, opens, is selected or is crossed.
const PAIRS = [
  { color: 0x86ecff, glow: '#86ecff', square: false },
  { color: 0xffb7e4, glow: '#ffb7e4', square: true },
];
const TRACK = 0x0c1830;
const OPENING = 620;
const CROSSING = 420;
const REFUSED = 1600;
const STEPS = 26;
// How far a bridge bows away from the straight line between its rings, by length.
const BOW = 0.16;

const pairOf = (tile) => PAIRS[tile.bridge % PAIRS.length];
const mix = (a, b, k) => a + (b - a) * k;

export class StarbridgeView {
  constructor(animator) {
    this.animator = animator;
    this.rings = new Map();
    this.spans = new Map();
  }

  clear() {
    for (const map of [this.rings, this.spans]) {
      map.forEach((graphic) => graphic.destroy());
      map.clear();
    }
  }

  // A point on a ring's outline, `k` of the way round.
  outline(square, radius, k) {
    if (!square) {
      const angle = k * Math.PI * 2 - Math.PI / 2;
      return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
    }
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1],
    ];
    const side = Math.min(3, Math.floor(k * 4)),
      along = k * 4 - side;
    return {
      x: mix(corners[side][0], corners[side + 1][0], along) * radius,
      y: mix(corners[side][1], corners[side + 1][1], along) * radius,
    };
  }

  // Redraws the ring on one cell, and its bridge, when their charge or place has changed.
  draw(index) {
    const { animator } = this;
    const tile = animator.tiles[index];
    const old = this.rings.get(index);
    if (!isBridge(tile)) {
      old?.destroy();
      this.rings.delete(index);
      return;
    }
    const { cellSize: size } = animator;
    const key = `${size}-${tile.bridgeCharge}-${tile.bridgeMax}`;
    if (old?.__bridgeKey !== key) {
      old?.destroy();
      const p = animator.position(index);
      const { color, square } = pairOf(tile);
      const graphic = animator.scene.add.graphics();
      graphic.setPosition?.(p.x, p.y);
      graphic.__bridgeKey = key;
      const arc = (from, to, width, tint, alpha) => {
        graphic.lineStyle(width, tint, alpha).beginPath();
        for (let step = 0; step <= 12; step++) {
          const point = this.outline(square, size * 0.42, mix(from, to, step / 12));
          graphic[step ? 'lineTo' : 'moveTo'](point.x, point.y);
        }
        graphic.strokePath();
      };
      arc(0, 1, Math.max(5, size * 0.17), TRACK, 0.95);
      const open = isOpenBridge(tile),
        lit = tile.bridgeMax - tile.bridgeCharge,
        gap = open ? 0 : 0.028;
      for (let part = 0; part < tile.bridgeMax; part++)
        arc(
          part / tile.bridgeMax + gap,
          (part + 1) / tile.bridgeMax - gap,
          Math.max(2, size * (part < lit ? 0.075 : 0.03)),
          color,
          part < lit ? 1 : 0.8,
        );
      if (open) arc(0, 1, Math.max(1, size * 0.02), 0xffffff, 0.9);
      animator.tileLayer.add(graphic);
      this.rings.set(index, graphic);
    }
    this.drawSpan(Math.min(index, tile.bridgeTo));
  }

  // The curve from ring to ring, `k` of the way across, `lane` cells to one side of it.
  point(from, k, lane = 0) {
    const { animator } = this;
    const a = animator.position(from),
      b = animator.position(animator.tiles[from].bridgeTo);
    const dx = b.x - a.x,
      dy = b.y - a.y,
      length = Math.hypot(dx, dy) || 1;
    const bow = Math.sin(k * Math.PI) * length * BOW + lane * animator.cellSize;
    return { x: a.x + dx * k - (dy / length) * bow, y: a.y + dy * k + (dx / length) * bow };
  }

  drawSpan(from) {
    const { animator } = this;
    const tile = animator.tiles[from];
    const key = `${animator.cellSize}`;
    const old = this.spans.get(from);
    if (isOpenBridge(tile) && old?.__bridgeKey === key) return;
    old?.destroy();
    this.spans.delete(from);
    if (!isOpenBridge(tile)) return;
    const graphic = animator.scene.add.graphics();
    graphic.__bridgeKey = key;
    this.paintSpan(graphic, from, 1);
    animator.tileLayer.add(graphic);
    this.spans.set(from, graphic);
  }

  // Two rails with light rungs between them, built out from both rings towards the middle.
  paintSpan(graphic, from, built, strength = 1) {
    const { cellSize: size } = this.animator;
    const { color } = pairOf(this.animator.tiles[from]);
    graphic.clear?.();
    // The rails start at the edge of each ring, so they never cross the gem in it.
    const a = this.point(from, 0),
      b = this.point(from, 1);
    const inset = Math.min(0.45, (size * 0.46) / (Math.hypot(b.x - a.x, b.y - a.y) || 1));
    const rail = (lane, width, tint, alpha) => {
      for (const [start, end] of built < 1
        ? [
            [inset, mix(inset, 0.5, built)],
            [1 - inset, mix(1 - inset, 0.5, built)],
          ]
        : [[inset, 1 - inset]]) {
        graphic.lineStyle(width, tint, alpha * strength).beginPath();
        for (let step = 0; step <= STEPS; step++) {
          const p = this.point(from, mix(start, end, step / STEPS), lane);
          graphic[step ? 'lineTo' : 'moveTo'](p.x, p.y);
        }
        graphic.strokePath();
      }
    };
    rail(0, size * 0.3, color, 0.13);
    rail(0, size * 0.16, color, 0.16);
    for (const lane of [-0.1, 0.1]) {
      rail(lane, Math.max(3, size * 0.075), TRACK, 0.5);
      rail(lane, Math.max(1.5, size * 0.035), color, 0.95);
    }
    const rungs = Math.max(4, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / (size * 0.36)));
    for (let rung = 1; rung < rungs; rung++) {
      const k = mix(inset, 1 - inset, rung / rungs);
      if (Math.abs(k - 0.5) < 0.5 * (1 - built)) continue;
      const left = this.point(from, k, -0.1),
        right = this.point(from, k, 0.1);
      graphic
        .lineStyle(Math.max(1, size * 0.022), 0xffffff, 0.75 * strength)
        .beginPath()
        .moveTo(left.x, left.y)
        .lineTo(right.x, right.y)
        .strokePath();
    }
  }

  // A spot of light running along an open bridge, or in from both rings while it charges.
  pulse(from, { start = 0, end = 1, duration = 520, size = 0.34 } = {}) {
    const { animator } = this;
    if (animator.reducedMotion || !animator.scene?.add || !animator.fxLayer) return;
    const { color } = pairOf(animator.tiles[from]);
    const light = animator.scene.add
      .circle(0, 0, animator.cellSize * size * 0.5, color, 0.95)
      .setStrokeStyle(Math.max(2, animator.cellSize * 0.05), 0xffffff, 0.9)
      .setBlendMode('ADD');
    const place = (k) => {
      const p = this.point(from, k);
      light.setPosition(p.x, p.y);
    };
    place(start);
    const ride = { k: start };
    animator.effect(light, { alpha: 0.2, duration, ease: 'Quad.easeIn' });
    animator.tween(ride, {
      k: end,
      duration: duration * 0.96,
      ease: 'Sine.easeInOut',
      onUpdate: () => place(ride.k),
    });
  }

  // Choosing a gem on an open bridge sends a light across to show where it leads.
  select(index) {
    const { bridgeTo } = this.animator.tiles[index];
    const forward = index < bridgeTo;
    this.pulse(Math.min(index, bridgeTo), { start: forward ? 0 : 1, end: forward ? 1 : 0 });
  }

  // One charge lights an arc on both rings; the last one builds the bridge.
  async charge(charges) {
    const { animator } = this;
    const opened = [];
    for (const { from, to, left } of charges) {
      const { color } = pairOf(animator.tiles[from]);
      for (const index of [from, to])
        animator.ring(animator.position(index), color, animator.cellSize * (left ? 0.62 : 1.1));
      if (!left) opened.push(from);
    }
    if (!opened.length) return;
    animator.audio?.playArcadeCue?.('reward', 4);
    await Promise.all(opened.map((from) => this.open(from)));
  }

  async open(from) {
    const { animator } = this;
    const generation = animator.generation;
    const { color, glow } = pairOf(animator.tiles[from]);
    animator.bonuses.callout(t('STARBRIDGE OPEN!'), this.point(from, 0.5), color);
    if (animator.reducedMotion) return;
    // The finished bridge is already drawn underneath; hide it while the light is laid.
    const span = this.spans.get(from);
    span?.setAlpha?.(0);
    const light = animator.scene.add.graphics();
    animator.fxLayer.add(light);
    animator.effects.add(light);
    const build = { k: 0 };
    this.pulse(from, { start: 0, end: 0.5, duration: OPENING, size: 0.5 });
    this.pulse(from, { start: 1, end: 0.5, duration: OPENING, size: 0.5 });
    await animator.tween(build, {
      k: 1,
      duration: OPENING,
      ease: 'Sine.easeInOut',
      onUpdate: () => this.paintSpan(light, from, Math.min(0.999, build.k), 1.25),
    });
    if (generation !== animator.generation) return;
    light.destroy();
    animator.effects.delete(light);
    span?.setAlpha?.(1);
    const middle = this.point(from, 0.5);
    animator.ring(middle, 0xffffff, animator.cellSize * 1.6);
    for (const k of [0.2, 0.5, 0.8])
      animator.particles?.emitShimmer?.(this.point(from, k), {
        color,
        width: animator.cellSize,
        height: animator.cellSize,
        count: 8,
      });
    animator.onImpact?.({ color: glow, type: 'bridge' });
  }

  // Nothing can cross just now. Two pearls facing each other say why: the one with a way on
  // to an exit has to take it before the other can have its ring, whichever was tapped first.
  refuse(aIndex, bIndex, board) {
    const { animator } = this;
    const sprites = [aIndex, bIndex]
      .map((index) => animator.gemSprites?.get(animator.indexToGemId[index]))
      .filter(Boolean);
    animator.juice?.refuse(sprites, 150);
    if (![aIndex, bIndex].every((index) => board[index]?.type === 'relic')) return;
    const { tiles, boardCols, boardRows } = animator;
    const ends = [bIndex, aIndex];
    const next =
      ends.find((index) =>
        cargoArrives(board, tiles, index, boardCols, boardRows, board[index], ends),
      ) ?? bIndex;
    const { color } = pairOf(tiles[next]);
    animator.ring(animator.position(next), color, animator.cellSize * 0.8);
    // The words stand over the board, so an outline that keeps still says which ring they mean.
    animator.showMarkers('refused', [next], color);
    const refusal = (this.refusal = {});
    animator.tween({ phase: 0 }, { phase: 1, duration: REFUSED }).then(() => {
      // A later refusal has its own outline and its own time.
      if (this.refusal === refusal) animator.clearMarkers('refused');
    });
    animator.bonuses.callout(t('FREE THIS RING FIRST'), animator.position(next), color);
  }

  // The two traded gems fly along the bridge in separate lanes and pass in the middle.
  async cross(aIndex, bIndex, a, b) {
    const { animator } = this;
    const { generation } = animator;
    const from = Math.min(aIndex, bIndex);
    const { color } = pairOf(animator.tiles[from]);
    const [first, second] = aIndex === from ? [a, b] : [b, a];
    if (animator.reducedMotion) {
      await animator.tween([a, b], { alpha: 0, duration: 80 });
      if (generation !== animator.generation) return;
      const [start, end] = [animator.position(from), animator.position(Math.max(aIndex, bIndex))];
      first.setPosition(end.x, end.y);
      second.setPosition(start.x, start.y);
      await animator.tween([a, b], { alpha: 1, duration: 80 });
      return;
    }
    const scale = [first.scaleX, second.scaleX];
    const ride = { k: 0 };
    // Above the bridge while they cross, then back among the other gems.
    for (const sprite of [first, second]) animator.fxLayer?.add(sprite);
    const place = () => {
      const lift = Math.sin(ride.k * Math.PI);
      for (const [order, sprite] of [first, second].entries()) {
        const p = this.point(from, order ? 1 - ride.k : ride.k, (order ? 0.3 : -0.3) * lift);
        sprite.setPosition(p.x, p.y);
        sprite.setScale?.(scale[order] * (1 + 0.16 * lift));
      }
    };
    for (const index of [aIndex, bIndex])
      animator.particles?.emitShimmer?.(animator.position(index), {
        color,
        width: animator.cellSize * 0.7,
        height: animator.cellSize * 0.7,
        count: 10,
      });
    await animator.tween(ride, {
      k: 1,
      duration: CROSSING,
      ease: 'Sine.easeInOut',
      onUpdate: place,
    });
    if (generation !== animator.generation) return;
    for (const sprite of [first, second]) animator.gemLayer.add(sprite);
    for (const index of [aIndex, bIndex])
      animator.ring(animator.position(index), color, animator.cellSize * 0.7);
  }
}
