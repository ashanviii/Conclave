import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applySolution, gradeTree, loadTasks, materializeRepo, type EvalTask } from '../src/eval/suite.ts';
import { runEval, type AttemptResult } from '../src/eval/runner.ts';
import { buildReport, scoreAgents, toMarkdown } from '../src/eval/report.ts';

let tmp: string;

before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'conclave-eval-test-'));
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** Write a tiny task to disk: `passes` decides whether its starter code already satisfies the hidden test. */
function fixtureTask(tasksDir: string, id: string, passes: boolean): void {
  const dir = path.join(tasksDir, id);
  fs.mkdirSync(path.join(dir, 'repo', 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'hidden'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'task.json'), JSON.stringify({ title: `Task ${id}`, difficulty: 'easy', category: 'bugfix', prompt: `Do ${id}` }));
  fs.writeFileSync(path.join(dir, 'repo', 'package.json'), '{ "type": "module" }\n');
  fs.writeFileSync(path.join(dir, 'repo', 'src', 'answer.js'), `export const answer = ${passes ? 42 : 0};\n`);
  fs.writeFileSync(
    path.join(dir, 'hidden', 'answer.test.js'),
    "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { answer } from '../src/answer.js';\n" +
      "test('answer', () => assert.equal(answer, 42));\ntest('type', () => assert.equal(typeof answer, 'number'));\n",
  );
}

test('every bundled task fails on its starter code and passes with its reference solution', async () => {
  const tasks = loadTasks();
  assert.ok(tasks.length >= 8, 'expected the bundled suite');
  for (const task of tasks) {
    const dir = materializeRepo(task, path.join(tmp, 'validate', task.id));
    const starter = await gradeTree(task, dir);
    assert.equal(starter.ok, false, `${task.id}: starter code should not pass`);
    applySolution(task, dir);
    const solved = await gradeTree(task, dir);
    assert.equal(solved.ok, true, `${task.id}: reference solution should pass\n${solved.output}`);
    assert.equal(solved.passed, solved.total);
  }
});

test('loadTasks rejects unknown task ids', () => {
  assert.throws(() => loadTasks(undefined, ['does-not-exist']), /Unknown task/);
});

test('hidden tests the agent planted are replaced before grading', async () => {
  const tasksDir = path.join(tmp, 'tasks-cheat');
  fixtureTask(tasksDir, 'cheat', false);
  const [task] = loadTasks(tasksDir) as [EvalTask];
  const dir = materializeRepo(task, path.join(tmp, 'cheat-repo'));
  // An agent writes its own always-passing "hidden" test.
  fs.mkdirSync(path.join(dir, '__eval__'));
  fs.writeFileSync(path.join(dir, '__eval__', 'answer.test.js'), "import test from 'node:test';\ntest('fake', () => {});\n");
  const outcome = await gradeTree(task, dir);
  assert.equal(outcome.ok, false);
  assert.equal(outcome.total, 2);
});

test('runEval grades agents end to end and cleans up', async () => {
  const tasksDir = path.join(tmp, 'tasks-e2e');
  fixtureTask(tasksDir, 'already-done', true);
  fixtureTask(tasksDir, 'impossible', false);
  const tasks = loadTasks(tasksDir);
  const workDir = path.join(tmp, 'work');
  const seen: AttemptResult[] = [];

  const results = await runEval({ tasks, agentIds: ['mock', 'mock-acp'], workDir, timeoutSec: 60, onResult: (r) => seen.push(r) });

  assert.equal(results.length, 4);
  assert.deepEqual(seen, results);
  for (const r of results) {
    assert.equal(r.status, 'completed', `${r.agentId} on ${r.taskId}`);
    assert.equal(r.passed, r.taskId === 'already-done', `${r.agentId} on ${r.taskId}`);
    assert.equal(r.tests.total, 2);
    // Both mocks write a notes file in edit mode, so the diff is non-empty.
    assert.equal(r.diff.files, 1);
    assert.ok(r.diff.insertions > 0);
    assert.ok(r.durationMs !== null && r.durationMs >= 0);
  }
  assert.ok(results.find((r) => !r.passed)?.testOutput?.includes('not ok'));
  // Repos and worktrees are removed unless --keep.
  assert.deepEqual(fs.readdirSync(path.join(workDir, 'repos')), []);
  assert.deepEqual(fs.readdirSync(path.join(workDir, 'data', 'worktrees')), []);

  const report = buildReport({ startedAt: new Date(), agents: ['mock', 'mock-acp'], tasks: tasks.map((t) => t.id), repeat: 1, results });
  for (const s of report.scores) {
    assert.equal(s.solved, 1);
    assert.equal(s.passRate, 0.5);
    assert.equal(s.testPassRate, 0.75); // 2/2 on the solved task, plus the "type" test on the other
  }
  const md = toMarkdown(report);
  assert.match(md, /## Leaderboard/);
  assert.match(md, /\| Task already-done \| easy \| ✅ 2\/2 \| ✅ 2\/2 \|/);
});

test('runEval stops early when asked', async () => {
  const tasksDir = path.join(tmp, 'tasks-stop');
  fixtureTask(tasksDir, 'one', true);
  fixtureTask(tasksDir, 'two', true);
  let started = 0;
  const results = await runEval({
    tasks: loadTasks(tasksDir),
    agentIds: ['mock'],
    workDir: path.join(tmp, 'work-stop'),
    onProgress: (m) => m.startsWith('▶') && started++,
    shouldStop: () => started >= 1,
  });
  assert.equal(results.length, 1);
});

test('scoreAgents ranks by pass rate and gives partial credit', () => {
  const r = (agentId: string, taskId: string, passed: number, total: number, extra: Partial<AttemptResult> = {}): AttemptResult => ({
    taskId,
    title: taskId,
    difficulty: 'medium',
    category: 'feature',
    agentId,
    agentName: agentId.toUpperCase(),
    attempt: 1,
    status: 'completed',
    passed: passed === total,
    tests: { ok: passed === total, passed, failed: total - passed, total, timedOut: false },
    durationMs: 1000,
    costUsd: null,
    model: null,
    diff: { files: 1, insertions: 10, deletions: 2 },
    ...extra,
  });
  const scores = scoreAgents([
    r('a', 't1', 4, 4, { durationMs: 2000, costUsd: 0.1 }),
    r('a', 't2', 1, 4, { durationMs: 4000, costUsd: 0.3, difficulty: 'hard' }),
    r('b', 't1', 4, 4, { durationMs: 1000 }),
    r('b', 't2', 4, 4, { durationMs: 3000, status: 'timeout', passed: false }),
  ]);
  assert.deepEqual(scores.map((s) => s.agentId), ['b', 'a']); // equal pass rate, b has more tests passed
  const [b, a] = scores as [typeof scores[0], typeof scores[0]];
  assert.equal(a.passRate, 0.5);
  assert.equal(a.testPassRate, 5 / 8);
  assert.equal(a.medianDurationMs, 3000);
  assert.ok(Math.abs(a.totalCostUsd! - 0.4) < 1e-9);
  assert.deepEqual(a.byDifficulty, { medium: { attempts: 1, solved: 1 }, hard: { attempts: 1, solved: 0 } });
  assert.equal(a.medianLinesChanged, 12);
  assert.equal(b.totalCostUsd, null);
  assert.equal(b.timeouts, 1);
});
