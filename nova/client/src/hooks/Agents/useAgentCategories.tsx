import { useMemo } from 'react';

import useLocalize from '~/hooks/useLocalize';
import type { TranslationKeys } from '~/hooks';
import { useGetAgentCategoriesQuery } from '~/data-provider/Agents';
import { EMPTY_AGENT_CATEGORY } from '~/constants/agentCategories';

// This interface matches the structure used by the ControlCombobox component
export interface ProcessedAgentCategory {
  label: string; // Translated label
  value: string; // Category value
  iconKey?: string | null;
  colorLight?: string;
  colorDark?: string;
  className?: string;
  icon?: string;
}

/**
 * Custom hook that provides processed and translated agent categories from API
 *
 * @returns Object containing categories, emptyCategory, and loading state
 */
const useAgentCategories = ({ activeOnly = false }: { activeOnly?: boolean } = {}) => {
  const localize = useLocalize();

  // Fetch categories from API
  const categoriesQuery = useGetAgentCategoriesQuery({
    staleTime: 1000 * 60 * 15, // 15 minutes
  });

  const categories = useMemo((): ProcessedAgentCategory[] => {
    if (!categoriesQuery.data) return [];

    // Filter out special categories (official, all) and optionally archived categories.
    return categoriesQuery.data
      .filter(
        (category) =>
          category.value !== 'official' &&
          category.value !== 'all' &&
          (!activeOnly || category.isActive !== false),
      )
      .map((category) => ({
        label: category.label.startsWith('com_')
          ? localize(category.label as TranslationKeys)
          : category.label || category.value,
        value: category.value,
        iconKey: category.iconKey,
        colorLight: category.colorLight,
        colorDark: category.colorDark,
        className: 'w-full',
      }));
  }, [activeOnly, categoriesQuery.data, localize]);

  const emptyCategory = useMemo(
    (): ProcessedAgentCategory => ({
      label: localize(EMPTY_AGENT_CATEGORY.label),
      value: EMPTY_AGENT_CATEGORY.value,
      className: 'w-full',
    }),
    [localize],
  );

  return {
    categories,
    emptyCategory,
    isLoading: categoriesQuery.isLoading,
    error: categoriesQuery.error,
  };
};

export default useAgentCategories;
