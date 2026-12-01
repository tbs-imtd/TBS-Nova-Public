import React from 'react';
import { useGetUserStatsQuery } from '~/data-provider';
import { useAuthContext } from '~/hooks';
import UsageBreakdown from './UsageBreakdown';

function Balance() {
  const { isAuthenticated } = useAuthContext();
  const statsQuery = useGetUserStatsQuery({ enabled: isAuthenticated });

  return <UsageBreakdown stats={statsQuery.data} isLoading={statsQuery.isLoading} />;
}

export default React.memo(Balance);
