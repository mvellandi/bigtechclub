import type { IncomingMessage, ServerResponse } from 'node:http';
import { Operation, QueueError, decode, queuePath, type BatchRecord, type CandidateView, type RequestRecord } from './protocol.ts';
import type { batchEngine } from './batch-engine.ts';
import type { openQueue } from './store.ts';

export const loopbackHosts = ['localhost', '127.0.0.1', '[::1]'];
const loopbackAddresses = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];

async function readOperation(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 256 * 1024) {
      req.resume();
      throw new QueueError('Request exceeds 256 KB.', 413);
    }
    chunks.push(chunk);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new QueueError('Expected JSON.');
  }
  return decode(Operation, body);
}

const revisionKey = (request: RequestRecord) => `${request.id}:${request.revision}`;

export function queueService({
  store, commit, includes, loadPreviewValidator, batches, candidates, changed = () => {}, dispatch = () => {},
}: {
  store: () => ReturnType<typeof openQueue>;
  commit: () => string;
  /** Tells whether the checkout contains the given commit. */
  includes: (tested: string) => boolean;
  loadPreviewValidator: () => Promise<(app: string, variant: string, url: string) => void>;
  /** Runs text batches: Save text, Verify, Reject. */
  batches: Pick<ReturnType<typeof batchEngine>, 'planText' | 'saveText' | 'verify' | 'reject' | 'withdraw' | 'resubmit'>;
  /** Runs the preview of one candidate for the board's panes. */
  candidates?: { open: (batch: BatchRecord) => Promise<CandidateView>; close: () => void };
  /** Runs after an operation that changes the queue. */
  changed?: () => void;
  /** Tells the agent that a batch of requests waits. Runs once per Send to agent. */
  dispatch?: (count: number) => void;
}) {

  async function handle(req: IncomingMessage) {
    const { host, origin } = req.headers;
    const port = req.socket.localPort;
    if (!loopbackAddresses.includes(req.socket.remoteAddress ?? '') ||
        !loopbackAddresses.includes(req.socket.localAddress ?? '') ||
        !loopbackHosts.some(name => host === name + ':' + port || (port === 80 && host === name))) {
      throw new QueueError('The queue is available on the loopback interface only.', 403);
    }
    if ((origin !== undefined && origin !== 'http://' + host) ||
        (req.headers['sec-fetch-site'] !== undefined && req.headers['sec-fetch-site'] !== 'same-origin')) {
      throw new QueueError('Cross-origin queue access is disabled.', 403);
    }
    if (req.method !== 'POST') throw new QueueError('Use POST.', 405);
    if (req.headers['content-type']?.split(';')[0] !== 'application/json' || req.headers['x-review-queue'] !== '1') {
      throw new QueueError('Expected a review queue JSON request.', 415);
    }
    const operation = await readOperation(req);
    const result = await apply(operation);
    if (!['history', 'list', 'ledger', 'planText', 'openCandidate', 'closeCandidate'].includes(operation.type)) changed();
    return result;
  }

  async function apply(operation: Operation) {
    const queue = store();
    switch (operation.type) {
      case 'history': {
        const requests = queue.list();
        const tested = new Set(requests.flatMap(request => request.status === 'applied' && request.report?.status === 'applied'
          ? [request.report.evidence.commit] : []));
        const queued = new Set(requests.filter(request => request.status === 'queued').map(revisionKey));
        const sent = queue.dispatched().filter(key => queued.has(key));
        return { commit: commit(), included: [...tested].filter(includes), sent, requests, batches: queue.batches.list() };
      }
      case 'list':
        return queue.list().filter(request => request.status === 'queued');
      case 'submit': {
        const validatePreview = await loadPreviewValidator();
        const request = queue.submit(operation.submission, submission => {
          if (submission.baseCommit !== commit()) throw new QueueError('The checkout changed. Reload the board and submit again.', 409);
          if (submission.changes.some(change => change.sourceCommit !== undefined && !includes(change.sourceCommit))) {
            throw new QueueError('A change was recorded on a commit that this checkout does not include. Select its element again.', 409);
          }
          for (const change of submission.changes) validatePreview(submission.app, submission.variant, change.url);
        });
        return request;
      }
      case 'claim':
        return queue.claim(operation.ref);
      case 'withdraw':
        return queue.withdraw(operation.ref);
      case 'report': {
        const validatePreview = operation.report.status === 'applied' ? await loadPreviewValidator() : null;
        return queue.report(operation.ref, operation.token, operation.report, (report, submission) => {
          if (report.status !== 'applied') return;
          const { previews } = report.evidence;
          if (!previews.some(preview => preview.variant === submission.variant)) {
            throw new QueueError('Applied evidence must include the intended variant.');
          }
          for (const preview of previews) validatePreview?.(submission.app, preview.variant, preview.url);
        });
      }
      case 'dispatch': {
        const sent = new Set(queue.dispatched());
        const waiting = queue.list().filter(request => request.status === 'queued' && !sent.has(revisionKey(request)));
        if (!waiting.length) throw new QueueError('No request is waiting for the agent.', 409);
        queue.markDispatched(waiting);
        dispatch(waiting.length);
        return { sent: waiting.length };
      }
      case 'planText':
        return batches.planText(operation);
      case 'saveText': {
        const { type: _type, ...edit } = operation;
        return batches.saveText(edit);
      }
      case 'verifyBatch':
        return batches.verify(operation.ref, operation.candidate);
      case 'rejectBatch':
        return batches.reject(operation.ref);
      case 'withdrawBatch':
        return batches.withdraw(operation.ref);
      case 'resubmitBatch':
        return batches.resubmit(operation.ref);
      case 'ledger':
        return queue.batches.ledger(operation.id);
      case 'openCandidate': {
        const batch = queue.batches.get(operation.ref.id);
        if (!batch || batch.revision !== operation.ref.revision) throw new QueueError('The batch changed. Reload the board.', 409);
        if (!candidates) throw new QueueError('This queue shows no candidates.', 409);
        return candidates.open(batch);
      }
      case 'closeCandidate':
        candidates?.close();
        return {};
      case 'review':
        if (operation.review.status === 'verified' && operation.review.commit !== commit()) {
          throw new QueueError('The checkout changed. Reload the board.', 409);
        }
        return queue.review(operation.ref, operation.review, includes);
    }
  }

  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.url?.split('?')[0] !== queuePath) return next();
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    void handle(req).then(
      result => res.end(JSON.stringify(result)),
      error => {
        res.statusCode = error instanceof QueueError ? error.status : 500;
        res.end(JSON.stringify({ error: error instanceof QueueError ? error.message : 'The local queue is unavailable.' }));
        if (!(error instanceof QueueError)) console.error('[review queue]', error);
      },
    );
  };
}
