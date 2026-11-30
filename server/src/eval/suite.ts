// Benchmark tasks: loading them, materializing their starter repo, and grading
// a working tree with the task's hidden tests.
//
// A task lives in evals/tasks/<id>/:
//   task.json   { title, category, difficulty, prompt, timeoutSec? }
//   repo/       the starter project the agent sees
//   hidden/     *.test.js files the agent never sees; copied in only for grading
//   solution/   a reference solution, used only to validate the task itself
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { ROOT } from '../agents.ts';

export type Difficulty = 'easy' | 'medium' | 'hard';
export type Category = 'bugfix' | 'feature' | 'refactor' | 'performance';

export interface EvalTask {
  id: string;
  title: string;
  category: Category;
  difficulty: Difficulty;
  prompt: string;
  timeoutSec?: number;
  dir: string;
}

export interface TestOutcome {
  ok: boolean;
  passed: number;
  failed: number;
  total: number;
  timedOut: boolean;
  output: string;
}

export const DEFAULT_TASKS_DIR = path.join(ROOT, 'evals', 'tasks');
/** Folder the hidden tests are copied into, at the root of the graded tree. */
export const HIDDEN_DIR = '__eval__';

export function loadTasks(tasksDir = DEFAULT_TASKS_DIR, only?: string[]): EvalTask[] {
  if (!fs.existsSync(tasksDir)) throw new Error(`Tasks folder not found: ${tasksDir}`);
  const tasks = fs
    .readdirSync(tasksDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(tasksDir, d.name, 'task.json')))
    .map((d): EvalTask => {
      const dir = path.join(tasksDir, d.name);
      const spec = JSON.parse(fs.readFileSync(path.join(dir, 'task.json'), 'utf8')) as Partial<Omit<EvalTask, 'id' | 'dir'>> & { title: string; prompt: string };
      for (const key of ['title', 'prompt'] as const) {
        if (!spec[key]) throw new Error(`${d.name}/task.json is missing "${key}"`);
      }
      for (const sub of ['repo', 'hidden']) {
        if (!fs.existsSync(path.join(dir, sub))) throw new Error(`${d.name} is missing its ${sub}/ folder`);
      }
      return { category: 'feature', difficulty: 'medium', ...spec, id: d.name, dir };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  if (!only?.length) return tasks;
  const unknown = only.filter((id) => !tasks.some((t) => t.id === id));
  if (unknown.length) throw new Error(`Unknown task(s): ${unknown.join(', ')}. Available: ${tasks.map((t) => t.id).join(', ')}`);
  return tasks.filter((t) => only.includes(t.id));
}

/** Copy the task's starter project into dest and make it a fresh git repo with one commit. */
export function materializeRepo(task: EvalTask, dest: string): string {
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(path.join(task.dir, 'repo'), dest, { recursive: true });
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Conclave Eval', '-c', 'user.email=eval@localhost', '-c', 'core.autocrlf=false', ...args], {
      cwd: dest,
      stdio: 'pipe',
    });
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', `Starter code for ${task.id}`);
  return dest;
}

/** Copy the reference solution over a tree (used to validate tasks). */
export function applySolution(task: EvalTask, dir: string): void {
  const solution = path.join(task.dir, 'solution');
  if (!fs.existsSync(solution)) throw new Error(`${task.id} has no solution/ folder`);
  fs.cpSync(solution, dir, { recursive: true, force: true });
}

/**
 * Copy the hidden tests into dir/__eval__ (replacing anything the agent put there)
 * and run them with node's test runner.
 */
export async function gradeTree(task: EvalTask, dir: string, timeoutMs = 60_000): Promise<TestOutcome> {
  const target = path.join(dir, HIDDEN_DIR);
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(path.join(task.dir, 'hidden'), target, { recursive: true });
  return runNodeTests(dir, `${HIDDEN_DIR}/**/*.test.js`, timeoutMs);
}

function runNodeTests(cwd: string, pattern: string, timeoutMs: number): Promise<TestOutcome> {
  return new Promise((resolve) => {
    // A clean environment: when the harness itself runs under `node --test`,
    // NODE_TEST_CONTEXT would make the child report to the parent instead of stdout.
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: '' };
    delete env.NODE_TEST_CONTEXT;
    const child = spawn(process.execPath, ['--test', '--test-reporter=tap', pattern], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let output = '';
    child.stdout.on('data', (d: Buffer) => (output += d));
    child.stderr.on('data', (d: Buffer) => (output += d));
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      const count = (name: string) => Number(output.match(new RegExp(`^# ${name} (\\d+)`, 'm'))?.[1] ?? 0);
      const passed = count('pass');
      const failed = count('fail') + count('cancelled');
      const total = count('tests');
      resolve({ ok: code === 0 && !timedOut && total > 0 && failed === 0, passed, failed, total, timedOut, output: output.slice(-4000) });
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, passed: 0, failed: 0, total: 0, timedOut: false, output: err.message });
    });
  });
}
