import test from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../src/limiter.js';

const clock = () => {
  let t = 1_000_000;
  const now = () => t;
  now.advance = (ms) => (t += ms);
  return now;
};

test('validates options', () => {
  assert.throws(() => createRateLimiter({ capacity: 0, refillPerSecond: 1 }), RangeError);
  assert.throws(() => createRateLimiter({ capacity: 5, refillPerSecond: -1 }), RangeError);
});
test('starts full and drains', () => {
  const now = clock();
  const rl = createRateLimiter({ capacity: 3, refillPerSecond: 1, now });
  assert.equal(rl.available(), 3);
  assert.equal(rl.tryRemove(), true);
  assert.equal(rl.tryRemove(2), true);
  assert.equal(rl.tryRemove(), false);
  assert.equal(rl.available(), 0);
});
test('failed remove consumes nothing', () => {
  const now = clock();
  const rl = createRateLimiter({ capacity: 3, refillPerSecond: 1, now });
  assert.equal(rl.tryRemove(5), false);
  assert.equal(rl.available(), 3);
});
test('refills continuously and caps at capacity', () => {
  const now = clock();
  const rl = createRateLimiter({ capacity: 4, refillPerSecond: 2, now });
  rl.tryRemove(4);
  now.advance(500);
  assert.equal(rl.available(), 1);
  now.advance(250);
  assert.equal(rl.available(), 1);
  now.advance(250);
  assert.equal(rl.available(), 2);
  now.advance(60_000);
  assert.equal(rl.available(), 4);
});
