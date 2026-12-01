import type { Component } from '@effect/ui';
import type { Profile } from '../data/domain';

export interface VariantPreview {
  label: string;
  scenario?: string;
}

export interface VariantDefinition {
  id: 'profile' | 'live-desk';
  name: string;
  previews: readonly VariantPreview[];
  component: Component.Lazy<{ readonly profile: typeof Profile.Type }, never>;
  fixture: (scenario: string | null) => unknown;
}
