import { Command, Component, Head, Mount, UiSchema } from 'effect/ui';
import { BrowserHost, Html, HtmlSubscription } from 'effect/ui/html';
import { Dialog, ToggleGroup } from 'effect/ui/kit';
import { Effect, Schema } from 'effect';
import { ChevronLeft, ChevronRight, ExternalLink, Maximize, Monitor, PencilRuler, Smartphone, X, ZoomIn, ZoomOut, type IconNode } from 'lucide';
import { icon } from '../../ui/icon';
import { applicationRoot, launchApplication } from '../../ui/mount';
import { experiences } from '../experiences.dev';
import { PreviewFrame } from '../review/preview-frame';
import { readReviewCommit } from '../review/queue/client';
import { CameraSchema, gestures, keepFocus, measure } from './gestures';
import { devices, fit, layoutOf, neighbor, reveal, zoomAt, type Box, type Device } from './layout';
import './canvas.css';

const layouts = { phone: layoutOf(experiences, 'phone'), desktop: layoutOf(experiences, 'desktop') };
const tileOf = (device: Device, key: string | null) => layouts[device].tiles.find(tile => tile.key === key) ?? null;
const tileId = (key: string) => `tile-${key}`;
const screenshots = '../.visual-baseline/';
const captureCommand = 'npm run test:visual:baseline -- main';

const DeviceSchema = Schema.Literals(['phone', 'desktop']);
const Size = Schema.Struct({ width: Schema.Finite, height: Schema.Finite });
/** `.visual-baseline/baseline.json`, which scripts/visual-baseline.mjs writes. */
const Capture = Schema.Struct({ ref: Schema.String, sha: Schema.String, createdAt: Schema.String, complete: Schema.Boolean });

const Canvas = Schema.Struct({
  device: DeviceSchema,
  /** Null until the first measurement, when the canvas fits the whole world. */
  camera: Schema.NullOr(CameraSchema),
  view: Schema.NullOr(Size),
  /** The tile that has or last had focus. The viewer shows it while `open` is true. */
  current: Schema.NullOr(Schema.String),
  open: Schema.Boolean,
  /** The space for the live page in the viewer. */
  stage: Schema.NullOr(Size),
  /** Undefined while loading. Null when this checkout has no screenshots. */
  capture: Schema.UndefinedOr(Schema.NullOr(Capture)),
});
type Canvas = typeof Canvas.Type;

const Message = UiSchema.TaggedEnum({
  Resized: { size: Size },
  StageResized: { size: Size },
  CameraRested: { camera: CameraSchema },
  DeviceChanged: { device: DeviceSchema },
  Zoomed: { factor: Schema.Finite },
  ZoomReset: {},
  FitAll: {},
  FitFrame: { name: Schema.String },
  Arrow: { direction: Schema.Literals(['left', 'right', 'up', 'down']) },
  TileFocused: { key: Schema.String },
  TileOpened: { key: Schema.String },
  Stepped: { by: Schema.Literals([-1, 1]) },
  Closed: {},
  CaptureLoaded: { capture: Schema.NullOr(Capture) },
});
type Message = typeof Message.Type;

const locationFields = {
  device: DeviceSchema, preview: Schema.NullOr(Schema.String), camera: Schema.NullOr(CameraSchema),
};

function readCanvas(url: URL) {
  const query = url.searchParams;
  const device: Device = query.get('device') === 'desktop' ? 'desktop' : 'phone';
  const [x, y, zoom] = (query.get('camera') ?? '').split(',').map(Number);
  const camera = { x, y, zoom };
  return {
    device,
    preview: tileOf(device, query.get('preview'))?.key ?? null,
    camera: Schema.is(CameraSchema)(camera) && camera.zoom > 0 ? camera : null,
  };
}

const shareUrl = Command.make('ShareCanvasState', { args: locationFields }, ({ device, preview, camera }) => Effect.sync(() => {
  const query = new URLSearchParams({ device });
  if (preview) query.set('preview', preview);
  if (camera) query.set('camera', [Math.round(camera.x), Math.round(camera.y), camera.zoom.toFixed(4)].join(','));
  history.replaceState(null, '', '?' + query);
  return Component.noop;
}));
const share = ({ device, current, open, camera }: Canvas) => shareUrl.make({ device, preview: open ? current : null, camera });

const focusTile = Command.make('FocusCanvasTile', { args: { key: Schema.String } }, ({ key }) => Effect.sync(() => {
  document.getElementById(tileId(key))?.focus({ preventScroll: true });
  return Component.noop;
}));

// Vite answers a missing file with the launcher page, so a checkout without screenshots fails to decode.
const loadCapture = Command.make('LoadCanvasCapture', {}, () => Effect.tryPromise(async () =>
  Schema.decodeUnknownSync(Capture)(await (await fetch(screenshots + 'baseline.json')).json()),
).pipe(Effect.match({
  onSuccess: capture => Message.CaptureLoaded({ capture }),
  onFailure: () => Message.CaptureLoaded({ capture: null }),
})));

const fitted = (model: Canvas, box: Box): Canvas => model.view ? { ...model, camera: fit(box, model.view) } : model;

function zoomed(model: Canvas, zoom: (current: number) => number): Canvas {
  const { camera, view } = model;
  if (!camera || !view) return model;
  return { ...model, camera: zoomAt(camera, { x: view.width / 2, y: view.height / 2 }, zoom(camera.zoom)) };
}

/** Makes the tile current and moves the camera only when the tile is not in view. */
function revealed(model: Canvas, key: string): Canvas {
  const tile = tileOf(model.device, key);
  if (!tile) return model;
  return { ...model, current: key, camera: model.camera && model.view ? reveal(model.camera, tile, model.view) : model.camera };
}

const frameConfig = {
  path: null, css: '', texts: [], picking: false, link: null, selected: null, selectedAdditional: false,
  selectedPath: null, forced: null, request: null,
};

const captureDate = (capture: typeof Capture.Type) =>
  new Date(capture.createdAt).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });

function captureStatus(capture: Canvas['capture'], commit: string | null) {
  if (capture === undefined) return '';
  if (capture === null) return `No screenshots. Run ${captureCommand}, then reload.`;
  const parts = [`Screenshots: ${capture.sha.slice(0, 7)}, ${captureDate(capture)}`];
  if (!capture.complete) parts.push('incomplete');
  if (commit && commit !== capture.sha) parts.push(`checkout is at ${commit.slice(0, 7)}`);
  return parts.join(' · ');
}

const deviceChoices = [
  { value: 'phone', label: 'Phone (390 px)', icon: Smartphone },
  { value: 'desktop', label: 'Desktop (1440 px)', icon: Monitor },
] as const;

const PreviewCanvas = Html.component({
  name: 'PreviewCanvas',
  props: Schema.Struct({ base: Schema.String, commit: Schema.NullOr(Schema.String), initial: Schema.Struct(locationFields) }),
  model: Canvas,
  message: Message,
}).make({
  init: ($) => {
    const { device, preview, camera } = $.props.initial;
    return $.set({ device, camera, view: null, current: preview, open: preview !== null, stage: null, capture: undefined })
      .run(loadCapture.make({}));
  },
  head: () => [Head.title('Canvas · Big Tech Club')],
  subscriptions: ({ model }) => [
    HtmlSubscription.shortcuts(model.open ? [
      { key: 'ArrowLeft', whileModal: true, message: Message.Stepped({ by: -1 }) },
      { key: 'ArrowRight', whileModal: true, message: Message.Stepped({ by: 1 }) },
    ] : [
      { key: 'ArrowLeft', repeat: true, message: Message.Arrow({ direction: 'left' }) },
      { key: 'ArrowRight', repeat: true, message: Message.Arrow({ direction: 'right' }) },
      { key: 'ArrowUp', repeat: true, message: Message.Arrow({ direction: 'up' }) },
      { key: 'ArrowDown', repeat: true, message: Message.Arrow({ direction: 'down' }) },
      { key: '+', repeat: true, message: Message.Zoomed({ factor: 1.25 }) },
      { key: '=', repeat: true, message: Message.Zoomed({ factor: 1.25 }) },
      { key: '-', repeat: true, message: Message.Zoomed({ factor: 0.8 }) },
      { key: '0', message: Message.ZoomReset() },
      { key: '1', message: Message.FitAll() },
    ]),
  ],
  update: {
    Resized: ($, { size }) => {
      const next = { ...$.model, view: size };
      return next.camera ? $.set(next) : $.set(fitted(next, layouts[next.device].bounds));
    },
    StageResized: ($, { size }) => $.evolve({ stage: size }),
    CameraRested: ($, { camera }) => {
      const next = { ...$.model, camera };
      return $.set(next).run(share(next));
    },
    DeviceChanged: ($, { device }) => {
      const next = fitted({ ...$.model, device }, layouts[device].bounds);
      return $.set(next).run(share(next));
    },
    Zoomed: ($, { factor }) => {
      const next = zoomed($.model, zoom => zoom * factor);
      return $.set(next).run(share(next));
    },
    ZoomReset: ($) => {
      const next = zoomed($.model, () => 1);
      return $.set(next).run(share(next));
    },
    FitAll: ($) => {
      const next = fitted($.model, layouts[$.model.device].bounds);
      return $.set(next).run(share(next));
    },
    FitFrame: ($, { name }) => {
      const frame = layouts[$.model.device].frames.find(frame => frame.name === name);
      if (!frame) return $.model;
      const next = fitted($.model, frame);
      return $.set(next).run(share(next));
    },
    Arrow: ($, { direction }) => {
      const { tiles } = layouts[$.model.device];
      const current = tileOf($.model.device, $.model.current);
      const target = current ? neighbor(tiles, current, direction) : tiles[0];
      return target ? $.run(focusTile.make({ key: target.key })) : $.model;
    },
    TileFocused: ($, { key }) => {
      const next = revealed($.model, key);
      return $.set(next).run(share(next));
    },
    TileOpened: ($, { key }) => {
      const next = { ...$.model, current: key, open: true };
      return $.set(next).run(share(next));
    },
    Stepped: ($, { by }) => {
      const { tiles } = layouts[$.model.device];
      const target = tiles[tiles.findIndex(tile => tile.key === $.model.current) + by];
      if (!target) return $.model;
      const next = revealed($.model, target.key);
      return $.set(next).run(share(next));
    },
    Closed: ($) => {
      const next = { ...$.model, open: false };
      return $.set(next).run(share(next));
    },
    CaptureLoaded: ($, { capture }) => $.evolve({ capture }),
  },
  view: (h, model) => {
    const { device, camera, capture, current, open, stage } = model;
    const { frames, tiles, bounds } = layouts[device];
    const page = devices[device];
    const tile = tileOf(device, current);
    const position = tiles.findIndex(entry => entry.key === current);
    const iconButton = (label: string, node: IconNode, message: Message, disabled = false) =>
      h.button.class('icon-button').attrs({ type: 'button', 'aria-label': label, title: label }).disabled(disabled)
        .on('click', message).children(icon(h, node, { size: 16 }));
    const iconLink = (label: string, node: IconNode, href: string, external = false) =>
      h.a.class('icon-button').attrs({
        href, 'aria-label': label, title: label, target: external ? '_blank' : undefined, rel: external ? 'noreferrer' : undefined,
      }).children(icon(h, node, { size: 16 }));
    const place = (box: { x: number; y: number }) => ({ left: `${box.x}px`, top: `${box.y}px` });
    const scale = stage ? Math.min(1, stage.width / page.width, stage.height / page.height) : 0;

    return Dialog(h, {
      props: { open: open && tile !== null },
      onEmit: { RequestedOpen: () => undefined, RequestedClose: () => Message.Closed(), Settled: () => undefined },
      view: dialog => h.div.class('canvas-page').children(
        h.header.class('canvas-bar').children(
          h.a.attr('href', '../').children('Workspace'), h.h1('Canvas'),
          h.p.class('capture').attr('role', 'status').children(captureStatus(capture, h.props.commit)),
          ToggleGroup(h, {
            key: 'device',
            props: { value: [device], items: deviceChoices.map(({ value }) => ({ value, disabled: false })) },
            onEmit: ({ value }) => {
              const choice = deviceChoices.find(choice => choice.value === value[0]);
              return choice && Message.DeviceChanged({ device: choice.value });
            },
            view: group => group.root(h.div.class('tools').attr('aria-label', 'Page width')).children(
              deviceChoices.map(choice => group.item({
                element: h.button.class('icon-button').attrs({ 'aria-label': choice.label, title: choice.label }), value: choice.value,
              }).children(icon(h, choice.icon, { size: 16 }))),
            ),
          }),
          h.div.class('tools').attrs({ role: 'group', 'aria-label': 'Zoom' }).children(
            iconButton('Zoom out (-)', ZoomOut, Message.Zoomed({ factor: 0.8 })),
            h.button.class('zoom').attrs({ type: 'button', title: 'Zoom to 100% (0)' }).on('click', Message.ZoomReset())
              .children(`${Math.round((camera?.zoom ?? 1) * 100)}%`),
            iconButton('Zoom in (+)', ZoomIn, Message.Zoomed({ factor: 1.25 })),
            iconButton('Fit all (1)', Maximize, Message.FitAll()),
          ),
        ),
        h.main.class('canvas-measure').onMount(measure().pipe(Mount.map(size => Message.Resized({ size })))).children(
          h.div.class('canvas-view').onMount(gestures({ camera }).pipe(Mount.map(camera => Message.CameraRested({ camera })))).children(
            h.div.class('world').style({ width: `${bounds.width}px`, height: `${bounds.height}px` }).children(
              frames.map(frame => h.div.key(frame.name).class('canvas-frame')
                .style({ ...place(frame), width: `${frame.width}px`, height: `${frame.height}px` })),
              frames.flatMap(frame => [
                h.h2.key(`${frame.name}:title`).class('frame-title').style({ ...place({ x: frame.x + 48, y: 24 }), width: `${frame.width - 96}px` }).children(
                  h.button.attrs({ type: 'button', title: `Zoom to ${frame.name}` })
                    .on('click', Message.FitFrame({ name: frame.name })).children(frame.name),
                ),
                ...frame.rows.flatMap(row => [
                  h.h3.key(`${frame.name}:${row.name}`).class('row-title').style({ ...place(row), width: `${frame.width - 96}px` }).children(row.name),
                  ...row.tiles.map(entry => {
                    const button = h.button.key(entry.key).class('tile').attrs({
                      id: tileId(entry.key), type: 'button', 'aria-label': `${entry.app}, ${entry.variant}: ${entry.label}`,
                      'data-current': entry.key === current ? '' : undefined, 'data-loaded': capture === undefined ? undefined : '',
                    }).style({ ...place(entry), width: `${entry.width}px`, height: `${entry.height}px` })
                      .on('focus', Message.TileFocused({ key: entry.key }))
                      .on('click', Message.TileOpened({ key: entry.key }));
                    return (entry.key === current ? dialog.finalFocus(button) : button).children(
                      capture && h.img.attrs({ src: `${screenshots}${device}/${entry.key}.png`, alt: '', draggable: 'false' }),
                      h.span.class('tile-label').children(entry.label),
                    );
                  }),
                ]),
              ]),
            ),
          ),
        ),
        dialog.portal(h.div)?.children(
          dialog.backdrop(h.div.class('viewer-backdrop')),
          dialog.popup(h.div.class('viewer').attr('data-device', device)).children(
            tile && [
              h.header(
                h.div(dialog.title(h.h2).children(tile.label), h.p(`${tile.app} · ${tile.variant}`)),
                h.div.class('tools').children(
                  iconButton('Previous preview (←)', ChevronLeft, Message.Stepped({ by: -1 }), position <= 0),
                  iconButton('Next preview (→)', ChevronRight, Message.Stepped({ by: 1 }), position === tiles.length - 1),
                  tile.review && iconLink('Review on the board', PencilRuler, tile.review),
                  iconLink('Open in tab', ExternalLink, new URL(tile.href, h.props.base).href, true),
                  dialog.close(h.button.class('icon-button').attrs({ 'aria-label': 'Close', title: 'Close (Escape)' }))
                    .children(icon(h, X, { size: 16 })),
                ),
              ),
              h.div.class('stage').onMount(measure().pipe(Mount.map(size => Message.StageResized({ size })))).children(
                stage && h.div.class('stage-page').onMount(keepFocus()).style({ width: `${page.width * scale}px`, height: `${page.height * scale}px` }).children(
                  PreviewFrame(h, {
                    key: `${device}:${tile.key}`,
                    props: {
                      title: `${tile.variant}, ${tile.label} at ${page.width} px`, src: new URL(tile.href, h.props.base).href,
                      width: page.width, height: page.height, scale, inert: false, config: frameConfig,
                    },
                    onEmit: () => undefined,
                  }),
                ),
              ),
            ],
          ),
        ),
      ),
    });
  },
});

const url = new URL(window.location.href);
void launchApplication(BrowserHost.mount(PreviewCanvas, {
  base: url.origin + '/', commit: readReviewCommit(document), initial: readCanvas(url),
}, applicationRoot()), import.meta.hot);

if (import.meta.hot) import.meta.hot.accept();
