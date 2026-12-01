import { MessageLog } from '@effect/ui';
import { DevTools } from '@effect/ui-devtools';
import { BrowserHost } from '@effect/ui/html';
import { Context, Effect, Layer } from 'effect';

// The workspace bridge. In development, src/ui/mount.ts provides this layer to every application root.
// It keeps the page's message log entries, sends them to Effect UI DevTools, and exposes
// window.workspaceBridge to the review board and the browser tests in tests/support/browser.ts.
// The review board looks up instances with ownerAt, from this frame's BrowserHost module, which owns the root.

/** The recorded state of one component instance, as the review board attaches it to a change. */
export interface ReviewState {
  readonly session: string;
  /** The seq of the page's latest log entry when the element was selected. DevTools show_entry paints the page there. */
  readonly seq: number;
  readonly instance: number;
  readonly path: string;
  readonly component: string;
  /** The encoded Model and props from the instance's latest entries that carry them. */
  readonly model: unknown;
  readonly props: unknown;
  /** The instance's Wire entries, from a Mounted or Update entry. Story.fromLog replays them. */
  readonly entries: readonly MessageLog.WireEntry[];
}

interface WorkspaceBridge {
  readonly root: BrowserHost.Controllable;
  readonly ownerAt: typeof BrowserHost.instanceAt;
  readonly log: MessageLog.Memory;
  readonly stateOf: (instance: number) => ReviewState | null;
}

declare global {
  interface Window {
    workspaceBridge?: WorkspaceBridge;
  }
}

const log = MessageLog.makeMemory({ size: 2000 });
const encoder = MessageLog.makeEncoder({ maxEntryBytes: 16_000 });
const maxStateEntries = 100;

type InstanceEntry = Extract<MessageLog.Entry, { readonly instance: number }>;
const isReplayStart = (entry: InstanceEntry) => entry._tag === 'Mounted' || entry._tag === 'Update';

function stateOf(instance: number): ReviewState | null {
  const all = log.entries();
  const own = all.filter((entry): entry is InstanceEntry => 'instance' in entry && entry.instance === instance);
  const last = own.at(-1);
  if (!last) return null;
  // Story.fromLog starts at the oldest Mounted or Update entry it receives.
  let start = own.findIndex(isReplayStart);
  if (own.length - start > maxStateEntries) {
    const window = own.findIndex((entry, index) => index >= own.length - maxStateEntries && isReplayStart(entry));
    if (window >= 0) start = window;
    else for (let index = own.length - 1; index >= 0; index--) if (isReplayStart(own[index]!)) { start = index; break; }
  }
  const entries = own.slice(Math.max(start, 0)).map(entry => encoder.encode(entry));
  const latest = (field: 'model' | 'props') => {
    for (let index = entries.length - 1; index >= 0; index--) {
      const frame = entries[index] as Record<string, unknown>;
      if (field in frame) return frame[field];
    }
    return null;
  };
  return {
    session: last.session,
    seq: all.at(-1)!.seq,
    instance,
    path: last.path,
    component: last.component.definition.name,
    model: latest('model'),
    props: latest('props'),
    entries,
  };
}

const reviewControllables: BrowserHost.Controllables = {
  register(root) {
    const frame = { root, ownerAt: BrowserHost.instanceAt, log, stateOf };
    window.workspaceBridge = frame;
    return () => {
      if (window.workspaceBridge === frame) delete window.workspaceBridge;
    };
  },
};

// Effect UI DevTools also provides a MessageLog and Controllables. Send each entry to both logs,
// and register each root with both, so the review board and DevTools see the same roots.
// BrowserHost.instanceAt needs the instance numbers allocated by MessageLog.
// Review board preview frames also send their sessions to the DevTools server. The board hides their launchers.
export const workspaceBridgeLayer = Layer.effectContext(Effect.gen(function* () {
  const devTools = yield* Layer.build(DevTools.layer({ position: 'BottomLeft' }));
  const devToolsControllables = Context.get(devTools, BrowserHost.Controllables);
  const controllables: BrowserHost.Controllables = {
    register(root) {
      const unregisterReview = reviewControllables.register(root);
      const unregisterDevTools = devToolsControllables.register(root);
      return () => {
        unregisterDevTools();
        unregisterReview();
      };
    },
  };
  return Context.merge(devTools, Context.make(BrowserHost.Controllables, controllables)).pipe(
    Context.add(MessageLog.MessageLog, MessageLog.fanoutAll([log, Context.get(devTools, MessageLog.MessageLog)])),
  );
}));
