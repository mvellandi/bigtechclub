import type { VariantDefinition } from '../../variant';
import { readingRoomRoute } from '../../route-definitions';

export const readingRoomVariant = {
  id: 'reading-room',
  name: 'Reading Room',
  routes: readingRoomRoute,
  previews: [
    { label: 'Table of contents', path: '/' },
    { label: 'Chapter 1 · Frame the problem', path: '/book/frame' },
  ],
  mount: (hot?: ImportMeta['hot']) => import('./mount').then(({ mountReadingRoom }) => mountReadingRoom(hot)),
} satisfies VariantDefinition;
