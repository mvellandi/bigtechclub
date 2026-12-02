import type { CopyOverrides } from '../pages/copy';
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
  /** Replacements for the shared pages' text (src/pages/copy.ts), from the variant's copy.ts. */
  copy?: CopyOverrides;
  previews: readonly VariantPreview[];
  mount: (hot?: ImportMeta['hot']) => Promise<void>;
}
