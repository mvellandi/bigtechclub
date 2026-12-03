// Job protocol of the review queue: claim, report, Verify, Reject, integration, and retry.
//
// This is a model of the accepted design (private plans: product/change-management.md, sections 7, 8, 10),
// not of the current queue code. It is small on purpose: two workers, two jobs, four files.
//
// Git is a list of commits. A job commit carries its job, revision, base (the length of `main` when the
// revision was submitted), and files. Work that does not come from a job is a commit with job "".
// Integration (git) and Record (SQLite) are separate steps, so any other step, including a second
// Integrate, can happen between them. That models a crash between the git write and the SQLite write.
//
// The constants switch off one protection each. `jobProtocolChecked` sets all of them. The other
// modules are mutants: each must produce an invariant violation, which shows that the invariants
// detect the fault (`npm run spec:check`).
module jobProtocol {
  const CHECK_GENERATION: bool
  const CHECK_SCOPE: bool
  const CHECK_OVERLAP: bool
  const IDEMPOTENT_VERIFY: bool

  pure val WORKERS = Set("w1", "w2")
  pure val JOBS = Set("j1", "j2")
  pure val FILES = Set("variant.css", "shared.css", "page.ts", "tool.ts")
  // Paths a job may change.
  pure val WRITE_SCOPE: str -> Set[str] = Map("j1" -> Set("variant.css"), "j2" -> Set("page.ts"))
  // Consumers: files whose change can alter what the reviewer approved.
  pure val CHECK_SCOPE_OF: str -> Set[str] = Map("j1" -> Set("variant.css", "shared.css"), "j2" -> Set("page.ts", "shared.css"))

  type Job = { status: str, rev: int, base: int, gen: int, owner: str, leaseLive: bool, files: Set[str] }
  type Commit = { job: str, rev: int, base: int, files: Set[str] }
  type Worker = { job: str, gen: int }
  type State = {
    jobs: str -> Job,
    workers: str -> Worker,
    main: List[Commit],
    dirty: Set[str],
    accepted: Set[(str, int)],
    closed: Set[(str, int)],
    reports: Set[(str, int, int)],
  }

  var s: State

  pure def filesOf(commits: List[Commit]): Set[str] = commits.foldl(Set(), (acc, c) => acc.union(c.files))

  def inMain(j: str, rev: int): bool = s.main.indices().exists(i => s.main[i].job == j and s.main[i].rev == rev)

  def jobCommits: Set[int] = s.main.indices().filter(i => s.main[i].job != "")

  action init = s' = {
    jobs: JOBS.mapBy(j => { status: "queued", rev: 1, base: 0, gen: 0, owner: "", leaseLive: false, files: Set() }),
    workers: WORKERS.mapBy(w => { job: "", gen: 0 }),
    main: List(),
    dirty: Set(),
    accepted: Set(),
    closed: Set(),
    reports: Set(),
  }

  // A worker takes a queued job, or takes over a claim whose lease expired. Each claim increases the generation.
  action claim(w: str, j: str): bool = {
    val job = s.jobs.get(j)
    all {
      s.workers.get(w).job == "",
      job.status == "queued" or (job.status == "claimed" and not(job.leaseLive)),
      s' = { ...s,
        jobs: s.jobs.set(j, { ...job, status: "claimed", gen: job.gen + 1, owner: w, leaseLive: true }),
        workers: s.workers.set(w, { job: j, gen: job.gen + 1 }),
      },
    }
  }

  // Time passes: a lease expires. The old worker does not know and can still try to report.
  action expire(j: str): bool = {
    val job = s.jobs.get(j)
    all {
      job.status == "claimed" and job.leaseLive,
      s' = { ...s, jobs: s.jobs.set(j, { ...job, leaseLive: false }) },
    }
  }

  // The worker reports a candidate (the files it changed): its write scope, and with `outside` also a file
  // outside it. The store accepts only the current claim. A candidate outside the write scope is blocked.
  action reportBody(w: str, outside: bool): bool = {
    val wk = s.workers.get(w)
    val j = wk.job
    val job = s.jobs.get(j)
    val files = WRITE_SCOPE.get(j).union(if (outside) Set("tool.ts") else Set())
    val accepts = if (CHECK_GENERATION) job.status == "claimed" and job.owner == w and job.gen == wk.gen
                  else job.status == "claimed" or job.status == "candidate"
    val inScope = files.subseteq(WRITE_SCOPE.get(j)) or not(CHECK_SCOPE)
    s' = { ...s,
      workers: s.workers.set(w, { job: "", gen: 0 }),
      jobs: if (accepts) s.jobs.set(j, { ...job, status: if (inScope) "candidate" else "blocked", files: files, leaseLive: false })
            else s.jobs,
      reports: if (accepts and inScope) s.reports.union(Set((j, job.rev, wk.gen))) else s.reports,
    }
  }

  action report(w: str, outside: bool): bool = all { s.workers.get(w).job != "", reportBody(w, outside) }

  // Other work on main: a commit that does not come from a job.
  action otherCommit(files: Set[str]): bool =
    s' = { ...s, main: s.main.append({ job: "", rev: 0, base: 0, files: files }) }

  // Uncommitted edits in the main checkout, and their commit.
  action editLocal(files: Set[str]): bool = s' = { ...s, dirty: s.dirty.union(files) }

  action commitLocal: bool = all {
    s.dirty != Set(),
    s' = { ...s, main: s.main.append({ job: "", rev: 0, base: 0, files: s.dirty }), dirty: Set() },
  }

  action verify(j: str): bool = {
    val job = s.jobs.get(j)
    all {
      job.status == "candidate",
      s' = { ...s, jobs: s.jobs.set(j, { ...job, status: "accepting" }), accepted: s.accepted.union(Set((j, job.rev))) },
    }
  }

  action reject(j: str): bool = {
    val job = s.jobs.get(j)
    all {
      job.status == "candidate",
      s' = { ...s, jobs: s.jobs.set(j, { ...job, status: "rejected" }), closed: s.closed.union(Set((j, job.rev))) },
    }
  }

  action withdraw(j: str): bool = {
    val job = s.jobs.get(j)
    all {
      Set("queued", "candidate", "blocked", "stale").contains(job.status),
      s' = { ...s, jobs: s.jobs.set(j, { ...job, status: "withdrawn" }), closed: s.closed.union(Set((j, job.rev))) },
    }
  }

  // Edit and resubmit: a new revision on the current main. It replaces (closes) the previous revision.
  action resubmit(j: str): bool = {
    val job = s.jobs.get(j)
    all {
      Set("candidate", "blocked", "stale", "rejected", "withdrawn").contains(job.status),
      s' = { ...s,
        jobs: s.jobs.set(j, { ...job, status: "queued", rev: job.rev + 1, base: s.main.length(), owner: "", leaseLive: false, files: Set() }),
        closed: s.closed.union(Set((j, job.rev))),
      },
    }
  }

  // The git half of Verify. It applies the accepted change to the current main.
  // Commits since the base that touch the candidate's files or its check scope make the candidate stale.
  // Uncommitted edits block only when they touch the candidate's files.
  action integrate(j: str): bool = {
    val job = s.jobs.get(j)
    val already = IDEMPOTENT_VERIFY and inMain(j, job.rev)
    val moved = filesOf(s.main.slice(job.base, s.main.length()))
    val overlap = CHECK_OVERLAP and moved.intersect(job.files.union(CHECK_SCOPE_OF.get(j))) != Set()
    all {
      job.status == "accepting",
      not(already),
      if (overlap) s' = { ...s, jobs: s.jobs.set(j, { ...job, status: "stale" }) }
      else all {
        s.dirty.intersect(job.files) == Set(),
        s' = { ...s, main: s.main.append({ job: j, rev: job.rev, base: job.base, files: job.files }) },
      },
    }
  }

  // The SQLite half of Verify: record the integrated commit.
  action record(j: str): bool = {
    val job = s.jobs.get(j)
    all {
      job.status == "accepting",
      inMain(j, job.rev),
      s' = { ...s, jobs: s.jobs.set(j, { ...job, status: "integrated" }) },
    }
  }

  action step = {
    nondet w = WORKERS.oneOf()
    nondet j = JOBS.oneOf()
    nondet file = FILES.oneOf()
    nondet outside = Bool.oneOf()
    any {
      claim(w, j),
      expire(j),
      report(w, outside),
      otherCommit(Set(file)),
      editLocal(Set(file)),
      commitLocal,
      verify(j),
      reject(j),
      withdraw(j),
      resubmit(j),
      integrate(j),
      record(j),
    }
  }

  // Only a revision with a Verify decision reaches main.
  val onlyAcceptedIntegrates = jobCommits.forall(i => s.accepted.contains((s.main[i].job, s.main[i].rev)))
  // A rejected, withdrawn, or replaced revision never reaches main.
  val closedNeverIntegrates = jobCommits.forall(i => not(s.closed.contains((s.main[i].job, s.main[i].rev))))
  // A repeated Verify gives the same commit: each revision is in main at most once.
  val verifyIsIdempotent = jobCommits.forall(i => jobCommits.forall(k =>
    i == k or not(s.main[i].job == s.main[k].job and s.main[i].rev == s.main[k].rev)))
  // Only the current claim can report: at most one accepted report per revision.
  val oneReportPerRevision = s.reports.forall(r => s.reports.forall(q => r == q or not(r._1 == q._1 and r._2 == q._2)))
  // A job commit changes only paths in its write scope.
  val withinWriteScope = jobCommits.forall(i => s.main[i].files.subseteq(WRITE_SCOPE.get(s.main[i].job)))
  // No commit between a candidate's base and its integration touched its files or its check scope.
  val noSilentOverlap = jobCommits.forall(i => {
    val c = s.main[i]
    filesOf(s.main.slice(c.base, i)).intersect(c.files.union(CHECK_SCOPE_OF.get(c.job))) == Set()
  })

  val invariants = and {
    onlyAcceptedIntegrates,
    closedNeverIntegrates,
    verifyIsIdempotent,
    oneReportPerRevision,
    withinWriteScope,
    noSilentOverlap,
  }

  // Witnesses: states the simulation must reach, so the invariants are not true only because nothing happens.
  // A job commit integrated after unrelated work on main.
  val integratedAfterUnrelatedWork = jobCommits.exists(i => s.main.slice(s.main[i].base, i).length() > 0)
  // A candidate became stale because main moved in its check scope.
  val staleAfterOverlap = JOBS.exists(j => s.jobs.get(j).status == "stale")
  // Any job commit in main.
  val anyIntegrated = jobCommits.size() > 0
  // A takeover: a claim generation above 1.
  val takeover = JOBS.exists(j => s.jobs.get(j).gen > 1)
}

module jobProtocolChecked {
  import jobProtocol(CHECK_GENERATION = true, CHECK_SCOPE = true, CHECK_OVERLAP = true, IDEMPOTENT_VERIFY = true).*
}

module withoutGenerationCheck {
  import jobProtocol(CHECK_GENERATION = false, CHECK_SCOPE = true, CHECK_OVERLAP = true, IDEMPOTENT_VERIFY = true).*
}

module withoutScopeCheck {
  import jobProtocol(CHECK_GENERATION = true, CHECK_SCOPE = false, CHECK_OVERLAP = true, IDEMPOTENT_VERIFY = true).*
}

module withoutOverlapCheck {
  import jobProtocol(CHECK_GENERATION = true, CHECK_SCOPE = true, CHECK_OVERLAP = false, IDEMPOTENT_VERIFY = true).*
}

module withoutIdempotentVerify {
  import jobProtocol(CHECK_GENERATION = true, CHECK_SCOPE = true, CHECK_OVERLAP = true, IDEMPOTENT_VERIFY = false).*
}
