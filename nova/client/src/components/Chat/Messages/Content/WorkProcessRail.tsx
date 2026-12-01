import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import type { TAttachment } from 'librechat-data-provider';
import type { WorkProcessStatus } from './workProcess';
import { NovaStarWorkingMark } from './Parts/NovaStarWorkingMark';
import { AttachmentGroup } from './Parts';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export const WORK_PROCESS_TITLE_ROTATION_MS = 8_000;

type WorkProcessRailProps = {
  title: string;
  titleVariants?: string[];
  badge: string;
  status: WorkProcessStatus;
  isExpanded: boolean;
  onToggle: () => void;
  attachments?: TAttachment[];
  hiddenEarlierCount?: number;
  onShowEarlier?: () => void;
  sources?: ReactNode;
  children?: ReactNode;
};

export default function WorkProcessRail({
  title,
  titleVariants,
  badge,
  status,
  isExpanded,
  onToggle,
  attachments,
  hiddenEarlierCount = 0,
  onShowEarlier,
  sources,
  children,
}: WorkProcessRailProps) {
  const localize = useLocalize();
  const [titleVariantIndex, setTitleVariantIndex] = useState(0);
  const titles = titleVariants?.length ? titleVariants : [title];
  const titleRotationKey = titles.join('\u0000');
  const displayTitle = titles[titleVariantIndex % titles.length] ?? title;
  const detailsLabel = localize(isExpanded ? 'com_ui_hide_details' : 'com_ui_view_details');
  const toggleLabel = localize('com_ui_work_process_toggle_details_var', {
    0: title,
    1: badge,
    2: detailsLabel,
  });
  const hasAttachments = (attachments?.length ?? 0) > 0;
  const hasDetails = children != null;

  useEffect(() => {
    setTitleVariantIndex(0);
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    if (status !== 'running' || titles.length < 2 || prefersReducedMotion) {
      return;
    }

    const interval = window.setInterval(() => {
      setTitleVariantIndex((current) => (current + 1) % titles.length);
    }, WORK_PROCESS_TITLE_ROTATION_MS);
    return () => window.clearInterval(interval);
  }, [status, titleRotationKey, titles.length]);

  return (
    <section
      data-testid="work-process-rail"
      className="my-2 overflow-hidden rounded-lg border border-border-light bg-surface-secondary shadow-sm"
    >
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors duration-150 hover:bg-surface-hover-alt focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring-primary"
        aria-expanded={isExpanded}
        aria-label={toggleLabel}
        onClick={onToggle}
      >
        <span className="flex min-w-0 items-center gap-2">
          {isExpanded ? (
            <ChevronDown className="size-4 shrink-0 text-text-tertiary" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-4 shrink-0 text-text-tertiary" aria-hidden="true" />
          )}
          {status === 'running' && <NovaStarWorkingMark size={16} />}
          <span
            key={displayTitle}
            className="motion-safe:animate-fadeIn truncate text-sm font-medium text-text-primary"
          >
            {displayTitle}
          </span>
        </span>
        <span
          className={cn(
            'max-w-[60%] shrink-0 truncate rounded-full border px-2 py-0.5 text-xs',
            status === 'failed'
              ? 'border-border-light bg-surface-primary text-text-warning'
              : 'border-border-light bg-surface-primary text-text-secondary',
          )}
        >
          {badge}
        </span>
      </button>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {`${title}. ${badge}`}
      </span>
      {sources}
      {isExpanded && hasDetails && (
        <div className="border-t border-border-light px-3 py-2">
          {hiddenEarlierCount > 0 && onShowEarlier != null && (
            <button
              type="button"
              className="mb-1.5 rounded px-1 py-0.5 text-xs text-text-secondary transition-colors duration-150 hover:bg-surface-hover-alt hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary"
              onClick={onShowEarlier}
            >
              {localize('com_ui_work_process_show_earlier_var', { 0: hiddenEarlierCount })}
            </button>
          )}
          {children}
        </div>
      )}
      {hasAttachments && (
        <div className="border-t border-border-light px-3 py-2">
          <AttachmentGroup attachments={attachments} />
        </div>
      )}
    </section>
  );
}
