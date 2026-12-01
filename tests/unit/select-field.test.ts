import { Select } from '@effect/ui-kit';
import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing';
import { Story } from '@effect/ui/testing';
import { assert, it } from '@effect/vitest';
import { Effect } from 'effect';
import { SelectField } from '../../src/ui/select-field';

// The contract of SelectField that a replacement component must keep:
// the accessible name, the selected value, the open state, and one Changed event for each pick.

const props = {
  label: 'Location or region',
  name: 'place',
  value: 'all',
  options: [
    { value: 'all', label: 'Any' },
    { value: 'Berlin', label: 'Berlin' },
    { value: 'Lagos', label: 'Lagos' },
  ],
};

it.effect('opens, closes, and emits one Changed event for a pick', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(SelectField, props);
    story.send({ _tag: 'Opened' });
    assert.strictEqual(story.model, true);
    story.send({ _tag: 'Closed' });
    assert.strictEqual(story.model, false);
    story.send({ _tag: 'Opened' }).send({ _tag: 'Picked', value: 'Berlin' }).emitted({ _tag: 'Changed', value: 'Berlin' });
    assert.strictEqual(story.model, false);
  }));

it.effect('maps the select events to its own messages through the view', () =>
  Effect.gen(function* () {
    const trigger = HtmlLocator.role('combobox', { name: 'Location or region' });
    const scene = yield* HtmlScene.make(SelectField, props);
    scene.expect(trigger).toExist()
      .expect(trigger).toHaveAttribute('aria-expanded', 'false')
      .childEmit(Select, { _tag: 'RequestedOpen', reason: 'trigger-press' })
      .expect(trigger).toHaveAttribute('aria-expanded', 'true')
      .childEmit(Select, { _tag: 'Picked', value: 'Lagos', reason: 'item-press' })
      .emitted({ _tag: 'Changed', value: 'Lagos' })
      .expect(trigger).toHaveAttribute('aria-expanded', 'false');
  }));
