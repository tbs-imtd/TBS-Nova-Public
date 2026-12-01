import type { RefObject } from 'react';
import {
  CircleHelp,
  BarChart3,
  FlaskConical,
  GraduationCap,
  History,
  Home,
  Route,
  Shapes,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import type { LearningHubSection } from './learningNavigation';

const sectionItems: Array<{
  id: LearningHubSection;
  icon: LucideIcon;
  labelKey:
    | 'com_ui_learning_nav_home'
    | 'com_ui_learning_nav_paths'
    | 'com_ui_learning_nav_practice'
    | 'com_ui_learning_nav_capabilities'
    | 'com_ui_learning_nav_support'
    | 'com_ui_learning_nav_updates'
    | 'com_ui_learning_nav_insights';
}> = [
  { id: 'home', icon: Home, labelKey: 'com_ui_learning_nav_home' },
  { id: 'paths', icon: Route, labelKey: 'com_ui_learning_nav_paths' },
  { id: 'practice', icon: FlaskConical, labelKey: 'com_ui_learning_nav_practice' },
  { id: 'capabilities', icon: Shapes, labelKey: 'com_ui_learning_nav_capabilities' },
  { id: 'support', icon: CircleHelp, labelKey: 'com_ui_learning_nav_support' },
  { id: 'updates', icon: History, labelKey: 'com_ui_learning_nav_updates' },
];

const insightsItem = {
  id: 'insights' as const,
  icon: BarChart3,
  labelKey: 'com_ui_learning_nav_insights' as const,
};

export default function LearningHubNav({
  activeSection,
  onSelectSection,
  onClose,
  closePanelRef,
  contentVersion,
  showInsights = false,
}: {
  activeSection: LearningHubSection;
  onSelectSection: (section: LearningHubSection) => void;
  onClose?: () => void;
  closePanelRef?: RefObject<HTMLButtonElement>;
  contentVersion: string;
  showInsights?: boolean;
}) {
  const localize = useLocalize();
  const visibleItems = showInsights ? [...sectionItems, insightsItem] : sectionItems;

  return (
    <aside
      data-tour-anchor="learning-nav"
      className="flex h-full w-[248px] flex-col border-r border-border-light bg-surface-primary px-3 py-4"
    >
      <div className="flex items-center justify-between gap-2 px-2 pb-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gc-navy text-white dark:bg-gc-navy-light dark:text-gc-navy-dark">
            <GraduationCap className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-text-primary">
              {localize('com_ui_learning_academy_title')}
            </div>
            <div className="truncate text-xs text-text-secondary">
              {localize('com_ui_learning_academy_product')}
            </div>
          </div>
        </div>
        {onClose && (
          <button
            ref={closePanelRef}
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-secondary transition hover:bg-surface-hover hover:text-text-primary"
            aria-label={localize('com_ui_close')}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <nav
        className="flex flex-1 flex-col gap-1"
        aria-label={localize('com_ui_learning_academy_title')}
      >
        {visibleItems.map(({ id, icon: Icon, labelKey }) => {
          const isActive = id === activeSection;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectSection(id)}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition',
                isActive
                  ? 'bg-surface-tertiary text-text-primary'
                  : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{localize(labelKey)}</span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-border-light px-2 pt-3 text-xs leading-5 text-text-secondary">
        <div>{localize('com_ui_learning_content_version')}</div>
        <div className="font-medium text-text-primary">{contentVersion}</div>
      </div>
    </aside>
  );
}
