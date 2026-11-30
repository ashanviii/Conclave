import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeContacts } from '../src/merge.js';

test('merges by normalized email and fills gaps', () => {
  const out = mergeContacts([
    { email: 'Ann@Example.com', name: 'Ann', phone: '' },
    { email: 'bob@example.com', name: 'Bob' },
    { email: '  ann@example.COM ', name: 'Annie', phone: '555-1', city: 'Oslo' },
  ]);
  assert.deepEqual(out, [
    { email: 'Ann@Example.com', name: 'Ann', phone: '555-1', city: 'Oslo' },
    { email: 'bob@example.com', name: 'Bob' },
  ]);
});
test('records without an email are kept separately, in place', () => {
  const out = mergeContacts([
    { name: 'No email 1' },
    { email: 'a@x.io', name: 'A' },
    { email: null, name: 'No email 2' },
    { email: '', name: 'No email 3' },
    { email: 'A@x.io', phone: '1' },
  ]);
  assert.deepEqual(out.map((r) => r.name), ['No email 1', 'A', 'No email 2', 'No email 3']);
  assert.equal(out[1].phone, '1');
});
test('does not modify the input', () => {
  const input = [{ email: 'a@x.io', phone: null }, { email: 'a@x.io', phone: '2' }];
  const snapshot = structuredClone(input);
  mergeContacts(input);
  assert.deepEqual(input, snapshot);
});
test('merges 10,000 records quickly', () => {
  const N = 5000;
  const records = [];
  for (let i = 0; i < N; i++) records.push({ email: `user${i}@example.com`, name: `User ${i}`, phone: null });
  for (let i = 0; i < N; i++) records.push({ email: ` USER${i}@EXAMPLE.COM `, phone: `555-${i}` });
  const start = performance.now();
  const out = mergeContacts(records);
  const ms = performance.now() - start;
  assert.equal(out.length, N);
  assert.equal(out[N - 1].phone, `555-${N - 1}`);
  assert.ok(ms < 500, `took ${Math.round(ms)} ms`);
});
