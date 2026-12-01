import { useEffect, useState } from 'react';
import {
  Rocket,
  Shield,
  MessageSquare,
  FileText,
  Cpu,
  Wrench,
  BookOpen,
  Bot,
  ChevronDown,
  ExternalLink,
  Languages,
  ArrowLeft,
  SearchCheck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import * as Collapsible from '@radix-ui/react-collapsible';

import { scrollLearningElementIntoView } from '~/components/LearningHub/learningScroll';
import MarkdownLite from '~/components/Chat/Messages/Content/MarkdownLite';
import type { FAQCategory, FAQExperienceLabels, FAQItem } from '~/content/faq';
import type {
  LearningHubContent,
  LearningLab,
  LearningModule,
  LearningSource,
} from '~/content/learning';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const SUPPORT_PLACEHOLDERS = {
  teams: '{{SUPPORT_TEAMS_CHANNEL}}',
  email: '{{SUPPORT_EMAIL}}',
};

const iconMap: Record<string, LucideIcon> = {
  Rocket,
  Shield,
  MessageSquare,
  FileText,
  Cpu,
  Wrench,
  BookOpen,
  Bot,
  Languages,
  SearchCheck,
};

function FAQItemMetadata({
  item,
  labels,
  learningContent,
  sources,
  onOpenHref,
  onSelectModule,
  onSelectLab,
}: {
  item: FAQItem;
  labels?: FAQExperienceLabels;
  learningContent?: LearningHubContent;
  sources?: LearningSource[];
  onOpenHref?: (href: string) => void;
  onSelectModule?: (module: LearningModule) => void;
  onSelectLab?: (lab: LearningLab) => void;
}) {
  if (!labels) {
    return null;
  }

  const itemSources =
    sources?.filter((source) => item.governance.sourceIds.includes(source.id)) ?? [];
  const relatedModules =
    learningContent?.modules.filter((module) => item.relatedModuleIds.includes(module.id)) ?? [];
  const relatedLabs =
    learningContent?.labs.filter((lab) => item.relatedLabIds.includes(lab.id)) ?? [];

  return (
    <div className="mt-4 border-t border-border-light pt-3">
      <div className="rounded-lg bg-surface-primary px-3 py-2.5">
        <div className="text-xs font-medium text-text-primary">
          {labels.configurationNoticeLabel}
        </div>
        <p className="mt-1 text-xs leading-5 text-text-secondary">
          {item.applicability.availabilityNote}
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {item.applicability.capabilities.map((capability) => (
            <span
              key={capability}
              className="rounded-md bg-surface-secondary px-2 py-1 text-[11px] text-text-secondary"
            >
              {learningContent?.labels.capabilityLabels[capability] ?? capability}
            </span>
          ))}
        </div>
      </div>

      {(relatedModules.length > 0 || relatedLabs.length > 0) && (
        <div className="mt-3">
          <div className="text-xs font-semibold text-text-primary">
            {labels.relatedLearningLabel}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {relatedModules.map((module) => (
              <button
                key={module.id}
                type="button"
                onClick={() => onSelectModule?.(module)}
                className="text-xs font-medium text-text-primary underline decoration-border-medium underline-offset-2 hover:decoration-current"
              >
                {module.title}
              </button>
            ))}
            {relatedLabs.map((lab) => (
              <button
                key={lab.id}
                type="button"
                onClick={() => onSelectLab?.(lab)}
                className="text-xs font-medium text-text-primary underline decoration-border-medium underline-offset-2 hover:decoration-current"
              >
                {lab.title}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-text-secondary">
        <span>
          {labels.lastVerifiedLabel} {item.governance.lastVerifiedAt}
        </span>
        {item.relatedRoute && onOpenHref && (
          <button
            type="button"
            onClick={() => onOpenHref(item.relatedRoute ?? '/c/new')}
            className="inline-flex items-center gap-1 font-medium text-text-primary underline decoration-border-medium underline-offset-2 hover:decoration-current"
          >
            {labels.openFeatureLabel}
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>

      {itemSources.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
          <span className="font-semibold text-text-secondary">{labels.sourcesLabel}</span>
          {itemSources.map((source) => (
            <button
              key={source.id}
              type="button"
              onClick={() => onOpenHref?.(source.href)}
              className="font-medium text-text-primary underline decoration-border-medium underline-offset-2 hover:decoration-current"
            >
              {source.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AnswerContent({ answer }: { answer: string }) {
  const localize = useLocalize();
  const { data: startupConfig } = useGetStartupConfig();
  const parts = answer.split(
    new RegExp(`(${SUPPORT_PLACEHOLDERS.teams}|${SUPPORT_PLACEHOLDERS.email})`, 'g'),
  );

  if (
    !answer.includes(SUPPORT_PLACEHOLDERS.teams) &&
    !answer.includes(SUPPORT_PLACEHOLDERS.email)
  ) {
    return <MarkdownLite content={answer} />;
  }

  return (
    <span>
      {parts.map((part, index) => {
        if (part === SUPPORT_PLACEHOLDERS.teams) {
          return (
            <a
              key={`teams-${index}`}
              href={startupConfig?.supportTeamsChannelURL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-gc-navy underline-offset-2 hover:underline dark:text-gc-navy-light"
            >
              {localize('com_ui_support_teams_channel_label')}
            </a>
          );
        }
        if (part === SUPPORT_PLACEHOLDERS.email) {
          return (
            <a
              key={`email-${index}`}
              href={startupConfig?.tbsServiceDeskURL}
              className="font-medium text-gc-navy underline-offset-2 hover:underline dark:text-gc-navy-light"
            >
              {localize('com_ui_faq_service_desk')}
            </a>
          );
        }
        return <span key={`text-${index}`}>{part}</span>;
      })}
    </span>
  );
}

function FAQItemRow({
  item,
  isOpen,
  onToggle,
  labels,
  learningContent,
  sources,
  onOpenHref,
  onSelectModule,
  onSelectLab,
}: {
  item: FAQItem;
  isOpen: boolean;
  onToggle: (open: boolean) => void;
  labels?: FAQExperienceLabels;
  learningContent?: LearningHubContent;
  sources?: LearningSource[];
  onOpenHref?: (href: string) => void;
  onSelectModule?: (module: LearningModule) => void;
  onSelectLab?: (lab: LearningLab) => void;
}) {
  return (
    <Collapsible.Root open={isOpen} onOpenChange={onToggle}>
      <div
        className={cn(
          'rounded-xl border transition-colors duration-200',
          isOpen
            ? 'border-border-medium bg-surface-secondary'
            : 'border-border-light bg-surface-primary hover:border-border-medium',
        )}
      >
        <Collapsible.Trigger className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left">
          <h3 className="text-sm font-medium leading-snug text-text-primary">{item.question}</h3>
          <ChevronDown
            className={cn(
              'h-4 w-4 shrink-0 text-text-secondary transition-transform duration-200',
              isOpen && 'rotate-180',
            )}
            aria-hidden
          />
        </Collapsible.Trigger>
        <Collapsible.Content>
          <div className="border-t border-border-light px-4 pb-4 pt-3 text-sm leading-relaxed text-text-secondary">
            <AnswerContent answer={item.answer} />
            <FAQItemMetadata
              item={item}
              labels={labels}
              learningContent={learningContent}
              sources={sources}
              onOpenHref={onOpenHref}
              onSelectModule={onSelectModule}
              onSelectLab={onSelectLab}
            />
          </div>
        </Collapsible.Content>
      </div>
    </Collapsible.Root>
  );
}

export default function FAQCategoryView({
  category,
  onGoToLanding,
  selectedItemId,
  onItemOpen,
  labels,
  learningContent,
  sources,
  onOpenHref,
  onSelectModule,
  onSelectLab,
}: {
  category: FAQCategory;
  onGoToLanding: () => void;
  selectedItemId?: string | null;
  onItemOpen?: (itemId: string | null) => void;
  labels?: FAQExperienceLabels;
  learningContent?: LearningHubContent;
  sources?: LearningSource[];
  onOpenHref?: (href: string) => void;
  onSelectModule?: (module: LearningModule) => void;
  onSelectLab?: (lab: LearningLab) => void;
}) {
  const localize = useLocalize();
  const Icon = iconMap[category.icon] ?? BookOpen;
  const initiallyOpenItemIds = selectedItemId
    ? [selectedItemId]
    : category.items.slice(0, 1).map((item) => item.id);

  const [openItems, setOpenItems] = useState<Set<string>>(() => new Set(initiallyOpenItemIds));

  useEffect(() => {
    if (!selectedItemId || !category.items.some((item) => item.id === selectedItemId)) {
      return;
    }
    setOpenItems((current) => new Set([...current, selectedItemId]));
    requestAnimationFrame(() => {
      const item = document.getElementById(`faq-${selectedItemId}`);
      if (item) {
        scrollLearningElementIntoView(item);
      }
    });
  }, [category.items, selectedItemId]);

  const toggleItem = (id: string, open: boolean) => {
    setOpenItems((prev) => {
      const next = new Set(prev);
      if (open) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
    onItemOpen?.(open ? id : null);
  };

  return (
    <div>
      {/* Breadcrumb */}
      <button
        type="button"
        onClick={onGoToLanding}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary transition hover:text-text-primary"
      >
        <ArrowLeft className="h-3 w-3" aria-hidden />
        {localize('com_ui_faq_all_categories')}
      </button>

      {/* Category header */}
      <div className="mb-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-submit text-white">
            <Icon className="h-5 w-5" aria-hidden />
          </div>
          <div>
            <h2 className="text-base font-semibold text-text-primary">{category.title}</h2>
            <p className="text-xs text-text-secondary">{category.description}</p>
          </div>
        </div>
      </div>

      {/* FAQ items */}
      <div className="space-y-2">
        {category.items.map((item) => (
          <div key={item.id} id={`faq-${item.id}`} className="scroll-mt-4">
            <FAQItemRow
              item={item}
              isOpen={openItems.has(item.id)}
              onToggle={(open) => toggleItem(item.id, open)}
              labels={labels}
              learningContent={learningContent}
              sources={sources}
              onOpenHref={onOpenHref}
              onSelectModule={onSelectModule}
              onSelectLab={onSelectLab}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
