// Job protocol of the review queue: claim, report, Verify, Reject, integration, and retry.
//
// This is a model of the accepted design (private plans: product/change-management.md, sections 7, 8, 10),
// not of the current queue code. It is small on purpose: two workers, two jobs, four files.
//
// Git is a list of commits. A job commit carries its job, revision, candidate tree, base (the length of
// `main` when the revision was submitted), the head its checks ran on, and its files. Work that does not
// come from a job is a commit with job "". A candidate tree is an opaque number; its paths are `files`.
//
// Verify has four steps, and any other step can happen between them:
//   verify    the decision, recorded with the candidate tree (SQLite)
//   prepare   apply the change to the current head and run the checks (overlap since the base -> stale)
//   integrate update main only if it still names the prepared head (git, compare-and-swap)
//   record    store the integrated commit (SQLite)
// A crash between integrate and record is a retry from `prepared`.
//
// Leases follow the current store: an expired claim returns to `queued`, so the old owner's report is refused.
//
// The constants switch off one protection each. `jobProtocolChecked` sets all of them. The other modules
// are mutants: each must break its named invariant, which shows that the invariant detects the fault
// (`npm run spec:check`).
module jobProtocol {
  const CHECK_GENERATION: bool
  const CHECK_SCOPE: bool
  const CHECK_OVERLAP: bool
  const CHECK_HEAD: bool
  const IDEMPOTENT_VERIFY: bool

  pure val WORKERS = Set("w1", "w2")
  pure val JOBS = Set("j1", "j2")
  pure val FILES = Set("variant.css", "shared.css", "page.ts", "tool.ts")
  // Paths a job may change. Both jobs may change variant.css, so their candidates can conflict.
  pure val WRITE_SCOPE: str -> Set[str] = Map("j1" -> Set("variant.css"), "j2" -> Set("variant.css", "page.ts"))
  // Consumers: files whose change can alter what the reviewer approved.
  pure val CHECK_SCOPE_OF: str -> Set[str] =
    Map("j1" -> Set("variant.css", "shared.css"), "j2" -> Set("variant.css", "page.ts", "shared.css"))

  type Job = {
    status: str, rev: int, base: int, gen: int, claims: int, owner: str,
    tree: int, files: Set[str], head: int, commit: int,
  }
  type Commit = { job: str, rev: int, tree: int, base: int, head: int, files: Set[str] }
  type Worker = { job: str, gen: int }
  type State = {
    jobs: str -> Job,
    workers: str -> Worker,
    main: List[Commit],
    dirty: Set[str],
    nextTree: int,
    accepted: Set[(str, int, int)],
    closed: Set[(str, int)],
    reports: Set[(str, int, int, int)],
  }

  var s: State

  pure def filesOf(commits: List[Commit]): Set[str] = commits.foldl(Set(), (acc, c) => acc.union(c.files))

  pure val NEW_REVISION = { status: "queued", rev: 1, base: 0, gen: 0, claims: 0, owner: "", tree: -1, files: Set(), head: -1, commit: -1 }

  def commitOf(j: str, rev: int): Set[int] = s.main.indices().filter(i => s.main[i].job == j and s.main[i].rev == rev)

  def inMain(j: str, rev: int): bool = commitOf(j, rev) != Set()

  def jobCommits: Set[int] = s.main.indices().filter(i => s.main[i].job != "")

  def setJob(j: str, job: Job): State = { ...s, jobs: s.jobs.set(j, job) }

  action init = s' = {
    jobs: JOBS.mapBy(j => NEW_REVISION),
    workers: WORKERS.mapBy(w => { job: "", gen: 0 }),
    main: List(),
    dirty: Set(),
    nextTree: 1,
    accepted: Set(),
    closed: Set(),
    reports: Set(),
  }

  // A worker takes a queued job. Each claim increases the generation.
  action claim(w: str, j: str): bool = {
    val job = s.jobs.get(j)
    all {
      s.workers.get(w).job == "",
      job.status == "queued",
      s' = { ...s,
        jobs: s.jobs.set(j, { ...job, status: "claimed", gen: job.gen + 1, claims: job.claims + 1, owner: w }),
        workers: s.workers.set(w, { job: j, gen: job.gen + 1 }),
      },
    }
  }

  // The lease expires. The claim returns to the queue. The old worker does not know.
  action expire(j: str): bool = {
    val job = s.jobs.get(j)
    all { job.status == "claimed", s' = setJob(j, { ...job, status: "queued", owner: "" }) }
  }

  // The worker reports a candidate tree: its write scope, and with `outside` also a file outside it.
  // The store accepts only the current claim. A candidate outside the write scope is blocked.
  action reportBody(w: str, outside: bool): bool = {
    val wk = s.workers.get(w)
    val j = wk.job
    val job = s.jobs.get(j)
    val files = WRITE_SCOPE.get(j).union(if (outside) Set("tool.ts") else Set())
    val accepts = job.status == "claimed" and (not(CHECK_GENERATION) or (job.owner == w and job.gen == wk.gen))
    val inScope = files.subseteq(WRITE_SCOPE.get(j)) or not(CHECK_SCOPE)
    s' = { ...s,
      workers: s.workers.set(w, { job: "", gen: 0 }),
      jobs: if (accepts) s.jobs.set(j, { ...job, status: if (inScope) "candidate" else "blocked", tree: s.nextTree, files: files })
            else s.jobs,
      nextTree: s.nextTree + 1,
      reports: if (accepts) s.reports.union(Set((j, job.rev, wk.gen, job.gen))) else s.reports,
    }
  }

  action report(w: str, outside: bool): bool = all { s.workers.get(w).job != "", reportBody(w, outside) }

  // Other work is bounded so that random runs reach the end of the protocol more often.
  pure val MAX_OTHER_COMMITS = 2
  def otherCommits: int = s.main.select(c => c.job == "").length()

  // Other work on main: a commit that does not come from a job. A file with uncommitted edits is committed
  // with commitLocal instead, because a commit of that file includes the edits.
  action otherCommit(files: Set[str]): bool = all {
    otherCommits < MAX_OTHER_COMMITS,
    s.dirty.intersect(files) == Set(),
    s' = { ...s, main: s.main.append({ job: "", rev: 0, tree: -1, base: 0, head: -1, files: files }) },
  }

  // Uncommitted edits in the main checkout (one file at a time), and their commit.
  action editLocal(files: Set[str]): bool = all { s.dirty == Set(), s' = { ...s, dirty: files } }

  action commitLocal: bool = all {
    s.dirty != Set(),
    otherCommits < MAX_OTHER_COMMITS,
    s' = { ...s, main: s.main.append({ job: "", rev: 0, tree: -1, base: 0, head: -1, files: s.dirty }), dirty: Set() },
  }

  // The decision. It names the candidate tree. The write scope is checked again.
  action verify(j: str): bool = {
    val job = s.jobs.get(j)
    all {
      job.status == "candidate",
      job.files.subseteq(WRITE_SCOPE.get(j)) or not(CHECK_SCOPE),
      s' = { ...setJob(j, { ...job, status: "accepting" }), accepted: s.accepted.union(Set((j, job.rev, job.tree))) },
    }
  }

  action reject(j: str): bool = {
    val job = s.jobs.get(j)
    all {
      job.status == "candidate",
      s' = { ...setJob(j, { ...job, status: "rejected" }), closed: s.closed.union(Set((j, job.rev))) },
    }
  }

  action withdraw(j: str): bool = {
    val job = s.jobs.get(j)
    all {
      Set("queued", "candidate", "blocked", "stale", "failed").contains(job.status),
      s' = { ...setJob(j, { ...job, status: "withdrawn" }), closed: s.closed.union(Set((j, job.rev))) },
    }
  }

  // Edit and resubmit: a new revision on the current main. It replaces (closes) the previous revision.
  action resubmit(j: str): bool = {
    val job = s.jobs.get(j)
    all {
      Set("candidate", "blocked", "stale", "failed", "rejected", "withdrawn").contains(job.status),
      s' = { ...setJob(j, { ...NEW_REVISION, rev: job.rev + 1, base: s.main.length(), gen: job.gen }),
        closed: s.closed.union(Set((j, job.rev))) },
    }
  }

  // A retry finds a commit that is already in main and goes straight to record.
  def recovering(j: str): bool = IDEMPOTENT_VERIFY and inMain(j, s.jobs.get(j).rev)

  // Apply the change to the current head and run the checks. Commits since the base that touch the
  // candidate's files or its check scope make it stale. Failed checks make it failed.
  action prepare(j: str, pass: bool): bool = {
    val job = s.jobs.get(j)
    val moved = filesOf(s.main.slice(job.base, s.main.length()))
    val overlap = CHECK_OVERLAP and moved.intersect(job.files.union(CHECK_SCOPE_OF.get(j))) != Set()
    all {
      job.status == "accepting",
      not(recovering(j)),
      s' = setJob(j, { ...job,
        status: if (overlap) "stale" else if (pass) "prepared" else "failed",
        head: s.main.length() }),
    }
  }

  // The git write: main moves to the new commit only if it still names the prepared head.
  // Uncommitted edits block only when they touch the candidate's files.
  action integrate(j: str): bool = {
    val job = s.jobs.get(j)
    all {
      job.status == "prepared",
      not(recovering(j)),
      s.main.length() == job.head or not(CHECK_HEAD),
      s.dirty.intersect(job.files) == Set(),
      s' = { ...s, main: s.main.append({ job: j, rev: job.rev, tree: job.tree, base: job.base, head: job.head, files: job.files }) },
    }
  }

  // Main moved after prepare: prepare again.
  action reprepare(j: str): bool = {
    val job = s.jobs.get(j)
    all {
      job.status == "prepared",
      not(recovering(j)),
      s.main.length() != job.head,
      s' = setJob(j, { ...job, status: "accepting" }),
    }
  }

  // The SQLite write: store the integrated commit. A retry after a crash also ends here.
  action record(j: str): bool = {
    val job = s.jobs.get(j)
    all {
      job.status == "prepared",
      inMain(j, job.rev),
      s' = setJob(j, { ...job, status: "integrated", commit: commitOf(j, job.rev).fold(-1, (found, i) => i) }),
    }
  }

  action step = {
    nondet w = WORKERS.oneOf()
    nondet j = JOBS.oneOf()
    nondet file = FILES.oneOf()
    nondet choice = Bool.oneOf()
    any {
      claim(w, j),
      expire(j),
      report(w, choice),
      otherCommit(Set(file)),
      editLocal(Set(file)),
      commitLocal,
      verify(j),
      reject(j),
      withdraw(j),
      resubmit(j),
      prepare(j, choice),
      integrate(j),
      reprepare(j),
      record(j),
    }
  }

  // Only a candidate tree with a Verify decision reaches main.
  val onlyAcceptedIntegrates = jobCommits.forall(i => s.accepted.contains((s.main[i].job, s.main[i].rev, s.main[i].tree)))
  // A rejected, withdrawn, or replaced revision never reaches main.
  val closedNeverIntegrates = jobCommits.forall(i => not(s.closed.contains((s.main[i].job, s.main[i].rev))))
  // After the git write, the revision stays on its way to `integrated`. A retry recovers the same commit.
  val gitWriteIsRecovered = jobCommits.forall(i => {
    val job = s.jobs.get(s.main[i].job)
    job.rev == s.main[i].rev and Set("prepared", "integrated").contains(job.status)
  })
  // Each revision is in main at most once, and the recorded commit is that commit.
  val integratedOnce = jobCommits.forall(i => jobCommits.forall(k =>
    i == k or not(s.main[i].job == s.main[k].job and s.main[i].rev == s.main[k].rev)))
  val recordedCommitMatches = JOBS.forall(j => {
    val job = s.jobs.get(j)
    job.status != "integrated" or (s.main[job.commit].job == j and s.main[job.commit].rev == job.rev and s.main[job.commit].tree == job.tree)
  })
  // Only the current claim can report: the reporting worker's generation equals the job's generation.
  val reportsFromCurrentClaim = s.reports.forall(r => r._3 == r._4)
  // No candidate outside its write scope reaches review or main.
  val candidatesWithinWriteScope = JOBS.forall(j => {
    val job = s.jobs.get(j)
    not(Set("candidate", "accepting", "prepared", "integrated").contains(job.status)) or job.files.subseteq(WRITE_SCOPE.get(j))
  })
  val commitsWithinWriteScope = jobCommits.forall(i => s.main[i].files.subseteq(WRITE_SCOPE.get(s.main[i].job)))
  // No commit between a candidate's base and its integration touched its files or its check scope.
  val noSilentOverlap = jobCommits.forall(i => {
    val c = s.main[i]
    filesOf(s.main.slice(c.base, i)).intersect(c.files.union(CHECK_SCOPE_OF.get(c.job))) == Set()
  })
  // The checks ran on the exact parent of the job commit.
  val checkedOnParent = jobCommits.forall(i => s.main[i].head == i)

  val invariants = and {
    onlyAcceptedIntegrates,
    closedNeverIntegrates,
    gitWriteIsRecovered,
    integratedOnce,
    recordedCommitMatches,
    reportsFromCurrentClaim,
    candidatesWithinWriteScope,
    commitsWithinWriteScope,
    noSilentOverlap,
    checkedOnParent,
  }

  // Witnesses: states the simulation must reach, so the invariants are not true only because nothing happens.
  val anyIntegrated = JOBS.exists(j => s.jobs.get(j).status == "integrated")
  val integratedAfterUnrelatedWork = jobCommits.exists(i => s.main.slice(s.main[i].base, i).length() > 0)
  val staleAfterOverlap = JOBS.exists(j => s.jobs.get(j).status == "stale")
  val failedChecks = JOBS.exists(j => s.jobs.get(j).status == "failed")
  // A second worker claimed the same revision after the first claim expired.
  val sameRevisionTakeover = JOBS.exists(j => s.jobs.get(j).claims > 1)
  val refusedOutOfScope = JOBS.exists(j => s.jobs.get(j).status == "blocked")
}

module jobProtocolChecked {
  import jobProtocol(CHECK_GENERATION = true, CHECK_SCOPE = true, CHECK_OVERLAP = true, CHECK_HEAD = true, IDEMPOTENT_VERIFY = true).*
}

module withoutGenerationCheck {
  import jobProtocol(CHECK_GENERATION = false, CHECK_SCOPE = true, CHECK_OVERLAP = true, CHECK_HEAD = true, IDEMPOTENT_VERIFY = true).*
}

module withoutScopeCheck {
  import jobProtocol(CHECK_GENERATION = true, CHECK_SCOPE = false, CHECK_OVERLAP = true, CHECK_HEAD = true, IDEMPOTENT_VERIFY = true).*
}

module withoutOverlapCheck {
  import jobProtocol(CHECK_GENERATION = true, CHECK_SCOPE = true, CHECK_OVERLAP = false, CHECK_HEAD = true, IDEMPOTENT_VERIFY = true).*
}

module withoutHeadCheck {
  import jobProtocol(CHECK_GENERATION = true, CHECK_SCOPE = true, CHECK_OVERLAP = true, CHECK_HEAD = false, IDEMPOTENT_VERIFY = true).*
}

module withoutIdempotentVerify {
  import jobProtocol(CHECK_GENERATION = true, CHECK_SCOPE = true, CHECK_OVERLAP = true, CHECK_HEAD = true, IDEMPOTENT_VERIFY = false).*
}
