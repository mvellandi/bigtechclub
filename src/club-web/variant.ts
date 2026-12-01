import type { clubRoute, readingRoomRoute } from './route-definitions';

export interface VariantPreview {
  label: string;
  path: string;
  scenario?: string;
}

export interface VariantDefinition {
  id: string;
  name: string;
  routes: typeof clubRoute | typeof readingRoomRoute;
  previews: readonly VariantPreview[];
  mount: (hot?: ImportMeta['hot']) => Promise<void>;
}
