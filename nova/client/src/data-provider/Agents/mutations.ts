import { useMutation, useQueryClient } from '@tanstack/react-query';
import { dataService, MutationKeys, PermissionBits, QueryKeys } from 'librechat-data-provider';
import type * as t from 'librechat-data-provider';
import type { InfiniteData, QueryClient, UseMutationResult } from '@tanstack/react-query';

/**
 * AGENTS
 */
export const SIDEBAR_AGENT_LIMIT = 50;
const AGENT_USAGE_DEDUPE_MS = 1000;
export const allAgentViewAndEditQueryKeys: t.AgentListParams[] = [
  { requiredPermission: PermissionBits.VIEW },
  { requiredPermission: PermissionBits.EDIT },
];
const recentAgentUsageRequests = new Map<string, number>();

function cacheCreatedAgents(queryClient: QueryClient, agents: t.Agent[]) {
  allAgentViewAndEditQueryKeys.forEach((key) => {
    const listResponse = queryClient.getQueryData<t.AgentListResponse>([QueryKeys.agents, key]);
    if (!listResponse) {
      return;
    }
    const createdIds = new Set(agents.map((agent) => agent.id));
    queryClient.setQueryData<t.AgentListResponse>([QueryKeys.agents, key], {
      ...listResponse,
      data: [...agents, ...listResponse.data.filter((agent) => !createdIds.has(agent.id))],
    });
  });

  const lastUsedAt = new Date().toISOString();
  agents.forEach((agent) =>
    upsertSidebarAgent(queryClient, agent, {
      canEdit: true,
      ownershipRank: 0,
      lastUsedAt,
    }),
  );
  invalidateAgentMarketplaceQueries(queryClient);
}

const getSidebarAgentTimestamp = (agent: t.SidebarAgent) =>
  agent.lastUsedAt ? new Date(agent.lastUsedAt).getTime() : 0;

const isSidebarLaunchable = (
  agent: Pick<t.Agent, 'governance'> | Pick<t.SidebarAgent, 'governance'>,
) => agent.governance?.status !== 'archived' && agent.governance?.status !== 'disabled';

const sortSidebarAgents = (agents: t.SidebarAgent[]) =>
  [...agents].sort((a, b) => {
    const ownershipDiff = a.ownershipRank - b.ownershipRank;
    if (ownershipDiff !== 0) {
      return ownershipDiff;
    }

    const timeDiff = getSidebarAgentTimestamp(b) - getSidebarAgentTimestamp(a);
    if (timeDiff !== 0) {
      return timeDiff;
    }

    const editDiff = Number(b.canEdit) - Number(a.canEdit);
    if (editDiff !== 0) {
      return editDiff;
    }

    return a.id.localeCompare(b.id);
  });

const toSidebarAgent = (
  agent: t.Agent | t.SidebarAgent,
  options: { canEdit: boolean; lastUsedAt?: string | Date | null; ownershipRank?: number },
): t.SidebarAgent => {
  let derivedOwnershipRank = options.ownershipRank;
  if (derivedOwnershipRank == null) {
    if ('ownershipRank' in agent) {
      derivedOwnershipRank = agent.ownershipRank;
    } else if (options.canEdit) {
      derivedOwnershipRank = 1;
    } else {
      derivedOwnershipRank = 2;
    }
  }

  return {
    _id: agent._id,
    id: agent.id,
    name: agent.name,
    name_en: agent.name_en,
    name_fr: agent.name_fr,
    avatar: agent.avatar,
    visualMode: agent.visualMode,
    iconKey: agent.iconKey,
    category: agent.category,
    dataClassification: agent.dataClassification,
    governance: agent.governance,
    visibility: agent.visibility,
    ownershipRank: derivedOwnershipRank,
    canEdit: options.canEdit,
    canUse: true,
    lastUsedAt: options.lastUsedAt ?? null,
  };
};

const upsertSidebarAgent = (
  queryClient: QueryClient,
  agent: t.Agent | t.SidebarAgent,
  options: { canEdit?: boolean; lastUsedAt?: string | Date | null; ownershipRank?: number } = {},
) => {
  if (!isSidebarLaunchable(agent)) {
    removeSidebarAgent(queryClient, agent.id);
    return;
  }

  const sidebarResponse = queryClient.getQueryData<t.SidebarAgentsResponse>([
    QueryKeys.sidebarAgents,
  ]);
  if (!sidebarResponse) {
    queryClient.setQueryData<t.SidebarAgentsResponse>([QueryKeys.sidebarAgents], {
      object: 'list',
      data: [
        toSidebarAgent(agent, {
          canEdit: options.canEdit ?? false,
          lastUsedAt: options.lastUsedAt ?? null,
          ownershipRank: options.ownershipRank,
        }),
      ],
    });
    return;
  }

  const existing = sidebarResponse.data.find((entry) => entry.id === agent.id);
  const nextAgent = toSidebarAgent(agent, {
    canEdit: options.canEdit ?? existing?.canEdit ?? false,
    lastUsedAt: options.lastUsedAt ?? existing?.lastUsedAt ?? null,
    ownershipRank: options.ownershipRank ?? existing?.ownershipRank,
  });

  const nextData = sortSidebarAgents([
    nextAgent,
    ...sidebarResponse.data.filter((entry) => entry.id !== agent.id),
  ]).slice(0, SIDEBAR_AGENT_LIMIT);

  queryClient.setQueryData<t.SidebarAgentsResponse>([QueryKeys.sidebarAgents], {
    ...sidebarResponse,
    data: nextData,
  });
};

const removeSidebarAgent = (queryClient: QueryClient, agentId: string) => {
  const sidebarResponse = queryClient.getQueryData<t.SidebarAgentsResponse>([
    QueryKeys.sidebarAgents,
  ]);
  if (!sidebarResponse) {
    return;
  }

  queryClient.setQueryData<t.SidebarAgentsResponse>([QueryKeys.sidebarAgents], {
    ...sidebarResponse,
    data: sidebarResponse.data.filter((agent) => agent.id !== agentId),
  });
};

const pruneAgentFromListResponse = (
  response: t.AgentListResponse,
  agentId: string,
): t.AgentListResponse => ({
  ...response,
  data: response.data.filter((agent) => agent.id !== agentId),
});

const replaceAgentInListResponse = (
  response: t.AgentListResponse,
  updatedAgent: t.Agent,
): t.AgentListResponse => {
  let changed = false;
  const data = response.data.map((agent) => {
    if (agent.id !== updatedAgent.id) {
      return agent;
    }

    changed = true;
    return updatedAgent;
  });

  return changed ? { ...response, data } : response;
};

export const updateAgentListCache = (queryClient: QueryClient, updatedAgent: t.Agent) => {
  queryClient.setQueriesData<t.AgentListResponse | undefined>([QueryKeys.agents], (data) => {
    if (!data) {
      return data;
    }
    return replaceAgentInListResponse(data, updatedAgent);
  });
};

const removeAgentFromListCache = (queryClient: QueryClient, agentId: string) => {
  queryClient.setQueriesData<t.AgentListResponse | undefined>([QueryKeys.agents], (data) => {
    if (!data) {
      return data;
    }
    return pruneAgentFromListResponse(data, agentId);
  });
};

/**
 * Removes a deleted agent from every cached marketplace query (both the infinite
 * `[marketplaceAgents, params]` lists and the paged `[marketplaceAgents, 'page', params]`
 * variants). The marketplace query is configured with `refetchOnMount: false` and a
 * 2-minute `staleTime`, and deletion happens from the full-page builder route while the
 * list is unmounted — so `invalidateQueries` (which only refetches *active* queries) does
 * not refresh it, and the stale cache is re-shown on navigation back until a hard refresh.
 * Pruning the cache directly keeps the grid correct regardless of mount/refetch timing.
 */
export const removeAgentFromMarketplaceCache = (queryClient: QueryClient, agentId: string) => {
  queryClient.setQueriesData<t.AgentListResponse | InfiniteData<t.AgentListResponse> | undefined>(
    [QueryKeys.marketplaceAgents],
    (data) => {
      if (!data) {
        return data;
      }
      if ('pages' in data) {
        return {
          ...data,
          pages: data.pages.map((page) => pruneAgentFromListResponse(page, agentId)),
        };
      }
      return pruneAgentFromListResponse(data, agentId);
    },
  );
};

const updateMarketplaceAgentQueries = (queryClient: QueryClient, updatedAgent: t.Agent) => {
  queryClient
    .getQueryCache()
    .findAll([QueryKeys.marketplaceAgents])
    .forEach((query) => {
      queryClient.setQueryData<t.AgentListResponse | InfiniteData<t.AgentListResponse>>(
        query.queryKey,
        (cached) => {
          if (!cached) {
            return cached;
          }

          if ('pages' in cached) {
            let changed = false;
            const pages = cached.pages.map((page) => {
              const nextPage = replaceAgentInListResponse(page, updatedAgent);
              changed ||= nextPage !== page;
              return nextPage;
            });

            return changed ? { ...cached, pages } : cached;
          }

          return replaceAgentInListResponse(cached, updatedAgent);
        },
      );
    });
};

/**
 * Create a new agent
 */
export const useCreateAgentMutation = (
  options?: t.CreateAgentMutationOptions,
): UseMutationResult<t.Agent, Error, t.AgentCreateParams> => {
  const queryClient = useQueryClient();
  return useMutation((newAgentData: t.AgentCreateParams) => dataService.createAgent(newAgentData), {
    onMutate: (variables) => options?.onMutate?.(variables),
    onError: (error, variables, context) => options?.onError?.(error, variables, context),
    onSuccess: (newAgent, variables, context) => {
      cacheCreatedAgents(queryClient, [newAgent]);
      return options?.onSuccess?.(newAgent, variables, context);
    },
  });
};

export const useResolveAgentDraftBundleMutation = (): UseMutationResult<
  t.AgentBuilderDraftResolutionResultV1,
  Error,
  t.AgentDraftBundleV1
> =>
  useMutation([MutationKeys.resolveAgentDraftBundle], (bundle: t.AgentDraftBundleV1) =>
    dataService.resolveAgentDraftBundle(bundle),
  );

export const useSearchAgentBuilderCatalogMutation = (): UseMutationResult<
  t.AgentBuilderCatalogSearchResultV1,
  Error,
  t.AgentBuilderCatalogSearchParams
> =>
  useMutation(
    [MutationKeys.searchAgentBuilderCatalog],
    (params: t.AgentBuilderCatalogSearchParams) => dataService.searchAgentBuilderCatalog(params),
  );

export const useCreateAgentClusterMutation = (): UseMutationResult<
  t.AgentBuilderClusterCreateResponse,
  Error,
  t.AgentDraftBundleV1
> => {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.createAgentCluster],
    (bundle: t.AgentDraftBundleV1) => dataService.createAgentCluster(bundle),
    {
      onSuccess: (result) => cacheCreatedAgents(queryClient, result.agents),
    },
  );
};

/**
 * Hook for updating an agent
 */
export const useUpdateAgentMutation = (
  options?: t.UpdateAgentMutationOptions,
): UseMutationResult<t.Agent, Error, { agent_id: string; data: t.AgentUpdateParams }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ agent_id, data }: { agent_id: string; data: t.AgentUpdateParams }) => {
      return dataService.updateAgent({
        data,
        agent_id,
      });
    },
    {
      onMutate: (variables) => options?.onMutate?.(variables),
      onError: (error, variables, context) => {
        return options?.onError?.(error, variables, context);
      },
      onSuccess: (updatedAgent, variables, context) => {
        updateAgentListCache(queryClient, updatedAgent);
        queryClient.setQueryData<t.Agent>([QueryKeys.agent, variables.agent_id], updatedAgent);
        queryClient.setQueryData<t.Agent>(
          [QueryKeys.agent, variables.agent_id, 'expanded'],
          updatedAgent,
        );
        updateMarketplaceAgentQueries(queryClient, updatedAgent);
        upsertSidebarAgent(queryClient, updatedAgent);
        invalidateAgentMarketplaceQueries(queryClient);

        return options?.onSuccess?.(updatedAgent, variables, context);
      },
    },
  );
};

export const useTranslateAgentMetadataMutation = (
  options?: t.TranslateAgentMetadataMutationOptions,
): UseMutationResult<
  t.AgentMetadataTranslationResponse,
  Error,
  t.AgentMetadataTranslationRequest
> => {
  return useMutation(
    [MutationKeys.translateAgentMetadata],
    (payload: t.AgentMetadataTranslationRequest) => dataService.translateAgentMetadata(payload),
    {
      onMutate: (variables) => options?.onMutate?.(variables),
      onError: (error, variables, context) => options?.onError?.(error, variables, context),
      onSuccess: (data, variables, context) => options?.onSuccess?.(data, variables, context),
      onSettled: (data, error, variables, context) =>
        options?.onSettled?.(data, error, variables, context),
    },
  );
};

/**
 * Hook for deleting an agent
 */
export const useDeleteAgentMutation = (
  options?: t.DeleteAgentMutationOptions,
): UseMutationResult<void, Error, t.DeleteAgentBody> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ agent_id, confirmationName }: t.DeleteAgentBody) => {
      return dataService.deleteAgent({ agent_id, confirmationName });
    },
    {
      onMutate: (variables) => options?.onMutate?.(variables),
      onError: (error, variables, context) => options?.onError?.(error, variables, context),
      onSuccess: (_data, variables, context) => {
        const data = ((keys: t.AgentListParams[]) => {
          let data: t.Agent[] = [];
          keys.forEach((key) => {
            const listRes = queryClient.getQueryData<t.AgentListResponse>([QueryKeys.agents, key]);

            if (!listRes) {
              return options?.onSuccess?.(_data, variables, context);
            }

            data = listRes.data.filter((agent) => agent.id !== variables.agent_id);

            queryClient.setQueryData<t.AgentListResponse>([QueryKeys.agents, key], {
              ...listRes,
              data,
            });
          });
          return data;
        })(allAgentViewAndEditQueryKeys);

        queryClient.removeQueries([QueryKeys.agent, variables.agent_id]);
        queryClient.removeQueries([QueryKeys.agent, variables.agent_id, 'expanded']);
        removeSidebarAgent(queryClient, variables.agent_id);
        removeAgentFromListCache(queryClient, variables.agent_id);
        removeAgentFromMarketplaceCache(queryClient, variables.agent_id);
        invalidateAgentMarketplaceQueries(queryClient);

        return options?.onSuccess?.(_data, variables, data);
      },
    },
  );
};

export const useTransferAgentOwnershipMutation = (
  options?: t.TransferAgentOwnershipMutationOptions,
): UseMutationResult<t.Agent, Error, t.TransferAgentOwnershipBody> => {
  const queryClient = useQueryClient();

  return useMutation(
    ({ agent_id, ownerId, confirmationName }: t.TransferAgentOwnershipBody) =>
      dataService.transferAgentOwnership({ agent_id, ownerId, confirmationName }),
    {
      onMutate: (variables) => options?.onMutate?.(variables),
      onError: (error, variables, context) => options?.onError?.(error, variables, context),
      onSuccess: (updatedAgent, variables, context) => {
        queryClient.setQueryData<t.Agent>([QueryKeys.agent, variables.agent_id], updatedAgent);
        queryClient.setQueryData<t.Agent>(
          [QueryKeys.agent, variables.agent_id, 'expanded'],
          updatedAgent,
        );
        queryClient.invalidateQueries([QueryKeys.agents]);
        queryClient.invalidateQueries([QueryKeys.sidebarAgents]);
        queryClient.invalidateQueries([QueryKeys.marketplaceAgents]);
        queryClient.invalidateQueries([QueryKeys.resourcePermissions]);

        return options?.onSuccess?.(updatedAgent, variables, context);
      },
    },
  );
};

/**
 * Hook for duplicating an agent
 */
export const useDuplicateAgentMutation = (
  options?: t.DuplicateAgentMutationOptions,
): UseMutationResult<{ agent: t.Agent; actions: t.Action[] }, Error, t.DuplicateAgentBody> => {
  const queryClient = useQueryClient();

  return useMutation<{ agent: t.Agent; actions: t.Action[] }, Error, t.DuplicateAgentBody>(
    (params: t.DuplicateAgentBody) => dataService.duplicateAgent(params),
    {
      onMutate: options?.onMutate,
      onError: options?.onError,
      onSuccess: ({ agent, actions }, variables, context) => {
        ((keys: t.AgentListParams[]) => {
          keys.forEach((key) => {
            const listRes = queryClient.getQueryData<t.AgentListResponse>([QueryKeys.agents, key]);
            if (listRes) {
              const currentAgents = [agent, ...listRes.data];
              queryClient.setQueryData<t.AgentListResponse>([QueryKeys.agents, key], {
                ...listRes,
                data: currentAgents,
              });
            }
          });
        })(allAgentViewAndEditQueryKeys);

        const existingActions = queryClient.getQueryData<t.Action[]>([QueryKeys.actions]) || [];

        queryClient.setQueryData<t.Action[]>([QueryKeys.actions], existingActions.concat(actions));
        upsertSidebarAgent(queryClient, agent, {
          canEdit: true,
          ownershipRank: 0,
          lastUsedAt: new Date().toISOString(),
        });
        invalidateAgentMarketplaceQueries(queryClient);

        return options?.onSuccess?.({ agent, actions }, variables, context);
      },
    },
  );
};

export const useSubmitAgentForReviewMutation = (): UseMutationResult<t.Agent, Error, string> => {
  const queryClient = useQueryClient();

  return useMutation((agentId: string) => dataService.submitAgentForReview(agentId), {
    onSuccess: (updatedAgent, agentId) => {
      queryClient.invalidateQueries([QueryKeys.agents]);
      queryClient.invalidateQueries([QueryKeys.marketplaceAgents]);
      queryClient.invalidateQueries([QueryKeys.agent, agentId]);
      queryClient.invalidateQueries([QueryKeys.agent, agentId, 'expanded']);
      queryClient.invalidateQueries([QueryKeys.sidebarAgents]);
    },
  });
};

export const useUnpublishAgentMutation = (): UseMutationResult<
  t.Agent,
  Error,
  { agent_id: string; confirmationName: string }
> => {
  const queryClient = useQueryClient();

  return useMutation(
    ({ agent_id, confirmationName }) => dataService.unpublishAgent(agent_id, { confirmationName }),
    {
      onSuccess: (updatedAgent, variables) => {
        queryClient.setQueryData<t.Agent>([QueryKeys.agent, variables.agent_id], updatedAgent);
        queryClient.setQueryData<t.Agent>(
          [QueryKeys.agent, variables.agent_id, 'expanded'],
          updatedAgent,
        );
        queryClient.invalidateQueries([QueryKeys.agents]);
        queryClient.invalidateQueries([QueryKeys.marketplaceAgents]);
        queryClient.invalidateQueries([QueryKeys.resourcePermissions]);
        queryClient.invalidateQueries([QueryKeys.sidebarAgents]);
      },
    },
  );
};

/**
 * Hook for uploading an agent avatar
 */
export const useUploadAgentAvatarMutation = (
  options?: t.UploadAgentAvatarOptions,
): UseMutationResult<
  t.Agent, // response data
  unknown, // error
  t.AgentAvatarVariables, // request
  unknown // context
> => {
  const queryClient = useQueryClient();
  return useMutation<t.Agent, unknown, t.AgentAvatarVariables>({
    mutationKey: [MutationKeys.agentAvatarUpload],
    mutationFn: (variables: t.AgentAvatarVariables) => dataService.uploadAgentAvatar(variables),
    onMutate: (variables) => options?.onMutate?.(variables),
    onError: (error, variables, context) => options?.onError?.(error, variables, context),
    onSuccess: (updatedAgent, variables, context) => {
      ((keys: t.AgentListParams[]) => {
        keys.forEach((key) => {
          const listRes = queryClient.getQueryData<t.AgentListResponse>([QueryKeys.agents, key]);
          if (!listRes) {
            return;
          }

          queryClient.setQueryData<t.AgentListResponse>([QueryKeys.agents, key], {
            ...listRes,
            data: listRes.data.map((agent) => {
              if (agent.id === variables.agent_id) {
                return updatedAgent;
              }
              return agent;
            }),
          });
        });
      })(allAgentViewAndEditQueryKeys);

      queryClient.setQueryData<t.Agent>([QueryKeys.agent, variables.agent_id], updatedAgent);
      queryClient.setQueryData<t.Agent>(
        [QueryKeys.agent, variables.agent_id, 'expanded'],
        updatedAgent,
      );
      upsertSidebarAgent(queryClient, updatedAgent);
      invalidateAgentMarketplaceQueries(queryClient);

      return options?.onSuccess?.(updatedAgent, variables, context);
    },
  });
};

/**
 * Hook for updating Agent Actions
 */
export const useUpdateAgentAction = (
  options?: t.UpdateAgentActionOptions,
): UseMutationResult<
  t.UpdateAgentActionResponse, // response data
  unknown, // error
  t.UpdateAgentActionVariables, // request
  unknown // context
> => {
  const queryClient = useQueryClient();
  return useMutation([MutationKeys.updateAgentAction], {
    mutationFn: (variables: t.UpdateAgentActionVariables) =>
      dataService.updateAgentAction(variables),

    onMutate: (variables) => options?.onMutate?.(variables),
    onError: (error, variables, context) => options?.onError?.(error, variables, context),
    onSuccess: (updateAgentActionResponse, variables, context) => {
      const updatedAgent = updateAgentActionResponse[0];
      ((keys: t.AgentListParams[]) => {
        keys.forEach((key) => {
          const listRes = queryClient.getQueryData<t.AgentListResponse>([QueryKeys.agents, key]);

          if (!listRes) {
            return options?.onSuccess?.(updateAgentActionResponse, variables, context);
          }
          queryClient.setQueryData<t.AgentListResponse>([QueryKeys.agents, key], {
            ...listRes,
            data: listRes.data.map((agent) => {
              if (agent.id === variables.agent_id) {
                return updatedAgent;
              }
              return agent;
            }),
          });
        });
      })(allAgentViewAndEditQueryKeys);

      queryClient.setQueryData<t.Action[]>([QueryKeys.actions], (prev) => {
        if (!prev) {
          return [updateAgentActionResponse[1]];
        }

        if (variables.action_id) {
          return prev.map((action) => {
            if (action.action_id === variables.action_id) {
              return updateAgentActionResponse[1];
            }
            return action;
          });
        }

        return [...prev, updateAgentActionResponse[1]];
      });

      queryClient.setQueryData<t.Agent>([QueryKeys.agent, variables.agent_id], updatedAgent);
      queryClient.setQueryData<t.Agent>(
        [QueryKeys.agent, variables.agent_id, 'expanded'],
        updatedAgent,
      );
      return options?.onSuccess?.(updateAgentActionResponse, variables, context);
    },
  });
};

/**
 * Hook for deleting an Agent Action
 */

export const useDeleteAgentAction = (
  options?: t.DeleteAgentActionOptions,
): UseMutationResult<void, Error, t.DeleteAgentActionVariables, unknown> => {
  const queryClient = useQueryClient();
  return useMutation([MutationKeys.deleteAgentAction], {
    mutationFn: (variables: t.DeleteAgentActionVariables) => {
      return dataService.deleteAgentAction({
        ...variables,
      });
    },

    onMutate: (variables) => options?.onMutate?.(variables),
    onError: (error, variables, context) => options?.onError?.(error, variables, context),
    onSuccess: (_data, variables, context) => {
      let domain: string | undefined = '';
      queryClient.setQueryData<t.Action[]>([QueryKeys.actions], (prev) => {
        return prev?.filter((action) => {
          domain = action.metadata.domain;
          return action.action_id !== variables.action_id;
        });
      });
      ((keys: t.AgentListParams[]) => {
        keys.forEach((key) => {
          queryClient.setQueryData<t.AgentListResponse>([QueryKeys.agents, key], (prev) => {
            if (!prev) {
              return prev;
            }

            return {
              ...prev,
              data: prev.data.map((agent) => {
                if (agent.id === variables.agent_id) {
                  return {
                    ...agent,
                    tools: agent.tools?.filter((tool) => !tool.includes(domain ?? '')),
                  };
                }
                return agent;
              }),
            };
          });
        });
      })(allAgentViewAndEditQueryKeys);
      const updaterFn = (prev) => {
        if (!prev) {
          return prev;
        }

        return {
          ...prev,
          tools: prev.tools?.filter((tool) => !tool.includes(domain ?? '')),
        };
      };
      queryClient.setQueryData<t.Agent>([QueryKeys.agent, variables.agent_id], updaterFn);
      queryClient.setQueryData<t.Agent>(
        [QueryKeys.agent, variables.agent_id, 'expanded'],
        updaterFn,
      );
      return options?.onSuccess?.(_data, variables, context);
    },
  });
};

/**
 * Hook for reverting an agent to a previous version
 */
export const useRevertAgentVersionMutation = (
  options?: t.RevertAgentVersionOptions,
): UseMutationResult<t.Agent, Error, { agent_id: string; version_index: number }> => {
  const queryClient = useQueryClient();
  return useMutation(
    ({ agent_id, version_index }: { agent_id: string; version_index: number }) => {
      return dataService.revertAgentVersion({
        agent_id,
        version_index,
      });
    },
    {
      onMutate: (variables) => options?.onMutate?.(variables),
      onError: (error, variables, context) => options?.onError?.(error, variables, context),
      onSuccess: (revertedAgent, variables, context) => {
        queryClient.setQueryData<t.Agent>([QueryKeys.agent, variables.agent_id], revertedAgent);

        ((keys: t.AgentListParams[]) => {
          keys.forEach((key) => {
            const listRes = queryClient.getQueryData<t.AgentListResponse>([QueryKeys.agents, key]);

            if (listRes) {
              queryClient.setQueryData<t.AgentListResponse>([QueryKeys.agents, key], {
                ...listRes,
                data: listRes.data.map((agent) => {
                  if (agent.id === variables.agent_id) {
                    return revertedAgent;
                  }
                  return agent;
                }),
              });
            }
          });
        })(allAgentViewAndEditQueryKeys);

        upsertSidebarAgent(queryClient, revertedAgent);

        return options?.onSuccess?.(revertedAgent, variables, context);
      },
    },
  );
};

export const useTrackAgentUsageMutation = (): UseMutationResult<
  boolean,
  Error,
  { agent_id: string; agent?: t.Agent | t.SidebarAgent; canEdit?: boolean }
> => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ agent_id }: { agent_id: string }) => {
      const now = Date.now();
      const previousRequestAt = recentAgentUsageRequests.get(agent_id) ?? 0;

      if (now - previousRequestAt < AGENT_USAGE_DEDUPE_MS) {
        return false;
      }

      recentAgentUsageRequests.set(agent_id, now);
      await dataService.trackAgentUsage(agent_id);
      return true;
    },
    onSuccess: (didTrackUsage) => {
      if (!didTrackUsage) {
        return;
      }
      queryClient.invalidateQueries([QueryKeys.sidebarAgents]);
    },
  });
};

export const invalidateAgentMarketplaceQueries = (queryClient: QueryClient) => {
  // These list/marketplace queries are configured with `refetchOnMount: false`, and a mutation
  // usually fires while the marketplace is unmounted (e.g. from the agent builder). The default
  // `refetchType: 'active'` would only mark those inactive queries stale without refetching, and
  // `refetchOnMount: false` then serves the stale cache when the user navigates back — requiring a
  // full browser reload. `refetchType: 'all'` refetches inactive queries too, so they're fresh on
  // return.
  queryClient.invalidateQueries({ queryKey: [QueryKeys.marketplaceAgents], refetchType: 'all' });
  queryClient.invalidateQueries({ queryKey: [QueryKeys.sidebarAgents], refetchType: 'all' });
  // The marketplace shelves ("Your agents", "Official", "Shared") use `useListAgentsQuery`
  // with specific param keys (e.g. `{ authoredByCurrentUser: 1, limit: 100 }`) that the
  // targeted `setQueryData` patches above don't match. Invalidate the base `agents` key so
  // every `[QueryKeys.agents, params]` variant refetches and reflects the change immediately.
  queryClient.invalidateQueries({ queryKey: [QueryKeys.agents], refetchType: 'all' });
};
