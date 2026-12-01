import { useContext, useMemo } from 'react';
import { useGetStartupConfig, useGetUserBalance } from '~/data-provider';
import { AuthContext } from '~/hooks/AuthContext';

const LOW_USAGE_THRESHOLD = 80;
const VERY_LOW_USAGE_THRESHOLD = 90;

export const useLowCreditsCheck = () => {
  const { data: startupConfig } = useGetStartupConfig();
  const authContext = useContext(AuthContext);
  const isAuthenticated = authContext?.isAuthenticated === true;
  const balanceQuery = useGetUserBalance({
    enabled: !!isAuthenticated && !!startupConfig?.balance?.enabled,
  });

  return useMemo(() => {
    const data = balanceQuery.data;
    if (!data || typeof data !== 'object') {
      return {
        isLowCredits: false,
        isVeryLowCredits: false,
        usagePercentage: 0,
        usage: 0,
        quota: 0,
        remaining: 0,
      };
    }

    const usage = Number(data.usage ?? 0);
    const quota = Number(data.quota ?? 0);
    const usagePercentage =
      typeof data.usagePercentage === 'number'
        ? data.usagePercentage
        : quota > 0
          ? (usage / quota) * 100
          : 0;
    const safePercent = Math.min(100, Math.max(0, usagePercentage));
    const remaining = Math.max(0, quota - usage);

    return {
      isLowCredits: safePercent >= LOW_USAGE_THRESHOLD,
      isVeryLowCredits: safePercent >= VERY_LOW_USAGE_THRESHOLD,
      usagePercentage: safePercent,
      usage,
      quota,
      remaining,
    };
  }, [balanceQuery.data]);
};

export default useLowCreditsCheck;
