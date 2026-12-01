import { useEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@librechat/client';
import { useLocalize } from '~/hooks';

interface PanelPaginationProps {
  pageIndex: number;
  totalPages: number;
  onPageChange: (pageIndex: number) => void;
}

export default function PanelPagination({
  pageIndex,
  totalPages,
  onPageChange,
}: PanelPaginationProps) {
  const localize = useLocalize();
  const lastPageIndex = Math.max(totalPages - 1, 0);
  const currentPageIndex = Math.min(Math.max(pageIndex, 0), lastPageIndex);

  useEffect(() => {
    if (currentPageIndex !== pageIndex) {
      onPageChange(currentPageIndex);
    }
  }, [currentPageIndex, onPageChange, pageIndex]);

  if (totalPages <= 1) {
    return null;
  }

  return (
    <nav className="flex shrink-0 items-center gap-1.5" aria-label={localize('com_ui_pagination')}>
      <Button
        variant="outline"
        size="icon"
        className="size-8 shrink-0"
        onClick={() => onPageChange(currentPageIndex - 1)}
        disabled={currentPageIndex === 0}
        aria-label={localize('com_ui_previous_page')}
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
      </Button>
      <span
        className="min-w-12 whitespace-nowrap text-center text-sm tabular-nums text-text-secondary"
        aria-live="polite"
      >
        {currentPageIndex + 1} / {totalPages}
      </span>
      <Button
        variant="outline"
        size="icon"
        className="size-8 shrink-0"
        onClick={() => onPageChange(currentPageIndex + 1)}
        disabled={currentPageIndex === lastPageIndex}
        aria-label={localize('com_ui_next_page')}
      >
        <ChevronRight className="size-4" aria-hidden="true" />
      </Button>
    </nav>
  );
}
