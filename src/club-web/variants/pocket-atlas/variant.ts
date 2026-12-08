import { bookPreview, directoryPreviews, memberPreviews, programPreviews } from '../../named-previews';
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
    bookPreview,
    ...directoryPreviews('/members'),
    ...memberPreviews(),
    ...programPreviews,
  ],
  mount: (hot?: ImportMeta['hot']) => import('./mount').then(({ mountPocketAtlas }) => mountPocketAtlas(hot)),
} satisfies VariantDefinition;
