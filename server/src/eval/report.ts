// Scores eval attempts per agent and renders the results as JSON and Markdown.
import type { AttemptResult } from './runner.ts';
import type { Difficulty } from './suite.ts';

export interface AgentScore {
  agentId: string;
  agentName: string;
  attempts: number;
  solved: number;
  /** Share of attempts where every hidden test passed. */
  passRate: number;
  /** Share of individual hidden tests passed, across all attempts (partial credit). */
  testPassRate: number;
  byDifficulty: Partial<Record<Difficulty, { attempts: number; solved: number }>>;
  medianDurationMs: number | null;
  /** Total reported cost, or null when the agent reports none. */
  totalCostUsd: number | null;
  /** Median lines changed (insertions + deletions) on solved attempts. */
  medianLinesChanged: number | null;
  timeouts: number;
  errors: number;
}

export interface EvalReport {
  version: 1;
  startedAt: string;
  finishedAt: string;
  agents: string[];
  tasks: string[];
  repeat: number;
  scores: AgentScore[];
  results: AttemptResult[];
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

export function scoreAgents(results: AttemptResult[]): AgentScore[] {
  const byAgent = new Map<string, AttemptResult[]>();
  for (const r of results) byAgent.set(r.agentId, [...(byAgent.get(r.agentId) ?? []), r]);

  return [...byAgent.values()]
    .map((rs): AgentScore => {
      const solved = rs.filter((r) => r.passed);
      const testsPassed = rs.reduce((n, r) => n + r.tests.passed, 0);
      const testsTotal = rs.reduce((n, r) => n + r.tests.total, 0);
      const costs = rs.map((r) => r.costUsd).filter((c): c is number => c !== null);
      const byDifficulty: AgentScore['byDifficulty'] = {};
      for (const r of rs) {
        const d = (byDifficulty[r.difficulty] ??= { attempts: 0, solved: 0 });
        d.attempts += 1;
        if (r.passed) d.solved += 1;
      }
      return {
        agentId: rs[0]!.agentId,
        agentName: rs[0]!.agentName,
        attempts: rs.length,
        solved: solved.length,
        passRate: solved.length / rs.length,
        testPassRate: testsTotal ? testsPassed / testsTotal : 0,
        byDifficulty,
        medianDurationMs: median(rs.map((r) => r.durationMs).filter((d): d is number => d !== null)),
        totalCostUsd: costs.length ? costs.reduce((a, b) => a + b, 0) : null,
        medianLinesChanged: median(solved.map((r) => r.diff.insertions + r.diff.deletions)),
        timeouts: rs.filter((r) => r.status === 'timeout').length,
        errors: rs.filter((r) => r.error || r.status === 'failed').length,
      };
    })
    .sort((a, b) => b.passRate - a.passRate || b.testPassRate - a.testPassRate || (a.medianDurationMs ?? Infinity) - (b.medianDurationMs ?? Infinity));
}

export function buildReport(opts: { startedAt: Date; agents: string[]; tasks: string[]; repeat: number; results: AttemptResult[] }): EvalReport {
  return {
    version: 1,
    startedAt: opts.startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    agents: opts.agents,
    tasks: opts.tasks,
    repeat: opts.repeat,
    scores: scoreAgents(opts.results),
    results: opts.results,
  };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const secs = (ms: number | null) => (ms === null ? '–' : `${(ms / 1000).toFixed(1)}s`);
const usd = (x: number | null) => (x === null ? '–' : `$${x.toFixed(2)}`);

export function toMarkdown(report: EvalReport): string {
  const lines: string[] = [];
  const minutes = (Date.parse(report.finishedAt) - Date.parse(report.startedAt)) / 60_000;
  lines.push(
    '# Conclave eval results',
    '',
    `${report.tasks.length} tasks × ${report.agents.length} agents × ${report.repeat} attempt${report.repeat === 1 ? '' : 's'} · ` +
      `${report.startedAt.slice(0, 16).replace('T', ' ')} UTC · ${minutes.toFixed(1)} min`,
    '',
    '## Leaderboard',
    '',
    '| Agent | Solved | Pass rate | Tests passed | Easy | Medium | Hard | Median time | Cost | Median lines changed |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  );
  for (const s of report.scores) {
    const d = (k: Difficulty) => (s.byDifficulty[k] ? `${s.byDifficulty[k]!.solved}/${s.byDifficulty[k]!.attempts}` : '–');
    lines.push(
      `| ${s.agentName} | ${s.solved}/${s.attempts} | **${pct(s.passRate)}** | ${pct(s.testPassRate)} | ${d('easy')} | ${d('medium')} | ${d('hard')} | ` +
        `${secs(s.medianDurationMs)} | ${usd(s.totalCostUsd)} | ${s.medianLinesChanged ?? '–'} |`,
    );
  }

  // Task × agent matrix
  const agents = report.scores.map((s) => s.agentId);
  const names = new Map(report.scores.map((s) => [s.agentId, s.agentName]));
  lines.push('', '## By task', '', `| Task | Difficulty | ${agents.map((a) => names.get(a)).join(' | ')} |`, `|---|---|${agents.map(() => ':---:').join('|')}|`);
  for (const taskId of report.tasks) {
    const rs = report.results.filter((r) => r.taskId === taskId);
    if (!rs.length) continue;
    const cells = agents.map((a) => {
      const mine = rs.filter((r) => r.agentId === a);
      if (!mine.length) return '–';
      const solved = mine.filter((r) => r.passed).length;
      const tests = mine.map((r) => `${r.tests.passed}/${r.tests.total}`).join(', ');
      const mark = solved === mine.length ? '✅' : solved ? '🟡' : '❌';
      return `${mark} ${tests}`;
    });
    lines.push(`| ${rs[0]!.title} | ${rs[0]!.difficulty} | ${cells.join(' | ')} |`);
  }

  const failures = report.results.filter((r) => !r.passed && (r.error || r.status !== 'completed'));
  if (failures.length) {
    lines.push('', '## Problems', '');
    for (const r of failures) lines.push(`- **${r.agentName}** on *${r.title}*: ${r.status}${r.error ? ` – ${r.error.split('\n')[0]}` : ''}`);
  }

  lines.push(
    '',
    '---',
    '',
    '*Solved* means every hidden test passed. *Tests passed* gives partial credit across all hidden tests. ' +
      'Agents run in auto-edit mode, each in its own git worktree, and never see the hidden tests. ' +
      'Cost is shown only for agents that report it.',
    '',
  );
  return lines.join('\n');
}

/** A compact table for the terminal. */
export function toConsoleTable(report: EvalReport): string {
  const rows = [['Agent', 'Solved', 'Pass rate', 'Tests', 'Median time', 'Cost']];
  for (const s of report.scores) {
    rows.push([s.agentName, `${s.solved}/${s.attempts}`, pct(s.passRate), pct(s.testPassRate), secs(s.medianDurationMs), usd(s.totalCostUsd)]);
  }
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  return rows.map((r, i) => {
    const line = r.map((c, j) => (j === 0 ? c.padEnd(widths[j]!) : c.padStart(widths[j]!))).join('   ');
    return i === 0 ? `${line}\n${widths.map((w) => '─'.repeat(w)).join('   ')}` : line;
  }).join('\n');
}
