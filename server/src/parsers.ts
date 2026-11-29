// Turn raw CLI stdout lines into structured output entries.
import type { NewEntry, RunMeta } from '@aggregator/contracts';
import type { OutputParser } from './agents.ts';

export interface ParseResult {
  entries: NewEntry[];
  meta?: Partial<RunMeta>;
}

export type LineParser = (line: string) => ParseResult;

export const truncate = (s: string, n = 2000): string => (s.length > n ? `${s.slice(0, n)}… (${s.length - n} more chars)` : s);

export function summarizeToolInput(name: string, input: Record<string, unknown> = {}): string {
  const key = input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.description;
  if (key) return `${name}: ${truncate(String(key), 300)}`;
  return `${name} ${truncate(JSON.stringify(input), 300)}`;
}

function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((c: { type: string; text?: string }) => (c.type === 'text' ? c.text ?? '' : `[${c.type}]`)).join('\n');
  }
  return JSON.stringify(content);
}

interface ClaudeBlock {
  type: string;
  text?: string;
  name?: string;
  input?: Record<string, unknown>;
  content?: unknown;
  is_error?: boolean;
}

interface ClaudeMessage {
  type: string;
  subtype?: string;
  model?: string;
  session_id?: string;
  message?: { content?: ClaudeBlock[] };
  result?: string;
  is_error?: boolean;
  total_cost_usd?: number;
  duration_ms?: number;
  num_turns?: number;
}

function parseClaudeLine(line: string): ParseResult {
  let msg: ClaudeMessage;
  try {
    msg = JSON.parse(line) as ClaudeMessage;
  } catch {
    return { entries: [{ kind: 'text', text: line }] };
  }
  const entries: NewEntry[] = [];
  let meta: Partial<RunMeta> | undefined;
  switch (msg.type) {
    case 'system':
      if (msg.subtype === 'init') {
        entries.push({ kind: 'info', text: `Session started (model: ${msg.model ?? 'unknown'})` });
        meta = { sessionId: msg.session_id, model: msg.model };
      }
      break;
    case 'assistant':
      for (const block of msg.message?.content ?? []) {
        if (block.type === 'text' && block.text?.trim()) entries.push({ kind: 'text', text: block.text });
        else if (block.type === 'thinking' && block.text?.trim()) entries.push({ kind: 'thought', text: block.text });
        else if (block.type === 'tool_use') entries.push({ kind: 'tool', text: summarizeToolInput(block.name ?? 'tool', block.input) });
      }
      break;
    case 'user':
      for (const block of msg.message?.content ?? []) {
        if (block.type === 'tool_result') {
          entries.push({ kind: 'tool_result', text: truncate(toolResultText(block.content)), isError: Boolean(block.is_error) });
        }
      }
      break;
    case 'result':
      meta = {
        costUsd: msg.total_cost_usd,
        durationMs: msg.duration_ms,
        numTurns: msg.num_turns,
        sessionId: msg.session_id,
      };
      entries.push({ kind: msg.is_error ? 'error' : 'result', text: msg.result ? String(msg.result) : `Finished (${msg.subtype})` });
      break;
    default:
      break;
  }
  return { entries, meta };
}

function createClaudeParser(): LineParser {
  let lastText: string | null = null;
  return (line) => {
    const out = parseClaudeLine(line);
    for (const e of out.entries) {
      // The final result usually repeats the last assistant message verbatim; don't print it twice.
      if ((e.kind === 'result' || e.kind === 'error') && e.text === lastText) {
        e.text = e.kind === 'error' ? 'Run ended with an error (see above).' : 'Finished.';
      }
      if (e.kind === 'text') lastText = e.text;
    }
    return out;
  };
}

export function createParser(kind: OutputParser = 'text'): LineParser {
  if (kind === 'claude-stream-json') return createClaudeParser();
  return (line) => ({ entries: [{ kind: 'text', text: line }] });
}

// Strip ANSI escape codes so plain-text CLIs render cleanly in the browser.
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(\x07|\x1b\\)/g;
export const stripAnsi = (s: string): string => s.replace(ANSI, '');
