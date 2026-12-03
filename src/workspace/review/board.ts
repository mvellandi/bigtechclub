import { Command, Component, Head, Mount } from 'effect/ui';
import { BrowserHost, Html, HtmlSubscription } from 'effect/ui/html';
import { Effect, Layer, Queue, Schema, Stream } from 'effect';
import { Monitor, Smartphone, Tablet } from 'lucide';
import { applicationRoot, launchApplication } from '../../ui/mount';
import { Message } from './board-message';
import {
  Board, Width, activeGroups, appFor, apps, clearSelection, currentAction, defaultScope, findChange, focusFor, frameUrl,
  initialGroupIds, keepFocused, locationFields, navigate, readBoard, routeFocus, select, targetsOf, toggleLinked, valuesFor,
  type Selected,
} from './board-state';
import {
  Change, changeKey, changesCss, createChangeSet, loadChanges, saveChanges, textDrafts, textScope, upsertChange, type TextVariants,
} from './change-set';
import { changesView } from './changes-view';
import { iconChoices } from './controls/controls';
import { inspector } from './inspector';
import { designFor, inspectorDesigns, type InspectorId } from './inspectors';
import { layeredInspector } from './inspectors/layered/inspector';
import { PreviewFrame } from './preview-frame';
import { selectorFor } from './selection';
import { currentRequest, QueueCommand, reopenRequest, retireClosed, snapshot, unsubmitted } from './queue/board-command';
import { readReviewCommit, sendQueueOperation } from './queue/client';
import { Commit, queueChangedEvent } from './queue/protocol';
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
  const sets = [...new Set(drafts.map(change => change.variant))].map(id => {
    const set = drafts.filter(change => change.variant === id);
    return { changes: set, existing: currentRequest(queue.requests, set) };
  });
  return { status: sets.length > 1 ? 'Submitting requests…' : 'Submitting request…', sets };
}

/** The unsubmitted changes to the selected elements, in any scope. */
function elementDrafts(model: Board) {
  const targets = targetsOf(model);
  return unsubmitted(model.changes, model.queue).filter(change => change.app === model.app && targets.some(({ variant, identity }) =>
    change.variant === variant && change.element.anchor === identity.anchor && change.element.path === identity.path
    && (change.scope.instances === 'all' || change.element.reviewKey === identity.reviewKey)));
}

/**
 * The text changes for the selected elements. "this" records one change per selected variant. "all" records one
 * change on the first selection, and a change with no effect, which removes the draft, on each linked variant.
 */
function textChanges(model: Board, text: string, variants: TextVariants) {
  return targetsOf(model).flatMap(target => target.ownText === null ? [] : [newChange(model, target, {
    text: { before: target.ownText, after: variants === 'all' && target !== model.selected ? target.ownText : text, variants },
  })]);
}

const saveText = Command.make('SaveReviewText', { args: { change: Change } }, ({ change }) => {
  const { before, after, variants } = change.text!;
  return Effect.tryPromise(async () => Schema.decodeUnknownSync(Schema.Struct({ file: Schema.String }))(
    await sendQueueOperation(window.location.origin, { type: 'saveText', variant: change.variant, variants, before, after }),
  )).pipe(Effect.match({
    onSuccess: ({ file }) => Message.TextSaved({ id: change.id, variant: change.variant, file, text: after }),
    onFailure: error => Message.Status({ status: error.cause instanceof Error ? error.cause.message : 'The local queue is unavailable.' }),
  }));
});

const confirmRemove = Command.make('ConfirmRemoveReviewChanges', {
  args: { app: Schema.String, variant: Schema.String, name: Schema.String },
}, ({ app, variant, name }) => Effect.sync(() =>
  window.confirm(`Remove all ${name} changes? This cannot be undone.`)
    ? Message.RemovedVariant({ app, variant })
    : Component.noop,
));

const entryArgs = { entries: Schema.Array(Change) };
const copy = Command.make('CopyReviewChangeSet', { args: entryArgs }, ({ entries }) =>
  Effect.tryPromise(() => navigator.clipboard.writeText(JSON.stringify(createChangeSet(entries), null, 2))).pipe(
    Effect.match({
      onSuccess: () => Message.Status({ status: `${entries[0].variantName} change set copied. Paste it into your coding agent.` }),
      onFailure: () => Message.Status({ status: 'The clipboard is unavailable. Download the change set instead.' }),
    }),
  ),
);

const download = Command.make('DownloadReviewChangeSet', { args: entryArgs }, ({ entries }) =>
  Effect.sync(() => {
    const blob = new Blob([JSON.stringify(createChangeSet(entries), null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${entries[0].variant}-changes-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
    return Component.noop;
  }),
);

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

function locationOf({ app, variants, width, path, scenario, inspector, layer }: Board) {
  return { app, variants, width, path, scenario, inspector, layer };
}

function updateLocation(model: Board) {
  return shareUrl.make(locationOf(model));
}

function newChange(model: Board, target: Selected, change: Partial<Pick<Change, 'style' | 'text' | 'note'>>): Change {
  const { identity, routeId, path, url, scenario, viewport, theme, sourceCommit, text, source, state, variant, action } = target;
  return {
    id: '', updatedAt: '', app: model.app, variant,
    variantName: appFor(model.app).groups.find(group => group.id === variant)?.name ?? variant,
    routeId, path, url, scenario, viewport, theme,
    ...(sourceCommit ? { sourceCommit } : {}),
    element: { ...identity, selector: selectorFor(identity, model.scope.instances), text, source, state },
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
      scope: defaultScope, textVariants: 'this', changes: $.props.changes, showChanges: true, note: '', status: '',
      columnWidth: 0, request: null, requestToken: 0, hint: null, queue: null, queueBusy: true, queueStatus: '',
      viewedCommit: $.props.openedCommit,
    };
    return $.set(initial).run(updateLocation(initial),
      QueueCommand.make({ action: { type: 'history' } }));
  },
  head: () => [Head.title('Review board · Big Tech Club')],
  subscriptions: ({ model }) => [
    HtmlSubscription.onCustomEvent(queueChangedEvent, () => Message.QueueChanged()),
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
        case 'LinkClicked':
          return toggleLinked(model, variant, event.selection);
        case 'PickingKey':
          if (event.cancel && !model.picking) return clearSelection(model);
          return $.evolve({ picking: event.cancel ? false : !model.picking });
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
    ScopeChanged: ($, { scope }) => $.evolve({
      scope,
      note: $.model.selected ? findChange($.model, $.model.selected, scope, null)?.note ?? '' : '',
    }),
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
    NoteSaved: ($) => {
      const note = $.model.note.trim();
      const changes = targetsOf($.model).map(target => newChange($.model, target, { note }));
      return $.evolve({ status: '' }).run(recordChanges.make({ changes, request: false }));
    },
    RequestChange: ($) => {
      const { selected, queue, queueBusy } = $.model;
      if (!selected || !queue || queueBusy) return $.model;
      const note = $.model.note.trim();
      if (note && note !== findChange($.model, selected, $.model.scope, null)?.note) {
        const changes = targetsOf($.model).map(target => newChange($.model, target, { note }));
        return $.evolve({ status: '' }).run(recordChanges.make({ changes, request: true }));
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
      return $.evolve({ changes }).run(persist.make(status ? { changes, status } : { changes }));
    },
    TextEdited: ($, { text }) => $.model.selected?.ownText == null ? $.model
      : $.run(recordChanges.make({ changes: textChanges($.model, text, $.model.textVariants), request: false })),
    TextVariantsChanged: ($, { variants }) => {
      const existing = $.model.selected && findChange($.model, $.model.selected, $.model.scope, '#text');
      return existing?.text
        ? $.evolve({ textVariants: variants }).run(recordChanges.make({ changes: textChanges($.model, existing.text.after, variants), request: false }))
        : $.evolve({ textVariants: variants });
    },
    SaveText: ($) => {
      const changes = targetsOf($.model).flatMap(target => findChange($.model, target, $.model.scope, '#text') ?? []);
      if (!changes.length) return $.evolve({ status: 'Change the text first.' });
      if (changes.some(change => !change.text?.after.trim())) return $.evolve({ status: 'The text cannot be empty.' });
      const [first, ...rest] = changes.map(change => saveText.make({ change }));
      return $.evolve({ status: 'Saving text…' }).run(first, ...rest);
    },
    TextSaved: ($, { id, variant, file, text }) => {
      const changes = $.model.changes.filter(change => change.id !== id);
      const saved = (target: Selected) => target.variant === variant ? { ...target, ownText: text } : target;
      const { selected, linked } = $.model;
      return $.evolve({ changes, selected: selected && saved(selected), linked: linked.map(saved) })
        .run(persist.make({ changes, status: `Text saved in ${file}. Review and commit it with git.` }));
    },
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
      const changes = $.model.changes.filter(change => change.id !== id);
      return $.evolve({ changes }).run(persist.make({ changes }));
    },
    RemoveVariant: ($, { variant, name }) => $.run(confirmRemove.make({ app: $.model.app, variant, name })),
    RemovedVariant: ($, { app, variant }) => {
      const changes = $.model.changes.filter(change => !(change.app === app && change.variant === variant));
      return $.evolve({ changes }).run(persist.make({ changes }));
    },
    Copy: ($, { entries }) => $.run(copy.make({ entries })),
    Download: ($, { entries }) => $.run(download.make({ entries })),
    SubmitChanges: ($, { variant }) => {
      if ($.model.queueBusy || !$.model.queue) return $.model;
      const { queue } = $.model;
      const entries = unsubmitted($.model.changes, queue)
        .filter(change => change.app === $.model.app && (variant === null || change.variant === variant));
      if (!entries.length) return $.model;
      const { status, sets } = submissionOf($.model, entries);
      if (!sets.length) return $.evolve({ status });
      return $.evolve({ queueBusy: true, status })
        .run(QueueCommand.make({ action: { type: 'submit', baseCommit: queue.commit, sets } }));
    },
    AuthorizeProposal: ($, { request }) => $.model.queueBusy ? $.model : $.evolve({ queueBusy: true, queueStatus: '' })
      .run(QueueCommand.make({ action: { type: 'authorize', request } })),
    QueueChanged: ($) => $.run(QueueCommand.make({ action: { type: 'sync' } })),
    SendToAgent: ($) => $.model.queueBusy ? $.model : $.evolve({ queueBusy: true, queueStatus: '' })
      .run(QueueCommand.make({ action: { type: 'dispatch' } })),
    ReviewRequest: ($, { ref, status }) => {
      if ($.model.queueBusy) return $.model;
      const commit = $.model.viewedCommit;
      const request = $.model.queue?.requests.find(request => request.id === ref.id && request.revision === ref.revision);
      const showingDraftStyles = $.model.showChanges && unsubmitted($.model.changes, $.model.queue).some(change => (change.variant === request?.submission.variant && change.style) || change.text);
      if (status === 'verified' && (showingDraftStyles || !commit || commit !== $.model.queue?.commit)) return $.model;
      return $.evolve({ queueBusy: true, queueStatus: '' }).run(QueueCommand.make({
        action: status === 'verified' && commit ? { type: 'verify', ref, commit } : { type: 'reject', ref },
      }));
    },
    QueueUpdated: ($, { queue, status, place }) => {
      // The dev server serves the checkout's current files, so reloaded previews show queue.commit.
      const base = { queue, changes: retireClosed($.model.changes, queue), viewedCommit: queue.commit };
      if (place === 'sync') return $.evolve(base);
      return $.evolve({ ...base, queueBusy: false, ...(place === 'changes' ? { status } : { queueStatus: status }) });
    },
    WithdrawRequest: ($, { ref }) => $.model.queueBusy ? $.model : $.evolve({ queueBusy: true, queueStatus: '' })
      .run(QueueCommand.make({ action: { type: 'withdraw', ref } })),
    EditRequest: ($, { request }) => $.run(reopenRequest.make({ request })),
    RequestReopened: ($, { changes: reopened }) => {
      const ids = new Set(reopened.map(change => change.id));
      const keys = new Set(reopened.map(changeKey));
      const changes = [...$.model.changes.filter(change => !ids.has(change.id) && !keys.has(changeKey(change))), ...reopened];
      return $.evolve({ changes }).run(persist.make({ changes, status: 'The request is back in Changes. Edit it, then submit it again.' }));
    },
    QueueFailed: ($, { status, place }) => place === 'sync' ? $.evolve({ queueStatus: status })
      : $.evolve({ queueBusy: false, ...(place === 'changes' ? { status } : { queueStatus: status }) }),
    Status: ($, { status }) => $.evolve({ status }),
  },
  view: (h, model) => {
    const { app, variants, width, path, scenario, lastShared, picking, selected, request } = model;
    const groups = activeGroups(model);
    const routed = routeFocus(groups, path, model.lead);
    const focus = focusFor(model, groups);
    const columns = Math.max(groups.length, 1);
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
        }).on('click', Message.PickingToggled())
          .children(picking ? 'Selecting… click an element' : 'Select element'),
      ),
      h.p.class('board-state').attr('role', 'status').children(
        h.code(path), scenario && [' · scenario ', h.code(scenario)],
        focus.length < groups.length && ` · focus: ${focusNames.join(', ')}`,
      ),
      h.div.class('board-body').children(
        h.div.class('frames').onMount(measure().pipe(Mount.map(width => Message.Resized({ width })))).children(
          groups.map(group => {
            const focused = focus.includes(group.id);
            const hasRoute = routed.includes(group.id);
            const src = frameUrl(h.props.base, group.entry, scenario, hasRoute ? path : lastShared);
            const returnPath = lastShared !== path ? lastShared : '/';
            const target = targets.find(entry => entry.variant === group.id);
            const targetSelector = target ? selectorFor(target.identity, model.scope.instances) : null;
            const linkable = focused && selected !== null && selected.variant !== group.id;
            const tag = !focused ? ' · standby' : target ? ' · selected' : linkable ? ' · click to select here too' : '';
            return h.figure.key(group.id).class('frame').children(
              h.figcaption(
                h.strong(group.name, tag && h.span.class('standby-tag').children(tag)),
                h.a.attrs({ href: src, target: '_blank', rel: 'noreferrer' }).children('Open in tab'),
              ),
              h.div.class('frame-viewport').style({ width: `${width * scale}px`, height: `${height * scale}px` }).children(
                PreviewFrame(h, {
                  key: `${group.id}:${width}:${scenario}:${model.viewedCommit ?? ''}`,
                  props: {
                    title: `${group.name} at ${width} px`, src, width, height, scale, inert: !focused,
                    config: {
                      path: hasRoute ? path : null,
                      css: model.showChanges ? changesCss(unsubmitted(model.changes, model.queue).filter(change => change.app === app && change.variant === group.id)) : '',
                      texts: model.showChanges ? textDrafts(unsubmitted(model.changes, model.queue), app, group.id) : [],
                      picking: picking && focused,
                      link: linkable ? { selector: targetSelector ?? selectorFor(selected.identity, model.scope.instances), linked: Boolean(target) } : null,
                      selected: targetSelector,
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
                    PickingKey: event => Message.Frame({ variant: group.id, event: { ...event, _tag: 'PickingKey' } }),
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
