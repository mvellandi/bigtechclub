import { Head } from 'effect/ui';
import { BrowserHost, Html } from 'effect/ui/html';
import { Schema } from 'effect';
import { applicationRoot, launchApplication } from '../ui/mount';
import { experiences } from './experiences.dev';
import './launcher.css';

const Launcher = Html.component({
  name: 'Launcher',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ({ model }) => model,
  head: () => [Head.title('Workspace · Big Tech Club')],
  view: (h) => h.main.class('workspace').children(
    h.header('Big Tech Club'),
    h.h1('UX workspace'),
    h.p.class('tools').children(
      h.a.attr('href', './review/').children('Review board'),
      ' · Compare variants side by side and copy a scoped change for a coding agent.',
    ),
    h.p.class('tools').children(
      h.a.attr('href', './canvas/').children('Canvas'),
      ' · Browse every named preview on one surface.',
    ),
    h.nav.attr('aria-label', 'Experiences').children(experiences.map(app => h.section(
      h.h2(h.a.attr('href', app.href).children(app.name)),
      h.details(
        h.summary.attr('aria-label', `${app.name} previews`).children('Previews'),
        app.previews.map(group => h.div.class('preview-group').children(
          h.h3(group.name),
          h.ul.children(group.links.map(link => h.li(h.a.attr('href', link.href).children(link.label)))),
        )),
      ),
    ))),
  ),
});

void launchApplication(BrowserHost.mount(Launcher, {}, applicationRoot()), import.meta.hot);

if (import.meta.hot) import.meta.hot.accept();
