import { memo, useCallback, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { KnowledgeBase } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

interface RecursiveFilteringProps {
  data: KnowledgeBase;
  onCheck: (id: string | string[], checked: boolean, parentId?: string) => void;
  disabledIds?: string[];
}

const RecursiveFilteringComponent = ({
  data,
  onCheck,
  disabledIds = [],
}: RecursiveFilteringProps) => {
  const { id, name, description: rawDescription, checked, indeterminate = false, filters } = data;
  const localize = useLocalize();
  const description = rawDescription?.startsWith('kb_')
    ? localize(rawDescription as any)
    : rawDescription;
  const [openDropdowns, setOpenDropdowns] = useState<Record<string, boolean>>({});

  const toggleDropdown = useCallback((dropdownId: string) => {
    setOpenDropdowns((prev) => ({ ...prev, [dropdownId]: !prev[dropdownId] }));
  }, []);

  const handleCheck = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      e.stopPropagation();
      const newChecked = e.target.checked;
      onCheck(id, newChecked);
    },
    [id, onCheck],
  );

  const handleChildCheck = useCallback(
    (childId: string | string[], childChecked: boolean) => {
      onCheck(childId, childChecked, id);
    },
    [id, onCheck],
  );

  const isDisabled = new Set(disabledIds).has(id);

  return (
    <li key={id} className="list-none">
      <label className="flex cursor-pointer items-center justify-between rounded-md px-2 py-1.5 transition-colors duration-150 hover:bg-surface-hover">
        <div className="flex flex-grow items-center gap-2.5">
          <input
            type="checkbox"
            checked={checked}
            onChange={handleCheck}
            ref={(input) => {
              if (input) {
                input.indeterminate = indeterminate ?? false;
              }
            }}
            className="size-3.5 flex-shrink-0 cursor-pointer rounded transition duration-150 ease-in-out"
            style={{ accentColor: 'var(--gc-navy)' }}
            disabled={isDisabled}
          />
          <div className="flex flex-col">
            <span className="text-sm font-medium text-text-primary">{name}</span>
            {description && <span className="text-xs text-text-secondary">{description}</span>}
          </div>
        </div>
        {filters &&
          (isDisabled ? (
            <ChevronDown size={16} className="flex-shrink-0 text-text-tertiary" />
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                toggleDropdown(id);
              }}
              className="flex-shrink-0 rounded-md p-1 transition-colors duration-150 hover:bg-surface-hover"
            >
              {openDropdowns[id] ? (
                <ChevronUp size={16} className="text-text-secondary" />
              ) : (
                <ChevronDown size={16} className="text-text-secondary" />
              )}
            </button>
          ))}
      </label>
      {!isDisabled && filters && filters.length > 0 && openDropdowns[id] && (
        <ul className="mt-0.5 space-y-0.5 pl-5">
          {filters.map((filter) => (
            <RecursiveFiltering
              key={filter.id}
              data={filter}
              onCheck={handleChildCheck}
              disabledIds={disabledIds}
            />
          ))}
        </ul>
      )}
    </li>
  );
};

const compareData = (prev: KnowledgeBase, next: KnowledgeBase): boolean => {
  const baseEqual =
    prev.id === next.id &&
    prev.name === next.name &&
    prev.description === next.description &&
    prev.checked === next.checked &&
    prev.indeterminate === next.indeterminate;

  if (!baseEqual) {
    return false;
  }

  if (prev.filters && next.filters) {
    if (prev.filters.length !== next.filters.length) {
      return false;
    }
    return prev.filters.every((prevFilter, index) => compareData(prevFilter, next.filters![index]));
  }

  if (prev.filters || next.filters) {
    return false;
  }

  return true;
};

const RecursiveFiltering = memo(RecursiveFilteringComponent, (prevProps, nextProps) => {
  return (
    compareData(prevProps.data, nextProps.data) &&
    JSON.stringify(prevProps.disabledIds) === JSON.stringify(nextProps.disabledIds)
  );
});

export default RecursiveFiltering;
