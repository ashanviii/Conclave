import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { DiffResult, GitActionResult, Run, RunSummary, TaskWithRuns } from '@aggregator/contracts';
import { createServer } from '../src/index.ts';

process.env.MOCK_AGENT_DELAY_MS = '10';

let ctx: ReturnType<typeof createServer>;
let base: string;
let tmp: string;
let repo: string;

const g = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aggregator-test-'));
  repo = path.join(tmp, 'repo');
  fs.mkdirSync(repo);
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 'test@example.com');
  g('config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'README.md'), '# test\n');
  g('add', '.');
  g('commit', '-qm', 'init');

  ctx = createServer({ dataDir: path.join(tmp, 'data') });
  await new Promise<void>((r) => ctx.server.listen(0, '127.0.0.1', r));
  const addr = ctx.server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});

after(async () => {
  // Worktrees must be removed before deleting the temp dir.
  for (const t of ctx.store.listTasks()) await ctx.orch.deleteTask(t.id).catch(() => {});
  ctx.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<{ status: number; body: T }> {
  const res = await fetch(base + url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (res.status === 204 ? null : await res.json()) as T };
}

const getTask = async (id: string) => (await api<TaskWithRuns<Run>>('GET', `/api/tasks/${id}`)).body;

async function waitFor<T>(fn: () => Promise<T | undefined | false>, what: string): Promise<T> {
  for (let i = 0; i < 300; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timeout waiting for ${what}`);
}

const idle = (r: { status: string }) => !['queued', 'running'].includes(r.status);
const waitForTask = (id: string) => waitFor(async () => {
  const t = await getTask(id);
  return t.runs.every(idle) && t;
}, 'runs to finish');
const waitForRun = (taskId: string, runId: string, pred: (r: Run) => boolean) => waitFor(async () => {
  const r = (await getTask(taskId)).runs.find((x) => x.id === runId);
  return r && pred(r) && r;
}, 'run state');
/** Output as the UI renders it: streamed chunks (append) join without a newline. */
const text = (r: Run) => r.output.map((e, i) => (i && !e.append ? `\n${e.text}` : e.text)).join('');

test('lists CLI and ACP agents without server-only fields', async () => {
  const { body } = await api<Record<string, unknown>[]>('GET', '/api/agents');
  const mock = body.find((a) => a.id === 'mock');
  const acp = body.find((a) => a.id === 'mock-acp');
  assert.ok(mock?.available && acp?.available);
  assert.equal(acp.protocol, 'acp');
  assert.equal(mock.build, undefined);
});

test('rejects invalid task input', async () => {
  assert.equal((await api('POST', '/api/tasks', { prompt: '', cwd: repo, agentIds: ['mock'] })).status, 400);
  assert.equal((await api('POST', '/api/tasks', { prompt: 'x', cwd: path.join(tmp, 'nope'), agentIds: ['mock'] })).status, 400);
  assert.equal((await api('POST', '/api/tasks', { prompt: 'x', cwd: repo, agentIds: ['does-not-exist'] })).status, 400);
  assert.equal((await api('POST', '/api/tasks', { prompt: 'x', cwd: repo, agentIds: ['mock'], mode: 'yolo' })).status, 400);
});

test('fans out to agents in isolated worktrees with per-run diffs', async () => {
  const { status, body: task } = await api<TaskWithRuns>('POST', '/api/tasks', {
    prompt: 'Add some notes', cwd: repo, agentIds: ['mock', 'mock-acp'], mode: 'edit', isolate: true,
  });
  assert.equal(status, 201);
  const done = await waitForTask(task.id);
  assert.equal(done.runs.length, 2);
  for (const run of done.runs) {
    assert.equal(run.status, 'completed', text(run));
    assert.ok(run.worktree && run.branch?.startsWith(`agent/${run.agentId}-`));
    const { body: d } = await api<DiffResult>('GET', `/api/runs/${run.id}/diff`);
    assert.match(d.patch, run.agentId === 'mock' ? /MOCK_AGENT_NOTES\.md/ : /MOCK_ACP_NOTES\.md/);
  }
  assert.match(text(done.runs.find((r) => r.agentId === 'mock-acp')!), /Auto-approved/);
  assert.ok(!fs.existsSync(path.join(repo, 'MOCK_AGENT_NOTES.md')), 'main checkout must stay untouched');
});

test('ask mode: ACP agent waits for approval; approving lets it write', async () => {
  const { body: task } = await api<TaskWithRuns>('POST', '/api/tasks', { prompt: 'Write notes', cwd: repo, agentIds: ['mock-acp'], mode: 'ask', isolate: true });
  const runId = task.runs[0]!.id;
  const waiting = await waitForRun(task.id, runId, (r) => r.pendingApproval !== null);
  assert.equal(waiting.status, 'running');
  assert.match(waiting.pendingApproval!.title, /MOCK_ACP_NOTES/);

  // Wrong approval id is rejected.
  assert.equal((await api('POST', `/api/runs/${runId}/approval`, { approvalId: 'nope', optionId: 'allow' })).status, 409);
  await api('POST', `/api/runs/${runId}/approval`, { approvalId: waiting.pendingApproval!.id, optionId: 'allow' });
  const done = await waitForRun(task.id, runId, idle);
  assert.equal(done.status, 'completed', text(done));
  assert.ok(fs.existsSync(path.join(done.worktree!, 'MOCK_ACP_NOTES.md')));
});

test('ask mode: declining an approval means no file is written', async () => {
  const { body: task } = await api<TaskWithRuns>('POST', '/api/tasks', { prompt: 'Write notes', cwd: repo, agentIds: ['mock-acp'], mode: 'ask', isolate: true });
  const runId = task.runs[0]!.id;
  const waiting = await waitForRun(task.id, runId, (r) => r.pendingApproval !== null);
  await api('POST', `/api/runs/${runId}/approval`, { approvalId: waiting.pendingApproval!.id, optionId: 'reject' });
  const done = await waitForRun(task.id, runId, idle);
  assert.equal(done.status, 'completed');
  assert.match(text(done), /Permission rejected/);
  assert.ok(!fs.existsSync(path.join(done.worktree!, 'MOCK_ACP_NOTES.md')));
});

test('read-only mode: ACP permission requests are auto-declined', async () => {
  const { body: task } = await api<TaskWithRuns>('POST', '/api/tasks', { prompt: 'Write notes', cwd: repo, agentIds: ['mock-acp'], mode: 'plan', isolate: true });
  const done = await waitForTask(task.id);
  assert.match(text(done.runs[0]!), /Auto-declined/);
  assert.ok(!fs.existsSync(path.join(done.runs[0]!.worktree!, 'MOCK_ACP_NOTES.md')));
});

test('stopping a run that waits for approval cancels it', async () => {
  const { body: task } = await api<TaskWithRuns>('POST', '/api/tasks', { prompt: 'Write notes', cwd: repo, agentIds: ['mock-acp'], mode: 'ask', isolate: true });
  const runId = task.runs[0]!.id;
  await waitForRun(task.id, runId, (r) => r.pendingApproval !== null);
  await api('POST', `/api/runs/${runId}/cancel`);
  const done = await waitForRun(task.id, runId, idle);
  assert.equal(done.status, 'cancelled');
  assert.equal(done.pendingApproval, null);
});

test('follow-up on an ACP agent continues the same live session', async () => {
  const { body: task } = await api<TaskWithRuns>('POST', '/api/tasks', { prompt: 'First message', cwd: repo, agentIds: ['mock-acp'], mode: 'edit', isolate: true });
  const runId = task.runs[0]!.id;
  await waitForTask(task.id);
  const { status } = await api<RunSummary>('POST', `/api/runs/${runId}/messages`, { prompt: 'Second message' });
  assert.equal(status, 200);
  const done = await waitForRun(task.id, runId, (r) => r.turns.length === 2 && idle(r));
  assert.equal(done.status, 'completed');
  assert.match(text(done), /message #2 in this session/);
  assert.equal(done.output.filter((e) => e.kind === 'user').length, 2);
  assert.ok(done.output.some((e) => e.turn === 1));
});

test('follow-up on a CLI agent replays the conversation as a transcript', async () => {
  const { body: task } = await api<TaskWithRuns>('POST', '/api/tasks', { prompt: 'First', cwd: repo, agentIds: ['mock'], mode: 'edit', isolate: true });
  const runId = task.runs[0]!.id;
  await waitForTask(task.id);
  await api('POST', `/api/runs/${runId}/messages`, { prompt: 'Now do more' });
  const done = await waitForRun(task.id, runId, (r) => r.turns.length === 2 && idle(r));
  assert.match(text(done), /You are continuing an earlier conversation/);
  const notes = fs.readFileSync(path.join(done.worktree!, 'MOCK_AGENT_NOTES.md'), 'utf8');
  assert.match(notes, /### User \(new message\)\nNow do more/);
});

test('follow-up is rejected while the agent is still working', async () => {
  const { body: task } = await api<TaskWithRuns>('POST', '/api/tasks', { prompt: 'Write notes', cwd: repo, agentIds: ['mock-acp'], mode: 'ask', isolate: true });
  const runId = task.runs[0]!.id;
  await waitForRun(task.id, runId, (r) => r.pendingApproval !== null);
  assert.equal((await api('POST', `/api/runs/${runId}/messages`, { prompt: 'hi' })).status, 409);
  await api('POST', `/api/runs/${runId}/cancel`);
  await waitForTask(task.id);
});

test('handoff starts another agent from the first agent\'s branch', async () => {
  const { body: task } = await api<TaskWithRuns>('POST', '/api/tasks', { prompt: 'Start the work', cwd: repo, agentIds: ['mock'], mode: 'edit', isolate: true });
  const sourceId = task.runs[0]!.id;
  await waitForTask(task.id);
  const { status, body: next } = await api<RunSummary>('POST', `/api/runs/${sourceId}/handoff`, { agentId: 'mock-acp', note: 'Finish it' });
  assert.equal(status, 201);
  assert.equal(next.handoffFrom?.runId, sourceId);
  const done = await waitForTask(task.id);
  const target = done.runs.find((r) => r.id === next.id)!;
  const source = done.runs.find((r) => r.id === sourceId)!;
  assert.equal(target.status, 'completed', text(target));
  assert.equal(source.git.commits.length, 1, 'source work is checkpointed before handoff');
  // The second agent sees the first agent's file in its own worktree.
  assert.ok(fs.existsSync(path.join(target.worktree!, 'MOCK_AGENT_NOTES.md')));
  assert.match(target.turns[0]!.prompt, /taking over a coding task from another agent \(Mock CLI Agent\)/);
  assert.match(target.turns[0]!.prompt, /Finish it/);
});

test('commit then merge brings an agent\'s branch into the user\'s checkout', async () => {
  const { body: task } = await api<TaskWithRuns>('POST', '/api/tasks', { prompt: 'Make notes', cwd: repo, agentIds: ['mock'], mode: 'edit', isolate: true });
  const runId = task.runs[0]!.id;
  await waitForTask(task.id);

  const c = await api<GitActionResult>('POST', `/api/runs/${runId}/commit`, { message: 'Add notes' });
  assert.equal(c.status, 200);
  assert.match(c.body.message, /Committed/);
  assert.match((await api<GitActionResult>('POST', `/api/runs/${runId}/commit`, {})).body.message, /Nothing to commit/);

  // Diff still shows committed changes (it compares against the run's base commit).
  assert.match((await api<DiffResult>('GET', `/api/runs/${runId}/diff`)).body.patch, /MOCK_AGENT_NOTES/);

  const m = await api<GitActionResult>('POST', `/api/runs/${runId}/merge`);
  assert.equal(m.status, 200, JSON.stringify(m.body));
  assert.equal(m.body.run.git.mergedInto, 'main');
  assert.ok(fs.existsSync(path.join(repo, 'MOCK_AGENT_NOTES.md')));
  g('reset', '-q', '--hard', 'HEAD~1'); // undo for the remaining tests
});

test('git actions are refused for non-isolated runs', async () => {
  const { body: task } = await api<TaskWithRuns>('POST', '/api/tasks', { prompt: 'Look around', cwd: repo, agentIds: ['mock'], mode: 'plan', isolate: false });
  await waitForTask(task.id);
  assert.equal((await api('POST', `/api/runs/${task.runs[0]!.id}/merge`)).status, 400);
});

test('reports failures with exit code and stderr', async () => {
  const { body: task } = await api<TaskWithRuns>('POST', '/api/tasks', { prompt: 'please fail', cwd: repo, agentIds: ['mock', 'mock-acp'] });
  const done = await waitForTask(task.id);
  const cli = done.runs.find((r) => r.agentId === 'mock')!;
  const acp = done.runs.find((r) => r.agentId === 'mock-acp')!;
  assert.equal(cli.status, 'failed');
  assert.equal(cli.exitCode, 1);
  assert.ok(cli.output.some((e) => e.kind === 'stderr'));
  assert.equal(acp.status, 'failed');
  assert.match(text(acp), /asked to fail/);
});

test('deleting a task removes its worktrees', async () => {
  const { body: task } = await api<TaskWithRuns>('POST', '/api/tasks', { prompt: 'x', cwd: repo, agentIds: ['mock'], mode: 'edit', isolate: true });
  const done = await waitForTask(task.id);
  const wt = done.runs[0]!.worktree!;
  assert.ok(fs.existsSync(wt));
  assert.equal((await api('DELETE', `/api/tasks/${task.id}`)).status, 204);
  assert.ok(!fs.existsSync(wt));
});
