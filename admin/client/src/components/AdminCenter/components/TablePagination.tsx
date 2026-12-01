import { useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, Dropdown } from '@librechat/client';
import { useLocalize } from '~/hooks';

type TablePaginationProps = {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  pageSizeOptions?: number[];
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  isLoading?: boolean;
};

export default function TablePagination({
  page,
  totalPages,
  totalItems,
  pageSize,
  pageSizeOptions = [25, 50, 100],
  onPageChange,
  onPageSizeChange,
  isLoading,
}: TablePaginationProps) {
  const localize = useLocalize();
  const [pageInput, setPageInput] = useState(String(page));

  useEffect(() => {
    setPageInput(String(page));
  }, [page]);

  const handlePageInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPageInput(e.target.value);
  };

  const handlePageInputBlur = () => {
    const newPage = parseInt(pageInput, 10);
    if (!isNaN(newPage) && newPage >= 1 && newPage <= totalPages) {
      onPageChange(newPage);
    } else {
      setPageInput(String(page));
    }
  };

  const handlePageInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handlePageInputBlur();
    }
  };

  const startItem = (page - 1) * pageSize + 1;
  const endItem = Math.min(page * pageSize, totalItems);

  const sizeOptions = pageSizeOptions.map((size) => ({
    value: String(size),
    label: String(size),
  }));

  return (
    <div className="flex flex-col items-center justify-between gap-3 text-xs text-text-secondary sm:flex-row">
      <div>
        {totalItems > 0 ? (
          <span>
            {localize('com_ui_showing')} {startItem}-{endItem} {localize('com_ui_of')}{' '}
            {totalItems.toLocaleString()}
          </span>
        ) : (
          <span>{localize('com_ui_no_results')}</span>
        )}
      </div>

      <div className="flex items-center gap-4">
        {/* Rows per page */}
        <div className="flex items-center gap-2">
          <span>{localize('com_ui_admin_rows_per_page')}</span>
          <Dropdown
            value={String(pageSize)}
            options={sizeOptions}
            onChange={(value) => onPageSizeChange(Number(value))}
            sizeClasses="w-16"
          />
        </div>

        {/* Page navigation */}
        <div className="flex items-center gap-2">
          <span>{localize('com_ui_page')}</span>
          <input
            type="text"
            value={pageInput}
            onChange={handlePageInputChange}
            onBlur={handlePageInputBlur}
            onKeyDown={handlePageInputKeyDown}
            className="w-12 rounded-md border border-border-light bg-surface-primary px-2 py-1 text-center text-xs text-text-primary focus:border-border-heavy focus:outline-none"
            disabled={isLoading}
          />
          <span>
            {localize('com_ui_of')} {totalPages}
          </span>
        </div>

        {/* Prev/Next buttons */}
        <div className="flex gap-1">
          <Button
            size="sm"
            variant="secondary"
            disabled={page <= 1 || isLoading}
            onClick={() => onPageChange(page - 1)}
            className="h-7 w-7 p-0"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={page >= totalPages || isLoading}
            onClick={() => onPageChange(page + 1)}
            className="h-7 w-7 p-0"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
