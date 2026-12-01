// Creates the local visual baseline from a git ref: npm run test:visual:baseline -- <ref>
// 1. Check out <ref> in a temporary worktree.
// 2. Serve it with its own dependencies.
// 3. Run this checkout's visual suite against it with --update-snapshots=all.
// 4. Record the ref in .visual-baseline/baseline.json, and remove the temporary worktree.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = process.cwd();
const ref = process.argv[2] ?? 'main';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

if (!existsSync(path.join(root, 'playwright.visual.config.ts'))) {
  console.error('Run this command from the repository root.');
  process.exit(2);
}

const sha = git('rev-parse', '--verify', `${ref}^{commit}`);
const worktree = mkdtempSync(path.join(tmpdir(), 'visual-baseline-'));
const baselineDir = path.join(root, '.visual-baseline');
console.log(`Creating the visual baseline from ${ref} (${sha.slice(0, 7)}) in ${worktree}`);
git('worktree', 'add', '--detach', worktree, sha);

let status = 1;
try {
  const sameLockfile = readFileSync(path.join(root, 'package-lock.json'), 'utf8') ===
    readFileSync(path.join(worktree, 'package-lock.json'), 'utf8');
  if (sameLockfile) {
    symlinkSync(path.join(root, 'node_modules'), path.join(worktree, 'node_modules'), 'dir');
  } else {
    console.log(`${ref} has different dependencies. Installing them in the temporary worktree.`);
    const install = spawnSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: worktree, stdio: 'inherit' });
    if (install.status !== 0) throw new Error('npm ci failed in the temporary worktree.');
  }

  rmSync(baselineDir, { recursive: true, force: true });
  const run = spawnSync('npx', ['playwright', 'test', '--config', 'playwright.visual.config.ts', '--update-snapshots=all'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, VISUAL_BASELINE_RUN: '1', VISUAL_SERVER_DIR: worktree, VISUAL_PORT: process.env.VISUAL_BASELINE_PORT ?? '4179' },
  });
  status = run.status ?? 1;
  mkdirSync(baselineDir, { recursive: true });
  writeFileSync(path.join(baselineDir, 'baseline.json'), JSON.stringify({
    ref, sha, createdAt: new Date().toISOString(), complete: status === 0,
  }, null, 2) + '\n');
  console.log(status === 0
    ? `Baseline created from ${ref}. Run npm run test:visual after your change.`
    : `Some baseline screenshots failed. The baseline from ${ref} is incomplete. Read the errors above.`);
} finally {
  git('worktree', 'remove', '--force', worktree);
}
process.exit(status);
