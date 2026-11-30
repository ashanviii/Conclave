# Conclave evals

A small benchmark for comparing coding agents on the same tasks. Each agent gets the task prompt in its own git worktree (auto-edit mode), and is then graded with **hidden tests it never sees**.

```bash
npm run eval -- --list                          # tasks and which agents are installed
npm run eval -- --agents claude,codex           # run every task on two agents
npm run eval -- --agents claude --tasks slugify,csv-parser --repeat 3
npm run eval -- --validate                      # check the suite itself; no agents needed
```

Reports are written to `evals/results/` as JSON (every attempt) and Markdown (leaderboard and task matrix). `latest.md` always holds the most recent run.

## Metrics

| Metric | Meaning |
|---|---|
| **Pass rate** | Share of attempts where *every* hidden test passed |
| **Tests passed** | Share of individual hidden tests passed, for partial credit |
| **Easy / Medium / Hard** | Solved attempts per difficulty level |
| **Median time** | Wall-clock time per attempt |
| **Cost** | Total reported cost, for agents that report it (Claude Code does) |
| **Median lines changed** | Diff size of solved attempts, as a rough measure of how focused the change was |

An attempt that exceeds the time limit (`--timeout`, default 600 s) is stopped and counts as unsolved.

## Tasks

| Task | Type | Difficulty |
|---|---|---|
| `fix-fizzbuzz` | bug fix | easy |
| `slugify` | feature | easy |
| `parse-duration` | feature | medium |
| `lru-cache` | feature | medium |
| `login-validation` | feature in existing code | medium |
| `promisify-config` | refactor | medium |
| `csv-parser` | feature | hard |
| `token-bucket` | feature | hard |
| `event-emitter` | bug fix (vague report, re-entrancy) | hard |
| `semver-satisfies` | feature (many edge cases) | hard |
| `async-pool` | feature (concurrency) | hard |
| `template-blocks` | feature in existing code | hard |
| `merge-contacts` | performance (timed test) plus a crash fix | hard |
| `cart-coupons` | feature across several modules | hard |

## Adding a task

Create `evals/tasks/<id>/` with:

```
task.json   { "title", "category": "bugfix|feature|refactor|performance", "difficulty": "easy|medium|hard", "prompt", "timeoutSec"? }
repo/       the starter project the agent works in
hidden/     *.test.js files (node:test), copied to __eval__/ only for grading
solution/   a reference solution, copied over repo/ only by --validate
```

Hidden tests import from `../src/...`, relative to `__eval__/`. Run `npm run eval -- --validate` afterwards: every task must **fail** on its starter code and **pass** with its solution, which proves the task is neither trivial nor impossible. `npm test` checks this too.

## Fairness notes

- Every agent gets the identical prompt and starter commit.
- Hidden tests are copied in after the agent finishes, replacing anything the agent wrote at that path, so agents can't see or fake them.
- Agents in the same task run in parallel, so timings can be affected by load. Use `--repeat` to smooth out variance.
- Agent output is nondeterministic. Treat a single run as a sample, not a verdict.
