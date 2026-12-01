import { Head } from '@effect/ui';
import { Html } from '@effect/ui/html';
import { Schema } from 'effect';
import { ArrowRight, BookOpen, Radio, Users } from 'lucide';
import { icon } from '../ui/icon';
import { buttonLink, pageIntro } from '../ui/page';

const principles = [
  { icon: BookOpen, title: 'Keep the book public', text: 'The book is free to read online. The proposed $20 print edition sends all proceeds after expenses to a digital literacy charity.', action: 'Read the book', to: '/book' },
  { icon: Users, title: 'Make people easy to find', text: 'Browse by location, specialty, and interest. Each member chooses what to share and where to send a reader next.', action: 'Find members', to: '/members' },
  { icon: Radio, title: 'Give good ideas airtime', text: 'Pitch a timed walkthrough, join a short interview, or bring a perspective to a topic the show is already covering.', action: 'Contribute to a session', to: '/live/apply' },
];

export const MissionPage = Html.component({
  name: 'MissionPage',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ({ model }) => model,
  head: () => [Head.title('The mission · Big Tech Club')],
  view: (h) => h.div.class('narrow').children(
    pageIntro(h, {
      eyebrow: 'An independent public club', title: 'Learn in the open. Help others find their way.',
      intro: 'Big Tech Club makes AI engineering education available to anyone and gives practitioners a place to find each other and share what they learn.',
    }),
    principles.map(item => h.section.class('section rule').children(
      icon(h, item.icon), h.h2(item.title), h.p.class('intro').children(item.text),
      h.div.class('actions').children(buttonLink(h, item.to, 'outline').children(item.action, icon(h, ArrowRight))),
    )),
  ),
});
