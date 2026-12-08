import { Mount } from 'effect/ui';
import { Effect, Queue, Schema, Stream } from 'effect';
import { zoomAt, type Camera } from './layout';

export const CameraSchema = Schema.Struct({ x: Schema.Finite, y: Schema.Finite, zoom: Schema.Finite });

/** The first child of the view is the world. `--zoom` lets labels keep a readable size. */
function paint(view: HTMLElement, { camera }: { camera: Camera | null }) {
  const world = view.firstElementChild as HTMLElement | null;
  if (!world || !camera) return;
  world.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`;
  world.style.setProperty('--zoom', String(camera.zoom));
}

const dragThreshold = 4;
const restDelay = 120;

function connect(view: HTMLElement, onRest: (camera: Camera) => void) {
  const listeners = new AbortController();
  const { signal } = listeners;
  let live: Camera | null = null;
  let rest: number | undefined;
  let press: { id: number; x: number; y: number; camera: Camera; dragging: boolean } | null = null;
  let dropClick = false;

  const animate = (on: boolean) => view.toggleAttribute('data-animate', on);
  const finish = () => {
    window.clearTimeout(rest);
    rest = undefined;
    if (live) onRest(live);
  };
  const move = (camera: Camera) => {
    live = camera;
    animate(false);
    paint(view, { camera });
    window.clearTimeout(rest);
    rest = window.setTimeout(finish, restDelay);
  };

  // A wheel or a two-finger scroll pans. With Ctrl or Cmd, and for a trackpad pinch, it zooms at the pointer.
  view.addEventListener('wheel', event => {
    event.preventDefault();
    if (!live || press?.dragging) return;
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
    if (event.ctrlKey || event.metaKey) {
      const box = view.getBoundingClientRect();
      const delta = Math.max(-40, Math.min(40, event.deltaY * unit));
      move(zoomAt(live, { x: event.clientX - box.left, y: event.clientY - box.top }, live.zoom * Math.exp(-delta * 0.01)));
      return;
    }
    const sideways = event.shiftKey && event.deltaX === 0;
    move({
      ...live,
      x: live.x - (sideways ? event.deltaY : event.deltaX) * unit,
      y: live.y - (sideways ? 0 : event.deltaY) * unit,
    });
  }, { passive: false, signal });

  // A press must not focus a tile: focus moves the camera, and the tile would leave the pointer before the click.
  view.addEventListener('mousedown', event => event.preventDefault(), { signal });
  view.addEventListener('pointerdown', event => {
    dropClick = false;
    if (press || !live || event.button > 1) return;
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, camera: live, dragging: false };
  }, { signal });
  view.addEventListener('pointermove', event => {
    if (press?.id !== event.pointerId) return;
    if (event.buttons === 0) {
      press = null;
      return;
    }
    const x = event.clientX - press.x;
    const y = event.clientY - press.y;
    if (!press.dragging) {
      if (Math.hypot(x, y) < dragThreshold) return;
      press.dragging = true;
      view.setPointerCapture(event.pointerId);
      view.toggleAttribute('data-dragging', true);
    }
    move({ ...press.camera, x: press.camera.x + x, y: press.camera.y + y });
  }, { signal });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    view.addEventListener(type, event => {
      if (press?.id !== event.pointerId) return;
      if (press.dragging) {
        dropClick = true;
        window.setTimeout(() => { dropClick = false; });
        view.toggleAttribute('data-dragging', false);
        finish();
      }
      press = null;
    }, { signal });
  }
  // The click that ends a drag must not open a tile. Effect UI listens on the document in the capture phase,
  // so only a window listener runs first.
  window.addEventListener('click', event => {
    if (!dropClick) return;
    dropClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true, signal });

  return {
    /** Shows the model's camera. A gesture in progress wins: its end reports the final camera. */
    show(camera: Camera | null) {
      if (!camera || rest !== undefined || press?.dragging) return;
      if (live && live.x === camera.x && live.y === camera.y && live.zoom === camera.zoom) return;
      animate(live !== null);
      live = camera;
      paint(view, { camera });
    },
    close() {
      listeners.abort();
      window.clearTimeout(rest);
    },
  };
}

/**
 * Pans and zooms the world. The mount moves the world itself during a gesture and reports the camera when the gesture
 * rests, so that a gesture adds one entry to the message log, not one per frame.
 */
export const gestures = Mount.makeStream('CanvasGestures', {
  args: { camera: Schema.NullOr(CameraSchema) }, paint,
}, (view: HTMLElement, _initial, changes) => Stream.callback<Camera>(queue => Effect.gen(function* () {
  const connection = yield* Effect.acquireRelease(
    Effect.sync(() => connect(view, camera => Queue.offerUnsafe(queue, camera))),
    connection => Effect.sync(() => connection.close()),
  );
  yield* Stream.runForEach(changes, ({ camera }) => Effect.sync(() => connection.show(camera)));
})));

export const measure = Mount.makeStream('MeasureCanvas', {}, (node: HTMLElement) =>
  Stream.callback<{ width: number; height: number }>(queue => Effect.acquireRelease(
    Effect.sync(() => {
      const observer = new ResizeObserver(([entry]) => Queue.offerUnsafe(queue, {
        width: entry.contentRect.width, height: entry.contentRect.height,
      }));
      observer.observe(node);
      return observer;
    }),
    observer => Effect.sync(() => observer.disconnect()),
  )));

const intentWindow = 500;

/**
 * Keeps focus in the viewer when the live page focuses itself, as Club Web does after it loads. Without this, the page
 * takes the arrow keys and Escape. A press in the page or the Tab key still moves focus into it.
 */
export const keepFocus = Mount.make('KeepViewerFocus', {}, (stage: HTMLElement) => Effect.gen(function* () {
  yield* Effect.acquireRelease(Effect.sync(() => {
    const listeners = new AbortController();
    const { signal } = listeners;
    const dialog = stage.closest<HTMLElement>('[role="dialog"]');
    let intent = -Infinity;
    let last: HTMLElement | null = null;
    const intend = () => { intent = performance.now(); };
    document.addEventListener('keydown', event => { if (event.key === 'Tab') intend(); }, { capture: true, signal });
    document.addEventListener('focusin', event => {
      if (event.target instanceof HTMLElement && !(event.target instanceof HTMLIFrameElement)) last = event.target;
    }, { signal });
    // The load event does not bubble, but the capture phase passes the stage.
    stage.addEventListener('load', event => {
      if (event.target instanceof HTMLIFrameElement) event.target.contentDocument?.addEventListener('pointerdown', intend, { capture: true, signal });
    }, { capture: true, signal });
    window.addEventListener('blur', () => window.setTimeout(() => {
      if (signal.aborted || !stage.contains(document.activeElement) || performance.now() - intent < intentWindow) return;
      (last && last.isConnected && dialog?.contains(last) ? last : dialog)?.focus({ preventScroll: true });
    }), { signal });
    return listeners;
  }), listeners => Effect.sync(() => listeners.abort()));
  return yield* Effect.never;
}));
