import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import type { TAdminDailyUsage } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

type UsageTrendChartProps = {
  data: TAdminDailyUsage[];
  isLoading?: boolean;
};

function formatDate(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatTokens(value: number): string {
  if (value >= 1000000) {
    return `${(value / 1000000).toFixed(1)}M`;
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(1)}K`;
  }
  return value.toString();
}

export default function UsageTrendChart({ data, isLoading }: UsageTrendChartProps) {
  const localize = useLocalize();

  if (isLoading) {
    return (
      <div className="flex h-[200px] items-center justify-center">
        <div className="h-32 w-full animate-pulse rounded bg-surface-tertiary" />
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <div className="flex h-[200px] items-center justify-center text-sm text-text-secondary">
        {localize('com_ui_admin_no_usage_data')}
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={200}>
      <AreaChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="colorTokens" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#26374a" stopOpacity={0.3} />
            <stop offset="95%" stopColor="#26374a" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-light)" vertical={false} />
        <XAxis
          dataKey="date"
          tickFormatter={formatDate}
          tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
          axisLine={{ stroke: 'var(--border-light)' }}
          tickLine={false}
        />
        <YAxis
          tickFormatter={formatTokens}
          tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
          axisLine={false}
          tickLine={false}
          width={50}
        />
        <Tooltip
          contentStyle={{
            backgroundColor: 'var(--surface-primary)',
            border: '1px solid var(--border-light)',
            borderRadius: '8px',
            fontSize: '12px',
          }}
          labelFormatter={(label) => formatDate(String(label))}
          formatter={(value) => [formatTokens(Number(value)), localize('com_ui_tokens')]}
        />
        <Area
          type="monotone"
          dataKey="tokens"
          stroke="#26374a"
          strokeWidth={2}
          fill="url(#colorTokens)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
