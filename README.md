<div align="center">

# Conclave

**Every coding agent. One window.**

Send one prompt to Claude Code, Codex, Gemini CLI and more. Watch them work side by side,<br />
approve their risky steps, and ship the best result as a commit, a merge or a pull request.

![Node](https://img.shields.io/badge/node-%E2%89%A522.18-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![Runs locally](https://img.shields.io/badge/runs-locally-111111)

<br />

<img src="docs/demo.gif" alt="Conclave demo: two agents run the same task side by side, one pauses for approval, and its change is reviewed and merged" width="100%" />

<sub>Two built-in mock agents run one task in parallel, each on its own branch. One pauses for approval, then its diff is reviewed and merged. · <a href="docs/demo.mp4">Watch with sound (MP4)</a></sub>

</div>

---

## Why

Each coding agent is good at different things, and the only way to know which one handles *your* task best is to try them. Doing that by hand means juggling terminals, copying prompts and untangling edits that land in the same files.

Conclave runs them **in parallel, each in its own git worktree**, streams everything into one UI, and lets you keep the winner.

- **No new accounts or API keys.** It drives the agent CLIs you already have installed and signed in, on the plans you already pay for.
- **Nothing leaves your machine that wouldn't anyway.** The server listens on `localhost` only. Each agent talks to its own provider, exactly as it does in your terminal.
- **Your checkout is safe.** Agents work on `agent/*` branches. Your working tree only changes when you click **Merge**.

## Features

| | |
|---|---|
| **Side by side** | One prompt goes to every agent you pick, so you can compare their real output and diffs. |
| **Real conversations** | Each agent's panel is a thread you can keep replying in. Claude Code resumes its own session, ACP agents keep a live session, and other CLIs are given the earlier conversation as context. |
| **Approve risky steps** | In *Ask me* mode, ACP agents pause before edits and commands and show an approval card. You can decline anything. |
| **Hand off work** | Let one agent plan and another finish. The next agent starts from the previous agent's branch, with its report and diff summary. |
| **Isolated by default** | Every run gets its own `git worktree`, so parallel edits never collide. |
| **Ship in one click** | Commit to the agent's branch, merge into your checkout (a conflicting merge is aborted cleanly), or push and open a PR with `gh`. |
| **Live and persistent** | Output streams over WebSocket. Tasks, threads and git state survive restarts, and each task has its own link (`/app/t/<id>`). |
| **Benchmark agents** | An eval harness scores agents on a task suite with hidden tests: pass rate, partial credit, time, cost and diff size. |
| **Try it for free** | Built-in mock agents let you try every feature without installing or paying for anything. |

## Quick start

**Requirements:** Node **22.18+**, git, and at least one coding agent CLI installed and signed in. Without one, you can still use the mock agents.

```bash
git clone https://github.com/ashanviii/Conclave.git
cd Conclave
npm install
npm run build
npm start
```

Open **http://localhost:4000/app**. The landing page is at http://localhost:4000.

Then:

1. Write a prompt and pick the agents to run.
2. Choose a permission mode (see below) and leave **Worktree** on.
3. Watch the runs, approve requests, and reply in any panel.
4. Open **Changes** to compare diffs, then **Ship** the one you like.

### Permission modes

| Mode | What agents may do |
|---|---|
| **Read-only** | Look around and plan. All write requests are declined. |
| **Ask me** | ACP agents ask before each risky step. CLI agents can't pause, so they run read-only, and the UI says so. |
| **Auto-edit** | Edit files without asking. Best combined with worktree isolation. |

## Supported agents

Agents are detected on your `PATH` automatically. Click **refresh** under *Agents* in the sidebar after installing one.

| Agent | Protocol | Approvals | Follow-ups | Install |
|---|---|:---:|---|---|
| Claude Code | CLI | – | native resume | `npm i -g @anthropic-ai/claude-code` |
| Codex | CLI | – | transcript | `npm i -g @openai/codex` |
| Gemini CLI | CLI | – | transcript | `npm i -g @google/gemini-cli` |
| Aider | CLI | – | transcript | `pip install aider-chat` |
| Claude Code (ACP) | ACP | ✓ | live session | `npm i -g @zed-industries/claude-code-acp` |
| Codex (ACP) | ACP | ✓ | live session | `codex-acp` |
| Gemini CLI (ACP) | ACP | ✓ | live session | `gemini --experimental-acp` |
| OpenCode (ACP) | ACP | ✓ | live session | `opencode acp` |
| Mock CLI / Mock ACP | both | ✓ | ✓ | built in |

> [!TIP]
> Use the **ACP** variant of an agent when you want per-step approvals and true multi-turn sessions. [Agent Client Protocol](https://agentclientprotocol.com) agents can pause and ask; one-shot CLIs can't.

### Add your own agent

Copy `agents.config.example.json` to `agents.config.json` and add an entry:

```jsonc
{
  "agents": [
    // Any ACP agent: give the command that starts its ACP server
    { "id": "kiro-acp", "name": "Kiro (ACP)", "protocol": "acp", "command": "kiro-cli", "args": ["acp"] },

    // Any CLI: {prompt} and {mode} are substituted into args at run time
    { "id": "opencode-run", "name": "OpenCode (run)", "protocol": "cli", "command": "opencode", "args": ["run", "{prompt}"] },

    // Or send the prompt over stdin
    { "id": "cursor", "name": "Cursor Agent", "protocol": "cli", "command": "cursor-agent", "args": ["-p"], "stdin": true }
  ]
}
```

## Benchmarking agents

Which agent is actually best for *your* kind of work? The eval harness runs agents on a suite of coding tasks and grades each attempt with hidden tests the agent never sees.

```bash
npm run eval -- --list                       # tasks, and which agents are installed
npm run eval -- --agents claude,codex,gemini  # run the full suite
```

Latest run, all 14 tasks, one attempt each ([full report](evals/results/eval-2026-11-30-03-16-23.md)):

| Agent | Solved | Hard | Median time | Total time | Lines changed | Cost |
|---|---:|---:|---:|---:|---:|---:|
| Codex CLI | 14/14 | 8/8 | 33.0s | 9.2 min | 552 | not reported |
| Claude Code (Opus 5.5) | 14/14 | 8/8 | 37.8s | 11.4 min | 960 | $6.32 |

Both agents solved every task, so on this suite they differ in speed and diff size, not correctness. Codex finished faster overall and changed about 42% fewer lines. One attempt each, so small timing gaps are within normal variance.

- **14 tasks** covering bug fixes, features, a refactor, a performance fix and a multi-file change, from easy to hard (8 of the 14 are hard), each with a starter repo, hidden `node:test` tests and a reference solution.
- **Validated suite:** `npm run eval -- --validate` proves every task fails on its starter code and passes with its solution.
- **Fair setup:** the same prompt and starting commit for every agent, each in its own worktree. Hidden tests are copied in only after the agent finishes.
- **Reports** go to `evals/results/` as JSON (every attempt) and Markdown (leaderboard plus a task × agent matrix).

See [`evals/README.md`](evals/README.md) for the metrics and how to add tasks.

## How it works

```mermaid
flowchart LR
  UI["React UI<br/>composer · run panels · diffs"] -- REST --> S
  S -- WebSocket events --> UI
  subgraph S["Node server"]
    O["Orchestrator<br/>turns · approvals · handoff · ship"]
    D["Drivers"]
    O --> D
  end
  D -- "process per turn" --> CLI["CLI agents<br/>claude · codex · gemini · aider"]
  D -- "JSON-RPC over stdio" --> ACP["ACP agents"]
  O -- "worktree per run" --> G[("git")]
```

- **One adapter boundary.** All protocol code lives in [`server/src/drivers.ts`](server/src/drivers.ts): `CliSession` spawns one process per turn and `AcpSession` keeps a JSON-RPC session open.
- **Typed wire contracts.** Server and client share types from [`packages/contracts`](packages/contracts/src/index.ts).
- **Diffs against the starting commit.** The *Changes* tab shows both committed and uncommitted work for each run.
- **ACP file access is sandboxed** to the run's working tree, and writes are refused in read-only mode.

## Configuration

| Env var | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | Port for the UI and API |
| `HOST` | `127.0.0.1` | Bind address |
| `DATA_DIR` | `./data` | Task database and worktrees |
| `DEFAULT_CWD` | where you ran npm | Prefills the project folder in the composer |

> [!WARNING]
> Keep `HOST` on localhost. The server runs agents and git commands on your machine and has **no authentication**.

## Development

```bash
npm run dev        # UI with hot reload on :5173, API on :4000
npm test           # server tests (approvals, threads, handoff, merge, …) using the mock agents
npm run typecheck  # tsc across contracts, server and client
```

The server runs TypeScript directly through Node's type stripping, so there is no server build step.

<details>
<summary><b>Project layout</b></summary>

```
packages/contracts/src/index.ts  Wire types shared by server and client
server/src/index.ts              Express + WebSocket server
server/src/orchestrator.ts       Tasks, turns, approvals, handoff, git shipping
server/src/drivers.ts            CliSession / AcpSession
server/src/jsonrpc.ts            Newline-delimited JSON-RPC 2.0 (ACP transport)
server/src/agents.ts             Agent registry and PATH detection
server/src/parsers.ts            CLI output parsers
server/src/git.ts                Worktrees, diffs, commit, merge, push, gh pr
server/src/store.ts              JSON persistence
server/src/mocks/                Mock CLI and ACP agents
server/src/eval/                 Eval harness: task suite loader, runner, scoring, CLI
evals/tasks/                     Benchmark tasks (starter repo, hidden tests, solution)
client/src/landing/              Landing page
client/src/components/           App UI (shadcn/ui + Tailwind v4 + Radix)
```

</details>

<details>
<summary><b>HTTP API</b></summary>

All types live in [`packages/contracts`](packages/contracts/src/index.ts).

| Method | Path | Body / result |
|---|---|---|
| GET | `/api/agents[?refresh=1]` | `AgentInfo[]` |
| GET | `/api/config` | `ServerConfig` |
| GET | `/api/tasks` · `/api/tasks/:id` | Tasks with run summaries · one task with full output |
| POST | `/api/tasks` | `{ prompt, cwd, agentIds, mode: plan\|ask\|edit, isolate }` |
| DELETE | `/api/tasks/:id` | Stops runs, removes worktrees and branches |
| POST | `/api/runs/:id/messages` | `{ prompt }`: send a follow-up |
| POST | `/api/runs/:id/approval` | `{ approvalId, optionId \| null }` |
| POST | `/api/runs/:id/handoff` | `{ agentId, note? }` |
| POST | `/api/runs/:id/cancel` · `/rerun` | |
| POST | `/api/runs/:id/commit` · `/merge` · `/pr` | `GitActionResult` |
| GET | `/api/runs/:id/diff` | `DiffResult` |
| WS | `/ws` | `ServerEvent`: `task`, `task:deleted`, `run`, `output` |

</details>

## Roadmap

- [ ] Per-turn checkpoints with undo
- [ ] Built-in terminal per worktree
- [ ] Side-by-side diff comparison across runs
- [ ] SQLite storage
- [ ] Desktop app

## Acknowledgements

Several ideas come from [T3 Code](https://github.com/pingdotgg/t3code): shared typed contracts, a single adapter boundary for agent protocols, approvals that can always be declined, and one-button git shipping.
