import { X } from 'lucide-react';
import { Button } from '@librechat/client';
import type { Agent } from 'librechat-data-provider';
import { cn, renderAgentAvatar } from '~/utils';
import { useLocalize } from '~/hooks';

interface NodePropertiesPanelProps {
  agent: Agent | undefined;
  isCurrent: boolean;
  onClose: () => void;
  onGoToConfigure: () => void;
}

export default function NodePropertiesPanel({
  agent,
  isCurrent,
  onClose,
  onGoToConfigure,
}: NodePropertiesPanelProps) {
  const localize = useLocalize();

  if (!agent) {
    return null;
  }

  const providerLabel =
    typeof agent.provider === 'string'
      ? agent.provider
      : ((agent.provider as { label?: string })?.label ?? '');
  const modelLabel = [providerLabel, agent.model].filter(Boolean).join(' / ');

  return (
    <div className="absolute right-0 top-0 z-10 flex h-full w-72 flex-col border-l border-border-light bg-surface-primary shadow-lg">
      <div className="flex items-center justify-between border-b border-border-light px-4 py-3">
        <h3 className="text-sm font-semibold text-text-primary">
          {localize('com_agents_visual_node_properties')}
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full p-1 text-text-secondary transition-colors hover:bg-surface-hover"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mb-4 flex flex-col items-center">
          {renderAgentAvatar(agent, { size: 'lg' })}
          <p className="mt-2 text-center text-base font-semibold text-text-primary">
            {agent.name ?? agent.name_en ?? ''}
          </p>
          {isCurrent && (
            <span className="bg-surface-submit/10 mt-1 rounded-full px-2.5 py-0.5 text-xs font-medium text-surface-submit">
              {localize('com_agents_visual_current_agent')}
            </span>
          )}
        </div>

        <div className="space-y-3">
          {modelLabel && (
            <InfoField label={localize('com_agents_builder_preview_model')} value={modelLabel} />
          )}
          {agent.category && (
            <InfoField
              label={localize('com_agents_builder_preview_category')}
              value={agent.category}
            />
          )}
          {(agent.description ?? agent.description_en) && (
            <InfoField
              label={localize('com_agents_builder_identity_description_en')}
              value={agent.description ?? agent.description_en ?? ''}
            />
          )}
        </div>

        {isCurrent && (
          <Button
            variant="submit"
            className={cn('mt-6 w-full rounded-xl')}
            onClick={onGoToConfigure}
          >
            {localize('com_agents_visual_go_to_configure')}
          </Button>
        )}
      </div>
    </div>
  );
}

function InfoField({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-b border-border-light pb-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-text-tertiary">
        {label}
      </p>
      <p className="mt-0.5 text-sm text-text-primary">{value}</p>
    </div>
  );
}
