import { Bot } from 'lucide-react';
import type { TAdminTopAgent } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

type TopAgentsListProps = {
  agents: TAdminTopAgent[];
  isLoading?: boolean;
};

function formatTokens(value: number): string {
  if (value >= 1000000) {
    return `${(value / 1000000).toFixed(1)}M`;
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(1)}K`;
  }
  return value.toString();
}

export default function TopAgentsList({ agents, isLoading }: TopAgentsListProps) {
  const localize = useLocalize();

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="h-8 w-8 animate-pulse rounded-lg bg-surface-tertiary" />
            <div className="flex-1">
              <div className="h-4 w-24 animate-pulse rounded bg-surface-tertiary" />
              <div className="mt-1 h-3 w-16 animate-pulse rounded bg-surface-tertiary" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (!agents || agents.length === 0) {
    return (
      <div className="flex h-24 items-center justify-center text-sm text-text-secondary">
        {localize('com_ui_admin_no_agent_usage_data')}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {agents.map((agent, index) => (
        <div
          key={agent.agentId}
          className="flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-surface-hover"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gc-navy/10 text-gc-navy dark:bg-gc-navy-light/20 dark:text-gc-navy-light">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-text-primary">{agent.name}</div>
            <div className="text-xs text-text-secondary">
              {localize('com_ui_admin_agent_usage_summary', {
                calls: agent.usageCount.toLocaleString(),
                tokens: formatTokens(agent.tokenCount),
              })}
            </div>
          </div>
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-surface-tertiary text-xs font-medium text-text-secondary">
            {index + 1}
          </div>
        </div>
      ))}
    </div>
  );
}
