// Component states that the review board can record and open again. Development only: the board's
// manifest (manifest.dev.ts) reads this file, and production code does not import it.
// States belong to pages, so they are declared by route ID. Each variant with the route gets them.
// Names come from the page's own definitions, so a label edit on the board keeps the state.
import { programTabs, programTabsLabel } from '../pages/program-tabs';
import type { StateAction } from '../workspace/manifest';

/** The tabs of the live program page (src/pages/program.ts). Each state is one tab. */
export const programActions: readonly StateAction[] = programTabs.map(tab => ({
  id: `program.${tab.value}`, label: `${tab.label} tab`, step: { _tag: 'SelectTab', list: programTabsLabel, tab: tab.label },
}));

export const routeActions: Partial<Record<string, readonly StateAction[]>> = {
  live: programActions,
};
