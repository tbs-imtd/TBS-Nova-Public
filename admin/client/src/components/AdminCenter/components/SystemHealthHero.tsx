import { useState, useEffect, useRef } from 'react';
import { Settings, TrendingUp, TrendingDown, Minus, X } from 'lucide-react';
import { Button } from '@librechat/client';
import { useLocalize } from '~/hooks';
import { formatCredits } from '~/utils';
import { cn } from '~/utils';

type HealthStatus = 'healthy' | 'warning' | 'critical';

type ThresholdSettings = {
  warning: number;
  critical: number;
};

type SystemHealthHeroProps = {
  totalUsage: number;
  totalQuota: number;
  trend?: number; // percentage change vs previous period
  projectedUsage?: number;
  daysRemaining?: number;
  thresholds: ThresholdSettings;
  onThresholdsChange: (thresholds: ThresholdSettings) => void;
  isLoading?: boolean;
};

function getHealthStatus(percentage: number, thresholds: ThresholdSettings): HealthStatus {
  if (percentage >= thresholds.critical) return 'critical';
  if (percentage >= thresholds.warning) return 'warning';
  return 'healthy';
}

function getTrendIcon(trend?: number) {
  if (trend === undefined || trend === 0) {
    return Minus;
  }

  return trend > 0 ? TrendingUp : TrendingDown;
}

function getTrendColor(trend?: number): string {
  if (trend === undefined) {
    return 'text-text-secondary';
  }

  return trend > 0 ? 'text-amber-500' : 'text-emerald-500';
}

function SegmentedProgressBar({
  percentage,
  status,
}: {
  percentage: number;
  status: HealthStatus;
}) {
  const segments = 10;
  const filledSegments = Math.min(segments, Math.round((percentage / 100) * segments));

  const statusColors = {
    healthy: 'bg-emerald-500',
    warning: 'bg-amber-500',
    critical: 'bg-red-500',
  };

  return (
    <div className="flex gap-1">
      {Array.from({ length: segments }).map((_, i) => (
        <div
          key={i}
          className={cn(
            'h-5 flex-1 rounded-sm transition-colors duration-300',
            i < filledSegments ? statusColors[status] : 'bg-surface-tertiary',
          )}
        />
      ))}
    </div>
  );
}

function ThresholdPopover({
  thresholds,
  onThresholdsChange,
  onClose,
}: {
  thresholds: ThresholdSettings;
  onThresholdsChange: (thresholds: ThresholdSettings) => void;
  onClose: () => void;
}) {
  const [localThresholds, setLocalThresholds] = useState(thresholds);
  const localize = useLocalize();

  const handleSave = () => {
    onThresholdsChange(localThresholds);
    onClose();
  };

  const handleReset = () => {
    setLocalThresholds({ warning: 70, critical: 90 });
  };

  return (
    <div className="absolute right-0 top-full z-50 mt-2 w-72 rounded-lg border border-border-light bg-surface-primary p-4 shadow-lg">
      <div className="mb-4 flex items-center justify-between">
        <h4 className="text-sm font-semibold text-text-primary">
          {localize('com_ui_admin_threshold_settings')}
        </h4>
        <button
          onClick={onClose}
          className="rounded p-1 text-text-secondary hover:bg-surface-secondary hover:text-text-primary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-4">
        <div>
          <label className="mb-2 flex items-center justify-between text-xs text-text-secondary">
            <span>{localize('com_ui_admin_warning_threshold')}</span>
            <span className="font-medium text-amber-500">{localThresholds.warning}%</span>
          </label>
          <input
            type="range"
            min="50"
            max="95"
            step="5"
            value={localThresholds.warning}
            onChange={(e) =>
              setLocalThresholds((prev) => ({
                ...prev,
                warning: Math.min(Number(e.target.value), prev.critical - 5),
              }))
            }
            className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-surface-tertiary accent-amber-500"
          />
        </div>

        <div>
          <label className="mb-2 flex items-center justify-between text-xs text-text-secondary">
            <span>{localize('com_ui_admin_critical_threshold')}</span>
            <span className="font-medium text-red-500">{localThresholds.critical}%</span>
          </label>
          <input
            type="range"
            min="60"
            max="100"
            step="5"
            value={localThresholds.critical}
            onChange={(e) =>
              setLocalThresholds((prev) => ({
                ...prev,
                critical: Math.max(Number(e.target.value), prev.warning + 5),
              }))
            }
            className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-surface-tertiary accent-red-500"
          />
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-border-light pt-4">
        <button
          onClick={handleReset}
          className="text-xs text-text-secondary hover:text-text-primary"
        >
          {localize('com_ui_admin_reset_to_defaults')}
        </button>
        <Button variant="submit" size="sm" onClick={handleSave}>
          {localize('com_ui_save')}
        </Button>
      </div>
    </div>
  );
}

export default function SystemHealthHero({
  totalUsage,
  totalQuota,
  trend,
  projectedUsage,
  daysRemaining,
  thresholds,
  onThresholdsChange,
  isLoading,
}: SystemHealthHeroProps) {
  const [showSettings, setShowSettings] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const localize = useLocalize();

  const percentage = totalQuota > 0 ? Math.round((totalUsage / totalQuota) * 100) : 0;
  const status = getHealthStatus(percentage, thresholds);

  // Close popover when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (settingsRef.current && !settingsRef.current.contains(event.target as Node)) {
        setShowSettings(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const statusBadgeStyles = {
    healthy: 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400',
    warning: 'bg-amber-500/20 text-amber-600 dark:text-amber-400',
    critical: 'bg-red-500/20 text-red-600 dark:text-red-400',
  };

  const TrendIcon = getTrendIcon(trend);
  const trendColor = getTrendColor(trend);
  const statusLabel = {
    healthy: localize('com_ui_admin_on_track'),
    warning: localize('com_ui_warning'),
    critical: localize('com_ui_admin_critical'),
  }[status];

  if (isLoading) {
    return (
      <div className="from-surface-secondary/60 rounded-xl border border-border-light bg-gradient-to-r to-transparent p-6">
        <div className="flex items-center justify-between">
          <div className="space-y-3">
            <div className="h-4 w-24 animate-pulse rounded bg-surface-tertiary" />
            <div className="h-8 w-48 animate-pulse rounded bg-surface-tertiary" />
            <div className="h-4 w-32 animate-pulse rounded bg-surface-tertiary" />
          </div>
          <div className="h-8 w-24 animate-pulse rounded-full bg-surface-tertiary" />
        </div>
        <div className="mt-4 flex gap-1">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="h-5 flex-1 animate-pulse rounded-sm bg-surface-tertiary" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="from-surface-secondary/60 rounded-xl border border-border-light bg-gradient-to-r to-transparent p-6">
      <div className="mb-4 flex items-start justify-between">
        <div>
          <div className="mb-1 text-xs font-medium uppercase tracking-wide text-text-secondary">
            {localize('com_ui_admin_system_health')}
          </div>
          <div className="flex items-baseline gap-3">
            <span className="text-3xl font-bold tabular-nums text-text-primary">{percentage}%</span>
            <span className="text-sm text-text-secondary">
              {localize('com_ui_admin_quota_used')}
            </span>
          </div>
          <div className="mt-1 text-sm text-text-secondary">
            {localize('com_ui_admin_usage_of_quota_credits', {
              used: formatCredits(totalUsage),
              quota: formatCredits(totalQuota),
            })}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span
            className={cn(
              'rounded-full px-3 py-1.5 text-xs font-semibold uppercase tracking-wide',
              statusBadgeStyles[status],
            )}
          >
            {statusLabel}
          </span>

          <div ref={settingsRef} className="relative">
            <button
              onClick={() => setShowSettings(!showSettings)}
              className="rounded-lg p-2 text-text-secondary transition-colors hover:bg-surface-secondary hover:text-text-primary"
              title={localize('com_ui_admin_configure_thresholds')}
            >
              <Settings className="h-4 w-4" />
            </button>
            {showSettings && (
              <ThresholdPopover
                thresholds={thresholds}
                onThresholdsChange={onThresholdsChange}
                onClose={() => setShowSettings(false)}
              />
            )}
          </div>
        </div>
      </div>

      <SegmentedProgressBar percentage={percentage} status={status} />

      <div className="mt-4 flex flex-wrap items-center gap-4 text-sm">
        {trend !== undefined && (
          <div className={cn('flex items-center gap-1', trendColor)}>
            <TrendIcon className="h-4 w-4" />
            <span>
              {localize('com_ui_admin_usage_change_vs_last_period', {
                value: `${trend > 0 ? '+' : ''}${trend}`,
              })}
            </span>
          </div>
        )}

        {projectedUsage !== undefined && daysRemaining !== undefined && (
          <div className="flex items-center gap-1 text-text-secondary">
            <span>{localize('com_ui_admin_projected_label')}</span>
            <span className="font-medium text-text-primary">{formatCredits(projectedUsage)}</span>
            <span>{localize('com_ui_admin_projected_by_month_end', { days: daysRemaining })}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export type { ThresholdSettings, HealthStatus };
