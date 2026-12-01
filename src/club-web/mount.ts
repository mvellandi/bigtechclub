import { Router } from '@effect/ui';
import { BrowserHost, BrowserRouter } from '@effect/ui/html';
import { Effect, Layer } from 'effect';
import { clubFixtureLayer, clubQueries } from '../data/club-fixtures';
import { applicationRoot, launchApplication } from '../ui/mount';
import { savedTheme } from '../ui/theme-switcher';
import { ClubWeb } from './app';
import { clubRoute as routes } from './route-definitions';

export function mountClub(design: 'pocket-atlas' | 'field-quest', hot?: ImportMeta['hot']) {
  const url = new URL(window.location.href);
  url.hash = '';
  const theme = savedTheme();
  return launchApplication(BrowserHost.mount(
    ClubWeb,
    Router.props(routes).pipe(Effect.map(({ route }) => ({ route, design, documentUrl: url.href, theme }))),
    applicationRoot(),
  ).pipe(
    Layer.provide(BrowserRouter.layerHash({ routes, focus: false })),
    Layer.provide(clubQueries),
    Layer.provide(clubFixtureLayer(url.searchParams.get('scenario'))),
  ), hot);
}
