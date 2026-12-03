// A change set collects review changes for one variant. A coding agent applies the exported set to source.
// The handoff record shape was adapted from the Directory Studio trial (BuilderIO agent-native visual-edit handoff, MIT).
import { Effect, Schema } from 'effect';
import { StateAction } from '../manifest.ts';

const NullableString = Schema.NullOr(Schema.String);

export const Identity = Schema.Struct({
  reviewId: NullableString,
  reviewKey: NullableString,
  anchor: Schema.String,
  path: Schema.String,
  label: Schema.String,
});

/**
 * The interaction state that a change styles. `base`: no interaction. `hover`: the pointer is over the element.
 * `focus`: keyboard focus. `pressed`: the pointer presses the element, so it is also hovered.
 */
export const Interaction = Schema.Literals(['base', 'hover', 'focus', 'pressed']);
export type Interaction = typeof Interaction.Type;
export const ForcedStateSchema = Schema.Literals(['hover', 'focus', 'pressed']);
export type ForcedState = typeof ForcedStateSchema.Type;

/** The attribute that stands for each pseudo-class in the board's twin rules (see hover-twins.ts). */
export const forceAttribute = {
  hover: 'data-review-force-hover',
  focus: 'data-review-force-focus',
  active: 'data-review-force-active',
} as const;
/** The attributes that the board sets on an element to show each state. */
export const stateAttributes: Record<ForcedState, readonly string[]> = {
  hover: [forceAttribute.hover],
  focus: [forceAttribute.focus],
  pressed: [forceAttribute.hover, forceAttribute.active],
};
/** The pseudo-class that a change in each state styles in source CSS. */
const statePseudo: Record<ForcedState, string> = { hover: ':hover', focus: ':focus-visible', pressed: ':active' };
const stateTarget: Record<ForcedState, string> = { hover: forceAttribute.hover, focus: forceAttribute.focus, pressed: forceAttribute.active };

export const Scope = Schema.Struct({
  instances: Schema.Literals(['one', 'all']),
  media: Schema.String,
  /** Changes recorded before interaction states existed have no value. They style the base state. */
  interaction: Interaction.pipe(Schema.withDecodingDefaultKey(Effect.succeed('base' as const))),
});
export type Scope = typeof Scope.Type;

export const Source = Schema.Struct({
  component: NullableString,
  file: Schema.NullOr(Schema.String),
  line: Schema.NullOr(Schema.Int),
  instancePath: Schema.optionalKey(Schema.String),
});

export const Viewport = Schema.Struct({ width: Schema.Int, height: Schema.Int });

/** The owning instance's recorded state at selection: its encoded Model and props, and its Wire log entries. */
export const State = Schema.Struct({
  session: Schema.String,
  seq: Schema.Int,
  instance: Schema.Int,
  path: Schema.String,
  component: Schema.String,
  model: Schema.Json,
  props: Schema.Json,
  entries: Schema.Array(Schema.Json),
});

export const Theme = Schema.Literals(['light', 'dark']);

/**
 * A change to the element's own text in the change's variant. It applies at every width and in every interaction state.
 * The board's Changes section decides how the text changes in source (queue/text-source.ts).
 */
export const TextChange = Schema.Struct({ before: Schema.String, after: Schema.String });

export const Change = Schema.Struct({
  id: Schema.String,
  app: Schema.String,
  variant: Schema.String,
  variantName: Schema.String,
  routeId: NullableString,
  path: Schema.String,
  url: Schema.String,
  scenario: NullableString,
  viewport: Viewport,
  theme: Schema.optionalKey(Theme),
  sourceCommit: Schema.optionalKey(Schema.String),
  element: Schema.Struct({
    ...Identity.fields,
    selector: Schema.String,
    text: Schema.String,
    source: Schema.NullOr(Source),
    state: Schema.NullOr(State),
  }),
  scope: Scope,
  /** The declared component state that shows the element, or null when the element shows without one. */
  action: Schema.NullOr(StateAction).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  style: Schema.NullOr(Schema.Struct({ property: Schema.String, before: Schema.String, after: Schema.String })),
  text: Schema.NullOr(TextChange).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  note: NullableString,
  updatedAt: Schema.String,
});
export type Change = typeof Change.Type;

export const mediaOptions = [
  { label: 'All widths', value: '' },
  { label: 'Phone (≤ 480 px)', value: '(max-width: 480px)' },
  { label: 'Tablet (481–1024 px)', value: '(min-width: 481px) and (max-width: 1024px)' },
  { label: 'Desktop (≥ 1025 px)', value: '(min-width: 1025px)' },
];

export const mediaLabel = (media: string) => mediaOptions.find(option => option.value === media)?.label ?? media;

export const interactionOptions: readonly { label: string; value: Interaction }[] = [
  { label: 'Base', value: 'base' },
  { label: 'Hover', value: 'hover' },
  { label: 'Focus', value: 'focus' },
  { label: 'Pressed', value: 'pressed' },
];
export const interactionLabel = (interaction: Interaction) =>
  interactionOptions.find(option => option.value === interaction)?.label ?? interaction;

/** What a change edits: a CSS property, `#text`, or `#note`. */
export const changeKind = (change: Pick<Change, 'style' | 'text'>) => change.style?.property ?? (change.text ? '#text' : '#note');

/** The scope of a text change. Text applies at every width and in every interaction state. */
export const textScope = (scope: Scope): Scope => ({ ...scope, media: '', interaction: 'base' });

export const changeKey = (change: Pick<Change, 'app' | 'variant' | 'element' | 'scope' | 'style' | 'text'>) =>
  [change.app, change.variant, change.element.selector, change.scope.media, change.scope.interaction, changeKind(change)].join('|');

/** The text drafts that a variant's preview shows. */
export function textDrafts(changes: readonly Change[], app: string, variant: string) {
  return changes
    .filter(change => change.text && change.app === app && change.variant === variant)
    .map(change => ({ selector: change.element.selector, path: change.path, text: change.text!.after }));
}

/** Text drafts with the same text and new value, across variants. The Changes section saves each group as one edit. */
export function textGroups(changes: readonly Change[], app: string) {
  const groups = new Map<string, Change[]>();
  for (const change of changes) {
    if (!change.text || change.app !== app) continue;
    const key = JSON.stringify([change.text.before, change.text.after]);
    groups.set(key, [...groups.get(key) ?? [], change]);
  }
  return [...groups.values()].map(entries => {
    const variants = [...new Set(entries.map(change => change.variant))].sort();
    return { before: entries[0].text!.before, after: entries[0].text!.after, variants, entries, plan: planKey(app, variants, entries[0].text!.before) };
  });
}

/** The key of a text plan: the queue's answer depends on the app, the variants, and the text, not on the new value. */
export const planKey = (app: string, variants: readonly string[], before: string) => JSON.stringify([app, [...variants].sort(), before]);

/** Replaces the change with the same element, scope (including the interaction state), and property, or appends a new change. */
export function upsertChange(changes: readonly Change[], change: Change) {
  const key = changeKey(change);
  const index = changes.findIndex(entry => changeKey(entry) === key);
  if (index === -1) return [...changes, change];
  return changes.map((entry, position) => position === index ? { ...change, id: entry.id } : entry);
}

export function changesCss(changes: readonly Change[]) {
  return changes
    .filter(change => change.style)
    .map(change => {
      const { selector } = change.element;
      const state = change.scope.interaction;
      const target = state === 'base' ? selector : `${selector}${statePseudo[state]}, ${selector}[${stateTarget[state]}]`;
      const rule = `${target} { ${change.style!.property}: ${change.style!.after} !important; }`;
      return change.scope.media ? `@media ${change.scope.media} { ${rule} }` : rule;
    })
    .join('\n');
}

export function createChangeSet(changes: readonly Change[]) {
  const [first] = changes;
  return {
    version: 4,
    kind: 'review-change-set',
    app: first.app,
    variant: first.variant,
    variantName: first.variantName,
    exportedAt: new Date().toISOString(),
    instructions: [
      `Apply every change in this set to the source of the "${first.variantName}" variant (${first.variant}) of ${first.app}.`,
      'A change with "style" requests one CSS property value. "before" is the computed value during review. A change with "note" requests a change in words.',
      'A change with "text" replaces the element\'s own text "text.before" with "text.after" at every width in this variant. Search for text.before as a string literal under src/ to find it. For one variant of a shared component, add an optional prop whose default is the current text, and pass the new text from the variant.',
      'Find each element with element.selector on the page at "url". element.source gives the Effect UI component name and instance path.',
      'element.state records the owning component instance when the reviewer selected the element: its encoded Model and props, and its message log entries in Wire format. Replay them with Story.fromLog(Component, element.state.entries, { path: element.state.path }) from effect/ui/testing to reach that state, and use it in a Story or Scene test for the change.',
      'While the same review session is open, the Effect UI DevTools MCP server can show that state: call show_entry with element.state.session and element.state.seq, then resume.',
      'A change with "action" is to an element that shows only in a component state. Repeat action.step before you look for the element: for "SelectTab", activate the tab named action.step.tab in the tab list named action.step.list, and confirm that the tab is selected and its panel is visible. In a Playwright test: page.getByRole("tablist", { name: list }).getByRole("tab", { name: tab }).click(). If the control is missing or the panel does not show, report the request as stale.',
      'Respect the scope. "instances: one" changes only the element with that review key. "instances: all" changes every element of that review ID in this variant. "media" limits the change to those widths.',
      'scope.interaction gives the state that the change styles. "base" is the element with no interaction. "hover" is the element while the pointer is over it: change its :hover rule. "focus" is keyboard focus: change its :focus-visible rule. "pressed" is the element while the pointer presses it: change its :active rule. Keep the values of the other states. "before" is the computed value in that state.',
      'Pages and components can be shared by several variants. Change only this variant: prefer the variant\'s own files and stylesheet. If a shared file must change, keep other variants unchanged.',
      'Do not use data-review-id, data-review-key, or data-route-id attributes in style or behavior selectors.',
      'Group related changes into one coherent edit when they express one design intent, for example several spacing values on one element.',
      'Scale the checks to the change. Text and CSS changes need no tests: the reviewer checks them live. A new prop or structure change: run npm run typecheck. A change to routes, shared behavior, or data: run the preview specs of the affected pages.',
    ],
    verify: [
      'Open each url at its viewport width with change previews turned off on the review board. Confirm the requested values.',
      'Confirm that other instances, other widths, and other variants keep their values unless the scope includes them.',
    ],
    changes: changes.map(({ app: _app, variant: _variant, variantName: _name, ...change }) => change),
  };
}

const storageKey = 'review-board:changes';

export function loadChanges(): readonly Change[] {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    const changes = Schema.decodeUnknownSync(Schema.Array(Change))(value);
    return changes.map(change => ({
      ...change,
      element: {
        ...change.element,
        source: change.element.source ? { ...change.element.source, file: null, line: null } : null,
      },
    }));
  } catch {
    return [];
  }
}

export function saveChanges(changes: readonly Change[]) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(changes));
  } catch {
    // Storage can be unavailable. The changes stay in memory and can still be exported.
  }
}
