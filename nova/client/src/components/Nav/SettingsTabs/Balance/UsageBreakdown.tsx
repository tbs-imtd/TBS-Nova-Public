import React from 'react';
import { Info } from 'lucide-react';
import { Spinner, TooltipAnchor } from '@librechat/client';
import type t from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

interface UsageBreakdownProps {
  stats?: t.TUserStatsResponse;
  isLoading?: boolean;
}

const formatCount = (value: number) => new Intl.NumberFormat().format(value);

function UsageInfo({ label, description }: { label: string; description: string }) {
  return (
    <TooltipAnchor
      description={description}
      side="top"
      render={
        <button
          type="button"
          className="rounded-full text-text-tertiary transition-colors hover:text-text-primary focus:outline-none focus:ring-2 focus:ring-ring-primary"
          aria-label={`${label}: ${description}`}
        >
          <Info className="size-3.5" aria-hidden="true" />
        </button>
      }
    />
  );
}

function UsageBreakdown({ stats, isLoading }: UsageBreakdownProps) {
  const localize = useLocalize();
  const activity = stats?.activity;
  const daily = activity?.daily ?? [];
  const topModels = activity?.byModel.slice(0, 5) ?? [];
  const topAgents = activity?.byAgent.slice(0, 5) ?? [];
  const maxDailyMessages = daily.reduce((max, day) => Math.max(max, day.messages), 0);
  const totalModelConversations = (activity?.byModel ?? []).reduce(
    (total, model) => total + model.conversations,
    0,
  );
  const totalAgentConversations = (activity?.byAgent ?? []).reduce(
    (total, agent) => total + agent.conversations,
    0,
  );

  if (isLoading) {
    return (
      <div className="bg-surface-secondary/40 flex min-h-40 items-center justify-center rounded-xl border border-border-light text-sm">
        <div className="flex items-center gap-2 text-text-secondary" role="status">
          <Spinner className="h-4 w-4" />
          {localize('com_ui_usage_loading')}
        </div>
      </div>
    );
  }

  if (!activity) {
    return (
      <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4 text-sm text-text-secondary">
        {localize('com_ui_usage_empty')}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 text-text-primary">
      <p className="text-sm leading-5 text-text-secondary">
        {localize('com_ui_usage_activity_description')}
      </p>

      <dl className="grid gap-3 sm:grid-cols-3" aria-label={localize('com_ui_usage_summary')}>
        <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4 transition-all duration-200 focus-within:border-border-medium focus-within:bg-surface-hover focus-within:shadow-sm hover:-translate-y-0.5 hover:border-border-medium hover:bg-surface-hover hover:shadow-sm motion-reduce:transform-none">
          <dt className="flex items-center gap-1.5 text-xs text-text-secondary">
            {localize('com_ui_usage_this_month')}
            <UsageInfo
              label={localize('com_ui_usage_this_month')}
              description={localize('com_ui_usage_this_month_info')}
            />
          </dt>
          <dd className="mt-2 text-xl font-semibold">
            {formatCount(activity.monthlyConversations)}{' '}
            <span className="text-sm font-normal text-text-secondary">
              {localize('com_ui_usage_conversations')}
            </span>
          </dd>
        </div>
        <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4 transition-all duration-200 focus-within:border-border-medium focus-within:bg-surface-hover focus-within:shadow-sm hover:-translate-y-0.5 hover:border-border-medium hover:bg-surface-hover hover:shadow-sm motion-reduce:transform-none">
          <dt className="flex items-center gap-1.5 text-xs text-text-secondary">
            {localize('com_ui_usage_last_30_days')}
            <UsageInfo
              label={localize('com_ui_usage_last_30_days')}
              description={localize('com_ui_usage_last_30_days_info')}
            />
          </dt>
          <dd className="mt-2 text-xl font-semibold">
            {formatCount(activity.last30DaysMessages)}{' '}
            <span className="text-sm font-normal text-text-secondary">
              {localize('com_ui_usage_messages')}
            </span>
          </dd>
        </div>
        <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4 transition-all duration-200 focus-within:border-border-medium focus-within:bg-surface-hover focus-within:shadow-sm hover:-translate-y-0.5 hover:border-border-medium hover:bg-surface-hover hover:shadow-sm motion-reduce:transform-none">
          <dt className="flex items-center gap-1.5 text-xs text-text-secondary">
            {localize('com_ui_usage_active_days')}
            <UsageInfo
              label={localize('com_ui_usage_active_days')}
              description={localize('com_ui_usage_active_days_info')}
            />
          </dt>
          <dd className="mt-2 text-xl font-semibold">
            {localize('com_ui_usage_active_days_value', { 0: activity.activeDays, 1: 30 })}
          </dd>
        </div>
      </dl>

      <figure className="rounded-xl border border-border-light bg-surface-primary p-4 transition-colors hover:border-border-medium">
        <figcaption className="flex items-center gap-1.5 text-sm font-medium">
          {localize('com_ui_usage_daily_messages')}
          <UsageInfo
            label={localize('com_ui_usage_daily_messages')}
            description={localize('com_ui_usage_daily_messages_info')}
          />
        </figcaption>
        <p className="sr-only">
          {localize('com_ui_usage_daily_messages_aria', {
            0: activity.last30DaysMessages,
            1: activity.activeDays,
          })}
        </p>
        <div className="mt-4 flex h-36 items-end gap-1 border-b border-border-medium">
          {daily.map((day) => {
            const height = maxDailyMessages > 0 ? (day.messages / maxDailyMessages) * 100 : 0;
            const description = localize(
              day.messages === 1
                ? 'com_ui_usage_daily_messages_day_singular'
                : 'com_ui_usage_daily_messages_day',
              {
                0: day.date,
                1: day.messages,
              },
            );
            return (
              <TooltipAnchor
                key={day.date}
                description={description}
                side="top"
                className="flex h-full min-w-0 flex-1 items-end"
                render={
                  <button
                    type="button"
                    tabIndex={day.messages > 0 ? 0 : -1}
                    aria-label={description}
                    className="group flex h-full min-w-0 flex-1 items-end rounded-sm focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring-primary"
                  >
                    <span
                      className="w-full min-w-1 origin-bottom rounded-t-sm bg-primary transition-all duration-150 hover:scale-x-125 hover:bg-primary/80 group-focus-visible:scale-x-125 motion-reduce:transform-none"
                      style={{ height: `${Math.max(height, day.messages > 0 ? 4 : 0)}%` }}
                      aria-hidden="true"
                    />
                  </button>
                }
              />
            );
          })}
        </div>
        {daily.length > 0 && (
          <div className="mt-2 flex justify-between text-xs text-text-tertiary" aria-hidden="true">
            <span>{daily[0].date}</span>
            <span>{daily[daily.length - 1].date}</span>
          </div>
        )}
      </figure>

      <div className="grid gap-4 md:grid-cols-2">
        <ActivityRanking
          title={localize('com_ui_usage_by_agent')}
          emptyLabel={localize('com_ui_usage_empty')}
          items={topAgents.map((agent) => ({
            id: agent.agent_id,
            label: agent.name,
            conversations: agent.conversations,
          }))}
          total={totalAgentConversations}
        />
        <ActivityRanking
          title={localize('com_ui_usage_by_model')}
          emptyLabel={localize('com_ui_usage_empty')}
          items={topModels.map((model) => ({
            id: model.model,
            label: model.model,
            conversations: model.conversations,
          }))}
          total={totalModelConversations}
        />
      </div>
    </div>
  );
}

interface ActivityRankingProps {
  title: string;
  emptyLabel: string;
  items: { id: string; label: string; conversations: number }[];
  total: number;
}

function ActivityRanking({ title, emptyLabel, items, total }: ActivityRankingProps) {
  const localize = useLocalize();

  return (
    <section className="rounded-xl border border-border-light bg-surface-primary p-4 transition-colors hover:border-border-medium">
      <h4 className="flex items-center gap-1.5 text-sm font-medium">
        {title}
        <UsageInfo label={title} description={localize('com_ui_usage_ranking_info')} />
      </h4>
      {items.length === 0 ? (
        <p className="mt-3 text-xs text-text-secondary">{emptyLabel}</p>
      ) : (
        <ol className="mt-3 space-y-3">
          {items.map((item) => {
            const percent = total > 0 ? Math.round((item.conversations / total) * 100) : 0;
            const description = localize('com_ui_usage_ranking_item_info', {
              0: item.conversations,
              1: percent,
            });
            return (
              <TooltipAnchor
                key={item.id}
                description={description}
                side="top"
                className="block"
                render={
                  <li
                    tabIndex={0}
                    aria-label={`${item.label}: ${description}`}
                    className="group -mx-2 rounded-lg px-2 py-1 transition-colors hover:bg-surface-hover focus:outline-none focus:ring-2 focus:ring-ring-primary"
                  >
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="truncate text-text-primary">{item.label}</span>
                      <span className="whitespace-nowrap text-text-secondary">{percent}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-secondary">
                      <div
                        className="h-full rounded-full bg-primary transition-opacity group-hover:opacity-80"
                        style={{ width: `${percent}%` }}
                        aria-hidden="true"
                      />
                    </div>
                  </li>
                }
              />
            );
          })}
        </ol>
      )}
    </section>
  );
}

export default React.memo(UsageBreakdown);
