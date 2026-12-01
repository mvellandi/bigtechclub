import { Command, UiSchema } from '@effect/ui';
import { Html } from '@effect/ui/html';
import { Effect, Schema } from 'effect';
import { directoryScenarioName } from './directory-previews';
import { defaultVariant } from './default';
import { matchClubRoute } from './route-definitions';
import { variants } from './variants.dev';
import './switcher.dev.css';

const Message = UiSchema.TaggedEnum({
  Opened: {},
  Closed: {},
  CopyRequested: {},
  CopyFinished: { status: Schema.String },
});

const copy = Command.make('CopyPreviewUrl', {}, () => Effect.tryPromise(() =>
  navigator.clipboard.writeText(window.location.href),
).pipe(
  Effect.match({
    onSuccess: () => Message.CopyFinished({ status: 'Preview URL copied.' }),
    onFailure: () => Message.CopyFinished({ status: 'Copy the preview URL from the address bar.' }),
  }),
));

function variantUrl(documentUrl: string, id: string, path: string) {
  const url = new URL(documentUrl);
  if (id === defaultVariant.id) url.searchParams.delete('variant');
  else url.searchParams.set('variant', id);
  url.hash = path;
  return url.href;
}

export const VariantSwitcher = Html.component({
  name: 'VariantSwitcher',
  props: Schema.Struct({ active: Schema.String, path: Schema.String, documentUrl: Schema.String }),
  model: Schema.Struct({ open: Schema.Boolean, status: Schema.String }),
  message: Message,
}).make({
  init: () => ({ open: false, status: '' }),
  update: {
    Opened: ($) => $.evolve({ open: true }),
    Closed: ($) => $.set({ open: false, status: '' }),
    CopyRequested: ($) => $.run(copy.make()),
    CopyFinished: ($, { status }) => $.evolve({ status }),
  },
  view: (h, { open, status }) => {
    const { active, path, documentUrl } = h.props;
    const [pathname, search = ''] = path.split('?');
    const current = variants.find(variant => variant.id === active);
    const currentRoute = current && matchClubRoute(current.routes, path);
    const scenario = new URL(documentUrl).searchParams.get('scenario')
      ?? (currentRoute === 'members' ? directoryScenarioName(search) : undefined);

    return h.aside.class('dev-switcher').attr('aria-label', 'Development tools').children(
      h.button.attrs({ type: 'button', 'aria-haspopup': 'dialog' }).on('click', Message.Opened()).children('Variants'),
      h.dialog.modal(open).attr('aria-labelledby', 'dev-variant-title').on('close', Message.Closed()).children(
        h.header(
          h.h2.id('dev-variant-title').children('Club Web variants'),
          h.button.attr('type', 'button').on('click', Message.Closed()).children('Close'),
        ),
        h.p('Viewing ', current?.name ?? active, ' · ', h.code(pathname), scenario && ` · ${scenario}`),
        h.button.attr('type', 'button').on('click', Message.CopyRequested()).children('Copy preview URL'),
        h.p.attr('role', 'status').children(status),
        h.a.attr('href', '../').children('Back to workspace'),
        variants.filter(variant => variant.id !== active).map(variant => {
          const samePage = currentRoute !== undefined && currentRoute === matchClubRoute(variant.routes, path);
          return h.section(
            h.h3(variant.name),
            !samePage && h.p(`This page is unavailable in ${variant.name}.`),
            samePage && pathname !== '/' && h.a.attr('href', variantUrl(documentUrl, variant.id, path)).children(
              `Open this page in ${variant.name}`,
            ),
            h.a.attr('href', variantUrl(documentUrl, variant.id, '/')).children(`Open ${variant.name} home`),
          );
        }),
      ),
    );
  },
});
