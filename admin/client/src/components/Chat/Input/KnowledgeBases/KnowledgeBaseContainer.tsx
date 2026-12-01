import { BookOpen } from 'lucide-react';
import type { KnowledgeBase } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import RemoveFile from '../Files/RemoveFile';

export default function KnowledgeBaseContainer({
  knowledgeBase,
  onDelete,
  buttonClassName,
  containerClassName,
}: {
  knowledgeBase: KnowledgeBase;
  onDelete?: () => void;
  buttonClassName?: string;
  containerClassName?: string;
}) {
  const localize = useLocalize();

  return (
    <div
      className={cn('group relative inline-block text-sm text-text-primary', containerClassName)}
    >
      <button
        type="button"
        aria-label={knowledgeBase.name}
        className={cn(
          'relative overflow-hidden rounded-2xl border border-border-light bg-surface-hover-alt',
          buttonClassName,
        )}
      >
        <div className="w-56 p-1.5">
          <div className="flex flex-row items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-600/10 text-cyan-700 dark:text-cyan-300">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="overflow-hidden">
              <div className="flex items-center gap-2">
                <div className="truncate font-medium" title={knowledgeBase.name}>
                  {knowledgeBase.name}
                </div>
                {knowledgeBase.dataClassification === 'protected_b' ? (
                  <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                    {localize('com_ui_classification_protected_b')}
                  </span>
                ) : null}
              </div>
              {knowledgeBase.description && (
                <div className="truncate text-text-secondary" title={knowledgeBase.description}>
                  {knowledgeBase.description}
                </div>
              )}
            </div>
          </div>
        </div>
      </button>
      {onDelete && <RemoveFile onRemove={onDelete} />}
    </div>
  );
}
