import { defaultVariant } from './default';
import type { VariantDefinition } from './variant';
import { fieldQuestVariant } from './variants/field-quest/variant';
import { pocketAtlasVariant } from './variants/pocket-atlas/variant';
import { readingRoomVariant } from './variants/reading-room/variant';

export const variants: VariantDefinition[] = [
  pocketAtlasVariant,
  fieldQuestVariant,
  readingRoomVariant,
];

/** The registered variant with this ID, or the production default. Registry order does not matter. */
export function variantFor(registry: readonly VariantDefinition[], id: string | null) {
  const active = registry.find(variant => variant.id === (id || defaultVariant.id));
  if (active) return active;
  console.warn(`Unknown club-web variant "${id}". Using ${defaultVariant.id}.`);
  return defaultVariant;
}

export function developmentVariant() {
  return variantFor(variants, new URLSearchParams(window.location.search).get('variant'));
}
