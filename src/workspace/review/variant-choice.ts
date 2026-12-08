// The variant icons show the selection on screen. This variant: the first selected variant only. All variants:
// the matching element in every focused variant. A click in another preview also adds or removes one variant.
// All variants has two pressed states. `some`: more than one variant, but not every focused variant with a match;
// a click selects all. `all`: every focused variant with a match.
import { AppWindow, Layers } from 'lucide';
import { focusFor, type Board } from './board-state';
import { Message } from './board-message';
import { iconChoices, type Ctx } from './controls/controls';

export function selectionFor(selected: readonly (string | undefined)[], matching: readonly string[]): 'this' | 'some' | 'all' {
  if (selected.length <= 1) return 'this';
  return matching.every(id => selected.includes(id)) ? 'all' : 'some';
}

export function variantSelection(model: Board): 'this' | 'some' | 'all' {
  if (model.linkAll) return 'all';
  if (!model.linked.length) return 'this';
  const selected = [model.selected?.variant, ...model.linked.map(target => target.variant)];
  const matching = focusFor(model).filter(id => !model.unlinkable.includes(id));
  return selectionFor(selected, matching);
}

export function variantChoice(c: Ctx) {
  const { model } = c;
  const hasOtherMatch = focusFor(model).some(id => id !== c.selected.variant && !model.unlinkable.includes(id));
  const selection = variantSelection(model);
  return iconChoices(c, {
    id: 'variants', label: 'Variants', value: selection === 'this' ? 'this' : 'all', reselect: true,
    choices: [
      { value: 'this', label: 'This variant', icon: AppWindow },
      {
        value: 'all', label: selection === 'some' ? 'Some variants selected. Select all variants.' : 'All variants', icon: Layers, selection,
        disabled: !hasOtherMatch,
        ...(!hasOtherMatch && { disabledReason: model.view === 'map' ? 'Use Compare to select more variants.' : 'No other variants found.' }),
      },
    ],
    choose: value => Message.VariantsChosen({ all: value === 'all' }),
  });
}
