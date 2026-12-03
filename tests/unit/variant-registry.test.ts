import { expect, it, vi } from 'vitest';
import { defaultVariant } from '../../src/club-web/default';
import { variantFor, variants } from '../../src/club-web/variants.dev';

it('selects the production default for a missing or unknown variant, whatever the registry order', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  for (const registry of [variants, [...variants].reverse()]) {
    expect(variantFor(registry, null)).toBe(defaultVariant);
    expect(variantFor(registry, 'no-such-variant')).toBe(defaultVariant);
    for (const variant of registry) expect(variantFor(registry, variant.id)).toBe(variant);
  }
});
