import { UiSchema } from '@effect/ui';
import { Html } from '@effect/ui/html';
import { Dialog } from '@effect/ui-kit';
import { Schema } from 'effect';
import { Compass, Flag, Menu, X } from 'lucide';
import { icon } from '../ui/icon';
import { buttonClass, routeLink } from '../ui/page';
import { ThemeSwitcher } from '../ui/theme-switcher';

const navigation = [
  { to: '/book', label: 'Book' },
  { to: '/members', label: 'Members' },
  { to: '/live', label: 'Live' },
  { to: '/mission', label: 'Mission' },
];
const Message = UiSchema.TaggedEnum({ Opened: {}, Closed: {} });

function navLinks<Msg>(h: Html.H<Msg>, path: string) {
  return navigation.map(({ to, label }) => routeLink(h, to)
    .attr('aria-current', path === to || path.startsWith(to + '/') ? 'page' : undefined).children(label));
}

export const SiteHeader = Html.component({
  name: 'SiteHeader',
  props: Schema.Struct({
    design: Schema.Literals(['pocket-atlas', 'field-quest']),
    path: Schema.String,
    theme: Schema.Literals(['light', 'dark', 'system']),
  }),
  model: Schema.Boolean,
  message: Message,
}).make({
  init: () => false,
  update: { Opened: () => true, Closed: () => false },
  view: (h, open) => {
    const { design, path, theme } = h.props;
    const switcher = ThemeSwitcher(h, { props: { mode: theme } });
    if (import.meta.env.DEV && design === 'field-quest') {
      return h.header.class('quest-header').children(
        routeLink(h, '/').class('quest-brand').children(icon(h, Flag), 'Field Quest'),
        h.nav.attr('aria-label', 'Main navigation').children(navLinks(h, path)),
        switcher,
      );
    }
    return h.header.class('site-header').children(
      h.div.class('wrap header-inner').children(
        routeLink(h, '/').class('brand').attr('aria-label', 'Big Tech Club home').children(
          h.span.class('brand-mark').children(icon(h, Compass)), h.span('Big Tech Club'),
        ),
        h.nav.class('desktop-nav').attr('aria-label', 'Main navigation').children(navLinks(h, path)),
        h.div.class('header-actions').children(
          switcher,
          Dialog(h, {
            props: { open },
            onEmit: { RequestedOpen: () => Message.Opened(), RequestedClose: () => Message.Closed(), Settled: () => undefined },
            view: (dialog) => h.div(
              dialog.trigger(h.button.class(buttonClass('outline', 'icon') + ' mobile-menu-trigger').attr('aria-label', 'Open navigation'))
                .children(icon(h, Menu)),
              dialog.portal(h.div)?.children(
                dialog.backdrop(h.div.class('dialog-backdrop')),
                dialog.viewport(h.div.class('mobile-menu-viewport')).children(
                  dialog.popup(h.div.class('mobile-menu')).children(
                    dialog.title(h.h2.class('font-serif text-2xl')).children('Where to next?'),
                    dialog.close(h.button.class(buttonClass('ghost', 'icon') + ' dialog-close').attr('aria-label', 'Close navigation'))
                      .children(icon(h, X)),
                    h.nav.attr('aria-label', 'Mobile navigation').children([
                      { to: '/', label: 'Home' }, ...navigation, { to: '/live/apply', label: 'Contribute' },
                    ].map(({ to, label }) => routeLink(h, to).on('click', Message.Closed()).children(label))),
                  ),
                ),
              ),
            ),
          }),
        ),
      ),
    );
  },
});

export function siteFooter<Msg>(h: Html.H<Msg>) {
  return h.footer.class('site-footer').children(
    h.div.class('wrap footer-inner').children(
      h.div(
        routeLink(h, '/').class('brand').children(h.span.class('brand-mark').children(icon(h, Compass)), h.span('Big Tech Club')),
        h.p('An independent club for AI engineering education. This prototype uses fictional member profiles and events.'),
      ),
      h.nav.class('footer-links').attr('aria-label', 'Footer navigation').children(
        routeLink(h, '/book/print').children('Print edition'),
        routeLink(h, '/live/apply').children('Contribute'),
        routeLink(h, '/mission').children('Our mission'),
      ),
    ),
  );
}
