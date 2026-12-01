import { UiSchema } from '@effect/ui';
import { Schema } from 'effect';
import { Width } from './board-state';
import { Change, Scope } from './change-set';
import { FrameEvent } from './preview-frame';

export const Message = UiSchema.TaggedEnum({
  Resized: { width: Schema.Finite },
  AppChanged: { app: Schema.String },
  VariantToggled: { id: Schema.String, enabled: Schema.Boolean },
  WidthChanged: { width: Width },
  StartedPreview: { url: Schema.String },
  WentTo: { path: Schema.String },
  PickingToggled: {},
  Frame: { variant: Schema.String, event: FrameEvent },
  ChoseAncestor: { selector: Schema.String },
  ClearedSelection: {},
  ScopeChanged: { scope: Scope },
  PropertyChanged: { property: Schema.String, value: Schema.String },
  NoteEdited: { note: Schema.String },
  NoteSaved: {},
  ChangeCommitted: { change: Change },
  ShowChanges: { show: Schema.Boolean },
  Reveal: { change: Change },
  Remove: { id: Schema.String },
  RemoveVariant: { variant: Schema.String, name: Schema.String },
  RemovedVariant: { app: Schema.String, variant: Schema.String },
  Copy: { entries: Schema.Array(Change) },
  Download: { entries: Schema.Array(Change) },
  Status: { status: Schema.String },
});
export type Message = typeof Message.Type;
