import { Schema } from 'effect';

/**
 * One step that puts a component in a state, written with accessible roles and names, as a user and a
 * Playwright test find the controls. `SelectTab` activates the tab named `tab` in the tab list named `list`.
 * Its expected result: the tab is selected and the panel that it controls is visible.
 */
export const StateStep = Schema.TaggedStruct('SelectTab', { list: Schema.String, tab: Schema.String });
export type StateStep = typeof StateStep.Type;

/**
 * A declared component state. The review board records it on a change to an element that exists only in
 * that state, opens the state again before it selects the element, and an agent repeats `step` to
 * reproduce and test the change.
 */
export const StateAction = Schema.Struct({
  /** Stable ID, for example `program.archive`. */
  id: Schema.String,
  /** A short name for people, for example `Archive tab`. */
  label: Schema.String,
  step: StateStep,
});
export type StateAction = typeof StateAction.Type;

export interface PreviewGroup {
  name: string;
  /** Variant ID. The review board lists only groups with an ID and an entry. */
  id?: string;
  /** Variant entry URL without a route or scenario. */
  entry?: string;
  /** Returns the variant's route ID for a path, or undefined when the variant has no page for it. */
  routeAt?: (pathname: string) => string | undefined;
  links: { label: string; href: string }[];
  /** The component states that the review board can record and open again. */
  actions?: readonly StateAction[];
}

export interface ExperienceManifest {
  name: string;
  href: string;
  previews: PreviewGroup[];
}

/** The stable name of a named preview: its tile key on the map, and the file name of its visual screenshot. */
export const previewName = (...parts: string[]) =>
  parts.join(' ').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
