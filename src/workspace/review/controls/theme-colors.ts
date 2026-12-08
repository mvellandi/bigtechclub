// A list of the page's named colors, with a swatch for each.
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Select } from 'effect/ui/kit';
import { Schema } from 'effect';
import { Check, SwatchBook } from 'lucide';
import { icon } from '../../../ui/icon';
import { targetsOf, type Board } from '../board-state';
import { NamedColor } from './named-colors';

/** The colors that every selected variant has. The inspector shows the values of the first. */
export function sharedColors(model: Board): readonly NamedColor[] {
  const [first, ...others] = targetsOf(model);
  return first?.colors.filter(color => others.every(target => target.colors.some(entry => entry.name === color.name))) ?? [];
}

const Message = UiSchema.TaggedEnum({ Opened: {}, Closed: {}, Picked: { name: Schema.String } });
const Events = UiSchema.TaggedEnum({ Chosen: { name: Schema.String } });

export const ThemeColorSelect = Html.component({
  name: 'ThemeColorSelect',
  props: Schema.Struct({ label: Schema.String, value: Schema.NullOr(Schema.String), colors: Schema.Array(NamedColor) }),
  model: Schema.Boolean,
  message: Message,
  events: Events,
}).make({
  init: () => false,
  update: {
    Opened: () => true,
    Closed: () => false,
    Picked: ($, { name }) => $.set(false).emit(Events.Chosen({ name })),
  },
  view: (h, open) => {
    const { label, value, colors } = h.props;
    return Select(h, {
      props: { open, value, alignItemWithTrigger: false, sideOffset: 4, items: colors.map(({ name }) => ({ value: name, label: name })) },
      onEmit: {
        RequestedOpen: () => Message.Opened(),
        RequestedClose: () => Message.Closed(),
        Picked: ({ value: name }) => typeof name === 'string' ? Message.Picked({ name }) : undefined,
        Settled: () => undefined,
      },
      view: select => h.span.class('theme-color').children(
        select.trigger(h.button.class('icon-button').attrs({ 'aria-label': label, title: label })).children(icon(h, SwatchBook, { size: 14 })),
        select.positioner(h.div.class('theme-color-positioner')).children(
          select.popup(h.div.class('theme-color-popup')).children(colors.map(({ name, hex }) =>
            select.item({ element: h.div.class('theme-color-item'), value: name }).children(
              h.span.class('swatch').style({ background: hex }),
              select.itemText(h.div).children(name),
              select.itemIndicator({ element: h.span, value: name })?.children(icon(h, Check, { size: 12 })),
            ),
          )),
        ),
      ),
    });
  },
});
