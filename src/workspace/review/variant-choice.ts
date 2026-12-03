// The variant icons show the selection on screen. This variant: the first selected variant only. All variants:
// the matching element in every focused variant. A click in another preview also adds or removes one variant.
import { AppWindow, Layers } from 'lucide';
import { focusFor } from './board-state';
import { Message } from './board-message';
import { iconChoices, type Ctx } from './controls/controls';

export function variantChoice(c: Ctx) {
  const { model } = c;
  if (focusFor(model).length < 2) return null;
  return iconChoices(c, {
    id: 'variants', label: 'Variants', value: model.linkAll || model.linked.length ? 'all' : 'this',
    choices: [
      { value: 'this', label: 'This variant', icon: AppWindow },
      { value: 'all', label: 'All variants', icon: Layers },
    ],
    choose: value => Message.VariantsChosen({ all: value === 'all' }),
  });
}
