import test from 'node:test';
import assert from 'node:assert/strict';
import { createPool } from '../src/pool.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('validates concurrency', () => {
  for (const c of [0, -1, 1.5, '2', undefined]) assert.throws(() => createPool(c), RangeError);
});
test('never exceeds the limit and returns each result', async () => {
  const pool = createPool(3);
  let running = 0;
  let peak = 0;
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      pool.run(async () => {
        running++;
        peak = Math.max(peak, running);
        await sleep(5 + (i % 3) * 5);
        running--;
        return i * 2;
      }),
    ),
  );
  assert.equal(peak, 3);
  assert.deepEqual(results, Array.from({ length: 10 }, (_, i) => i * 2));
});
test('starts tasks in FIFO order', async () => {
  const pool = createPool(2);
  const started = [];
  await Promise.all([0, 1, 2, 3, 4, 5].map((i) => pool.run(async () => {
    started.push(i);
    await sleep(i % 2 ? 1 : 8);
  })));
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5]);
});
test('failures are isolated and run() never throws', async () => {
  const pool = createPool(1);
  const boom = new Error('boom');
  const a = pool.run(() => {
    throw boom;
  });
  const b = pool.run(async () => {
    throw new Error('async boom');
  });
  const c = pool.run(() => 'plain value');
  await assert.rejects(a, /boom/);
  await assert.rejects(b, /async boom/);
  assert.equal(await c, 'plain value');
});
test('counts are correct synchronously', async () => {
  const pool = createPool(2);
  const tasks = Array.from({ length: 5 }, () => pool.run(() => sleep(5)));
  assert.equal(pool.activeCount, 2);
  assert.equal(pool.pendingCount, 3);
  await Promise.all(tasks);
  assert.equal(pool.activeCount, 0);
  assert.equal(pool.pendingCount, 0);
});
test('onIdle', async () => {
  const pool = createPool(2);
  await pool.onIdle();
  let done = 0;
  for (let i = 0; i < 4; i++) pool.run(async () => {
    await sleep(5);
    done++;
  });
  await pool.onIdle();
  assert.equal(done, 4);
  assert.equal(pool.activeCount, 0);
});
