import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  QueueError, decode, Submission, Report, validateSubmission,
  type BatchEvent, type BatchRecord, type BatchStatus, type RequestRecord, type Reference, type TextEdit,
} from './protocol.ts';

const schema = `
PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS revisions (
  id TEXT NOT NULL, revision INTEGER NOT NULL, submission_key TEXT NOT NULL UNIQUE, submission TEXT NOT NULL,
  PRIMARY KEY (id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS transitions (
  seq INTEGER PRIMARY KEY, id TEXT NOT NULL, revision INTEGER NOT NULL, status TEXT NOT NULL, at INTEGER NOT NULL,
  token TEXT, expires_at INTEGER, report TEXT, reason TEXT,
  FOREIGN KEY (id, revision) REFERENCES revisions (id, revision)
) STRICT;
CREATE INDEX IF NOT EXISTS transitions_revision ON transitions (id, revision, seq);
CREATE TABLE IF NOT EXISTS dispatched (
  id TEXT NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY (id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS batch_revisions (
  id TEXT NOT NULL, revision INTEGER NOT NULL, kind TEXT NOT NULL, scope TEXT NOT NULL, base TEXT NOT NULL, input TEXT NOT NULL,
  PRIMARY KEY (id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS batch_events (
  seq INTEGER PRIMARY KEY, id TEXT NOT NULL, revision INTEGER NOT NULL, status TEXT NOT NULL, at INTEGER NOT NULL,
  attempt INTEGER NOT NULL, owner TEXT, token TEXT, expires_at INTEGER, candidate TEXT, files TEXT NOT NULL,
  head TEXT, commit_sha TEXT, reason TEXT,
  FOREIGN KEY (id, revision) REFERENCES batch_revisions (id, revision)
) STRICT;
CREATE INDEX IF NOT EXISTS batch_events_revision ON batch_events (id, revision, seq);
`;

const batchWithStatus = `
SELECT r.kind, r.scope, r.base, r.input, e.*
FROM batch_revisions r JOIN batch_events e ON e.seq = (
  SELECT MAX(seq) FROM batch_events WHERE id = r.id AND revision = r.revision
)
WHERE r.revision = (SELECT MAX(revision) FROM batch_revisions WHERE id = r.id)`;

type EventRow = {
  seq: number; id: string; revision: number; status: BatchStatus; at: number; attempt: number; owner: string | null;
  token: string | null; expires_at: number | null; candidate: string | null; files: string; head: string | null;
  commit_sha: string | null; reason: string | null;
};
type BatchRow = EventRow & { kind: 'text'; scope: string; base: string; input: string };

function batchEvent(row: EventRow): BatchEvent {
  return {
    seq: row.seq, id: row.id, revision: row.revision, status: row.status, at: row.at, attempt: row.attempt, owner: row.owner,
    expiresAt: row.expires_at, candidate: row.candidate, files: JSON.parse(row.files), head: row.head, commit: row.commit_sha,
    reason: row.reason,
  };
}

function batchRecord(row: BatchRow): BatchRecord {
  return { ...batchEvent(row), kind: row.kind, scope: row.scope, base: row.base, input: JSON.parse(row.input) };
}

const revisionWithStatus = `
SELECT r.id, r.revision, r.submission, t.status, t.token, t.expires_at, t.report, t.reason
FROM revisions r JOIN transitions t ON t.seq = (
  SELECT MAX(seq) FROM transitions WHERE id = r.id AND revision = r.revision
)`;

type Row = {
  id: string; revision: number; submission: string; status: RequestRecord['status'];
  token: string | null; expires_at: number | null; report: string | null; reason: string | null;
};

function record(row: Row): RequestRecord {
  return {
    id: row.id, revision: row.revision, submission: JSON.parse(row.submission), status: row.status,
    report: row.report ? JSON.parse(row.report) : null, reviewReason: row.reason, expiresAt: row.expires_at,
  };
}

export function openQueue(path: string, clock = Date.now, leaseMs = 30 * 60_000) {
  const db = new DatabaseSync(path);
  try {
    db.exec(schema);
  } catch (error) {
    db.close();
    throw error;
  }
  const all = db.prepare(`${revisionWithStatus} ORDER BY r.rowid DESC`);
  const current = db.prepare(`${revisionWithStatus} WHERE r.id = ? ORDER BY r.revision DESC LIMIT 1`);
  const byKey = db.prepare(`${revisionWithStatus} WHERE r.submission_key = ?`);
  const expired = db.prepare(`${revisionWithStatus} WHERE t.status = 'claimed' AND t.expires_at <= ?`);
  const insert = db.prepare('INSERT INTO revisions (id, revision, submission_key, submission) VALUES (?, ?, ?, ?)');
  const event = db.prepare(`INSERT INTO transitions (id, revision, status, at, token, expires_at, report, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const dispatchedAll = db.prepare('SELECT id, revision FROM dispatched');
  const dispatchedInsert = db.prepare('INSERT OR IGNORE INTO dispatched (id, revision) VALUES (?, ?)');
  const batchesAll = db.prepare(`${batchWithStatus} ORDER BY e.seq DESC`);
  const batchById = db.prepare(`${batchWithStatus} AND r.id = ?`);
  const batchesExpired = db.prepare(`${batchWithStatus} AND e.status = 'claimed' AND e.expires_at <= ?`);
  const batchLedger = db.prepare('SELECT * FROM batch_events WHERE id = ? ORDER BY seq');
  const batchRevision = db.prepare('INSERT INTO batch_revisions (id, revision, kind, scope, base, input) VALUES (?, ?, ?, ?, ?, ?)');
  const batchEventInsert = db.prepare(`INSERT INTO batch_events
    (id, revision, status, at, attempt, owner, token, expires_at, candidate, files, head, commit_sha, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  /** Appends the batch's next state. Fields not named keep their value, except the claim and the reason. */
  function moveBatch(row: BatchRow, status: BatchStatus, now: number, patch: Partial<EventRow> = {}) {
    const next = { ...row, owner: null, token: null, expires_at: null, reason: null, ...patch };
    batchEventInsert.run(row.id, next.revision, status, now, next.attempt, next.owner, next.token, next.expires_at,
      next.candidate, next.files, next.head, next.commit_sha, next.reason);
  }

  function requireBatch(ref: typeof Reference.Type, statuses: readonly BatchStatus[]) {
    const row = batchById.get(ref.id) as BatchRow | undefined;
    if (!row) throw new QueueError('Batch not found.', 404);
    if (row.revision !== ref.revision) throw new QueueError('Batch revision is obsolete.', 409);
    if (!statuses.includes(row.status)) throw new QueueError(`The batch is ${row.status}.`, 409);
    return row;
  }

  const currentBatch = (id: string) => batchRecord(batchById.get(id) as BatchRow);

  function write(ref: typeof Reference.Type, status: Row['status'], now: number, details: Partial<Row> = {}) {
    event.run(ref.id, ref.revision, status, now, details.token ?? null, details.expires_at ?? null,
      details.report ?? null, details.reason ?? null);
  }

  function transaction<A>(operation: (now: number) => A): A {
    db.exec('BEGIN IMMEDIATE');
    try {
      const now = clock();
      for (const row of expired.all(now) as Row[]) write(row, 'queued', now);
      for (const row of batchesExpired.all(now) as BatchRow[]) moveBatch(row, 'queued', now);
      const result = operation(now);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function latest(id: string) {
    return current.get(id) as Row | undefined;
  }

  function requireCurrent(ref: typeof Reference.Type) {
    const row = latest(ref.id);
    if (!row) throw new QueueError('Request not found.', 404);
    if (row.revision !== ref.revision) throw new QueueError('Request revision is obsolete.', 409);
    return row;
  }

  const batches = {
    list: () => transaction(() => (batchesAll.all() as BatchRow[]).map(batchRecord)),
    get: (id: string) => transaction(() => {
      const row = batchById.get(id) as BatchRow | undefined;
      return row ? batchRecord(row) : null;
    }),
    ledger: (id: string) => transaction(() => (batchLedger.all(id) as EventRow[]).map(batchEvent)),
    create(input: { kind: 'text'; scope: string; base: string; input: TextEdit }) {
      return transaction(now => {
        const id = randomUUID();
        batchRevision.run(id, 1, input.kind, input.scope, input.base, JSON.stringify(input.input));
        batchEventInsert.run(id, 1, 'queued', now, 0, null, null, null, null, '[]', null, null, null);
        return currentBatch(id);
      });
    },
    /** A worker takes a queued batch. Each claim is a new attempt; the token proves the claim. */
    claim(ref: typeof Reference.Type, worker: string) {
      return transaction(now => {
        const row = requireBatch(ref, ['queued']);
        const token = randomUUID();
        moveBatch(row, 'claimed', now, { attempt: row.attempt + 1, owner: worker, token, expires_at: now + leaseMs });
        return { batch: currentBatch(ref.id), token };
      });
    },
    /** Ends a claim now, for a worker that stopped. The batch returns to the queue, as after lease expiry. */
    release: (ref: typeof Reference.Type) => transaction(now => {
      moveBatch(requireBatch(ref, ['claimed']), 'queued', now);
      return currentBatch(ref.id);
    }),
    /** The current claim reports its candidate. A candidate outside the write scope is blocked. */
    report(ref: typeof Reference.Type, token: string, candidate: { commit: string; files: readonly string[] }, write: (path: string) => boolean) {
      return transaction(now => {
        const row = requireBatch(ref, ['claimed']);
        if (row.token !== token) throw new QueueError('Claim is inactive.', 409);
        const outside = candidate.files.filter(path => !write(path));
        const inScope = candidate.files.length > 0 && outside.length === 0;
        moveBatch(row, inScope ? 'candidate' : 'blocked', now, {
          candidate: candidate.commit, files: JSON.stringify(candidate.files),
          reason: inScope ? null : candidate.files.length ? `The candidate changes files outside ${row.scope}: ${outside.join(', ')}.` : 'The candidate changes no file.',
        });
        return currentBatch(ref.id);
      });
    },
    /** The current claim could not make a candidate. */
    block(ref: typeof Reference.Type, token: string, reason: string) {
      return transaction(now => {
        const row = requireBatch(ref, ['claimed']);
        if (row.token !== token) throw new QueueError('Claim is inactive.', 409);
        moveBatch(row, 'blocked', now, { reason });
        return currentBatch(ref.id);
      });
    },
    /** The Verify decision. It names the candidate the reviewer saw. The write scope is checked again. */
    verify(ref: typeof Reference.Type, candidate: string, write: (path: string) => boolean) {
      return transaction(now => {
        const row = requireBatch(ref, ['candidate']);
        if (row.candidate !== candidate) throw new QueueError('The candidate changed. Review it again.', 409);
        if (!(JSON.parse(row.files) as string[]).every(write)) throw new QueueError('The candidate changes files outside its scope.', 409);
        moveBatch(row, 'accepting', now);
        return currentBatch(ref.id);
      });
    },
    reject: (ref: typeof Reference.Type) => transaction(now => {
      moveBatch(requireBatch(ref, ['candidate']), 'rejected', now);
      return currentBatch(ref.id);
    }),
    withdraw: (ref: typeof Reference.Type) => transaction(now => {
      moveBatch(requireBatch(ref, ['queued', 'candidate', 'blocked', 'stale', 'failed']), 'withdrawn', now);
      return currentBatch(ref.id);
    }),
    /** A new revision of the same input on a new base. It replaces the previous revision. */
    resubmit(ref: typeof Reference.Type, base: string) {
      return transaction(now => {
        const row = requireBatch(ref, ['candidate', 'blocked', 'stale', 'failed', 'rejected', 'withdrawn']);
        batchRevision.run(row.id, row.revision + 1, row.kind, row.scope, base, row.input);
        batchEventInsert.run(row.id, row.revision + 1, 'queued', now, row.attempt, null, null, null, null, '[]', null, null, null);
        return currentBatch(ref.id);
      });
    },
    /** The result of applying the change to the current head and running the checks. */
    prepared(ref: typeof Reference.Type, result: { status: 'prepared' | 'stale' | 'failed'; head: string; commit?: string; reason?: string }) {
      return transaction(now => {
        moveBatch(requireBatch(ref, ['accepting']), result.status, now, {
          head: result.head, commit_sha: result.commit ?? null, reason: result.reason ?? null,
        });
        return currentBatch(ref.id);
      });
    },
    /** Main moved after prepare: prepare again. */
    reprepare: (ref: typeof Reference.Type) => transaction(now => {
      moveBatch(requireBatch(ref, ['prepared']), 'accepting', now, { head: null, commit_sha: null });
      return currentBatch(ref.id);
    }),
    /** The git write could not run, for example because uncommitted edits touch the same files. */
    note: (ref: typeof Reference.Type, reason: string) => transaction(now => {
      const row = requireBatch(ref, ['prepared']);
      moveBatch(row, 'prepared', now, { reason });
      return currentBatch(ref.id);
    }),
    /** Records the integrated commit. */
    record: (ref: typeof Reference.Type) => transaction(now => {
      moveBatch(requireBatch(ref, ['prepared']), 'integrated', now);
      return currentBatch(ref.id);
    }),
  };

  return {
    close: () => db.close(),
    batches,
    /** Queued revisions already sent to the agent. */
    dispatched: () => transaction(() => (dispatchedAll.all() as { id: string; revision: number }[]).map(row => `${row.id}:${row.revision}`)),
    markDispatched: (refs: readonly (typeof Reference.Type)[]) => transaction(() => {
      for (const ref of refs) dispatchedInsert.run(ref.id, ref.revision);
    }),
    list: () => transaction(() => (all.all() as Row[]).map(record)),
    submit(input: unknown, accept: (submission: Submission) => void = () => {}) {
      const submission = decode(Submission, input);
      validateSubmission(submission);
      const json = JSON.stringify(submission);
      return transaction(now => {
        const existing = byKey.get(submission.key) as Row | undefined;
        if (existing) {
          if (existing.submission !== json) throw new QueueError('Submission key already belongs to a different snapshot.', 409);
          return record(existing);
        }
        accept(submission);
        let ref: typeof Reference.Type = { id: randomUUID(), revision: 1 };
        if (submission.replaces) {
          const previous = requireCurrent(submission.replaces);
          const original = record(previous).submission;
          if (original.app !== submission.app || original.variant !== submission.variant || previous.status === 'verified') {
            throw new QueueError('This revision cannot replace the current request.', 409);
          }
          if (submission.authorization === 'proposal' && original.authorization !== 'proposal') {
            throw new QueueError('An agent proposal cannot replace an authorized request.', 409);
          }
          write(previous, 'superseded', now, { report: previous.report, reason: previous.reason });
          ref = { id: previous.id, revision: previous.revision + 1 };
        }
        insert.run(ref.id, ref.revision, submission.key, json);
        write(ref, submission.authorization === 'proposal' ? 'proposed' : 'queued', now);
        return record(latest(ref.id)!);
      });
    },
    claim(ref: typeof Reference.Type) {
      return transaction(now => {
        const row = requireCurrent(ref);
        if (row.status !== 'queued') throw new QueueError('Request is unavailable for claim.', 409);
        const token = randomUUID();
        write(row, 'claimed', now, { token, expires_at: now + leaseMs });
        return { request: record(latest(ref.id)!), token };
      });
    },
    report(ref: typeof Reference.Type, token: string, input: unknown, accept: (report: Report, submission: Submission) => void = () => {}) {
      const report = decode(Report, input);
      return transaction(now => {
        const row = requireCurrent(ref);
        if (row.status !== 'claimed' || row.token !== token) throw new QueueError('Claim is inactive.', 409);
        accept(report, record(row).submission);
        write(row, report.status, now, { report: JSON.stringify(report) });
        return record(latest(ref.id)!);
      });
    },
    withdraw(ref: typeof Reference.Type) {
      return transaction(now => {
        const row = requireCurrent(ref);
        if (!['proposed', 'queued', 'stale', 'blocked'].includes(row.status)) {
          throw new QueueError('Only a request that no agent is working on can be withdrawn.', 409);
        }
        write(row, 'withdrawn', now, { report: row.report, reason: row.reason });
        return record(latest(ref.id)!);
      });
    },
    review(
      ref: typeof Reference.Type,
      review: { status: 'verified'; commit: string } | { status: 'rejected'; reason: string },
      includes: (tested: string) => boolean = tested => review.status === 'verified' && tested === review.commit,
    ) {
      return transaction(now => {
        const row = requireCurrent(ref);
        const { report } = record(row);
        if (row.status !== 'applied' || report?.status !== 'applied') throw new QueueError('Request is not awaiting review.', 409);
        if (review.status === 'verified' && !includes(report.evidence.commit)) {
          throw new QueueError('The checkout does not include the tested commit.', 409);
        }
        write(row, review.status, now, { report: row.report, reason: review.status === 'rejected' ? review.reason : null });
        return record(latest(ref.id)!);
      });
    },
  };
}
