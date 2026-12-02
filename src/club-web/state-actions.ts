// Component states that the review board can record and open again. Development only: the board's
// manifest (manifest.dev.ts) reads this file, and production code does not import it.
// States belong to pages, so they are declared by route ID. Each variant with the route gets them.
import type { StateAction } from '../workspace/manifest';

/** The tabs of the live program page (src/pages/program.ts). Each state is one tab. */
export const programActions: readonly StateAction[] = [
  { id: 'program.live', label: 'Live tab', step: { _tag: 'SelectTab', list: 'Program states', tab: 'Live' } },
  { id: 'program.upcoming', label: 'Upcoming tab', step: { _tag: 'SelectTab', list: 'Program states', tab: 'Upcoming' } },
  { id: 'program.archive', label: 'Archive tab', step: { _tag: 'SelectTab', list: 'Program states', tab: 'Archive' } },
];

export const routeActions: Partial<Record<string, readonly StateAction[]>> = {
  live: programActions,
};
