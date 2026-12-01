import {
  ArrowRight,
  BookOpen,
  CircleHelp,
  Cpu,
  FileText,
  Map,
  MessageSquare,
  Rocket,
  Shield,
  Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import FAQCategoryView from '~/components/FAQ/FAQCategoryView';
import { FAQContactBanner } from '~/components/FAQ/components';
import { useOnboardingTour } from '~/components/Tour';
import type { FAQCategory, FAQContent } from '~/content/faq';
import type { LearningHubContent, LearningLab, LearningModule } from '~/content/learning';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import { LEARNING_TILE_INTERACTION_CLASS } from './learningTileStyles';

const iconMap: Record<string, LucideIcon> = {
  Rocket,
  Shield,
  MessageSquare,
  FileText,
  Cpu,
  Wrench,
  BookOpen,
};

export default function LearningSupportView({
  content,
  selectedCategory,
  selectedItemId,
  onSelectCategory,
  onGoToLanding,
  onItemOpen,
  learningContent,
  onOpenHref,
  onSelectModule,
  onSelectLab,
}: {
  content: FAQContent;
  selectedCategory: FAQCategory | null;
  selectedItemId: string | null;
  onSelectCategory: (category: FAQCategory) => void;
  onGoToLanding: () => void;
  onItemOpen: (itemId: string | null) => void;
  learningContent: LearningHubContent;
  onOpenHref: (href: string) => void;
  onSelectModule: (module: LearningModule) => void;
  onSelectLab: (lab: LearningLab) => void;
}) {
  const localize = useLocalize();
  const { openLibrary } = useOnboardingTour();

  if (selectedCategory) {
    return (
      <div className="mx-auto w-full max-w-4xl pb-10">
        <FAQCategoryView
          category={selectedCategory}
          onGoToLanding={onGoToLanding}
          selectedItemId={selectedItemId}
          onItemOpen={onItemOpen}
          labels={content.labels}
          learningContent={learningContent}
          sources={content.sources}
          onOpenHref={onOpenHref}
          onSelectModule={onSelectModule}
          onSelectLab={onSelectLab}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl pb-10">
      <header className="border-b border-border-light pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gc-navy dark:text-gc-navy-light">
          {localize('com_ui_learning_nav_support')}
        </p>
        <h2 className="mt-2 text-2xl font-semibold text-text-primary">{content.title}</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-text-secondary">{content.subtitle}</p>
        <p className="mt-3 flex items-center gap-2 text-xs text-text-secondary">
          <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
          {localize('com_ui_learning_support_search_hint')}
        </p>
      </header>

      <div className="mt-6 border-y border-border-light">
        <button
          type="button"
          onClick={() => openLibrary('learning-hub')}
          className="group flex w-full items-center gap-3 rounded-lg px-1 py-4 text-left transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring-primary"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-text-secondary transition-colors group-hover:text-gc-navy dark:group-hover:text-gc-navy-light">
            <Map className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-text-primary">
              {localize('com_ui_tour_learning_support_title')}
            </span>
            <span className="mt-0.5 block text-xs leading-5 text-text-secondary">
              {localize('com_ui_tour_learning_support_description')}
            </span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
        </button>
      </div>

      <div className="-mx-4 mt-6 grid border-y border-border-light sm:grid-cols-2">
        {content.categories.map((category, index) => {
          const Icon = iconMap[category.icon] ?? BookOpen;
          return (
            <button
              key={category.id}
              type="button"
              onClick={() => onSelectCategory(category)}
              className={cn(
                'group flex min-h-28 items-start gap-3 border-border-light px-4 py-5 text-left',
                LEARNING_TILE_INTERACTION_CLASS,
                index % 2 === 0 && 'sm:border-r',
                index > 0 && 'border-t',
                index === 1 && 'sm:border-t-0',
              )}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-text-secondary transition group-hover:text-gc-navy dark:group-hover:text-gc-navy-light">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-text-primary group-hover:text-gc-navy dark:group-hover:text-gc-navy-light">
                  {category.title}
                </span>
                <span className="mt-1 line-clamp-2 block text-xs leading-5 text-text-secondary">
                  {category.description}
                </span>
                <span className="mt-2 block text-xs text-text-secondary">
                  {category.items.length} {localize('com_ui_faq_question_label').replace(':', '')}
                </span>
              </span>
              <ArrowRight
                className="mt-1 h-4 w-4 shrink-0 text-text-secondary"
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>

      <FAQContactBanner title={content.contactTitle} description={content.contactDescription} />
    </div>
  );
}
