import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { QueueError, decode, Submission, Report, validateSubmission, type RequestRecord, type Reference } from './protocol.ts';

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
`;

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

  function write(ref: typeof Reference.Type, status: Row['status'], now: number, details: Partial<Row> = {}) {
    event.run(ref.id, ref.revision, status, now, details.token ?? null, details.expires_at ?? null,
      details.report ?? null, details.reason ?? null);
  }

  function transaction<A>(operation: (now: number) => A): A {
    db.exec('BEGIN IMMEDIATE');
    try {
      const now = clock();
      for (const row of expired.all(now) as Row[]) write(row, 'queued', now);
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

  return {
    close: () => db.close(),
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
