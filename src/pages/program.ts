import { Command, Component, Head, UiSchema } from 'effect/ui';
import { Html, HtmlCommand } from 'effect/ui/html';
import { Tabs } from 'effect/ui/kit';
import { Effect, Schema } from 'effect';
import { CalendarDays, MessageSquare, Play, Radio, Video } from 'lucide';
import { GetProgram } from '../data/club-fixtures';
import type { Program } from '../data/domain';
import { icon } from '../ui/icon';
import { backLink, buttonClass, buttonLink, errorState, loadingGrid, pageIntro } from '../ui/page';
import { SelectField } from '../ui/select-field';
import { programTabs, programTabsLabel } from './program-tabs';

const PlayerMessage = UiSchema.TaggedEnum({ Toggled: {} });
const DemoPlayer = Html.component({
  name: 'DemoPlayer',
  props: Schema.Struct({ title: Schema.String }),
  model: Schema.Boolean,
  message: PlayerMessage,
}).make({
  init: () => false,
  update: ({ model }) => !model,
  view: (h, playing) => h.div.class('player').children(h.div(
    icon(h, Video),
    h.h2(playing ? 'Problem brief · 00:00' : h.props.title),
    h.p(playing ? 'The demo player is running.' : 'Prototype player · No media is streamed.'),
    h.button.class(buttonClass('outline')).attr('aria-pressed', playing ? 'true' : 'false').on('click', PlayerMessage.Toggled())
      .children(icon(h, Play), playing ? 'Pause demo' : 'Play demo'),
  )),
});

const LiveMessage = UiSchema.TaggedEnum({
  Retry: {},
  Selected: { tab: Schema.String },
  ChoseRecording: { slug: Schema.String },
  EditedChat: { draft: Schema.String },
  PostedChat: {},
});
const retry = Command.make('RetryLiveProgram', {}, () => GetProgram.invalidate().pipe(Effect.as(Component.noop)));
const tabDefinitions = programTabs.map(({ value }) => ({ value }));

function schedule<Msg>(h: Html.H<Msg>, entries: typeof Program.Type.upcoming.program, label: string) {
  return h.section.class('section rule').children(
    h.p.class('eyebrow').children(label), h.h2('Program'),
    h.ol.class('schedule').children(entries.map(entry => h.li(h.time(entry.time), h.span(entry.title)))),
  );
}

export const LivePage = Html.component({
  name: 'LivePage',
  props: Schema.Struct({ archiveTitle: Schema.optionalKey(Schema.String) }),
  model: Schema.Struct({
    tab: Schema.String,
    recording: Schema.NullOr(Schema.String),
    draft: Schema.String,
    posted: Schema.Array(Schema.String),
  }),
  message: LiveMessage,
  queries: { program: { query: GetProgram, args: () => ({}) } },
}).make({
  init: () => ({ tab: 'live', recording: null, draft: '', posted: [] }),
  update: {
    Retry: ($) => $.run(retry.make()),
    Selected: ($, { tab }) => $.evolve({ tab }),
    ChoseRecording: ($, { slug }) => $.evolve({ recording: slug }),
    EditedChat: ($, { draft }) => $.evolve({ draft }),
    PostedChat: ($) => {
      const message = $.model.draft.trim();
      return message ? $.evolve({ draft: '', posted: [...$.model.posted, message] }) : $.model;
    },
  },
  head: () => [Head.title('Live program · Big Tech Club')],
  view: (h, model) => {
    const query = h.queries.program;
    if (query._tag === 'Initial') return loadingGrid(h, 'Loading the live program');
    if (query._tag === 'Failure') return errorState(h, LiveMessage.Retry());
    const { live, upcoming, archive } = query.value;
    const recording = archive.find(entry => entry.slug === model.recording);
    return h.div(
      pageIntro(h, {
        eyebrow: 'Big Tech Club Live', title: 'Bring a question. See the work.',
        intro: 'Demos, practical interviews, and considered conversations about AI engineering. All sessions in this prototype are simulated.',
      }),
      Tabs(h, {
        props: { value: model.tab, tabs: tabDefinitions, keepMounted: true },
        onEmit: { Selected: ({ value }) => LiveMessage.Selected({ tab: value }) },
        view: (control) => control.root(h.div).children(
          control.list(h.div.class('tabs-list').attr('aria-label', programTabsLabel)).children(
            programTabs.map(tab => control.tab({ element: h.button.class('tabs-tab'), value: tab.value }).children(tab.label)),
          ),
          control.panel({ element: h.div.class('tabs-panel'), value: 'live' })?.children(
            h.section(
              h.div.class('cluster').children(h.span.class('badge badge-secondary').children(icon(h, Radio), ' ', live.eyebrow), h.span.class('fine').children(live.date)),
              h.h2.class('section').children(live.title), h.p.class('intro').children(live.description),
              DemoPlayer(h, { props: { title: 'Big Tech Club Live' } }),
              h.section.class('section rule').children(
                h.div.class('section-heading').children(h.div(h.p.class('eyebrow').children('Local demo'), h.h2('Chat')), icon(h, MessageSquare)),
                h.ul.class('chat').attrs({ 'aria-live': 'polite', 'aria-relevant': 'additions' }).children(
                  live.chat.map(entry => h.li(h.strong(`${entry.author}:`), ' ', entry.message)),
                  model.posted.map(message => h.li(h.strong('You (demo):'), ' ', message)),
                ),
                h.form.class('chat-form').on('submit', LiveMessage.PostedChat()).children(
                  h.div.class('field').children(
                    h.label.attr('for', 'chat-message').children('Your demo message'),
                    h.input.class('field-control').id('chat-message').attrs({
                      name: 'message', required: '', maxlength: '240', autocomplete: 'off', placeholder: 'Add a question or observation',
                    }).value(model.draft).on('input', ({ value }) => LiveMessage.EditedChat({ draft: value })),
                  ),
                  h.button.class(buttonClass('secondary')).attr('type', 'submit').children('Post locally'),
                ),
              ),
              schedule(h, live.program, 'Run of show'),
            ),
          ),
          control.panel({ element: h.div.class('tabs-panel'), value: 'upcoming' })?.children(
            h.section(
              h.div.class('cluster').children(h.span.class('badge badge-default').children(icon(h, CalendarDays), ' Upcoming'), h.span.class('fine').children(upcoming.date)),
              h.h2.class('section').children(upcoming.title), h.p.class('intro').children(upcoming.description),
              h.div.class('actions').children(
                buttonLink(h, '/live/apply?format=segment').children('Pitch a segment'),
                buttonLink(h, '/live/apply?format=short', 'outline').children('Apply for a short contribution'),
              ),
              schedule(h, upcoming.program, 'Planned run of show'),
            ),
          ),
          control.panel({ element: h.div.class('tabs-panel'), value: 'archive' })?.children(
            h.section(
              h.p.class('eyebrow').children('Past field notes'), h.h2(h.props.archiveTitle ?? 'Session archive'),
              recording && DemoPlayer(h, { key: recording.slug, props: { title: recording.title } }),
              h.div.class('archive-list section').children(archive.map(item => h.article.class('archive-item').children(
                h.div(h.h3(item.title), h.p.class('fine').children(`${item.guest} · ${item.date} · ${item.duration}`)),
                h.button.class(buttonClass('outline', 'sm')).on('click', LiveMessage.ChoseRecording({ slug: item.slug }))
                  .children(icon(h, Play), 'Play recording'),
              ))),
            ),
          ),
        ),
      }),
    );
  },
});

const formats = [
  { value: 'segment', label: 'Programmed segment' },
  { value: 'short', label: 'Short interview or topic contribution' },
];
const Preview = Schema.Struct({ topic: Schema.String, example: Schema.String, takeaway: Schema.String, format: Schema.String });
const PitchMessage = UiSchema.TaggedEnum({ Selected: { format: Schema.String }, Previewed: { fields: Preview } });
const previewHeading = Html.ref('PitchPreview', 'h2');

export const ContributePage = Html.component({
  name: 'ContributePage',
  props: Schema.Struct({ format: Schema.String }),
  model: Schema.Struct({ format: Schema.String, preview: Schema.NullOr(Preview) }),
  message: PitchMessage,
}).make({
  init: ({ props }) => ({ format: props.format === 'short' ? 'short' : 'segment', preview: null }),
  update: {
    Selected: ($, { format }) => $.evolve({ format }),
    Previewed: ($, { fields }) => $.evolve({ preview: fields }).run(HtmlCommand.focus(previewHeading, () => Component.noop)),
  },
  head: () => [Head.title('Contribute to a session · Big Tech Club')],
  view: (h, { format, preview }) => h.div.class('narrow').children(
    backLink(h, '/live', 'Live program'),
    pageIntro(h, {
      eyebrow: 'Bring a useful example', title: 'Contribute to a session',
      intro: 'Tell the hosts what you would share and what viewers would learn. This prototype creates a local preview and sends nothing.',
    }),
    h.form.class('pitch-form').on('submit', ({ fields }) => PitchMessage.Previewed({ fields: {
      format: formats.find(item => item.value === format)?.label ?? format,
      topic: (fields.topic ?? '').trim(), example: (fields.example ?? '').trim(), takeaway: (fields.takeaway ?? '').trim(),
    } })).children(
      SelectField(h, {
        props: { label: 'Contribution format', name: 'format', value: format, options: formats },
        onEmit: { Changed: ({ value }) => PitchMessage.Selected({ format: value }) },
      }),
      h.div.class('field').children(
        h.label.attr('for', 'topic').children('Working title'),
        h.input.class('field-control').id('topic').attrs({ name: 'topic', required: '', maxlength: '100', placeholder: 'A clear, specific session title' }),
      ),
      h.div.class('field').children(
        h.label.attr('for', 'example').children('What example would you bring?'),
        h.textarea.class('field-control min-h-28 resize-y').id('example').attrs({
          name: 'example', rows: '4', maxlength: '500', required: '', placeholder: 'Describe the workflow, code, evaluation, or incident you would show.',
        }),
      ),
      h.div.class('field').children(
        h.label.attr('for', 'takeaway').children('What should viewers take away?'),
        h.textarea.class('field-control min-h-28 resize-y').id('takeaway').attrs({
          name: 'takeaway', rows: '4', maxlength: '500', required: '', placeholder: 'Name the practical outcome for the audience.',
        }),
      ),
      h.div(h.button.class(buttonClass()).attr('type', 'submit').children('Preview application')),
      h.p.class('fine').children('Your application stays in this browser view. No data is transmitted.'),
    ),
    preview && h.section.class('section rule').attr('aria-labelledby', 'preview-heading').children(
      h.p.class('eyebrow').children(preview.format),
      h.h2.id('preview-heading').ref(previewHeading).attr('tabindex', '-1').children(preview.topic),
      h.h3('Example'), h.p.class('intro pitch-preview').children(preview.example),
      h.h3('Audience takeaway'), h.p.class('intro pitch-preview').children(preview.takeaway),
    ),
  ),
});
