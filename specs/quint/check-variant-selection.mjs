import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'variant-selection-'));
try {
  const result = spawnSync('npx', ['quint', 'run', 'specs/quint/variant-selection.qnt',
    '--invariants', 'selectionValid', 'pressedMatchesSelection', '--mbt', '--seed=20261203',
    '--max-samples=1000', '--n-traces=20', '--max-steps=10', `--out-itf=${join(dir, 'trace-{seq}.json')}`, '--verbosity=1'],
  { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stdout + result.stderr);
  const model = JSON.parse(readFileSync(join(dir, 'trace-0.json'), 'utf8'));
  const steps = model.states.map(state => ({ action: state['mbt::actionTaken'], scope: state.scope, selected: state.selected['#set'] }));
  const fixture = JSON.parse(readFileSync('specs/traces/variant-selection.json', 'utf8'));
  if (JSON.stringify(steps) !== JSON.stringify(fixture)) throw new Error('Quint trace differs from browser fixture');
  console.log('Quint invariants passed; browser trace matches the model.');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
