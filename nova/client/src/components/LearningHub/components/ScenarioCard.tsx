import { useState, useCallback } from 'react';
import { ChevronDown } from 'lucide-react';
import copy from 'copy-to-clipboard';
import { useToastContext } from '@librechat/client';
import type { LearningScenario } from '~/content/learning';
import AudienceBadge from './AudienceBadge';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export default function ScenarioCard({ scenario }: { scenario: LearningScenario }) {
  const [expanded, setExpanded] = useState(false);
  const localize = useLocalize();
  const { showToast } = useToastContext();

  const copySamplePrompt = useCallback(() => {
    const didCopy = copy(scenario.samplePrompt, { format: 'text/plain' });
    showToast({
      message: didCopy ? localize('com_ui_copied_to_clipboard') : localize('com_ui_error'),
      status: didCopy ? 'success' : 'error',
    });
  }, [scenario.samplePrompt, showToast, localize]);

  return (
    <article className="rounded-xl border border-border-light transition-colors hover:border-border-medium">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-start justify-between gap-3 p-4 text-left"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-text-primary">{scenario.title}</h3>
            <AudienceBadge audience={scenario.audience} />
          </div>
          <p className="mt-0.5 text-xs text-text-secondary opacity-60">{scenario.branch}</p>
          <p className="mt-2 text-sm text-text-secondary">{scenario.situation}</p>
        </div>
        <ChevronDown
          className={cn(
            'mt-1 h-4 w-4 shrink-0 text-text-secondary transition-transform duration-200',
            expanded && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <div className="border-t border-border-light px-4 pb-4 pt-3">
          <ul className="space-y-1.5 text-sm text-text-secondary">
            {scenario.approach.map((line) => (
              <li key={line} className="flex items-start gap-2.5">
                <span
                  className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-text-secondary"
                  aria-hidden="true"
                />
                <span>{line}</span>
              </li>
            ))}
          </ul>

          <div className="mt-3 rounded-lg bg-surface-secondary p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-medium text-text-secondary">
                {localize('com_ui_learning_module_templates')}
              </span>
              <button
                type="button"
                onClick={copySamplePrompt}
                className="text-xs font-medium text-text-secondary transition hover:text-text-primary"
              >
                {localize('com_ui_learning_copy_template')}
              </button>
            </div>
            <p className="text-sm text-text-primary">{scenario.samplePrompt}</p>
          </div>

          {scenario.checks.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-text-secondary">
              {scenario.checks.map((check) => (
                <li key={check} className="flex items-start gap-2">
                  <span className="mt-0.5 text-green-600 dark:text-green-400" aria-hidden="true">
                    {'\u2713'}
                  </span>
                  <span>{check}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </article>
  );
}
