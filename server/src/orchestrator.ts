// Orchestrator: creates tasks, fans a prompt out to several agents, runs
// conversation turns, brokers approvals, hands work between agents, and ships
// results with git. It never talks to an agent directly; drivers.ts does that.
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import type {
  ApprovalResponse,
  CreateTaskRequest,
  DiffResult,
  GitActionResult,
  HandoffRequest,
  Mode,
  NewEntry,
  OutputEntry,
  PendingApproval,
  PermissionKind,
  Run,
  RunMeta,
  RunStatus,
  RunSummary,
  Task,
  Turn,
  TurnSource,
} from '@aggregator/contracts';
import { commandExists, effectiveMode, getAgent, type ResolvedAgent } from './agents.ts';
import { createSession, type AgentSession, type ApprovalRequest } from './drivers.ts';
import * as gitOps from './git.ts';
import { truncate } from './parsers.ts';
import type { Store } from './store.ts';

const MODES = new Set<Mode>(['plan', 'ask', 'edit']);
const ACTIVE = new Set<RunStatus>(['queued', 'running']);

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function summary(run: Run): RunSummary {
  const { output, ...rest } = run;
  return { ...rest, outputCount: output.length };
}

/** The agent's final answer for a turn (used for transcripts, handoffs and PR bodies). */
export function turnAnswer(run: Run, turn = run.turns.length - 1): string {
  const entries = run.output.filter((e) => e.turn === turn);
  const result = entries.findLast((e) => e.kind === 'result');
  if (result && result.text !== 'Finished.') return truncate(result.text, 6000);
  let text = '';
  for (const e of entries) if (e.kind === 'text') text += e.append ? e.text : `${text ? '\n' : ''}${e.text}`;
  return truncate(text.trim(), 6000);
}

function transcriptPrompt(run: Run, previous: Turn[], prompt: string): string {
  const history = previous
    .map((t) => `### User\n${truncate(t.prompt, 4000)}\n\n### Assistant\n${turnAnswer(run, t.index) || '(no reply recorded)'}`)
    .join('\n\n');
  return `You are continuing an earlier conversation in this working directory. Here is the conversation so far:\n\n${history}\n\n### User (new message)\n${prompt}`;
}

interface LaunchOptions {
  prompt: string;
  source: TurnSource;
  baseRef?: string;
  handoffFrom?: Run['handoffFrom'];
}

export class Orchestrator extends EventEmitter {
  private readonly store: Store;
  private readonly worktreesDir: string;
  private readonly sessions = new Map<string, AgentSession>();
  private readonly approvals = new Map<string, { id: string; resolve: (optionId: string | null) => void }>();

  constructor(opts: { store: Store; dataDir: string }) {
    super();
    this.store = opts.store;
    this.worktreesDir = path.join(opts.dataDir, 'worktrees');
  }

  // ---- Tasks and runs ---------------------------------------------------------

  async createTask(req: Partial<CreateTaskRequest>): Promise<Task> {
    const prompt = String(req.prompt ?? '').trim();
    const mode = req.mode ?? 'plan';
    if (!prompt) throw new HttpError(400, 'Prompt is required');
    if (!req.cwd || !fs.existsSync(req.cwd) || !fs.statSync(req.cwd).isDirectory()) {
      throw new HttpError(400, `Working directory does not exist: ${req.cwd}`);
    }
    if (!MODES.has(mode)) throw new HttpError(400, `Invalid mode: ${mode}`);
    if (!Array.isArray(req.agentIds) || req.agentIds.length === 0) throw new HttpError(400, 'Select at least one agent');
    const agents: ResolvedAgent[] = [];
    for (const id of req.agentIds) agents.push(await this.requireAgent(id));

    const task: Task = {
      id: randomUUID(),
      title: (req.title || prompt.split('\n')[0] || prompt).slice(0, 80),
      prompt,
      cwd: path.resolve(req.cwd),
      mode,
      isolate: Boolean(req.isolate),
      createdAt: Date.now(),
      runIds: [],
    };
    this.store.putTask(task);
    this.emit('task', task);
    for (const agent of agents) this.launch(task, agent, { prompt, source: 'initial' });
    return task;
  }

  async rerun(runId: string): Promise<RunSummary> {
    const { run: old, task } = this.requireRun(runId);
    const agent = await this.requireAgent(old.agentId);
    return summary(this.launch(task, agent, { prompt: task.prompt, source: 'initial' }));
  }

  /** Continue the conversation with the same agent (same worktree, same session when possible). */
  async sendMessage(runId: string, prompt: string): Promise<RunSummary> {
    prompt = String(prompt ?? '').trim();
    if (!prompt) throw new HttpError(400, 'Message is required');
    const { run, task } = this.requireIdleRun(runId);
    if (!fs.existsSync(run.cwd)) throw new HttpError(409, `Working directory no longer exists: ${run.cwd}`);
    const agent = await this.requireAgent(run.agentId);
    this.runTurn(task, agent, run, prompt, 'follow-up').catch((err: Error) => this.failRun(run, err));
    return summary(run);
  }

  /** Start a different agent on this task, picking up from this run's work. */
  async handoff(runId: string, req: Partial<HandoffRequest>): Promise<RunSummary> {
    const { run: source, task } = this.requireIdleRun(runId);
    const agent = await this.requireAgent(String(req.agentId ?? ''));

    let baseRef: string | undefined;
    let stat = '';
    if (source.worktree && source.branch && fs.existsSync(source.worktree)) {
      const sha = await gitOps.commitAll(source.worktree, `checkpoint: ${source.agentName} work before handoff`);
      if (sha) {
        source.git.commits.push(sha);
        this.store.putRun(source);
        this.emit('run', summary(source));
        this.push(source, [{ kind: 'info', text: `Committed checkpoint ${sha.slice(0, 7)} for handoff to ${agent.name}` }]);
      }
      baseRef = source.branch;
      if (source.baseCommit) stat = await gitOps.git(['diff', '--stat', source.baseCommit, 'HEAD'], source.worktree).catch(() => '');
    } else {
      stat = (await gitOps.diff(source.cwd).catch(() => null))?.stat ?? '';
    }

    const answer = turnAnswer(source);
    const prompt = [
      `You are taking over a coding task from another agent (${source.agentName}).`,
      `## Original task\n${task.prompt}`,
      `## ${source.agentName}'s final report\n${answer || '(no summary was produced)'}`,
      stat.trim() ? `## Their changes (already present in your working directory)\n${stat.trim()}` : '## Their changes\nThey made no file changes.',
      `## Your instructions\n${req.note?.trim() || 'Review their work, fix anything wrong or incomplete, and finish the task.'}`,
    ].join('\n\n');

    return summary(this.launch(task, agent, { prompt, source: 'handoff', baseRef, handoffFrom: { runId: source.id, agentName: source.agentName } }));
  }

  cancel(runId: string): RunSummary {
    const { run } = this.requireRun(runId);
    if (!ACTIVE.has(run.status)) return summary(run);
    this.clearApproval(run);
    this.sessions.get(runId)?.cancel();
    return summary(run);
  }

  respondApproval(runId: string, res: Partial<ApprovalResponse>): RunSummary {
    const { run } = this.requireRun(runId);
    const pending = this.approvals.get(runId);
    if (!pending || pending.id !== res.approvalId || !run.pendingApproval) throw new HttpError(409, 'This approval is no longer pending');
    const option = res.optionId ? run.pendingApproval.options.find((o) => o.optionId === res.optionId) : undefined;
    if (res.optionId && !option) throw new HttpError(400, `Unknown option: ${res.optionId}`);
    this.approvals.delete(runId);
    run.pendingApproval = null;
    this.store.putRun(run);
    this.emit('run', summary(run));
    this.push(run, [{ kind: 'approval', text: `You chose: ${option?.name ?? 'Decline'}` }]);
    pending.resolve(option?.optionId ?? null);
    return summary(run);
  }

  async diff(runId: string): Promise<DiffResult> {
    const { run } = this.requireRun(runId);
    if (!fs.existsSync(run.cwd)) return { isRepo: false, stat: '', patch: '', note: 'Directory no longer exists' };
    const result = await gitOps.diff(run.cwd, run.worktree && run.baseCommit ? run.baseCommit : 'HEAD');
    return { ...result, shared: !run.worktree };
  }

  async deleteTask(taskId: string): Promise<void> {
    const task = this.store.getTask(taskId);
    if (!task) throw new HttpError(404, 'Task not found');
    for (const run of this.store.runsForTask(taskId)) {
      this.clearApproval(run);
      this.sessions.get(run.id)?.dispose();
      this.sessions.delete(run.id);
      if (run.worktree) await gitOps.removeWorktree(run);
    }
    this.store.deleteTask(taskId);
    this.emit('task:deleted', { id: taskId });
  }

  shutdown(): void {
    for (const s of this.sessions.values()) s.dispose();
    this.sessions.clear();
  }

  // ---- Shipping: commit / merge / pull request ----------------------------------

  async commit(runId: string, message?: string): Promise<GitActionResult> {
    const { run, task } = this.requireShippableRun(runId);
    const sha = await this.commitPending(run, task, message);
    return { run: summary(run), message: sha ? `Committed ${sha.slice(0, 7)} on ${run.branch}` : 'Nothing to commit' };
  }

  async merge(runId: string): Promise<GitActionResult> {
    const { run, task } = this.requireShippableRun(runId);
    await this.commitPending(run, task);
    if (run.baseCommit && (await gitOps.commitsAhead(run.worktree!, run.baseCommit)) === 0) {
      throw new HttpError(400, 'This agent made no changes to merge');
    }
    let target: string;
    try {
      target = await gitOps.mergeBranch(run.repo!, run.branch!, `Merge ${run.branch} (${run.agentName}): ${task.title}`);
    } catch (err) {
      throw new HttpError(409, `Merge failed and was aborted; your checkout is unchanged. ${(err as Error).message}`);
    }
    run.git.mergedInto = target;
    run.git.mergedAt = Date.now();
    this.store.putRun(run);
    this.emit('run', summary(run));
    this.push(run, [{ kind: 'info', text: `Merged ${run.branch} into ${target}` }]);
    return { run: summary(run), message: `Merged ${run.branch} into ${target}` };
  }

  async createPr(runId: string): Promise<GitActionResult> {
    const { run, task } = this.requireShippableRun(runId);
    if (!(await commandExists('gh'))) throw new HttpError(400, 'GitHub CLI (gh) is not installed. Install it and run `gh auth login`.');
    await this.commitPending(run, task);
    try {
      await gitOps.pushBranch(run.worktree!, run.branch!);
      run.git.pushedAt = Date.now();
      const body = [
        `Opened from Agent Aggregator by **${run.agentName}**.`,
        `### Task\n${task.prompt}`,
        `### Agent summary\n${turnAnswer(run) || '(none)'}`,
      ].join('\n\n');
      const url = await gitOps.createPullRequest(run.worktree!, { branch: run.branch!, title: task.title, body });
      run.git.prUrl = url;
      this.store.putRun(run);
      this.emit('run', summary(run));
      this.push(run, [{ kind: 'info', text: `Opened pull request ${url}` }]);
      return { run: summary(run), message: 'Pull request opened', url };
    } catch (err) {
      this.store.putRun(run);
      this.emit('run', summary(run));
      throw new HttpError(502, (err as Error).message);
    }
  }

  private async commitPending(run: Run, task: Task, message?: string): Promise<string | null> {
    const sha = await gitOps.commitAll(run.worktree!, message?.trim() || `${run.agentName}: ${task.title}`);
    if (sha) {
      run.git.commits.push(sha);
      this.store.putRun(run);
      this.emit('run', summary(run));
      this.push(run, [{ kind: 'info', text: `Committed ${sha.slice(0, 7)} on ${run.branch}` }]);
    }
    return sha;
  }

  // ---- Internals -----------------------------------------------------------------

  private async requireAgent(id: string): Promise<ResolvedAgent> {
    const agent = await getAgent(id);
    if (!agent) throw new HttpError(400, `Unknown agent: ${id}`);
    if (!agent.available) throw new HttpError(400, `${agent.name} is not installed (command "${agent.command}" not found on PATH)`);
    return agent;
  }

  private requireRun(runId: string): { run: Run; task: Task } {
    const run = this.store.getRun(runId);
    const task = run && this.store.getTask(run.taskId);
    if (!run || !task) throw new HttpError(404, 'Run not found');
    return { run, task };
  }

  private requireIdleRun(runId: string): { run: Run; task: Task } {
    const found = this.requireRun(runId);
    if (ACTIVE.has(found.run.status)) throw new HttpError(409, `${found.run.agentName} is still working; wait for it to finish or stop it`);
    return found;
  }

  private requireShippableRun(runId: string): { run: Run; task: Task } {
    const found = this.requireIdleRun(runId);
    const { run } = found;
    if (!run.worktree || !run.branch || !run.repo) throw new HttpError(400, 'Only runs isolated in a git worktree can be committed, merged, or opened as a PR');
    if (!fs.existsSync(run.worktree)) throw new HttpError(409, 'The worktree for this run no longer exists');
    return found;
  }

  private launch(task: Task, agent: ResolvedAgent, opts: LaunchOptions): Run {
    const run: Run = {
      id: randomUUID(),
      taskId: task.id,
      agentId: agent.id,
      agentName: agent.name,
      status: 'queued',
      createdAt: Date.now(),
      startedAt: null,
      endedAt: null,
      exitCode: null,
      cwd: task.cwd,
      worktree: null,
      branch: null,
      repo: null,
      baseCommit: null,
      meta: {},
      turns: [],
      output: [],
      pendingApproval: null,
      handoffFrom: opts.handoffFrom ?? null,
      git: { commits: [], mergedInto: null, mergedAt: null, prUrl: null, pushedAt: null },
    };
    task.runIds.push(run.id);
    this.store.putTask(task);
    this.store.putRun(run);
    this.emit('task', task);
    this.emit('run', summary(run));
    this.setupAndStart(task, agent, run, opts).catch((err: Error) => this.failRun(run, err));
    return run;
  }

  private async setupAndStart(task: Task, agent: ResolvedAgent, run: Run, opts: LaunchOptions): Promise<void> {
    if (task.isolate) {
      this.push(run, [{ kind: 'info', text: `Creating isolated git worktree${opts.baseRef ? ` from ${opts.baseRef}` : ''}…` }]);
      const wt = await gitOps.createWorktree({
        cwd: task.cwd,
        worktreesDir: this.worktreesDir,
        runId: run.id,
        agentId: agent.id,
        baseRef: opts.baseRef,
      });
      Object.assign(run, { worktree: wt.worktree, branch: wt.branch, repo: wt.repo, cwd: wt.runCwd, baseCommit: wt.baseCommit });
      this.store.putRun(run);
      this.push(run, [{ kind: 'info', text: `Worktree ${wt.worktree} on branch ${wt.branch}` }]);
    }
    await this.runTurn(task, agent, run, opts.prompt, opts.source);
  }

  private async runTurn(task: Task, agent: ResolvedAgent, run: Run, userPrompt: string, source: TurnSource): Promise<void> {
    const mode = effectiveMode(task.mode, agent);
    const previous = run.turns.slice();
    const now = Date.now();
    const turn: Turn = { index: previous.length, prompt: userPrompt, source, startedAt: now, endedAt: null, status: 'running', exitCode: null };
    run.turns.push(turn);
    Object.assign(run, { status: 'running', startedAt: run.startedAt ?? now, endedAt: null, exitCode: null });
    this.store.putRun(run);
    this.emit('run', summary(run));
    this.push(run, [{ kind: 'user', text: userPrompt }]);
    if (task.mode === 'ask' && mode !== 'ask' && turn.index === 0) {
      this.push(run, [{ kind: 'info', text: `${agent.name} cannot pause for approvals, so it runs read-only. Use an ACP agent for in-app approvals.` }]);
    }

    let session = this.sessions.get(run.id);
    if (!session) {
      session = createSession(agent, run.worktree ?? run.cwd);
      this.sessions.set(run.id, session);
    }

    let prompt = userPrompt;
    let sessionId: string | undefined;
    if (turn.index > 0) {
      if (agent.capabilities.resume === 'native' && run.meta.sessionId) {
        sessionId = run.meta.sessionId;
        this.push(run, [{ kind: 'info', text: `Resuming session ${sessionId.slice(0, 8)}` }]);
      } else if (!(agent.capabilities.resume === 'session' && session.hasLiveSession)) {
        prompt = transcriptPrompt(run, previous, userPrompt);
        this.push(run, [{ kind: 'info', text: 'Sending the earlier conversation as context.' }]);
      }
    }

    let status: RunStatus;
    let exitCode: number | null = null;
    try {
      const res = await session.runTurn({
        prompt,
        mode,
        cwd: run.cwd,
        sessionId,
        emit: (entries) => this.push(run, entries),
        setMeta: (meta) => this.setMeta(run, meta),
        requestApproval: (req) => this.requestApproval(run, mode, req),
      });
      exitCode = res.exitCode;
      status = res.cancelled ? 'cancelled' : res.ok ? 'completed' : 'failed';
    } catch (err) {
      this.push(run, [{ kind: 'error', text: (err as Error).message }]);
      status = 'failed';
    }
    this.finishTurn(run, status, exitCode);
  }

  private requestApproval(run: Run, mode: Mode, req: ApprovalRequest): Promise<string | null> {
    const pick = (kinds: PermissionKind[]) => req.options.find((o) => kinds.includes(o.kind))?.optionId ?? null;
    if (mode === 'plan') {
      this.push(run, [{ kind: 'approval', text: `Auto-declined (read-only mode): ${req.title}` }]);
      return Promise.resolve(pick(['reject_once', 'reject_always']));
    }
    if (mode === 'edit') {
      this.push(run, [{ kind: 'approval', text: `Auto-approved: ${req.title}` }]);
      return Promise.resolve(pick(['allow_once', 'allow_always']));
    }
    const approval: PendingApproval = { id: randomUUID(), title: req.title, detail: req.detail, options: req.options, createdAt: Date.now() };
    run.pendingApproval = approval;
    this.store.putRun(run);
    this.emit('run', summary(run));
    this.push(run, [{ kind: 'approval', text: `Waiting for your approval: ${req.title}` }]);
    return new Promise((resolve) => this.approvals.set(run.id, { id: approval.id, resolve }));
  }

  /** Decline any pending approval (on cancel, finish or delete). */
  private clearApproval(run: Run): void {
    const pending = this.approvals.get(run.id);
    this.approvals.delete(run.id);
    if (run.pendingApproval) {
      run.pendingApproval = null;
      this.store.putRun(run);
      this.emit('run', summary(run));
    }
    pending?.resolve(null);
  }

  private setMeta(run: Run, meta: Partial<RunMeta>): void {
    const defined = Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined));
    run.meta = { ...run.meta, ...defined };
    this.store.putRun(run);
    this.emit('run', summary(run));
  }

  private push(run: Run, entries: NewEntry[]): void {
    const ts = Date.now();
    const turn = Math.max(0, run.turns.length - 1);
    const stamped: OutputEntry[] = entries.map((e) => ({ ...e, ts, turn }));
    for (const e of stamped) this.store.appendOutput(run.id, e);
    this.emit('output', { runId: run.id, taskId: run.taskId, entries: stamped });
  }

  private finishTurn(run: Run, status: RunStatus, exitCode: number | null): void {
    this.clearApproval(run);
    const now = Date.now();
    const turn = run.turns.at(-1);
    if (turn && turn.endedAt === null) Object.assign(turn, { status, exitCode, endedAt: now });
    Object.assign(run, { status, exitCode, endedAt: now });
    this.store.putRun(run);
    this.emit('run', summary(run));
  }

  private failRun(run: Run, err: Error): void {
    this.push(run, [{ kind: 'error', text: err.message }]);
    this.finishTurn(run, 'failed', null);
  }
}
