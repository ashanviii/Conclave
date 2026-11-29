// Tiny JSON-file persistence for tasks and runs.
import fs from 'node:fs';
import path from 'node:path';
import type { OutputEntry, Run, Task } from '@aggregator/contracts';

const MAX_OUTPUT_ENTRIES = 5000;

interface Db {
  tasks: Record<string, Task>;
  runs: Record<string, Run>;
}

/** Fill in fields that older database versions did not have. */
function normalizeRun(run: Run): Run {
  run.turns ??= [];
  run.pendingApproval = null;
  run.handoffFrom ??= null;
  run.git ??= { commits: [], mergedInto: null, mergedAt: null, prUrl: null, pushedAt: null };
  run.meta ??= {};
  run.baseCommit ??= null;
  for (const e of run.output) e.turn ??= 0;
  return run;
}

export class Store {
  readonly file: string;
  private db: Db = { tasks: {}, runs: {} };
  private timer: NodeJS.Timeout | null = null;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'db.json');
    fs.mkdirSync(dataDir, { recursive: true });
    if (fs.existsSync(this.file)) {
      try {
        this.db = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Db;
      } catch (err) {
        console.error(`[store] Could not read ${this.file}, starting fresh: ${(err as Error).message}`);
      }
    }
    for (const run of Object.values(this.db.runs)) {
      normalizeRun(run);
      // Anything that was running when the server stopped is now orphaned.
      if (run.status === 'running' || run.status === 'queued') {
        run.status = 'interrupted';
        run.endedAt ??= Date.now();
        const turn = run.turns.at(-1);
        if (turn && turn.endedAt === null) Object.assign(turn, { status: 'interrupted', endedAt: run.endedAt });
      }
    }
    this.flushNow();
  }

  save(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flushNow(), 300);
  }

  flushNow(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.db));
    fs.renameSync(tmp, this.file);
  }

  listTasks(): Task[] {
    return Object.values(this.db.tasks).sort((a, b) => b.createdAt - a.createdAt);
  }

  getTask(id: string): Task | undefined {
    return this.db.tasks[id];
  }

  putTask(task: Task): Task {
    this.db.tasks[task.id] = task;
    this.save();
    return task;
  }

  deleteTask(id: string): void {
    const task = this.db.tasks[id];
    if (!task) return;
    for (const runId of task.runIds) delete this.db.runs[runId];
    delete this.db.tasks[id];
    this.save();
  }

  getRun(id: string): Run | undefined {
    return this.db.runs[id];
  }

  runsForTask(taskId: string): Run[] {
    const task = this.db.tasks[taskId];
    return task ? task.runIds.map((id) => this.db.runs[id]).filter((r): r is Run => Boolean(r)) : [];
  }

  putRun(run: Run): Run {
    this.db.runs[run.id] = run;
    this.save();
    return run;
  }

  appendOutput(runId: string, entry: OutputEntry): void {
    const run = this.db.runs[runId];
    if (!run) return;
    run.output.push(entry);
    if (run.output.length > MAX_OUTPUT_ENTRIES) {
      run.output.splice(0, run.output.length - MAX_OUTPUT_ENTRIES);
      run.truncated = true;
    }
    this.save();
  }
}
