import { directoryPreviews, memberPreviews } from '../../directory-previews';
import { clubRoute } from '../../route-definitions';
import type { VariantDefinition } from '../../variant';
import { copy } from './copy';

export const fieldQuestVariant = {
  id: 'field-quest',
  name: 'Field Quest',
  routes: clubRoute,
  copy,
  previews: [
    { label: 'Home', path: '/' },
    ...directoryPreviews('/members'),
    ...memberPreviews(),
  ],
  mount: (hot?: ImportMeta['hot']) => import('./mount').then(({ mountFieldQuest }) => mountFieldQuest(hot)),
} satisfies VariantDefinition;
