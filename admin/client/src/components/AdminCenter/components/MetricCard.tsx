import type { ComponentType } from 'react';
import { cn } from '~/utils';

type MetricCardProps = {
  label: string;
  value: string | number;
  subtitle?: string;
  trend?: number;
  icon?: ComponentType<{ className?: string }>;
  isLoading?: boolean;
};

export default function MetricCard({
  label,
  value,
  subtitle,
  trend,
  icon: Icon,
  isLoading,
}: MetricCardProps) {
  const trendColor =
    trend === undefined
      ? ''
      : trend > 0
        ? 'text-green-600 dark:text-green-400'
        : trend < 0
          ? 'text-red-600 dark:text-red-400'
          : 'text-text-secondary';

  const trendIcon = trend === undefined ? '' : trend > 0 ? '↑' : trend < 0 ? '↓' : '→';

  return (
    <div className="bg-surface-secondary/40 hover:bg-surface-secondary/60 flex flex-col gap-1 rounded-xl border border-border-light p-4 transition-colors">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wide text-text-secondary">
          {label}
        </span>
        {Icon && <Icon className="h-4 w-4 text-text-tertiary" />}
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        {isLoading ? (
          <div className="h-8 w-20 animate-pulse rounded bg-surface-tertiary" />
        ) : (
          <span className="text-2xl font-semibold tabular-nums text-text-primary">
            {typeof value === 'number' ? value.toLocaleString() : value}
          </span>
        )}
        {trend !== undefined && !isLoading && (
          <span className={cn('text-sm font-medium', trendColor)}>
            {trendIcon} {Math.abs(trend)}%
          </span>
        )}
      </div>
      {subtitle && <span className="text-xs text-text-secondary">{subtitle}</span>}
    </div>
  );
}
