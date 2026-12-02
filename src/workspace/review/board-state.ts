import { Schema } from 'effect';
import { experiences } from '../experiences.dev';
import { StateAction, type PreviewGroup, type StateStep } from '../manifest';
import { Change, Scope, TextVariants, changeKind, textScope } from './change-set';
import { Selection } from './preview-frame';
import { selectorFor } from './selection';
import { QueueView } from './queue/protocol';
import { InspectorId, readInspector } from './inspectors';

export const Width = Schema.Literals([390, 768, 1280]);
const widths = Width.literals;
type FrameGroup = PreviewGroup & { id: string; entry: string };
export const apps = experiences
  .map(app => ({ name: app.name, groups: app.previews.filter((group): group is FrameGroup => Boolean(group.id && group.entry)) }))
  .filter(app => app.groups.length);

export const defaultScope: Scope = { instances: 'one', media: '', interaction: 'base' };
export const initialGroupIds = (app: typeof apps[number]) => app.groups.slice(0, 2).map(group => group.id);
export const appFor = (name: string | null) => apps.find(app => app.name === name) ?? apps[0];
export function readBoard(url: URL) {
  const query = url.searchParams;
  const app = appFor(query.get('app'));
  const ids = query.get('variants')?.split(',').filter(id => app.groups.some(group => group.id === id));
  const width = Number(query.get('width'));
  return {
    app: app.name,
    variants: ids?.length ? ids : initialGroupIds(app),
    width: widths.find(value => value === width) ?? 390 as const,
    path: query.get('path') || '/',
    scenario: query.get('scenario') || '',
    ...readInspector(query),
  };
}

export const locationFields = {
  app: Schema.String,
  variants: Schema.Array(Schema.String),
  width: Width,
  path: Schema.String,
  scenario: Schema.String,
  inspector: InspectorId,
  layer: Schema.Int,
};
const SelectionRequest = Schema.Struct({
  variant: Schema.String,
  selector: Schema.String,
  token: Schema.Int,
  scroll: Schema.Boolean,
  scope: Schema.NullOr(Scope),
  action: Schema.NullOr(StateAction),
});
export const Board = Schema.Struct({
  ...locationFields,
  lead: Schema.NullOr(Schema.String),
  lastShared: Schema.String,
  missing: Schema.Array(Schema.String),
  picking: Schema.Boolean,
  /** `action` is the declared state that matches the selection's context, or null. */
  selected: Schema.NullOr(Schema.Struct({ ...Selection.fields, variant: Schema.String, action: Schema.NullOr(StateAction) })),
  scope: Scope,
  /** The variants that a text edit applies to. */
  textVariants: TextVariants,
  changes: Schema.Array(Change),
  showChanges: Schema.Boolean,
  note: Schema.String,
  status: Schema.String,
  queue: Schema.NullOr(QueueView),
  queueBusy: Schema.Boolean,
  queueStatus: Schema.String,
  /** The checkout commit that the previews show. It follows the queue's commit after a merge. */
  viewedCommit: Schema.NullOr(Schema.String),
  columnWidth: Schema.Finite,
  request: Schema.NullOr(SelectionRequest),
  requestToken: Schema.Int,
  /** The open tooltip of an icon-only control. */
  hint: Schema.NullOr(Schema.String),
});
export type Board = typeof Board.Type;
export type Selected = NonNullable<Board['selected']>;

export function activeGroups(model: Board) {
  return appFor(model.app).groups.filter(group => model.variants.includes(group.id));
}

export function routeFocus(groups: readonly FrameGroup[], path: string, lead: string | null) {
  const leader = groups.find(group => group.id === lead)
    ?? groups.find(group => group.routeAt?.(path) !== undefined)
    ?? groups[0];
  if (!leader) return [];
  const route = leader.routeAt?.(path);
  return groups.filter(group => group === leader || !group.routeAt || (route !== undefined && group.routeAt(path) === route))
    .map(group => group.id);
}

export function focusFor(model: Board, groups = activeGroups(model)) {
  const routed = routeFocus(groups, model.path, model.lead);
  const present = routed.filter(id => !model.missing.includes(id));
  return present.length ? present : routed;
}

export function clearSelection(model: Board): Board {
  return { ...model, selected: null, note: '', status: '', request: null };
}

export function navigate(model: Board, path: string, lead: string | null): Board {
  const groups = activeGroups(model);
  const nextFocus = routeFocus(groups, path, lead);
  const next = model.selected && !nextFocus.includes(model.selected.variant) ? clearSelection(model) : model;
  return {
    ...next,
    path,
    lead,
    lastShared: nextFocus.length === groups.length ? path : model.lastShared,
  };
}

/** The change of this kind to the target in the scope. `kind` is a CSS property, `#text`, or null for the note. */
export function findChange(model: Board, target: Selected, scope: Scope, kind: string | null) {
  const selector = selectorFor(target.identity, scope.instances);
  const { media, interaction } = kind === '#text' ? textScope(scope) : scope;
  return model.changes.find(change => change.app === model.app && change.variant === target.variant
    && change.element.selector === selector && change.scope.media === media
    && change.scope.interaction === interaction && changeKind(change) === (kind ?? '#note'));
}

/** The selection's source values and mixed properties in the scope's interaction state. */
export function valuesFor(selected: Selected, scope: Scope) {
  return selected.states.find(state => state.interaction === scope.interaction) ?? selected;
}

/** The interaction states that the inspector offers for the selection: Base, then each styled state. */
export const interactionsOf = (selected: Selected) => ['base' as const, ...selected.states.map(state => state.interaction)];

/** The variant's declared state whose step equals the context, or null. */
export function actionFor(app: string, variant: string, context: StateStep | null) {
  if (!context) return null;
  const actions = appFor(app).groups.find(group => group.id === variant)?.actions ?? [];
  return actions.find(action => action.step.list === context.list && action.step.tab === context.tab) ?? null;
}

/** The variant's current declaration of a recorded action. A label edit renames the step but keeps the ID. */
export function currentAction(app: string, variant: string, action: StateAction | null) {
  if (!action) return null;
  return appFor(app).groups.find(group => group.id === variant)?.actions?.find(entry => entry.id === action.id) ?? action;
}

export function select(model: Board, variant: string, selection: typeof Selection.Type, scope?: Scope): Board {
  const { identity } = selection;
  const previous = model.changes.filter(change => change.app === model.app && change.variant === variant
    && change.element.anchor === identity.anchor && change.element.path === identity.path
    && (change.scope.instances === 'all' || change.element.reviewKey === identity.reviewKey)).at(-1);
  const selected = { ...selection, variant, action: actionFor(model.app, variant, selection.context) };
  const chosen = scope ?? previous?.scope ?? defaultScope;
  // Keep the chosen state only when authored rules style it on this element.
  const nextScope = selection.states.some(state => state.interaction === chosen.interaction) ? chosen : { ...chosen, interaction: 'base' as const };
  return {
    ...model, selected, scope: nextScope, picking: false, status: '', request: null,
    note: findChange(model, selected, nextScope, null)?.note ?? '',
    textVariants: findChange(model, selected, nextScope, '#text')?.text?.variants ?? 'this',
  };
}

export function frameUrl(base: string, entry: string, scenario: string, path: string) {
  const url = new URL(entry, base);
  if (scenario) url.searchParams.set('scenario', scenario);
  url.hash = path;
  return url.pathname + url.search + url.hash;
}
