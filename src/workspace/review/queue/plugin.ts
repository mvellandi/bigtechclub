import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import type { ExperienceManifest } from '../../manifest';
import { QueueError, reviewCommitMeta } from './protocol.ts';
import { loopbackHosts, queueService } from './service.ts';
import { openQueue } from './store.ts';

function previewUrl(raw: string) {
  const url = new URL(raw, 'http://localhost');
  if (url.protocol !== 'http:' || !loopbackHosts.includes(url.hostname) || url.username || url.password) {
    throw new QueueError('Use a local development preview URL.');
  }
  return url;
}

function validatePreview(experiences: readonly ExperienceManifest[], app: string, variant: string, raw: string) {
  let actual: URL;
  try {
    actual = previewUrl(raw);
  } catch {
    throw new QueueError('Use a local development preview URL.');
  }
  const group = experiences.find(entry => entry.name === app)?.previews.find(group => group.id === variant);
  if (!group?.entry) throw new QueueError('Unknown app or variant.');
  const expected = previewUrl(group.entry);
  if (actual.pathname.replace(/\/index\.html$/, '/') !== expected.pathname ||
      actual.searchParams.get('variant') !== expected.searchParams.get('variant')) {
    throw new QueueError('The preview URL does not match the recorded variant.');
  }
}

export function reviewQueuePlugin(root: string): Plugin {
  const commit = () => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const includes = (tested: string) => {
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', tested, 'HEAD'], { cwd: root, stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  };
  let db: ReturnType<typeof openQueue> | undefined;
  function store() {
    if (db) return db;
    if (process.env.BIGTECHCLUB_TEST_QUEUE === 'memory') return db = openQueue(':memory:');
    const checkout = createHash('sha256').update(realpathSync(root)).digest('hex');
    const directory = join(homedir(), '.local', 'state', 'bigtechclub', 'review-queue', checkout);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    return db = openQueue(join(directory, 'queue.sqlite'));
  }

  return {
    name: 'local-review-queue',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(queueService({
        store, commit, includes,
        loadPreviewValidator: async () => {
          const { experiences } = await server.ssrLoadModule('/src/workspace/experiences.dev.ts');
          return (app, variant, url) => validatePreview(experiences, app, variant, url);
        },
      }));
    },
    closeServer() {
      db?.close();
      db = undefined;
    },
    transformIndexHtml(_html, context) {
      if (!context.server || !(/^\/(review|club-web|twitter)\/(?:index\.html)?$/).test(context.path)) return;
      return [{ tag: 'meta', attrs: { name: reviewCommitMeta, content: commit() }, injectTo: 'head' }];
    },
  };
}
