import { Component } from '@effect/ui';
import profile from './profile.json' with { type: 'json' };
import type { VariantDefinition } from './variant';

export const emptyProfileScenario = 'empty-profile';

export const defaultVariant = {
  id: 'profile',
  name: 'Profile',
  component: Component.lazy('ProfilePage', () => import('./profile-view').then(module => module.ProfilePage)),
  fixture: scenario => import.meta.env.DEV && scenario === emptyProfileScenario ? { ...profile, posts: [] } : profile,
  previews: [
    { label: 'With posts' },
    { label: 'No posts', scenario: emptyProfileScenario },
  ],
} satisfies VariantDefinition;
