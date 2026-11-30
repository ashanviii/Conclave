import test from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../src/emitter.js';

test('once does not skip the next listener', () => {
  const e = new Emitter();
  const calls = [];
  e.once('x', () => calls.push('once'));
  e.on('x', () => calls.push('b'));
  e.emit('x');
  e.emit('x');
  assert.deepEqual(calls, ['once', 'b', 'b']);
});
test('listeners added during emit run from the next emit', () => {
  const e = new Emitter();
  let n = 0;
  const calls = [];
  e.on('x', () => {
    calls.push('a');
    const id = n++;
    e.on('x', () => calls.push(`late${id}`));
  });
  e.emit('x');
  assert.deepEqual(calls, ['a']);
  e.emit('x');
  assert.deepEqual(calls, ['a', 'a', 'late0']);
});
test('a listener removed during emit still runs for that emit only', () => {
  const e = new Emitter();
  const calls = [];
  const b = () => calls.push('b');
  e.on('x', () => {
    calls.push('a');
    e.off('x', b);
  });
  e.on('x', b);
  e.emit('x');
  e.emit('x');
  assert.deepEqual(calls, ['a', 'b', 'a']);
});
test('once fires a single time with re-entrant emits', () => {
  const e = new Emitter();
  let onceCalls = 0;
  let reentered = false;
  e.on('x', () => {
    if (!reentered) {
      reentered = true;
      e.emit('x');
    }
  });
  e.once('x', () => onceCalls++);
  e.emit('x');
  e.emit('x');
  assert.equal(onceCalls, 1);
});
test('emit return value', () => {
  const e = new Emitter();
  assert.equal(e.emit('x'), false);
  const off = e.on('x', () => {});
  assert.equal(e.emit('x'), true);
  off();
  assert.equal(e.emit('x'), false);
  e.once('y', () => {});
  assert.equal(e.emit('y'), true);
  assert.equal(e.emit('y'), false);
});
test('off works for once listeners by their original function', () => {
  const e = new Emitter();
  let n = 0;
  const fn = () => n++;
  e.once('x', fn);
  e.off('x', fn);
  e.emit('x');
  assert.equal(n, 0);
  assert.equal(e.listenerCount('x'), 0);
});
