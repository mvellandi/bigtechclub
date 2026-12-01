import { directoryPreviews, memberPreviews } from '../../directory-previews';
import { clubRoute } from '../../route-definitions';
import type { VariantDefinition } from '../../variant';

export const pocketAtlasVariant = {
  id: 'pocket-atlas',
  name: 'Pocket Atlas',
  routes: clubRoute,
  previews: [
    { label: 'Home', path: '/' },
    ...directoryPreviews('/members'),
    ...memberPreviews(),
  ],
  mount: (hot?: ImportMeta['hot']) => import('../../mount').then(({ mountClub }) => mountClub('pocket-atlas', hot)),
} satisfies VariantDefinition;
