import React, { useEffect, useMemo, useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
} from '@librechat/client';
import { ChevronDown, SlidersHorizontal, X } from 'lucide-react';
import type t from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import type { TranslationKeys } from '~/hooks';
import { SmartLoader } from './SmartLoader';
import { cn } from '~/utils';

interface CategoryTabsProps {
  categories: t.TMarketplaceCategory[];
  activeTab: string[];
  isLoading: boolean;
  onChange: (value: string[]) => void;
}

const getCategoryDisplayName = (
  category: t.TCategory,
  localize: ReturnType<typeof useLocalize>,
) => {
  if (category.value === 'official') {
    return localize('com_agents_top_picks');
  }
  if (category.value === 'all') {
    return localize('com_agents_all_category');
  }
  if (category.label && category.label.startsWith('com_')) {
    return localize(category.label as TranslationKeys);
  }
  return category.label || category.value.charAt(0).toUpperCase() + category.value.slice(1);
};

const getCategoryDescription = (
  category: t.TMarketplaceCategory,
  localize: ReturnType<typeof useLocalize>,
) => {
  if (category.description?.startsWith('com_')) {
    return localize(category.description as TranslationKeys);
  }
  return category.description;
};

const orderSelectedCategories = (
  selectedValues: string[],
  categories: t.TMarketplaceCategory[],
) => {
  const selectedSet = new Set(selectedValues);
  return categories.reduce<string[]>((acc, category) => {
    if (category.value !== 'all' && selectedSet.has(category.value)) {
      acc.push(category.value);
    }
    return acc;
  }, []);
};

const areSelectionsEqual = (left: string[], right: string[]) =>
  left.length === right.length && left.every((value, index) => value === right[index]);

const CategoryTabs: React.FC<CategoryTabsProps> = ({
  categories,
  activeTab,
  isLoading,
  onChange,
}) => {
  const localize = useLocalize();
  const [isOpen, setIsOpen] = useState(false);
  const [draftSelection, setDraftSelection] = useState<string[]>(activeTab);

  const filterableCategories = useMemo(
    () => categories.filter((category) => category.value !== 'all'),
    [categories],
  );

  const orderedSelection = useMemo(
    () => orderSelectedCategories(activeTab, filterableCategories),
    [activeTab, filterableCategories],
  );

  const selectedLabels = useMemo(
    () =>
      orderedSelection.map((value) => {
        const category = filterableCategories.find((item) => item.value === value);
        return category ? getCategoryDisplayName(category, localize) : value;
      }),
    [filterableCategories, localize, orderedSelection],
  );

  const draftLabels = useMemo(
    () =>
      draftSelection.map((value) => {
        const category = filterableCategories.find((item) => item.value === value);
        return category ? getCategoryDisplayName(category, localize) : value;
      }),
    [draftSelection, filterableCategories, localize],
  );
  const hasDraftChanges = useMemo(
    () =>
      !areSelectionsEqual(
        orderSelectedCategories(draftSelection, filterableCategories),
        orderedSelection,
      ),
    [draftSelection, filterableCategories, orderedSelection],
  );

  useEffect(() => {
    if (!isOpen) {
      setDraftSelection(orderedSelection);
    }
  }, [isOpen, orderedSelection]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setDraftSelection(orderedSelection);
      setIsOpen(true);
      return;
    }
    setIsOpen(false);
    setDraftSelection(orderedSelection);
  };

  const toggleCategory = (value: string) => {
    setDraftSelection((currentSelection) => {
      if (currentSelection.includes(value)) {
        return currentSelection.filter((item) => item !== value);
      }

      return orderSelectedCategories([...currentSelection, value], filterableCategories);
    });
  };

  const clearAll = () => onChange([]);
  const clearDraftSelection = () => setDraftSelection([]);
  const applyDraftSelection = () => {
    const nextSelection = orderSelectedCategories(draftSelection, filterableCategories);
    setIsOpen(false);
    if (!areSelectionsEqual(nextSelection, orderedSelection)) {
      onChange(nextSelection);
    }
  };
  const cancelDraftSelection = () => {
    setDraftSelection(orderedSelection);
    setIsOpen(false);
  };

  const removeCategory = (value: string) => {
    onChange(orderedSelection.filter((item) => item !== value));
  };

  const loadingSkeleton = (
    <div className="flex items-center gap-2">
      <div className="h-8 w-24 animate-pulse rounded-lg bg-surface-secondary" />
      <div className="h-7 w-20 animate-pulse rounded-lg bg-surface-secondary" />
      <div className="h-7 w-16 animate-pulse rounded-lg bg-surface-secondary" />
    </div>
  );

  const draftSummary =
    draftLabels.length === 0
      ? localize('com_agents_filters_all_categories')
      : `${draftLabels.length} ${localize('com_agents_filters_selected_count', {
          count: draftLabels.length,
        })}`;

  const content = (
    <div className="flex flex-wrap items-center gap-2" aria-live="polite">
      <DropdownMenu modal={false} open={isOpen} onOpenChange={handleOpenChange}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg border border-border-light px-3 py-1.5 text-sm font-medium text-text-primary transition-colors',
              'hover:border-border-medium hover:bg-surface-secondary',
              isOpen && 'border-border-medium bg-surface-secondary',
            )}
            aria-haspopup="menu"
            aria-expanded={isOpen}
            aria-label={
              orderedSelection.length > 0
                ? localize('com_agents_filters_button_selected', {
                    count: orderedSelection.length,
                  })
                : localize('com_agents_filters_button')
            }
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{localize('com_agents_filters_button')}</span>
            {orderedSelection.length > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-text-primary px-1 text-xs font-medium text-surface-primary">
                {orderedSelection.length}
              </span>
            )}
            <ChevronDown
              className={cn(
                'h-3.5 w-3.5 text-text-secondary transition-transform duration-200',
                isOpen && 'rotate-180',
              )}
              aria-hidden="true"
            />
          </button>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align="end"
          className="w-[min(22rem,calc(100vw-2rem))] rounded-xl border-border-light bg-surface-primary p-1 text-text-primary shadow-lg"
          sideOffset={6}
        >
          <div className="max-h-80 space-y-1 overflow-y-auto py-1">
            {filterableCategories.map((category) => {
              const isSelected = draftSelection.includes(category.value);
              const description = getCategoryDescription(category, localize);

              return (
                <DropdownMenuCheckboxItem
                  key={category.value}
                  checked={isSelected}
                  className={cn(
                    'rounded-lg py-2 pl-8 pr-3 outline-none focus:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-border-heavy',
                    'data-[state=checked]:bg-surface-secondary',
                    'cursor-pointer',
                  )}
                  onCheckedChange={() => toggleCategory(category.value)}
                  onSelect={(event) => event.preventDefault()}
                >
                  <div className="flex w-full items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="block truncate text-sm font-medium text-text-primary">
                        {getCategoryDisplayName(category, localize)}
                      </span>
                      {description && (
                        <span className="mt-0.5 block text-xs leading-5 text-text-secondary">
                          {description}
                        </span>
                      )}
                    </div>
                    {typeof category.count === 'number' && (
                      <span className="shrink-0 text-xs tabular-nums text-text-secondary">
                        {category.count}
                      </span>
                    )}
                  </div>
                </DropdownMenuCheckboxItem>
              );
            })}
          </div>

          <DropdownMenuSeparator className="m-0" />
          <div className="space-y-3 px-2 py-2">
            <div className="flex items-center justify-between gap-3">
              <span className="px-2 text-xs font-medium text-text-secondary">{draftSummary}</span>
              {draftSelection.length > 0 && (
                <button
                  type="button"
                  className="rounded-lg px-2 py-1.5 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-secondary hover:text-text-primary"
                  onClick={clearDraftSelection}
                >
                  {localize('com_ui_clear_all')}
                </button>
              )}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-secondary hover:text-text-primary"
                onClick={cancelDraftSelection}
              >
                {localize('com_ui_cancel')}
              </button>
              <button
                type="button"
                className={cn(
                  'rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                  hasDraftChanges
                    ? 'bg-primary text-white hover:opacity-90'
                    : 'bg-surface-secondary text-text-secondary',
                )}
                onClick={applyDraftSelection}
                disabled={!hasDraftChanges}
              >
                {localize('com_ui_apply')}
              </button>
            </div>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>

      {orderedSelection.map((value, index) => (
        <button
          key={value}
          type="button"
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg border border-border-light bg-surface-secondary px-2.5 py-1 text-sm font-medium text-text-primary transition-colors',
            'hover:border-border-medium hover:bg-surface-tertiary',
          )}
          onClick={() => removeCategory(value)}
          aria-label={localize('com_agents_filter_remove_label', {
            category: selectedLabels[index],
          })}
        >
          <span>{selectedLabels[index]}</span>
          <X className="h-3 w-3 text-text-secondary" aria-hidden="true" />
        </button>
      ))}

      {orderedSelection.length > 0 && (
        <button
          type="button"
          className="px-1.5 py-1 text-sm font-medium text-text-secondary transition-colors hover:text-text-primary"
          onClick={clearAll}
        >
          {localize('com_ui_clear_all')}
        </button>
      )}
    </div>
  );

  if (!isLoading && (!categories || categories.length === 0)) {
    return (
      <div className="text-center text-text-secondary">{localize('com_ui_no_categories')}</div>
    );
  }

  return (
    <SmartLoader
      isLoading={isLoading}
      hasData={categories?.length > 0}
      delay={100}
      loadingComponent={loadingSkeleton}
    >
      {content}
    </SmartLoader>
  );
};

export { getCategoryDescription, getCategoryDisplayName, orderSelectedCategories };

export default CategoryTabs;
