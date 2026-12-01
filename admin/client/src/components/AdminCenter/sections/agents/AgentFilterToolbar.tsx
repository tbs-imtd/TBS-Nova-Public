import { Search } from 'lucide-react';
import { Input } from '@librechat/client';
import type { TCategory } from 'librechat-data-provider';
import TableFilters from '~/components/AdminCenter/components/TableFilters';
import { STATUS_CONFIG, STATUS_OPTIONS, VISIBILITY_CONFIG, VISIBILITY_OPTIONS } from './constants';
import { getLocalizedCategoryText } from './utils';
import { useLocalize } from '~/hooks';

import type { FilterConfig, FilterOption } from '~/components/AdminCenter/components/TableFilters';

type AgentFilterToolbarProps = {
  search: string;
  onSearchChange: (value: string) => void;
  filters: Record<string, string>;
  onFilterChange: (key: string, value: string) => void;
  categories: TCategory[];
  providerOptions: FilterOption[];
  modelOptions: FilterOption[];
  isLoading?: boolean;
};

export default function AgentFilterToolbar({
  search,
  onSearchChange,
  filters,
  onFilterChange,
  categories,
  providerOptions,
  modelOptions,
  isLoading,
}: AgentFilterToolbarProps) {
  const localize = useLocalize();

  const filterConfigs: FilterConfig[] = [
    {
      key: 'status',
      labelKey: 'com_ui_admin_agents_status_label',
      options: STATUS_OPTIONS.map((status) => ({
        value: status,
        label: localize(STATUS_CONFIG[status].labelKey as Parameters<typeof localize>[0]),
      })),
    },
    {
      key: 'visibility',
      labelKey: 'com_ui_admin_agents_visibility_label',
      options: VISIBILITY_OPTIONS.map((visibility) => ({
        value: visibility,
        label: localize(VISIBILITY_CONFIG[visibility].labelKey as Parameters<typeof localize>[0]),
      })),
    },
    {
      key: 'category',
      labelKey: 'com_ui_admin_agents_filter_category_label',
      options: categories.map((c) => ({
        value: c.value,
        label: getLocalizedCategoryText(c.label, localize) || c.value,
      })),
    },
    {
      key: 'official',
      labelKey: 'com_ui_admin_agents_filter_official_label',
      options: [
        { value: 'true', label: localize('com_ui_admin_agents_filter_official_yes') },
        { value: 'false', label: localize('com_ui_admin_agents_filter_official_no') },
      ],
    },
    {
      key: 'provider',
      labelKey: 'com_ui_admin_agents_filter_provider_label',
      options: providerOptions,
      disabled: providerOptions.length === 0,
      sizeClasses: 'min-w-[140px]',
    },
    {
      key: 'model',
      labelKey: 'com_ui_admin_agents_filter_model_label',
      options: modelOptions,
      disabled: modelOptions.length === 0,
      sizeClasses: 'min-w-[180px]',
    },
  ];

  return (
    <div className="space-y-3 rounded-xl border border-border-light bg-surface-primary-alt p-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
          <Input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={localize('com_ui_admin_agents_search_placeholder')}
            className="pl-9"
          />
        </div>
        <TableFilters
          filters={filters}
          filterConfigs={filterConfigs}
          onChange={onFilterChange}
          disabled={isLoading}
        />
      </div>
    </div>
  );
}
