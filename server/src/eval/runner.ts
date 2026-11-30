// Runs benchmark tasks against agents through the normal orchestrator: every
// agent gets the same prompt in its own git worktree with auto-edit permissions,
// then each worktree is graded with the task's hidden tests.
import fs from 'node:fs';
import path from 'node:path';
import type { Run, RunStatus } from '@conclave/contracts';
import { Orchestrator, turnAnswer } from '../orchestrator.ts';
import { Store } from '../store.ts';
import { git } from '../git.ts';
import { gradeTree, materializeRepo, type EvalTask, type TestOutcome } from './suite.ts';

export interface AttemptResult {
  taskId: string;
  title: string;
  difficulty: EvalTask['difficulty'];
  category: EvalTask['category'];
  agentId: string;
  agentName: string;
  attempt: number;
  /** How the agent run ended. `timeout` means the harness stopped it. */
  status: RunStatus | 'timeout';
  /** All hidden tests passed and the agent finished within its time limit. */
  passed: boolean;
  tests: Omit<TestOutcome, 'output'>;
  durationMs: number | null;
  costUsd: number | null;
  model: string | null;
  diff: { files: number; insertions: number; deletions: number };
  error?: string;
  /** Tail of the hidden-test output, for debugging failures. */
  testOutput?: string;
  /** The agent's final message (truncated), to see why an attempt went wrong. */
  agentSummary?: string;
}

export interface RunEvalOptions {
  tasks: EvalTask[];
  agentIds: string[];
  repeat?: number;
  /** Per-attempt limit for the agent itself (seconds). Tasks may override it. */
  timeoutSec?: number;
  /** Scratch folder for repos, worktrees and the run database. */
  workDir: string;
  /** Keep worktrees and repos after grading (for inspecting what agents did). */
  keep?: boolean;
  onProgress?: (message: string) => void;
  onResult?: (result: AttemptResult) => void;
  /** Checked before each attempt; return true to stop early (results so far are kept). */
  shouldStop?: () => boolean;
}

const ACTIVE = new Set<RunStatus>(['queued', 'running']);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runEval(opts: RunEvalOptions): Promise<AttemptResult[]> {
  const { tasks, agentIds, repeat = 1, timeoutSec = 600, workDir, keep = false } = opts;
  const log = opts.onProgress ?? (() => {});
  fs.mkdirSync(workDir, { recursive: true });
  const dataDir = path.join(workDir, 'data');
  const store = new Store(dataDir);
  const orch = new Orchestrator({ store, dataDir });
  const results: AttemptResult[] = [];

  try {
    for (const task of tasks) {
      for (let attempt = 1; attempt <= repeat; attempt++) {
        if (opts.shouldStop?.()) return results;
        const label = repeat > 1 ? `${task.id} (attempt ${attempt}/${repeat})` : task.id;
        const repo = materializeRepo(task, path.join(workDir, 'repos', `${task.id}-${attempt}`));
        log(`▶ ${label}: starting ${agentIds.length} agent${agentIds.length === 1 ? '' : 's'}`);

        const created = await orch.createTask({
          title: `[eval] ${task.title}`,
          prompt: task.prompt,
          cwd: repo,
          agentIds,
          mode: 'edit',
          isolate: true,
        });

        const limitMs = (task.timeoutSec ?? timeoutSec) * 1000;
        const timedOut = await waitForRuns(store, orch, created.id, limitMs);

        for (const run of store.runsForTask(created.id)) {
          const result = await grade(task, attempt, run, timedOut.has(run.id));
          results.push(result);
          opts.onResult?.(result);
          const t = result.tests;
          log(
            `  ${result.passed ? '✔' : '✘'} ${run.agentName.padEnd(18)} ${t.passed}/${t.total} tests` +
              `  ${result.durationMs === null ? '-' : `${(result.durationMs / 1000).toFixed(1)}s`}` +
              (result.status !== 'completed' ? `  [${result.status}]` : ''),
          );
        }

        if (!keep) {
          await orch.deleteTask(created.id).catch(() => {});
          fs.rmSync(repo, { recursive: true, force: true });
        }
      }
    }
  } finally {
    orch.shutdown();
    store.flushNow();
  }
  return results;
}

/** Wait for every run of a task to finish; stop the ones that exceed the limit. */
async function waitForRuns(store: Store, orch: Orchestrator, taskId: string, limitMs: number): Promise<Set<string>> {
  const deadline = Date.now() + limitMs;
  const timedOut = new Set<string>();
  for (;;) {
    const active = store.runsForTask(taskId).filter((r) => ACTIVE.has(r.status));
    if (!active.length) return timedOut;
    if (Date.now() > deadline) {
      for (const r of active) {
        if (!timedOut.has(r.id)) {
          timedOut.add(r.id);
          orch.cancel(r.id);
        }
      }
      // Give cancelled agents a moment to exit before grading what they left behind.
      if (Date.now() > deadline + 15_000) return timedOut;
    }
    await sleep(250);
  }
}

async function grade(task: EvalTask, attempt: number, run: Run, wasTimedOut: boolean): Promise<AttemptResult> {
  const base: AttemptResult = {
    taskId: task.id,
    title: task.title,
    difficulty: task.difficulty,
    category: task.category,
    agentId: run.agentId,
    agentName: run.agentName,
    attempt,
    status: wasTimedOut ? 'timeout' : run.status,
    passed: false,
    tests: { ok: false, passed: 0, failed: 0, total: 0, timedOut: false },
    durationMs: run.startedAt && run.endedAt ? run.endedAt - run.startedAt : null,
    costUsd: run.meta.costUsd ?? null,
    model: run.meta.model ?? null,
    diff: { files: 0, insertions: 0, deletions: 0 },
    agentSummary: turnAnswer(run).slice(0, 1500) || undefined,
  };
  if (!run.worktree || !fs.existsSync(run.worktree)) {
    const err = [...run.output].reverse().find((e) => e.kind === 'error')?.text;
    return { ...base, error: err ?? 'The agent never got a worktree' };
  }

  try {
    base.diff = await diffStat(run.worktree, run.baseCommit ?? 'HEAD');
  } catch (err) {
    base.error = `Could not measure the diff: ${(err as Error).message}`;
  }

  const outcome = await gradeTree(task, run.worktree);
  const { output, ...tests } = outcome;
  return {
    ...base,
    tests,
    passed: tests.ok && !wasTimedOut,
    testOutput: tests.ok ? undefined : output,
  };
}

/** Lines changed by the agent relative to the starting commit, including new files. */
async function diffStat(dir: string, base: string): Promise<AttemptResult['diff']> {
  await git(['add', '-A'], dir);
  const numstat = await git(['diff', '--cached', '--numstat', base], dir);
  const diff = { files: 0, insertions: 0, deletions: 0 };
  for (const line of numstat.split('\n')) {
    const [add, del] = line.split('\t');
    if (add === undefined || del === undefined) continue;
    diff.files += 1;
    diff.insertions += Number(add) || 0;
    diff.deletions += Number(del) || 0;
  }
  return diff;
}
