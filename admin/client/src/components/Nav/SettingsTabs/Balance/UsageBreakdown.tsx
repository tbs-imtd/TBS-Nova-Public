import React, { useMemo } from 'react';
import { Spinner } from '@librechat/client';
import type t from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { CREDITS_PER_CAD, formatCredits } from '~/utils';

const formatTokens = (value: number) => new Intl.NumberFormat().format(Math.round(value));

interface UsageBreakdownProps {
  stats?: t.TUserStatsResponse;
  isLoading?: boolean;
}

function UsageBreakdown({ stats, isLoading }: UsageBreakdownProps) {
  const localize = useLocalize();

  const usage = stats?.usage;
  const totalTokens = usage?.tokens ?? 0;
  const totalCost = Number(usage?.cost ?? 0);
  const totalCredits = totalCost * CREDITS_PER_CAD;
  const daily = usage?.daily ?? [];
  const topModels = usage?.byModel?.slice(0, 5) ?? [];
  const topAgents = usage?.byAgent?.slice(0, 5) ?? [];
  const creditsLabel = localize('com_ui_usage_credits');

  const maxModelTokens = useMemo(
    () => topModels.reduce((max, item) => Math.max(max, item.tokens), 0),
    [topModels],
  );
  const maxAgentTokens = useMemo(
    () => topAgents.reduce((max, item) => Math.max(max, item.tokens), 0),
    [topAgents],
  );

  if (isLoading) {
    return (
      <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4 text-sm">
        <div className="flex items-center gap-2 text-text-secondary">
          <Spinner className="h-4 w-4" />
          {localize('com_ui_usage_loading')}
        </div>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4 text-sm text-text-secondary">
        {localize('com_ui_usage_empty')}
      </div>
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
        <p className="text-xs uppercase tracking-wide text-text-secondary">
          {localize('com_ui_usage_last_30_days')}
        </p>
        <div className="mt-3 flex flex-wrap items-baseline gap-2">
          <span className="text-2xl font-semibold text-text-primary">
            {formatCredits(totalCredits)} {creditsLabel}
          </span>
          <span className="text-sm text-text-secondary">
            {formatTokens(totalTokens)} {localize('com_ui_usage_tokens')}
          </span>
        </div>
      </div>

      <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
        <p className="text-xs uppercase tracking-wide text-text-secondary">
          {localize('com_ui_usage_daily')}
        </p>
        <div className="mt-3 max-h-44 space-y-2 overflow-y-auto pr-1 text-xs text-text-secondary">
          {daily.map((day) => (
            <div key={day.date} className="flex items-center justify-between gap-3">
              <span className="whitespace-nowrap">{day.date}</span>
              <span className="text-text-primary">
                {formatCredits(Number(day.cost) * CREDITS_PER_CAD)}
              </span>
              <span className="whitespace-nowrap">{formatTokens(day.tokens)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
        <p className="text-xs uppercase tracking-wide text-text-secondary">
          {localize('com_ui_usage_by_model')}
        </p>
        <div className="mt-3 space-y-3 text-xs text-text-secondary">
          {topModels.length === 0 && <div>{localize('com_ui_usage_empty')}</div>}
          {topModels.map((model) => {
            const percent =
              maxModelTokens > 0 ? Math.round((model.tokens / maxModelTokens) * 100) : 0;
            return (
              <div key={model.model}>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-text-primary">{model.model}</span>
                  <span className="whitespace-nowrap">
                    {formatCredits(Number(model.cost) * CREDITS_PER_CAD)}
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary">
                  <div className="h-full bg-primary" style={{ width: `${percent}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
        <p className="text-xs uppercase tracking-wide text-text-secondary">
          {localize('com_ui_usage_by_agent')}
        </p>
        <div className="mt-3 space-y-3 text-xs text-text-secondary">
          {topAgents.length === 0 && <div>{localize('com_ui_usage_empty')}</div>}
          {topAgents.map((agent) => {
            const percent =
              maxAgentTokens > 0 ? Math.round((agent.tokens / maxAgentTokens) * 100) : 0;
            return (
              <div key={agent.agent_id}>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-text-primary">{agent.name}</span>
                  <span className="whitespace-nowrap">
                    {formatCredits(Number(agent.cost) * CREDITS_PER_CAD)}
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary">
                  <div className="h-full bg-primary" style={{ width: `${percent}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default React.memo(UsageBreakdown);
