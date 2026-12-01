import MetricCard from '~/components/AdminCenter/components/MetricCard';
import { cn } from '~/utils';
import { useLocalize } from '~/hooks';

type StatusCounts = {
  total: number;
  published: number;
  in_review: number;
  disabled: number;
  archived: number;
  draft: number;
  deleted: number;
};

type AgentStatusSummaryProps = {
  counts: StatusCounts;
  activeStatus: string;
  onStatusClick: (status: string) => void;
  isLoading?: boolean;
};

const CARDS: Array<{ key: string; statusFilter: string; labelKey: string }> = [
  { key: 'total', statusFilter: '', labelKey: 'com_ui_admin_agents_status_total' },
  { key: 'published', statusFilter: 'published', labelKey: 'com_ui_admin_agents_status_published' },
  { key: 'in_review', statusFilter: 'in_review', labelKey: 'com_ui_admin_agents_status_in_review' },
  { key: 'disabled', statusFilter: 'disabled', labelKey: 'com_ui_admin_agents_status_disabled' },
  { key: 'archived', statusFilter: 'archived', labelKey: 'com_ui_admin_agents_status_archived' },
  { key: 'deleted', statusFilter: 'deleted', labelKey: 'com_ui_admin_agents_status_deleted' },
];

export default function AgentStatusSummary({
  counts,
  activeStatus,
  onStatusClick,
  isLoading,
}: AgentStatusSummaryProps) {
  const localize = useLocalize();

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {CARDS.map((card) => {
        const isActive = activeStatus === card.statusFilter;
        const value = counts[card.key as keyof StatusCounts] ?? 0;

        return (
          <button
            key={card.key}
            type="button"
            onClick={() => onStatusClick(isActive ? '' : card.statusFilter)}
            className={cn(
              'rounded-xl transition-all',
              isActive && 'ring-2 ring-gc-navy ring-offset-1',
            )}
          >
            <MetricCard
              label={localize(card.labelKey as Parameters<typeof localize>[0])}
              value={value}
              isLoading={isLoading}
            />
          </button>
        );
      })}
    </div>
  );
}
