import { useState } from 'react';
import {
  Rocket,
  Shield,
  MessageSquare,
  FileText,
  Cpu,
  Wrench,
  BookOpen,
  ChevronDown,
  ArrowLeft,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import * as Collapsible from '@radix-ui/react-collapsible';

import MarkdownLite from '~/components/Chat/Messages/Content/MarkdownLite';
import type { FAQCategory, FAQItem } from '~/content/faq';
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
};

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
}: {
  item: FAQItem;
  isOpen: boolean;
  onToggle: () => void;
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
          </div>
        </Collapsible.Content>
      </div>
    </Collapsible.Root>
  );
}

export default function FAQCategoryView({
  category,
  onGoToLanding,
}: {
  category: FAQCategory;
  onGoToLanding: () => void;
}) {
  const localize = useLocalize();
  const Icon = iconMap[category.icon] ?? BookOpen;

  const [openItems, setOpenItems] = useState<Set<string>>(
    () => new Set(category.items.length > 0 ? [category.items[0].id] : []),
  );

  const toggleItem = (id: string) => {
    setOpenItems((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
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
          <FAQItemRow
            key={item.id}
            item={item}
            isOpen={openItems.has(item.id)}
            onToggle={() => toggleItem(item.id)}
          />
        ))}
      </div>
    </div>
  );
}
