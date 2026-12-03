import { UiSchema } from 'effect/ui';
import { Schema } from 'effect';
import { Width } from './board-state';
import { Change, Scope, TextVariants } from './change-set';
import { FrameEvent } from './preview-frame';
import { InspectorId } from './inspectors';
import { QueueView, Reference, RequestRecord } from './queue/protocol';

/** The panel section that shows the result of a queue operation. */
const QueuePlace = Schema.Literals(['changes', 'requests', 'sync']);

export const Message = UiSchema.TaggedEnum({
  Resized: { width: Schema.Finite },
  AppChanged: { app: Schema.String },
  VariantToggled: { id: Schema.String, enabled: Schema.Boolean },
  WidthChanged: { width: Width },
  StartedPreview: { url: Schema.String },
  WentTo: { path: Schema.String },
  PickingToggled: {},
  PickingEnded: {},
  InspectorChanged: { inspector: InspectorId, layer: Schema.Int },
  Frame: { variant: Schema.String, event: FrameEvent },
  ChoseAncestor: { selector: Schema.String },
  ClearedSelection: {},
  ScopeChanged: { scope: Scope },
  PropertyChanged: { property: Schema.String, value: Schema.String },
  StylesChanged: { styles: Schema.Array(Schema.Struct({ property: Schema.String, value: Schema.String })) },
  HintOpened: { id: Schema.String },
  HintClosed: { id: Schema.String },
  NoteEdited: { note: Schema.String },
  NoteSaved: {},
  /** One change per selected variant. `request` submits the selected elements' changes after they are saved. */
  ChangesCommitted: { changes: Schema.Array(Change), request: Schema.Boolean },
  /** Saves the note, then submits every change to the selected element as one request. */
  RequestChange: {},
  /** The element's own text, edited in the Text field. */
  TextEdited: { text: Schema.String },
  TextVariantsChanged: { variants: TextVariants },
  /** Makes a text batch for the selected element's text change. Verify under Requests commits it. */
  SaveText: {},
  TextSaved: { status: Schema.String },
  ShowChanges: { show: Schema.Boolean },
  Reveal: { change: Change },
  Remove: { id: Schema.String },
  RemoveVariant: { variant: Schema.String, name: Schema.String },
  RemovedVariant: { app: Schema.String, variant: Schema.String },
  Copy: { entries: Schema.Array(Change) },
  Download: { entries: Schema.Array(Change) },
  /** Submits one variant's changes, or every variant's when `variant` is null. */
  SubmitChanges: { variant: Schema.NullOr(Schema.String) },
  AuthorizeProposal: { request: RequestRecord },
  QueueChanged: {},
  /** Sends every waiting queued request to the agent as one batch. */
  SendToAgent: {},
  WithdrawRequest: { ref: Reference },
  EditRequest: { request: RequestRecord },
  RequestReopened: { changes: Schema.Array(Change) },
  ReviewRequest: { ref: Reference, status: Schema.Literals(['verified', 'rejected']) },
  BatchAction: { action: Schema.Literals(['verify', 'reject', 'withdraw', 'resubmit']), ref: Reference, candidate: Schema.NullOr(Schema.String) },
  QueueUpdated: { queue: QueueView, status: Schema.String, place: QueuePlace },
  QueueFailed: { status: Schema.String, place: QueuePlace },
  Status: { status: Schema.String },
});
export type Message = typeof Message.Type;
