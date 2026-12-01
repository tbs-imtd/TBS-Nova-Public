import type { TAdminUsageTier } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { formatCredits } from '~/utils';
import { cn } from '~/utils';

type TierBreakdownProps = {
  tiers: TAdminUsageTier[];
  warningThreshold: number;
  criticalThreshold: number;
  isLoading?: boolean;
};

function getBarColor(percentage: number, warning: number, critical: number): string {
  if (percentage >= critical) return 'bg-red-500';
  if (percentage >= warning) return 'bg-amber-500';
  return 'bg-emerald-500';
}

function getTextColor(percentage: number, warning: number, critical: number): string {
  if (percentage >= critical) return 'text-red-500';
  if (percentage >= warning) return 'text-amber-500';
  return 'text-emerald-500';
}

function TierRow({
  tier,
  warningThreshold,
  criticalThreshold,
}: {
  tier: TAdminUsageTier;
  warningThreshold: number;
  criticalThreshold: number;
}) {
  const localize = useLocalize();
  const quota = tier.quota ?? 0;
  const usage = tier.usage ?? 0;
  const percentage = quota > 0 ? Math.round((usage / quota) * 100) : 0;
  const barWidth = Math.min(100, percentage);

  return (
    <div className="hover:bg-surface-secondary/50 group rounded-lg px-3 py-2.5 transition-colors">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-text-primary">
            {tier.accountType || localize('com_ui_unknown')}
          </span>
          <span className="rounded-full bg-surface-tertiary px-2 py-0.5 text-xs text-text-secondary">
            {localize('com_ui_admin_user_count_short', {
              count: tier.users,
            })}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm tabular-nums text-text-secondary">
            {formatCredits(usage)} / {formatCredits(quota)}
          </span>
          <span
            className={cn(
              'w-12 text-right text-sm font-semibold tabular-nums',
              getTextColor(percentage, warningThreshold, criticalThreshold),
            )}
          >
            {percentage}%
          </span>
        </div>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-surface-tertiary">
        <div
          className={cn(
            'h-full transition-all duration-500',
            getBarColor(percentage, warningThreshold, criticalThreshold),
          )}
          style={{ width: `${barWidth}%` }}
        />
      </div>
    </div>
  );
}

export default function TierBreakdown({
  tiers,
  warningThreshold,
  criticalThreshold,
  isLoading,
}: TierBreakdownProps) {
  const localize = useLocalize();

  if (isLoading) {
    return (
      <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
        <div className="mb-3 h-5 w-28 animate-pulse rounded bg-surface-tertiary" />
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="space-y-2 px-3 py-2.5">
              <div className="flex justify-between">
                <div className="h-4 w-24 animate-pulse rounded bg-surface-tertiary" />
                <div className="h-4 w-32 animate-pulse rounded bg-surface-tertiary" />
              </div>
              <div className="h-2.5 animate-pulse rounded-full bg-surface-tertiary" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!tiers || tiers.length === 0) {
    return (
      <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
        <h3 className="mb-3 text-sm font-semibold text-text-primary">
          {localize('com_ui_admin_usage_by_tier')}
        </h3>
        <div className="py-6 text-center text-sm text-text-secondary">
          {localize('com_ui_admin_no_tier_data')}
        </div>
      </div>
    );
  }

  // Sort tiers by usage percentage descending
  const sortedTiers = [...tiers].sort((a, b) => {
    const percentA = a.quota > 0 ? a.usage / a.quota : 0;
    const percentB = b.quota > 0 ? b.usage / b.quota : 0;
    return percentB - percentA;
  });

  return (
    <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
      <h3 className="mb-3 text-sm font-semibold text-text-primary">
        {localize('com_ui_admin_usage_by_tier')}
      </h3>
      <div className="-mx-1 space-y-1">
        {sortedTiers.map((tier) => (
          <TierRow
            key={tier.accountType}
            tier={tier}
            warningThreshold={warningThreshold}
            criticalThreshold={criticalThreshold}
          />
        ))}
      </div>
    </div>
  );
}
