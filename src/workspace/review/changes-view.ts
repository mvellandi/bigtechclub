import type { Html } from '@effect/ui/html';
import { appFor, type Board } from './board-state';
import { Message } from './board-message';
import { mediaLabel } from './change-set';

export function changesView(h: Html.H<Message>, model: Board) {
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
            change.scope.instances === 'all' && change.element.reviewKey && ` · every ${change.element.reviewId}`,
          ),
          h.span.class('what').children(change.style
            ? [h.code(change.style.property), ` ${change.style.before} → `, h.strong(change.style.after)]
            : `Note: ${change.note}`),
          h.button.class('remove').attrs({ type: 'button', 'aria-label': `Remove change to ${change.element.label}` })
            .on('click', Message.Remove({ id: change.id })).children('✕'),
        ))),
        h.div.class('actions').children(
          h.button.attr('type', 'button').on('click', Message.Copy({ entries: changes })).children('Copy change set'),
          h.button.attr('type', 'button').on('click', Message.Download({ entries: changes })).children('Download'),
          h.button.attr('type', 'button').on('click', Message.RemoveVariant({ variant: group.id, name: group.name })).children('Remove all'),
        ),
      );
    }),
    h.p.class('hint').attr('role', 'status').children(model.status),
  );
}
