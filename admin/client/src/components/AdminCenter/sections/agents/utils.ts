import { alternateName } from 'librechat-data-provider';

import type { TAdminAgentListItem } from 'librechat-data-provider';
import type { TranslationKeys, useLocalize } from '~/hooks';

export const formatDate = (value?: string | Date | null): string => {
  if (!value) {
    return 'Never';
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'Never';
  }

  return date.toLocaleString();
};

export const formatShortDate = (value?: string | Date | null): string => {
  if (!value) {
    return '—';
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }

  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

export const getAgentTitle = (agent: TAdminAgentListItem): string =>
  agent.name_en || agent.name_fr || agent.name || agent.id;

export const getAgentConfirmationNames = (agent: TAdminAgentListItem): string[] =>
  Array.from(
    new Set(
      [agent.name_en, agent.name_fr, agent.name]
        .map((value) => (typeof value === 'string' ? value.trim() : ''))
        .filter(Boolean),
    ),
  );

const hasText = (value?: string | null): boolean =>
  typeof value === 'string' && value.trim().length > 0;

export type AgentBilingualFieldKey = 'name_en' | 'name_fr' | 'description_en' | 'description_fr';

export const getMissingBilingualFields = (
  agent: Pick<TAdminAgentListItem, 'name_en' | 'name_fr' | 'description_en' | 'description_fr'>,
): AgentBilingualFieldKey[] => {
  const missing: AgentBilingualFieldKey[] = [];

  if (!hasText(agent.name_en)) {
    missing.push('name_en');
  }
  if (!hasText(agent.name_fr)) {
    missing.push('name_fr');
  }
  if (!hasText(agent.description_en)) {
    missing.push('description_en');
  }
  if (!hasText(agent.description_fr)) {
    missing.push('description_fr');
  }

  return missing;
};

export const hasCompleteBilingualMetadata = (
  agent: Pick<TAdminAgentListItem, 'name_en' | 'name_fr' | 'description_en' | 'description_fr'>,
): boolean => getMissingBilingualFields(agent).length === 0;

export const parseOfficialFilter = (value: string): boolean | undefined => {
  if (value === '') {
    return undefined;
  }
  return value === 'true';
};

export const providerLabel = (value: string): string =>
  (alternateName as Record<string, string>)[value] ?? value;

/** Seeded categories store a translation key as their label/description; custom ones store literals. */
export const getLocalizedCategoryText = (
  value: string | undefined,
  localize: ReturnType<typeof useLocalize>,
): string => {
  if (!value) {
    return '';
  }

  if (value.startsWith('com_')) {
    return localize(value as TranslationKeys);
  }

  return value;
};
