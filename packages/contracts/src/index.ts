// Wire contracts shared by server and client. Types only: this file must stay
// free of runtime code so both sides can `import type` it with zero cost.

/** plan = read-only; ask = agent asks, you approve in the UI; edit = auto-approve edits. */
export type Mode = 'plan' | 'ask' | 'edit';

/** cli = one process per turn; acp = long-lived Agent Client Protocol session over stdio. */
export type AgentProtocol = 'cli' | 'acp';

/**
 * How an agent continues a conversation:
 *  native     – the CLI resumes its own session by id (e.g. claude --resume)
 *  session    – the process stays alive and keeps the session (ACP)
 *  transcript – we replay the earlier conversation in the prompt
 */
export type ResumeSupport = 'native' | 'session' | 'transcript';

export interface AgentCapabilities {
  /** Can pause and ask the user to approve tool calls. */
  approvals: boolean;
  resume: ResumeSupport;
}

export interface AgentInfo {
  id: string;
  name: string;
  vendor: string;
  command: string;
  description: string;
  protocol: AgentProtocol;
  custom: boolean;
  capabilities: AgentCapabilities;
  installHint?: string;
  available: boolean;
  resolvedPath: string | null;
}

export type RunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted';

export type OutputKind =
  | 'user'
  | 'text'
  | 'thought'
  | 'tool'
  | 'tool_result'
  | 'plan'
  | 'approval'
  | 'info'
  | 'stderr'
  | 'error'
  | 'result';

export interface OutputEntry {
  kind: OutputKind;
  text: string;
  ts: number;
  /** Index of the turn this entry belongs to. */
  turn: number;
  isError?: boolean;
  /** Streaming continuation of the previous entry of the same kind (join without newline). */
  append?: boolean;
}

/** An entry before the server stamps it with time and turn. */
export type NewEntry = Omit<OutputEntry, 'ts' | 'turn'>;

export type TurnSource = 'initial' | 'follow-up' | 'handoff';

export interface Turn {
  index: number;
  prompt: string;
  source: TurnSource;
  startedAt: number;
  endedAt: number | null;
  status: RunStatus;
  exitCode: number | null;
}

export type PermissionKind = 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always';

export interface PermissionOption {
  optionId: string;
  name: string;
  kind: PermissionKind;
}

export interface PendingApproval {
  id: string;
  title: string;
  detail: string | null;
  options: PermissionOption[];
  createdAt: number;
}

export interface RunMeta {
  sessionId?: string;
  model?: string;
  costUsd?: number;
  numTurns?: number;
  durationMs?: number;
}

export interface RunGit {
  commits: string[];
  mergedInto: string | null;
  mergedAt: number | null;
  prUrl: string | null;
  pushedAt: number | null;
}

export interface Run {
  id: string;
  taskId: string;
  agentId: string;
  agentName: string;
  status: RunStatus;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  exitCode: number | null;
  /** Directory the agent runs in (inside the worktree when isolated). */
  cwd: string;
  worktree: string | null;
  branch: string | null;
  /** Top-level dir of the user's repository (for worktree runs). */
  repo: string | null;
  /** Commit the worktree branch started from; diffs are shown against it. */
  baseCommit: string | null;
  meta: RunMeta;
  turns: Turn[];
  output: OutputEntry[];
  pendingApproval: PendingApproval | null;
  handoffFrom: { runId: string; agentName: string } | null;
  git: RunGit;
  truncated?: boolean;
}

export type RunSummary = Omit<Run, 'output'> & { outputCount: number };

export interface Task {
  id: string;
  title: string;
  prompt: string;
  cwd: string;
  mode: Mode;
  isolate: boolean;
  createdAt: number;
  runIds: string[];
}

export interface TaskWithRuns<R = RunSummary> extends Task {
  runs: R[];
}

// ---- Requests / responses -------------------------------------------------

export interface CreateTaskRequest {
  prompt: string;
  cwd: string;
  agentIds: string[];
  mode: Mode;
  isolate: boolean;
  title?: string;
}

export interface SendMessageRequest {
  prompt: string;
}

export interface HandoffRequest {
  agentId: string;
  note?: string;
}

export interface ApprovalResponse {
  approvalId: string;
  /** null declines the request without choosing an option. */
  optionId: string | null;
}

export interface CommitRequest {
  message?: string;
}

export interface DiffResult {
  isRepo: boolean;
  stat: string;
  patch: string;
  /** true when the run edits the user's directory directly (no worktree). */
  shared?: boolean;
  note?: string;
}

export interface GitActionResult {
  run: RunSummary;
  message: string;
  url?: string;
}

export interface ServerConfig {
  defaultCwd: string;
  home: string;
  ghAvailable: boolean;
}

export interface ApiError {
  error: string;
}

// ---- WebSocket events (server -> client) ------------------------------------

export type ServerEvent =
  | { type: 'hello'; payload: { at: number } }
  | { type: 'task'; payload: Task }
  | { type: 'task:deleted'; payload: { id: string } }
  | { type: 'run'; payload: RunSummary }
  | { type: 'output'; payload: { runId: string; taskId: string; entries: OutputEntry[] } };
