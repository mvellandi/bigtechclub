import { UiSchema } from 'effect/ui';
import { Schema } from 'effect';
import { Width } from './board-state';
import { Change, Scope } from './change-set';
import { FrameEvent } from './preview-frame';
import { InspectorId } from './inspectors';
import { QueueView, Reference, RequestRecord, TextOption } from './queue/protocol';

/** The panel section that shows the result of a queue operation. */
const QueuePlace = Schema.Literals(['changes', 'save', 'sync']);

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
  /** The element's own text, edited in the Text field. One draft per selected variant. */
  TextEdited: { text: Schema.String },
  /** This variant: the selection keeps only the first variant. All variants: every focused variant adds its matching element. */
  VariantsChosen: { all: Schema.Boolean },
  /** The queue's answer to planText for one text group. */
  TextPlanned: { key: Schema.String, options: Schema.Array(TextOption), error: Schema.NullOr(Schema.String) },
  /** Chooses another handling for a text group in Changes. */
  TextHandlingChosen: { key: Schema.String, handling: Schema.String },
  /** Save on the Edits row: the queue writes the style and text edits and commits them. */
  SaveEdits: {},
  /** Send: the drafts go to the agent as requests, one per variant and kind. */
  SendDrafts: { ids: Schema.Array(Schema.String) },
  /** Removes drafts by ID. */
  RemoveMany: { ids: Schema.Array(Schema.String) },
  ShowChanges: { show: Schema.Boolean },
  Reveal: { change: Change },
  Remove: { id: Schema.String },
  AuthorizeProposal: { request: RequestRecord },
  QueueChanged: {},
  /** The done state of a row was shown long enough: the row goes. */
  RowFinished: { key: Schema.String },
  WithdrawRequest: { ref: Reference },
  EditRequest: { request: RequestRecord },
  RequestReopened: { changes: Schema.Array(Change) },
  /** For a blocked agent batch: requests the shared change that it needs, as a note in the shared scope. */
  RequestSharedChange: { ref: Reference },
  BatchAction: { action: Schema.Literals(['verify', 'reject', 'withdraw', 'resubmit']), ref: Reference, candidate: Schema.NullOr(Schema.String) },
  /** Shows the batch's candidate next to the accepted base. A null candidate shows the agent's worktree while it works. */
  CompareBatch: { ref: Reference, candidate: Schema.NullOr(Schema.String), variant: Schema.String },
  CompareOpened: { ref: Reference, candidate: Schema.NullOr(Schema.String), path: Schema.String },
  CompareFailed: { ref: Reference, error: Schema.String },
  /** An event of a compare pane. The board follows its navigation only. */
  CompareFrame: { variant: Schema.String, event: FrameEvent },
  CompareVariantChosen: { variant: Schema.String },
  CompareClosed: {},
  QueueUpdated: { queue: QueueView, status: Schema.String, place: QueuePlace },
  QueueFailed: { status: Schema.String, place: QueuePlace },
  Status: { status: Schema.String },
});
export type Message = typeof Message.Type;
