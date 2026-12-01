// Shared support for the Playwright suites in tests/previews/ and tests/visual/:
// the test function with the message log failure check, and waitForSettled.
import { test as base, expect, type Page } from '@playwright/test';

export { expect };

interface EffectFailure {
  readonly url: string;
  readonly tag: string;
  readonly path: string;
  readonly component: string;
  readonly in: string | null;
}

// Fail each browser test that leaves a component or Layer failure in the Effect UI message log.
// Development pages expose the log through window.workspaceBridge (src/workspace/bridge.dev.ts).
// Pages without it are skipped.
export const test = base.extend<{ effectFailureGuard: void }>({
  effectFailureGuard: [async ({ page }, use) => {
    await use();
    if (page.isClosed()) return;
    const failures: EffectFailure[] = [];
    for (const frame of page.frames()) {
      const found = await frame.evaluate(() => (window.workspaceBridge?.log.entries() ?? []).flatMap(entry =>
        entry._tag === 'Failed' || entry._tag === 'LayerFailed'
          ? [{
            url: location.href,
            tag: entry._tag,
            path: entry.path,
            component: entry.component.definition.name,
            in: entry._tag === 'Failed' ? entry.in : null,
          }]
          : [],
      )).catch(() => []);
      failures.push(...found);
    }
    expect(failures, 'Effect UI failure entries in the message log').toEqual([]);
  }, { auto: true }],
});

interface FrameActivity {
  readonly last: number;
  readonly open: readonly string[];
}

// Lists the work a frame's message log shows as still running: Command runs, Layer builds,
// and query results that are initial or waiting. A query result is the `result` of the query
// snapshot that `Mounted` and `QueryChanged` entries carry. Element mount bodies are not listed,
// because a mount can run for the whole life of its element, for example to position a popup.
function frameActivity(): FrameActivity | null {
  const log = window.workspaceBridge?.log;
  if (!log) return null;
  const open = new Map<string, string>();
  const runKey = (issued: { readonly seq: number; readonly index: number }) => `run ${issued.seq}:${issued.index}`;
  const pending = (snapshot: unknown) => {
    const result = (snapshot as { readonly result?: { readonly _tag?: string; readonly waiting?: boolean } } | undefined)?.result;
    return result?._tag === 'Initial' || result?.waiting === true;
  };
  const entries = log.entries();
  for (const entry of entries) {
    switch (entry._tag) {
      case 'CommandStarted':
        open.set(runKey(entry.issued), `${entry.path} ${entry.name}`);
        break;
      case 'CommandEnded':
      case 'CommandInterrupted':
      case 'CommandDropped':
        open.delete(runKey(entry.issued));
        break;
      case 'Failed':
        if (entry.issued) open.delete(runKey(entry.issued));
        break;
      case 'LayerPending':
        open.set(`layer ${entry.instance}`, `${entry.path} Layer`);
        break;
      case 'LayerReady':
      case 'LayerFailed':
        open.delete(`layer ${entry.instance}`);
        break;
      case 'Mounted':
        for (const [name, snapshot] of Object.entries((entry as { readonly queries?: Record<string, unknown> }).queries ?? {})) {
          if (pending(snapshot)) open.set(`query ${entry.instance} ${name}`, `${entry.path} query ${name}`);
        }
        break;
      case 'QueryChanged':
        if (pending(entry.result)) open.set(`query ${entry.instance} ${entry.name}`, `${entry.path} query ${entry.name}`);
        else open.delete(`query ${entry.instance} ${entry.name}`);
        break;
      case 'Unmounted':
        for (const key of open.keys()) if (key.split(' ')[1] === String(entry.instance)) open.delete(key);
        break;
    }
  }
  return { last: entries.at(-1)?.seq ?? 0, open: [...open.values()] };
}

// Describes what the page shows while it loads, for builds without the message log in the review
// bridge, such as commits from before the Effect UI migration.
function domActivity() {
  return {
    loading: document.querySelectorAll('.loading-grid, [aria-busy="true"]').length,
    size: document.body?.innerHTML.length ?? 0,
  };
}

// Waits until every frame's message log shows no running work and no new entries for 150 ms.
// When no frame has the log, it waits until no loading marker is visible and the DOM is unchanged for 300 ms.
export async function waitForSettled(page: Page) {
  let previous = '';
  let quietSince = Date.now();
  await expect.poll(async () => {
    const activity = await Promise.all(page.frames().map(frame => frame.evaluate(frameActivity).catch(() => null)));
    if (activity.every(item => item === null)) {
      const dom = await Promise.all(page.frames().map(frame => frame.evaluate(domActivity).catch(() => null)));
      const key = dom.map(item => item?.size ?? '-').join(',');
      if (key !== previous) {
        previous = key;
        quietSince = Date.now();
      }
      const loading = dom.reduce((total, item) => total + (item?.loading ?? 0), 0);
      return loading ? ['loading marker visible'] : Date.now() - quietSince >= 300 ? [] : ['DOM not quiet'];
    }
    const open = activity.flatMap(item => item?.open ?? []);
    const key = activity.map(item => item?.last ?? '-').join(',');
    if (key !== previous) {
      previous = key;
      quietSince = Date.now();
    }
    return open.length ? open : Date.now() - quietSince >= 150 ? [] : ['log not quiet'];
  }, { message: 'Page work still running', intervals: [50], timeout: 10_000 }).toEqual([]);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}
