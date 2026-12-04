import { Command, Component, Head, Mount, Subscription } from 'effect/ui';
import { BrowserHost, Html, HtmlSubscription } from 'effect/ui/html';
import { Effect, Layer, Queue, Schema, Stream } from 'effect';
import { Monitor, Smartphone, Tablet, X } from 'lucide';
import { icon } from '../../ui/icon';
import { applicationRoot, launchApplication } from '../../ui/mount';
import { Message } from './board-message';
import {
  Board, Width, activeGroups, appFor, apps, clearSelection, currentAction, defaultScope, findChange, focusFor, frameUrl,
  addLinked, initialGroupIds, keepFocused, locationFields, navigate, readBoard, restyled, routeFocus, select, targetsOf, toggleLinked, valuesFor,
  type Selected,
} from './board-state';
import {
  Change, changeKey, changesCss, loadChanges, saveChanges, textDrafts, textGroups, textScope, upsertChange,
} from './change-set';
import { changesView } from './changes-view';
import { editInput } from './edits';
import { iconChoices, tip } from './controls/controls';
import { inspector } from './inspector';
import { designFor, inspectorDesigns, type InspectorId } from './inspectors';
import { layeredInspector } from './inspectors/layered/inspector';
import { PreviewFrame } from './preview-frame';
import { selectorFor } from './selection';
import { batchStatus, closedBatchStatuses, currentRequest, editBatchOf, QueueCommand, reopenRequest, retireClosed, snapshot, unsubmitted } from './queue/board-command';
import { readReviewCommit, sendQueueOperation } from './queue/client';
import { BatchRecord, CandidateView, Commit, Reference, TextEdit, TextOption, changeKind, queueChangedEvent, type QueueView } from './queue/protocol';
import './board.css';

const heights = { 390: 844, 768: 1024, 1280: 800 };
const widthDevices = {
  390: { name: 'Phone', icon: Smartphone },
  768: { name: 'Tablet', icon: Tablet },
  1280: { name: 'Desktop', icon: Monitor },
};
const widthChoices = Width.literals.map(width => {
  const { name, icon } = widthDevices[width];
  return { width, value: String(width), label: `${name} (${width} px)`, icon };
});

const shareUrl = Command.make('ShareBoardState', { args: locationFields }, ({ app, variants, width, path, scenario, inspector, layer }) =>
  Effect.sync(() => {
    const query = new URLSearchParams({ app, variants: variants.join(','), width: String(width), path });
    if (scenario) query.set('scenario', scenario);
    if (inspector !== 'fields') query.set('inspector', inspector);
    if (designFor(inspector).layers.length) query.set('layer', String(layer));
    history.replaceState(null, '', '?' + query);
    return Component.noop;
  }),
);

const persist = Command.make('SaveReviewChanges', {
  args: { changes: Schema.Array(Change), status: Schema.optionalKey(Schema.String) },
}, ({ changes, status }) => Effect.sync(() => {
  saveChanges(changes);
  return status ? Message.Status({ status }) : Component.noop;
}));

const recordChanges = Command.make('RecordReviewChanges', { args: { changes: Schema.Array(Change), request: Schema.Boolean } }, ({ changes, request }) =>
  Effect.sync(() => {
    const updatedAt = new Date().toISOString();
    return Message.ChangesCommitted({ changes: changes.map(change => ({ ...change, id: crypto.randomUUID(), updatedAt })), request });
  }),
);

/** The queue sets for unsubmitted changes: one set per variant, or a status that explains why none can go. */
function submissionOf(model: Board, entries: readonly Change[]) {
  const queue = model.queue!;
  const changes = entries.map(snapshot);
  if (changes.some(change => !change)) return { status: 'A change has no source commit. Select its element again, then submit.', sets: [] };
  const drafts = changes.filter(change => change !== null);
  // One request per variant and kind (text, style, note), so that each request has one procedure and one write scope.
  const keys = [...new Set(drafts.map(change => JSON.stringify([change.variant, changeKind(change)])))];
  const sets = keys.map(key => {
    const set = drafts.filter(change => JSON.stringify([change.variant, changeKind(change)]) === key);
    return { changes: set, existing: currentRequest(queue.requests, set) };
  });
  return { status: sets.length > 1 ? 'Submitting requests…' : 'Submitting request…', sets };
}

/** The unsent notes to the selected elements, in any scope. Style and text drafts are edits: Save writes them. */
function elementDrafts(model: Board) {
  const targets = targetsOf(model);
  return unsubmitted(model.changes, model.queue).filter(change => changeKind(change) === 'note' && change.app === model.app && targets.some(({ variant, identity }) =>
    change.variant === variant && change.element.anchor === identity.anchor && change.element.path === identity.path
    && (change.scope.instances === 'all' || change.element.reviewKey === identity.reviewKey)));
}

/** The text changes for the selected elements: one per selected variant. */
function textChanges(model: Board, text: string) {
  return targetsOf(model).flatMap(target => target.ownText === null ? [] : [newChange(model, target, {
    text: { before: target.ownText, after: text },
  })]);
}

/** The selection's text draft for each newly linked variant, so that the Text field value applies to every selected variant. */
function linkedText(before: Board, next: Board) {
  const draft = next.selected && findChange(next, next.selected, next.scope, '#text');
  if (!draft?.text) return [];
  return next.linked.filter(target => !before.linked.some(entry => entry.variant === target.variant) && target.ownText !== null)
    .map(target => newChange(next, target, { text: { before: target.ownText!, after: draft.text!.after } }));
}

const failure = (error: { cause?: unknown }) => error.cause instanceof Error ? error.cause.message : 'The local queue is unavailable.';

const planText = Command.make('PlanReviewText', {
  args: { key: Schema.String, app: Schema.String, variants: Schema.NonEmptyArray(Schema.String), before: Schema.String },
}, ({ key, app, variants, before }) =>
  Effect.tryPromise(async () => Schema.decodeUnknownSync(Schema.Array(TextOption))(
    await sendQueueOperation(window.location.origin, { type: 'planText', app, variants, before }),
  )).pipe(Effect.match({
    onSuccess: options => Message.TextPlanned({ key, options, error: null }),
    onFailure: error => Message.TextPlanned({ key, options: [], error: failure(error) }),
  })));

/** Starts the batch's candidate preview. The queue answers when the preview serves pages. */
const openCandidate = Command.make('OpenReviewCandidate', { args: { ref: Reference } }, ({ ref }) =>
  Effect.tryPromise(async () => Schema.decodeUnknownSync(CandidateView)(
    await sendQueueOperation(window.location.origin, { type: 'openCandidate', ref }),
  )).pipe(Effect.match({
    onSuccess: view => Message.CompareOpened({ ref, candidate: view.candidate, path: view.path }),
    onFailure: error => Message.CompareFailed({ ref, error: failure(error) }),
  })));

/** Stops the candidate preview. A failure leaves it to stop with the next one or with the dev server. */
/** Shows a row's done state for two seconds, then removes the row. */
const finishRow = Command.make('FinishReviewRow', { args: { key: Schema.String } }, ({ key }) =>
  Effect.sleep('2 seconds').pipe(Effect.as(Message.RowFinished({ key }))));

/** Rows whose work was committed since the previous queue view: the Edits row, and agent batches. */
function newlyCommitted(app: string, before: QueueView | null, after: QueueView) {
  if (!before) return [];
  const wasOpen = (batch: BatchRecord) => !before.batches.some(old => old.id === batch.id && old.status === 'integrated');
  const edits = editBatchOf(after, app);
  return [
    ...(edits?.status === 'integrated' && wasOpen(edits) ? ['edits'] : []),
    ...after.batches.filter(batch => batch.kind === 'agent' && batch.input.app === app && batch.status === 'integrated'
      && before.batches.some(old => old.id === batch.id && old.status !== 'integrated')).map(batch => batch.id),
  ];
}

/** An agent batch that became ready since the previous queue view. */
const newlyReady = (app: string, before: QueueView | null, after: QueueView) => before ? after.batches.find(batch =>
  batch.kind === 'agent' && batch.input.app === app && batch.status === 'candidate'
  && before.batches.some(old => old.id === batch.id && old.status !== 'candidate')) ?? null : null;

const closeCandidate = Command.make('CloseReviewCandidate', {}, () =>
  Effect.tryPromise(() => sendQueueOperation(window.location.origin, { type: 'closeCandidate' })).pipe(Effect.match({
    onSuccess: () => Component.noop,
    onFailure: () => Component.noop,
  })));

/**
 * Ends the comparison when its batch closes, or gets a new revision or candidate. A comparison of an agent's
 * worktree (no candidate yet) switches to the frozen candidate when the agent reports.
 */
function keepCompare(model: Board) {
  const { compare } = model;
  if (!compare || !model.queue) return { model, commands: [] };
  const batch = model.queue.batches.find(batch => batch.id === compare.ref.id);
  if (batch && batch.revision === compare.ref.revision && !closedBatchStatuses.includes(batch.status)) {
    if (compare.candidate === null ? batch.status === 'claimed' : batch.candidate === compare.candidate) return { model, commands: [] };
    if (compare.candidate === null && batch.candidate !== null && batch.status !== 'queued') {
      return { model: { ...model, compare: { ...compare, candidate: batch.candidate, path: null, error: null } }, commands: [openCandidate.make({ ref: compare.ref })] };
    }
  }
  return { model: { ...model, compare: null }, commands: [closeCandidate.make({})] };
}

/** Asks the queue for the plan of each text group that has none yet. Returns the model with those plans pending. */
function withPlans(model: Board) {
  const groups = textGroups(unsubmitted(model.changes, model.queue), model.app).filter(group => !(group.plan in model.textPlans));
  if (!groups.length) return { model, commands: [] };
  const textPlans = { ...model.textPlans };
  for (const group of groups) textPlans[group.plan] = { options: null, error: null, choice: null };
  const commands = groups.map(group => planText.make({
    key: group.plan, app: model.app, variants: group.variants as [string, ...string[]], before: group.before,
  }));
  return { model: { ...model, textPlans }, commands };
}

const measure = Mount.makeStream('MeasureReviewFrames', {}, (node: HTMLDivElement) =>
  Stream.callback<number>(queue => Effect.acquireRelease(
    Effect.sync(() => {
      const observer = new ResizeObserver(([entry]) => Queue.offerUnsafe(queue, entry.contentRect.width));
      observer.observe(node);
      return observer;
    }),
    observer => Effect.sync(() => observer.disconnect()),
  )),
);

const waitingStatuses = new Set(['queued', 'claimed', 'accepting', 'prepared']);
const waiting = (model: Board) => model.queue?.batches.some(batch => waitingStatuses.has(batch.status)) ?? false;

function locationOf({ app, variants, width, path, scenario, inspector, layer }: Board) {
  return { app, variants, width, path, scenario, inspector, layer };
}

function updateLocation(model: Board) {
  return shareUrl.make(locationOf(model));
}

function newChange(model: Board, target: Selected, change: Partial<Pick<Change, 'style' | 'text' | 'note'>>): Change {
  const { identity, rules, routeId, path, url, scenario, viewport, theme, sourceCommit, text, source, state, variant, action } = target;
  return {
    id: '', updatedAt: '', app: model.app, variant,
    variantName: appFor(model.app).groups.find(group => group.id === variant)?.name ?? variant,
    routeId, path, url, scenario, viewport, theme,
    ...(sourceCommit ? { sourceCommit } : {}),
    element: { ...identity, selector: selectorFor(identity, model.scope.instances), rule: rules[model.scope.instances], text, source, state },
    scope: change.text ? textScope(model.scope) : model.scope,
    action,
    style: null, text: null, note: null,
    ...change,
  };
}

// Development chrome for the inspector design exercise. It is not part of any inspector design.
function designSwitch(h: Html.H<Message>, model: Board) {
  const design = designFor(model.inspector);
  const lastLayer = (id: InspectorId) => Math.max(designFor(id).layers.length - 1, 0);
  return h.div.class('design-switch').children(
    h.label('Panel design', h.select.attr('aria-label', 'Panel design').value(model.inspector).on('change', ({ value }) => {
      const id = inspectorDesigns.find(entry => entry.id === value)?.id ?? 'fields';
      return Message.InspectorChanged({ inspector: id, layer: lastLayer(id) });
    }).children(inspectorDesigns.map(entry => h.option.attr('value', entry.id).children(entry.name)))),
    design.layers.length > 0 && [
      h.label('Layer', h.select.attr('aria-label', 'Layer').value(String(model.layer)).on('change', ({ value }) =>
        Message.InspectorChanged({ inspector: model.inspector, layer: Number(value) }),
      ).children(design.layers.map((layer, index) => h.option.attrs({ value: String(index), title: layer.question }).children(`${index} · ${layer.name}`)))),
    ],
  );
}

type Compare = NonNullable<Board['compare']>;

/**
 * The accepted base and the batch's candidate of one variant, side by side, both with the open edits. Each pane has its own
 * source: the board's dev server, and the candidate's dev server behind `compare.path`. Navigation in either pane
 * moves the board's path, so both panes show the same page.
 */
function comparePanes(h: Html.H<Message>, model: Board, compare: Compare, size: { base: string; width: number; height: number; scale: number }) {
  const { base: origin, width, height, scale } = size;
  const groups = appFor(model.app).groups;
  const group = groups.find(entry => entry.id === compare.variant) ?? groups[0];
  const path = !group.routeAt || group.routeAt(model.path) !== undefined ? model.path : '/';
  // Both panes show the open edits, so the only difference between them is the agent's change.
  const config = {
    path, css: changesCss(model.changes.filter(change => change.app === model.app && change.variant === group.id)),
    texts: textDrafts(model.changes, model.app, group.id), picking: false, link: null, selected: null, selectedAdditional: false, selectedPath: null, forced: null, request: null,
  };
  const pane = (side: 'base' | 'candidate', label: string, base: string | null, commit: string | null) => {
    const src = base && frameUrl(base, group.entry, model.scenario, path);
    return h.figure.key(side).class('frame').children(
      h.figcaption(
        h.strong(group.name, h.span.class('standby-tag').children(' · ' + label)),
        src && h.a.attrs({ href: src, target: '_blank', rel: 'noreferrer' }).children('Open in tab'),
      ),
      h.div.class('frame-viewport').style({ width: `${width * scale}px`, height: `${height * scale}px` }).children(
        src ? PreviewFrame(h, {
          key: `${side}:${group.id}:${width}:${model.scenario}:${commit ?? ''}`,
          props: { title: `${group.name} ${label} at ${width} px`, src, width, height, scale, inert: false, config },
          onEmit: event => Message.CompareFrame({ variant: group.id, event }),
        }) : h.p.class('compare-status').attr('role', 'status').children(compare.error ?? 'Starting the candidate preview…'),
      ),
    );
  };
  return [
    h.div.class('compare-bar').attrs({ role: 'group', 'aria-label': 'Compare' }).children(
      h.label('Variant', h.select.value(group.id).on('change', ({ value }) => Message.CompareVariantChosen({ variant: value }))
        .children(groups.map(entry => h.option.attr('value', entry.id).children(entry.name)))),
      tip({ h, model }, 'compare:close', 'Close comparison', tooltip => tooltip.trigger(h.button.class('icon-button').attrs({
        type: 'button', 'aria-label': 'Close comparison',
      })).on('click', Message.CompareClosed()).children(icon(h, X, { size: 16 }))),
    ),
    pane('base', 'current', origin, model.viewedCommit),
    pane('candidate', 'agent result', compare.path && origin + compare.path.slice(1), compare.candidate),
  ];
}

const ReviewBoard = Html.component({
  name: 'ReviewBoard',
  props: Schema.Struct({
    base: Schema.String,
    initial: Schema.Struct(locationFields),
    changes: Schema.Array(Change),
    openedCommit: Schema.NullOr(Commit),
  }),
  model: Board,
  message: Message,
}).make({
  init: ($) => {
    const initial: Board = {
      ...$.props.initial,
      lead: null, lastShared: $.props.initial.path, missing: [], picking: false, selected: null, linked: [],
      scope: defaultScope, linkAll: false, linkToken: 0, unlinkable: [], textPlans: {}, changes: $.props.changes, showChanges: true, note: '', status: '',
      columnWidth: 0, request: null, requestToken: 0, hint: null, queue: null, queueBusy: true, saving: false, finished: [], accepting: [],
      compare: null, viewedCommit: $.props.openedCommit,
    };
    const planned = withPlans(initial);
    return $.set(planned.model).run(updateLocation(initial),
      QueueCommand.make({ action: { type: 'history' } }), ...planned.commands);
  },
  head: () => [Head.title('Review board · Big Tech Club')],
  subscriptions: ({ model }) => [
    HtmlSubscription.onCustomEvent(queueChangedEvent, () => Message.QueueChanged()),
    // The dev server's event needs a live hot-update connection. A preview tab can lose it, for example after a server
    // restart without a page reload. So while a batch waits for an agent or a check, the board also asks every 3 s.
    waiting(model) && Subscription.make('PollReviewQueue', Stream.tick('3 seconds').pipe(Stream.as(Message.QueueChanged()))),
    // Cmd+Shift+C (Ctrl+Shift+C) toggles Select element, as in browser developer tools. Escape ends it.
    HtmlSubscription.shortcuts([
      { key: 'c', mod: true, shift: true, whileTyping: true, message: Message.PickingToggled() },
      { key: 'C', mod: true, shift: true, whileTyping: true, message: Message.PickingToggled() },
      ...(model.picking ? [{ key: 'Escape', whileTyping: true, message: Message.PickingEnded() }]
        : model.selected ? [{ key: 'Escape', message: Message.ClearedSelection() }] : []),
    ]),
  ],
  update: {
    Resized: ($, { width }) => $.evolve({ columnWidth: width }),
    AppChanged: ($, { app }) => {
      const next = {
        ...clearSelection($.model), app, variants: initialGroupIds(appFor(app)),
        path: '/', lastShared: '/', scenario: '', lead: null, missing: [],
      };
      return $.set(next).run(updateLocation(next));
    },
    VariantToggled: ($, { id, enabled }) => {
      const variants = appFor($.model.app).groups.map(group => group.id)
        .filter(variant => variant === id ? enabled : $.model.variants.includes(variant));
      const next = { ...clearSelection($.model), variants, missing: $.model.missing.filter(variant => variants.includes(variant)) };
      return $.set(next).run(updateLocation(next));
    },
    WidthChanged: ($, { width }) => {
      const next = { ...clearSelection($.model), width, missing: [] };
      return $.set(next).run(updateLocation(next));
    },
    StartedPreview: ($, { url: href }) => {
      if (!href) return $.model;
      const url = new URL(href, $.props.base);
      const scenario = url.searchParams.get('scenario') ?? '';
      const next = navigate({ ...clearSelection($.model), scenario, missing: [] }, url.hash.slice(1) || '/', null);
      return $.set(next).run(updateLocation(next));
    },
    WentTo: ($, { path }) => {
      const next = navigate($.model, path, null);
      return $.set(next).run(updateLocation(next));
    },
    PickingToggled: ($) => $.evolve({ picking: !$.model.picking }),
    PickingEnded: ($) => $.evolve({ picking: false }),
    InspectorChanged: ($, { inspector, layer }) => {
      const next = { ...$.model, inspector, layer };
      return $.set(next).run(updateLocation(next));
    },
    Frame: ($, { variant, event }) => {
      const model = $.model;
      if (!model.variants.includes(variant)) return model;
      switch (event._tag) {
        case 'Navigated': {
          if (!focusFor(model).includes(variant)) return model;
          const next = navigate(model, event.path, variant);
          return $.set(next).run(updateLocation(next));
        }
        case 'MissingChanged': {
          if (event.missing === model.missing.includes(variant)) return model;
          const next = { ...model, missing: event.missing ? [...model.missing, variant] : model.missing.filter(id => id !== variant) };
          return keepFocused(next, focusFor(next));
        }
        case 'Selected': {
          if (event.requestToken !== null && model.request?.token !== event.requestToken) return model;
          return select(model, variant, event.selection, model.request?.scope ?? undefined);
        }
        case 'SelectionMissing':
          return model.request?.token === event.requestToken
            ? $.evolve({ request: null, status: 'The element of this change is not on the page. The source may have changed.' })
            : model;
        case 'LinkClicked': {
          const next = toggleLinked(model, variant, event.selection);
          const changes = linkedText(model, next);
          return changes.length ? $.set(next).run(recordChanges.make({ changes, request: false })) : next;
        }
        case 'Linked': {
          if (!model.linkAll || event.token !== model.linkToken || !event.selection) return model;
          const next = addLinked(model, variant, event.selection);
          const changes = linkedText(model, next);
          return changes.length ? $.set(next).run(recordChanges.make({ changes, request: false })) : next;
        }
        case 'LinkAvailable': {
          if (event.token !== model.linkToken) return model;
          const unlinkable = model.unlinkable.filter(id => id !== variant);
          return $.evolve({ unlinkable: event.available ? unlinkable : [...unlinkable, variant] });
        }
        case 'PickingKey':
          if (event.cancel && !model.picking) return clearSelection(model);
          return $.evolve({ picking: event.cancel ? false : !model.picking });
        case 'Restyled':
          return restyled(model, variant, event.selection);
        case 'ActionMissing':
          return model.request?.token === event.requestToken
            ? $.evolve({ request: null, status: `The ${event.label} of this change could not be opened. The page may have changed.` })
            : model;
      }
    },
    ChoseAncestor: ($, { selector }) => {
      if (!$.model.selected) return $.model;
      const token = $.model.requestToken + 1;
      return $.evolve({ selected: null, linked: [], requestToken: token, request: {
        variant: $.model.selected.variant, selector, token, scroll: false, scope: null, action: null,
      } });
    },
    ClearedSelection: ($) => clearSelection($.model),
    ScopeChanged: ($, { scope }) => $.evolve({ scope }),
    PropertyChanged: ($, { property, value }) => $.run(recordChanges.make({
      changes: targetsOf($.model).map(target => newChange($.model, target, {
        style: { property, before: valuesFor(target, $.model.scope).before[property], after: value.trim() },
      })),
      request: false,
    })),
    StylesChanged: ($, { styles }) => $.run(recordChanges.make({
      changes: targetsOf($.model).flatMap(target => {
        const { before } = valuesFor(target, $.model.scope);
        return styles.map(({ property, value }) => newChange($.model, target, { style: { property, before: before[property], after: value.trim() } }));
      }),
      request: false,
    })),
    HintOpened: ($, { id }) => $.evolve({ hint: id }),
    HintClosed: ($, { id }) => $.model.hint === id ? $.evolve({ hint: null }) : $.model,
    NoteEdited: ($, { note }) => $.evolve({ note }),
    // Each saved note is a new row. The box clears for the next note.
    NoteSaved: ($) => {
      const note = $.model.note.trim();
      if (!note) return $.model;
      const changes = targetsOf($.model).map(target => newChange($.model, target, { note }));
      return $.evolve({ note: '', status: '' }).run(recordChanges.make({ changes, request: false }));
    },
    RequestChange: ($) => {
      const { selected, queue, queueBusy } = $.model;
      if (!selected || !queue || queueBusy) return $.model;
      const note = $.model.note.trim();
      if (note) {
        const changes = targetsOf($.model).map(target => newChange($.model, target, { note }));
        return $.evolve({ note: '', status: '' }).run(recordChanges.make({ changes, request: true }));
      }
      const entries = elementDrafts($.model);
      if (!entries.length) return $.evolve({ status: 'Nothing to request yet. Write a note or change a value first.' });
      const { status, sets } = submissionOf($.model, entries);
      if (!sets.length) return $.evolve({ status });
      return $.evolve({ queueBusy: true, status }).run(QueueCommand.make({ action: { type: 'submit', baseCommit: queue.commit, sets } }));
    },
    ChangesCommitted: ($, { changes: committed, request }) => {
      const changes = committed.reduce((list, change) => {
        const remove = change.style ? !change.style.after || change.style.after === change.style.before
          : change.text ? change.text.after === change.text.before : !change.note;
        return remove ? list.filter(entry => changeKey(entry) !== changeKey(change)) : upsertChange(list, change);
      }, $.model.changes);
      const change = committed[0];
      if (!change) return $.model;
      const queue = $.model.queue;
      if (request && queue && !$.model.queueBusy) {
        const next = { ...$.model, changes };
        const { status, sets } = submissionOf(next, elementDrafts(next));
        if (!sets.length) return $.set({ ...next, status }).run(persist.make({ changes }));
        return $.set({ ...next, queueBusy: true, status }).run(
          persist.make({ changes }),
          QueueCommand.make({ action: { type: 'submit', baseCommit: queue.commit, sets } }),
        );
      }
      const status = change.style || change.text ? undefined : change.note ? 'Note saved.' : 'Note removed.';
      const planned = withPlans({ ...$.model, changes });
      return $.set(planned.model).run(persist.make(status ? { changes, status } : { changes }), ...planned.commands);
    },
    TextEdited: ($, { text }) => $.model.selected?.ownText == null ? $.model
      : $.run(recordChanges.make({ changes: textChanges($.model, text), request: false })),
    VariantsChosen: ($, { all }) => all
      ? $.evolve({ linkAll: true, linkToken: $.model.linkToken + 1 })
      : $.evolve({ linkAll: false, linked: [] }),
    TextPlanned: ($, { key, options, error }) => key in $.model.textPlans
      ? $.evolve({ textPlans: { ...$.model.textPlans, [key]: { options, error, choice: null } } })
      : $.model,
    TextHandlingChosen: ($, { key, handling }) => {
      const plan = $.model.textPlans[key];
      return plan ? $.evolve({ textPlans: { ...$.model.textPlans, [key]: { ...plan, choice: handling } } }) : $.model;
    },
    SaveEdits: ($) => {
      if ($.model.saving || !$.model.queue) return $.model;
      const input = editInput($.model);
      if (typeof input === 'string') return $.evolve({ status: input });
      return $.evolve({ saving: true, status: '' }).run(QueueCommand.make({ action: { type: 'saveEdits', input } }));
    },
    SendDrafts: ($, { ids }) => {
      if ($.model.queueBusy || !$.model.queue) return $.model;
      const entries = $.model.changes.filter(change => ids.includes(change.id));
      const { status, sets } = submissionOf($.model, entries);
      if (!sets.length) return $.evolve({ status });
      return $.evolve({ queueBusy: true, status })
        .run(QueueCommand.make({ action: { type: 'submit', baseCommit: $.model.queue.commit, sets } }));
    },
    RemoveMany: ($, { ids }) => {
      const planned = withPlans({ ...$.model, changes: $.model.changes.filter(change => !ids.includes(change.id)) });
      return $.set(planned.model).run(persist.make({ changes: planned.model.changes }), ...planned.commands);
    },
    CompareBatch: ($, { ref, candidate, variant }) =>
      $.evolve({ compare: { ref, candidate, variant, path: null, error: null }, picking: false }).run(openCandidate.make({ ref })),
    CompareOpened: ($, { ref, candidate, path }) => {
      const { compare } = $.model;
      if (compare?.ref.id !== ref.id || compare.ref.revision !== ref.revision || compare.candidate !== candidate) return $.model;
      return $.evolve({ compare: { ...compare, path, error: null } });
    },
    CompareFailed: ($, { ref, error }) => {
      const { compare } = $.model;
      if (compare?.ref.id !== ref.id || compare.ref.revision !== ref.revision) return $.model;
      return $.evolve({ compare: { ...compare, error } });
    },
    // A compare pane only navigates: it has no selection, links, or drafts.
    CompareFrame: ($, { variant, event }) => {
      if (event._tag !== 'Navigated') return $.model;
      const next = navigate($.model, event.path, variant);
      return $.set(next).run(updateLocation(next));
    },
    CompareVariantChosen: ($, { variant }) => $.model.compare ? $.evolve({ compare: { ...$.model.compare, variant } }) : $.model,
    CompareClosed: ($) => $.evolve({ compare: null }).run(closeCandidate.make({})),
    BatchAction: ($, { action, ref, candidate }) => $.model.queueBusy ? $.model
      : $.evolve({ queueBusy: true, status: '', accepting: action === 'verify' ? [ref.id] : [] })
        .run(QueueCommand.make({ action: { type: `${action}Batch`, ref, candidate } })),
    ShowChanges: ($, { show }) => $.evolve({ showChanges: show }),
    Reveal: ($, { change }) => {
      const model = $.model;
      const variants = appFor(model.app).groups.map(group => group.id).filter(id => id === change.variant || model.variants.includes(id));
      const width = Width.literals.find(width => width === change.viewport.width) ?? model.width;
      const token = model.requestToken + 1;
      const next = navigate({
        ...clearSelection(model), variants, width, scenario: change.scenario ?? '',
        requestToken: token, request: {
          variant: change.variant, selector: change.element.selector, token, scroll: true, scope: change.scope,
          action: currentAction(model.app, change.variant, change.action),
        },
      }, change.path, change.variant);
      return $.set(next).run(updateLocation(next));
    },
    Remove: ($, { id }) => {
      const planned = withPlans({ ...$.model, changes: $.model.changes.filter(change => change.id !== id) });
      return $.set(planned.model).run(persist.make({ changes: planned.model.changes }), ...planned.commands);
    },
    AuthorizeProposal: ($, { request }) => $.model.queueBusy ? $.model : $.evolve({ queueBusy: true, status: '' })
      .run(QueueCommand.make({ action: { type: 'authorize', request } })),
    QueueChanged: ($) => $.run(QueueCommand.make({ action: { type: 'sync' } })),
    RequestSharedChange: ($, { ref }) => {
      const { queue } = $.model;
      const batch = queue?.batches.find(batch => batch.id === ref.id && batch.revision === ref.revision);
      const request = batch?.kind === 'agent' && queue?.requests.find(request =>
        request.id === batch.input.requests[0].id && request.revision === batch.input.requests[0].revision);
      if ($.model.queueBusy || !queue || !batch || !request) return $.model;
      return $.evolve({ queueBusy: true, status: '' }).run(QueueCommand.make({
        action: { type: 'shared', baseCommit: queue.commit, request, reason: batch.reason ?? 'The change needs a shared file.' },
      }));
    },
    QueueUpdated: ($, { queue, status, place }) => {
      // The dev server serves the checkout's current files, so reloaded previews show queue.commit.
      // A new commit can move a text, so the text plans are asked again.
      const textPlans = queue.commit === $.model.queue?.commit ? $.model.textPlans : {};
      // A committed row shows its done state for a moment. The Edits row keeps its drafts until then.
      const done = newlyCommitted($.model.app, $.model.queue, queue).filter(key => !$.model.finished.includes(key));
      const finished = [...$.model.finished, ...done];
      const changes = finished.includes('edits') ? $.model.changes : retireClosed($.model.changes, queue);
      const base = { ...$.model, queue, changes, viewedCommit: queue.commit, textPlans, finished };
      const next = place === 'sync' ? base : place === 'save' ? { ...base, saving: false, status } : { ...base, queueBusy: false, accepting: [], status };
      const planned = withPlans(next);
      const compared = keepCompare(planned.model);
      // When an agent is done, the board shows its result next to the accepted base at once.
      const ready = compared.model.compare ? null : newlyReady($.model.app, $.model.queue, queue);
      const shown = ready && ready.kind === 'agent' ? {
        model: { ...compared.model, picking: false, compare: {
          ref: { id: ready.id, revision: ready.revision }, candidate: ready.candidate, variant: ready.input.variants[0], path: null, error: null,
        } },
        commands: [openCandidate.make({ ref: { id: ready.id, revision: ready.revision } })],
      } : { model: compared.model, commands: [] };
      const commands = [...planned.commands, ...compared.commands, ...shown.commands, ...done.map(key => finishRow.make({ key }))];
      return commands.length ? $.set(shown.model).run(...commands) : $.set(shown.model);
    },
    RowFinished: ($, { key }) => {
      const finished = $.model.finished.filter(entry => entry !== key);
      const changes = key === 'edits' && $.model.queue ? retireClosed($.model.changes, $.model.queue) : $.model.changes;
      const model = { ...$.model, finished, changes };
      return changes === $.model.changes ? $.set(model) : $.set(model).run(persist.make({ changes }));
    },
    WithdrawRequest: ($, { ref }) => $.model.queueBusy ? $.model : $.evolve({ queueBusy: true, status: '' })
      .run(QueueCommand.make({ action: { type: 'withdraw', ref } })),
    EditRequest: ($, { request }) => $.run(reopenRequest.make({ request })),
    RequestReopened: ($, { changes: reopened }) => {
      const ids = new Set(reopened.map(change => change.id));
      const keys = new Set(reopened.map(changeKey));
      const changes = [...$.model.changes.filter(change => !ids.has(change.id) && !keys.has(changeKey(change))), ...reopened];
      const planned = withPlans({ ...$.model, changes });
      return $.set(planned.model).run(persist.make({ changes, status: 'The request is back in Changes. Edit it, then submit it again.' }), ...planned.commands);
    },
    QueueFailed: ($, { status, place }) => place === 'sync' ? $.evolve({ status })
      : place === 'save' ? $.evolve({ saving: false, status }) : $.evolve({ queueBusy: false, accepting: [], status }),
    Status: ($, { status }) => $.evolve({ status }),
  },
  view: (h, model) => {
    const { app, variants, width, path, scenario, lastShared, picking, selected, request } = model;
    const groups = activeGroups(model);
    const routed = routeFocus(groups, path, model.lead);
    const focus = focusFor(model, groups);
    const { compare } = model;
    const columns = compare ? 2 : Math.max(groups.length, 1);
    const available = model.columnWidth ? (model.columnWidth - (columns - 1) * 16) / columns : width;
    const scale = Math.min(1, Math.max(0, available / width));
    const height = heights[width];
    const focusNames = groups.filter(group => focus.includes(group.id)).map(group => group.name);
    const targets = targetsOf(model);
    const variantName = new Intl.ListFormat('en').format(targets.map(target => groups.find(group => group.id === target.variant)?.name ?? target.variant));
    const startLinks = groups[0]?.links ?? [];

    return h.div.class('board').children(
      h.header.class('board-bar').children(
        h.a.attr('href', '../').children('Workspace'), h.h1('Review board'),
        apps.length > 1 && h.label('App', h.select.value(app).on('change', ({ value }) => Message.AppChanged({ app: value }))
          .children(apps.map(entry => h.option(entry.name)))),
        h.fieldset(
          h.legend('Variants'),
          appFor(app).groups.map(group => h.label.key(group.id).children(
            h.input.attr('type', 'checkbox').checked(variants.includes(group.id))
              .on('change', ({ checked }) => Message.VariantToggled({ id: group.id, enabled: checked })),
            group.name,
          )),
        ),
        iconChoices({ h, model }, {
          id: 'preview-width', label: 'Preview width', value: String(width), choices: widthChoices,
          choose: value => {
            const choice = widthChoices.find(choice => choice.value === value);
            return choice ? Message.WidthChanged({ width: choice.width }) : undefined;
          },
        }),
        h.label('Start from', h.select.value('').on('change', ({ value }) => Message.StartedPreview({ url: value })).children(
          h.option.attr('value', '').children('Choose a preview…'),
          startLinks.map(link => h.option.attr('value', link.href).children(link.label)),
        )),
        h.button.attrs({
          type: 'button', 'aria-pressed': picking ? 'true' : 'false',
          'aria-keyshortcuts': 'Meta+Shift+C Control+Shift+C', title: 'Select element (⌘⇧C or Ctrl+Shift+C). Escape ends it.',
        }).disabled(compare !== null).on('click', Message.PickingToggled())
          .children(picking ? 'Selecting… click an element' : 'Select element'),
      ),
      h.p.class('board-state').attr('role', 'status').children(
        h.code(path), scenario && [' · scenario ', h.code(scenario)],
        focus.length < groups.length && ` · focus: ${focusNames.join(', ')}`,
      ),
      h.div.class('board-body').children(
        h.div.class('frames').onMount(measure().pipe(Mount.map(width => Message.Resized({ width })))).children(
          compare ? comparePanes(h, model, compare, { base: h.props.base, width, height, scale }) : groups.map(group => {
            const focused = focus.includes(group.id);
            const hasRoute = routed.includes(group.id);
            const src = frameUrl(h.props.base, group.entry, scenario, hasRoute ? path : lastShared);
            const returnPath = lastShared !== path ? lastShared : '/';
            const target = targets.find(entry => entry.variant === group.id);
            const targetSelector = target ? selectorFor(target.identity, model.scope.instances) : null;
            const linkable = focused && selected !== null && selected.variant !== group.id;
            const tag = !focused ? ' · standby' : target ? (target.variant === selected?.variant ? ' · selected' : ' · selected · additional')
              : linkable ? (model.unlinkable.includes(group.id) ? ' · no matching element' : ' · click to select here too') : '';
            return h.figure.key(group.id).class('frame').children(
              h.figcaption(
                h.strong(group.name, tag && h.span.class('standby-tag').children(tag)),
                h.a.attrs({ href: src, target: '_blank', rel: 'noreferrer' }).children('Open in tab'),
              ),
              h.div.class('frame-viewport').style({ width: `${width * scale}px`, height: `${height * scale}px` }).children(
                PreviewFrame(h, {
                  // No commit in the key: a commit reaches the frame through hot updates, without a remount.
                  key: `${group.id}:${width}:${scenario}`,
                  props: {
                    title: `${group.name} at ${width} px`, src, width, height, scale, inert: !focused,
                    config: {
                      path: hasRoute ? path : null,
                      // Submitted drafts stay visible until their request closes: the frames show the intended design.
                      css: model.showChanges ? changesCss(model.changes.filter(change => change.app === app && change.variant === group.id)) : '',
                      texts: model.showChanges ? textDrafts(model.changes, app, group.id) : [],
                      picking: picking && focused,
                      link: linkable ? {
                        selector: targetSelector ?? selectorFor(selected.identity, model.scope.instances), text: selected.ownText,
                        linked: Boolean(target), add: model.linkAll ? model.linkToken : null, token: model.linkToken,
                      } : null,
                      selected: targetSelector,
                      selectedAdditional: Boolean(target && target.variant !== selected?.variant),
                      selectedPath: target?.path ?? null,
                      forced: targetSelector && model.scope.interaction !== 'base'
                        ? { selector: targetSelector, interaction: model.scope.interaction } : null,
                      request: request?.variant === group.id ? request : null,
                    },
                  },
                  onEmit: {
                    Navigated: event => Message.Frame({ variant: group.id, event: { ...event, _tag: 'Navigated' } }),
                    MissingChanged: event => Message.Frame({ variant: group.id, event: { ...event, _tag: 'MissingChanged' } }),
                    Selected: event => Message.Frame({ variant: group.id, event: { ...event, _tag: 'Selected' } }),
                    SelectionMissing: event => Message.Frame({ variant: group.id, event: { ...event, _tag: 'SelectionMissing' } }),
                    ActionMissing: event => Message.Frame({ variant: group.id, event: { ...event, _tag: 'ActionMissing' } }),
                    LinkClicked: event => Message.Frame({ variant: group.id, event: { ...event, _tag: 'LinkClicked' } }),
                    Linked: event => Message.Frame({ variant: group.id, event: { ...event, _tag: 'Linked' } }),
                    LinkAvailable: event => Message.Frame({ variant: group.id, event: { ...event, _tag: 'LinkAvailable' } }),
                    PickingKey: event => Message.Frame({ variant: group.id, event: { ...event, _tag: 'PickingKey' } }),
                    Restyled: event => Message.Frame({ variant: group.id, event: { ...event, _tag: 'Restyled' } }),
                  },
                }),
                !focused && h.div.class('standby').attrs({ role: 'note', 'aria-label': `${group.name} standby` }).children(
                  h.strong(hasRoute ? `${group.name} has no record for this page.` : `${group.name} has no page for this route.`),
                  h.p(h.code(path.split('?')[0]),
                    ` ${hasRoute ? 'has content' : 'exists'} only in ${focusNames.join(' and ')}. Navigation, selection, and changes apply there until you return to a shared page.`,
                  ),
                  h.button.attr('type', 'button').on('click', Message.WentTo({ path: returnPath }))
                    .children('Return all variants to ', h.code(returnPath)),
                ),
              ),
            );
          }),
        ),
        h.aside.class('panel').attr('aria-label', 'Review panel').children(
          designSwitch(h, model),
          model.inspector === 'layered' ? layeredInspector(h, model, variantName)
            : selected ? inspector(h, model, selected, variantName)
            : h.p('Choose ', h.strong('Select element'), ', then click any element in a preview. Use the breadcrumb to select a parent element.'),
          changesView(h, model),
        ),
      ),
    );
  },
});

const url = new URL(window.location.href);
void launchApplication(BrowserHost.mount(ReviewBoard, {
  base: url.origin + '/', initial: readBoard(url), changes: loadChanges(), openedCommit: readReviewCommit(document),
}, applicationRoot()).pipe(Layer.provide(QueueCommand.layer)), import.meta.hot);

if (import.meta.hot) {
  import.meta.hot.accept();
  // The dev server sends this event after each queue change. The board subscribes to the document event.
  import.meta.hot.on(queueChangedEvent, () => document.dispatchEvent(new CustomEvent(queueChangedEvent)));
}
