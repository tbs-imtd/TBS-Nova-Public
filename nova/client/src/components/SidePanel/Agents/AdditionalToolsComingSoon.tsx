import { Wrench } from 'lucide-react';
import { useLocalize } from '~/hooks';

export default function AdditionalToolsComingSoon({ compact = false }: { compact?: boolean }) {
  const localize = useLocalize();

  return (
    <div
      className="flex items-start gap-3 rounded-xl border border-border-light bg-surface-secondary p-3"
      data-testid="additional-tools-coming-soon"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-tertiary text-text-secondary">
        <Wrench className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium text-text-primary">
            {localize('com_agents_builder_additional_tools_title')}
          </p>
          <span className="rounded-full bg-surface-tertiary px-2 py-0.5 text-xs font-medium text-text-secondary">
            {localize('com_agents_builder_coming_soon')}
          </span>
        </div>
        <p
          className={
            compact ? 'mt-1 text-xs text-text-secondary' : 'mt-1 text-sm text-text-secondary'
          }
        >
          {localize('com_agents_builder_additional_tools_desc')}
        </p>
      </div>
    </div>
  );
}
