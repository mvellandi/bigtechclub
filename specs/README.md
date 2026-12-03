# Specifications

This folder holds the rules of the review queue's **job protocol** and the traces that test the code against them.

Logic tools are **test oracles**. The codebase never imports one. The only interface between a logic tool and the code is the trace format below. Any tool that writes traces in this format can replace or join the current one: a model checker, a proof assistant, a code generator, or a plain reference model.

| Path | Contents | Tied to a tool |
|---|---|---|
| `README.md` | The protocol and the trace format | No |
| `traces/job-protocol.json` | Traces that `tests/unit/job-protocol-replay.test.ts` replays against the real queue store, batch engine, and git | No |
| `quint/` | The current oracle: a Quint model (`job-protocol.qnt`), its check (`npm run spec:check`), and the trace generator (`npm run spec:traces`) | Quint |

## The job protocol

A **job** (in code: a batch) has a write scope and a check scope. A **worker** claims it, makes a **candidate** (a commit on the job's base) in its own worktree, and reports it. A person **verifies** or **rejects** the candidate. Verify **prepares** the change on the current `main`, **integrates** it by fast-forward only, and **records** the commit.

| Status | Meaning |
|---|---|
| `queued` | Waiting for a worker |
| `claimed` | A worker holds the current claim. Each claim is a new attempt. A released or expired claim returns to `queued`. |
| `candidate` | The current claim reported a candidate inside the write scope |
| `blocked` | The candidate changes files outside the write scope, or the worker could not make one |
| `accepting` | Verify decided for this exact candidate |
| `prepared` | The change applies to the current head, and the checks passed on the merged result |
| `integrated` | The commit is on `main` and recorded |
| `stale` | Since the base, `main` changed the candidate's files or its check scope, or the change conflicts |
| `failed` | The checks failed on the merged result |
| `rejected`, `withdrawn` | Closed without a commit |

Invariants:

1. Only a candidate with a Verify decision reaches `main`.
2. A rejected, withdrawn, or replaced revision never reaches `main`.
3. After the git write, the revision stays on its way to `integrated`. A repeated Verify returns the same commit.
4. Each revision is on `main` at most once, and the recorded commit is that commit.
5. Only the current claim can report.
6. No candidate outside its write scope reaches review or `main`.
7. No commit between a candidate's base and its integration touched its files or its check scope.
8. The checks ran on the exact parent of the job commit.

Unrelated commits and uncommitted edits do not block integration. An uncommitted edit to one of the candidate's files holds the job at `prepared` until the edit is gone.

## Trace format `job-protocol-trace/1`

```json
{
  "format": "job-protocol-trace/1",
  "source": "specs/quint/job-protocol.qnt",
  "traces": [[ { "action": "init", "picks": {}, "expected": { "jobs": {}, "main": [], "dirty": [] } } ]]
}
```

- `traces`: a list of traces. A trace is a list of steps from the initial state. The first step's action is `init`.
- `action`: one of `init`, `claim`, `expire`, `report`, `otherCommit`, `editLocal`, `commitLocal`, `verify`, `reject`, `withdraw`, `resubmit`, `prepare`, `integrate`, `reprepare`, `record`.
- `picks`: the choices of the step:
  - `w`: the worker, `w1` or `w2`.
  - `j`: the job, `j1` or `j2`.
  - `file`: one of `variant.css`, `shared.css`, `page.ts`, `tool.ts`.
  - `choice`: a boolean. For `report`, it means "also change `tool.ts`", which is outside both write scopes. For `prepare`, it means "the checks pass".
  - A step ignores the picks that its action does not use.
- `expected`: the state after the step:
  - `jobs`: per job, its `status`, revision `rev`, claim count `gen` (it continues across revisions), `base`, and `commit`. `base` and `commit` are positions on `main`: base `k` is the commit after `k` commits since the start. `commit` is the job commit's index in `main`, or −1 if there is none.
  - `main`: the commits since the start. Each is `"<job> r<rev>"` for a job commit or `""` for other work.
  - `dirty`: files with uncommitted edits.
- Jobs and scopes: two jobs start `queued` at revision 1 on the initial commit.

  | Job | Write scope | Check scope |
  |---|---|---|
  | `j1` | `variant.css` | `variant.css`, `shared.css` |
  | `j2` | `variant.css`, `page.ts` | `variant.css`, `page.ts`, `shared.css` |

  A worker's `report` changes every file of its job's write scope.

The schema is `tests/support/job-protocol-trace.ts`. The replay test decodes the file with it before it runs.
