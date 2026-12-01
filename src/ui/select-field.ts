import { UiSchema } from '@effect/ui';
import { Html } from '@effect/ui/html';
import { Select } from '@effect/ui-kit';
import { Schema } from 'effect';
import { Check, ChevronDown } from 'lucide';
import { icon } from './icon';

const Message = UiSchema.TaggedEnum({
  Opened: {},
  Closed: {},
  Picked: { value: Schema.String },
});
const Events = UiSchema.TaggedEnum({ Changed: { value: Schema.String } });
const Item = Schema.Struct({ value: Schema.String, label: Schema.String });

export const SelectField = Html.component({
  name: 'SelectField',
  props: Schema.Struct({
    label: Schema.String,
    name: Schema.String,
    value: Schema.String,
    options: Schema.Array(Item),
  }),
  model: Schema.Boolean,
  message: Message,
  events: Events,
}).make({
  init: () => false,
  update: {
    Opened: () => true,
    Closed: () => false,
    Picked: ($, { value }) => $.set(false).emit(Events.Changed({ value })),
  },
  view: (h, open) => {
    const { name, label, value, options } = h.props;
    return Select(h, {
      props: { name, open, value, items: options },
      onEmit: {
        RequestedOpen: () => Message.Opened(),
        RequestedClose: () => Message.Closed(),
        Picked: ({ value: chosen }) => typeof chosen === 'string' ? Message.Picked({ value: chosen }) : undefined,
        Settled: () => undefined,
      },
      view: (select) => h.div.class('field').children(
        select.label(h.div.class('field-label')).children(label),
        select.trigger(h.button.class('select-trigger')).children(
          select.value(h.span),
          select.icon(h.span).children(icon(h, ChevronDown)),
        ),
        select.positioner(h.div.class('select-positioner')).children(
          select.popup(h.div.class('select-content')).children(options.map(item =>
            select.item({ element: h.div.class('select-item'), value: item.value }).children(
              select.itemText(h.div).children(item.label),
              select.itemIndicator({ element: h.span, value: item.value })?.children(icon(h, Check)),
            ),
          )),
        ),
      ),
    });
  },
});
