import { AlertTriangle, TrendingUp, Users, ChevronRight } from 'lucide-react';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type AlertItem = {
  id: string;
  type: 'over_quota' | 'near_quota' | 'usage_spike';
  label: string;
  count?: number;
  percentage?: number;
  onClick?: () => void;
};

type AttentionPanelProps = {
  overQuotaCount: number;
  nearQuotaCount: number;
  usageChange?: number; // percentage change week-over-week
  warningThreshold: number;
  onOverQuotaClick?: () => void;
  onNearQuotaClick?: () => void;
  isLoading?: boolean;
};

function AlertRow({ item }: { item: AlertItem }) {
  const iconMap = {
    over_quota: AlertTriangle,
    near_quota: Users,
    usage_spike: TrendingUp,
  };

  const colorMap = {
    over_quota: 'text-red-500',
    near_quota: 'text-amber-500',
    usage_spike: 'text-blue-500',
  };

  const bgMap = {
    over_quota: 'bg-red-500/10 hover:bg-red-500/20',
    near_quota: 'bg-amber-500/10 hover:bg-amber-500/20',
    usage_spike: 'bg-blue-500/10 hover:bg-blue-500/20',
  };

  const Icon = iconMap[item.type];

  return (
    <button
      onClick={item.onClick}
      disabled={!item.onClick}
      className={cn(
        'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors',
        item.onClick ? 'cursor-pointer' : 'cursor-default',
        bgMap[item.type],
      )}
    >
      <Icon className={cn('h-4 w-4 flex-shrink-0', colorMap[item.type])} />
      <span className="flex-1 text-sm text-text-primary">{item.label}</span>
      {item.onClick && <ChevronRight className="h-4 w-4 text-text-tertiary" />}
    </button>
  );
}

export default function AttentionPanel({
  overQuotaCount,
  nearQuotaCount,
  usageChange,
  warningThreshold,
  onOverQuotaClick,
  onNearQuotaClick,
  isLoading,
}: AttentionPanelProps) {
  const localize = useLocalize();

  if (isLoading) {
    return (
      <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
        <div className="mb-3 h-5 w-36 animate-pulse rounded bg-surface-tertiary" />
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded-lg bg-surface-tertiary" />
          ))}
        </div>
      </div>
    );
  }

  const alerts: AlertItem[] = [];

  if (overQuotaCount > 0) {
    alerts.push({
      id: 'over_quota',
      type: 'over_quota',
      label: localize('com_ui_admin_attention_over_quota', { count: overQuotaCount }),
      count: overQuotaCount,
      onClick: onOverQuotaClick,
    });
  }

  if (nearQuotaCount > 0) {
    alerts.push({
      id: 'near_quota',
      type: 'near_quota',
      label: localize('com_ui_admin_attention_near_quota', {
        count: nearQuotaCount,
        threshold: warningThreshold,
      }),
      count: nearQuotaCount,
      onClick: onNearQuotaClick,
    });
  }

  if (usageChange !== undefined && usageChange > 20) {
    alerts.push({
      id: 'usage_spike',
      type: 'usage_spike',
      label: localize('com_ui_admin_attention_usage_spike', { percentage: usageChange }),
      percentage: usageChange,
    });
  }

  const hasAlerts = alerts.length > 0;

  return (
    <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
      <h3 className="mb-3 text-sm font-semibold text-text-primary">
        {localize('com_ui_admin_attention_title')}
      </h3>

      {hasAlerts ? (
        <div className="space-y-2">
          {alerts.map((alert) => (
            <AlertRow key={alert.id} item={alert} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-6 text-center">
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/20">
            <svg
              className="h-5 w-5 text-emerald-500"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M5 13l4 4L19 7"
              />
            </svg>
          </div>
          <p className="text-sm font-medium text-text-primary">
            {localize('com_ui_admin_attention_all_clear')}
          </p>
          <p className="text-xs text-text-secondary">
            {localize('com_ui_admin_attention_no_issues')}
          </p>
        </div>
      )}
    </div>
  );
}
