import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
const write = (name, text) => {
  const f = path.join(dir, name);
  fs.writeFileSync(f, text);
  return f;
};

test('returns a promise with defaults merged', async () => {
  const p = loadConfig(write('a.json', '{"host":"example.com"}'));
  assert.ok(p instanceof Promise);
  assert.deepEqual(await p, { port: 3000, host: 'example.com' });
});
test('missing file rejects with ENOENT', async () => {
  await assert.rejects(loadConfig(path.join(dir, 'nope.json')), { code: 'ENOENT' });
});
test('invalid JSON', async () => {
  await assert.rejects(loadConfig(write('b.json', '{oops')), /Invalid JSON/);
});
test('port validation', async () => {
  for (const port of [0, 70000, 80.5, '80']) {
    await assert.rejects(loadConfig(write('c.json', JSON.stringify({ port }))), /Invalid port/);
  }
  assert.equal((await loadConfig(write('d.json', '{"port":8080}'))).port, 8080);
});
