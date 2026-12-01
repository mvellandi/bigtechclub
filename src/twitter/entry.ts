import { Command, Component, Query, UiSchema } from '@effect/ui';
import { BrowserHost, Html } from '@effect/ui/html';
import { Effect, Layer, Schema } from 'effect';
import { applicationRoot, launchApplication } from '../ui/mount';
import { defaultVariant } from './default';
import { GetProfile, profileFixtureLayer } from '../data/twitter-fixtures';
import type { VariantDefinition } from './variant';

const Message = UiSchema.TaggedEnum({ Retry: {} });
const retry = Command.make('RetryProfile', {}, () => GetProfile.invalidate().pipe(Effect.as(Component.noop)));

const twitter = (variant: VariantDefinition) => Html.component({
  name: 'Twitter',
  model: Schema.Struct({}),
  message: Message,
  queries: { profile: { query: GetProfile, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: { Retry: ($) => $.run(retry.make()) },
  view: (h) => {
    const profile = h.queries.profile;
    const error = () => h.main(
      h.p.attr('role', 'alert').children('The profile could not be loaded.'),
      h.button.on('click', Message.Retry()).children('Try again'),
    );
    const loading = () => h.main(h.p.attr('role', 'status').children('Loading profile'));
    if (profile._tag === 'Initial') return loading();
    if (profile._tag === 'Failure') return error();
    return variant.component(h, {
      props: { profile: profile.value },
      fallback: (result) => result._tag === 'Failure'
        ? h.main(h.p.attr('role', 'alert').children('The profile page could not be loaded. Reload the page to try again.'))
        : loading(),
    });
  },
});

async function start() {
  const active = import.meta.env.DEV
    ? (await import('./variants.dev')).developmentVariant()
    : defaultVariant;
  const scenario = new URLSearchParams(window.location.search).get('scenario');

  return launchApplication(BrowserHost.mount(twitter(active), {}, applicationRoot()).pipe(
    Layer.provide(Layer.merge(GetProfile.layer, Query.layer())),
    Layer.provide(profileFixtureLayer(active.name, active.fixture(scenario))),
  ), import.meta.hot);
}

void start();

if (import.meta.hot) import.meta.hot.accept();
