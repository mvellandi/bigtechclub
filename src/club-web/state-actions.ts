// Component states that the review board can record and open again. Development only: the board's
// manifest (manifest.dev.ts) reads this file, and production code does not import it.
// States belong to pages, so they are declared by route ID. Each variant with the route gets them, named
// with the variant's own text, so a renamed tab keeps its state.
import { programTabs, type Copy } from '../pages/copy';
import type { StateAction } from '../workspace/manifest';

/** The tabs of the live program page (src/pages/program.ts). Each state is one tab. */
export const programActions = (copy: Copy): readonly StateAction[] => programTabs.map(tab => ({
  id: `program.${tab.value}`, label: `${copy[tab.label]} tab`, step: { _tag: 'SelectTab', list: copy.liveTabsLabel, tab: copy[tab.label] },
}));

export const routeActions: Partial<Record<string, (copy: Copy) => readonly StateAction[]>> = {
  live: programActions,
};
