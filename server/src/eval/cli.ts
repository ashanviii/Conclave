// Command line for the benchmark harness.
//
//   npm run eval -- --agents claude,codex            run every task on two agents
//   npm run eval -- --agents gemini --tasks slugify  run one task
//   npm run eval -- --list                           show tasks and installed agents
//   npm run eval -- --validate                       check the suite itself (no agents)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ROOT, listAgents } from '../agents.ts';
import { applySolution, DEFAULT_TASKS_DIR, gradeTree, loadTasks, materializeRepo, type EvalTask } from './suite.ts';
import { runEval } from './runner.ts';
import { buildReport, toConsoleTable, toMarkdown } from './report.ts';

const HELP = `Conclave eval: benchmark coding agents on tasks with hidden tests.

Usage: npm run eval -- [options]

  --agents <ids>     Comma-separated agent ids to compare (see --list)
  --tasks <ids>      Comma-separated task ids (default: all)
  --repeat <n>       Attempts per task and agent (default: 1)
  --timeout <sec>    Time limit per attempt (default: 600)
  --out <dir>        Where to write reports (default: evals/results)
  --tasks-dir <dir>  Use a different task suite (default: evals/tasks)
  --keep             Keep worktrees so you can inspect what agents did
  --list             List tasks and agents, then exit
  --validate         Check every task: starter code must fail, solution must pass
  -h, --help         Show this help
`;

const { values: args } = parseArgs({
  options: {
    agents: { type: 'string' },
    tasks: { type: 'string' },
    repeat: { type: 'string', default: '1' },
    timeout: { type: 'string', default: '600' },
    out: { type: 'string', default: path.join(ROOT, 'evals', 'results') },
    'tasks-dir': { type: 'string', default: DEFAULT_TASKS_DIR },
    keep: { type: 'boolean', default: false },
    list: { type: 'boolean', default: false },
    validate: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

const csv = (s?: string) => (s ? s.split(',').map((x) => x.trim()).filter(Boolean) : undefined);
const fail = (msg: string): never => {
  console.error(`\n✘ ${msg}\n`);
  process.exit(1);
};

async function main() {
  if (args.help) return console.log(HELP);
  const tasks = loadTasks(args['tasks-dir'], csv(args.tasks));

  if (args.list) return list(tasks);
  if (args.validate) return validate(tasks);

  const agentIds = csv(args.agents);
  if (!agentIds?.length) fail('Pass --agents, for example: npm run eval -- --agents claude,codex  (see --list)');
  const repeat = Math.max(1, Number(args.repeat) || 1);
  const timeoutSec = Math.max(10, Number(args.timeout) || 600);

  const agents = await listAgents({ refresh: true });
  for (const id of agentIds!) {
    const a = agents.find((x) => x.id === id);
    if (!a) fail(`Unknown agent "${id}". Known: ${agents.map((x) => x.id).join(', ')}`);
    if (!a!.available) fail(`${a!.name} is not installed (command "${a!.command}" was not found on PATH)`);
  }

  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  // realpath: expand Windows 8.3 short names (see createWorktree).
  const workDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `conclave-eval-${stamp}-`)));
  console.log(`Conclave eval · ${tasks.length} tasks × ${agentIds!.length} agents × ${repeat} attempt${repeat === 1 ? '' : 's'}\n`);

  const startedAt = new Date();
  let interrupted = false;
  process.once('SIGINT', () => {
    interrupted = true;
    console.log('\nStopping after the current task…');
  });

  const results = await runEval({
    tasks,
    agentIds: agentIds!,
    repeat,
    timeoutSec,
    workDir,
    keep: args.keep,
    onProgress: (m) => console.log(m),
    shouldStop: () => interrupted,
  });

  const report = buildReport({ startedAt, agents: agentIds!, tasks: tasks.map((t) => t.id), repeat, results });
  fs.mkdirSync(args.out!, { recursive: true });
  const base = path.join(args.out!, `eval-${stamp}`);
  fs.writeFileSync(`${base}.json`, JSON.stringify(report, null, 2));
  fs.writeFileSync(`${base}.md`, toMarkdown(report));
  fs.writeFileSync(path.join(args.out!, 'latest.md'), toMarkdown(report));

  console.log(`\n${toConsoleTable(report)}\n`);
  console.log(`Report: ${path.relative(process.cwd(), `${base}.md`)}`);
  if (args.keep) console.log(`Worktrees kept in: ${workDir}`);
  else fs.rmSync(workDir, { recursive: true, force: true });
  if (interrupted) process.exitCode = 130;
}

async function list(tasks: EvalTask[]) {
  console.log('Tasks\n');
  for (const t of tasks) console.log(`  ${t.id.padEnd(20)} ${t.difficulty.padEnd(7)} ${t.category.padEnd(9)} ${t.title}`);
  console.log('\nAgents\n');
  for (const a of await listAgents({ refresh: true })) {
    console.log(`  ${a.id.padEnd(14)} ${(a.available ? 'installed' : 'not installed').padEnd(14)} ${a.name}`);
  }
  console.log('');
}

/** Every task must fail on its starter code and pass with its reference solution. */
async function validate(tasks: EvalTask[]) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'conclave-validate-'));
  let bad = 0;
  try {
    for (const task of tasks) {
      const dir = materializeRepo(task, path.join(tmp, task.id));
      const starter = await gradeTree(task, dir);
      applySolution(task, dir);
      const solved = await gradeTree(task, dir);
      const ok = !starter.ok && solved.ok;
      if (!ok) bad += 1;
      console.log(
        `${ok ? '✔' : '✘'} ${task.id.padEnd(20)} starter ${starter.passed}/${starter.total}  solution ${solved.passed}/${solved.total}` +
          (starter.ok ? '  ← starter already passes; the task is trivial' : '') +
          (!solved.ok ? '  ← reference solution fails' : ''),
      );
      if (!solved.ok) console.log(solved.output.split('\n').filter((l) => /not ok|Error|expected|actual/.test(l)).slice(0, 8).join('\n'));
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(bad ? `\n${bad} task(s) need fixing.` : `\nAll ${tasks.length} tasks are valid.`);
  if (bad) process.exitCode = 1;
}

main().catch((err: Error) => fail(err.message));
