import { Schema } from 'effect';
import { Commit, queuePath, reviewCommitMeta, type Operation } from './protocol.ts';

export async function sendQueueOperation(base: string, operation: Operation, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(new URL(queuePath, base), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-review-queue': '1' },
    body: JSON.stringify(operation),
    signal: signal ?? null,
    redirect: 'error',
    cache: 'no-store',
  });
  const result = await response.json();
  if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : 'The local queue is unavailable.');
  return result;
}

export function readReviewCommit(doc: Document): string | null {
  const value = doc.querySelector<HTMLMetaElement>('meta[name="' + reviewCommitMeta + '"]')?.content;
  return Schema.is(Commit)(value) ? value : null;
}
