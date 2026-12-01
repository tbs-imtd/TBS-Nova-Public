import React, { useMemo } from 'react';
import { Progress, Spinner } from '@librechat/client';
import { useLocalize } from '~/hooks';
import { formatCredits } from '~/utils';

interface UsageSummaryProps {
  usage: number;
  quota: number;
  remaining: number;
  usagePercentage: number;
  isUnlimited?: boolean;
  accountType?: string;
  isLoading?: boolean;
}

function UsageSummary({
  usage,
  quota,
  remaining,
  usagePercentage,
  isUnlimited = false,
  accountType,
  isLoading,
}: UsageSummaryProps) {
  const localize = useLocalize();
  const usageCredits = useMemo(() => formatCredits(usage), [usage]);
  const quotaCredits = useMemo(() => formatCredits(quota), [quota]);
  const remainingCredits = useMemo(() => formatCredits(remaining), [remaining]);
  const safePercent = Number.isFinite(usagePercentage)
    ? Math.min(100, Math.max(0, usagePercentage))
    : 0;
  const creditsLabel = localize('com_ui_usage_credits');

  return (
    <div className="bg-surface-secondary/50 rounded-xl border border-border-light p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-text-secondary">
            {localize('com_ui_usage_monthly')}
          </p>
          {isLoading ? (
            <div className="mt-3 flex items-center gap-2 text-sm text-text-secondary">
              <Spinner className="h-4 w-4" />
              {localize('com_ui_usage_loading')}
            </div>
          ) : (
            <>
              <p className="mt-2 text-lg font-semibold text-text-primary">
                {usageCredits}{' '}
                <span className="text-sm text-text-secondary">
                  {isUnlimited
                    ? localize('com_ui_usage_no_envelope')
                    : `/ ${quotaCredits} ${creditsLabel}`}
                </span>
              </p>
              {!isUnlimited && (
                <p className="mt-1 text-xs text-text-secondary">
                  {localize('com_ui_usage_remaining')}: {remainingCredits} {creditsLabel}
                </p>
              )}
              <p className="mt-1 text-xs text-text-secondary">
                {localize('com_ui_usage_resets_monthly')}
              </p>
            </>
          )}
        </div>
        <div className="text-right text-xs text-text-secondary">
          <div className="text-sm font-medium text-text-primary">
            {accountType ?? localize('com_ui_usage_plan_default')}
          </div>
          {!isUnlimited && (
            <div>
              {Math.round(safePercent)}% {localize('com_ui_usage_used')}
            </div>
          )}
        </div>
      </div>
      {!isUnlimited && <Progress value={safePercent} className="mt-4 h-2" />}
    </div>
  );
}

export default React.memo(UsageSummary);
