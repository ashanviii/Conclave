// Git helpers: per-run worktree isolation, diffs, commits, merges, PRs.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import type { DiffResult } from '@conclave/contracts';

function exec(cmd: string, args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { cwd, windowsHide: true, maxBuffer: 50 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        err.message = `${cmd} ${args.join(' ')} failed: ${(stderr || err.message).trim()}`;
        return reject(err);
      }
      resolve(stdout);
    });
  });
}

export const git = (args: string[], cwd: string): Promise<string> => exec('git', args, cwd);

/** Returns the repo top-level dir, or null if cwd is not inside a git repo. */
export async function repoRoot(cwd: string): Promise<string | null> {
  try {
    return path.resolve((await git(['rev-parse', '--show-toplevel'], cwd)).trim());
  } catch {
    return null;
  }
}

export interface WorktreeInfo {
  worktree: string;
  branch: string;
  repo: string;
  runCwd: string;
  baseCommit: string;
}

/**
 * Create an isolated worktree for a run on a new branch, starting from `baseRef`
 * (HEAD by default). runCwd preserves the sub-directory the user pointed at.
 */
export async function createWorktree(opts: {
  cwd: string;
  worktreesDir: string;
  runId: string;
  agentId: string;
  baseRef?: string;
}): Promise<WorktreeInfo> {
  const { cwd, worktreesDir, runId, agentId, baseRef = 'HEAD' } = opts;
  const root = await repoRoot(cwd);
  if (!root) throw new Error(`Not a git repository: ${cwd}`);
  await git(['rev-parse', '--verify', 'HEAD'], root).catch(() => {
    throw new Error('Repository has no commits yet; worktree isolation needs at least one commit.');
  });
  const branch = `agent/${agentId}-${runId.slice(0, 8)}`;
  fs.mkdirSync(worktreesDir, { recursive: true });
  // Use the long, canonical path. A Windows 8.3 short path (C:\Users\ABCDEF~1\...),
  // common under %TEMP%, makes agents like Claude Code treat their own files as
  // outside the working directory and refuse to edit them without approval.
  const worktree = path.join(fs.realpathSync.native(worktreesDir), runId);
  await git(['worktree', 'add', '-b', branch, worktree, baseRef], root);
  // realpath normalizes Windows 8.3 short names / symlinks so the relative path is correct.
  const rel = path.relative(fs.realpathSync.native(root), fs.realpathSync.native(cwd));
  const runCwd = path.join(worktree, rel);
  const baseCommit = (await git(['rev-parse', 'HEAD'], worktree)).trim();
  return { worktree, branch, repo: root, runCwd: fs.existsSync(runCwd) ? runCwd : worktree, baseCommit };
}

export async function removeWorktree(opts: { repo: string | null; worktree: string | null; branch: string | null }): Promise<void> {
  const { repo, worktree, branch } = opts;
  if (!repo) return;
  if (worktree) {
    // An agent process that was just stopped may still hold the folder open
    // (Windows refuses to delete it until the process exits), so retry briefly,
    // then delete the folder directly and let git forget the worktree.
    for (let attempt = 0; attempt < 5 && fs.existsSync(worktree); attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 200 * attempt));
      await git(['worktree', 'remove', '--force', worktree], repo).catch(() => {});
    }
    if (fs.existsSync(worktree)) {
      fs.rmSync(worktree, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    }
    await git(['worktree', 'prune'], repo).catch(() => {});
  }
  if (branch) await git(['branch', '-D', branch], repo).catch(() => {});
}

/**
 * Diff of the working tree (including untracked files) against `base`
 * (HEAD by default). For worktree runs `base` is the commit the run started
 * from, so committed and uncommitted agent changes both show up.
 */
export async function diff(dir: string, base = 'HEAD'): Promise<DiffResult> {
  const root = await repoRoot(dir);
  if (!root) return { isRepo: false, stat: '', patch: '' };
  // Mark untracked files as intent-to-add so they show up in the diff.
  await git(['add', '--intent-to-add', '--all'], root).catch(() => {});
  const [stat, patch] = await Promise.all([git(['diff', base, '--stat'], root), git(['diff', base], root)]);
  return { isRepo: true, stat, patch };
}

/** Number of commits on `head` that are not on `base`. */
export async function commitsAhead(dir: string, base: string, head = 'HEAD'): Promise<number> {
  return Number((await git(['rev-list', '--count', `${base}..${head}`], dir)).trim());
}

export async function hasChanges(dir: string): Promise<boolean> {
  return (await git(['status', '--porcelain'], dir)).trim().length > 0;
}

/** Identity flags so commits work even when the user never configured git. */
async function identityArgs(dir: string): Promise<string[]> {
  const email = await git(['config', 'user.email'], dir).catch(() => '');
  return email.trim() ? [] : ['-c', 'user.name=Conclave', '-c', 'user.email=conclave@localhost'];
}

/** Stage and commit everything. Returns the new commit sha, or null if there was nothing to commit. */
export async function commitAll(dir: string, message: string): Promise<string | null> {
  if (!(await hasChanges(dir))) return null;
  await git(['add', '--all'], dir);
  await git([...(await identityArgs(dir)), 'commit', '-m', message], dir);
  return (await git(['rev-parse', 'HEAD'], dir)).trim();
}

export async function currentBranch(repo: string): Promise<string> {
  return (await git(['rev-parse', '--abbrev-ref', 'HEAD'], repo)).trim();
}

/** Merge `branch` into whatever the user's checkout has checked out. Aborts cleanly on conflict. */
export async function mergeBranch(repo: string, branch: string, message: string): Promise<string> {
  const target = await currentBranch(repo);
  try {
    await git([...(await identityArgs(repo)), 'merge', '--no-ff', '-m', message, branch], repo);
  } catch (err) {
    await git(['merge', '--abort'], repo).catch(() => {});
    throw err;
  }
  return target;
}

export async function pushBranch(dir: string, branch: string): Promise<void> {
  await git(['push', '-u', 'origin', branch], dir);
}

export async function createPullRequest(dir: string, opts: { branch: string; title: string; body: string }): Promise<string> {
  const out = await exec('gh', ['pr', 'create', '--head', opts.branch, '--title', opts.title, '--body', opts.body], dir);
  return out.trim().split(/\r?\n/).at(-1) ?? '';
}
