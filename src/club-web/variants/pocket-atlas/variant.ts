import { directoryPreviews, memberPreviews } from '../../directory-previews';
import { clubRoute } from '../../route-definitions';
import type { VariantDefinition } from '../../variant';
import { copy } from './copy';

export const pocketAtlasVariant = {
  id: 'pocket-atlas',
  name: 'Pocket Atlas',
  routes: clubRoute,
  copy,
  previews: [
    { label: 'Home', path: '/' },
    ...directoryPreviews('/members'),
    ...memberPreviews(),
  ],
  mount: (hot?: ImportMeta['hot']) => import('./mount').then(({ mountPocketAtlas }) => mountPocketAtlas(hot)),
} satisfies VariantDefinition;
