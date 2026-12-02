import { Router } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing';
import { TestHost } from 'effect/ui/testing';
import { assert, it } from '@effect/vitest';
import { Effect, Layer } from 'effect';
import { TestClock } from 'effect/testing';
import { ClubWeb } from '../../src/club-web/app';
import { clubRoute as routes } from '../../src/club-web/route-definitions';
import { clubFixtureLayer, clubQueries } from '../../src/data/club-fixtures';
import { defaultCopy } from '../../src/pages/copy';

// Runs the directory filter journey on the Effect UI test host: no browser, real Commands and Queries,
// fixture data, and an in-memory router. The browser journey in tests/previews/interactions.spec.ts
// remains responsible for focus, popup placement, and appearance.

// The test host has no layout or focus. This fake HTML host accepts the element Commands the app issues.
const emptyRect = { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0 };
const testHtmlHost = Layer.succeed(Html.Host, {
  focus: () => {},
  blur: () => {},
  scrollIntoView: () => {},
  measure: () => emptyRect,
  select: () => {},
  requestSubmit: () => false,
  showPicker: () => false,
});

const ClubTest = (url: string) => Layer.mergeAll(
  Router.memory({ routes, url }),
  clubQueries.pipe(Layer.provide(clubFixtureLayer())),
  TestHost.layer(),
  testHtmlHost,
);

const props = Router.props(routes).pipe(Effect.map(({ route }) => ({
  route,
  design: 'pocket-atlas' as const,
  copy: defaultCopy,
  documentUrl: 'http://localhost/club-web/',
  theme: 'light' as const,
})));

const currentUrl = Effect.map(Router.Router, router => router.location().url);
const count = HtmlLocator.role('status');
const location = HtmlLocator.role('combobox', { name: 'Location or region' });

it.effect('directory filters narrow the members and keep the filter in the URL', () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(ClubWeb, props);
    yield* TestClock.adjust('1 second');
    yield* play.expect(count).toHaveText('8 members');

    yield* play.click(location);
    yield* play.click(HtmlLocator.role('option', { name: 'Berlin' }));
    yield* play.expect(count).toHaveText('2 members');
    assert.match(yield* currentUrl, /\/members\?place=Berlin$/);

    yield* play.click(HtmlLocator.role('button', { name: 'Reset filters' }));
    yield* play.expect(count).toHaveText('8 members');
    assert.match(yield* currentUrl, /\/members$/);
  }).pipe(Effect.provide(ClubTest(routes.members.href({ search: {} })))));

it.effect('a filter that matches no member shows the empty state', () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(ClubWeb, props);
    yield* TestClock.adjust('1 second');
    yield* play.expect(count).toHaveText('0 members');
    yield* play.click(HtmlLocator.role('button', { name: 'Reset all filters' }));
    yield* play.expect(count).toHaveText('8 members');
  }).pipe(Effect.provide(ClubTest(routes.members.href({ search: { place: 'Berlin', specialty: 'Retrieval' } })))));
