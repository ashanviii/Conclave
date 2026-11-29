# Agent Aggregator

One web UI for running several coding agents (Claude Code, Codex, Gemini CLI, Aider, OpenCode, any [Agent Client Protocol](https://agentclientprotocol.com) agent, or your own CLI) on the same task at the same time. You can watch them side by side, keep chatting with each one, approve their risky steps, hand work from one agent to another, and ship the best result as a commit, a merge, or a pull request.

Several ideas are borrowed from [T3 Code](https://github.com/pingdotgg/t3code): typed wire contracts shared by server and client, a single adapter boundary for agent protocols, approvals that can always be declined, and one-button git shipping. This project keeps its own focus on **running many agents in parallel and comparing them**.

```
┌────────────── React + TS (Vite) ──────────────┐  REST + WebSocket  ┌──────────── Node + TS server ────────────┐
│ Composer: agents, permissions, isolation      │ ─────────────────► │ Orchestrator: turns, approvals, handoff, │
│ Run panels: conversation, approvals,          │ ◄── live events ── │              commit / merge / PR          │
│   follow-ups, diff, hand off, ship            │                    │ drivers.ts (the only protocol code)      │
└───────────────────────────────────────────────┘                    │  ├─ CliSession: process per message      │
              ▲   packages/contracts (types)   ▲                     │  └─ AcpSession: JSON-RPC over stdio      │
              └────────────────────────────────┘                     │ git worktree per run · JSON store        │
                                                                     └──────────────────────────────────────────┘
```

## Features

| | |
|---|---|
| **Parallel runs** | One prompt goes to N agents at once. |
| **Threads** | Each agent's panel is a conversation, and you can send follow-ups. Claude Code resumes its own session (`--resume`). ACP agents keep their session alive. Other CLIs get the earlier conversation sent back as context. |
| **Approvals** | In *Ask me* mode, ACP agents pause before risky steps and an approval card appears. Every request can be declined. *Read-only* auto-declines, and *Auto-edit* auto-approves. CLI agents can't pause, so in *Ask me* they run read-only and the UI tells you so. |
| **Handoff** | Pass a finished run to another agent. Its work is committed as a checkpoint, and the new agent starts on a branch made from it, with the original task, the previous agent's report, and its diff stat. |
| **Ship** | Commit to the agent's branch, merge it into your checkout (a conflicting merge is aborted, leaving your checkout untouched), or push and open a GitHub PR with `gh`. |
| **Isolation** | Each run can get its own `git worktree` on a branch named `agent/<agent>-<id>`, so parallel edits never collide. |
| **Diffs** | The **Changes** tab compares each run with the commit it started from, so you see committed and uncommitted changes. |
| **Live and persistent** | Output streams over WebSocket. Tasks, conversations and git state survive restarts (`data/db.json`). |
| **Mocks** | `Mock CLI Agent` and `Mock ACP Agent` let you try every feature without installing or paying for an agent. |

## Quick start

You need Node **22.18+** (the server runs TypeScript directly through Node's type stripping, with no build step) and git. Install and sign in to whichever agent CLIs you want to use.

```powershell
npm install
npm run build
npm start
```

Then open http://localhost:4000 for the landing page, or go straight to the app at http://localhost:4000/app. Each task has its own link (`/app/t/<task-id>`), so you can bookmark it or reload the page without losing your place.

| Command | |
|---|---|
| `npm run dev` | Hot reload: UI on :5173, API on :4000 |
| `npm test` | 18 server tests (approvals, threads, handoff, merge, …) using the mock agents |
| `npm run typecheck` | `tsc` across contracts, server and client |

## Agents

| Agent | Protocol | Approvals | Follow-ups | Invocation |
|---|---|---|---|---|
| Claude Code | CLI | – | native resume | `claude -p --output-format stream-json --permission-mode plan\|acceptEdits [--resume id]` |
| Codex CLI | CLI | – | transcript | `codex exec --sandbox read-only \| --full-auto -` |
| Gemini CLI | CLI | – | transcript | `gemini [--approval-mode auto_edit]` |
| Aider | CLI | – | transcript | `aider --message … --no-auto-commits [--dry-run]` |
| Claude Code (ACP) | ACP | ✓ | live session | `claude-code-acp` (`npm i -g @zed-industries/claude-code-acp`) |
| Codex (ACP) | ACP | ✓ | live session | `codex-acp` |
| Gemini CLI (ACP) | ACP | ✓ | live session | `gemini --experimental-acp` |
| OpenCode (ACP) | ACP | ✓ | live session | `opencode acp` |
| Mock CLI / Mock ACP | both | ACP mock ✓ | ✓ | built in |

The ACP client supports `initialize`, `session/new`, `session/prompt`, `session/cancel`, `session/update` (message and thought chunks, tool calls, plans), `session/request_permission`, and `fs/read_text_file` / `fs/write_text_file`. File access is restricted to the run's working tree, and writes are refused in read-only mode.

### Adding your own agent

Copy `agents.config.example.json` to `agents.config.json` and edit it.
- `"protocol": "acp"`: `command` and `args` start the agent's ACP server.
- `"protocol": "cli"`: `{prompt}` and `{mode}` in `args` are substituted at run time. Set `"stdin": true` to send the prompt on stdin instead.

Then click **refresh** under Agents in the sidebar.

## Configuration

| Env var | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | API/UI port |
| `HOST` | `127.0.0.1` | Bind address. **Keep this on localhost.** The server runs commands on your machine and has no authentication. |
| `DATA_DIR` | `./data` | Database and worktrees |
| `DEFAULT_CWD` | where you ran npm | Prefills the working-directory field |

## API

All types are in [`packages/contracts`](packages/contracts/src/index.ts).

| Method | Path | Body / result |
|---|---|---|
| GET | `/api/agents[?refresh=1]` | `AgentInfo[]` |
| GET | `/api/config` | `ServerConfig` |
| GET | `/api/tasks` · `/api/tasks/:id` | Tasks with run summaries · one task with full output |
| POST | `/api/tasks` | `CreateTaskRequest { prompt, cwd, agentIds, mode: plan\|ask\|edit, isolate }` |
| DELETE | `/api/tasks/:id` | Stops runs and removes worktrees and branches |
| POST | `/api/runs/:id/messages` | `{ prompt }`: send a follow-up |
| POST | `/api/runs/:id/approval` | `{ approvalId, optionId \| null }` |
| POST | `/api/runs/:id/handoff` | `{ agentId, note? }` |
| POST | `/api/runs/:id/cancel` · `/rerun` | |
| POST | `/api/runs/:id/commit` · `/merge` · `/pr` | `GitActionResult` |
| GET | `/api/runs/:id/diff` | `DiffResult` |
| WS | `/ws` | `ServerEvent`: `task`, `task:deleted`, `run`, `output` |

## Layout

```
packages/contracts/src/index.ts  Wire types shared by server and client (types only)
server/src/index.ts              Express + WebSocket server
server/src/orchestrator.ts       Tasks, turns, approvals, handoff, git shipping
server/src/drivers.ts            Adapter boundary: CliSession / AcpSession
server/src/jsonrpc.ts            Newline-delimited JSON-RPC 2.0 (ACP transport)
server/src/agents.ts             Agent registry, capabilities, PATH detection
server/src/parsers.ts            CLI output parsers (Claude stream-json, text)
server/src/git.ts                Worktrees, diffs, commit, merge, push, gh pr
server/src/store.ts              JSON persistence
server/src/mocks/                Mock CLI and ACP agents
client/src/                      React 19 UI (shadcn/ui + Tailwind v4 + Radix, lucide icons, sonner toasts)
client/src/components/ui/        shadcn/ui primitives (add more with `npx shadcn@latest add <name>` in client/)
```

## Not yet built (ideas from T3 Code)

- Desktop app (Electron) and mobile access
- Hidden-ref checkpoints and undo per turn
- Built-in terminal per worktree
- SQLite and event-sourced storage
- Remote access with authentication
