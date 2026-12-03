// Schema of the tool-neutral job protocol trace format (specs/README.md, format `job-protocol-trace/1`).
import { Schema } from 'effect';

export const actions = [
  'init', 'claim', 'expire', 'report', 'otherCommit', 'editLocal', 'commitLocal',
  'verify', 'reject', 'withdraw', 'resubmit', 'prepare', 'integrate', 'reprepare', 'record',
] as const;

const Job = Schema.Literals(['j1', 'j2']);
const Index = Schema.Int.check(Schema.isGreaterThanOrEqualTo(-1));

export const TraceStep = Schema.Struct({
  action: Schema.Literals(actions),
  picks: Schema.Struct({
    w: Schema.optionalKey(Schema.NullOr(Schema.Literals(['w1', 'w2']))),
    j: Schema.optionalKey(Schema.NullOr(Job)),
    file: Schema.optionalKey(Schema.NullOr(Schema.Literals(['variant.css', 'shared.css', 'page.ts', 'tool.ts']))),
    choice: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
  }),
  expected: Schema.Struct({
    jobs: Schema.Record(Job, Schema.Struct({
      status: Schema.Literals([
        'queued', 'claimed', 'candidate', 'blocked', 'accepting', 'prepared', 'integrated', 'stale', 'failed', 'rejected', 'withdrawn',
      ]),
      rev: Schema.Int.check(Schema.isGreaterThan(0)),
      gen: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
      base: Index,
      commit: Index,
    })),
    main: Schema.Array(Schema.String.check(Schema.isPattern(/^(?:j[12] r\d+)?$/))),
    dirty: Schema.Array(Schema.String),
  }),
});
export type TraceStep = typeof TraceStep.Type;

export const TraceFile = Schema.Struct({
  format: Schema.Literal('job-protocol-trace/1'),
  source: Schema.String,
  traces: Schema.Array(Schema.Array(TraceStep).check(Schema.isMinLength(1))).check(Schema.isMinLength(1)),
});
