import { useMutation, useQueryClient } from '@tanstack/react-query';
import { dataService, QueryKeys, MutationKeys } from 'librechat-data-provider';
import type {
  CommandCenterSettings,
  TAdminEmailSendRequest,
  TAdminEmailTestRequest,
  TAdminEmailTestResponse,
  TAdminEmailMutationResponse,
} from 'librechat-data-provider';
import type { UseMutationResult } from '@tanstack/react-query';
import type t from 'librechat-data-provider';
import { syncStartupClassificationPolicies } from './classificationPolicies';

export const useAdminResetUserUsageMutation = (): UseMutationResult<
  t.TAdminResetUsageResponse,
  unknown,
  string,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((userId: string) => dataService.adminResetUserUsage(userId), {
    onSuccess: (_data, userId) => {
      queryClient.invalidateQueries([QueryKeys.adminUsers]);
      queryClient.invalidateQueries([QueryKeys.adminUser, userId]);
    },
  });
};

export const useAdminResetAllUsageMutation = (): UseMutationResult<
  t.TAdminResetAllUsageResponse,
  unknown,
  void,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation(() => dataService.adminResetAllUsage(), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminUsers]);
    },
  });
};

export const useAdminUpdateUsageLimitAdjustmentConfigMutation = (): UseMutationResult<
  t.TUsageLimitAdjustmentConfig,
  unknown,
  t.TUsageLimitAdjustmentConfigUpdate,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.updateAdminUsageLimitAdjustmentConfig(payload), {
    onSuccess: (config) => {
      queryClient.setQueryData([QueryKeys.adminUsageLimitAdjustmentConfig], config);
    },
  });
};

export const useAdminSetCustomQuotaMutation = (): UseMutationResult<
  t.TAdminSetCustomQuotaResponse,
  unknown,
  t.TAdminSetCustomQuotaRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.adminSetCustomQuota(payload), {
    onSuccess: (_data, payload) => {
      queryClient.invalidateQueries([QueryKeys.adminUsers]);
      queryClient.invalidateQueries([QueryKeys.adminUser, payload.userId]);
    },
  });
};

export const useAdminSetAccountTypeMutation = (): UseMutationResult<
  t.TAdminSetAccountTypeResponse,
  unknown,
  t.TAdminSetAccountTypeRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.adminSetAccountType(payload), {
    onSuccess: (_data, payload) => {
      queryClient.invalidateQueries([QueryKeys.adminUsers]);
      queryClient.invalidateQueries([QueryKeys.adminUser, payload.userId]);
    },
  });
};

export const useAdminRevokeUserSessionsMutation = (): UseMutationResult<
  t.TAdminRevokeSessionsResponse,
  unknown,
  string,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((userId: string) => dataService.adminRevokeUserSessions(userId), {
    onSuccess: (_data, userId) => {
      queryClient.invalidateQueries([QueryKeys.adminUsers]);
      queryClient.invalidateQueries([QueryKeys.adminUser, userId]);
    },
  });
};

export const useAdminResetUserTwoFactorMutation = (): UseMutationResult<
  t.TAdminResetTwoFactorResponse,
  unknown,
  string,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((userId: string) => dataService.adminResetUserTwoFactor(userId), {
    onSuccess: (_data, userId) => {
      queryClient.invalidateQueries([QueryKeys.adminUsers]);
      queryClient.invalidateQueries([QueryKeys.adminUser, userId]);
    },
  });
};

export const useAdminBanUserMutation = (): UseMutationResult<
  t.TAdminBanUserResponse,
  unknown,
  { userId: string; duration?: number },
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation(
    (payload) => dataService.adminBanUser(payload.userId, { duration: payload.duration }),
    {
      onSuccess: (_data, payload) => {
        queryClient.invalidateQueries([QueryKeys.adminUsers]);
        queryClient.invalidateQueries([QueryKeys.adminUser, payload.userId]);
      },
    },
  );
};

export const useAdminUnbanUserMutation = (): UseMutationResult<
  t.TAdminUnbanUserResponse,
  unknown,
  string,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((userId: string) => dataService.adminUnbanUser(userId), {
    onSuccess: (_data, userId) => {
      queryClient.invalidateQueries([QueryKeys.adminUsers]);
      queryClient.invalidateQueries([QueryKeys.adminUser, userId]);
    },
  });
};

export const useAdminImportEntraGroupsMutation = (): UseMutationResult<
  t.TAdminEntraImportGroupsResponse,
  unknown,
  t.TAdminEntraImportGroupsRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.adminImportEntraGroups(payload), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminEntraPrincipals]);
    },
  });
};

export const useAdminSyncEntraGroupMembersMutation = (): UseMutationResult<
  t.TAdminEntraGroupSyncResponse,
  unknown,
  string,
  unknown
> => {
  return useMutation((groupId: string) => dataService.adminSyncEntraGroupMembers(groupId));
};

// Bulk operation mutations
export const useAdminBulkResetUsageMutation = (): UseMutationResult<
  t.TAdminBulkResult,
  unknown,
  t.TAdminBulkRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.adminBulkResetUsage(payload), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminUsers]);
    },
  });
};

export const useAdminBulkBanUsersMutation = (): UseMutationResult<
  t.TAdminBulkResult,
  unknown,
  t.TAdminBulkBanRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.adminBulkBanUsers(payload), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminUsers]);
    },
  });
};

export const useAdminBulkUnbanUsersMutation = (): UseMutationResult<
  t.TAdminBulkResult,
  unknown,
  t.TAdminBulkRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.adminBulkUnbanUsers(payload), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminUsers]);
    },
  });
};

export const useAdminCreateKnowledgeBaseMutation = (): UseMutationResult<
  t.TAdminKnowledgeBase,
  unknown,
  t.TAdminCreateKnowledgeBaseRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.createAdminKnowledgeBase(payload), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminKnowledgeBases]);
    },
  });
};

export const useAdminUpdateKnowledgeBaseMutation = (): UseMutationResult<
  t.TAdminKnowledgeBase,
  unknown,
  t.TAdminUpdateKnowledgeBaseRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.updateAdminKnowledgeBase(payload), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminKnowledgeBases]);
    },
  });
};

export const useAdminDeleteKnowledgeBaseMutation = (): UseMutationResult<
  t.TAdminDeleteKnowledgeBaseResponse,
  unknown,
  string,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((kbId: string) => dataService.deleteAdminKnowledgeBase(kbId), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminKnowledgeBases]);
    },
  });
};

export const useAdminCreateNotificationMutation = (): UseMutationResult<
  t.TAdminNotificationMutationResponse,
  unknown,
  t.TAdminCreateNotificationRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.createAdminNotification(payload), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminNotifications]);
      queryClient.invalidateQueries([QueryKeys.notifications]);
      queryClient.invalidateQueries([QueryKeys.notificationUnreadCount]);
    },
  });
};

export const useAdminUpdateNotificationMutation = (): UseMutationResult<
  t.TAdminNotificationMutationResponse,
  unknown,
  t.TAdminUpdateNotificationRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.updateAdminNotification(payload), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminNotifications]);
      queryClient.invalidateQueries([QueryKeys.notifications]);
      queryClient.invalidateQueries([QueryKeys.notificationUnreadCount]);
    },
  });
};

export const useAdminUpdateAgentMutation = (): UseMutationResult<
  t.TAdminAgentSummary,
  unknown,
  { agentId: string; payload: t.TAdminAgentUpdateRequest },
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation(({ agentId, payload }) => dataService.updateAdminAgent(agentId, payload), {
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries([QueryKeys.adminAgents]);
      queryClient.invalidateQueries([QueryKeys.adminAgent, variables.agentId]);
      queryClient.invalidateQueries([QueryKeys.adminAgentSensitiveDetails, variables.agentId]);
      queryClient.invalidateQueries([QueryKeys.adminAgentModelUsage]);
      queryClient.invalidateQueries([QueryKeys.agents]);
      queryClient.invalidateQueries([QueryKeys.sidebarAgents]);
      queryClient.invalidateQueries([QueryKeys.marketplaceAgents]);
    },
  });
};

export const useAdminUpdateAgentGovernanceMutation = (): UseMutationResult<
  t.TAdminAgentSummary,
  unknown,
  { agentId: string; payload: t.TAdminAgentGovernanceUpdateRequest },
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation(
    ({ agentId, payload }) => dataService.updateAdminAgentGovernance(agentId, payload),
    {
      onSuccess: (_data, variables) => {
        queryClient.invalidateQueries([QueryKeys.adminAgents]);
        queryClient.invalidateQueries([QueryKeys.adminAgent, variables.agentId]);
        queryClient.invalidateQueries([QueryKeys.adminAgentSensitiveDetails, variables.agentId]);
        queryClient.invalidateQueries([QueryKeys.agentCategories]);
        queryClient.invalidateQueries([QueryKeys.marketplaceAgents]);
        queryClient.invalidateQueries([QueryKeys.agents]);
        queryClient.invalidateQueries([QueryKeys.sidebarAgents]);
      },
    },
  );
};

export const useAdminBulkMigrateAgentModelsMutation = (): UseMutationResult<
  t.TAdminAgentBulkModelMigrationResult,
  unknown,
  t.TAdminAgentBulkModelMigrationRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.bulkMigrateAdminAgentModels(payload), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminAgents]);
      queryClient.invalidateQueries([QueryKeys.adminAgent]);
      queryClient.invalidateQueries([QueryKeys.adminAgentSensitiveDetails]);
      queryClient.invalidateQueries([QueryKeys.adminAgentModelUsage]);
      queryClient.invalidateQueries([QueryKeys.agents]);
      queryClient.invalidateQueries([QueryKeys.sidebarAgents]);
      queryClient.invalidateQueries([QueryKeys.marketplaceAgents]);
      queryClient.invalidateQueries([QueryKeys.notifications]);
      queryClient.invalidateQueries([QueryKeys.notificationUnreadCount]);
    },
  });
};

export const useAdminTransferAgentOwnershipMutation = (): UseMutationResult<
  t.TAdminAgentSummary,
  unknown,
  { agentId: string; ownerId: string },
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation(
    ({ agentId, ownerId }) => dataService.transferAdminAgentOwnership(agentId, { ownerId }),
    {
      onSuccess: (_data, variables) => {
        queryClient.invalidateQueries([QueryKeys.adminAgents]);
        queryClient.invalidateQueries([QueryKeys.adminAgent, variables.agentId]);
        queryClient.invalidateQueries([QueryKeys.adminAgentSensitiveDetails, variables.agentId]);
        queryClient.invalidateQueries([QueryKeys.agents]);
        queryClient.invalidateQueries([QueryKeys.sidebarAgents]);
      },
    },
  );
};

export const useAdminRestoreAgentMutation = (): UseMutationResult<
  t.TAdminAgentSummary,
  unknown,
  string,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((agentId) => dataService.restoreAdminAgent(agentId), {
    onSuccess: (_data, agentId) => {
      queryClient.invalidateQueries([QueryKeys.adminAgents]);
      queryClient.invalidateQueries([QueryKeys.adminAgent, agentId]);
      queryClient.invalidateQueries([QueryKeys.adminAgentSensitiveDetails, agentId]);
      queryClient.invalidateQueries([QueryKeys.agents]);
      queryClient.invalidateQueries([QueryKeys.sidebarAgents]);
      queryClient.invalidateQueries([QueryKeys.marketplaceAgents]);
      queryClient.invalidateQueries([QueryKeys.resourcePermissions]);
    },
  });
};

export const useAdminUpdateAgentCategoryMutation = (): UseMutationResult<
  t.TCategory,
  unknown,
  { categoryValue: string; payload: t.TAdminAgentCategoryUpdateRequest },
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation(
    ({ categoryValue, payload }) => dataService.updateAdminAgentCategory(categoryValue, payload),
    {
      onSuccess: () => {
        queryClient.invalidateQueries([QueryKeys.adminAgentCategories]);
        queryClient.invalidateQueries([QueryKeys.agentCategories]);
      },
    },
  );
};

export const useAdminCreateAgentCategoryMutation = (): UseMutationResult<
  t.TCategory,
  unknown,
  t.TAdminAgentCategoryCreateRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.createAdminAgentCategory(payload), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminAgentCategories]);
      queryClient.invalidateQueries([QueryKeys.agentCategories]);
    },
  });
};

export const useAdminPublishNotificationMutation = (): UseMutationResult<
  t.TAdminNotificationStatusResponse,
  unknown,
  string,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation(
    (notificationId: string) => dataService.publishAdminNotification(notificationId),
    {
      onSuccess: () => {
        queryClient.invalidateQueries([QueryKeys.adminNotifications]);
        queryClient.invalidateQueries([QueryKeys.notifications]);
        queryClient.invalidateQueries([QueryKeys.notificationUnreadCount]);
      },
    },
  );
};

export const useAdminArchiveNotificationMutation = (): UseMutationResult<
  t.TAdminNotificationStatusResponse,
  unknown,
  string,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation(
    (notificationId: string) => dataService.archiveAdminNotification(notificationId),
    {
      onSuccess: () => {
        queryClient.invalidateQueries([QueryKeys.adminNotifications]);
        queryClient.invalidateQueries([QueryKeys.notifications]);
        queryClient.invalidateQueries([QueryKeys.notificationUnreadCount]);
      },
    },
  );
};

export const useAdminUpsertKnowledgeBaseDisplayNameMutation = useAdminUpdateKnowledgeBaseMutation;

export const useAdminCreateModelMetadataMutation = (): UseMutationResult<
  t.TModelMetadataResponse['modelMetadata'][number],
  unknown,
  t.TAdminCreateModelMetadataRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.createAdminModelMetadata(payload), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminModelMetadata]);
      queryClient.invalidateQueries([QueryKeys.modelMetadata]);
    },
  });
};

export const useAdminUpdateModelMetadataMutation = (): UseMutationResult<
  t.TModelMetadataResponse['modelMetadata'][number],
  unknown,
  t.TAdminUpdateModelMetadataRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.updateAdminModelMetadata(payload), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminModelMetadata]);
      queryClient.invalidateQueries([QueryKeys.modelMetadata]);
    },
  });
};

export const useAdminDeleteModelMetadataMutation = (): UseMutationResult<
  t.TAdminDeleteModelMetadataResponse,
  unknown,
  string,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((modelKey: string) => dataService.deleteAdminModelMetadata(modelKey), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminModelMetadata]);
      queryClient.invalidateQueries([QueryKeys.modelMetadata]);
    },
  });
};

export const useAdminUpdateModelBillingMutation = (): UseMutationResult<
  t.TAdminModelBillingResponse,
  unknown,
  t.TAdminUpdateModelBillingRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.updateAdminModelBilling(payload), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminModelBilling]);
    },
  });
};

const invalidateModelPolicyQueries = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.adminModelPolicyState]);
  queryClient.invalidateQueries([QueryKeys.adminModelPolicyHistory]);
};

export const invalidatePublishedModelPolicyQueries = (
  queryClient: ReturnType<typeof useQueryClient>,
) => {
  invalidateModelPolicyQueries(queryClient);
  queryClient.invalidateQueries([QueryKeys.startupConfig]);
  // Reviewer eligibility follows the published policy's allowed models.
  queryClient.invalidateQueries([QueryKeys.adminGuardrailReviewerModels]);
};

export const useAdminValidateModelPolicyMutation = (): UseMutationResult<
  t.ModelPolicyValidationResponse,
  Error,
  t.ModelPolicyValidationRequest,
  unknown
> => useMutation((payload) => dataService.validateAdminModelPolicyDraft(payload));

export const useAdminSaveModelPolicyDraftMutation = (): UseMutationResult<
  t.ModelPolicyDraftResponse,
  Error,
  t.ModelPolicyDraftSaveRequest,
  unknown
> => {
  const queryClient = useQueryClient();
  return useMutation((payload) => dataService.saveAdminModelPolicyDraft(payload), {
    onSuccess: (response) => {
      queryClient.setQueryData<t.ModelPolicyStateResponse | undefined>(
        [QueryKeys.adminModelPolicyState],
        (current) => ({ draft: response.policy, published: current?.published ?? null }),
      );
      invalidateModelPolicyQueries(queryClient);
    },
  });
};

export const useAdminDiscardModelPolicyDraftMutation = (): UseMutationResult<
  t.ModelPolicyDiscardDraftResponse,
  Error,
  t.ModelPolicyDiscardDraftRequest,
  unknown
> => {
  const queryClient = useQueryClient();
  return useMutation((payload) => dataService.discardAdminModelPolicyDraft(payload), {
    onSuccess: () => {
      queryClient.setQueryData<t.ModelPolicyStateResponse | undefined>(
        [QueryKeys.adminModelPolicyState],
        (current) => ({ draft: null, published: current?.published ?? null }),
      );
      invalidateModelPolicyQueries(queryClient);
    },
  });
};

export const useAdminPublishModelPolicyMutation = (): UseMutationResult<
  t.ModelPolicyPublishResponse,
  Error,
  t.ModelPolicyPublishRequest,
  unknown
> => {
  const queryClient = useQueryClient();
  return useMutation((payload) => dataService.publishAdminModelPolicy(payload), {
    onSuccess: (response) => {
      queryClient.setQueryData<t.ModelPolicyStateResponse>([QueryKeys.adminModelPolicyState], {
        draft: null,
        published: response.policy,
      });
      invalidatePublishedModelPolicyQueries(queryClient);
    },
  });
};

export const useAdminRollbackModelPolicyMutation = (): UseMutationResult<
  t.ModelPolicyRollbackResponse,
  Error,
  t.ModelPolicyRollbackRequest,
  unknown
> => {
  const queryClient = useQueryClient();
  return useMutation((payload) => dataService.rollbackAdminModelPolicy(payload), {
    onSuccess: (response) => {
      queryClient.setQueryData<t.ModelPolicyStateResponse>([QueryKeys.adminModelPolicyState], {
        draft: null,
        published: response.policy,
      });
      invalidatePublishedModelPolicyQueries(queryClient);
    },
  });
};

const invalidateFinOpsPolicyQueries = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries([QueryKeys.adminFinOpsPolicyState]);
  queryClient.invalidateQueries([QueryKeys.adminFinOpsPolicyHistory]);
  queryClient.invalidateQueries([QueryKeys.adminFinOpsOverview]);
};

export const useAdminValidateFinOpsPolicyMutation = (): UseMutationResult<
  t.FinOpsPolicyValidationResponse,
  Error,
  t.FinOpsPolicyValidationRequest,
  unknown
> => useMutation((payload) => dataService.validateAdminFinOpsPolicyDraft(payload));

export const useAdminSaveFinOpsPolicyDraftMutation = (): UseMutationResult<
  t.FinOpsPolicyDraftResponse,
  Error,
  t.FinOpsPolicyDraftSaveRequest,
  unknown
> => {
  const queryClient = useQueryClient();
  return useMutation((payload) => dataService.saveAdminFinOpsPolicyDraft(payload), {
    onSuccess: (response) => {
      queryClient.setQueryData<t.FinOpsPolicyStateResponse | undefined>(
        [QueryKeys.adminFinOpsPolicyState],
        (current) => ({ draft: response.policy, published: current?.published ?? null }),
      );
      invalidateFinOpsPolicyQueries(queryClient);
    },
  });
};

export const useAdminDiscardFinOpsPolicyDraftMutation = (): UseMutationResult<
  t.FinOpsPolicyDiscardDraftResponse,
  Error,
  t.FinOpsPolicyDiscardDraftRequest,
  unknown
> => {
  const queryClient = useQueryClient();
  return useMutation((payload) => dataService.discardAdminFinOpsPolicyDraft(payload), {
    onSuccess: () => {
      queryClient.setQueryData<t.FinOpsPolicyStateResponse | undefined>(
        [QueryKeys.adminFinOpsPolicyState],
        (current) => ({ draft: null, published: current?.published ?? null }),
      );
      invalidateFinOpsPolicyQueries(queryClient);
    },
  });
};

export const useAdminPublishFinOpsPolicyMutation = (): UseMutationResult<
  t.FinOpsPolicyPublishResponse,
  Error,
  t.FinOpsPolicyPublishRequest,
  unknown
> => {
  const queryClient = useQueryClient();
  return useMutation((payload) => dataService.publishAdminFinOpsPolicy(payload), {
    onSuccess: (response) => {
      queryClient.setQueryData<t.FinOpsPolicyStateResponse>([QueryKeys.adminFinOpsPolicyState], {
        draft: null,
        published: response.policy,
      });
      invalidateFinOpsPolicyQueries(queryClient);
    },
  });
};

export const useAdminRollbackFinOpsPolicyMutation = (): UseMutationResult<
  t.FinOpsPolicyRollbackResponse,
  Error,
  t.FinOpsPolicyRollbackRequest,
  unknown
> => {
  const queryClient = useQueryClient();
  return useMutation((payload) => dataService.rollbackAdminFinOpsPolicy(payload), {
    onSuccess: (response) => {
      queryClient.setQueryData<t.FinOpsPolicyStateResponse>([QueryKeys.adminFinOpsPolicyState], {
        draft: null,
        published: response.policy,
      });
      invalidateFinOpsPolicyQueries(queryClient);
    },
  });
};

export const useAdminUpdateRetentionPolicyMutation = (): UseMutationResult<
  t.TAdminRetentionPolicyResponse,
  unknown,
  t.TAdminUpdateRetentionPolicyRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.updateAdminRetentionPolicy(payload), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.adminRetentionPolicy]);
      queryClient.invalidateQueries([QueryKeys.adminOverview]);
      queryClient.invalidateQueries([QueryKeys.startupConfig]);
    },
  });
};

export const useAdminUpdateProtectedBMutation = (): UseMutationResult<
  t.TAdminClassificationPoliciesResponse,
  unknown,
  t.TAdminUpdateClassificationPoliciesRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.updateAdminProtectedB(payload), {
    onSuccess: (data) => {
      queryClient.setQueryData([QueryKeys.adminProtectedB], data);
      syncStartupClassificationPolicies(queryClient, data);
      queryClient.invalidateQueries([QueryKeys.adminProtectedB]);
      // Enabling or disabling a classification changes which reviewer models are eligible.
      queryClient.invalidateQueries([QueryKeys.adminGuardrailReviewerModels]);
      queryClient.invalidateQueries([QueryKeys.startupConfig]);
      queryClient.refetchQueries({
        queryKey: [QueryKeys.startupConfig],
      });
    },
  });
};

export const useAdminUpdateContentSafetyThresholdsMutation = (): UseMutationResult<
  t.TAdminContentSafetyThresholdsResponse,
  unknown,
  t.TAdminUpdateContentSafetyThresholdsRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.updateAdminContentSafetyThresholds(payload), {
    // The PUT returns the same full response as the GET (values, version and attribution), so
    // caching it avoids a second request that would keep Save disabled and delay focus.
    onSuccess: (data) => {
      queryClient.setQueryData([QueryKeys.adminContentSafetyThresholds], data);
    },
  });
};

export const useAdminUpdateGuardrailsEnablementMutation = (): UseMutationResult<
  t.TAdminGuardrailsEnablementResponse,
  unknown,
  t.TAdminUpdateGuardrailsEnablementRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.updateAdminGuardrailsEnablement(payload), {
    // The PUT returns the same full response as the GET (switches, version and attribution).
    onSuccess: (data) => {
      queryClient.setQueryData([QueryKeys.adminGuardrailsEnablement], data);
    },
  });
};

export const useAdminUpdateGuardrailReviewerModelsMutation = (): UseMutationResult<
  t.TAdminGuardrailReviewerModelsResponse,
  unknown,
  t.TAdminUpdateGuardrailReviewerModelsRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.updateAdminGuardrailReviewerModels(payload), {
    // The PUT returns the same full response as the GET (choices, options and attribution).
    onSuccess: (data) => {
      if (data.catalogueAvailable) {
        queryClient.setQueryData([QueryKeys.adminGuardrailReviewerModels], data);
        return;
      }
      // Eligibility was not read (None for both, or a removal during a Nova outage): keep the
      // eligibility already shown, then re-read it.
      queryClient.setQueryData<t.TAdminGuardrailReviewerModelsResponse>(
        [QueryKeys.adminGuardrailReviewerModels],
        (current) =>
          current
            ? { ...data, options: current.options, catalogueAvailable: current.catalogueAvailable }
            : data,
      );
      queryClient.invalidateQueries([QueryKeys.adminGuardrailReviewerModels]);
    },
  });
};

export const useAdminUpdateJailbreakPolicyMutation = (): UseMutationResult<
  t.TAdminJailbreakPolicyResponse,
  unknown,
  t.TAdminUpdateJailbreakPolicyRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.updateAdminJailbreakPolicy(payload), {
    // The PUT returns the same full response as the GET (levels, version and attribution).
    onSuccess: (data) => {
      queryClient.setQueryData([QueryKeys.adminJailbreakPolicy], data);
    },
  });
};

export const useAdminUpdateWebServicesMutation = (): UseMutationResult<
  t.TAdminWebServicesResponse,
  unknown,
  t.TAdminUpdateWebServicesRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((payload) => dataService.updateAdminWebServices(payload), {
    onSuccess: (data) => {
      queryClient.setQueryData([QueryKeys.adminWebServices], data);
      queryClient.setQueryData<t.TStartupConfig | undefined>(
        [QueryKeys.startupConfig],
        (current) =>
          current == null
            ? current
            : {
                ...current,
                deepResearch: {
                  ...(current.deepResearch ?? {}),
                  enabled: data.deepResearch.enabled,
                  defaultSearchProvider: data.deepResearch.defaultSearchProvider,
                  defaultMode: data.deepResearch.defaultMode,
                  defaultReportDepth: data.deepResearch.defaultReportDepth,
                  sourceProfile: data.deepResearch.sourceProfile,
                  allowedDomains: data.deepResearch.allowedDomains,
                  blockedDomains: data.deepResearch.blockedDomains,
                  qualityPreset: data.deepResearch.qualityPreset,
                  maxSearchQueries: data.deepResearch.maxSearchQueries,
                  searchResultsPerQuery: data.deepResearch.searchResultsPerQuery,
                  maxCandidateSources: data.deepResearch.maxCandidateSources,
                  maxFinalSources: data.deepResearch.maxFinalSources,
                  requestTimeoutMs: data.deepResearch.requestTimeoutMs,
                  azureWebSearchEnabled: data.status.azureWebSearchAllowed,
                  azureDeepResearchEnabled: data.status.azureDeepResearchAllowed,
                  azureDeepResearchConfigured: data.status.azureDeepResearchConfigured,
                  azureDeepResearchDeploymentName: data.status.azureDeepResearchDeploymentName,
                  azureDeepResearchDeploymentConfigured:
                    data.status.azureDeepResearchDeploymentConfigured,
                },
                codeInterpreter: undefined,
                protectedBResearch: {
                  ...(current.protectedBResearch ?? {}),
                  enabled: data.protectedBResearch.enabled,
                  azureResponsesConfigured: data.status.azureDeepResearchAllowed,
                },
                ...(current.interface
                  ? {
                      interface: {
                        ...current.interface,
                        runCode: false,
                        webSearch: data.webSearch.enabled,
                        deepResearch: data.deepResearch.enabled,
                        protectedBResearch: data.protectedBResearch.enabled,
                      },
                    }
                  : {}),
                ...(current.webSearch
                  ? {
                      webSearch: {
                        ...current.webSearch,
                        searchProvider: data.webSearch.searchProvider as t.SearchProviders,
                        defaultMode: data.webSearch.defaultMode,
                        sourceProfile: data.webSearch.sourceProfile,
                        allowedDomains: data.webSearch.allowedDomains,
                        blockedDomains: data.webSearch.blockedDomains,
                        providerFallbackEnabled: data.webSearch.providerFallbackEnabled,
                      },
                    }
                  : {}),
              },
      );
      queryClient.invalidateQueries([QueryKeys.adminWebServices]);
      queryClient.invalidateQueries([QueryKeys.startupConfig]);
      queryClient.refetchQueries({
        queryKey: [QueryKeys.startupConfig],
        exact: true,
      });
    },
  });
};

export function useAdminUpdateCommandCenterMutation() {
  const queryClient = useQueryClient();
  return useMutation<CommandCenterSettings, Error, CommandCenterSettings>(
    [MutationKeys.updateAdminCommandCenter],
    dataService.updateAdminCommandCenter,
    {
      onSuccess: (data) => {
        queryClient.setQueryData([QueryKeys.adminCommandCenter], data);
        queryClient.invalidateQueries([QueryKeys.adminCommandCenter]);
      },
    },
  );
}

export function useSendAdminEmailMutation(): UseMutationResult<
  TAdminEmailMutationResponse,
  unknown,
  TAdminEmailSendRequest
> {
  const queryClient = useQueryClient();
  return useMutation<TAdminEmailMutationResponse, unknown, TAdminEmailSendRequest>(
    [MutationKeys.sendAdminEmail],
    dataService.sendAdminEmail,
    {
      onSuccess: () => {
        queryClient.invalidateQueries([QueryKeys.adminEmails]);
      },
    },
  );
}

export function useUpdateAdminUsageEmailMutation() {
  const queryClient = useQueryClient();
  return useMutation(dataService.updateAdminUsageEmail, {
    onSuccess: (data) => {
      queryClient.setQueryData([QueryKeys.adminUsageEmail], data);
    },
  });
}

export function useSendAdminTestEmailMutation(): UseMutationResult<
  TAdminEmailTestResponse,
  unknown,
  TAdminEmailTestRequest
> {
  return useMutation<TAdminEmailTestResponse, unknown, TAdminEmailTestRequest>(
    [MutationKeys.sendAdminTestEmail],
    dataService.sendAdminTestEmail,
  );
}

export function useCancelAdminEmailMutation(): UseMutationResult<
  TAdminEmailMutationResponse,
  unknown,
  string
> {
  const queryClient = useQueryClient();
  return useMutation<TAdminEmailMutationResponse, unknown, string>(
    [MutationKeys.cancelAdminEmail],
    dataService.cancelAdminEmail,
    {
      onSuccess: () => {
        queryClient.invalidateQueries([QueryKeys.adminEmails]);
        queryClient.invalidateQueries([QueryKeys.adminEmail]);
      },
    },
  );
}

export function useDeleteNotificationMediaMutation() {
  const queryClient = useQueryClient();
  return useMutation(
    ({ notificationId, fileId }: { notificationId: string; fileId: string }) =>
      dataService.deleteNotificationMedia(notificationId, fileId),
    {
      onSuccess: () => {
        queryClient.invalidateQueries([QueryKeys.adminNotifications]);
      },
    },
  );
}

export function useUploadNotificationMediaMutation() {
  const queryClient = useQueryClient();
  return useMutation(
    ({
      notificationId,
      file,
      signal,
      onProgress,
    }: {
      notificationId: string;
      file: File;
      signal: AbortSignal;
      onProgress: (percentage: number) => void;
    }) => {
      const data = new FormData();
      data.append('file', file);
      return dataService.uploadNotificationMedia(notificationId, data, signal, onProgress);
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries([QueryKeys.adminNotifications]);
      },
    },
  );
}
