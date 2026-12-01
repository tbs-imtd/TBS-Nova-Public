import React from 'react';
import { Spinner } from '@librechat/client';
import type { TOptions } from 'i18next';
import type { TranslationKeys } from '~/hooks';
import useChatCategoryColors from '~/hooks/useChatCategoryColors';
import { cn, renderHighlightedText } from '~/utils';

interface ConvoLinkProps {
  isActiveConvo: boolean;
  isPopoverActive: boolean;
  title: string | null;
  isTitleLoading?: boolean;
  category?: string | null;
  searchQuery?: string;
  searchSnippet?: string;
  onRename: () => void;
  isSmallScreen: boolean;
  localize: (key: TranslationKeys, options?: TOptions) => string;
}

const ConvoLink: React.FC<ConvoLinkProps> = ({
  isActiveConvo,
  isPopoverActive,
  title,
  isTitleLoading = false,
  category,
  searchQuery,
  searchSnippet,
  onRename,
  isSmallScreen,
  localize,
}) => {
  const { getColor } = useChatCategoryColors();
  const normalizedCategory = (category ?? '').trim();
  const normalizedSnippet = (searchSnippet ?? '').trim();

  return (
    <div
      className="relative flex grow items-center overflow-hidden rounded-md px-2"
      title={isTitleLoading ? undefined : (title ?? undefined)}
      style={{ width: '100%' }}
    >
      <div
        className={cn(
          'relative z-10 flex min-w-0 flex-1 overflow-hidden text-[0.8125rem] leading-5',
          normalizedSnippet
            ? 'flex-col justify-center gap-0.5'
            : 'items-center gap-2 whitespace-nowrap',
        )}
        style={{ textOverflow: 'clip' }}
      >
        <div
          className="min-w-0 max-w-full overflow-hidden whitespace-nowrap"
          style={{ textOverflow: 'clip' }}
          onDoubleClick={(e) => {
            if (isSmallScreen) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            onRename();
          }}
          aria-busy={isTitleLoading}
          aria-label={
            isTitleLoading ? localize('com_ui_loading') : title || localize('com_ui_untitled')
          }
        >
          {isTitleLoading ? (
            <Spinner className="size-3.5 shrink-0 text-text-secondary" aria-hidden="true" />
          ) : (
            renderHighlightedText(title || localize('com_ui_untitled'), searchQuery)
          )}
        </div>

        {normalizedSnippet && (
          <div className="min-w-0 max-w-full overflow-hidden whitespace-nowrap text-xs leading-4 text-text-secondary">
            {renderHighlightedText(normalizedSnippet, searchQuery)}
          </div>
        )}

        {normalizedCategory &&
          !normalizedSnippet &&
          (isSmallScreen ? (
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: getColor(normalizedCategory) }}
              title={normalizedCategory}
              aria-label={normalizedCategory}
            />
          ) : (
            <span
              className="inline-flex max-w-[96px] shrink-0 items-center gap-1 rounded-full bg-surface-tertiary px-1.5 py-0.5 text-[0.65rem] leading-4 text-text-secondary"
              title={normalizedCategory}
            >
              <span
                className="size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: getColor(normalizedCategory) }}
                aria-hidden="true"
              />
              <span className="truncate">{normalizedCategory}</span>
            </span>
          ))}
      </div>
      <div
        className={cn(
          'pointer-events-none absolute bottom-0.5 right-0.5 top-0.5 z-0 w-20 rounded-r-md bg-gradient-to-l',
          isActiveConvo || isPopoverActive
            ? 'from-surface-active-alt'
            : 'from-surface-primary-alt from-0% to-transparent group-hover:from-surface-active-alt group-hover:from-40%',
        )}
        aria-hidden="true"
      />
    </div>
  );
};

export default ConvoLink;
