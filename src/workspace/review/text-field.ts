// The Text field edits the selected element's own text. Each edit is one draft per selected variant, and every
// preview shows its draft at once. The Changes section decides how the text changes in source.
import { findChange } from './board-state';
import { Message } from './board-message';
import type { Ctx } from './controls/controls';

export function textField(c: Ctx) {
  const { h, model, selected } = c;
  if (selected.ownText === null) return null;
  const change = findChange(model, selected, model.scope, '#text');
  return h.div.class(change ? 'text-edit changed' : 'text-edit').children(
    h.textarea.attrs({ 'aria-label': 'Text', rows: '1', title: `Source text: ${selected.ownText}` })
      .value(change?.text?.after ?? selected.ownText)
      .on('input', ({ value }) => Message.TextEdited({ text: value })),
  );
}
