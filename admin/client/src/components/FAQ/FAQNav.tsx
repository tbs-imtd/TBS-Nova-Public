import type { RefObject } from 'react';
import {
  Rocket,
  Shield,
  MessageSquare,
  FileText,
  Cpu,
  Wrench,
  BookOpen,
  HelpCircle,
  LayoutGrid,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import type { FAQCategory } from '~/content/faq';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const iconMap: Record<string, LucideIcon> = {
  Rocket,
  Shield,
  MessageSquare,
  FileText,
  Cpu,
  Wrench,
  BookOpen,
};

export default function FAQNav({
  categories,
  activeCategoryId,
  onSelectCategory,
  onGoToLanding,
  onClose,
  closePanelRef,
}: {
  categories: FAQCategory[];
  activeCategoryId: string | null;
  onSelectCategory: (category: FAQCategory) => void;
  onGoToLanding: () => void;
  onClose?: () => void;
  closePanelRef?: RefObject<HTMLButtonElement>;
}) {
  const localize = useLocalize();

  return (
    <div className="flex h-full w-[260px] flex-col gap-2 rounded-xl border border-border-light bg-surface-primary p-3">
      <div className="flex items-center justify-between gap-2 px-1 pb-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
          <HelpCircle className="h-4 w-4" aria-hidden />
          {localize('com_ui_faq')}
        </div>
        {onClose && (
          <button
            ref={closePanelRef}
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-text-secondary transition hover:bg-surface-hover hover:text-text-primary"
            aria-label={localize('com_ui_close')}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>

      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto">
        <button
          type="button"
          onClick={onGoToLanding}
          className={cn(
            'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition',
            activeCategoryId === null
              ? 'bg-surface-tertiary text-text-primary'
              : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
          )}
        >
          <LayoutGrid className="h-4 w-4" aria-hidden />
          <span aria-hidden="true">{localize('com_ui_faq_all_categories')}</span>
        </button>

        <div className="my-1 border-t border-border-light" />

        {categories.map((category) => {
          const Icon = iconMap[category.icon] ?? BookOpen;
          const isActive = category.id === activeCategoryId;

          return (
            <button
              key={category.id}
              type="button"
              onClick={() => onSelectCategory(category)}
              className={cn(
                'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition',
                isActive
                  ? 'bg-surface-tertiary text-text-primary'
                  : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden />
              <span className="truncate">{category.title}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
