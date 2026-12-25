import { Vector3 } from 'three';
import { cameraFloor, clearCinematicTerrain, sightFloor } from './TownLandscape';
import { smooth01 } from './TownMath';

// How far a scene's camera and its target rise above their straight path so that hills
// never hide what it films. The whole flight is planned when it starts: a lift worked out
// anew each frame leaps when the target crosses a ridge.
export const FLIGHT_TIME = 1.4;
// The player's own view may look into a hill. The flight has cleared it by then.
const CLEAR_BY = 0.5;
const STEP = 1 / 20;
const EASE = 0.3;
// What no plan foresees, a raid on the move or a shot that pans, is followed at this speed.
const FOLLOW_SPEED = 30;

const LANDING = Math.round(FLIGHT_TIME / STEP);
const REACH = Math.round(EASE / STEP);
const WEIGHTS = Array.from({ length: 2 * REACH + 1 }, (_, n) =>
  smooth01(1 - Math.abs(n - REACH) / (REACH + 1)),
);
const TOTAL = WEIGHTS.reduce((sum, weight) => sum + weight);
// A smooth curve that is never below `needs`: the highest need nearby, averaged over the
// same distance.
function envelope(needs) {
  const at = (list, n) => list[Math.min(list.length - 1, Math.max(0, n))];
  const curve = Array.from({ length: needs.length + 2 * REACH });
  const highest = curve.map((_, n) => {
    let top = 0;
    for (let m = n - REACH; m <= n + REACH; m++) top = Math.max(top, at(needs, m));
    return top;
  });
  return curve.map((_, n) => {
    let sum = 0;
    for (let m = 0; m < WEIGHTS.length; m++) sum += WEIGHTS[m] * at(highest, n + m - REACH);
    return (sum / TOTAL) * smooth01(Math.min(1, (n * STEP) / CLEAR_BY));
  });
}
const sample = (curve, time) => {
  const at = Math.min(curve.length - 1, time / STEP),
    n = Math.floor(at);
  return curve[n] + ((curve[n + 1] ?? curve[n]) - curve[n]) * (at - n);
};

export class TownCameraLift {
  constructor(from, fromTarget, eye, focus, height) {
    this.height = height;
    // The envelopes hold the last need, that of the shot, until they have settled on it.
    const samples = Array.from({ length: LANDING + 1 }, (_, n) => {
      const t = smooth01(n / LANDING);
      return {
        time: n === LANDING ? FLIGHT_TIME : n * STEP,
        position: new Vector3().lerpVectors(from, eye, t),
        target: new Vector3().lerpVectors(fromTarget, focus, t),
      };
    });
    this.target = envelope(
      samples.map(({ time, target }) => (time < CLEAR_BY ? 0 : this.targetNeed(target))),
    );
    this.position = envelope(
      samples.map(({ time, position, target }, n) => {
        target.y += this.target[n];
        return time < CLEAR_BY
          ? Math.max(0, cameraFloor(position, height) - position.y)
          : this.need(position, target, time);
      }),
    );
  }
  targetNeed(target) {
    return Math.max(0, this.height(target.x, target.z) + 0.5 - target.y);
  }
  // In flight the camera sees the point it looks at; a scene's own shot shows the ground there.
  need(position, target, time) {
    if (time < FLIGHT_TIME) {
      // Somewhat more than needed, so the plan also covers the ground between its samples.
      const seen = { x: target.x, y: target.y - 0.4, z: target.z };
      return Math.max(0, sightFloor(position, seen, this.height) - position.y);
    }
    const shot = position.clone();
    clearCinematicTerrain(shot, target.clone(), this.height);
    return shot.y - position.y;
  }
  /** Raises the straight path's `position` and `target` at `time` seconds into the scene. */
  apply(position, target, time) {
    const passed = this.time === undefined ? Infinity : Math.abs(time - this.time);
    const follow = (plan, need, last = 0) =>
      Math.max(plan, Math.min(need, last + FOLLOW_SPEED * passed), last - FOLLOW_SPEED * passed);
    this.targetLift = follow(
      sample(this.target, time),
      time < CLEAR_BY ? 0 : this.targetNeed(target),
      this.targetLift,
    );
    target.y += this.targetLift;
    this.positionLift = follow(
      sample(this.position, time),
      time < CLEAR_BY ? 0 : this.need(position, target, time),
      this.positionLift,
    );
    position.y = Math.max(position.y + this.positionLift, cameraFloor(position, this.height));
    this.time = time;
  }
}
