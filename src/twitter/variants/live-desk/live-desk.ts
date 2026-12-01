import { UiSchema } from '@effect/ui';
import { Html } from '@effect/ui/html';
import { Schema } from 'effect';
import { ArrowLeft, ArrowUpRight, Check, Heart, Link as LinkIcon, Pin, Radio } from 'lucide';
import { icon } from '../../../ui/icon';
import { Post, Profile } from '../../../data/domain';
import './live-desk.css';

const Message = UiSchema.TaggedEnum({ Toggled: {} });
const date = new Intl.DateTimeFormat('en', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
});

function avatar<Msg>(h: Html.H<Msg>, small = false) {
  return h.span.class(small ? 'ld-avatar ld-avatar-small' : 'ld-avatar').attr('aria-hidden', 'true').children('bc', h.span('.'));
}

const LivePost = Html.component({
  name: 'LivePost',
  props: Schema.Struct({ post: Post, name: Schema.String, handle: Schema.String, latest: Schema.Boolean }),
  model: Schema.Boolean,
  message: Message,
}).make({
  init: () => false,
  update: ({ model }) => !model,
  view: (h, liked) => {
    const { post, name, handle, latest } = h.props;
    const likes = post.likes + Number(liked);
    const postId = `post-${post.id}`;
    return h.article.class(latest ? 'ld-post ld-latest' : 'ld-post').attr('aria-labelledby', postId).children(
      latest && h.p.class('ld-latest-label').children(icon(h, Radio, { size: 15 }), ' Latest update'),
      !latest && post.pinned && h.p.class('ld-pinned').children(icon(h, Pin, { size: 14 }), ' Pinned post'),
      h.div.class('ld-post-layout').children(
        avatar(h, true),
        h.div.class('ld-post-body').children(
          h.div.class('ld-byline').children(
            h.strong.id(postId).children(name),
            h.span(handle, ' · ', h.time.attr('datetime', post.date).children(date.format(new Date(post.date)))),
          ),
          h.p.class('ld-post-text').children(post.text),
          h.a.class('ld-resource').attr('href', post.link).children(h.span(post.label), icon(h, ArrowUpRight, { size: 18 })),
          h.button.class('ld-like').attrs({ 'aria-label': `Like ${latest ? 'latest update' : 'post'}, ${likes} likes`, 'aria-pressed': liked ? 'true' : 'false' })
            .on('click', Message.Toggled())
            .children(icon(h, Heart, { size: 17, fill: liked ? 'currentColor' : 'none' }), ` ${likes}`),
        ),
      ),
    );
  },
});

export const LiveDesk = Html.component({
  name: 'LiveDesk',
  props: Schema.Struct({ profile: Profile }),
  model: Schema.Boolean,
  message: Message,
}).make({
  init: () => false,
  update: ({ model }) => !model,
  view: (h, following) => {
    const profile = h.props.profile;
    const session = profile.session;
    if (!session) return h.main(h.h1('Session unavailable'));
    const posts = [...profile.posts].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
    const complete = session.state === 'recap';
    return h.div.class('live-desk').children(h.main(
      h.header.class('ld-header').children(
        h.a.class('ld-back').attrs({ href: '../', 'aria-label': import.meta.env.DEV ? 'Back to workspace' : 'Return to Big Tech Club' })
          .children(icon(h, ArrowLeft, { size: 19 }), import.meta.env.DEV ? 'Workspace' : 'Big Tech Club'),
        h.div.class('ld-channel').children(icon(h, Radio, { size: 18 }), h.span(h.strong('Live desk'), h.small('Twitter profile'))),
      ),
      h.section.class(`ld-session ld-session-${session.state}`).attr('aria-labelledby', 'session-topic').children(
        h.div.class('ld-session-meta').children(
          h.span.class('ld-status').children(icon(h, complete ? Check : Radio, { size: 15 }), session.label),
          h.span('AI engineering · Session 014'),
        ),
        h.h2.id('session-topic').children(session.topic),
        h.p(session.summary),
        h.span.class('ld-session-index').attr('aria-hidden', 'true').children('BTC / LIVE—014'),
      ),
      h.section.class('ld-identity').attr('aria-labelledby', 'profile-name').children(
        h.div.class('ld-profile-actions').children(
          avatar(h),
          h.button.class('ld-follow').attrs({ 'aria-label': 'Follow Big Tech Club', 'aria-pressed': following ? 'true' : 'false' })
            .on('click', Message.Toggled()).children(following ? 'Following' : 'Follow'),
        ),
        h.h1.id('profile-name').children(profile.name),
        h.span.class('ld-handle').children(profile.handle),
        h.p(profile.bio),
        h.div.class('ld-profile-links').children(
          h.a.attr('href', '../club-web/').children(icon(h, LinkIcon, { size: 15 }), ' Club website'),
          h.span(h.strong(String(profile.followers + Number(following))), ' followers'),
        ),
      ),
      h.section.class('ld-feed').attr('aria-labelledby', 'session-updates').children(
        h.div.class('ld-feed-heading').children(h.h2.id('session-updates').children('Session updates'), h.span(`${posts.length} posts`)),
        posts.map((post, index) => [
          index === 1 && h.h3.class('ld-earlier').children('Earlier in the session'),
          LivePost(h, { key: post.id, props: { post, name: profile.name, handle: profile.handle, latest: index === 0 } }),
        ]).flat(),
      ),
    ));
  },
});
