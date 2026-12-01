import React, { useEffect, useMemo, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLocalize } from '~/hooks';

type PaginationItem = number | 'start-ellipsis' | 'end-ellipsis';

type MarketplacePaginationProps = {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
  isLoading?: boolean;
  onPageChange: (page: number) => void;
};

const getPaginationItems = (currentPage: number, totalPages: number): PaginationItem[] => {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  if (currentPage <= 3) {
    return [1, 2, 3, 4, 'end-ellipsis', totalPages];
  }

  if (currentPage >= totalPages - 2) {
    return [1, 'start-ellipsis', totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  }

  return [
    1,
    'start-ellipsis',
    currentPage - 1,
    currentPage,
    currentPage + 1,
    'end-ellipsis',
    totalPages,
  ];
};

export default function MarketplacePagination({
  page,
  pageSize,
  totalItems,
  totalPages,
  hasPreviousPage,
  hasNextPage,
  isLoading,
  onPageChange,
}: MarketplacePaginationProps) {
  const localize = useLocalize();
  const pendingFocusPageRef = useRef<number | null>(null);
  const pageButtonRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const paginationItems = useMemo(() => getPaginationItems(page, totalPages), [page, totalPages]);
  const startItem = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = totalItems === 0 ? 0 : Math.min(page * pageSize, totalItems);

  useEffect(() => {
    if (isLoading || pendingFocusPageRef.current !== page) {
      return;
    }

    pageButtonRefs.current[page]?.focus({ preventScroll: true });
    pendingFocusPageRef.current = null;
  }, [isLoading, page]);

  const handlePageSelection = (nextPage: number) => {
    pendingFocusPageRef.current = nextPage;
    onPageChange(nextPage);
  };

  return (
    <div className="flex flex-col gap-4 border-t border-border-light pt-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <p className="text-sm font-medium text-text-primary">
          {localize('com_agents_pagination_summary', {
            start: startItem.toLocaleString(),
            end: endItem.toLocaleString(),
            total: totalItems.toLocaleString(),
          })}
        </p>
        <p className="text-sm text-text-secondary">
          {localize('com_agents_page_of', {
            current: page,
            total: totalPages,
          })}
        </p>
      </div>
      {totalPages > 1 && (
        <nav
          aria-label={localize('com_agents_pagination_nav')}
          className="flex items-center justify-center"
        >
          <ul className="flex flex-wrap items-center justify-center gap-2">
            <li>
              <button
                type="button"
                onClick={() => handlePageSelection(page - 1)}
                disabled={!hasPreviousPage || isLoading}
                aria-label={localize('com_agents_pagination_previous')}
                className="inline-flex min-h-9 min-w-9 items-center gap-1 rounded-lg border border-border-light bg-surface-primary px-3 text-sm font-medium text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary disabled:pointer-events-none disabled:opacity-40"
              >
                <ChevronLeft aria-hidden="true" className="h-4 w-4" />
                <span>{localize('com_agents_pagination_previous')}</span>
              </button>
            </li>
            {paginationItems.map((item) => {
              if (typeof item !== 'number') {
                return (
                  <li key={item}>
                    <span
                      aria-hidden="true"
                      className="inline-flex min-h-9 min-w-9 items-center justify-center text-sm text-text-secondary"
                    >
                      …
                    </span>
                  </li>
                );
              }

              const isCurrentPage = item === page;

              return (
                <li key={item}>
                  <button
                    ref={(element) => {
                      pageButtonRefs.current[item] = element;
                    }}
                    type="button"
                    onClick={() => handlePageSelection(item)}
                    disabled={isLoading}
                    aria-current={isCurrentPage ? 'page' : undefined}
                    aria-label={
                      isCurrentPage
                        ? localize('com_agents_pagination_current_page', { page: item })
                        : localize('com_agents_pagination_go_to_page', { page: item })
                    }
                    className={`inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary ${
                      isCurrentPage
                        ? 'border-primary bg-primary text-white'
                        : 'border-border-light bg-surface-primary text-text-primary hover:bg-surface-hover'
                    } disabled:pointer-events-none`}
                  >
                    {item}
                  </button>
                </li>
              );
            })}
            <li>
              <button
                type="button"
                onClick={() => handlePageSelection(page + 1)}
                disabled={!hasNextPage || isLoading}
                aria-label={localize('com_agents_pagination_next')}
                className="inline-flex min-h-9 min-w-9 items-center gap-1 rounded-lg border border-border-light bg-surface-primary px-3 text-sm font-medium text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary disabled:pointer-events-none disabled:opacity-40"
              >
                <span>{localize('com_agents_pagination_next')}</span>
                <ChevronRight aria-hidden="true" className="h-4 w-4" />
              </button>
            </li>
          </ul>
        </nav>
      )}
    </div>
  );
}
