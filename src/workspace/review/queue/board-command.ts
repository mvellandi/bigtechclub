import { Command } from 'effect/ui';
import { Effect, Schema } from 'effect';
import { Message } from '../board-message';
import { loadChanges, saveChanges, type Change } from '../change-set';
import { sendQueueOperation } from './client';
import { BatchRecord, Commit, Draft, QueueView, Reference, RequestRecord, decode, type Submission } from './protocol';

const Action = Schema.Union([
  Schema.Struct({ type: Schema.Literal('history') }),
  Schema.Struct({ type: Schema.Literal('sync') }),
  Schema.Struct({
    type: Schema.Literal('submit'), baseCommit: Commit,
    /** One change set per variant. */
    sets: Schema.Array(Schema.Struct({ changes: Schema.Array(Draft), existing: Schema.NullOr(RequestRecord) })),
  }),
  Schema.Struct({ type: Schema.Literal('authorize'), request: RequestRecord }),
  Schema.Struct({ type: Schema.Literal('withdraw'), ref: Reference }),
  Schema.Struct({ type: Schema.Literal('dispatch') }),
  /** Request shared change: a note request in the shared scope, for a variant batch that is blocked on a shared file. */
  Schema.Struct({ type: Schema.Literal('shared'), baseCommit: Commit, request: RequestRecord, reason: Schema.String }),
  Schema.Struct({ type: Schema.Literals(['verifyBatch', 'rejectBatch', 'withdrawBatch', 'resubmitBatch']), ref: Reference, candidate: Schema.NullOr(Commit) }),
]);

function localPath(raw: string) {
  const url = new URL(raw, 'http://localhost');
  return url.pathname + url.search + url.hash;
}

/** The submitted copy of a draft. The queue checks that the checkout includes the draft's source commit. */
export function snapshot(change: Change): Draft | null {
  if (!change.theme || !change.sourceCommit) return null;
  return { ...change, theme: change.theme, url: localPath(change.url), element: { ...change.element, state: null } };
}

function sameDraft(change: Change, recorded: Draft) {
  if (change.id !== recorded.id || change.updatedAt !== recorded.updatedAt) return false;
  const candidate = snapshot(change);
  if (!candidate) return false;
  const normalize = Schema.decodeUnknownSync(Draft);
  return JSON.stringify(normalize(candidate)) === JSON.stringify(normalize(recorded));
}

export function currentRequest(requests: readonly RequestRecord[], changes: readonly Draft[]) {
  const first = changes[0];
  return requests.find(request => (request.status === 'queued' || request.status === 'sent') &&
    request.submission.app === first.app && request.submission.variant === first.variant &&
    request.submission.changes.some(saved => changes.some(change => change.id === saved.id))) ?? null;
}

/** The agent batch that holds the request revision. */
export function batchOfRequest(batches: readonly BatchRecord[], request: RequestRecord) {
  return batches.find(batch => batch.kind === 'agent' &&
    batch.input.requests.some(ref => ref.id === request.id && ref.revision === request.revision)) ?? null;
}

/** Tells whether a request no longer needs the reviewer or the agent: withdrawn, replaced, or its batch is closed. */
export function requestClosed(view: QueueView, request: RequestRecord) {
  if (request.status !== 'sent') return ['withdrawn', 'superseded', 'closed'].includes(request.status);
  const batch = batchOfRequest(view.batches, request);
  return batch !== null && closedBatchStatuses.includes(batch.status);
}

function holds(request: RequestRecord, change: Change) {
  return request.submission.app === change.app && request.submission.variant === change.variant &&
    request.submission.changes.some(saved => saved.id === change.id && saved.updatedAt === change.updatedAt);
}

/**
 * Drafts that are not in a request. A submitted draft stays with its request until the reviewer
 * edits it, or chooses Edit and resubmit on the request.
 */
export function unsubmitted(changes: readonly Change[], queue: QueueView | null, includeBatches = false) {
  const held = queue?.requests.filter(request => request.status !== 'superseded') ?? [];
  const batches = includeBatches ? [] : queue?.batches ?? [];
  return changes.filter(change => !held.some(request => holds(request, change)) && !batches.some(batch => inBatch(batch, change)));
}

/** Statuses after which a batch no longer needs the reviewer. */
export const closedBatchStatuses: readonly BatchRecord['status'][] = ['integrated', 'rejected', 'withdrawn'];

/** Tells whether a text draft is the edit of this Save text batch. */
export function inBatch(batch: BatchRecord, change: Change) {
  if (batch.kind !== 'text') return false;
  const { input } = batch;
  return Boolean(change.text) && change.app === input.app && change.text!.before === input.before && change.text!.after === input.after &&
    input.variants.includes(change.variant);
}

/** Removes the stored drafts of closed requests and batches. Their records stay in the queue. */
export function retireClosed(changes: readonly Change[], view: QueueView) {
  const closed = view.requests.filter(request => request.status !== 'superseded' && requestClosed(view, request));
  const batches = view.batches.filter(batch => closedBatchStatuses.includes(batch.status));
  return changes.filter(change => !closed.some(request => holds(request, change)) && !batches.some(batch => inBatch(batch, change)));
}

async function withRetryKey(input: Omit<Submission, 'key'>): Promise<Submission> {
  const data = new TextEncoder().encode(JSON.stringify(input));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return { ...input, key: [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('') };
}

export class QueueCommand extends Command.Service<QueueCommand>()('ReviewQueue', {
  args: { action: Action },
  success: Message,
}) {
  static readonly layer = this.toLayer(({ action }) => {
    const place = action.type === 'submit' ? 'changes' : action.type === 'sync' ? 'sync' : 'requests';
    return Effect.tryPromise(async signal => {
      const post = (operation: Parameters<typeof sendQueueOperation>[1]) => sendQueueOperation(window.location.origin, operation, signal);
      let status = '';
      if (action.type === 'submit') {
        const { baseCommit, sets } = action;
        const results: RequestRecord[] = [];
        for (const { changes, existing } of sets) {
          const [first] = changes;
          const same = existing?.submission.baseCommit === baseCommit && existing.submission.changes.length === changes.length &&
            changes.every(change => existing.submission.changes.some(saved => sameDraft(change, saved)));
          const submission = same ? existing.submission : await withRetryKey({
            version: 4, kind: 'review-change-set', authorization: 'reviewer', baseCommit,
            app: first.app, variant: first.variant, changes,
            ...(existing ? { replaces: { id: existing.id, revision: existing.revision } } : {}),
          });
          results.push(decode(RequestRecord, await post({ type: 'submit', submission })));
        }
        const [result] = results;
        status = (results.length > 1 ? `${results.length} requests submitted.`
          : result.revision > 1 ? `Request updated to revision ${result.revision}.` : 'Request submitted.') + ' See Requests below.';
      } else if (action.type === 'authorize') {
        const { id, revision, submission: { key: _key, ...input } } = action.request;
        const submission = await withRetryKey({ ...input, authorization: 'reviewer', replaces: { id, revision } });
        await post({ type: 'submit', submission });
        status = 'Request authorized.';
      } else if (action.type === 'withdraw') {
        await post({ type: 'withdraw', ref: action.ref });
        status = 'Request withdrawn. It is in History.';
      } else if (action.type === 'dispatch') {
        const { requests, batches } = decode(Schema.Struct({ requests: Schema.Int, batches: Schema.Int }), await post({ type: 'dispatch' }));
        status = `Sent ${requests} ${requests === 1 ? 'request' : 'requests'} to the agent as ${batches} ${batches === 1 ? 'batch' : 'batches'}.`;
      } else if (action.type === 'shared') {
        const { request, reason, baseCommit } = action;
        const [first] = request.submission.changes;
        const note = `Add the shared change that this request needs: ${reason}` + (first.note ? ` Request: ${first.note}` : '');
        const { key: _key, replaces: _replaces, ...input } = request.submission;
        const submission = await withRetryKey({
          ...input, baseCommit, authorization: 'reviewer', scope: 'shared',
          changes: [{ ...first, id: crypto.randomUUID(), updatedAt: new Date().toISOString(), style: null, text: null, note }],
        });
        await post({ type: 'submit', submission });
        status = 'Shared change requested. Send it to the agent, then apply the blocked batch again.';
      } else if (action.type === 'verifyBatch' || action.type === 'rejectBatch' || action.type === 'withdrawBatch' || action.type === 'resubmitBatch') {
        const batch = decode(BatchRecord, action.type === 'verifyBatch'
          ? await post({ type: action.type, ref: action.ref, candidate: action.candidate! })
          : await post({ type: action.type, ref: action.ref }));
        status = batchStatus(batch);
      }
      const queue = decode(QueueView, await post({ type: 'history' }));
      const saved = loadChanges();
      const remaining = retireClosed(saved, queue);
      if (remaining.length !== saved.length) saveChanges(remaining);
      return Message.QueueUpdated({ queue, status, place });
    }).pipe(Effect.catch(cause => Effect.succeed(Message.QueueFailed({
      place,
      status: cause.cause instanceof Error ? cause.cause.message : 'The local queue is unavailable.',
    }))));
  });
}

/** What the reviewer needs to know after a batch step. */
export function batchStatus(batch: BatchRecord) {
  const commit = batch.commit?.slice(0, 7);
  switch (batch.status) {
    case 'candidate': return 'The batch is ready. Compare, then verify or reject it under Requests.';
    case 'integrated': return `Committed (${commit}).`;
    case 'prepared': return batch.reason ? `Not committed yet: ${batch.reason}` : 'Not committed yet. Verify again.';
    case 'stale': case 'failed': case 'blocked': return `Batch ${batch.status}: ${batch.reason ?? ''}`.trim();
    default: return `Batch ${batch.status}.`;
  }
}

/** Copies a request's changes back into the drafts, so that the reviewer can edit and submit them again. */
export const reopenRequest = Command.make('ReopenReviewRequest', { args: { request: RequestRecord } }, ({ request }) =>
  Effect.sync(() => {
    const updatedAt = new Date().toISOString();
    return Message.RequestReopened({ changes: request.submission.changes.map(change => ({ ...change, updatedAt })) });
  }),
);
