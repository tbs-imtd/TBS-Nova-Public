import { ChevronDown, ChevronRight, Star } from 'lucide-react';
import type { TAdminAgentListItem } from 'librechat-data-provider';
import { cn } from '~/utils';
import { useLocalize } from '~/hooks';
import { STATUS_CONFIG, VISIBILITY_CONFIG } from './constants';
import { formatShortDate, getAgentTitle } from './utils';

import type { AgentGovernanceStatus, AgentVisibility } from 'librechat-data-provider';

type AgentTableRowProps = {
  agent: TAdminAgentListItem;
  isSelected: boolean;
  isExpanded: boolean;
  onSelect: () => void;
  onExpand: () => void;
};

export default function AgentTableRow({
  agent,
  isSelected,
  isExpanded,
  onSelect,
  onExpand,
}: AgentTableRowProps) {
  const localize = useLocalize();
  const status = (agent.governance?.status ?? 'draft') as AgentGovernanceStatus;
  const visibility = (agent.visibility ?? 'private') as AgentVisibility;
  const statusCfg = STATUS_CONFIG[status];
  const visibilityCfg = VISIBILITY_CONFIG[visibility];
  const isOfficial = agent.governance?.isOfficial === true;
  const needsReview =
    status === 'in_review' || Boolean(agent.governance?.pendingPublicShareRequest);
  const ownerName = agent.owner?.name || agent.owner?.email || localize('com_ui_unknown');
  const modelLabel =
    agent.provider && agent.model
      ? `${agent.provider}/${agent.model}`
      : (agent.model ?? agent.provider ?? '—');

  return (
    <div
      className={cn(
        'grid grid-cols-[40px_minmax(0,2fr)_minmax(0,1.2fr)_120px_120px_minmax(0,1fr)_100px_40px] items-center gap-2 border-b border-border-light px-3 py-2.5 transition-colors',
        isExpanded ? 'bg-surface-hover' : 'hover:bg-surface-hover',
      )}
    >
      <div className="flex items-center justify-center">
        <input
          type="checkbox"
          checked={isSelected}
          onChange={(e) => {
            e.stopPropagation();
            onSelect();
          }}
          className="h-4 w-4 rounded border-border-medium accent-gc-navy"
          aria-label={localize('com_ui_select_agent_name', { 0: getAgentTitle(agent) })}
        />
      </div>

      <button
        type="button"
        onClick={onExpand}
        className="flex min-w-0 items-center gap-2 text-left"
      >
        <span className="truncate text-sm font-medium text-text-primary">
          {getAgentTitle(agent)}
        </span>
        {isOfficial && <Star className="h-3.5 w-3.5 flex-shrink-0 fill-gc-navy text-gc-navy" />}
      </button>

      <span className="truncate text-xs text-text-secondary" title={modelLabel}>
        {modelLabel}
      </span>

      <div>
        <span
          className={cn(
            'inline-flex rounded-full px-2 py-0.5 text-xs font-medium',
            needsReview ? 'bg-amber-500/15' : statusCfg.bg,
            needsReview ? 'text-amber-700 dark:text-amber-400' : statusCfg.text,
          )}
        >
          {needsReview
            ? localize('com_ui_admin_agents_needs_review')
            : localize(statusCfg.labelKey as Parameters<typeof localize>[0])}
        </span>
      </div>

      <div>
        <span
          className={cn(
            'inline-flex rounded-full px-2 py-0.5 text-xs font-medium',
            visibilityCfg.bg,
            visibilityCfg.text,
          )}
        >
          {localize(visibilityCfg.labelKey as Parameters<typeof localize>[0])}
        </span>
      </div>

      <span className="truncate text-sm text-text-secondary">{ownerName}</span>

      <span className="text-xs text-text-tertiary">{formatShortDate(agent.updatedAt)}</span>

      <button
        type="button"
        onClick={onExpand}
        className="flex items-center justify-center rounded-md p-1 text-text-secondary transition hover:bg-surface-tertiary hover:text-text-primary"
        aria-label={
          isExpanded
            ? localize('com_ui_admin_agents_collapse')
            : localize('com_ui_admin_agents_expand')
        }
      >
        {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
      </button>
    </div>
  );
}
