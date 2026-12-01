import { useRecoilValue } from 'recoil';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  QueryKeys,
  dataService,
  ADMIN_EMAIL_ACTIVE_STATUSES,
  ADMIN_EMAIL_USER_SEARCH_MIN_LENGTH,
} from 'librechat-data-provider';
import type {
  TAdminEmailStatus,
  AdminUsageEmailResponse,
  TAdminEmailListQuery,
  CommandCenterSettings,
  TAdminEmailListResponse,
  TAdminEmailDraftContent,
  TAdminEmailConfigResponse,
  TAdminEmailDetailResponse,
  TAdminEmailPreviewResponse,
  TAdminEmailUserSearchResponse,
  TAdminEmailRecipientCountQuery,
  TAdminEmailRecipientCountResponse,
} from 'librechat-data-provider';
import type { QueryObserverResult, UseQueryOptions } from '@tanstack/react-query';
import type t from 'librechat-data-provider';
import store from '~/store';
import { syncStartupClassificationPolicies } from './classificationPolicies';

export const useGetAdminUsersQuery = (
  params: t.AdminUsersQueryParams,
  config?: UseQueryOptions<t.TAdminUsersResponse>,
): QueryObserverResult<t.TAdminUsersResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminUsersResponse>(
    [QueryKeys.adminUsers, params],
    () => dataService.getAdminUsers(params),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      keepPreviousData: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminUserQuery = (
  userId: string,
  config?: UseQueryOptions<t.TAdminUser>,
): QueryObserverResult<t.TAdminUser> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminUser>(
    [QueryKeys.adminUser, userId],
    () => dataService.getAdminUser(userId),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: Boolean(userId) && (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminEntraPrincipalsQuery = (
  params: t.AdminEntraSearchParams,
  config?: UseQueryOptions<t.TAdminEntraSearchResponse>,
): QueryObserverResult<t.TAdminEntraSearchResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminEntraSearchResponse>(
    [QueryKeys.adminEntraPrincipals, params],
    () => dataService.adminSearchEntraPrincipals(params),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      keepPreviousData: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminOverviewQuery = (
  config?: UseQueryOptions<t.TAdminOverviewResponse>,
): QueryObserverResult<t.TAdminOverviewResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminOverviewResponse>(
    [QueryKeys.adminOverview],
    () => dataService.getAdminOverview(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminUsageSummaryQuery = (
  config?: UseQueryOptions<t.TAdminUsageSummaryResponse>,
): QueryObserverResult<t.TAdminUsageSummaryResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminUsageSummaryResponse>(
    [QueryKeys.adminUsageSummary],
    () => dataService.getAdminUsageSummary(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminUsageLimitsQuery = (
  params: t.TAdminUsageLimitsParams,
  config?: UseQueryOptions<t.TAdminUsageLimitsResponse>,
): QueryObserverResult<t.TAdminUsageLimitsResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminUsageLimitsResponse>(
    [QueryKeys.adminUsageLimits, params],
    ({ signal }) => dataService.getAdminUsageLimits(params, signal),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      keepPreviousData: true,
      staleTime: 30000,
      retry: false,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminUsageLimitAdjustmentsQuery = (
  params: t.TUsageLimitAdjustmentListQuery,
  config?: UseQueryOptions<t.TUsageLimitAdjustmentListResponse>,
): QueryObserverResult<t.TUsageLimitAdjustmentListResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TUsageLimitAdjustmentListResponse>(
    [QueryKeys.adminUsageLimitAdjustments, params],
    () => dataService.getAdminUsageLimitAdjustments(params),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      keepPreviousData: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminUsageLimitAdjustmentConfigQuery = (
  config?: UseQueryOptions<t.TUsageLimitAdjustmentConfig>,
): QueryObserverResult<t.TUsageLimitAdjustmentConfig> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TUsageLimitAdjustmentConfig>(
    [QueryKeys.adminUsageLimitAdjustmentConfig],
    () => dataService.getAdminUsageLimitAdjustmentConfig(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminUsageLimitAdjustmentQuery = (
  requestId: string | null,
  config?: UseQueryOptions<t.TUsageLimitAdjustmentDetailResponse>,
): QueryObserverResult<t.TUsageLimitAdjustmentDetailResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TUsageLimitAdjustmentDetailResponse>(
    [QueryKeys.adminUsageLimitAdjustment, requestId],
    () => dataService.getAdminUsageLimitAdjustment(requestId ?? ''),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: Boolean(requestId) && (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export type AdminLearningSummaryParams = {
  days?: number;
};

export const useGetAdminLearningSummaryQuery = (
  params?: AdminLearningSummaryParams,
  config?: UseQueryOptions<t.TAdminLearningSummaryResponse>,
): QueryObserverResult<t.TAdminLearningSummaryResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminLearningSummaryResponse>(
    [QueryKeys.adminLearningSummary, params],
    () => dataService.getAdminLearningSummary(params),
    {
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 60000,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export type AdminAnalyticsParams = {
  startDate?: string;
  endDate?: string;
};

export const useGetAdminAnalyticsQuery = (
  params?: AdminAnalyticsParams,
  config?: UseQueryOptions<t.TAdminAnalyticsResponse>,
): QueryObserverResult<t.TAdminAnalyticsResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminAnalyticsResponse>(
    [QueryKeys.adminAnalytics, params],
    ({ signal }) => dataService.getAdminAnalytics(params, signal),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 30000, // 30 seconds
      keepPreviousData: true,
      retry: false,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminGroupsQuery = (
  config?: UseQueryOptions<t.TAdminGroupsResponse>,
): QueryObserverResult<t.TAdminGroupsResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminGroupsResponse>(
    [QueryKeys.adminGroups],
    () => dataService.getAdminGroups(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminNotificationsQuery = (
  params: t.AdminNotificationsQueryParams,
  config?: UseQueryOptions<t.TAdminNotificationsResponse>,
): QueryObserverResult<t.TAdminNotificationsResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminNotificationsResponse>(
    [QueryKeys.adminNotifications, params],
    () => dataService.getAdminNotifications(params),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      keepPreviousData: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminAgentsQuery = (
  params: t.TAdminAgentQueryParams,
  config?: UseQueryOptions<t.TAdminAgentListResponse>,
): QueryObserverResult<t.TAdminAgentListResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminAgentListResponse>(
    [QueryKeys.adminAgents, params],
    () => dataService.getAdminAgents(params),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      keepPreviousData: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminAgentQuery = (
  agentId: string,
  config?: UseQueryOptions<t.TAdminAgentSummary>,
): QueryObserverResult<t.TAdminAgentSummary> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminAgentSummary>(
    [QueryKeys.adminAgent, agentId],
    () => dataService.getAdminAgent(agentId),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: Boolean(agentId) && (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminAgentSensitiveDetailsQuery = (
  agentId: string,
  config?: UseQueryOptions<t.TAdminAgentSensitiveDetails>,
): QueryObserverResult<t.TAdminAgentSensitiveDetails> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminAgentSensitiveDetails>(
    [QueryKeys.adminAgentSensitiveDetails, agentId],
    () => dataService.getAdminAgentSensitiveDetails(agentId),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: Boolean(agentId) && (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminAgentModelUsageQuery = (
  config?: UseQueryOptions<t.TAdminAgentModelUsageResponse>,
): QueryObserverResult<t.TAdminAgentModelUsageResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminAgentModelUsageResponse>(
    [QueryKeys.adminAgentModelUsage],
    () => dataService.getAdminAgentModelUsage(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminAgentCategoriesQuery = (
  config?: UseQueryOptions<t.TCategory[]>,
): QueryObserverResult<t.TCategory[]> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TCategory[]>(
    [QueryKeys.adminAgentCategories],
    () => dataService.getAdminAgentCategories(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminGroupMembersQuery = (
  groupId: string,
  config?: UseQueryOptions<t.TAdminGroupMembersResponse>,
): QueryObserverResult<t.TAdminGroupMembersResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminGroupMembersResponse>(
    [QueryKeys.adminGroupMembers, groupId],
    () => dataService.getAdminGroupMembers(groupId),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: Boolean(groupId) && (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminSecurityOverviewQuery = (
  config?: UseQueryOptions<t.TAdminSecurityOverview>,
): QueryObserverResult<t.TAdminSecurityOverview> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminSecurityOverview>(
    [QueryKeys.adminSecurityOverview],
    () => dataService.getAdminSecurityOverview(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminProtectedBQuery = (
  config?: UseQueryOptions<t.TAdminClassificationPoliciesResponse>,
): QueryObserverResult<t.TAdminClassificationPoliciesResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);
  const queryClient = useQueryClient();

  return useQuery<t.TAdminClassificationPoliciesResponse>(
    [QueryKeys.adminProtectedB],
    () => dataService.getAdminProtectedB(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      onSuccess: (data) => {
        syncStartupClassificationPolicies(queryClient, data);
        config?.onSuccess?.(data);
      },
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminContentSafetyThresholdsQuery = (
  config?: UseQueryOptions<t.TAdminContentSafetyThresholdsResponse>,
): QueryObserverResult<t.TAdminContentSafetyThresholdsResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminContentSafetyThresholdsResponse>(
    [QueryKeys.adminContentSafetyThresholds],
    () => dataService.getAdminContentSafetyThresholds(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminGuardrailsEnablementQuery = (
  config?: UseQueryOptions<t.TAdminGuardrailsEnablementResponse>,
): QueryObserverResult<t.TAdminGuardrailsEnablementResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminGuardrailsEnablementResponse>(
    [QueryKeys.adminGuardrailsEnablement],
    () => dataService.getAdminGuardrailsEnablement(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminGuardrailReviewerModelsQuery = (
  config?: UseQueryOptions<t.TAdminGuardrailReviewerModelsResponse>,
): QueryObserverResult<t.TAdminGuardrailReviewerModelsResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminGuardrailReviewerModelsResponse>(
    [QueryKeys.adminGuardrailReviewerModels],
    () => dataService.getAdminGuardrailReviewerModels(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminJailbreakPolicyQuery = (
  config?: UseQueryOptions<t.TAdminJailbreakPolicyResponse>,
): QueryObserverResult<t.TAdminJailbreakPolicyResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminJailbreakPolicyResponse>(
    [QueryKeys.adminJailbreakPolicy],
    () => dataService.getAdminJailbreakPolicy(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminWebServicesQuery = (
  config?: UseQueryOptions<t.TAdminWebServicesResponse>,
): QueryObserverResult<t.TAdminWebServicesResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminWebServicesResponse>(
    [QueryKeys.adminWebServices],
    () => dataService.getAdminWebServices(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminFinOpsOverviewQuery = (
  params?: t.TAdminFinOpsParams,
  config?: UseQueryOptions<t.TAdminFinOpsOverview>,
): QueryObserverResult<t.TAdminFinOpsOverview> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminFinOpsOverview>(
    [QueryKeys.adminFinOpsOverview, params],
    ({ signal }) => dataService.getAdminFinOpsOverview(params, signal),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 60000, // 1 minute
      retry: false,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminFinOpsPolicyStateQuery = (
  config?: UseQueryOptions<t.FinOpsPolicyStateResponse>,
): QueryObserverResult<t.FinOpsPolicyStateResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.FinOpsPolicyStateResponse>(
    [QueryKeys.adminFinOpsPolicyState],
    () => dataService.getAdminFinOpsPolicyState(),
    {
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 15000,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminFinOpsPolicyHistoryQuery = (
  config?: UseQueryOptions<t.FinOpsPolicyHistoryResponse>,
): QueryObserverResult<t.FinOpsPolicyHistoryResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.FinOpsPolicyHistoryResponse>(
    [QueryKeys.adminFinOpsPolicyHistory],
    () => dataService.getAdminFinOpsPolicyHistory(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 30000,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminKnowledgeBasesQuery = (
  config?: UseQueryOptions<t.TAdminKnowledgeBasesResponse>,
): QueryObserverResult<t.TAdminKnowledgeBasesResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminKnowledgeBasesResponse>(
    [QueryKeys.adminKnowledgeBases],
    () => dataService.getAdminKnowledgeBases(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminKnowledgeBaseDisplayNamesQuery = useGetAdminKnowledgeBasesQuery;

export const useGetAdminModelMetadataQuery = (
  config?: UseQueryOptions<t.TModelMetadataResponse>,
): QueryObserverResult<t.TModelMetadataResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TModelMetadataResponse>(
    [QueryKeys.adminModelMetadata],
    () => dataService.getAdminModelMetadata(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 60000,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminModelBillingQuery = (
  config?: UseQueryOptions<t.TAdminModelBillingResponse>,
): QueryObserverResult<t.TAdminModelBillingResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminModelBillingResponse>(
    [QueryKeys.adminModelBilling],
    () => dataService.getAdminModelBilling(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 60000,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminModelPolicyCatalogueQuery = (
  config?: UseQueryOptions<t.DeploymentModelCatalogueResponse>,
): QueryObserverResult<t.DeploymentModelCatalogueResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.DeploymentModelCatalogueResponse>(
    [QueryKeys.adminModelPolicyCatalogue],
    () => dataService.getAdminModelPolicyCatalogue(),
    {
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 30000,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminAzureRetailPricesQuery = (
  region: string,
  config?: UseQueryOptions<t.AzureRetailPricesResponse>,
): QueryObserverResult<t.AzureRetailPricesResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.AzureRetailPricesResponse>(
    [QueryKeys.adminAzureRetailPrices, region],
    () => dataService.getAdminAzureRetailPrices(region),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
      staleTime: 24 * 60 * 60 * 1000,
      retry: false,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminModelPolicyStateQuery = (
  config?: UseQueryOptions<t.ModelPolicyStateResponse>,
): QueryObserverResult<t.ModelPolicyStateResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.ModelPolicyStateResponse>(
    [QueryKeys.adminModelPolicyState],
    () => dataService.getAdminModelPolicyState(),
    {
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 15000,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminModelPolicyHistoryQuery = (
  config?: UseQueryOptions<t.ModelPolicyHistoryResponse>,
): QueryObserverResult<t.ModelPolicyHistoryResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.ModelPolicyHistoryResponse>(
    [QueryKeys.adminModelPolicyHistory],
    () => dataService.getAdminModelPolicyHistory(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 30000,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminRetentionPolicyQuery = (
  config?: UseQueryOptions<t.TAdminRetentionPolicyResponse>,
): QueryObserverResult<t.TAdminRetentionPolicyResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TAdminRetentionPolicyResponse>(
    [QueryKeys.adminRetentionPolicy],
    () => dataService.getAdminRetentionPolicy(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 60000,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export function useGetAdminCommandCenterQuery() {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);
  return useQuery<CommandCenterSettings, Error>(
    [QueryKeys.adminCommandCenter],
    dataService.getAdminCommandCenter,
    { enabled: queriesEnabled, refetchOnWindowFocus: true },
  );
}

/** How often email history refreshes while a send is still queued or in progress. */
export const ADMIN_EMAIL_POLL_INTERVAL_MS = 5_000;

const activeAdminEmailStatuses: ReadonlySet<TAdminEmailStatus> = new Set(
  ADMIN_EMAIL_ACTIVE_STATUSES,
);

export const isAdminEmailActive = (status: TAdminEmailStatus): boolean =>
  activeAdminEmailStatuses.has(status);

/** Polls only while at least one listed send can still change; stops once all are final. */
export const getAdminEmailRefetchInterval = (
  statuses: ReadonlyArray<TAdminEmailStatus> | undefined,
): number | false =>
  statuses?.some(isAdminEmailActive) === true ? ADMIN_EMAIL_POLL_INTERVAL_MS : false;

export const useGetAdminEmailConfigQuery = (
  config?: UseQueryOptions<TAdminEmailConfigResponse>,
): QueryObserverResult<TAdminEmailConfigResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<TAdminEmailConfigResponse>(
    [QueryKeys.adminEmailConfig],
    () => dataService.getAdminEmailConfig(),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminUsageEmailQuery = () => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);
  return useQuery<AdminUsageEmailResponse>(
    [QueryKeys.adminUsageEmail],
    dataService.getAdminUsageEmail,
    { enabled: queriesEnabled, refetchOnWindowFocus: false, refetchInterval: 60_000 },
  );
};

export const useGetAdminEmailsQuery = (
  params: TAdminEmailListQuery,
  config?: UseQueryOptions<TAdminEmailListResponse>,
): QueryObserverResult<TAdminEmailListResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<TAdminEmailListResponse>(
    [QueryKeys.adminEmails, params],
    () => dataService.getAdminEmails(params),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      keepPreviousData: true,
      refetchInterval: (data) =>
        getAdminEmailRefetchInterval(data?.emails.map((email) => email.status)),
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useGetAdminEmailQuery = (
  emailId: string | null,
  config?: UseQueryOptions<TAdminEmailDetailResponse>,
): QueryObserverResult<TAdminEmailDetailResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<TAdminEmailDetailResponse>(
    [QueryKeys.adminEmail, emailId],
    () => dataService.getAdminEmail(emailId ?? ''),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      refetchInterval: (data) =>
        getAdminEmailRefetchInterval(data ? [data.email.status] : undefined),
      ...config,
      enabled: Boolean(emailId) && (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

/** `null` params mean the audience is incomplete (or counted client-side), so nothing is fetched. */
export const useGetAdminEmailRecipientCountQuery = (
  params: TAdminEmailRecipientCountQuery | null,
  config?: UseQueryOptions<TAdminEmailRecipientCountResponse>,
): QueryObserverResult<TAdminEmailRecipientCountResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<TAdminEmailRecipientCountResponse>(
    [QueryKeys.adminEmailRecipientCount, params],
    () => {
      if (params == null) {
        throw new Error('A bulk audience is required to count recipients');
      }
      return dataService.getAdminEmailRecipientCount(params);
    },
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 30_000,
      ...config,
      enabled: params != null && (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useSearchAdminEmailUsersQuery = (
  search: string,
  config?: UseQueryOptions<TAdminEmailUserSearchResponse>,
): QueryObserverResult<TAdminEmailUserSearchResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);
  const trimmedSearch = search.trim();

  return useQuery<TAdminEmailUserSearchResponse>(
    [QueryKeys.adminEmailUserSearch, trimmedSearch],
    () => dataService.searchAdminEmailUsers({ search: trimmedSearch }),
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: true,
      staleTime: 30_000,
      ...config,
      enabled:
        trimmedSearch.length >= ADMIN_EMAIL_USER_SEARCH_MIN_LENGTH &&
        (config?.enabled ?? true) === true &&
        queriesEnabled,
    },
  );
};

/**
 * Server-rendered preview of the branded email. Callers debounce `content`; identical content
 * is served from cache, and the previous document stays visible while the next one renders.
 */
export const useAdminEmailPreviewQuery = (
  content: TAdminEmailDraftContent | null,
  config?: UseQueryOptions<TAdminEmailPreviewResponse>,
): QueryObserverResult<TAdminEmailPreviewResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<TAdminEmailPreviewResponse>(
    [QueryKeys.adminEmailPreview, content],
    () => {
      if (content == null) {
        throw new Error('Draft content is required to render a preview');
      }
      return dataService.previewAdminEmail({ content });
    },
    {
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
      keepPreviousData: true,
      staleTime: 5 * 60_000,
      ...config,
      enabled: content != null && (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};
