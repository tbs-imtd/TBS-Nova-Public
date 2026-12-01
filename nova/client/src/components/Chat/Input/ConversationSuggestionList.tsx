import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Constants } from 'librechat-data-provider';
import { cn } from '~/utils';

export type ConversationSuggestion = {
  id: string;
  label: string;
  value: string;
  description?: string;
};

type ConversationSuggestionListProps = {
  labelId: string;
  label: ReactNode;
  suggestions: ConversationSuggestion[];
  onSelect: (suggestion: ConversationSuggestion) => void;
  className?: string;
  secondaryLabel?: ReactNode;
  showAll?: boolean;
  onShowAll?: () => void;
  moreLabel?: string;
  disabled?: boolean;
};

export default function ConversationSuggestionList({
  labelId,
  label,
  suggestions,
  onSelect,
  className,
  secondaryLabel,
  showAll = false,
  onShowAll,
  moreLabel,
  disabled = false,
}: ConversationSuggestionListProps) {
  return (
    <section className={cn('w-full', className)} aria-labelledby={labelId}>
      <div className="mb-1.5 flex items-center justify-between gap-3 px-2">
        <p id={labelId} className="text-xs font-medium text-text-secondary">
          {label}
        </p>
        {secondaryLabel}
      </div>
      <div
        role="group"
        aria-labelledby={labelId}
        className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-x-3 gap-y-0.5"
      >
        {suggestions.slice(0, Constants.MAX_CONVO_STARTERS).map((suggestion, suggestionIndex) => (
          <button
            key={suggestion.id}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(suggestion)}
            style={{
              animationDelay: `${suggestionIndex * 75}ms`,
              animationFillMode: 'backwards',
            }}
            className={cn(
              'group flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-text-secondary transition-colors duration-150 fade-in hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:ring-gc-navy-light',
              suggestionIndex >= 2 && !showAll && '[@media(max-height:560px)]:hidden',
            )}
          >
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 block break-words">{suggestion.label}</span>
              {suggestion.description && (
                <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-text-tertiary">
                  {suggestion.description}
                </span>
              )}
            </span>
            <ChevronRight
              className="size-4 shrink-0 text-text-tertiary transition-all duration-150 group-hover:translate-x-0.5 group-hover:text-text-secondary"
              aria-hidden="true"
            />
          </button>
        ))}
      </div>
      {!showAll && suggestions.length > 2 && onShowAll && moreLabel && (
        <button
          type="button"
          disabled={disabled}
          onClick={onShowAll}
          className="mt-1 hidden min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-medium text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light [@media(max-height:560px)]:inline-flex"
        >
          {moreLabel}
          <ChevronDown className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
