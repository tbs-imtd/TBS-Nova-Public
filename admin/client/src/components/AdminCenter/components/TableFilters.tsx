import { Dropdown } from '@librechat/client';
import { useLocalize } from '~/hooks';

const ALL_FILTER_VALUE = 'all';

export type FilterOption = {
  value: string;
  label: string;
};

export type FilterConfig = {
  key: string;
  labelKey: string;
  options: FilterOption[];
  disabled?: boolean;
  sizeClasses?: string;
};

type TableFiltersProps = {
  filters: Record<string, string>;
  filterConfigs: FilterConfig[];
  onChange: (key: string, value: string) => void;
  disabled?: boolean;
};

export default function TableFilters({
  filters,
  filterConfigs,
  onChange,
  disabled,
}: TableFiltersProps) {
  const localize = useLocalize();

  return (
    <div className="flex flex-wrap items-center gap-2">
      {filterConfigs.map((config) => {
        const allOption = {
          value: ALL_FILTER_VALUE,
          label: localize('com_ui_admin_filter_all'),
        };
        const options = [allOption, ...config.options];
        const currentValue = filters[config.key] || ALL_FILTER_VALUE;

        return (
          <div key={config.key} className="flex items-center gap-1.5">
            <span className="text-xs text-text-secondary">
              {localize(config.labelKey as Parameters<typeof localize>[0])}
            </span>
            <Dropdown
              value={currentValue}
              options={options}
              onChange={(value) => onChange(config.key, value === ALL_FILTER_VALUE ? '' : value)}
              sizeClasses={config.sizeClasses ?? 'min-w-[100px]'}
              disabled={disabled === true || config.disabled === true}
              ariaLabel={localize(config.labelKey as Parameters<typeof localize>[0])}
            />
          </div>
        );
      })}
    </div>
  );
}
