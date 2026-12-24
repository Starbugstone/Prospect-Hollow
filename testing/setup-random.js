import { beforeEach } from 'vitest';

// Math.random follows a seed that is new on every run, so tests still meet varied rolls and
// a failure can be repeated: run its whole file again with the TEST_SEED it printed.
const runSeed = Number(process.env.TEST_SEED ?? Math.floor(Math.random() * 2 ** 32));

// sfc32: 128 bits of state, so the streams of a file's tests do not overlap (Three.js
// draws its object ids from Math.random).
function randomStream(name) {
  let [a, b, c, d] = [runSeed, 0x9e3779b9, 0x243f6a88, 1];
  for (const char of name) b = Math.imul(b ^ char.codePointAt(0), 0x01000193);
  const next = () => {
    const sum = (a + b + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = ((c << 21) | (c >>> 11)) + sum;
    c |= 0;
    return (sum >>> 0) / 2 ** 32;
  };
  for (let n = 0; n < 15; n++) next();
  return next;
}

let stream = randomStream('module');
Math.random = () => stream();
beforeEach(({ task, onTestFailed }) => {
  stream = randomStream(task.id);
  onTestFailed(() => console.error(`Repeat this file with TEST_SEED=${runSeed}`));
});
