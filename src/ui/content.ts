import { Html } from '@effect/ui/html';
import { Schema } from 'effect';
import { ArrowRight, MapPin } from 'lucide';
import { clubRoute } from '../club-web/route-definitions';
import { Chapter, Member } from '../data/domain';
import { icon } from './icon';

const search = Schema.Struct(clubRoute.routes.member.search);

export const MemberCard = Html.component({
  name: 'MemberCard',
  props: Schema.Struct({ member: Member, filters: search }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ({ model }) => model,
  view: (h) => {
    const { member, filters } = h.props;
    const href = clubRoute.member.href({ params: { slug: member.slug }, search: filters });
    return h.div.class('card member-card').attrs({ 'data-slot': 'card', 'data-review-id': 'member-card', 'data-review-key': member.slug }).children(
      h.div.class('card-header').attr('data-slot', 'card-header').children(
        h.div.class('member-top').children(
          h.span.class('avatar').attr('aria-hidden', 'true').children(member.initials),
          h.span.class('badge badge-default').children(member.specialty),
        ),
        h.div.class('card-title').attr('data-slot', 'card-title').children(h.a.attr('href', href).children(member.name)),
        h.div.class('card-description').attr('data-slot', 'card-description').children(member.interest),
      ),
      h.div.class('card-content').attr('data-slot', 'card-content').children(
        h.p.class('member-focus').children(member.focus),
      ),
      h.div.class('card-footer member-place').children(icon(h, MapPin), `${member.city} · ${member.region}`),
    );
  },
});

export function chapterList<Msg>(h: Html.H<Msg>, chapters: readonly typeof Chapter.Type[]) {
  return h.ol.class('chapter-list').children(chapters.map((chapter, index) =>
    h.li.children(h.a.attr('href', clubRoute.chapter.href({ params: { slug: chapter.slug } })).children(
      h.span.class('chapter-number').children(String(index + 1).padStart(2, '0')),
      h.span(h.strong(chapter.title), h.small(chapter.region)),
      icon(h, ArrowRight),
    )),
  ));
}
