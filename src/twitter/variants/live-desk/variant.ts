import { Component } from '@effect/ui';
import type { VariantDefinition } from '../../variant';
import inProgress from './session-in-progress.json' with { type: 'json' };
import recap from './session-recap.json' with { type: 'json' };

const sessionInProgressScenario = 'session-in-progress';
const sessionRecapScenario = 'session-recap';

export const liveDeskVariant = {
  id: 'live-desk',
  name: 'Live Desk',
  component: Component.lazy('LiveDesk', () => import('./live-desk').then(module => module.LiveDesk)),
  fixture: scenario => scenario === sessionRecapScenario ? recap : inProgress,
  previews: [
    { label: 'Session in progress', scenario: sessionInProgressScenario },
    { label: 'Session recap', scenario: sessionRecapScenario },
  ],
} satisfies VariantDefinition;
