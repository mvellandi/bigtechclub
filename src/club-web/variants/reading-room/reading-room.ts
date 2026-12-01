import { Command, Component, Head, Router, UiSchema } from '@effect/ui';
import { Html, HtmlCommand } from '@effect/ui/html';
import { Effect, Schema } from 'effect';
import { BookOpen } from 'lucide';
import { GetBook } from '../../../data/club-fixtures';
import { icon } from '../../../ui/icon';
import { readingRoomRoute as routes } from '../../route-definitions';
import { article, contents, contentsLink } from './reading-view';
import './reading-room.css';

const VariantSwitcher = import.meta.env.DEV
  ? Component.lazy('VariantSwitcher', () => import('../../variant-switcher.dev').then(module => module.VariantSwitcher))
  : null;
const main = Html.ref('ReadingRoomMain', 'main');
const focus = (preventScroll: boolean) => HtmlCommand.focus(main, () => Component.noop, { preventScroll });
const redirect = Router.navigable(routes).home.replace().pipe(Command.asNoop);
const Message = UiSchema.TaggedEnum({
  Navigated: { route: routes },
  FocusMain: {},
  Retry: {},
});
const retry = Command.make('RetryBook', {}, () => GetBook.invalidate().pipe(Effect.as(Component.noop)));

export const ReadingRoom = Html.component({
  name: 'ReadingRoom',
  props: Schema.Struct({ route: routes, documentUrl: Schema.String }),
  model: routes,
  message: Message,
  queries: {
    book: { query: GetBook, args: () => ({}) },
  },
}).make({
  init: ($) => $.set($.props.route).run($.props.route._tag === 'book' ? redirect : focus(true)),
  update: {
    Navigated: ($, { route }) => $.set(route).run(route._tag === 'book' ? redirect : focus(true)),
    FocusMain: ($) => $.run(focus(false)),
    Retry: ($) => $.run(retry.make()),
  },
  subscriptions: ({ model }) => [Router.subscription(routes, model, route => Message.Navigated({ route }))],
  head: ({ model, queries }) => {
    if (model._tag === 'chapter' && queries.book._tag === 'Success') {
      const chapter = queries.book.value.chapters.find(entry => entry.slug === model.params.slug);
      return [Head.title(`${chapter?.title ?? 'Chapter not found'} · Reading Room · Big Tech Club`)];
    }
    const title = model._tag === 'home'
      ? 'AI Engineering Atlas · Reading Room'
      : model._tag === 'notFound' ? 'Page not found · Reading Room' : 'Reading Room';
    return [Head.title(`${title} · Big Tech Club`)];
  },
  view: (h, route) => {
    const book = h.queries.book;
    const record = book._tag === 'Success' && route._tag === 'chapter'
      ? book.value.chapters.find(entry => entry.slug === route.params.slug)
      : undefined;
    return h.div.class('reading-room').children(
      h.div.class('rr-shell').children(
        h.button.class('rr-skip').attr('type', 'button').on('click', Message.FocusMain()).children('Skip to content'),
        h.header.class('rr-header').children(
          h.div.class('rr-header-inner').children(
            h.a.class('rr-brand').attrs({ href: routes.home.href(), 'aria-label': 'Reading Room Big Tech Club home' })
              .children(icon(h, BookOpen), h.span(h.strong('Reading Room'), ' ', h.small('Big Tech Club'))),
            h.nav.attr('aria-label', 'Reading Room navigation').children(
              h.a.attrs({ href: routes.home.href(), 'aria-current': route._tag === 'home' ? 'page' : undefined }).children('Table of contents'),
            ),
          ),
        ),
        h.main.class('rr-main').ref(main).id('main-content').attrs({
          tabindex: '-1',
          'data-route-id': route._tag === 'notFound' ? undefined : route._tag,
        }).children(
          route._tag === 'notFound' ? h.section.class('rr-message').attr('data-review-id', 'not-found').children(
            h.p.class('rr-overline').children('Reading Room'),
            h.h1('Page not found'),
            h.p('Reading Room contains only the AI Engineering Atlas.'),
            contentsLink(h, 'Open table of contents'),
          ) : book._tag === 'Initial' ? h.p.class('rr-loading').attr('role', 'status')
            .children(route._tag === 'chapter' ? 'Opening the chapter…' : 'Opening the table of contents…')
            : book._tag === 'Failure' ? h.div.class('rr-message').attr('role', 'alert').children(
              h.p.class('rr-overline').children('Reading Room'),
              h.h1('The book could not be opened.'),
              h.p('Check the connection and try the request again.'),
              h.button.class('rr-retry').attr('type', 'button').on('click', Message.Retry()).children('Try again'),
            ) : route._tag === 'chapter' ? record ? article(h, book.value, record)
              : h.section.class('rr-message').attr('data-review-id', 'not-found').children(
                h.p.class('rr-overline').children('AI Engineering Atlas'),
                h.h1('Chapter not found'),
                h.p('This address does not match a chapter in the book.'),
                contentsLink(h),
              ) : contents(h, book.value),
        ),
        h.footer.class('rr-footer').children(h.p('AI Engineering Atlas'), h.p('A free book from Big Tech Club.')),
      ),
      VariantSwitcher && VariantSwitcher(h, {
        props: { active: 'reading-room', path: routes.print(route).replace(/^#/, ''), documentUrl: h.props.documentUrl },
      }),
    );
  },
});
