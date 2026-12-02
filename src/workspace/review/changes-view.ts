import type { Html } from '@effect/ui/html';
import { Button } from '@effect/ui-kit';
import type { RequestRecord } from './queue/protocol';
import { appFor, type Board } from './board-state';
import { Message } from './board-message';
import { mediaLabel, type Change } from './change-set';

function instanceScopeText(change: Change) {
  return change.scope.instances === 'all' && change.element.reviewKey ? ` · every ${change.element.reviewId}` : '';
}

function observedVariants(request: RequestRecord) {
  return request.report?.status === 'applied' ? [...new Set(request.report.evidence.previews.map(preview => preview.variant))] : [];
}

function recordedRequests(h: Html.H<Message>, model: Board, openedCommit: string | null) {
  const app = appFor(model.app);
  const requests = model.queue?.requests.filter(request => request.submission.app === model.app) ?? [];
  const label = (id: string) => app.groups.find(group => group.id === id)?.name ?? id;
  return h.section.class('queue-history').attr('aria-labelledby', 'recorded-requests-title').children(
    h.h2.id('recorded-requests-title').children('Recorded requests'),
    h.div.class('actions').children(Button(h, {
      props: { disabled: model.queueBusy }, onPress: Message.RefreshQueue(),
    }).children('Refresh requests')),
    h.p.class('hint').attr('aria-live', 'polite').children(model.queueBusy ? 'Updating requests…' : model.queueStatus),
    model.queue && !requests.length && h.p.class('hint').children('No recorded requests for this app.'),
    app.groups.map(group => {
      const history = requests.filter(request => request.submission.variant === group.id || observedVariants(request).includes(group.id));
      return history.length > 0 && h.section.key(group.id).attr('aria-label', group.name + ' recorded requests').children(
        h.h3(group.name),
        history.map(request => {
          const ref = { id: request.id, revision: request.revision };
          const { report, submission } = request;
          const evidence = report?.status === 'applied' ? report.evidence : null;
          const observed = observedVariants(request);
          const canVerify = Boolean(evidence && model.queue?.commit === evidence.commit && openedCommit === evidence.commit);
          return h.details.key(request.id + ':' + request.revision).children(
            h.summary(submission.changes[0].element.label + ' · Revision ' + request.revision + ' · ' + request.status),
            h.p('Request ', h.code(request.id)),
            h.p('Authorization ', submission.authorization),
            h.p('Intended variant ', h.strong(label(submission.variant))),
            observed.length > 0 && h.p('Observed variants ', h.strong(observed.map(label).join(', '))),
            h.p('Source commit ', h.code(submission.baseCommit)),
            h.ul(submission.changes.map(change => h.li.key(change.id).children(
              h.a.attrs({ href: change.url, target: '_blank', rel: 'noreferrer' }).children(change.element.label),
              instanceScopeText(change),
              change.style && [' · ', h.code(change.style.property), ' ', change.style.before, ' → ', h.strong(change.style.after)],
              ' · ', change.viewport.width + ' px', change.scope.media && ' · ' + mediaLabel(change.scope.media),
              change.note && ' · ' + change.note,
            ))),
            report && report.status !== 'applied' && h.p(report.reason),
            request.reviewReason && h.p(request.reviewReason),
            evidence && [
              h.p('Tested commit ', h.code(evidence.commit)),
              h.p('Preview test ', evidence.test),
              evidence.pr && h.p('PR ', evidence.pr),
              h.p.class('hint').children('Evidence covers the previews listed here.'),
              h.ul(evidence.previews.map((preview, index) => h.li.key(String(index)).children(
                h.a.attrs({ href: preview.url, target: '_blank', rel: 'noreferrer' }).children(label(preview.variant)),
                ' · ', preview.observation,
              ))),
            ],
            request.status === 'proposed' && Button(h, {
              props: { disabled: model.queueBusy }, onPress: Message.AuthorizeProposal({ request }),
            }).children('Authorize proposal'),
            request.status === 'applied' && [
              !canVerify && h.p.class('hint').children('Open the board at the tested commit to verify this result.'),
              canVerify && model.showChanges && h.p.class('hint').children('Turn off draft styles to verify this result.'),
              h.div.class('actions').children(
                Button(h, {
                  props: { disabled: model.queueBusy || !canVerify || model.showChanges },
                  onPress: Message.ReviewRequest({ ref, status: 'verified' }),
                }).children('Verify result'),
                Button(h, {
                  props: { disabled: model.queueBusy }, onPress: Message.ReviewRequest({ ref, status: 'rejected' }),
                }).children('Reject result'),
              ),
            ],
          );
        }),
      );
    }),
  );
}

export function changesView(h: Html.H<Message>, model: Board, openedCommit: string | null) {
  const entries = model.changes.filter(change => change.app === model.app);
  const groups = appFor(model.app).groups.filter(group => entries.some(change => change.variant === group.id));
  return h.section.class('changes').attr('aria-labelledby', 'changes-title').children(
    h.h2.id('changes-title').children('Changes'),
    h.label.class('toggle').children(
      h.input.attr('type', 'checkbox').checked(model.showChanges).on('change', ({ checked }) => Message.ShowChanges({ show: checked })),
      'Show changes in previews',
    ),
    groups.length === 0 && h.p.class('hint').children('Edits and notes are saved here per variant, across pages. They stay in this browser until you remove them.'),
    groups.map(group => {
      const changes = entries.filter(change => change.variant === group.id);
      return h.section.key(group.id).class('change-group').attr('aria-label', `${group.name} changes`).children(
        h.h3(group.name, ' ', h.span(`· ${changes.length}`)),
        h.ul.children(changes.map(change => h.li.key(change.id).children(
          h.button.class('link').attr('type', 'button').on('click', Message.Reveal({ change })).children(change.element.label),
          h.span.class('where').children(
            h.code(change.path), change.scope.media && ` · ${mediaLabel(change.scope.media)}`,
            instanceScopeText(change),
          ),
          h.span.class('what').children(change.style
            ? [h.code(change.style.property), ` ${change.style.before} → `, h.strong(change.style.after)]
            : `Note: ${change.note}`),
          h.button.class('remove').attrs({ type: 'button', 'aria-label': `Remove change to ${change.element.label}` })
            .on('click', Message.Remove({ id: change.id })).children('✕'),
        ))),
        h.div.class('actions').children(
          Button(h, {
            props: { disabled: model.queueBusy || !model.queue },
            onPress: Message.SubmitChanges({ variant: group.id }),
          }).children('Submit change set'),
          h.button.attr('type', 'button').on('click', Message.Copy({ entries: changes })).children('Copy change set'),
          h.button.attr('type', 'button').on('click', Message.Download({ entries: changes })).children('Download'),
          h.button.attr('type', 'button').on('click', Message.RemoveVariant({ variant: group.id, name: group.name })).children('Remove all'),
        ),
      );
    }),
    h.p.class('hint').attr('role', 'status').children(model.status),
    recordedRequests(h, model, openedCommit),
  );
}
