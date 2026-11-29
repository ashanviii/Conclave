// Adapter boundary. Every agent, whatever its protocol, is driven through
// AgentSession.runTurn(); all protocol differences stay in this file.
import fs from 'node:fs';
import path from 'node:path';
import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import crossSpawn from 'cross-spawn';
import type { Mode, NewEntry, PermissionKind, PermissionOption, RunMeta } from '@aggregator/contracts';
import type { ResolvedAgent } from './agents.ts';
import { createParser, stripAnsi, truncate } from './parsers.ts';
import { JsonRpcConnection, RpcError } from './jsonrpc.ts';

export interface ApprovalRequest {
  title: string;
  detail: string | null;
  options: PermissionOption[];
}

export interface TurnContext {
  prompt: string;
  mode: Mode;
  cwd: string;
  /** Set when resuming a native CLI session. */
  sessionId?: string;
  emit: (entries: NewEntry[]) => void;
  setMeta: (meta: Partial<RunMeta>) => void;
  /** Resolves to the chosen optionId, or null if declined/cancelled. */
  requestApproval: (req: ApprovalRequest) => Promise<string | null>;
}

export interface TurnResult {
  exitCode: number | null;
  cancelled: boolean;
  ok: boolean;
}

export interface AgentSession {
  /** True when a follow-up can continue the same live conversation. */
  readonly hasLiveSession: boolean;
  runTurn(ctx: TurnContext): Promise<TurnResult>;
  cancel(): void;
  dispose(): void;
}

const CHILD_ENV = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', CI: '1' };

function spawnAgent(agent: ResolvedAgent, args: string[], cwd: string): ChildProcess {
  const spawn = agent.command === process.execPath ? nodeSpawn : crossSpawn;
  return spawn(agent.command, args, { cwd, env: CHILD_ENV, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
}

export function killTree(child: ChildProcess): void {
  if (child.exitCode !== null || child.pid === undefined) return;
  if (process.platform === 'win32') {
    nodeSpawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  } else {
    child.kill('SIGTERM');
    setTimeout(() => child.exitCode === null && child.kill('SIGKILL'), 3000).unref();
  }
}

function onLines(stream: NodeJS.ReadableStream, handler: (line: string) => void): void {
  let buf = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => {
    buf += chunk;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? '';
    lines.forEach(handler);
  });
  stream.on('end', () => buf && handler(buf));
}

// ---------------------------------------------------------------------------
// CLI agents: one process per turn.
// ---------------------------------------------------------------------------
export class CliSession implements AgentSession {
  readonly hasLiveSession = false;
  private child: ChildProcess | null = null;
  private cancelled = false;
  private readonly agent: ResolvedAgent;

  constructor(agent: ResolvedAgent) {
    this.agent = agent;
  }

  runTurn(ctx: TurnContext): Promise<TurnResult> {
    const build = this.agent.build;
    if (!build) return Promise.reject(new Error(`${this.agent.name} has no CLI invocation`));
    const { args, stdin } = build({ prompt: ctx.prompt, mode: ctx.mode, sessionId: ctx.sessionId });
    this.cancelled = false;
    const child = spawnAgent(this.agent, args, ctx.cwd);
    this.child = child;
    const parse = createParser(this.agent.parser);

    onLines(child.stdout!, (raw) => {
      const line = stripAnsi(raw);
      if (!line.trim()) return;
      const { entries, meta } = parse(line);
      if (meta) ctx.setMeta(meta);
      if (entries.length) ctx.emit(entries);
    });
    onLines(child.stderr!, (raw) => {
      const line = stripAnsi(raw);
      if (line.trim()) ctx.emit([{ kind: 'stderr', text: line }]);
    });
    child.stdin!.on('error', () => {}); // agent may exit before reading stdin
    if (stdin !== undefined) child.stdin!.write(stdin);
    child.stdin!.end();

    return new Promise((resolve) => {
      child.on('error', (err) => ctx.emit([{ kind: 'error', text: `Failed to start ${this.agent.command}: ${err.message}` }]));
      child.on('close', (code) => {
        this.child = null;
        resolve({ exitCode: code, cancelled: this.cancelled, ok: code === 0 && !this.cancelled });
      });
    });
  }

  cancel(): void {
    if (!this.child) return;
    this.cancelled = true;
    killTree(this.child);
  }

  dispose(): void {
    this.cancel();
  }
}

// ---------------------------------------------------------------------------
// ACP agents: one long-lived process + session; approvals over JSON-RPC.
// Spec: https://agentclientprotocol.com
// ---------------------------------------------------------------------------
interface AcpContentBlock {
  type: string;
  text?: string;
}

interface AcpToolCallContent {
  type: 'content' | 'diff' | 'terminal';
  content?: AcpContentBlock;
  path?: string;
}

interface AcpUpdate {
  sessionUpdate: string;
  content?: AcpContentBlock;
  toolCallId?: string;
  title?: string;
  kind?: string;
  status?: string;
  rawInput?: unknown;
  locations?: { path: string; line?: number }[];
  entries?: { content: string; status: string; priority?: string }[];
}

interface AcpPermissionParams {
  sessionId: string;
  toolCall: { toolCallId: string; title?: string; rawInput?: unknown; locations?: { path: string }[] };
  options: { optionId: string; name: string; kind: PermissionKind }[];
}

function toolCallContentText(content: AcpToolCallContent[] | undefined): string {
  return (content ?? [])
    .map((c) => {
      if (c.type === 'content' && c.content?.type === 'text') return c.content.text ?? '';
      if (c.type === 'diff') return `edited ${c.path ?? 'file'}`;
      return `[${c.type}]`;
    })
    .filter(Boolean)
    .join('\n');
}

export class AcpSession implements AgentSession {
  private readonly agent: ResolvedAgent;
  private readonly root: string;
  private child: ChildProcess | null = null;
  private conn: JsonRpcConnection | null = null;
  private sessionId: string | null = null;
  private ctx: TurnContext | null = null;
  private cancelled = false;
  private toolTitles = new Map<string, string>();
  // Streaming text arrives in small chunks; batch them into entries.
  private stream: { kind: 'text' | 'thought'; text: string; started: boolean } | null = null;
  private flushTimer: NodeJS.Timeout | null = null;

  /** @param root directory the agent may read/write through fs/* requests */
  constructor(agent: ResolvedAgent, root: string) {
    this.agent = agent;
    this.root = root;
  }

  get hasLiveSession(): boolean {
    return Boolean(this.conn && !this.conn.closed && this.sessionId);
  }

  async runTurn(ctx: TurnContext): Promise<TurnResult> {
    this.ctx = ctx;
    this.cancelled = false;
    try {
      await this.ensureSession(ctx.cwd);
      const res = await this.conn!.request<{ stopReason: string }>('session/prompt', {
        sessionId: this.sessionId,
        prompt: [{ type: 'text', text: ctx.prompt }],
      });
      this.flushStream(true);
      const cancelled = this.cancelled || res.stopReason === 'cancelled';
      if (res.stopReason === 'refusal') ctx.emit([{ kind: 'error', text: 'The agent refused to continue.' }]);
      if (res.stopReason === 'max_tokens' || res.stopReason === 'max_turn_requests') {
        ctx.emit([{ kind: 'info', text: `Stopped: ${res.stopReason}` }]);
      }
      return { exitCode: 0, cancelled, ok: !cancelled && res.stopReason !== 'refusal' };
    } finally {
      this.flushStream(true);
      this.ctx = null;
    }
  }

  private async ensureSession(cwd: string): Promise<void> {
    if (this.hasLiveSession) return;
    const child = spawnAgent(this.agent, this.agent.args ?? [], cwd);
    this.child = child;
    const conn = new JsonRpcConnection(child.stdout!, child.stdin!, {
      onRequest: (method, params) => this.onRequest(method, params),
      onNotification: (method, params) => this.onNotification(method, params),
    });
    this.conn = conn;
    onLines(child.stderr!, (raw) => {
      const line = stripAnsi(raw);
      if (line.trim()) this.ctx?.emit([{ kind: 'stderr', text: line }]);
    });
    child.on('error', (err) => conn.close(new Error(`Failed to start ${this.agent.command}: ${err.message}`)));
    child.on('close', (code) => {
      conn.close(new Error(`${this.agent.name} exited${code === null ? '' : ` with code ${code}`}`));
      this.sessionId = null;
      this.child = null;
    });

    const init = await conn.request<{ protocolVersion: number; agentInfo?: { name?: string; version?: string } }>('initialize', {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: false },
      clientInfo: { name: 'agent-aggregator', version: '0.2.0' },
    });
    const session = await conn.request<{ sessionId: string }>('session/new', { cwd, mcpServers: [] });
    this.sessionId = session.sessionId;
    const who = init.agentInfo?.name ? `${init.agentInfo.name}${init.agentInfo.version ? ` ${init.agentInfo.version}` : ''}` : this.agent.name;
    this.ctx?.setMeta({ sessionId: session.sessionId });
    this.ctx?.emit([{ kind: 'info', text: `ACP session started with ${who} (protocol v${init.protocolVersion})` }]);
  }

  private onNotification(method: string, params: unknown): void {
    if (method !== 'session/update' || !this.ctx) return;
    const update = (params as { update: AcpUpdate }).update;
    const ctx = this.ctx;
    switch (update.sessionUpdate) {
      case 'agent_message_chunk':
      case 'agent_thought_chunk': {
        const text = update.content?.type === 'text' ? update.content.text ?? '' : `[${update.content?.type}]`;
        this.pushStream(update.sessionUpdate === 'agent_message_chunk' ? 'text' : 'thought', text);
        break;
      }
      case 'tool_call': {
        this.flushStream(true);
        const title = update.title ?? update.kind ?? 'tool';
        if (update.toolCallId) this.toolTitles.set(update.toolCallId, title);
        const where = update.locations?.map((l) => l.path).join(', ');
        ctx.emit([{ kind: 'tool', text: where && !title.includes(where) ? `${title} (${where})` : title }]);
        break;
      }
      case 'tool_call_update': {
        if (update.status !== 'completed' && update.status !== 'failed') break;
        this.flushStream(true);
        const body = toolCallContentText(update.content as unknown as AcpToolCallContent[]);
        const title = (update.toolCallId && this.toolTitles.get(update.toolCallId)) || 'tool';
        ctx.emit([{ kind: 'tool_result', text: truncate(body || `${title}: ${update.status}`), isError: update.status === 'failed' }]);
        break;
      }
      case 'plan':
        this.flushStream(true);
        ctx.emit([{
          kind: 'plan',
          text: (update.entries ?? []).map((e) => `${e.status === 'completed' ? '[x]' : e.status === 'in_progress' ? '[~]' : '[ ]'} ${e.content}`).join('\n'),
        }]);
        break;
      default:
        break; // user_message_chunk, available_commands_update, current_mode_update: not shown
    }
  }

  private async onRequest(method: string, params: unknown): Promise<unknown> {
    const ctx = this.ctx;
    switch (method) {
      case 'session/request_permission': {
        const p = params as AcpPermissionParams;
        if (!ctx) return { outcome: { outcome: 'cancelled' } };
        this.flushStream(true);
        const detail = p.toolCall.locations?.map((l) => l.path).join('\n')
          ?? (p.toolCall.rawInput ? truncate(JSON.stringify(p.toolCall.rawInput, null, 2), 1500) : null);
        const optionId = await ctx.requestApproval({
          title: p.toolCall.title ?? this.toolTitles.get(p.toolCall.toolCallId) ?? 'The agent wants to run a tool',
          detail,
          options: p.options,
        });
        return optionId ? { outcome: { outcome: 'selected', optionId } } : { outcome: { outcome: 'cancelled' } };
      }
      case 'fs/read_text_file': {
        const p = params as { path: string; line?: number; limit?: number };
        const file = this.checkPath(p.path);
        let content = await fs.promises.readFile(file, 'utf8');
        if (p.line || p.limit) {
          const lines = content.split('\n');
          const start = Math.max(0, (p.line ?? 1) - 1);
          content = lines.slice(start, p.limit ? start + p.limit : undefined).join('\n');
        }
        return { content };
      }
      case 'fs/write_text_file': {
        const p = params as { path: string; content: string };
        if (ctx?.mode === 'plan') throw new RpcError(-32000, 'Read-only mode: file writes are not allowed');
        const file = this.checkPath(p.path);
        await fs.promises.mkdir(path.dirname(file), { recursive: true });
        await fs.promises.writeFile(file, p.content);
        ctx?.emit([{ kind: 'info', text: `Wrote ${path.relative(this.root, file) || file}` }]);
        return null;
      }
      default:
        throw new RpcError(-32601, `Method not supported by this client: ${method}`);
    }
  }

  /** The agent may only touch files inside its working tree. */
  private checkPath(p: string): string {
    const resolved = path.resolve(this.root, p);
    const rel = path.relative(fs.realpathSync.native(this.root), realpathLoose(resolved));
    if (rel.startsWith('..') || path.isAbsolute(rel)) throw new RpcError(-32000, `Path is outside the working directory: ${p}`);
    return resolved;
  }

  private pushStream(kind: 'text' | 'thought', text: string): void {
    if (this.stream && this.stream.kind !== kind) this.flushStream(true);
    this.stream ??= { kind, text: '', started: false };
    this.stream.text += text;
    this.flushTimer ??= setTimeout(() => this.flushStream(false), 120);
  }

  /** Emit buffered text. `end` closes the current streamed block. */
  private flushStream(end: boolean): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    const s = this.stream;
    if (!s) return;
    if (s.text) {
      this.ctx?.emit([{ kind: s.kind, text: s.text, ...(s.started ? { append: true } : {}) }]);
      s.started = true;
      s.text = '';
    }
    if (end) this.stream = null;
  }

  cancel(): void {
    if (!this.conn || !this.sessionId || !this.ctx) return;
    this.cancelled = true;
    this.conn.notify('session/cancel', { sessionId: this.sessionId });
    // If the agent ignores the cancel, stop the process.
    const child = this.child;
    setTimeout(() => {
      if (this.ctx && child && this.child === child) killTree(child);
    }, 5000).unref();
  }

  dispose(): void {
    this.conn?.close(new Error('Session disposed'));
    if (this.child) killTree(this.child);
    this.child = null;
    this.sessionId = null;
  }
}

/** realpath that tolerates files that do not exist yet (resolves the nearest existing parent). */
function realpathLoose(p: string): string {
  let dir = p;
  const rest: string[] = [];
  while (!fs.existsSync(dir)) {
    rest.unshift(path.basename(dir));
    const parent = path.dirname(dir);
    if (parent === dir) return p;
    dir = parent;
  }
  return path.join(fs.realpathSync.native(dir), ...rest);
}

export function createSession(agent: ResolvedAgent, root: string): AgentSession {
  return agent.protocol === 'acp' ? new AcpSession(agent, root) : new CliSession(agent);
}
