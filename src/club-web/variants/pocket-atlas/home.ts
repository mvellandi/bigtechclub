import { Command, Component, Head, UiSchema } from '@effect/ui';
import { Html } from '@effect/ui/html';
import { Effect, Schema } from 'effect';
import { ArrowRight, BookOpen, CalendarDays, HeartHandshake, Radio, Users } from 'lucide';
import { GetHome } from '../../../data/club-fixtures';
import { AtlasMap } from '../../../ui/atlas-map';
import { chapterList, MemberCard } from '../../../ui/content';
import { icon } from '../../../ui/icon';
import { buttonLink, errorState, routeLink } from '../../../ui/page';

const Message = UiSchema.TaggedEnum({ Retry: {} });
const retry = Command.make('RetryHome', {}, () => GetHome.invalidate().pipe(Effect.as(Component.noop)));

export const HomePage = Html.component({
  name: 'PocketAtlasHome',
  model: Schema.Struct({}),
  message: Message,
  queries: { home: { query: GetHome, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: { Retry: ($) => $.run(retry.make()) },
  head: () => [Head.title('Big Tech Club')],
  view: (h) => {
    const query = h.queries.home;
    const data = query._tag === 'Success' ? query.value : undefined;
    return h.div(
      h.section.class('hero').attr('data-review-id', 'home-hero').children(
        h.div.class('hero-copy').children(
          h.p.class('eyebrow').children('An open field guide to AI engineering'),
          h.h1('Find your way.', h.br, h.span.class('accent-word').children('Build with care.')),
          h.p.class('intro').children('Read a free book about making useful AI systems. Meet people who share your questions. Learn in the open, one well-marked trail at a time.'),
          h.div.class('actions').children(
            buttonLink(h, '/book', 'primary', 'lg').children(icon(h, BookOpen), 'Read the book'),
            buttonLink(h, '/members', 'outline', 'lg').children(icon(h, Users), 'Find members'),
          ),
          h.p.class('hero-note').children(icon(h, HeartHandshake), 'Independent, public, and free to explore.'),
        ),
        h.div.class('hero-visual atlas-frame').children(
          AtlasMap(h, { props: { chapters: data?.book.chapters ?? [], interactive: true } }),
          h.div.class('atlas-meta').children(h.strong('The AI Engineering Atlas'), h.span('Vol. 01 · Five regions')),
        ),
      ),
      query._tag === 'Initial' && h.p.class('sr-only').attr('role', 'status').children('Loading the club overview'),
      query._tag === 'Failure' && errorState(h, Message.Retry()),
      data && [
        h.section.class('section split-feature rule').children(
          h.div(
            h.p.class('eyebrow').children('The book'),
            h.h2('A shared map for unfamiliar terrain.'),
            h.p('Follow a support team as it turns an idea into a service. Each chapter gives you a practical outcome, a field note, and a short knowledge check.'),
            h.div.class('actions').children(buttonLink(h, '/book/landscape', 'outline').children('Explore the landscape', icon(h, ArrowRight))),
          ),
          chapterList(h, data.book.chapters),
        ),
        h.section.class('section').children(
          h.div.class('section-heading').children(
            h.div(h.p.class('eyebrow').children('The directory'), h.h2('Meet your fellow travelers.')),
            routeLink(h, '/members').children('Browse all members', icon(h, ArrowRight)),
          ),
          h.div.class('member-grid').children(data.members.map(member =>
            MemberCard(h, { key: member.slug, props: { member, filters: {} } }),
          )),
        ),
        h.section.class('section broadcast').children(
          h.div(
            h.p.class('eyebrow').children(icon(h, Radio), ' On the livestream'),
            h.h2(data.program.upcoming.title),
            h.p.class('intro').children(data.program.upcoming.description),
            h.div.class('actions').children(buttonLink(h, '/live', 'outline').children('See the session', icon(h, ArrowRight))),
          ),
          h.div.class('broadcast-time').children(icon(h, CalendarDays), h.div(
            h.strong(data.program.upcoming.date),
            h.p(data.program.upcoming.duration, h.br, 'Online · Free to attend'),
          )),
        ),
        h.section.class('section mission-strip rule').children(
          icon(h, HeartHandshake),
          h.div(h.h3('Make AI engineering easier to learn.'), h.p('Keep the book open to everyone and send print proceeds after expenses to a digital literacy charity.')),
          buttonLink(h, '/mission', 'ghost').children('About the club', icon(h, ArrowRight)),
        ),
      ],
    );
  },
});
