import { Schema } from 'effect';
import { Change, Theme, mediaOptions } from '../change-set.ts';
import { editableProperties } from '../properties.ts';

export const queuePath = '/__review_queue';
/** The board's server forwards this path to the active candidate's preview server (candidate-preview.ts). */
export const candidatePrefix = '/__candidate/';
export const candidatePath = (batch: string) => `${candidatePrefix}${encodeURIComponent(batch)}/`;
export const Commit = Schema.String.check(Schema.isPattern(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/));
const NonEmpty = Schema.String.check(Schema.isPattern(/\S/));
const Revision = Schema.Int.check(Schema.isGreaterThan(0));
export const Reference = Schema.Struct({ id: NonEmpty, revision: Revision });
export const Phase = Schema.Literals([
  'proposed', 'queued', 'claimed', 'applied', 'stale', 'blocked', 'verified', 'rejected', 'withdrawn', 'superseded',
]);
export const Draft = Schema.Struct({
  ...Change.fields,
  theme: Theme,
  sourceCommit: Schema.optionalKey(Commit),
  element: Schema.Struct({ ...Change.fields.element.fields, state: Schema.Null }),
});
export type Draft = typeof Draft.Type;
export const Submission = Schema.Struct({
  version: Schema.Literal(4),
  kind: Schema.Literal('review-change-set'),
  key: NonEmpty,
  authorization: Schema.Literals(['reviewer', 'direct', 'proposal']),
  baseCommit: Commit,
  replaces: Schema.optionalKey(Reference),
  app: NonEmpty,
  variant: NonEmpty,
  changes: Schema.Array(Draft).check(Schema.isMinLength(1)),
});
export type Submission = typeof Submission.Type;
export const Evidence = Schema.Struct({
  commit: Commit,
  test: NonEmpty,
  previews: Schema.Array(Schema.Struct({ variant: NonEmpty, url: NonEmpty, observation: NonEmpty })).check(Schema.isMinLength(1)),
  pr: Schema.optionalKey(NonEmpty),
});
const Applied = Schema.Struct({ status: Schema.Literal('applied'), evidence: Evidence });
const Unapplied = Schema.Struct({ status: Schema.Literals(['stale', 'blocked']), reason: NonEmpty });
export const Report = Schema.Union([Applied, Unapplied]);
export type Report = typeof Report.Type;
export const RequestRecord = Schema.Struct({
  ...Reference.fields,
  submission: Submission,
  status: Phase,
  report: Schema.NullOr(Report),
  reviewReason: Schema.NullOr(NonEmpty),
  expiresAt: Schema.NullOr(Schema.Finite),
});
export type RequestRecord = typeof RequestRecord.Type;
/** How a Save changes a text (text-source.ts). `request` means no exact edit fits: an agent must do it. */
export const TextHandling = Schema.Literals(['own', 'shared', 'override', 'request']);
/** One way to save a text: the files it writes and every variant whose text it changes. */
export const TextOption = Schema.Struct({
  handling: TextHandling, files: Schema.Array(Schema.String), variants: Schema.Array(NonEmpty), reason: Schema.NullOr(Schema.String),
});
export type TextOption = typeof TextOption.Type;
/** A text edit from the board's Changes section: one text in the selected variants, saved one way. */
export const TextEdit = Schema.Struct({
  app: NonEmpty, variants: Schema.NonEmptyArray(NonEmpty), before: NonEmpty, after: NonEmpty,
  handling: Schema.Literals(['own', 'shared', 'override']),
});
export type TextEdit = typeof TextEdit.Type;
/** Batch statuses. specs/README.md defines them for the job protocol and its traces. */
export const BatchStatus = Schema.Literals([
  'queued', 'claimed', 'candidate', 'blocked', 'accepting', 'prepared', 'integrated', 'stale', 'failed', 'rejected', 'withdrawn',
]);
export type BatchStatus = typeof BatchStatus.Type;
/** One event of a batch: the batch's state after a transition. The events of a batch are its ledger. */
export const BatchEvent = Schema.Struct({
  seq: Schema.Int, id: NonEmpty, revision: Revision, status: BatchStatus, at: Schema.Finite, attempt: Schema.Int,
  owner: Schema.NullOr(Schema.String), expiresAt: Schema.NullOr(Schema.Finite),
  candidate: Schema.NullOr(Commit), files: Schema.Array(Schema.String),
  head: Schema.NullOr(Commit), commit: Schema.NullOr(Commit), reason: Schema.NullOr(Schema.String),
});
export type BatchEvent = typeof BatchEvent.Type;
/** A job whose candidate the reviewer verifies or rejects as one change. Today: one Save text edit. */
export const BatchRecord = Schema.Struct({
  ...BatchEvent.fields,
  kind: Schema.Literal('text'), scope: NonEmpty, base: Commit, input: TextEdit,
});
export type BatchRecord = typeof BatchRecord.Type;
export const QueueView = Schema.Struct({
  commit: Commit,
  /** Tested commits of applied requests that the checkout includes. */
  included: Schema.Array(Commit),
  /** Queued revisions (`id:revision`) already sent to the agent with Send to agent. */
  sent: Schema.Array(NonEmpty),
  requests: Schema.Array(RequestRecord),
  batches: Schema.Array(BatchRecord),
});
export type QueueView = typeof QueueView.Type;
/** The candidate preview that runs: the board loads its pages at `path`. */
export const CandidateView = Schema.Struct({ id: NonEmpty, revision: Revision, candidate: Commit, path: NonEmpty });
export type CandidateView = typeof CandidateView.Type;

export class QueueError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function decode<S extends Schema.Decoder<unknown>>(schema: S, input: unknown): S['Type'] {
  try {
    return Schema.decodeUnknownSync(schema)(input);
  } catch (error) {
    throw new QueueError(error instanceof Error ? error.message : 'Invalid request.');
  }
}

export function validateSubmission(submission: Submission) {
  const { app, variant, changes } = submission;
  if (new Set(changes.map(change => change.id)).size !== changes.length) throw new QueueError('Draft IDs must be unique.');
  for (const change of changes) {
    const { id, style, text, note, element, scope, viewport, path } = change;
    if (!id || !Number.isFinite(Date.parse(change.updatedAt)) || change.app !== app || change.variant !== variant ||
        !path.startsWith('/') || path.startsWith('//') || viewport.width <= 0 || viewport.height <= 0 ||
        !mediaOptions.some(option => option.value === scope.media) || !element.anchor || !element.selector ||
        !element.source?.instancePath || !element.source.component || (!style && !text && !note?.trim()) ||
        (text && (!text.after.trim() || text.after === text.before)) ||
        (style && (!editableProperties.includes(style.property) || !style.after.trim() || style.after === style.before))) {
      throw new QueueError('A change has an invalid target, scope, property or value.');
    }
  }
}

export const Operation = Schema.Union([
  Schema.Struct({ type: Schema.Literal('history') }),
  Schema.Struct({ type: Schema.Literal('list') }),
  Schema.Struct({ type: Schema.Literal('submit'), submission: Submission }),
  Schema.Struct({ type: Schema.Literal('claim'), ref: Reference }),
  Schema.Struct({ type: Schema.Literal('withdraw'), ref: Reference }),
  /** Sends the waiting queued requests to the agent as one batch. */
  Schema.Struct({ type: Schema.Literal('dispatch') }),
  /** Where a text is and the ways a Save can change it in the selected variants. Reads the checkout only. */
  Schema.Struct({ type: Schema.Literal('planText'), app: NonEmpty, variants: Schema.NonEmptyArray(NonEmpty), before: NonEmpty }),
  /** Makes a text batch: the queue applies the edit in its own worktree (see text-source.ts). Verify commits it. */
  Schema.Struct({ type: Schema.Literal('saveText'), ...TextEdit.fields }),
  /** Verify: commits the named candidate onto the current main. Repeating it after a crash returns the same commit. */
  Schema.Struct({ type: Schema.Literal('verifyBatch'), ref: Reference, candidate: Commit }),
  Schema.Struct({ type: Schema.Literal('rejectBatch'), ref: Reference }),
  Schema.Struct({ type: Schema.Literal('withdrawBatch'), ref: Reference }),
  /** Applies the same edit again as a new revision on the current main. */
  Schema.Struct({ type: Schema.Literal('resubmitBatch'), ref: Reference }),
  /** Starts the preview of the batch's candidate. Only one candidate preview runs at a time. */
  Schema.Struct({ type: Schema.Literal('openCandidate'), ref: Reference }),
  Schema.Struct({ type: Schema.Literal('closeCandidate') }),
  /** Every event of one batch: its ledger. */
  Schema.Struct({ type: Schema.Literal('ledger'), id: NonEmpty }),
  Schema.Struct({ type: Schema.Literal('report'), ref: Reference, token: NonEmpty, report: Report }),
  Schema.Struct({
    type: Schema.Literal('review'),
    ref: Reference,
    review: Schema.Union([
      Schema.Struct({ status: Schema.Literal('verified'), commit: Commit }),
      Schema.Struct({ status: Schema.Literal('rejected'), reason: NonEmpty }),
    ]),
  }),
]);
export type Operation = typeof Operation.Type;

export const reviewCommitMeta = 'workspace-review-commit';
/** The Vite custom event and document event sent after the queue changes. */
export const queueChangedEvent = 'review-queue:changed';
