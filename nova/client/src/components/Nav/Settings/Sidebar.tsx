import * as Tabs from '@radix-ui/react-tabs';
import { Search, X, ChevronRight } from 'lucide-react';
import type { SettingsContextValue, SettingsTab } from './types';
import { useLocalize } from '~/hooks';
import { TABS, TAB_GROUPS } from './types';
import { cn } from '~/utils';

interface SidebarProps {
  ctx: SettingsContextValue;
  query: string;
  onQueryChange: (q: string) => void;
  onSelectTab: (tab: SettingsTab) => void;
  showChevron?: boolean;
  hideTabs?: boolean;
}

export default function Sidebar({
  ctx,
  query,
  onQueryChange,
  onSelectTab,
  showChevron = false,
  hideTabs = false,
}: SidebarProps) {
  const localize = useLocalize();
  const tabs = TABS.filter((t) => !t.show || t.show(ctx));
  const groupedTabs = TAB_GROUPS.map((group) => ({ ...group, tabs: [] as typeof tabs }));
  const groupsById = new Map(groupedTabs.map((group) => [group.id, group]));
  for (const tab of tabs) {
    groupsById.get(tab.group)?.tabs.push(tab);
  }

  return (
    <div className="flex w-full flex-col gap-3 md:w-[230px]">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary"
          aria-hidden="true"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query.length > 0) {
              e.preventDefault();
              e.stopPropagation();
              onQueryChange('');
            }
          }}
          placeholder={localize('com_ui_settings_search_placeholder')}
          aria-label={localize('com_ui_settings_search_placeholder')}
          className="w-full rounded-lg bg-surface-secondary py-2 pl-8 pr-8 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-border-xheavy"
        />
        {query.length > 0 && (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            aria-label={localize('com_ui_clear_search')}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus:outline-none focus:ring-2 focus:ring-border-xheavy"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {!hideTabs && (
        <Tabs.List
          aria-label={localize('com_nav_settings')}
          className="flex flex-col gap-4 overflow-visible"
        >
          {groupedTabs.map((group) =>
            group.tabs.length > 0 ? (
              <div key={group.id} className="flex flex-col gap-1" role="presentation">
                <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-text-tertiary">
                  {localize(group.labelKey)}
                </p>
                {group.tabs.map((tab) => (
                  <Tabs.Trigger
                    key={tab.id}
                    value={tab.id}
                    onClick={() => onSelectTab(tab.id)}
                    className={cn(
                      'flex min-h-10 items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm text-text-secondary transition-colors hover:bg-surface-hover md:py-2',
                      'radix-state-active:bg-surface-tertiary radix-state-active:font-medium radix-state-active:text-text-primary',
                      'focus:outline-none focus:ring-2 focus:ring-border-xheavy focus:ring-offset-2 focus:ring-offset-surface-primary',
                    )}
                  >
                    <span className="flex items-center gap-2">
                      {tab.icon}
                      <span className="whitespace-nowrap">{localize(tab.labelKey)}</span>
                    </span>
                    {showChevron && (
                      <ChevronRight
                        className="h-4 w-4 flex-shrink-0 text-text-tertiary"
                        aria-hidden="true"
                      />
                    )}
                  </Tabs.Trigger>
                ))}
              </div>
            ) : null,
          )}
        </Tabs.List>
      )}
    </div>
  );
}
