import { readFileSync } from 'node:fs';
import { sendQueueOperation } from '../src/workspace/review/queue/client.ts';
import { Operation, decode } from '../src/workspace/review/queue/protocol.ts';

const help = `Usage: npm run review:queue -- <list|history|submit|claim|withdraw|report|review>
The Vite development server must be running. Set BIGTECHCLUB_REVIEW_URL for a different loopback port.
JSON input on stdin
  list, history: no input
  submit: { submission } with explicit authorization "reviewer", "direct", or "proposal"
  claim:  { ref: { id, revision } }
  withdraw: { ref: { id, revision } } for a proposed, queued, stale, or blocked request
  report: { ref, token, report: { status, evidence?, reason? } }
  review: { ref, review: { status, commit?, reason? } }`;

try {
  const [type, ...extra] = process.argv.slice(2);
  if (type === '--help' || !type) {
    console.log(help);
  } else {
    if (extra.length || !['list', 'history', 'submit', 'claim', 'withdraw', 'report', 'review'].includes(type)) {
      throw new Error('Unknown command. Run with --help.');
    }
    const base = new URL(process.env.BIGTECHCLUB_REVIEW_URL ?? 'http://localhost:5173');
    if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) || base.username || base.password) {
      throw new Error('Use an HTTP loopback address for the development server.');
    }
    const input = ['list', 'history'].includes(type) ? {} : JSON.parse(readFileSync(0, 'utf8'));
    const operation = decode(Operation, { ...input, type });
    console.log(JSON.stringify(await sendQueueOperation(base.href, operation), null, 2));
  }
} catch (error) {
  console.error(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
}
