import { Route } from '@effect/ui';
import { Option, Schema } from 'effect';

const optionalText = Schema.optionalKey(Schema.String);
const filters = { place: optionalText, specialty: optionalText, interest: optionalText };
const slug = { slug: Schema.String };

export const clubRoute = Route.union({
  home: Route.make('/'),
  book: Route.make('/book'),
  landscape: Route.make('/book/landscape'),
  printEdition: Route.make('/book/print'),
  chapter: Route.make('/book/:slug', { params: slug, search: { section: optionalText } }),
  members: Route.make('/members', { search: filters }),
  member: Route.make('/members/:slug', { params: slug, search: filters }),
  live: Route.make('/live'),
  contribute: Route.make('/live/apply', { search: { format: optionalText } }),
  mission: Route.make('/mission'),
  notFound: Route.make('/*'),
});

export const readingRoomRoute = /* @__PURE__ */ clubRoute.subset(['home', 'book', 'chapter', 'notFound']);

export function matchClubRoute(routes: typeof clubRoute | typeof readingRoomRoute, url: string) {
  const result = routes.parse(routes.base() + url);
  if (Option.isSome(result) && result.value._tag !== 'notFound') return result.value._tag === 'printEdition' ? 'print' : result.value._tag;
}
