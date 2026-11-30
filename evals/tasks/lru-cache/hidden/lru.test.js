import test from 'node:test';
import assert from 'node:assert/strict';
import { LRUCache } from '../src/lru.js';

test('rejects bad capacity', () => {
  for (const c of [0, -1, 1.5, '2']) assert.throws(() => new LRUCache(c), RangeError);
});
test('get and set', () => {
  const c = new LRUCache(2);
  c.set('a', 1);
  assert.equal(c.get('a'), 1);
  assert.equal(c.get('missing'), undefined);
  assert.equal(c.size, 1);
});
test('evicts least recently used', () => {
  const c = new LRUCache(2);
  c.set('a', 1);
  c.set('b', 2);
  c.get('a');
  c.set('c', 3);
  assert.equal(c.has('b'), false);
  assert.equal(c.has('a'), true);
  assert.equal(c.size, 2);
});
test('updating a key refreshes it', () => {
  const c = new LRUCache(2);
  c.set('a', 1);
  c.set('b', 2);
  c.set('a', 10);
  c.set('c', 3);
  assert.equal(c.get('a'), 10);
  assert.equal(c.has('b'), false);
});
test('has does not change recency', () => {
  const c = new LRUCache(2);
  c.set('a', 1);
  c.set('b', 2);
  c.has('a');
  c.set('c', 3);
  assert.equal(c.has('a'), false);
});
test('delete', () => {
  const c = new LRUCache(2);
  c.set('a', 1);
  assert.equal(c.delete('a'), true);
  assert.equal(c.delete('a'), false);
  assert.equal(c.size, 0);
});
