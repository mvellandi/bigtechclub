// Git operations for candidates (private plans: product/change-management.md, sections 1 and 7; model:
// specs/README.md). A worker changes files in its own worktree. The queue freezes the result as a
// candidate commit on the base and pins it with a private ref. Verify applies the change to the current
// main in memory (git merge-tree), creates the integration commit, and fast-forwards main only if main
// still names the prepared head. None of these steps writes the main checkout's working files, except the
// final fast-forward, which git refuses when uncommitted edits touch the same files.
import { execFileSync } from 'node:child_process';

function git(cwd: string, args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function errorText(error: unknown) {
  const stderr = (error as { stderr?: string }).stderr;
  return (stderr || (error instanceof Error ? error.message : String(error))).trim();
}

export const head = (root: string) => git(root, ['rev-parse', 'HEAD']);

/** Changed paths between two commits. A rename counts as both paths. */
export function changedPaths(root: string, from: string, to: string) {
  return git(root, ['diff', '--name-only', '--no-renames', from, to]).split('\n').filter(Boolean).sort();
}

export function addWorktree(root: string, path: string, base: string) {
  git(root, ['worktree', 'add', '--detach', '--force', path, base]);
}

export function removeWorktree(root: string, path: string) {
  try {
    git(root, ['worktree', 'remove', '--force', path]);
  } catch {
    // Already gone.
  }
}

/** Forgets the worktrees whose directories are gone. */
export const pruneWorktrees = (root: string) => git(root, ['worktree', 'prune']);

/** Freezes the worktree's files as a commit on the base and pins it. Returns the commit and its changed paths. */
export function freeze(root: string, worktree: string, base: string, ref: string, message: string) {
  git(worktree, ['add', '-A']);
  // The node_modules link of an agent worktree is never part of a candidate, with or without an ignore rule.
  git(worktree, ['reset', '-q', '--', 'node_modules']);
  const tree = git(worktree, ['write-tree']);
  const commit = git(worktree, ['commit-tree', tree, '-p', base, '-m', message]);
  git(root, ['update-ref', ref, commit]);
  return { commit, files: changedPaths(root, base, commit) };
}

export type Prepared =
  | { status: 'prepared'; head: string; commit: string }
  | { status: 'stale'; head: string; reason: string };

/**
 * Applies the candidate's change (base → candidate) to the current head. Commits since the base that touch
 * the candidate's files or its check scope, or a merge conflict, make the candidate stale.
 */
export function prepare(root: string, input: {
  base: string; candidate: string; files: readonly string[]; check: (path: string) => boolean; message: string; ref: string;
}): Prepared {
  const current = head(root);
  const overlap = changedPaths(root, input.base, current).filter(path => input.files.includes(path) || input.check(path));
  if (overlap.length) return { status: 'stale', head: current, reason: `Main changed ${overlap.join(', ')} since this candidate was made.` };
  let tree: string;
  try {
    tree = git(root, ['merge-tree', '--write-tree', `--merge-base=${input.base}`, current, input.candidate]).split('\n')[0];
  } catch {
    return { status: 'stale', head: current, reason: 'The change conflicts with main.' };
  }
  const commit = git(root, ['commit-tree', tree, '-p', current, '-m', input.message]);
  git(root, ['update-ref', input.ref, commit]);
  return { status: 'prepared', head: current, commit };
}

export type Integrated = { status: 'integrated' } | { status: 'moved' } | { status: 'refused'; reason: string };

/** Fast-forwards the checkout to the integration commit, only if its head is still the prepared head. */
export function integrate(root: string, prepared: string, commit: string): Integrated {
  if (head(root) !== prepared) return { status: 'moved' };
  try {
    git(root, ['merge', '--ff-only', '--quiet', commit]);
    return { status: 'integrated' };
  } catch (error) {
    return { status: 'refused', reason: errorText(error) };
  }
}

/** Tells whether the commit is in the checkout's history. */
export function isIntegrated(root: string, commit: string) {
  try {
    git(root, ['merge-base', '--is-ancestor', commit, 'HEAD']);
    return true;
  } catch {
    return false;
  }
}
