// Replays the model's traces (specs/traces/job-protocol.json, from `npm run spec:traces`) against the real queue
// store, batch engine, and git in a temporary repository. After each step, the queue and git must hold the state
// that the model expects. Workers are test functions that change files; no agent runs.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { batchEngine } from '../../src/workspace/review/queue/batch-engine.ts';
import * as git from '../../src/workspace/review/queue/git-candidates.ts';
import type { BatchRecord } from '../../src/workspace/review/queue/protocol.ts';
import type { Scope } from '../../src/workspace/review/queue/scopes.ts';
import { openQueue } from '../../src/workspace/review/queue/store.ts';

type Expected = {
  jobs: Record<string, { status: string; rev: number; gen: number; base: number; commit: number }>;
  main: string[];
  dirty: string[];
};
type Step = { action: string; picks: Record<string, string | boolean | null>; expected: Expected };

const traces: Step[][] = JSON.parse(readFileSync(new URL('../../specs/traces/job-protocol.json', import.meta.url), 'utf8'));

// The model's scopes (WRITE_SCOPE and CHECK_SCOPE_OF in specs/job-protocol.qnt).
const writeScope: Record<string, string[]> = { j1: ['variant.css'], j2: ['variant.css', 'page.ts'] };
const checkScope: Record<string, string[]> = { j1: ['variant.css', 'shared.css'], j2: ['variant.css', 'page.ts', 'shared.css'] };
const scope = (name: string): Scope => ({
  name, write: path => writeScope[name].includes(path), check: path => checkScope[name].includes(path),
});
const input = { app: 'Club Web', variant: 'field-quest', variants: 'this', before: 'a', after: 'b' } as const;

function replay(trace: Step[]) {
  const dir = mkdtempSync(join(tmpdir(), 'job-protocol-replay-'));
  const root = join(dir, 'repo');
  const run = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  execFileSync('git', ['init', '-qb', 'main', root]);
  run('config', 'user.name', 'Test');
  run('config', 'user.email', 'test@example.invalid');
  for (const file of ['variant.css', 'shared.css', 'page.ts', 'tool.ts']) writeFileSync(join(root, file), `${file}\n`);
  run('add', '-A');
  run('commit', '-qm', 'Initial');

  const store = openQueue(':memory:');
  let pass = true;
  const engine = batchEngine({
    root, store: () => store, worktrees: join(dir, 'worktrees'), scope, checks: () => pass ? null : 'Failed by the model.',
  });
  const ids: Record<string, string> = {};
  for (const job of ['j1', 'j2']) ids[job] = store.batches.create({ kind: 'text', scope: job, base: git.head(root), input }).id;
  const batch = (job: string) => store.batches.get(ids[job])!;
  const jobOf = Object.fromEntries(Object.entries(ids).map(([job, id]) => [id, job]));
  const workers: Record<string, { job: string; token: string; ref: { id: string; revision: number }; base: string } | null> = { w1: null, w2: null };
  let edits = 0;

  function check(step: Step, index: number) {
    const where = `step ${index} (${step.action})`;
    const commits = run('rev-list', '--first-parent', '--reverse', 'HEAD').split('\n');
    const main = commits.slice(1).map(sha => {
      const job = /^Job: (\S+) r(\d+)$/m.exec(run('log', '-1', '--format=%B', sha));
      return job ? `${jobOf[job[1]]} r${job[2]}` : '';
    });
    expect(main, where).toEqual(step.expected.main);
    expect(run('diff', '--name-only').split('\n').filter(Boolean).sort(), where).toEqual(step.expected.dirty);
    for (const [job, expected] of Object.entries(step.expected.jobs)) {
      const actual: BatchRecord = batch(job);
      expect({ status: actual.status, rev: actual.revision, gen: actual.attempt }, `${where} ${job}`)
        .toEqual({ status: expected.status, rev: expected.rev, gen: expected.gen });
      expect(actual.base, `${where} ${job} base`).toBe(commits[expected.base]);
      if (expected.status === 'integrated') expect(actual.commit, `${where} ${job} commit`).toBe(commits[expected.commit + 1]);
    }
  }

  try {
    trace.forEach((step, index) => {
      const { w, j, file, choice } = step.picks as { w: string; j: string; file: string; choice: boolean };
      switch (step.action) {
        case 'init': break;
        case 'claim': {
          const { batch: claimed, token } = store.batches.claim(batch(j), w);
          workers[w] = { job: j, token, ref: { id: claimed.id, revision: claimed.revision }, base: claimed.base };
          break;
        }
        case 'expire': store.batches.release(batch(j)); break;
        case 'report': {
          const worker = workers[w]!;
          workers[w] = null;
          const path = join(dir, `worktree-${++edits}`);
          git.addWorktree(root, path, worker.base);
          for (const changed of [...writeScope[worker.job], ...(choice ? ['tool.ts'] : [])]) appendFileSync(join(path, changed), `edit ${edits}\n`);
          const candidate = git.freeze(root, path, worker.base, `refs/review/replay/${edits}`, `Candidate ${edits}`);
          git.removeWorktree(root, path);
          try {
            store.batches.report(worker.ref, worker.token, candidate, scope(worker.job).write);
          } catch {
            // The store refused an old claim. The model refuses it too.
          }
          break;
        }
        case 'otherCommit':
          appendFileSync(join(root, file), `other ${++edits}\n`);
          run('commit', '-qm', 'Other work', '--', file);
          break;
        case 'editLocal': appendFileSync(join(root, file), `local ${++edits}\n`); break;
        case 'commitLocal': run('commit', '-qam', 'Local work'); break;
        case 'verify': store.batches.verify(batch(j), batch(j).candidate!, scope(j).write); break;
        case 'reject': store.batches.reject(batch(j)); break;
        case 'withdraw': store.batches.withdraw(batch(j)); break;
        case 'resubmit': store.batches.resubmit(batch(j), git.head(root)); break;
        case 'prepare':
          pass = choice;
          engine.steps.prepareOnce(batch(j));
          break;
        case 'integrate': expect(engine.steps.integrateOnce(batch(j)).step, `step ${index}`).toBe('written'); break;
        case 'reprepare': expect(engine.steps.integrateOnce(batch(j)).step, `step ${index}`).toBe('moved'); break;
        case 'record': expect(engine.steps.integrateOnce(batch(j)).step, `step ${index}`).toBe('recorded'); break;
        default: throw new Error(`Unknown model action ${step.action}.`);
      }
      check(step, index);
    });
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test.each(traces.map((trace, index) => [index, trace] as const))('model trace %i replays on the queue and git', (_index, trace) => {
  replay(trace);
});
