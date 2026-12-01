import { UiSchema } from '@effect/ui';
import { Html } from '@effect/ui/html';
import { Schema } from 'effect';
import { ArrowLeft, ArrowUpRight, Heart, Link as LinkIcon, Pin } from 'lucide';
import { icon } from '../ui/icon';
import { Post, Profile } from '../data/domain';
import './profile.css';

const Message = UiSchema.TaggedEnum({ Toggled: {} });
const date = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function avatar<Msg>(h: Html.H<Msg>) {
  return h.span.class('avatar').attr('aria-hidden', 'true').children('bc', h.span('.'));
}

const ProfilePost = Html.component({
  name: 'ProfilePost',
  props: Schema.Struct({ post: Post, name: Schema.String, handle: Schema.String }),
  model: Schema.Boolean,
  message: Message,
}).make({
  init: () => false,
  update: ({ model }) => !model,
  view: (h, liked) => {
    const { post, name, handle } = h.props;
    const likes = post.likes + Number(liked);
    return h.article(
      post.pinned && h.small.class('pin').children(icon(h, Pin, { size: 14 }), ' Pinned post'),
      h.div.class('post').children(
        avatar(h),
        h.div(
          h.strong(name), ' ',
          h.span.class('muted').children(handle, ' · ', h.time.attr('datetime', post.date).children(date.format(new Date(post.date)))),
          h.p(post.text),
          h.a.attr('href', post.link).children(post.label, ' ', icon(h, ArrowUpRight, { size: 14 })),
          h.button.class('like').attrs({ 'aria-label': `Like post, ${likes} likes`, 'aria-pressed': liked ? 'true' : 'false' })
            .on('click', Message.Toggled()).children(icon(h, Heart, { size: 17, fill: liked ? 'currentColor' : 'none' }), ` ${likes}`),
        ),
      ),
    );
  },
});

export const ProfilePage = Html.component({
  name: 'ProfilePage',
  props: Schema.Struct({ profile: Profile }),
  model: Schema.Boolean,
  message: Message,
}).make({
  init: () => false,
  update: ({ model }) => !model,
  view: (h, following) => {
    const profile = h.props.profile;
    return h.main(
      h.header(
        h.a.attrs({ href: '../', 'aria-label': import.meta.env.DEV ? 'Back to workspace' : 'Return to Big Tech Club' })
          .children(icon(h, ArrowLeft), import.meta.env.DEV && 'Workspace'),
        h.div(h.strong('Twitter profile'), h.small('Channel preview')),
      ),
      h.div.class('banner').attr('aria-hidden', 'true').children(h.span('Big Tech', h.br, h.i('Club.'))),
      h.section.class('identity').attr('aria-labelledby', 'profile-name').children(
        h.div.class('profile-actions').children(
          avatar(h),
          h.button.class('follow').attrs({ 'aria-label': 'Follow Big Tech Club', 'aria-pressed': following ? 'true' : 'false' })
            .on('click', Message.Toggled()).children(following ? 'Following' : 'Follow'),
        ),
        h.h1.id('profile-name').children(profile.name),
        h.span.class('muted').children(profile.handle),
        h.p(profile.bio),
        h.a.attr('href', '../club-web/').children(icon(h, LinkIcon, { size: 15 }), ' Club website'),
        h.p(h.strong(String(profile.followers + Number(following))), ' ', h.span.class('muted').children('followers')),
      ),
      h.section.attr('aria-labelledby', 'posts').children(
        h.h2.id('posts').children('Posts'),
        profile.posts.length === 0 && h.p.class('empty-posts').children('No posts yet.'),
        profile.posts.map(post => ProfilePost(h, { key: post.id, props: { post, name: profile.name, handle: profile.handle } })),
      ),
    );
  },
});
