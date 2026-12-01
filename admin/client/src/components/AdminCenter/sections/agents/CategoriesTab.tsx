import { useMemo, useState } from 'react';
import * as AccordionPrimitive from '@radix-ui/react-accordion';
import { ChevronDown } from 'lucide-react';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  Button,
  Input,
  Spinner,
  Textarea,
  useToastContext,
} from '@librechat/client';
import type { TAdminAgentCategoryUpdateRequest, TCategory } from 'librechat-data-provider';
import {
  useAdminCreateAgentCategoryMutation,
  useAdminUpdateAgentCategoryMutation,
  useGetAdminAgentCategoriesQuery,
} from '~/data-provider';
import { AGENT_ICON_DEFINITIONS, cn } from '~/utils';
import { getLocalizedCategoryText } from './utils';
import { useLocalize } from '~/hooks';

type CreateCategoryForm = {
  label: string;
  description: string;
  iconKey: string;
  order: string;
};

const defaultCreateForm = (): CreateCategoryForm => ({
  label: '',
  description: '',
  iconKey: '',
  order: '',
});

function CategoryIconPicker({
  selectedIconKey,
  localize,
  onSelect,
}: {
  selectedIconKey?: string | null;
  localize: ReturnType<typeof useLocalize>;
  onSelect: (iconKey: string | null) => void;
}) {
  const usesDefaultIcon = !selectedIconKey;

  return (
    <div className="grid grid-cols-5 gap-2 sm:grid-cols-8 lg:grid-cols-10">
      <button
        type="button"
        onClick={() => onSelect(null)}
        className={cn(
          'flex flex-col items-center justify-center gap-1 rounded-lg border p-2 text-center transition-colors',
          usesDefaultIcon
            ? 'border-gc-navy bg-gc-navy/10 ring-2 ring-gc-navy'
            : 'border-border-light bg-surface-primary hover:bg-surface-hover',
        )}
        title={localize('com_ui_admin_agent_categories_icon_default')}
      >
        <span
          className={cn(
            'text-[10px] leading-tight',
            usesDefaultIcon ? 'font-medium text-gc-navy' : 'text-text-tertiary',
          )}
        >
          {localize('com_ui_admin_agent_categories_icon_default')}
        </span>
      </button>
      {AGENT_ICON_DEFINITIONS.map((def) => {
        const isSelected = selectedIconKey === def.key;
        return (
          <button
            key={def.key}
            type="button"
            onClick={() => onSelect(def.key)}
            className={cn(
              'flex flex-col items-center gap-1 rounded-lg border p-2 transition-colors',
              isSelected
                ? 'border-gc-navy bg-gc-navy/10 ring-2 ring-gc-navy'
                : 'border-border-light bg-surface-primary hover:bg-surface-hover',
            )}
            title={localize(def.labelKey)}
          >
            <def.Icon
              className={cn('h-5 w-5', isSelected ? 'text-gc-navy' : 'text-text-secondary')}
            />
            <span
              className={cn(
                'text-[10px] leading-tight',
                isSelected ? 'font-medium text-gc-navy' : 'text-text-tertiary',
              )}
            >
              {localize(def.labelKey)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function CategoryAccordionItem({
  category,
  localize,
  onUpdate,
}: {
  category: TCategory;
  localize: ReturnType<typeof useLocalize>;
  onUpdate: (payload: { categoryValue: string; payload: TAdminAgentCategoryUpdateRequest }) => void;
}) {
  const selectedIconDef = AGENT_ICON_DEFINITIONS.find((def) => def.key === category.iconKey);
  const SelectedIcon = selectedIconDef?.Icon;
  const isCustom = category.custom === true;
  const isActive = category.isActive !== false;
  const localizedLabel = getLocalizedCategoryText(category.label, localize);

  return (
    <AccordionItem
      value={category.value}
      className="overflow-hidden rounded-xl border border-border-light bg-surface-primary"
    >
      <AccordionPrimitive.Header asChild>
        <AccordionPrimitive.Trigger asChild>
          <div className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-hover [&[data-state=open]>.chevron-icon]:rotate-180">
            {SelectedIcon ? (
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-secondary">
                <SelectedIcon className="h-4 w-4 text-text-primary" />
              </div>
            ) : (
              <div className="h-7 w-7 shrink-0 rounded-md bg-surface-secondary" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-medium text-text-primary">
                  {localizedLabel}
                </span>
                <span className="text-xs text-text-tertiary">{category.value}</span>
                <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.04em] text-text-secondary">
                  {isCustom
                    ? localize('com_ui_admin_agent_categories_type_custom')
                    : localize('com_ui_admin_agent_categories_type_seeded')}
                </span>
                {!isActive && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.04em] text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                    {localize('com_ui_admin_agent_categories_status_archived')}
                  </span>
                )}
              </div>
            </div>
            <span className="shrink-0 text-xs text-text-tertiary">#{category.order ?? 0}</span>
            <span
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                }
              }}
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdate({
                    categoryValue: category.value,
                    payload: { isActive: !isActive },
                  });
                }}
              >
                {isActive ? localize('com_ui_archive') : localize('com_ui_unarchive')}
              </Button>
            </span>
            <ChevronDown className="chevron-icon h-4 w-4 shrink-0 text-text-tertiary transition-transform duration-200" />
          </div>
        </AccordionPrimitive.Trigger>
      </AccordionPrimitive.Header>

      <AccordionContent className="border-t border-border-light px-4 pb-4 pt-0">
        <div className="space-y-3 pt-3">
          {isCustom ? (
            <div className="grid gap-3 md:grid-cols-2">
              <label className="space-y-1">
                <span className="text-xs font-medium text-text-secondary">
                  {localize('com_ui_admin_agents_category_display_label')}
                </span>
                <Input
                  defaultValue={category.label}
                  onBlur={(event) => {
                    if (event.target.value !== category.label) {
                      onUpdate({
                        categoryValue: category.value,
                        payload: { label: event.target.value },
                      });
                    }
                  }}
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-text-secondary">
                  {localize('com_ui_admin_agents_category_description_label')}
                </span>
                <Textarea
                  rows={1}
                  defaultValue={category.description}
                  onBlur={(event) => {
                    if (event.target.value !== category.description) {
                      onUpdate({
                        categoryValue: category.value,
                        payload: { description: event.target.value },
                      });
                    }
                  }}
                />
              </label>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <span className="text-xs font-medium text-text-secondary">
                  {localize('com_ui_admin_agents_category_display_label')}
                </span>
                <p className="text-sm text-text-primary">{localizedLabel}</p>
              </div>
              <div className="space-y-1">
                <span className="text-xs font-medium text-text-secondary">
                  {localize('com_ui_admin_agents_category_description_label')}
                </span>
                <p className="text-sm text-text-primary">
                  {getLocalizedCategoryText(category.description, localize)}
                </p>
              </div>
              <p className="text-xs text-text-tertiary md:col-span-2">
                {localize('com_ui_admin_agent_categories_seeded_hint')}
              </p>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-text-secondary">
            <span>{localize('com_ui_admin_agents_sort_order')}</span>
            <Input
              type="number"
              className="w-20"
              defaultValue={String(category.order ?? 0)}
              onBlur={(event) => {
                const nextOrder = Number(event.target.value);
                if (!Number.isNaN(nextOrder) && nextOrder !== category.order) {
                  onUpdate({
                    categoryValue: category.value,
                    payload: { order: nextOrder },
                  });
                }
              }}
            />
          </label>

          <div className="space-y-2">
            <span className="text-xs font-medium text-text-secondary">
              {localize('com_ui_admin_agent_categories_icon')}
            </span>
            <CategoryIconPicker
              selectedIconKey={category.iconKey}
              localize={localize}
              onSelect={(iconKey) => {
                if ((iconKey ?? '') !== (category.iconKey ?? '')) {
                  onUpdate({
                    categoryValue: category.value,
                    payload: { iconKey },
                  });
                }
              }}
            />
          </div>
        </div>
      </AccordionContent>
    </AccordionItem>
  );
}

export default function CategoriesTab() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const categoriesQuery = useGetAdminAgentCategoriesQuery();
  const createCategoryMutation = useAdminCreateAgentCategoryMutation();
  const updateCategoryMutation = useAdminUpdateAgentCategoryMutation();
  const [createForm, setCreateForm] = useState<CreateCategoryForm>(defaultCreateForm);
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const sortedCategories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);

  const handleCreateCategory = async () => {
    const trimmedLabel = createForm.label.trim();

    if (trimmedLabel.length === 0) {
      showToast({
        message: localize('com_ui_admin_agent_categories_create_label_required'),
        status: 'error',
      });
      return;
    }

    const parsedOrder =
      createForm.order.trim() === '' ? undefined : Number.parseInt(createForm.order, 10);

    if (createForm.order.trim() !== '' && Number.isNaN(parsedOrder ?? Number.NaN)) {
      showToast({
        message: localize('com_ui_admin_agent_categories_create_order_invalid'),
        status: 'error',
      });
      return;
    }

    try {
      await createCategoryMutation.mutateAsync({
        label: trimmedLabel,
        description: createForm.description.trim(),
        iconKey: createForm.iconKey || null,
        order: parsedOrder,
      });
      setCreateForm(defaultCreateForm());
      showToast({
        message: localize('com_ui_admin_agent_categories_create_success'),
      });
    } catch (error) {
      const message =
        typeof error === 'object' &&
        error != null &&
        'response' in error &&
        typeof error.response === 'object' &&
        error.response != null &&
        'data' in error.response &&
        typeof error.response.data === 'object' &&
        error.response.data != null &&
        'message' in error.response.data &&
        typeof error.response.data.message === 'string'
          ? error.response.data.message
          : localize('com_ui_admin_agent_categories_create_error');

      showToast({
        message,
        status: 'error',
      });
    }
  };

  if (categoriesQuery.isLoading) {
    return (
      <div className="flex justify-center py-12">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-semibold text-text-primary">
          {localize('com_ui_admin_agent_categories')}
        </h3>
        <p className="mt-1 text-sm text-text-secondary">
          {localize('com_ui_admin_agent_categories_description')}
        </p>
      </div>

      <div className="rounded-xl border border-border-light bg-surface-primary">
        <button
          type="button"
          onClick={() => setIsCreateOpen((prev) => !prev)}
          className="flex w-full items-center justify-between p-4 text-left transition-colors hover:bg-surface-hover"
        >
          <div>
            <h4 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_admin_agent_categories_create_title')}
            </h4>
            <p className="mt-0.5 text-xs text-text-secondary">
              {localize('com_ui_admin_agent_categories_create_description')}
            </p>
          </div>
          <ChevronDown
            className={cn(
              'h-4 w-4 shrink-0 text-text-tertiary transition-transform duration-200',
              isCreateOpen && 'rotate-180',
            )}
          />
        </button>
        {isCreateOpen && (
          <div className="space-y-4 border-t border-border-light px-5 pb-5 pt-4">
            <div className="grid gap-3 md:grid-cols-2">
              <label className="space-y-1">
                <span className="text-xs font-medium text-text-secondary">
                  {localize('com_ui_admin_agents_category_display_label')}
                </span>
                <Input
                  value={createForm.label}
                  onChange={(event) =>
                    setCreateForm((current) => ({ ...current, label: event.target.value }))
                  }
                  placeholder={localize('com_ui_admin_agent_categories_create_label_placeholder')}
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-text-secondary">
                  {localize('com_ui_admin_agents_category_description_label')}
                </span>
                <Textarea
                  rows={1}
                  value={createForm.description}
                  onChange={(event) =>
                    setCreateForm((current) => ({ ...current, description: event.target.value }))
                  }
                  placeholder={localize(
                    'com_ui_admin_agent_categories_create_description_placeholder',
                  )}
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-text-secondary">
                {localize('com_ui_admin_agents_sort_order')}
              </span>
              <Input
                type="number"
                className="w-full md:w-40"
                value={createForm.order}
                onChange={(event) =>
                  setCreateForm((current) => ({ ...current, order: event.target.value }))
                }
                placeholder={localize('com_ui_admin_agent_categories_create_order_placeholder')}
              />
            </label>

            <div className="space-y-2">
              <span className="text-xs font-medium text-text-secondary">
                {localize('com_ui_admin_agent_categories_icon')}
              </span>
              <CategoryIconPicker
                selectedIconKey={createForm.iconKey}
                localize={localize}
                onSelect={(iconKey) =>
                  setCreateForm((current) => ({ ...current, iconKey: iconKey ?? '' }))
                }
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                onClick={handleCreateCategory}
                disabled={createCategoryMutation.isLoading}
              >
                {localize('com_ui_admin_agent_categories_create_submit')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateForm(defaultCreateForm())}
                disabled={createCategoryMutation.isLoading}
              >
                {localize('com_ui_clear')}
              </Button>
            </div>
          </div>
        )}
      </div>

      <Accordion type="multiple" className="space-y-2">
        {sortedCategories.map((category) => (
          <CategoryAccordionItem
            key={category.value}
            category={category}
            localize={localize}
            onUpdate={({ categoryValue, payload }) =>
              updateCategoryMutation.mutate({ categoryValue, payload })
            }
          />
        ))}
      </Accordion>
    </div>
  );
}
