import { useCallback, useMemo, useState } from 'react';
import { Activity, Download, Search, SlidersHorizontal } from 'lucide-react';
import { Button } from '@librechat/client';
import type { TAdminFinOpsOverview, TAdminFinOpsParams } from 'librechat-data-provider';
import { useGetAdminFinOpsOverviewQuery, useGetAdminFinOpsPolicyStateQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { cn, escapeCsvCell } from '~/utils';
import { DateRangeSelector } from '../components';
import type { DateRangePreset } from '../components';
import FinOpsInvestigateTab from './finops/FinOpsInvestigateTab';
import FinOpsOverviewTab from './finops/FinOpsOverviewTab';
import FinOpsManageTab from './finops/FinOpsManageTab';
import { applyPublishedFinOpsPolicy, formatDate, getFinOpsDateRange } from './finops/finOpsUtils';

type FinOpsTab = 'overview' | 'investigate' | 'manage';
type FinOpsFilters = Pick<TAdminFinOpsParams, 'accountType' | 'workload' | 'model' | 'usageType'>;

const exportFinOpsToCSV = (data: TAdminFinOpsOverview): void => {
  const lines = [
    'TBS Nova FinOps investigation',
    `Generated,${new Date().toISOString()}`,
    `Current period,${data.dateRange.start},${data.dateRange.end}`,
    `Comparison period,${data.comparison.dateRange.start},${data.comparison.dateRange.end}`,
    '',
    'Summary',
    'Metric,Value',
    `Current cost (CAD),${data.totalSpendCAD.toFixed(2)}`,
    `Comparison cost (CAD),${data.comparison.totalSpendCAD.toFixed(2)}`,
    `Change (CAD),${data.comparison.changeCAD.toFixed(2)}`,
    `Change (%),${data.comparison.changePercentage.toFixed(1)}`,
    `Current tokens,${data.totalTokens}`,
    '',
    'Cost drivers',
    'Dimension,Driver,Current (CAD),Comparison (CAD),Change (CAD),Share of identified change',
    ...data.costDrivers.map((driver) =>
      [
        escapeCsvCell(driver.dimension),
        escapeCsvCell(driver.label),
        driver.currentSpendCAD.toFixed(2),
        driver.comparisonSpendCAD.toFixed(2),
        driver.changeCAD.toFixed(2),
        `${driver.shareOfIdentifiedChange.toFixed(1)}%`,
      ].join(','),
    ),
    '',
    'Investigation details',
    'Name,Email,Tier,Workload,Model,Usage type,Tokens,Cost (CAD),Transactions',
    ...data.details.map((row) =>
      [
        escapeCsvCell(row.name),
        escapeCsvCell(row.email),
        escapeCsvCell(row.accountType),
        escapeCsvCell(row.workload),
        escapeCsvCell(row.model),
        row.usageType,
        row.tokens,
        row.spendCAD.toFixed(2),
        row.transactions,
      ].join(','),
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `nova-finops-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

export default function AdminCenterFinOps() {
  const localize = useLocalize();
  const [activeTab, setActiveTab] = useState<FinOpsTab>('overview');
  const [datePreset, setDatePreset] = useState<DateRangePreset>('thisMonth');
  const [customStartDate, setCustomStartDate] = useState<Date>();
  const [customEndDate, setCustomEndDate] = useState<Date>();
  const [filters, setFilters] = useState<FinOpsFilters>({});
  const queryParams = useMemo<TAdminFinOpsParams>(() => {
    const queryPreset = activeTab === 'manage' ? 'thisMonth' : datePreset;
    const range = getFinOpsDateRange(queryPreset, customStartDate, customEndDate);
    return {
      startDate: range.startDate.toISOString(),
      endDate: range.endDate.toISOString(),
      forecastMode: queryPreset === 'thisMonth' ? 'monthToDate' : 'selectedPeriod',
      ...(activeTab === 'investigate' ? filters : {}),
    };
  }, [activeTab, customEndDate, customStartDate, datePreset, filters]);
  const finOpsQuery = useGetAdminFinOpsOverviewQuery(queryParams);
  const policyStateQuery = useGetAdminFinOpsPolicyStateQuery();
  const publishedSettings = policyStateQuery.data?.published?.settings;
  const data = useMemo(
    () => applyPublishedFinOpsPolicy(finOpsQuery.data, publishedSettings),
    [finOpsQuery.data, publishedSettings],
  );

  const handleDateRangeChange = useCallback(
    (range: { startDate: Date; endDate: Date; preset: DateRangePreset }) => {
      setDatePreset(range.preset);
      setCustomStartDate(range.preset === 'custom' ? range.startDate : undefined);
      setCustomEndDate(range.preset === 'custom' ? range.endDate : undefined);
    },
    [],
  );

  const handleExport = useCallback(() => {
    if (data) {
      exportFinOpsToCSV(data);
    }
  }, [data]);

  const tabs = [
    {
      id: 'overview' as const,
      label: localize('com_ui_admin_finops_tab_overview'),
      icon: Activity,
    },
    {
      id: 'investigate' as const,
      label: localize('com_ui_admin_finops_tab_investigate'),
      icon: Search,
    },
    {
      id: 'manage' as const,
      label: localize('com_ui_admin_finops_tab_manage'),
      icon: SlidersHorizontal,
    },
  ];
  const tabDescriptions: Record<FinOpsTab, string> = {
    overview: localize('com_ui_admin_finops_overview_desc'),
    investigate: localize('com_ui_admin_finops_investigate_desc'),
    manage: localize('com_ui_admin_finops_manage_desc'),
  };

  return (
    <div className="min-w-[1040px] space-y-4 text-sm text-text-primary">
      <header className="flex items-end justify-between gap-6">
        <div>
          <h2 className="text-xl font-semibold text-text-primary">
            {localize('com_ui_admin_finops')}
          </h2>
          <p className="mt-1 text-sm text-text-secondary">{tabDescriptions[activeTab]}</p>
        </div>
        {activeTab !== 'manage' && (
          <div className="flex items-center gap-2">
            <DateRangeSelector
              value={datePreset}
              onChange={handleDateRangeChange}
              customStartDate={customStartDate}
              customEndDate={customEndDate}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={handleExport}
              disabled={!data || finOpsQuery.isLoading}
            >
              <Download className="mr-1.5 h-4 w-4" />
              {localize('com_ui_export')}
            </Button>
          </div>
        )}
      </header>

      <div className="flex items-center justify-between border-b border-border-light">
        <div
          role="tablist"
          aria-label={localize('com_ui_admin_finops_views')}
          className="flex gap-1"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`finops-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`finops-panel-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'relative flex items-center gap-2 px-4 pb-3 pt-1 text-sm font-medium transition',
                  selected
                    ? 'text-blue-700 dark:text-blue-300'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
                {selected && <span className="absolute inset-x-2 bottom-0 h-0.5 bg-blue-600" />}
              </button>
            );
          })}
        </div>
        {data && activeTab !== 'manage' && (
          <div className="pb-3 text-xs text-text-secondary">
            {localize('com_ui_admin_finops_period_label', {
              start: formatDate(data.dateRange.start),
              end: formatDate(data.dateRange.end),
            })}
          </div>
        )}
      </div>

      {finOpsQuery.isError && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100">
          {localize('com_ui_admin_finops_error')}
        </div>
      )}

      <div
        id={`finops-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`finops-tab-${activeTab}`}
      >
        {activeTab === 'overview' && (
          <FinOpsOverviewTab
            data={data}
            isLoading={finOpsQuery.isLoading}
            isCurrentMonth={datePreset === 'thisMonth'}
            policySettings={publishedSettings}
            onOpenInvestigate={() => setActiveTab('investigate')}
            onOpenManage={() => setActiveTab('manage')}
          />
        )}
        {activeTab === 'investigate' && (
          <FinOpsInvestigateTab
            data={data}
            isLoading={finOpsQuery.isLoading}
            filters={filters}
            onFilterChange={setFilters}
            onExport={handleExport}
          />
        )}
        {activeTab === 'manage' && <FinOpsManageTab data={data} />}
      </div>
    </div>
  );
}
