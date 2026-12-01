import { Effect, Fiber, Layer } from 'effect';

export function applicationRoot() {
  const root = document.getElementById('root');
  if (!root) throw new Error('Missing application root');
  return root;
}

export async function launchApplication(layer: Layer.Layer<never>, hot?: ImportMeta['hot']) {
  let dispose: () => void | Promise<void> = () => {};
  let disposed = false;
  hot?.dispose(() => {
    disposed = true;
    return dispose();
  });

  if (import.meta.env.DEV) {
    const { workspaceBridgeLayer } = await import('../workspace/bridge.dev');
    layer = Layer.provide(layer, workspaceBridgeLayer);
  }
  if (disposed) return;
  const fiber = Effect.runFork(Layer.launch(layer));
  dispose = () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => {});
}
