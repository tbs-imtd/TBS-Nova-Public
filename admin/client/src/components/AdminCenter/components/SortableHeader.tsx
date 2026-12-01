import { ChevronUp, ChevronDown } from 'lucide-react';
import { cn } from '~/utils';

type SortDirection = 'asc' | 'desc';

type SortableHeaderProps<TSortField extends string = string> = {
  label: string;
  sortKey: TSortField;
  currentSortField: TSortField;
  currentSortDirection: SortDirection;
  onSort: (field: TSortField, direction: SortDirection) => void;
  className?: string;
};

export default function SortableHeader<TSortField extends string = string>({
  label,
  sortKey,
  currentSortField,
  currentSortDirection,
  onSort,
  className,
}: SortableHeaderProps<TSortField>) {
  const isActive = currentSortField === sortKey;

  const handleClick = () => {
    if (isActive) {
      // Toggle direction
      onSort(sortKey, currentSortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      // Default to descending for new sort
      onSort(sortKey, 'desc');
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className={cn(
        'flex items-center gap-1 text-left text-xs uppercase transition hover:text-text-primary',
        isActive ? 'text-text-primary' : 'text-text-secondary',
        className,
      )}
    >
      <span>{label}</span>
      <div className="flex flex-col">
        <ChevronUp
          className={cn(
            '-mb-0.5 h-2.5 w-2.5',
            isActive && currentSortDirection === 'asc' ? 'text-text-primary' : 'text-text-tertiary',
          )}
        />
        <ChevronDown
          className={cn(
            '-mt-0.5 h-2.5 w-2.5',
            isActive && currentSortDirection === 'desc'
              ? 'text-text-primary'
              : 'text-text-tertiary',
          )}
        />
      </div>
    </button>
  );
}
