import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDuration } from '../src/duration.js';

test('single units', () => {
  assert.equal(parseDuration('250ms'), 250);
  assert.equal(parseDuration('2s'), 2000);
  assert.equal(parseDuration('2d'), 172_800_000);
});
test('combined', () => assert.equal(parseDuration('1h30m'), 5_400_000));
test('spaces', () => assert.equal(parseDuration('1m 30s'), 90_000));
test('decimals', () => assert.equal(parseDuration('1.5h'), 5_400_000));
test('ms is not minutes', () => assert.equal(parseDuration('1m5ms'), 60_005));
test('invalid input throws', () => {
  for (const bad of ['', 'abc', '10x', '5', 'h']) assert.throws(() => parseDuration(bad), Error, bad);
});
