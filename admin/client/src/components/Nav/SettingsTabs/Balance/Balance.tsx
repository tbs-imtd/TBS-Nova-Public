import React from 'react';
import { useGetStartupConfig, useGetUserBalance, useGetUserStatsQuery } from '~/data-provider';
import { useAuthContext, useLocalize } from '~/hooks';
import ToggleSwitch from '../ToggleSwitch';
import store from '~/store';
import UsageSummary from './UsageSummary';
import UsageBreakdown from './UsageBreakdown';

function Balance() {
  const localize = useLocalize();
  const { isAuthenticated, user } = useAuthContext();
  const { data: startupConfig } = useGetStartupConfig();

  const balanceQuery = useGetUserBalance({
    enabled: !!isAuthenticated && !!startupConfig?.balance?.enabled,
  });
  const statsQuery = useGetUserStatsQuery({
    enabled: !!isAuthenticated && !!startupConfig?.balance?.enabled,
  });
  const balanceData = balanceQuery.data;

  return (
    <div className="flex flex-col gap-4 p-4 text-sm text-text-primary">
      <UsageSummary
        usage={balanceData?.usage ?? 0}
        quota={balanceData?.quota ?? 0}
        remaining={balanceData?.remaining ?? 0}
        usagePercentage={balanceData?.usagePercentage ?? 0}
        accountType={user?.accountType}
        isLoading={balanceQuery.isLoading}
      />
      <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-3 text-xs text-text-secondary">
        <ToggleSwitch
          stateAtom={store.showMessageUsageCost}
          localizationKey="com_ui_usage_show_message_cost"
          hoverCardText="com_ui_usage_show_message_cost_info"
          switchId="showMessageUsageCost"
        />
      </div>
      <UsageBreakdown stats={statsQuery.data} isLoading={statsQuery.isLoading} />
      <div className="bg-surface-secondary/40 rounded-xl border border-border-light p-3 text-xs text-text-secondary">
        {localize('com_ui_usage_auto_refill_disabled')}
      </div>
    </div>
  );
}

export default React.memo(Balance);
