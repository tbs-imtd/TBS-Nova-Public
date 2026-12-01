import { QueryKeys } from 'librechat-data-provider';
import type { QueryClient } from '@tanstack/react-query';
import type t from 'librechat-data-provider';

export const syncStartupClassificationPolicies = (
  queryClient: QueryClient,
  data: t.TAdminClassificationPoliciesResponse,
) => {
  queryClient.setQueriesData<t.TStartupConfig | undefined>(
    { queryKey: [QueryKeys.startupConfig] },
    (current) =>
      current == null
        ? current
        : {
            ...current,
            classificationPolicies: data.policies,
            protectedB: data.policies.protected_b,
          },
  );
};
