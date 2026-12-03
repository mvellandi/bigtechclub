import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { queuePath, type Operation, type QueueView, type RequestRecord, type Submission } from '../../src/workspace/review/queue/protocol.ts';
import { queueService } from '../../src/workspace/review/queue/service.ts';
import { openQueue } from '../../src/workspace/review/queue/store.ts';

const baseCommit = 'a'.repeat(40);
const testedCommit = 'b'.repeat(40);
const url = '/club-web/?variant=field-quest#/members';
const submission: Submission = {
  key: 'initial-draft', version: 4, kind: 'review-change-set', authorization: 'reviewer', baseCommit,
  app: 'Club Web', variant: 'field-quest',
  changes: [{
    id: 'draft', updatedAt: '2026-12-01T10:00:00Z', routeId: 'members', path: '/members', url,
    app: 'Club Web', variant: 'field-quest', variantName: 'Field Quest', scenario: null, theme: 'light',
    viewport: { width: 390, height: 844 }, scope: { instances: 'one', media: '(max-width: 480px)', interaction: 'base' }, action: null,
    style: { property: 'padding-top', before: '16px', after: '28px' }, text: null, note: null,
    element: {
      reviewId: 'member-card', reviewKey: 'mina-rao', anchor: '[data-review-id="member-card"]', path: '',
      selector: '[data-review-id="member-card"][data-review-key="mina-rao"]', label: 'member-card (mina-rao)', text: 'Mina Rao',
      source: { component: 'MemberCard', instancePath: '/ClubWeb/DirectoryPage[]/MemberCard[mina-rao]', file: null, line: null },
      state: null,
    },
  }],
};

const unused = () => { throw new Error('Not used in this test.'); };
let dir: string;
let now: number;
let commit: string;
let ancestors: string[];
let events: string[];
let services: { server: Server; queue: ReturnType<typeof openQueue> }[];
type Client = Awaited<ReturnType<typeof start>>;
type Claim = { token: string; request: RequestRecord };

async function start() {
  const queue = openQueue(join(dir, 'queue.sqlite'), () => now, 100);
  const handle = queueService({
    store: () => queue, commit: () => commit, includes: tested => tested === commit || ancestors.includes(tested), loadPreviewValidator: async () => () => {},
    batches: { planText: unused, saveText: unused, verify: unused, reject: unused, withdraw: unused, resubmit: unused },
    changed: () => events.push('changed'), dispatch: count => events.push('dispatch ' + count),
  });
  const server = createServer((req, res) => handle(req, res, () => { res.writeHead(404).end(); }));
  services.push({ server, queue });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const post = (body: Operation, headers: Record<string, string> = {}) => fetch(address + queuePath, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-review-queue': '1', ...headers }, body: JSON.stringify(body),
  });
  return { post, address };
}

async function stop() {
  const active = services.splice(0);
  await Promise.all(active.map(async ({ server, queue }) => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    queue.close();
  }));
}

async function submit(client: Client, value = submission): Promise<RequestRecord> {
  const res = await client.post({ type: 'submit', submission: value });
  expect(res.status).toBe(200);
  return res.json();
}

async function claim(client: Client, ref: RequestRecord): Promise<Claim> {
  const res = await client.post({ type: 'claim', ref });
  expect(res.status).toBe(200);
  return res.json();
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'btc-review-'));
  now = 1_000;
  commit = baseCommit;
  ancestors = [];
  events = [];
  services = [];
});

afterEach(async () => {
  await stop();
  rmSync(dir, { recursive: true, force: true });
});

test('retry and competing claims have one winner across independent database connections', async () => {
  const one = await start();
  const two = await start();
  const [a, b] = await Promise.all([submit(one), submit(two)]);
  expect(a).toEqual(b);
  const attempts = await Promise.all([one, two].map(client => client.post({ type: 'claim', ref: a })));
  expect(attempts.map(res => res.status).sort()).toEqual([200, 409]);
  expect((await (await one.post({ type: 'list' })).json())).toEqual([]);
  const changed = await two.post({ type: 'submit', submission: { ...submission, authorization: 'direct' } });
  expect(changed.status).toBe(409);
});

test('a revision invalidates its outstanding claim and preserves the original retry', async () => {
  const client = await start();
  const first = await submit(client);
  const { token } = await claim(client, first);
  const input = {
    ...submission, key: 'edited', replaces: { id: first.id, revision: first.revision },
    changes: submission.changes.map(change => ({ ...change, style: { ...change.style!, after: '32px' } })),
  };
  const second = await submit(client, input);
  expect(second).toMatchObject({ id: first.id, revision: 2, status: 'queued' });
  expect(await submit(client, input)).toEqual(second);
  expect(await submit(client)).toMatchObject({ id: first.id, revision: 1, status: 'superseded' });
  expect((await client.post({ type: 'report', ref: first, token, report: { status: 'stale', reason: 'Value changed.' } })).status).toBe(409);
  expect((await client.post({ type: 'submit', submission: { ...input, key: 'obsolete-edit' } })).status).toBe(409);
  expect(await (await client.post({ type: 'list' })).json()).toEqual([second]);
});

test('a claim survives restart and expires at its deadline', async () => {
  const first = await start();
  const request = await submit(first);
  const old = await claim(first, request);
  await stop();
  const second = await start();
  expect(await (await second.post({ type: 'list' })).json()).toEqual([]);
  expect(old.request.expiresAt).toBe(1_100);
  now = 1_100;
  const outcome = { status: 'stale', reason: 'Baseline value changed.' } as const;
  expect((await second.post({ type: 'report', ref: request, token: old.token, report: outcome })).status).toBe(409);
  const active = await claim(second, request);
  expect(active.token).not.toBe(old.token);
  const report = { type: 'report', ref: request, token: active.token, report: outcome } as const;
  expect(await (await second.post(report)).json()).toMatchObject({ report: outcome, status: 'stale' });
  expect((await second.post(report)).status).toBe(409);
  await stop();
  const again = await start();
  const history = await (await again.post({ type: 'history' })).json();
  expect(history.requests).toMatchObject([{ id: request.id, report: outcome, status: 'stale' }]);
});

test('proposals require authorization and verification requires a checkout that includes the tested commit', async () => {
  const client = await start();
  const proposal = await submit(client, { ...submission, authorization: 'proposal' });
  expect(await (await client.post({ type: 'list' })).json()).toEqual([]);
  expect((await client.post({ type: 'claim', ref: proposal })).status).toBe(409);
  const request = await submit(client, {
    ...submission, key: 'authorized', authorization: 'direct', replaces: { id: proposal.id, revision: proposal.revision },
  });
  const { token } = await claim(client, request);
  const evidence = { commit: testedCommit, previews: [{ variant: 'field-quest', url, observation: 'Target 28px, neighbor 16px.' }], test: 'Preview passed.' };
  expect((await client.post({ type: 'report', ref: request, token, report: { status: 'applied', evidence } })).status).toBe(200);
  const laterCommit = 'c'.repeat(40);
  const review = { type: 'review', ref: request, review: { status: 'verified', commit: laterCommit } } as const;
  expect((await client.post(review)).status).toBe(409);
  commit = laterCommit;
  expect(await (await client.post(review)).json()).toMatchObject({ error: 'The checkout does not include the tested commit.' });
  expect(await (await client.post({ type: 'history' })).json()).toMatchObject({ included: [] });
  ancestors = [testedCommit];
  expect(await (await client.post({ type: 'history' })).json()).toMatchObject({ included: [testedCommit] });
  expect(await (await client.post(review)).json()).toMatchObject({ status: 'verified', report: { evidence } });
  expect(await submit(client, request.submission)).toMatchObject({ status: 'verified', revision: 2 });
});

test('rejects invalid snapshots and cross-origin requests', async () => {
  const client = await start();
  expect((await client.post({ type: 'submit', submission }, { origin: 'https://other.example' })).status).toBe(403);
  expect((await client.post({ type: 'submit', submission }, { 'sec-fetch-site': 'same-site' })).status).toBe(403);
  expect((await client.post({ type: 'submit', submission: { ...submission, changes: [] } })).status).toBe(400);
  expect((await client.post({ type: 'submit', submission: { ...submission, baseCommit: testedCommit } })).status).toBe(409);
  expect(await (await client.post({ type: 'history' })).json()).toEqual({ commit: baseCommit, included: [], sent: [], requests: [], batches: [] });
});

test('a draft recorded on an earlier commit of the checkout can be submitted', async () => {
  const client = await start();
  const earlier = 'd'.repeat(40);
  const input = { ...submission, key: 'earlier-draft', changes: submission.changes.map(change => ({ ...change, sourceCommit: earlier })) };
  const refused = await client.post({ type: 'submit', submission: input });
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ error: expect.stringContaining('does not include') });
  ancestors = [earlier];
  expect(await submit(client, input)).toMatchObject({ status: 'queued', submission: { baseCommit } });
});

test('writes announce a change, and Send to agent sends each waiting revision once as a batch', async () => {
  const client = await start();
  const request = await submit(client);
  await submit(client);
  await client.post({ type: 'list' });
  await client.post({ type: 'history' });
  const proposal = await submit(client, { ...submission, key: 'proposal', authorization: 'proposal' });
  expect(proposal.status).toBe('proposed');
  expect(events).toEqual(['changed', 'changed', 'changed']);

  expect(await (await client.post({ type: 'dispatch' })).json()).toEqual({ sent: 1 });
  expect((await client.post({ type: 'dispatch' })).status).toBe(409);
  const view = await (await client.post({ type: 'history' })).json() as QueueView;
  expect(view.sent).toEqual([`${request.id}:${request.revision}`]);
  // The sent state is in the database, so a restarted server does not send the request again.
  const restarted = await start();
  expect((await restarted.post({ type: 'dispatch' })).status).toBe(409);
  await claim(client, request);
  expect(events).toEqual(['changed', 'changed', 'changed', 'dispatch 1', 'changed', 'changed']);
});

test('a queued or blocked request can be withdrawn, and a claimed one cannot', async () => {
  const client = await start();
  const first = await submit(client);
  expect(await (await client.post({ type: 'withdraw', ref: first })).json()).toMatchObject({ status: 'withdrawn' });
  expect((await client.post({ type: 'claim', ref: first })).status).toBe(409);
  const second = await submit(client, { ...submission, key: 'second' });
  const { token } = await claim(client, second);
  expect((await client.post({ type: 'withdraw', ref: second })).status).toBe(409);
  await client.post({ type: 'report', ref: second, token, report: { status: 'blocked', reason: 'Not a variant change.' } });
  expect(await (await client.post({ type: 'withdraw', ref: second })).json())
    .toMatchObject({ status: 'withdrawn', report: { status: 'blocked', reason: 'Not a variant change.' } });
});
