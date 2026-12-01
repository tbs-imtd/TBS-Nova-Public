import { useState } from 'react';
import { ChevronDown, ClipboardCheck, Play } from 'lucide-react';
import type { LearningPromptTemplate } from '~/content/learning';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export default function TemplateCard({
  template,
  onCopy,
  onTryIt,
}: {
  template: LearningPromptTemplate;
  onCopy: () => void;
  onTryIt: () => void;
}) {
  const localize = useLocalize();
  const [expanded, setExpanded] = useState(false);

  const lines = template.template.split('\n');
  const previewLines = lines.slice(0, 3).join('\n');
  const hasMore = lines.length > 3;

  return (
    <article className="flex flex-col rounded-xl border border-border-light bg-surface-secondary transition-colors hover:border-border-medium">
      <div className="flex-1 p-4">
        <h3 className="text-sm font-semibold text-text-primary">{template.title}</h3>
        <p className="mt-1 text-xs text-text-secondary">{template.description}</p>
        <p className="mt-1 text-xs text-text-secondary opacity-60">{template.branch}</p>

        <div className="relative mt-3">
          <pre
            className={cn(
              'overflow-hidden whitespace-pre-wrap rounded-lg bg-surface-primary p-3 text-xs text-text-secondary transition-all duration-200',
              expanded ? 'max-h-[600px]' : 'max-h-[4.5rem]',
            )}
          >
            {expanded ? template.template : previewLines}
          </pre>
          {hasMore && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="mt-1 flex items-center gap-1 text-xs font-medium text-text-secondary transition hover:text-text-primary"
            >
              <ChevronDown
                className={cn(
                  'h-3 w-3 transition-transform duration-200',
                  expanded && 'rotate-180',
                )}
                aria-hidden="true"
              />
              {expanded
                ? localize('com_ui_learning_show_less')
                : localize('com_ui_learning_show_more')}
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 border-t border-border-light px-4 py-3">
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-light bg-surface-primary px-3 py-1.5 text-xs font-medium text-text-secondary transition hover:bg-surface-hover hover:text-text-primary"
        >
          <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
          {localize('com_ui_learning_copy_template')}
        </button>
        <button
          type="button"
          onClick={onTryIt}
          aria-label={`${localize('com_ui_learning_try_template')} (${localize('com_ui_learning_opens_new_tab')})`}
          className="inline-flex items-center gap-1.5 rounded-lg bg-surface-tertiary px-3 py-1.5 text-xs font-medium text-text-primary transition hover:bg-surface-hover"
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          {localize('com_ui_learning_try_template')}
        </button>
      </div>
    </article>
  );
}
