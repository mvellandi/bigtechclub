import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import * as git from './git-candidates.ts';

const exec = promisify(execFile);

/** Run checks on the prepared commit, never on the main checkout. */
export function integrationChecks(root: string, directory: string) {
  return async ({ commit }: { commit: string }): Promise<string | null> => {
    const path = mkdtempSync(join(directory, 'integration-'));
    rmSync(path, { recursive: true });
    try {
      git.addWorktree(root, path, commit);
      if (!readFileSync(join(path, 'package-lock.json')).equals(readFileSync(join(root, 'package-lock.json')))) {
        return 'The prepared commit uses different dependencies.';
      }
      symlinkSync(join(root, 'node_modules'), join(path, 'node_modules'), 'dir');
      for (const command of ['typecheck', 'test', 'build']) {
        try {
          await exec('npm', ['run', command], { cwd: path, maxBuffer: 20 * 1024 * 1024 });
        } catch {
          return `Integration check failed: npm run ${command}.`;
        }
      }
      return null;
    } finally {
      git.removeWorktree(root, path);
    }
  };
}
