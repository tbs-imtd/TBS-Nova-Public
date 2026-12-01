import { useState } from 'react';
import { cn } from '~/utils';
import { useLocalize } from '~/hooks';
import { GOVERNANCE_EVENT_LABEL_KEYS } from './constants';
import { formatDate } from './utils';

type GovernanceEvent = {
  type: string;
  actor?: string;
  occurredAt: string | Date;
  metadata?: Record<string, unknown>;
};

type AgentGovernanceTimelineProps = {
  events: GovernanceEvent[];
};

const INITIAL_DISPLAY_COUNT = 5;

const EVENT_COLORS: Record<string, string> = {
  published: 'bg-emerald-500',
  submitted_for_review: 'bg-amber-500',
  archived: 'bg-surface-tertiary',
  disabled: 'bg-red-500',
  soft_deleted: 'bg-red-600',
  re_enabled: 'bg-emerald-500',
  official_added: 'bg-gc-navy',
  official_removed: 'bg-surface-tertiary',
  ownership_transferred: 'bg-blue-500',
  visibility_changed: 'bg-violet-500',
  public_share_requested: 'bg-amber-500',
  public_share_request_cleared: 'bg-surface-tertiary',
};

export default function AgentGovernanceTimeline({ events }: AgentGovernanceTimelineProps) {
  const localize = useLocalize();
  const [showAll, setShowAll] = useState(false);

  const sortedEvents = [...events].sort((a, b) => {
    const left = new Date(a.occurredAt).getTime();
    const right = new Date(b.occurredAt).getTime();
    return right - left;
  });

  const displayedEvents = showAll ? sortedEvents : sortedEvents.slice(0, INITIAL_DISPLAY_COUNT);

  if (events.length === 0) {
    return (
      <div className="bg-surface-secondary/30 rounded-xl border border-border-light p-4">
        <h4 className="text-xs font-medium uppercase tracking-wide text-text-tertiary">
          {localize('com_ui_admin_agents_history')}
        </h4>
        <p className="mt-2 text-sm text-text-secondary">
          {localize('com_ui_admin_agents_history_empty')}
        </p>
      </div>
    );
  }

  return (
    <div className="bg-surface-secondary/30 rounded-xl border border-border-light p-4">
      <h4 className="text-xs font-medium uppercase tracking-wide text-text-tertiary">
        {localize('com_ui_admin_agents_history')}
      </h4>
      <div className="relative ml-3 mt-3">
        <div className="absolute bottom-1 left-0 top-1 w-px bg-border-light" />
        <div className="space-y-3">
          {displayedEvents.map((event, index) => {
            const dotColor = EVENT_COLORS[event.type] ?? 'bg-surface-tertiary';
            return (
              <div key={`${event.type}-${index}`} className="relative pl-5">
                <div
                  className={cn(
                    'absolute left-[-3px] top-1.5 h-[7px] w-[7px] rounded-full',
                    dotColor,
                  )}
                />
                <p className="text-sm font-medium text-text-primary">
                  {localize(
                    (GOVERNANCE_EVENT_LABEL_KEYS[event.type] ??
                      'com_ui_admin_agents_event_unknown') as Parameters<typeof localize>[0],
                  )}
                </p>
                <p className="text-xs text-text-tertiary">{formatDate(event.occurredAt)}</p>
              </div>
            );
          })}
        </div>
      </div>
      {sortedEvents.length > INITIAL_DISPLAY_COUNT && (
        <button
          type="button"
          onClick={() => setShowAll(!showAll)}
          className="mt-3 text-xs font-medium text-gc-navy hover:underline"
        >
          {showAll
            ? localize('com_ui_admin_agents_show_less')
            : localize('com_ui_admin_agents_show_all_events', {
                count: sortedEvents.length,
              })}
        </button>
      )}
    </div>
  );
}
