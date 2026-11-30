// Agent registry: built-in CLI agents, ACP agents, and user-defined agents from agents.config.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import type { AgentInfo, Mode } from '@conclave/contracts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..', '..');
const CONFIG_PATH = path.join(ROOT, 'agents.config.json');
const MOCK_CLI = path.join(__dirname, 'mocks', 'mock-cli-agent.ts');
const MOCK_ACP = path.join(__dirname, 'mocks', 'mock-acp-agent.ts');

export interface CliBuildInput {
  prompt: string;
  /** Effective mode: never 'ask' for agents without approval support. */
  mode: Mode;
  /** Present when resuming a native session. */
  sessionId?: string;
}

export interface CliInvocation {
  args: string[];
  stdin?: string;
}

export type OutputParser = 'text' | 'claude-stream-json';

export interface AgentDefinition extends Omit<AgentInfo, 'available' | 'resolvedPath'> {
  alwaysAvailable?: boolean;
  /** ACP: arguments that start the agent's ACP server. */
  args?: string[];
  /** CLI: builds the command line for one turn. */
  build?: (input: CliBuildInput) => CliInvocation;
  parser?: OutputParser;
}

export interface ResolvedAgent extends AgentDefinition {
  available: boolean;
  resolvedPath: string | null;
}

const cliCaps = { approvals: false, resume: 'transcript' } as const;
const acpCaps = { approvals: true, resume: 'session' } as const;

const BUILTIN_AGENTS: AgentDefinition[] = [
  // ---- One-shot CLI agents ---------------------------------------------------
  {
    id: 'claude',
    name: 'Claude Code',
    vendor: 'Anthropic',
    command: 'claude',
    protocol: 'cli',
    custom: false,
    description: 'Claude Code CLI in headless (-p) mode; follow-ups resume the same session',
    capabilities: { approvals: false, resume: 'native' },
    parser: 'claude-stream-json',
    build: ({ prompt, mode, sessionId }) => ({
      args: [
        '-p',
        '--output-format', 'stream-json',
        '--verbose',
        '--permission-mode', mode === 'edit' ? 'acceptEdits' : 'plan',
        ...(sessionId ? ['--resume', sessionId] : []),
      ],
      stdin: prompt,
    }),
  },
  {
    id: 'codex',
    name: 'Codex CLI',
    vendor: 'OpenAI',
    command: 'codex',
    protocol: 'cli',
    custom: false,
    description: 'OpenAI Codex CLI (codex exec)',
    capabilities: cliCaps,
    build: ({ prompt, mode }) => ({
      // --full-auto was removed in Codex 0.17x; --sandbox works on old and new versions.
      args: ['exec', '--skip-git-repo-check', '--sandbox', mode === 'edit' ? 'workspace-write' : 'read-only', '-'],
      stdin: prompt,
    }),
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    vendor: 'Google',
    command: 'gemini',
    protocol: 'cli',
    custom: false,
    description: 'Google Gemini CLI in non-interactive mode',
    capabilities: cliCaps,
    build: ({ prompt, mode }) => ({
      args: mode === 'edit' ? ['--approval-mode', 'auto_edit'] : [],
      stdin: prompt,
    }),
  },
  {
    id: 'aider',
    name: 'Aider',
    vendor: 'Aider',
    command: 'aider',
    protocol: 'cli',
    custom: false,
    description: 'Aider pair programmer (single --message run)',
    capabilities: cliCaps,
    build: ({ prompt, mode }) => ({
      args: ['--message', prompt, '--no-pretty', '--yes-always', '--no-auto-commits', ...(mode === 'edit' ? [] : ['--dry-run'])],
    }),
  },
  {
    id: 'mock',
    name: 'Mock CLI Agent',
    vendor: 'Built-in',
    command: process.execPath,
    protocol: 'cli',
    custom: false,
    alwaysAvailable: true,
    description: 'Simulated one-shot agent for demos; writes MOCK_AGENT_NOTES.md in edit mode',
    capabilities: cliCaps,
    build: ({ prompt, mode }) => ({ args: ['--no-warnings', MOCK_CLI, mode], stdin: prompt }),
  },

  // ---- ACP agents (persistent sessions, in-app approvals) ----------------------
  {
    id: 'claude-acp',
    name: 'Claude Code (ACP)',
    vendor: 'Anthropic',
    command: 'claude-code-acp',
    protocol: 'acp',
    custom: false,
    description: 'Claude Code through Zed\'s ACP adapter: live approvals and persistent sessions',
    installHint: 'npm install -g @zed-industries/claude-code-acp',
    capabilities: acpCaps,
    args: [],
  },
  {
    id: 'codex-acp',
    name: 'Codex (ACP)',
    vendor: 'OpenAI',
    command: 'codex-acp',
    protocol: 'acp',
    custom: false,
    description: 'Codex through Zed\'s ACP adapter',
    installHint: 'Install codex-acp from github.com/zed-industries/codex-acp',
    capabilities: acpCaps,
    args: [],
  },
  {
    id: 'gemini-acp',
    name: 'Gemini CLI (ACP)',
    vendor: 'Google',
    command: 'gemini',
    protocol: 'acp',
    custom: false,
    description: 'Gemini CLI in ACP mode (--experimental-acp)',
    capabilities: acpCaps,
    args: ['--experimental-acp'],
  },
  {
    id: 'opencode-acp',
    name: 'OpenCode (ACP)',
    vendor: 'SST',
    command: 'opencode',
    protocol: 'acp',
    custom: false,
    description: 'OpenCode in ACP mode (opencode acp)',
    capabilities: acpCaps,
    args: ['acp'],
  },
  {
    id: 'mock-acp',
    name: 'Mock ACP Agent',
    vendor: 'Built-in',
    command: process.execPath,
    protocol: 'acp',
    custom: false,
    alwaysAvailable: true,
    description: 'Simulated ACP agent: streams, asks for approval, writes MOCK_ACP_NOTES.md',
    capabilities: acpCaps,
    args: ['--no-warnings', MOCK_ACP],
  },
];

interface CustomAgentConfig {
  id: string;
  name?: string;
  vendor?: string;
  command: string;
  protocol?: 'cli' | 'acp';
  args?: string[];
  stdin?: boolean;
  parser?: OutputParser;
  description?: string;
}

/** Custom agents. CLI: `{prompt}` / `{mode}` in args are substituted. ACP: args start the ACP server. */
function loadCustomAgents(): AgentDefinition[] {
  if (!fs.existsSync(CONFIG_PATH)) return [];
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    const list = (Array.isArray(raw) ? raw : (raw as { agents?: unknown[] }).agents ?? []) as CustomAgentConfig[];
    return list
      .filter((a) => a && a.id && a.command)
      .map((a): AgentDefinition => {
        const base = {
          id: String(a.id),
          name: a.name ?? a.id,
          vendor: a.vendor ?? 'Custom',
          command: a.command,
          custom: true,
          description: a.description ?? `Custom agent: ${a.command}`,
        };
        if (a.protocol === 'acp') {
          return { ...base, protocol: 'acp', capabilities: acpCaps, args: a.args ?? [] };
        }
        return {
          ...base,
          protocol: 'cli',
          capabilities: cliCaps,
          parser: a.parser ?? 'text',
          build: ({ prompt, mode }) => {
            const sub = (s: string) => s.replaceAll('{prompt}', prompt).replaceAll('{mode}', mode);
            const args = (a.args ?? []).map(sub);
            return a.stdin ? { args, stdin: prompt } : { args };
          },
        };
      });
  } catch (err) {
    console.error(`[agents] Failed to parse ${CONFIG_PATH}: ${(err as Error).message}`);
    return [];
  }
}

function which(command: string): Promise<string | null> {
  return new Promise((resolve) => {
    if (path.isAbsolute(command)) return resolve(fs.existsSync(command) ? command : null);
    const finder = process.platform === 'win32' ? 'where' : 'which';
    execFile(finder, [command], { windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null);
      resolve(stdout.split(/\r?\n/).find(Boolean) ?? null);
    });
  });
}

export const commandExists = which;

let cache: ResolvedAgent[] | null = null;

export async function listAgents({ refresh = false } = {}): Promise<ResolvedAgent[]> {
  if (cache && !refresh) return cache;
  const seen = new Set<string>();
  const unique = [...BUILTIN_AGENTS, ...loadCustomAgents()].filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)));
  cache = await Promise.all(
    unique.map(async (a) => {
      const resolvedPath = a.alwaysAvailable ? a.command : await which(a.command);
      return { ...a, available: Boolean(resolvedPath), resolvedPath };
    }),
  );
  return cache;
}

export async function getAgent(id: string): Promise<ResolvedAgent | undefined> {
  return (await listAgents()).find((a) => a.id === id);
}

/** Strip server-only fields for the API. */
export function publicAgent(a: ResolvedAgent): AgentInfo {
  const { build: _build, args: _args, parser: _parser, alwaysAvailable: _aa, ...rest } = a;
  return rest;
}

/** CLI agents cannot pause for approval, so 'ask' falls back to the safe read-only mode. */
export function effectiveMode(mode: Mode, agent: AgentDefinition): Mode {
  return mode === 'ask' && !agent.capabilities.approvals ? 'plan' : mode;
}
