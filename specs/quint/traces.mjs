// Generates the job protocol traces (format: specs/README.md) from the Quint model (specs/quint/job-protocol.qnt).
// It simulates many runs, keeps a small set that together reach every action and every status, and writes each
// step as the action, its choices, and the expected state. Run after a change to the model:
//   npm run spec:traces
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const runs = 3000;
const keep = 40;
const directory = mkdtempSync(join(tmpdir(), 'job-protocol-traces-'));
const result = spawnSync('npx', [
  'quint', 'run', 'specs/quint/job-protocol.qnt', '--main=jobProtocolChecked', '--mbt', '--seed=20261203',
  `--max-samples=${runs}`, `--n-traces=${runs}`, '--max-steps=30', `--out-itf=${join(directory, 'trace_{seq}.itf.json')}`,
], { encoding: 'utf8' });
if (result.status !== 0) {
  console.error(result.stdout + result.stderr);
  process.exit(1);
}

// ITF values: {"#bigint"}, {"#set"}, {"#map"}, {"#tup"}, records, lists.
function value(input) {
  if (Array.isArray(input)) return input.map(value);
  if (input === null || typeof input !== 'object') return input;
  if ('#bigint' in input) return Number(input['#bigint']);
  if ('#set' in input) return input['#set'].map(value).sort();
  if ('#tup' in input) return input['#tup'].map(value);
  if ('#map' in input) return Object.fromEntries(input['#map'].map(([key, entry]) => [value(key), value(entry)]));
  return Object.fromEntries(Object.entries(input).filter(([key]) => !key.startsWith('#')).map(([key, entry]) => [key, value(entry)]));
}

function step(state) {
  const s = value(state['jobProtocolChecked::jobProtocol::s']);
  const picks = Object.fromEntries(Object.entries(state['mbt::nondetPicks'] ?? {}).map(([key, pick]) => [key, pick.tag === 'Some' ? value(pick.value) : null]));
  return {
    action: state['mbt::actionTaken'],
    picks,
    expected: {
      jobs: Object.fromEntries(Object.entries(s.jobs).map(([id, job]) => [id, { status: job.status, rev: job.rev, gen: job.gen, base: job.base, commit: job.commit }])),
      main: s.main.map(commit => commit.job ? `${commit.job} r${commit.rev}` : ''),
      dirty: s.dirty,
    },
  };
}

const traces = readdirSync(directory).filter(name => name.endsWith('.itf.json')).map(name => {
  const steps = JSON.parse(readFileSync(join(directory, name), 'utf8')).states.map(step);
  const features = new Set();
  for (const { action, expected } of steps) {
    features.add('action ' + action);
    for (const job of Object.values(expected.jobs)) features.add('status ' + job.status);
    if (expected.dirty.length && action === 'integrate') features.add('integrate while dirty');
  }
  return { steps, features };
});
rmSync(directory, { recursive: true, force: true });

// Greedy cover: each kept trace adds the most features not yet covered.
const chosen = [];
const covered = new Set();
while (chosen.length < keep) {
  const best = traces.filter(trace => !chosen.includes(trace))
    .map(trace => ({ trace, gain: [...trace.features].filter(feature => !covered.has(feature)).length }))
    .sort((a, b) => b.gain - a.gain || b.trace.steps.length - a.trace.steps.length)[0];
  if (!best) break;
  if (best.gain === 0 && chosen.length >= 25) break;
  chosen.push(best.trace);
  best.trace.features.forEach(feature => covered.add(feature));
}
const file = { format: 'job-protocol-trace/1', source: 'specs/quint/job-protocol.qnt', traces: chosen.map(trace => trace.steps) };
writeFileSync('specs/traces/job-protocol.json', JSON.stringify(file) + '\n');
console.log(`Kept ${chosen.length} traces of ${traces.length}. Covered: ${[...covered].sort().join(', ')}`);
