import { Head } from '@effect/ui';
import { Html } from '@effect/ui/html';
import { Schema } from 'effect';
import { ArrowUpRight, BookOpen, Users } from 'lucide';
import { icon } from '../../../ui/icon';
import { routeLink } from '../../../ui/page';

export const HomePage = Html.component({
  name: 'FieldQuestHome',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ({ model }) => model,
  head: () => [Head.title('Field Quest · Big Tech Club')],
  view: (h) => h.section.class('quest-home').attr('data-review-id', 'home-hero').children(
    h.h1('AI engineering', h.br, 'in the field.'),
    h.p.class('intro').children('Follow a help-center assistant from its first design to release. Meet the people working on problems like yours.'),
    h.div.class('quest-trails').children(
      routeLink(h, '/book').attrs({ 'data-review-id': 'trail-link', 'data-review-key': 'book' })
        .children(icon(h, BookOpen), h.strong('Read the book'), h.span('The free AI Engineering Atlas'), icon(h, ArrowUpRight)),
      routeLink(h, '/members').attrs({ 'data-review-id': 'trail-link', 'data-review-key': 'members' })
        .children(icon(h, Users), h.strong('Find members'), h.span('Browse by specialty, interest, or location'), icon(h, ArrowUpRight)),
    ),
  ),
});
