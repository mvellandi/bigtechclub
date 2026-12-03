// The Text field edits the selected element's own text. Each edit is a draft that every applicable preview
// shows at once. Save writes the text to source when it is a unique string literal in a file that the scope
// owns; otherwise Request change asks an agent.
import { Layers, Square } from 'lucide';
import { findChange } from './board-state';
import { Message } from './board-message';
import { iconChoices, type Ctx } from './controls/controls';

export function textField(c: Ctx) {
  const { h, model, selected } = c;
  if (selected.ownText === null) return null;
  const change = findChange(model, selected, model.scope, '#text');
  return h.div.class(change ? 'text-edit changed' : 'text-edit').children(
    h.input.attrs({ type: 'text', 'aria-label': 'Text', title: `Source text: ${selected.ownText}` })
      .value(change?.text?.after ?? selected.ownText)
      .on('input', ({ value }) => Message.TextEdited({ text: value })),
    iconChoices(c, {
      id: 'text-variants', label: 'Text applies to', value: model.textVariants,
      choices: [
        { value: 'this', label: model.linked.length ? 'Selected variants' : 'This variant', icon: Square },
        { value: 'all', label: 'All variants', icon: Layers },
      ],
      choose: value => Message.TextVariantsChanged({ variants: value === 'all' ? 'all' : 'this' }),
    }),
    h.button.attr('type', 'button').disabled(!change || model.status === 'Saving text…').on('click', Message.SaveText()).children('Save text'),
  );
}
