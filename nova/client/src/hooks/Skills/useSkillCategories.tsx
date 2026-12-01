import { useMemo } from 'react';

import type { ReactNode } from 'react';
import type { TranslationKeys } from '../useLocalize';

import useAgentCategories from '../Agents/useAgentCategories';
import { AGENT_ICON_MAP, cn, getCategoryIconKey } from '~/utils';
import useLocalize from '../useLocalize';

interface UseSkillCategoriesParams {
  className?: string;
}

export interface SkillCategoryOption {
  label: string;
  value: string;
  icon?: ReactNode;
}

const EMPTY_SKILL_CATEGORY: SkillCategoryOption = {
  label: '',
  value: '',
};

export default function useSkillCategories({
  className = '',
}: UseSkillCategoriesParams = {}): {
  categories: SkillCategoryOption[];
  emptyCategory: SkillCategoryOption;
} {
  const localize = useLocalize();
  const { categories: agentCategories } = useAgentCategories({ activeOnly: true });

  const categories = useMemo(
    () =>
      agentCategories.map((category) => {
        const iconKey = getCategoryIconKey(category.value, agentCategories);
        const Icon = AGENT_ICON_MAP[iconKey];

        return {
          label: category.label.startsWith('com_')
            ? localize(category.label as TranslationKeys)
            : category.label,
          value: category.value,
          icon: Icon ? (
            <Icon className={cn('size-4 text-text-secondary', className)} aria-hidden="true" />
          ) : undefined,
        };
      }),
    [agentCategories, className, localize],
  );

  return {
    categories,
    emptyCategory: EMPTY_SKILL_CATEGORY,
  };
}
