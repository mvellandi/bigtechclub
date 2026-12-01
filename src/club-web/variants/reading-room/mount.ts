import { Router } from '@effect/ui';
import { BrowserHost, BrowserRouter } from '@effect/ui/html';
import { Effect, Layer } from 'effect';
import { clubFixtureLayer, clubQueries } from '../../../data/club-fixtures';
import { applicationRoot, launchApplication } from '../../../ui/mount';
import { readingRoomRoute as routes } from '../../route-definitions';
import { ReadingRoom } from './reading-room';

export function mountReadingRoom(hot?: ImportMeta['hot']) {
  const documentUrl = window.location.href;
  const url = new URL(documentUrl);
  url.hash = '';

  return launchApplication(BrowserHost.mount(
    ReadingRoom,
    Router.props(routes).pipe(Effect.map(({ route }) => ({ route, documentUrl: url.href }))),
    applicationRoot(),
  ).pipe(
    Layer.provide(BrowserRouter.layerHash({ routes })),
    Layer.provide(clubQueries),
    Layer.provide(clubFixtureLayer(url.searchParams.get('scenario'))),
  ), hot);
}
