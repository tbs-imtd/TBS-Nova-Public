import { PieChart, Pie, Cell, ResponsiveContainer, Legend, Tooltip } from 'recharts';
import type { TAdminModelUsage } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

type ModelBreakdownChartProps = {
  data: TAdminModelUsage[];
  isLoading?: boolean;
};

// GC Navy-based color palette
const COLORS = [
  '#26374a', // GC Navy
  '#335075', // GC Navy Light
  '#4b6a8c',
  '#6b8aa8',
  '#8fabc4',
  '#a3bdd1',
  '#b8cfde',
  '#cde1eb',
];

function formatTokens(value: number): string {
  if (value >= 1000000) {
    return `${(value / 1000000).toFixed(1)}M`;
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(1)}K`;
  }
  return value.toString();
}

export default function ModelBreakdownChart({ data, isLoading }: ModelBreakdownChartProps) {
  const localize = useLocalize();

  if (isLoading) {
    return (
      <div className="flex h-[220px] items-center justify-center">
        <div className="h-32 w-32 animate-pulse rounded-full bg-surface-tertiary" />
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <div className="flex h-[220px] items-center justify-center text-sm text-text-secondary">
        {localize('com_ui_admin_no_model_data')}
      </div>
    );
  }

  // Take top 6 and aggregate the rest as "Other"
  const sortedData = [...data].sort((a, b) => b.tokenCount - a.tokenCount);
  const topModels = sortedData.slice(0, 6);
  const otherModels = sortedData.slice(6);

  const chartData = topModels.map((item) => ({
    name: item.model,
    value: item.tokenCount,
    percentage: item.percentage,
  }));

  if (otherModels.length > 0) {
    const otherTotal = otherModels.reduce((sum, item) => sum + item.tokenCount, 0);
    const otherPercentage = otherModels.reduce((sum, item) => sum + item.percentage, 0);
    chartData.push({
      name: localize('com_ui_admin_other_models'),
      value: otherTotal,
      percentage: otherPercentage,
    });
  }

  return (
    <ResponsiveContainer width="100%" height={220}>
      <PieChart>
        <Pie
          data={chartData}
          dataKey="value"
          nameKey="name"
          cx="50%"
          cy="45%"
          innerRadius={45}
          outerRadius={70}
          paddingAngle={2}
        >
          {chartData.map((entry, index) => (
            <Cell key={entry.name} fill={COLORS[index % COLORS.length]} />
          ))}
        </Pie>
        <Tooltip
          contentStyle={{
            backgroundColor: 'var(--surface-primary)',
            border: '1px solid var(--border-light)',
            borderRadius: '8px',
            fontSize: '12px',
          }}
          formatter={(value, name) => [
            `${formatTokens(Number(value))} (${chartData.find((d) => d.name === name)?.percentage ?? 0}%)`,
            name,
          ]}
        />
        <Legend
          verticalAlign="bottom"
          height={36}
          formatter={(value) => <span className="text-xs text-text-secondary">{value}</span>}
          wrapperStyle={{ fontSize: '11px' }}
        />
      </PieChart>
    </ResponsiveContainer>
  );
}
