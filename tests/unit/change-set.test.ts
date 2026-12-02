import { Schema } from 'effect';
import { expect, test } from 'vitest';
import { Change, changeKey, changesCss, textDrafts, upsertChange } from '../../src/workspace/review/change-set.ts';

const change = (interaction: Change['scope']['interaction'], after: string): Change => ({
  id: interaction, updatedAt: '2026-12-02T10:00:00Z', app: 'Club Web', variant: 'pocket-atlas', variantName: 'Pocket Atlas',
  routeId: 'home', path: '/', url: '/club-web/#/', scenario: null, viewport: { width: 390, height: 844 },
  element: {
    reviewId: null, reviewKey: null, anchor: 'main', path: 'div > a.button', label: 'main › a.button',
    selector: 'main > div > a.button', text: 'Explore the landscape', source: null, state: null,
  },
  scope: { instances: 'one', media: '', interaction }, action: null,
  style: { property: 'background-color', before: 'rgba(0, 0, 0, 0)', after }, text: null, note: null,
});

test('a change recorded before interaction states decodes as a base change', () => {
  const { scope: { interaction: _interaction, ...scope }, ...rest } = change('base', 'red');
  expect(Schema.decodeUnknownSync(Change)({ ...rest, scope }).scope.interaction).toBe('base');
});

test('base and hover changes to one property are separate drafts', () => {
  const base = change('base', 'white');
  const hover = change('hover', 'red');
  expect(changeKey(base)).not.toBe(changeKey(hover));
  expect(upsertChange([base], hover)).toEqual([base, hover]);
});

test('a hover draft styles the real and the forced hover state', () => {
  expect(changesCss([change('base', 'white'), change('hover', 'red')]).split('\n')).toEqual([
    'main > div > a.button { background-color: white !important; }',
    'main > div > a.button:hover, main > div > a.button[data-review-force-hover] { background-color: red !important; }',
  ]);
});

test('focus and pressed drafts style keyboard focus and the active state', () => {
  expect(changesCss([change('focus', 'green'), change('pressed', 'blue')]).split('\n')).toEqual([
    'main > div > a.button:focus-visible, main > div > a.button[data-review-force-focus] { background-color: green !important; }',
    'main > div > a.button:active, main > div > a.button[data-review-force-active] { background-color: blue !important; }',
  ]);
});

test('a change recorded before component states decodes without an action', () => {
  const { action: _action, ...rest } = change('base', 'red');
  expect(Schema.decodeUnknownSync(Change)(rest).action).toBeNull();
});

test('a variant shows its own text drafts after drafts for every variant', () => {
  const text = (variant: string, variants: 'this' | 'all', after: string): Change => ({
    ...change('base', 'red'), id: variant + variants, variant, style: null, text: { before: 'Session archive', after, variants },
  });
  const changes = [text('pocket-atlas', 'this', 'Atlas'), text('field-quest', 'all', 'Everyone'), text('field-quest', 'this', 'Quest')];
  expect(textDrafts(changes, 'Club Web', 'pocket-atlas').map(draft => draft.text)).toEqual(['Everyone', 'Atlas']);
  expect(textDrafts(changes, 'Club Web', 'field-quest').map(draft => draft.text)).toEqual(['Everyone', 'Quest']);
  expect(changeKey(changes[0])).toContain('#text');
});
