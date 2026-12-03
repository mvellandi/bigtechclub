// Runs text batches through the job protocol (model: specs/README.md). The queue is the worker for a
// text batch: it applies the edit with text-source.ts in its own worktree, so no agent runs. Verify then
// prepares, integrates, and records the candidate. Each step is a store transition, so a crash between the
// git write and the record is repaired by repeating Verify.
import { join } from 'node:path';
import * as git from './git-candidates.ts';
import { QueueError, type BatchRecord, type TextEdit } from './protocol.ts';
import type { openQueue } from './store.ts';
import { scopeOf, type Scope } from './scopes.ts';
import { planText, saveText, textWrites } from './text-source.ts';

type Store = ReturnType<typeof openQueue>;
type Ref = { id: string; revision: number };

export const candidateRef = (batch: BatchRecord) => `refs/review/candidates/${batch.id}/${batch.revision}-${batch.attempt}`;
export const integrationRef = (batch: BatchRecord) => `refs/review/integrations/${batch.id}/${batch.revision}`;

function message(batch: BatchRecord, title: string) {
  return `${title}\n\nJob: ${batch.id} r${batch.revision}\nScope: ${batch.scope}\n`;
}

const textTitle = (edit: TextEdit) => `Review text (${edit.variants.join(', ')}, ${edit.handling}): "${edit.before}" → "${edit.after}"`;

export function batchEngine(options: {
  root: string;
  store: () => Store;
  /** Directory for the queue's own worktrees, outside the checkout. */
  worktrees: string;
  /** Checks on the integration commit. Returns a reason when a check fails. */
  checks?: (input: { head: string; commit: string; files: readonly string[] }) => string | null | Promise<string | null>;
  scope?: (name: string) => Scope;
}) {
  const { root, store, worktrees } = options;
  const scope = options.scope ?? scopeOf;
  const checks = options.checks ?? (() => null);
  let queue = Promise.resolve();
  /** Runs one operation at a time, so two Verify clicks cannot interleave. */
  const serial = <A>(operation: () => A) => {
    const result = queue.then(operation);
    queue = result.then(() => {}, () => {});
    return result;
  };

  /** The queue as worker: claim, apply the edit at the base in a new worktree, freeze, report. */
  function applyText(batch: BatchRecord) {
    const { batch: claimed, token } = store().batches.claim(batch, 'queue');
    const path = join(worktrees, `${claimed.id}-${claimed.attempt}`);
    git.addWorktree(root, path, claimed.base);
    try {
      try {
        saveText(path, claimed.input);
      } catch (error) {
        return store().batches.block(claimed, token, error instanceof Error ? error.message : String(error));
      }
      const candidate = git.freeze(root, path, claimed.base, candidateRef(claimed), message(claimed, textTitle(claimed.input)));
      return store().batches.report(claimed, token, candidate, scope(claimed.scope).write);
    } finally {
      git.removeWorktree(root, path);
    }
  }

  /** Applies the accepted change to the current head and runs the checks: prepared, stale, or failed. */
  async function prepareOnce(ref: Ref) {
    const batch = store().batches.get(ref.id)!;
    const result = git.prepare(root, {
      base: batch.base, candidate: batch.candidate!, files: batch.files, check: scope(batch.scope).check,
      message: message(batch, textTitle(batch.input)), ref: integrationRef(batch),
    });
    if (result.status === 'stale') return store().batches.prepared(ref, result);
    // This invariant applies even when a caller supplies additional integration checks.
    const changed = git.changedPaths(root, result.head, result.commit);
    if (changed.join('\n') !== [...batch.files].sort().join('\n')) {
      return store().batches.prepared(ref, { status: 'failed', head: result.head,
        reason: `The merged result changes ${changed.join(', ')}.` });
    }
    let failure: string | null;
    try {
      failure = await checks({ head: result.head, commit: result.commit, files: batch.files });
    } catch (error) {
      failure = `Checks could not run: ${error instanceof Error ? error.message : String(error)}`;
    }
    if (failure) return store().batches.prepared(ref, { status: 'failed', head: result.head, reason: failure });
    return store().batches.prepared(ref, result);
  }

  /** One step from `prepared`: record a commit that is already in main, or the git write, or prepare again. */
  function integrateOnce(ref: Ref): { step: 'recorded' | 'written' | 'moved' | 'refused'; batch: BatchRecord } {
    const batch = store().batches.get(ref.id)!;
    // A commit already in main (the step after the git write, or a retry after a crash): record it.
    if (git.isIntegrated(root, batch.commit!)) return { step: 'recorded', batch: store().batches.record(ref) };
    const result = git.integrate(root, batch.head!, batch.commit!);
    if (result.status === 'moved') return { step: 'moved', batch: store().batches.reprepare(ref) };
    if (result.status === 'refused') return { step: 'refused', batch: store().batches.note(ref, result.reason) };
    return { step: 'written', batch };
  }

  /** Prepare, integrate, and record, from whatever step the batch is at. */
  async function finish(ref: Ref) {
    for (let round = 0; round < 8; round++) {
      const batch = store().batches.get(ref.id)!;
      if (batch.status === 'accepting') await prepareOnce(ref);
      else if (batch.status !== 'prepared') return batch;
      else {
        const result = integrateOnce(ref);
        if (result.step === 'refused') return result.batch;
      }
    }
    throw new QueueError('Main keeps moving. Verify again.', 409);
  }

  return {
    /** Where a text is and the ways a Save can change it. Reads the checkout only. */
    planText: (edit: Pick<TextEdit, 'app' | 'variants' | 'before'>) => planText(root, edit),
    /** Makes a text batch and its candidate. An edit that cannot apply is refused before a batch exists. */
    saveText: (edit: TextEdit) => serial(() => {
      const { scope: name } = textWrites(root, edit);
      return applyText(store().batches.create({ kind: 'text', scope: name, base: git.head(root), input: edit }));
    }),
    verify: (ref: Ref, candidate: string) => serial(() => {
      const batch = store().batches.get(ref.id);
      if (batch?.status === 'candidate') store().batches.verify(ref, candidate, scope(batch.scope).write);
      else if (batch?.status !== 'accepting' && batch?.status !== 'prepared') {
        if (batch?.status === 'integrated' && batch.revision === ref.revision && batch.candidate === candidate) return batch;
        throw new QueueError(batch ? `The batch is ${batch.status}.` : 'Batch not found.', batch ? 409 : 404);
      }
      return finish(ref);
    }),
    reject: (ref: Ref) => serial(() => store().batches.reject(ref)),
    withdraw: (ref: Ref) => serial(() => store().batches.withdraw(ref)),
    resubmit: (ref: Ref) => serial(() => applyText(store().batches.resubmit(ref, git.head(root)))),
    /** The single steps, for model replay. */
    steps: { applyText, prepareOnce, integrateOnce, finish },
  };
}
