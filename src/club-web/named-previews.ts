import { longProfileScenario } from '../data/scenarios';
import type { VariantPreview } from './variant';

export const directoryScenarios = [
  { label: 'Members in Berlin', query: 'place=Berlin' },
  { label: 'No matches', query: 'place=Berlin&specialty=Retrieval' },
];

export function directoryPreviews(membersPath: string): VariantPreview[] {
  return directoryScenarios.map(({ label, query }) => ({
    label,
    path: `${membersPath}?${query}`,
  }));
}

export function directoryScenarioName(search: string) {
  const filters = new URLSearchParams(search);
  for (const [key, value] of [...filters]) {
    if (value === 'all') filters.delete(key);
  }
  filters.sort();
  return directoryScenarios.find(scenario => scenario.query === filters.toString())?.label;
}

export function memberPreviews(): VariantPreview[] {
  const path = '/members/mina-rao';
  return [
    { label: 'Member profile', path },
    { label: 'Long member profile', path, scenario: longProfileScenario },
  ];
}

/** The other main pages of the site, in menu order around the directory. */
export const bookPreview: VariantPreview = { label: 'Book', path: '/book' };
export const programPreviews: VariantPreview[] = [{ label: 'Live', path: '/live' }, { label: 'Mission', path: '/mission' }];
