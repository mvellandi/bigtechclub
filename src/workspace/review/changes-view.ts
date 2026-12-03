import type { Html } from 'effect/ui/html';
import { Button } from 'effect/ui/kit';
import { Copy, Download, Send, Trash2, type IconNode } from 'lucide';
import { icon } from '../../ui/icon';
import { tip } from './controls/controls';
import { appFor, type Board } from './board-state';
import { Message } from './board-message';
import { interactionLabel, mediaLabel, textGroups, type Change } from './change-set';
import { batchOfRequest, closedBatchStatuses, unsubmitted } from './queue/board-command';
import type { BatchRecord, RequestKind, RequestRecord, TextOption } from './queue/protocol';

function instanceScopeText(change: Change) {
  return (change.scope.instances === 'all' && change.element.reviewKey ? ` · every ${change.element.reviewId}` : '')
    + (change.scope.interaction === 'base' ? '' : ` · ${interactionLabel(change.scope.interaction).toLowerCase()}`)
    + (change.action ? ` · ${change.action.label}` : '');
}

const statusLabels: Record<RequestRecord['status'], string> = {
  proposed: 'proposed', queued: 'queued', sent: 'sent', withdrawn: 'withdrawn', superseded: 'replaced', closed: 'closed',
};

function changeList(h: Html.H<Message>, changes: RequestRecord['submission']['changes']) {
  return h.ul(changes.map(change => h.li.key(change.id).children(
    h.a.attrs({ href: change.url, target: '_blank', rel: 'noreferrer' }).children(change.element.label),
    instanceScopeText(change),
    change.style && [' · ', h.code(change.style.property), ' ', change.style.before, ' → ', h.strong(change.style.after)],
    change.text && [' · text ', change.text.before, ' → ', h.strong(change.text.after)],
    ' · ', change.viewport.width + ' px', change.scope.media && ' · ' + mediaLabel(change.scope.media),
    change.note && ' · ' + change.note,
  )));
}

/** A request. A sent request shows the status of its agent batch; it can be edited after the batch was rejected or withdrawn. */
function requestView(h: Html.H<Message>, model: Board, request: RequestRecord, prefix: string) {
  const ref = { id: request.id, revision: request.revision };
  const { submission } = request;
  const batch = request.status === 'sent' && model.queue ? batchOfRequest(model.queue.batches, request) : null;
  const editable = request.status === 'closed' || (batch !== null && (batch.status === 'rejected' || batch.status === 'withdrawn'));
  const withdrawable = request.status === 'proposed' || request.status === 'queued';
  return h.details.key(request.id + ':' + request.revision).class('request').children(
    h.summary(prefix + submission.changes[0].element.label, ' ',
      h.span.class('status').children('· ' + (batch ? batchLabels[batch.status] : statusLabels[request.status]))),
    changeList(h, submission.changes),
    request.status === 'proposed' && Button(h, {
      props: { disabled: model.queueBusy }, onPress: Message.AuthorizeProposal({ request }),
    }).children('Authorize proposal'),
    (editable || withdrawable) && h.div.class('actions').children(
      editable && Button(h, {
        props: { disabled: model.queueBusy }, onPress: Message.EditRequest({ request }),
      }).children('Edit and resubmit'),
      withdrawable && Button(h, {
        props: { disabled: model.queueBusy }, onPress: Message.WithdrawRequest({ ref }),
      }).children('Withdraw'),
    ),
  );
}

const variantNames = (model: Board, ids: readonly string[]) =>
  new Intl.ListFormat('en').format(ids.map(id => appFor(model.app).groups.find(group => group.id === id)?.name ?? id));

const handlingLabels: Record<TextOption['handling'], string> = {
  own: 'variant files', shared: 'shared file', override: 'variant copy overrides', request: 'agent request',
};

/** What the default handling of a text group does, in one line. */
function planLine(model: Board, option: TextOption, selected: readonly string[]) {
  const others = option.variants.filter(id => !selected.includes(id));
  switch (option.handling) {
    case 'own': return `Saves to ${option.files.join(', ')}.`;
    case 'shared': return `Saves to ${option.files.join(', ')}. Changes ${variantNames(model, option.variants)}.`
      + (others.length ? ` Also changes ${variantNames(model, others)}.` : '');
    case 'override': return `Saves overrides to ${option.files.join(', ')}. Only ${variantNames(model, option.variants)} change.`;
    case 'request': return `Needs an agent: ${option.reason ?? 'no exact edit fits.'}`;
  }
}

/** The label of a button that switches a text group to another handling. */
function alternativeLabel(model: Board, option: TextOption, selected: readonly string[]) {
  const others = option.variants.filter(id => !selected.includes(id));
  switch (option.handling) {
    case 'shared': return others.length ? `Edit the shared file instead (also changes ${variantNames(model, others)})` : 'Edit the shared file instead';
    case 'override': return 'Change only the selected variants';
    case 'own': return 'Edit the variant files';
    case 'request': return 'Ask an agent instead';
  }
}

/** Text drafts grouped by text and new value. The queue tells where the text is; the default handling comes first. */
function textView(h: Html.H<Message>, model: Board, entries: readonly Change[]) {
  const groups = textGroups(entries, model.app);
  if (!groups.length) return null;
  return h.section.class('text-changes').attr('aria-label', 'Text changes').children(
    h.h3('Text'),
    groups.map(group => {
      const plan = model.textPlans[group.plan];
      const options = plan?.options ?? [];
      const chosen = options.find(option => option.handling === plan?.choice) ?? options[0];
      const ids = group.entries.map(change => change.id);
      return h.div.key(group.plan + group.after).class('text-group').attrs({ role: 'group', 'aria-label': `Text ${group.before}` }).children(
        h.p(`${group.before} → `, h.strong(group.after)),
        h.p.class('where').children(variantNames(model, group.variants), ' · ', h.code(group.entries[0].path)),
        h.p.class('plan').children(!plan || plan.options === null ? 'Finding the text in source…'
          : plan.error ?? (chosen ? planLine(model, chosen, group.variants) : '')),
        h.div.class('actions').children(
          chosen && (chosen.handling === 'request'
            ? Button(h, { props: { disabled: model.queueBusy || !model.queue }, onPress: Message.RequestText({ ids }) }).children('Request change')
            : Button(h, {
              props: { disabled: model.queueBusy || !group.after.trim() },
              onPress: Message.SaveText({ edit: {
                app: model.app, variants: group.variants as [string, ...string[]], before: group.before, after: group.after, handling: chosen.handling,
              } }),
            }).children('Save text')),
          options.filter(option => option !== chosen).map(option => h.button.key(option.handling).class('link').attr('type', 'button')
            .on('click', Message.TextHandlingChosen({ key: group.plan, handling: option.handling }))
            .children(alternativeLabel(model, option, group.variants))),
          h.button.class('remove').attrs({ type: 'button', 'aria-label': `Remove text change ${group.before}` })
            .on('click', Message.RemoveMany({ ids })).children('✕'),
        ),
      );
    }),
  );
}

const batchLabels: Record<BatchRecord['status'], string> = {
  queued: 'queued', claimed: 'applying', candidate: 'ready to verify', blocked: 'blocked', accepting: 'committing',
  prepared: 'not committed', integrated: 'committed', stale: 'stale', failed: 'checks failed', rejected: 'rejected', withdrawn: 'withdrawn',
};

const kindLabels: Record<RequestKind, string> = { text: 'Text', style: 'Style', note: 'Note' };

/**
 * A batch. A text batch is one Save text edit that the queue applied. An agent batch holds requests that an agent
 * applies in its own worktree. Compare shows the candidate next to the accepted base, or the agent's worktree while
 * it works. Verify commits the candidate to main.
 */
function batchView(h: Html.H<Message>, model: Board, batch: BatchRecord) {
  const ref = { id: batch.id, revision: batch.revision };
  const button = (action: 'verify' | 'reject' | 'withdraw' | 'resubmit', label: string) => Button(h, {
    props: { disabled: model.queueBusy },
    onPress: Message.BatchAction({ action, ref, candidate: action === 'verify' ? batch.candidate : null }),
  }).children(label);
  const verifiable = batch.status === 'candidate' || batch.status === 'accepting' || batch.status === 'prepared';
  const retryable = ['blocked', 'stale', 'failed'].includes(batch.status);
  const live = batch.kind === 'agent' && batch.status === 'claimed';
  const comparable = live || (batch.candidate !== null && (verifiable || retryable));
  const compared = model.compare?.ref.id === batch.id && model.compare.ref.revision === batch.revision;
  const requests = batch.kind === 'agent'
    ? batch.input.requests.flatMap(ref => model.queue?.requests.filter(request => request.id === ref.id && request.revision === ref.revision) ?? [])
    : [];
  const count = (n: number) => `${n} ${n === 1 ? 'request' : 'requests'}`;
  return h.details.key(batch.id + ':' + batch.revision).class('request batch').children(
    h.summary(
      ...(batch.kind === 'text'
        ? ['Text · ', batch.input.before, ' → ', h.strong(batch.input.after)]
        : [`${kindLabels[batch.input.kind]} · ${count(batch.input.requests.length)}`]),
      ' ', h.span.class('status').children('· ' + batchLabels[batch.status]),
    ),
    h.ul(
      h.li(batch.kind === 'text'
        ? `${variantNames(model, batch.input.variants)} · ${handlingLabels[batch.input.handling]}`
        : `${variantNames(model, batch.input.variants)} · ${batch.scope}`),
      batch.files.length > 0 && h.li(batch.files.join(', ')),
      batch.commit && batch.status === 'integrated' && h.li('Commit ', h.code(batch.commit.slice(0, 7))),
    ),
    batch.reason && h.p(batch.reason),
    requests.map(request => requestView(h, model, request, '')),
    (comparable || verifiable || retryable || batch.status === 'queued') && h.div.class('actions').children(
      comparable && Button(h, {
        onPress: compared ? Message.CompareClosed()
          : Message.CompareBatch({ ref, candidate: live ? null : batch.candidate, variant: batch.input.variants[0] }),
      }).attr('aria-pressed', compared ? 'true' : 'false').children(live ? 'Watch' : 'Compare'),
      verifiable && button('verify', batch.status === 'candidate' ? 'Verify and commit' : 'Verify again'),
      batch.status === 'candidate' && button('reject', 'Reject'),
      retryable && button('resubmit', batch.kind === 'text' ? 'Apply again' : 'Send again'),
      batch.kind === 'agent' && batch.status === 'blocked' && batch.scope !== 'shared' && Button(h, {
        props: { disabled: model.queueBusy }, onPress: Message.RequestSharedChange({ ref }),
      }).children('Request shared change'),
      ['queued', 'candidate', 'blocked', 'stale', 'failed'].includes(batch.status) && button('withdraw', 'Withdraw'),
    ),
  );
}

function requestsView(h: Html.H<Message>, model: Board) {
  const groups = appFor(model.app).groups;
  const requests = model.queue?.requests.filter(request => request.submission.app === model.app) ?? [];
  // A sent request shows in its batch.
  const open = requests.filter(request => request.status === 'proposed' || request.status === 'queued');
  const closed = requests.filter(request => request.status === 'withdrawn' || request.status === 'closed');
  const waiting = requests.filter(request => request.status === 'queued').length;
  const batches = model.queue?.batches.filter(batch => batch.input.app === model.app) ?? [];
  const openBatches = batches.filter(batch => !closedBatchStatuses.includes(batch.status));
  const closedBatches = batches.filter(batch => closedBatchStatuses.includes(batch.status));
  return [
    h.section.class('queue-history').attr('aria-labelledby', 'requests-title').children(
      h.h2.id('requests-title').children('Requests'),
      waiting > 0 && h.p.class('send-batch').children(
        `${waiting} ${waiting === 1 ? 'request waits' : 'requests wait'} for the agent. `,
        h.button.attr('type', 'button').disabled(model.queueBusy).on('click', Message.SendToAgent()).children('Send to agent'),
      ),
      h.p.class('hint').attr('aria-live', 'polite').children(model.queueBusy ? 'Updating requests…' : model.queueStatus),
      model.queue && !open.length && !openBatches.length && h.p.class('hint').children('No open requests.'),
      openBatches.length > 0 && h.section.attr('aria-label', 'Batches').children(
        h.h3('Batches'),
        openBatches.map(batch => batchView(h, model, batch)),
      ),
      groups.map(group => {
        const entries = open.filter(request => request.submission.variant === group.id);
        return entries.length > 0 && h.section.key(group.id).attr('aria-label', group.name + ' requests').children(
          h.h3(group.name),
          entries.map(request => requestView(h, model, request, '')),
        );
      }),
    ),
    closed.length + closedBatches.length > 0 && h.section.class('queue-history').attr('aria-label', 'Request history').children(
      h.details.children(
        h.summary('History ', h.span.class('status').children('· ' + (closed.length + closedBatches.length))),
        closedBatches.map(batch => batchView(h, model, batch)),
        closed.map(request => requestView(h, model, request,
          (groups.find(group => group.id === request.submission.variant)?.name ?? request.submission.variant) + ' · ')),
      ),
    ),
  ];
}

export function changesView(h: Html.H<Message>, model: Board) {
  const drafts = unsubmitted(model.changes, model.queue).filter(change => change.app === model.app);
  // Text drafts are saved from the Text list. The change sets per variant hold style and note changes.
  const entries = drafts.filter(change => !change.text);
  const groups = appFor(model.app).groups.filter(group => entries.some(change => change.variant === group.id));
  return [h.section.class('changes').attr('aria-labelledby', 'changes-title').children(
    h.h2.id('changes-title').children('Changes'),
    drafts.some(change => change.style || change.text) && h.label.class('toggle').children(
      h.input.attr('type', 'checkbox').checked(model.showChanges).on('change', ({ checked }) => Message.ShowChanges({ show: checked })),
      'Show changes in previews',
    ),
    groups.length > 1 && h.div.class('actions').children(Button(h, {
      props: { disabled: model.queueBusy || !model.queue }, onPress: Message.SubmitChanges({ variant: null }),
    }).children(`Submit all (${groups.length} variants)`)),
    textView(h, model, drafts),
    groups.length === 0 && drafts.length === 0 && h.p.class('hint').children('Edits and notes are saved here per variant, across pages. They stay in this browser until you remove them.'),
    groups.map(group => {
      const changes = entries.filter(change => change.variant === group.id);
      const action = (id: string, label: string, glyph: IconNode, message: Message, disabled = false) =>
        tip({ h, model }, `changes:${group.id}:${id}`, label, tooltip => tooltip.trigger(h.button.class('icon-button').attrs({
          type: 'button', 'aria-label': label,
        }).disabled(disabled)).on('click', message).children(icon(h, glyph, { size: 16 })));
      return h.section.key(group.id).class('change-group').attr('aria-label', `${group.name} changes`).children(
        h.details.children(
          h.summary(group.name, ' ', h.span(`· ${changes.length}`)),
          h.ul.children(changes.map(change => h.li.key(change.id).children(
            h.button.class('link').attr('type', 'button').on('click', Message.Reveal({ change })).children(change.element.label),
            h.span.class('where').children(
              h.code(change.path), change.scope.media && ` · ${mediaLabel(change.scope.media)}`,
              instanceScopeText(change),
            ),
            h.span.class('what').children(change.style
              ? [h.code(change.style.property), ` ${change.style.before} → `, h.strong(change.style.after)]
              : change.text
                ? ['Text: ', `${change.text.before} → `, h.strong(change.text.after)]
                : `Note: ${change.note}`),
            h.button.class('remove').attrs({ type: 'button', 'aria-label': `Remove change to ${change.element.label}` })
              .on('click', Message.Remove({ id: change.id })).children('✕'),
          ))),
          h.div.class('set-actions').children(
            h.div.children(
              action('submit', 'Submit change set', Send, Message.SubmitChanges({ variant: group.id }), model.queueBusy || !model.queue),
              action('copy', 'Copy change set', Copy, Message.Copy({ entries: changes })),
              action('download', 'Download change set', Download, Message.Download({ entries: changes })),
            ),
            action('remove', `Remove all ${group.name} changes`, Trash2, Message.RemoveVariant({ variant: group.id, name: group.name })),
          ),
        ),
      );
    }),
    h.p.class('hint').attr('role', 'status').children(model.status),
  ), ...requestsView(h, model)];
}
