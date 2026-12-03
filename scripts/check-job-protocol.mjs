// Checks the job protocol model (specs/job-protocol.qnt).
// The checked module must have no invariant violation. Each mutant module removes one protection
// and must produce a violation, which shows that the invariants detect that fault.
//
//   npm run spec:check            random simulation (seconds)
//   npm run spec:check -- verify  exhaustive bounded check with Apalache (minutes; needs Java, see mise.toml)
import { spawnSync } from 'node:child_process';

const spec = 'specs/job-protocol.qnt';
const exhaustive = process.argv[2] === 'verify';
const mutants = ['withoutGenerationCheck', 'withoutScopeCheck', 'withoutOverlapCheck', 'withoutIdempotentVerify'];
const invariants = ['onlyAcceptedIntegrates', 'closedNeverIntegrates', 'verifyIsIdempotent', 'oneReportPerRevision', 'withinWriteScope', 'noSilentOverlap'];
const witnesses = ['anyIntegrated', 'integratedAfterUnrelatedWork', 'staleAfterOverlap', 'takeover'];

function quint(main) {
  const args = exhaustive
    ? ['quint', 'verify', spec, `--main=${main}`, '--invariant=invariants', '--max-steps=6', '--verbosity=1']
    : ['quint', 'run', spec, `--main=${main}`, '--invariants', ...invariants, '--witnesses', ...witnesses,
      '--max-samples=50000', '--max-steps=40', '--hide', 's'];
  const result = spawnSync('npx', args, { encoding: 'utf8' });
  return { ok: result.status === 0, output: result.stdout + result.stderr };
}

let failed = false;
const checked = quint('jobProtocolChecked');
console.log(checked.ok ? '✓ jobProtocolChecked: no violation' : '✗ jobProtocolChecked: violation');
if (!checked.ok) { console.log(checked.output); failed = true; }
if (!exhaustive) console.log(checked.output.split('\n').filter(line => line.includes('witnessed')).join('\n'));

for (const mutant of mutants) {
  const run = quint(mutant);
  const broken = run.output.split('\n').filter(line => line.includes('❌')).map(line => line.trim()).join(', ');
  console.log(run.ok ? `✗ ${mutant}: no violation found` : `✓ ${mutant}: violation${broken ? ` (${broken})` : ''}`);
  if (run.ok) failed = true;
}
process.exit(failed ? 1 : 0);
