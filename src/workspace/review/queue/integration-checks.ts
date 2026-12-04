import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import * as git from './git-candidates.ts';

const exec = promisify(execFile);

/**
 * Run checks on the prepared commit, never on the main checkout. Typecheck and build check the whole project. The unit
 * tests are only those whose module graph imports a changed file (`vitest related`): the full suite takes about 30 s,
 * and the related tests of a variant edit take under 1 s. The development gate (`npm run test`) still runs all tests.
 */
export function integrationChecks(root: string, directory: string) {
  return async ({ commit, files }: { commit: string; files: readonly string[] }): Promise<string | null> => {
    const path = mkdtempSync(join(directory, 'integration-'));
    rmSync(path, { recursive: true });
    try {
      git.addWorktree(root, path, commit);
      if (!readFileSync(join(path, 'package-lock.json')).equals(readFileSync(join(root, 'package-lock.json')))) {
        return 'The prepared commit uses different dependencies.';
      }
      symlinkSync(join(root, 'node_modules'), join(path, 'node_modules'), 'dir');
      const steps = [
        ['npm', 'run', 'typecheck'],
        ['npx', 'vitest', 'related', '--run', '--passWithNoTests', ...files],
        ['npm', 'run', 'build'],
      ];
      for (const [command, ...args] of steps) {
        try {
          await exec(command!, args, { cwd: path, maxBuffer: 20 * 1024 * 1024 });
        } catch {
          return `Integration check failed: ${[command, ...args.slice(0, 3)].join(' ')}.`;
        }
      }
      return null;
    } finally {
      git.removeWorktree(root, path);
    }
  };
}
