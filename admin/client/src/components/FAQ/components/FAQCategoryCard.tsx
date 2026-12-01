import {
  Rocket,
  Shield,
  MessageSquare,
  FileText,
  Cpu,
  Wrench,
  BookOpen,
  ChevronRight,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import type { FAQCategory } from '~/content/faq';
import { useLocalize } from '~/hooks';

const iconMap: Record<string, LucideIcon> = {
  Rocket,
  Shield,
  MessageSquare,
  FileText,
  Cpu,
  Wrench,
  BookOpen,
};

export default function FAQCategoryCard({
  category,
  onClick,
}: {
  category: FAQCategory;
  onClick: () => void;
}) {
  const localize = useLocalize();
  const Icon = iconMap[category.icon] ?? BookOpen;

  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-border-light bg-surface-secondary p-5 text-left transition-all duration-200 hover:border-border-medium hover:shadow-sm"
    >
      {/* Subtle top accent line */}
      <div className="absolute inset-x-0 top-0 h-0.5 bg-surface-submit opacity-0 transition-opacity duration-200 group-hover:opacity-100" />

      <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-surface-tertiary text-text-primary transition-colors group-hover:bg-surface-submit group-hover:text-white">
        <Icon className="h-4 w-4" aria-hidden />
      </div>

      <h3 className="text-sm font-semibold text-text-primary">{category.title}</h3>
      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-text-secondary">
        {category.description}
      </p>

      <div className="mt-auto flex items-center justify-between gap-2 pt-4">
        <span className="rounded-md bg-surface-tertiary px-2 py-0.5 text-[11px] font-medium text-text-secondary">
          {category.items.length}{' '}
          <span aria-hidden="true">{localize('com_ui_faq_question_label').replace(':', '')}</span>
        </span>
        <ChevronRight
          className="h-3.5 w-3.5 text-text-secondary opacity-0 transition-all duration-200 group-hover:translate-x-0.5 group-hover:opacity-100"
          aria-hidden
        />
      </div>
    </button>
  );
}
