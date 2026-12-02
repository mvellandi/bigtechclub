import { Command } from 'effect/ui';
import { Effect, Schema } from 'effect';
import { Message } from '../board-message';
import { loadChanges, saveChanges, type Change } from '../change-set';
import { sendQueueOperation } from './client';
import { Commit, Draft, QueueView, Reference, RequestRecord, decode, type Submission } from './protocol';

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
  Schema.Struct({ type: Schema.Literal('verify'), ref: Reference, commit: Commit }),
  Schema.Struct({ type: Schema.Literal('reject'), ref: Reference }),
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
  return requests.find(request => request.status !== 'superseded' && request.status !== 'verified' &&
    request.status !== 'proposed' && request.submission.app === first.app && request.submission.variant === first.variant &&
    request.submission.changes.some(saved => changes.some(change => change.id === saved.id))) ?? null;
}

/** Statuses after which a request no longer needs the reviewer or the agent. */
export const closedStatuses: readonly RequestRecord['status'][] = ['verified', 'rejected', 'withdrawn', 'superseded'];

function holds(request: RequestRecord, change: Change) {
  return request.submission.app === change.app && request.submission.variant === change.variant &&
    request.submission.changes.some(saved => saved.id === change.id && saved.updatedAt === change.updatedAt);
}

/**
 * Drafts that are not in a request. A submitted draft stays with its request until the reviewer
 * edits it, or chooses Edit and resubmit on the request.
 */
export function unsubmitted(changes: readonly Change[], queue: QueueView | null) {
  const held = queue?.requests.filter(request => request.status !== 'superseded') ?? [];
  return changes.filter(change => !held.some(request => holds(request, change)));
}

/** Removes the stored drafts of verified, rejected, and withdrawn requests. Their snapshots stay in the queue. */
export function retireClosed(changes: readonly Change[], view: QueueView) {
  const closed = view.requests.filter(request => ['verified', 'rejected', 'withdrawn'].includes(request.status));
  return changes.filter(change => !closed.some(request => holds(request, change)));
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
        const { sent } = decode(Schema.Struct({ sent: Schema.Int }), await post({ type: 'dispatch' }));
        status = `Sent ${sent} ${sent === 1 ? 'request' : 'requests'} to the agent as one batch.`;
      } else if (action.type === 'verify') {
        await post({ type: 'review', ref: action.ref, review: { status: 'verified', commit: action.commit } });
        status = 'Request verified.';
      } else if (action.type === 'reject') {
        const reason = window.prompt('Why are you rejecting this result?')?.trim();
        if (reason) {
          await post({ type: 'review', ref: action.ref, review: { status: 'rejected', reason } });
          status = 'Request rejected.';
        }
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

/** Copies a request's changes back into the drafts, so that the reviewer can edit and submit them again. */
export const reopenRequest = Command.make('ReopenReviewRequest', { args: { request: RequestRecord } }, ({ request }) =>
  Effect.sync(() => {
    const updatedAt = new Date().toISOString();
    return Message.RequestReopened({ changes: request.submission.changes.map(change => ({ ...change, updatedAt })) });
  }),
);
