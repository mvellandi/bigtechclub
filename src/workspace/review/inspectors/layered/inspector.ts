// The layered inspector is a design exercise. It starts from an empty panel and adds one layer of
// information or control at a time. Each layer answers one question for the reviewer. Select a
// layer with the board URL parameter `layer`. A layer shows its own content and every layer below it.
import { Html } from '@effect/ui/html';
import { NumberField, ToggleGroup } from '@effect/ui-kit';
import {
  AlignCenterVertical, AlignEndVertical, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart, AlignHorizontalSpaceBetween, AlignStartVertical, ArrowDown, ArrowRight,
  Baseline, LayoutGrid, Monitor, MoveHorizontal, RotateCcw, Smartphone, Square, StretchVertical, Tablet,
  type IconNode,
} from 'lucide';
import { icon } from '../../../../ui/icon';
import { findChange, type Board, type Selected } from '../../board-state';
import { Message } from '../../board-message';
import { mediaOptions } from '../../change-set';
import { selectorFor } from '../../selection';
import './layered.css';

interface Choice { value: string; label: string; icon: IconNode }

const displayChoices: Choice[] = [
  { value: 'block', label: 'Block', icon: Square },
  { value: 'flex', label: 'Flex', icon: ArrowRight },
  { value: 'grid', label: 'Grid', icon: LayoutGrid },
];
const directionChoices: Choice[] = [
  { value: 'row', label: 'Row', icon: ArrowRight },
  { value: 'column', label: 'Column', icon: ArrowDown },
];
const alignChoices: Choice[] = [
  { value: 'start', label: 'Start', icon: AlignStartVertical },
  { value: 'center', label: 'Center', icon: AlignCenterVertical },
  { value: 'end', label: 'End', icon: AlignEndVertical },
  { value: 'stretch', label: 'Stretch', icon: StretchVertical },
  { value: 'baseline', label: 'Baseline', icon: Baseline },
];
const justifyChoices: Choice[] = [
  { value: 'start', label: 'Start', icon: AlignHorizontalJustifyStart },
  { value: 'center', label: 'Center', icon: AlignHorizontalJustifyCenter },
  { value: 'end', label: 'End', icon: AlignHorizontalJustifyEnd },
  { value: 'space-between', label: 'Space between', icon: AlignHorizontalSpaceBetween },
];
const widthIcons: IconNode[] = [MoveHorizontal, Smartphone, Tablet, Monitor];

// CSS reports some keywords with a prefix or an alias. Map them to the value of one choice.
const aliases: Record<string, string> = {
  'flex-start': 'start', 'flex-end': 'end', 'inline-flex': 'flex', 'inline-grid': 'grid', 'inline-block': 'block',
  'row-reverse': 'row', 'column-reverse': 'column',
};
const choiceValue = (value: string) => aliases[value] ?? value;

function current(model: Board, selected: Selected, property: string) {
  const change = findChange(model, selected, model.scope, property);
  const before = selected.before[property] ?? '';
  return { before, value: change?.style?.after ?? before, changed: Boolean(change) };
}

function resetButton(h: Html.H<Message>, property: string, label: string, before: string) {
  return h.button.class('reset').attrs({ type: 'button', 'aria-label': `Reset ${label}`, title: `Reset to ${before}` })
    .on('click', Message.PropertyChanged({ property, value: before }))
    .children(icon(h, RotateCcw, { size: 14 }));
}

/** A labeled row of icon buttons that sets one CSS property. */
function choiceRow(h: Html.H<Message>, model: Board, selected: Selected, property: string, label: string,
  choices: Choice[], disabledNote?: string) {
  const { before, value, changed } = current(model, selected, property);
  const pressed = choiceValue(value);
  return h.div.class(changed ? 'control changed' : 'control').children(
    h.span.class('control-label').attr('id', `layered-${property}`).children(label),
    ToggleGroup(h, {
      key: property,
      props: { value: choices.some(choice => choice.value === pressed) ? [pressed] : [], items: choices.map(({ value }) => ({ value })),
        disabled: Boolean(disabledNote) },
      onEmit: ({ value: next }) => next[0] === undefined ? undefined : Message.PropertyChanged({ property, value: next[0] }),
      view: group => group.root(h.div.class('choices').attr('aria-labelledby', `layered-${property}`)).children(
        choices.map(choice => group.item({
          element: h.button.attrs({ 'aria-label': choice.label, title: choice.label }).children(icon(h, choice.icon, { size: 16 })),
          value: choice.value,
        })),
      ),
    }),
    changed ? resetButton(h, property, label, before) : h.span,
    disabledNote && h.small.class('hint').children(disabledNote),
  );
}

function gapField(h: Html.H<Message>, model: Board, selected: Selected) {
  const { before, value, changed } = current(model, selected, 'gap');
  const pixels = Number.parseFloat(value);
  return h.div.class(changed ? 'control changed' : 'control').children(
    NumberField(h, {
      key: 'gap',
      props: { value: Number.isFinite(pixels) ? pixels : 0, min: 0, step: 1, largeStep: 8, locale: 'en-US' },
      onEmit: {
        Updated: ({ value: next }) => next === null ? undefined : Message.PropertyChanged({ property: 'gap', value: `${next}px` }),
        Committed: () => undefined,
      },
      view: field => field.root(h.div.class('number')).children(
        field.scrubArea({ element: h.span.class('control-label scrub') }).children(
          h.label.attr('for', 'layered-gap').children('Gap'),
          field.scrubAreaCursor(h.span.class('scrub-cursor'))?.children(icon(h, MoveHorizontal, { size: 16 })),
        ),
        field.group(h.div.class('stepper')).children(
          field.decrement({ element: h.button.attr('aria-label', 'Decrease gap') }).children('−'),
          field.input(h.input.id('layered-gap')),
          h.span.class('unit').children('px'),
          field.increment({ element: h.button.attr('aria-label', 'Increase gap') }).children('+'),
        ),
      ),
    }),
    changed ? resetButton(h, 'gap', 'Gap', before) : h.span,
  );
}

function targetLayer(h: Html.H<Message>, model: Board, selected: Selected, variantName: string) {
  const { identity } = selected;
  const { scope } = model;
  const count = scope.instances === 'all' ? selected.matchingCount : 1;
  const selectedSelector = selectorFor(identity, 'one');
  const media = mediaOptions.find(option => option.value === scope.media) ?? mediaOptions[0];
  return h.section.class('layer target').attr('aria-label', 'Target').children(
    h.p.class('summary').children(
      h.strong(identity.label),
      h.span(`${count} ${count === 1 ? 'element' : 'elements'} · ${variantName} · ${media.label}`),
    ),
    h.nav.class('crumbs').attr('aria-label', 'Element path').children(
      selected.crumbs.map(crumb => h.button.key(crumb.selector).attrs({
        type: 'button', 'aria-current': crumb.selector === selectedSelector ? 'true' : undefined,
      }).on('click', Message.ChoseAncestor({ selector: crumb.selector })).children(crumb.label)),
    ),
    identity.reviewKey && h.div.class('control').children(
      h.span.class('control-label').attr('id', 'layered-instances').children('Elements'),
      ToggleGroup(h, {
        key: 'instances',
        props: { value: [scope.instances], items: [{ value: 'one' }, { value: 'all' }] },
        onEmit: ({ value }) => value[0] === 'one' || value[0] === 'all'
          ? Message.ScopeChanged({ scope: { ...scope, instances: value[0] } })
          : undefined,
        view: group => group.root(h.div.class('choices text').attr('aria-labelledby', 'layered-instances')).children(
          group.item({ element: h.button.children('This one'), value: 'one' }),
          group.item({ element: h.button.children(`Every ${identity.reviewId}`), value: 'all' }),
        ),
      }),
    ),
    h.div.class('control').children(
      h.span.class('control-label').attr('id', 'layered-widths').children('Widths'),
      ToggleGroup(h, {
        key: 'widths',
        props: { value: [scope.media], items: mediaOptions.map(option => ({ value: option.value })) },
        onEmit: ({ value }) => value[0] === undefined ? undefined : Message.ScopeChanged({ scope: { ...scope, media: value[0] } }),
        view: group => group.root(h.div.class('choices').attr('aria-labelledby', 'layered-widths')).children(
          mediaOptions.map((option, index) => group.item({
            element: h.button.attrs({ 'aria-label': option.label, title: option.label }).children(icon(h, widthIcons[index], { size: 16 })),
            value: option.value,
          })),
        ),
      }),
    ),
  );
}

function layoutLayer(h: Html.H<Message>, model: Board, selected: Selected) {
  const display = choiceValue(current(model, selected, 'display').value);
  const arranges = display === 'flex' || display === 'grid';
  const arrangeNote = arranges ? undefined : 'Choose Flex or Grid to arrange the children.';
  return h.section.class('layer layout').attr('aria-labelledby', 'layered-layout-title').children(
    h.h3.id('layered-layout-title').children('Layout'),
    choiceRow(h, model, selected, 'display', 'Display', displayChoices),
    choiceRow(h, model, selected, 'flex-direction', 'Direction', directionChoices,
      display === 'flex' ? undefined : 'Direction applies to Flex.'),
    choiceRow(h, model, selected, 'align-items', 'Align', alignChoices, arrangeNote),
    choiceRow(h, model, selected, 'justify-content', 'Justify', justifyChoices, arrangeNote),
    gapField(h, model, selected),
  );
}

const detailProperties = ['display', 'flex-direction', 'align-items', 'justify-content', 'gap'];

function detailsLayer(h: Html.H<Message>, model: Board, selected: Selected) {
  const { routeId, viewport, source, state } = selected;
  return h.section.class('layer details').attr('aria-label', 'Note and details').children(
    h.label.class('note').children('Note', h.textarea.attrs({
      rows: '3', placeholder: 'Describe the intent, or a change the controls cannot express.',
    }).value(model.note).on('input', ({ value }) => Message.NoteEdited({ note: value }))),
    h.div.class('actions').children(
      h.button.attr('type', 'button').on('click', Message.NoteSaved()).children('Save note'),
      h.button.attr('type', 'button').on('click', Message.ClearedSelection()).children('Clear selection'),
    ),
    h.details(
      h.summary('CSS and runtime'),
      h.dl(
        detailProperties.map(property => {
          const { before, value, changed } = current(model, selected, property);
          return h.div.key(property).children(h.dt(h.code(property)), h.dd(changed ? `${before} → ${value}` : before));
        }),
        h.div(h.dt('Route'), h.dd(routeId ?? '—')),
        h.div(h.dt('Viewport'), h.dd(`${viewport.width} × ${viewport.height}`)),
        h.div(h.dt('Component'), h.dd(source?.component ?? '—', source?.instancePath && h.code(source.instancePath))),
        h.div(h.dt('Log entry'), h.dd(state ? `#${state.seq}` : '—')),
      ),
    ),
  );
}

export function layeredInspector(h: Html.H<Message>, model: Board, variantName: string) {
  const { selected, layer } = model;
  return h.section.class('layered-inspector').attrs({ 'aria-label': 'Inspector', 'data-layer': String(layer) }).children(
    layer >= 1 && (selected
      ? [
        targetLayer(h, model, selected, variantName),
        layer >= 2 && layoutLayer(h, model, selected),
        layer >= 3 && detailsLayer(h, model, selected),
      ]
      : h.p.class('empty').children('Select an element in a preview.')),
  );
}
