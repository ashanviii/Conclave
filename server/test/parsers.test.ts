import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createParser, stripAnsi } from '../src/parsers.ts';

test('claude stream-json: text, tool use, tool result, and final result with meta', () => {
  const p = createParser('claude-stream-json');
  const init = p(JSON.stringify({ type: 'system', subtype: 'init', model: 'm', session_id: 's1' }));
  assert.equal(init.meta?.sessionId, 's1');

  const a = p(JSON.stringify({ type: 'assistant', message: { content: [
    { type: 'text', text: 'Looking at math.js' },
    { type: 'tool_use', name: 'Edit', input: { file_path: 'math.js' } },
  ] } }));
  assert.deepEqual(a.entries.map((e) => e.kind), ['text', 'tool']);
  assert.equal(a.entries[1]?.text, 'Edit: math.js');

  const u = p(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content: 'ok' }] } }));
  assert.equal(u.entries[0]?.kind, 'tool_result');

  const r = p(JSON.stringify({ type: 'result', subtype: 'success', result: 'Done!', total_cost_usd: 0.01, num_turns: 2 }));
  assert.equal(r.entries[0]?.kind, 'result');
  assert.equal(r.meta?.costUsd, 0.01);
});

test('claude stream-json: final result that repeats the last message is collapsed', () => {
  const p = createParser('claude-stream-json');
  p(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Auth failed' }] } }));
  const r = p(JSON.stringify({ type: 'result', is_error: true, result: 'Auth failed' }));
  assert.equal(r.entries[0]?.kind, 'error');
  assert.notEqual(r.entries[0]?.text, 'Auth failed');
});

test('non-JSON lines fall back to text, ANSI is stripped', () => {
  assert.equal(createParser('claude-stream-json')('plain').entries[0]?.text, 'plain');
  assert.equal(stripAnsi('\x1b[32mgreen\x1b[0m'), 'green');
});
