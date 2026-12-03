// Text batches end to end against a temporary git repository: Save text makes a candidate in the queue's own
// worktree, and Verify commits it to main. No agent runs (model: specs/README.md).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { batchEngine } from '../../src/workspace/review/queue/batch-engine.ts';
import * as git from '../../src/workspace/review/queue/git-candidates.ts';
import { scopeOf } from '../../src/workspace/review/queue/scopes.ts';
import { openQueue } from '../../src/workspace/review/queue/store.ts';

const quest = 'src/club-web/variants/field-quest/home.ts';
const atlas = 'src/club-web/variants/pocket-atlas/home.ts';
const shared = 'src/pages/program.ts';
const edit = { app: 'Club Web', variants: ['field-quest'], before: 'Field notes', after: 'Trail notes', handling: 'own' } as const;

let dir: string;
let root: string;
let now: number;
let store: ReturnType<typeof openQueue>;
let engine: ReturnType<typeof batchEngine>;

const run = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const read = (path: string) => readFileSync(join(root, path), 'utf8');
function put(path: string, content: string) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}
function commit(path: string, content: string, message = 'Other work') {
  put(path, content);
  run('add', path);
  run('commit', '-qm', message);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'batch-engine-'));
  root = join(dir, 'repo');
  mkdirSync(root);
  run('init', '-qb', 'main');
  run('config', 'user.name', 'Test');
  run('config', 'user.email', 'test@example.invalid');
  put(quest, "export const title = 'Field notes';\n");
  put(atlas, "export const title = 'Atlas';\n");
  put(shared, "export const heading = 'Session archive';\n");
  run('add', '-A');
  run('commit', '-qm', 'Initial');
  now = 1_000;
  store = openQueue(':memory:', () => now, 100);
  engine = batchEngine({ root, store: () => store, worktrees: join(dir, 'worktrees') });
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Save text makes a candidate without touching main; Verify commits it once', async () => {
  const head = git.head(root);
  const batch = await engine.saveText(edit);
  expect(batch).toMatchObject({ status: 'candidate', scope: 'variant/club-web/field-quest', files: [quest], base: head });
  expect(read(quest)).toContain('Field notes');
  expect(git.head(root)).toBe(head);

  const verified = await engine.verify(batch, batch.candidate!);
  expect(verified.status).toBe('integrated');
  expect(read(quest)).toContain('Trail notes');
  expect(run('log', '-1', '--format=%B')).toContain(`Job: ${batch.id} r1\nScope: variant/club-web/field-quest`);
  expect(run('rev-parse', 'HEAD^')).toBe(head);

  // A second click returns the same commit.
  const again = await engine.verify(batch, batch.candidate!);
  expect(again.commit).toBe(verified.commit);
  expect(run('rev-list', '--count', 'HEAD')).toBe('2');
  expect(store.batches.ledger(batch.id).map(event => event.status))
    .toEqual(['queued', 'claimed', 'candidate', 'accepting', 'prepared', 'integrated']);
});

test('asynchronous checks do not integrate before they finish and rerun if main moves', async () => {
  let release!: () => void;
  let started!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const checking = new Promise<void>(resolve => { started = resolve; });
  let calls = 0;
  engine = batchEngine({ root, store: () => store, worktrees: join(dir, 'worktrees'), checks: async () => {
    calls++;
    if (calls === 1) { started(); await waiting; }
    return null;
  } });
  const batch = await engine.saveText(edit);
  const result = engine.verify(batch, batch.candidate!);
  await checking;
  expect(store.batches.get(batch.id)?.status).toBe('accepting');
  expect(read(quest)).toContain('Field notes');
  commit(atlas, "export const title = 'Atlas 2';\n");
  release();
  expect((await result).status).toBe('integrated');
  expect(calls).toBe(2);
});

test('a check error records a failure and does not integrate', async () => {
  engine = batchEngine({ root, store: () => store, worktrees: join(dir, 'worktrees'), checks: async () => {
    throw new Error('test runner unavailable');
  } });
  const batch = await engine.saveText(edit);
  expect(await engine.verify(batch, batch.candidate!)).toMatchObject({ status: 'failed', reason: expect.stringContaining('test runner unavailable') });
  expect(read(quest)).toContain('Field notes');
});

test('an unrelated commit and an unrelated uncommitted edit do not block Verify', async () => {
  const batch = await engine.saveText(edit);
  commit(atlas, "export const title = 'Atlas 2';\n");
  const other = git.head(root);
  put(shared, "export const heading = 'Session archive (local)';\n");
  const verified = await engine.verify(batch, batch.candidate!);
  expect(verified.status).toBe('integrated');
  expect(run('rev-parse', 'HEAD^')).toBe(other);
  expect(read(shared)).toContain('(local)');
  expect(read(quest)).toContain('Trail notes');
});

test('a commit in the check scope makes the candidate stale; Apply again makes a new revision', async () => {
  const batch = await engine.saveText(edit);
  commit('src/club-web/variants/field-quest/field-quest.css', '.field-quest { color: red; }\n');
  const stale = await engine.verify(batch, batch.candidate!);
  expect(stale).toMatchObject({ status: 'stale' });
  expect(stale.reason).toContain('field-quest.css');
  expect(read(quest)).toContain('Field notes');

  const again = await engine.resubmit(stale);
  expect(again).toMatchObject({ status: 'candidate', revision: 2, base: git.head(root) });
  expect((await engine.verify(again, again.candidate!)).status).toBe('integrated');
  expect(read(quest)).toContain('Trail notes');
});

test('an uncommitted edit to the same file keeps the batch prepared until it is gone', async () => {
  const batch = await engine.saveText(edit);
  put(quest, "export const title = 'Field notes';\n// local\n");
  const held = await engine.verify(batch, batch.candidate!);
  expect(held.status).toBe('prepared');
  expect(held.reason).toMatch(/local changes/);
  expect(read(quest)).toContain('// local');

  run('checkout', '--', quest);
  expect((await engine.verify(batch, batch.candidate!)).status).toBe('integrated');
});

test('Verify after a crash between the git write and the record recovers the same commit', async () => {
  const batch = await engine.saveText(edit);
  store.batches.verify(batch, batch.candidate!, scopeOf(batch.scope).write);
  // Prepare, then the git write, then a crash: the record is missing.
  const prepared = git.prepare(root, {
    base: batch.base, candidate: batch.candidate!, files: batch.files, check: () => false, message: 'Crash test', ref: 'refs/review/test',
  });
  if (prepared.status !== 'prepared') throw new Error('expected prepared');
  store.batches.prepared(batch, prepared);
  expect(git.integrate(root, prepared.head, prepared.commit).status).toBe('integrated');

  const recovered = await engine.verify(batch, batch.candidate!);
  expect(recovered).toMatchObject({ status: 'integrated', commit: prepared.commit });
  expect(run('rev-list', '--count', 'HEAD')).toBe('2');
});

test('Reject leaves main unchanged; a candidate outside its scope is blocked', async () => {
  const head = git.head(root);
  const batch = await engine.saveText(edit);
  expect((await engine.reject(batch)).status).toBe('rejected');
  expect(git.head(root)).toBe(head);

  const job = store.batches.create({ kind: 'text', scope: 'variant/club-web/field-quest', base: head, input: edit });
  const { batch: claimed, token } = store.batches.claim(job, 'worker');
  const worktree = join(dir, 'outside');
  git.addWorktree(root, worktree, head);
  writeFileSync(join(worktree, atlas), "export const title = 'Changed';\n");
  const candidate = git.freeze(root, worktree, head, 'refs/review/test-outside', 'Outside');
  expect(store.batches.report(claimed, token, candidate, scopeOf(claimed.scope).write))
    .toMatchObject({ status: 'blocked', reason: expect.stringContaining(atlas) });
});

test('an expired claim returns to the queue, and the old token cannot report', () => {
  const job = store.batches.create({ kind: 'text', scope: 'shared', base: git.head(root), input: edit });
  const { token } = store.batches.claim(job, 'w1');
  now += 101;
  expect(store.batches.get(job.id)?.status).toBe('queued');
  const second = store.batches.claim(job, 'w2');
  expect(second.batch.attempt).toBe(2);
  expect(() => store.batches.report(job, token, { commit: 'c'.repeat(40), files: [shared] }, () => true)).toThrow(/inactive/);
});

test('an edit that cannot apply is refused before a batch exists', async () => {
  await expect(engine.saveText({ ...edit, before: 'Missing text' })).rejects.toThrow(/not a string literal/);
  expect(store.batches.list()).toEqual([]);
});

test('one Save text for two variants makes one batch with one scope over both variant files', async () => {
  commit(atlas, "export const title = 'Field notes';\n");
  const batch = await engine.saveText({ ...edit, variants: ['field-quest', 'pocket-atlas'] });
  expect(batch).toMatchObject({ status: 'candidate', scope: 'variant/club-web/field-quest+variant/club-web/pocket-atlas' });
  expect([...batch.files].sort()).toEqual([quest, atlas].sort());
  expect((await engine.verify(batch, batch.candidate!)).status).toBe('integrated');
  expect(read(quest)).toContain('Trail notes');
  expect(read(atlas)).toContain('Trail notes');
});
