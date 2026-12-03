// Checks the Quint model of the job protocol (specs/quint/job-protocol.qnt). Quint is one oracle for the
// protocol in specs/README.md; the codebase does not depend on it.
// The checked module must have no invariant violation, and the simulation must reach every witness.
// Each mutant module removes one protection and must break its named invariant, which shows that the
// invariant detects that fault. A tool error is a failure, not a detected fault.
//
//   npm run spec:check            random simulation (seconds)
//   npm run spec:check -- verify  exhaustive check of all histories up to 6 steps with Apalache
//                                 (minutes; needs the Java from mise.toml)
import { spawnSync } from 'node:child_process';

const spec = 'specs/quint/job-protocol.qnt';
const exhaustive = process.argv[2] === 'verify';
const invariants = [
  'onlyAcceptedIntegrates', 'closedNeverIntegrates', 'gitWriteIsRecovered', 'integratedOnce', 'recordedCommitMatches',
  'reportsFromCurrentClaim', 'candidatesWithinWriteScope', 'commitsWithinWriteScope', 'noSilentOverlap', 'checkedOnParent',
];
const witnesses = ['anyIntegrated', 'integratedAfterUnrelatedWork', 'staleAfterOverlap', 'failedChecks', 'sameRevisionTakeover', 'refusedOutOfScope'];
const mutants = {
  withoutGenerationCheck: 'reportsFromCurrentClaim',
  withoutScopeCheck: 'candidatesWithinWriteScope',
  withoutOverlapCheck: 'noSilentOverlap',
  withoutHeadCheck: 'checkedOnParent',
  withoutIdempotentVerify: 'gitWriteIsRecovered',
};

function quint(main, checks = invariants) {
  const args = exhaustive
    ? ['quint', 'verify', spec, `--main=${main}`, `--invariant=${checks.join(' and ')}`, '--max-steps=6', '--verbosity=1']
    : ['quint', 'run', spec, `--main=${main}`, '--invariants', ...checks, '--witnesses', ...witnesses,
      '--max-samples=50000', '--max-steps=40', '--hide', 's'];
  const result = spawnSync('npx', args, { encoding: 'utf8' });
  return { status: result.status, output: result.stdout + result.stderr };
}

let failed = false;
const fail = (message, output) => { console.log(`✗ ${message}`); if (output) console.log(output); failed = true; };

const checked = quint('jobProtocolChecked');
if (checked.status !== 0) fail('jobProtocolChecked: violation or error', checked.output);
else console.log('✓ jobProtocolChecked: no violation');
if (!exhaustive) {
  for (const witness of witnesses) {
    const line = checked.output.split('\n').find(text => text.startsWith(`${witness} was witnessed`));
    const count = Number(line?.match(/in (\d+) trace/)?.[1] ?? 0);
    if (count > 0) console.log(`  ✓ ${line}`);
    else fail(`witness ${witness} not reached`);
  }
}

for (const [mutant, invariant] of Object.entries(mutants)) {
  // In verify mode, check the named invariant alone, so the counterexample belongs to it.
  const run = quint(mutant, exhaustive ? [invariant] : invariants);
  const detected = exhaustive
    ? run.status !== 0 && run.output.includes('counterexample')
    : run.status !== 0 && run.output.split('\n').some(line => line.trim() === `❌ ${invariant}`);
  if (detected) console.log(`✓ ${mutant}: breaks ${invariant}`);
  else fail(`${mutant}: ${invariant} not broken`, run.output.slice(-2000));
}
process.exit(failed ? 1 : 0);
