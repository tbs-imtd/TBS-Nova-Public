import { GitBranch, Sparkles, Users } from 'lucide-react';
import { useLocalize } from '~/hooks';

/**
 * Shown when the agent being edited has nothing attached and nothing connected,
 * so the canvas is a single node on an empty grid with no hint of what to do.
 * Non-interactive: it must not swallow clicks meant for the canvas.
 */
export default function CanvasEmptyState({
  showSubagents,
  showSkills,
  compact,
}: {
  showSubagents: boolean;
  showSkills: boolean;
  compact: boolean;
}) {
  const localize = useLocalize();

  const summary = (
    <div className={compact ? 'min-w-0 text-left' : 'text-center'}>
      <p className="text-sm font-medium text-text-primary">
        {localize('com_agents_visual_empty_title')}
      </p>
      <p className="mt-1 text-xs text-text-secondary">{localize('com_agents_visual_empty_desc')}</p>
    </div>
  );

  if (compact) {
    return (
      <div
        className="pointer-events-none z-10 shrink-0 border-t border-border-light bg-surface-primary px-4 py-3"
        data-testid="visual-empty-state"
        data-layout="docked"
      >
        <div className="mx-auto max-w-3xl">{summary}</div>
      </div>
    );
  }

  return (
    <div
      className="pointer-events-none absolute inset-x-0 bottom-40 z-10 flex justify-center px-4"
      data-testid="visual-empty-state"
      data-layout="overlay"
    >
      <div className="bg-surface-primary/90 max-w-md rounded-xl border border-dashed border-border-medium p-4 text-center shadow-sm backdrop-blur">
        {summary}
        <ul className="mt-3 space-y-1.5 text-left text-xs text-text-secondary">
          <li className="flex items-start gap-2">
            <GitBranch className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {localize('com_agents_visual_empty_hint_connect')}
          </li>
          {showSubagents && (
            <li className="flex items-start gap-2">
              <Users className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {localize('com_agents_visual_empty_hint_subagents')}
            </li>
          )}
          {showSkills && (
            <li className="flex items-start gap-2">
              <Sparkles className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {localize('com_agents_visual_empty_hint_skills')}
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
