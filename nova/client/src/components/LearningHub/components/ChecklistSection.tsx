import { ClipboardCheck } from 'lucide-react';
import {
  getLegacyChecklistItemProgressKey,
  hasCompletedLearningItem,
} from '../useLearningProgress';
import { useLocalize } from '~/hooks';

export default function ChecklistSection({
  checklist,
  itemIds,
  completedItems = [],
  onToggle,
}: {
  checklist: string[];
  itemIds: string[];
  completedItems?: string[];
  onToggle?: (item: string, legacyItems: string[]) => void;
}) {
  const localize = useLocalize();

  if (checklist.length === 0) {
    return null;
  }

  return (
    <section className="rounded-xl border border-border-light bg-surface-secondary p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-text-primary">
        <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
        {localize('com_ui_learning_module_checklist')}
      </div>
      <ul className="space-y-2 text-sm text-text-secondary">
        {checklist.map((item, index) => {
          const progressKey = itemIds[index];
          const legacyItems = [getLegacyChecklistItemProgressKey(index), item];
          return (
            <li key={progressKey}>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 transition hover:bg-surface-hover">
                <input
                  type="checkbox"
                  checked={hasCompletedLearningItem(completedItems, progressKey, legacyItems)}
                  disabled={!onToggle}
                  onChange={() => onToggle?.(progressKey, legacyItems)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-current focus-visible:ring-2 focus-visible:ring-gc-navy focus-visible:ring-offset-2 dark:focus-visible:ring-gc-navy-light"
                />
                <span>{item}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
